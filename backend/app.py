import base64
import io
import itertools
import json
import math
import os
import re
import secrets
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import bcrypt
import pyotp
import qrcode
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric import ed25519
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

TOTP_INTERVAL = int(os.getenv("TOTP_INTERVAL", "30"))
SESSION_TTL_SECONDS = int(os.getenv("SESSION_TTL_SECONDS", "43200"))
MAX_USERS = int(os.getenv("MAX_USERS", "10000"))
MAX_SESSIONS = int(os.getenv("MAX_SESSIONS", "10000"))

CORS_ORIGINS_ENV = os.getenv(
    "CORS_ORIGINS",
    "https://qrcode.hdsu.net,http://qrcode.hdsu.net,http://localhost:9000,http://127.0.0.1:9000,http://localhost:5173,http://127.0.0.1:5173",
)
ALLOWED_ORIGINS = [
    origin.strip() for origin in CORS_ORIGINS_ENV.split(",") if origin.strip()
]

ENABLE_DEMO_USERS = os.getenv("ENABLE_DEMO_USERS", "true").lower() in ("true", "1", "yes")
DEMO_USER_PASSWORD = os.getenv("DEMO_USER_PASSWORD", "1234")

USERNAME_RE = re.compile(r"^[a-z0-9_.-]{2,32}$")

PRIVATE_KEY = ed25519.Ed25519PrivateKey.generate()
PUBLIC_KEY = PRIVATE_KEY.public_key()


def hash_password(plain_password: str) -> str:
    password_bytes = plain_password.encode("utf-8")
    if len(password_bytes) > 72:
        raise ValueError("비밀번호는 UTF-8 기준 72바이트 이하로 입력해주세요.")
    hashed = bcrypt.hashpw(password_bytes, bcrypt.gensalt())
    return hashed.decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        password_bytes = plain_password.encode("utf-8")
        if len(password_bytes) > 72:
            return False
        return bcrypt.checkpw(password_bytes, password_hash.encode("utf-8"))
    except Exception:
        return False


USERS_DB: List[Dict[str, Any]] = (
    [
        {
            "id": "USR-001",
            "username": "minjun",
            "name": "김민준",
            "passwordHash": hash_password(DEMO_USER_PASSWORD),
            "totpSecret": pyotp.random_base32(),
            "createdAt": datetime.now(timezone.utc).isoformat(),
        },
        {
            "id": "USR-002",
            "username": "seoyeon",
            "name": "이서연",
            "passwordHash": hash_password(DEMO_USER_PASSWORD),
            "totpSecret": pyotp.random_base32(),
            "createdAt": datetime.now(timezone.utc).isoformat(),
        },
    ]
    if ENABLE_DEMO_USERS and len(DEMO_USER_PASSWORD) >= 4
    else []
)

SESSIONS: Dict[str, Tuple[str, float]] = {}
ACCESS_LOGS: List[Dict[str, Any]] = []

USERS_LOCK = threading.Lock()
USER_ID_COUNTER = itertools.count(len(USERS_DB) + 1)


def prune_expired_sessions() -> None:
    now = time.time()
    expired = [tok for tok, (_, exp) in list(SESSIONS.items()) if exp <= now]
    for tok in expired:
        SESSIONS.pop(tok, None)


def create_session(user_id: str) -> str:
    with USERS_LOCK:
        prune_expired_sessions()
        if len(SESSIONS) >= MAX_SESSIONS:
            oldest_token = next(iter(SESSIONS))
            SESSIONS.pop(oldest_token, None)
        token = secrets.token_urlsafe(24)
        SESSIONS[token] = (user_id, time.time() + SESSION_TTL_SECONDS)
        return token


def to_public_user(u: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": u["id"],
        "username": u["username"],
        "name": u["name"],
        "createdAt": u["createdAt"],
    }


def get_user_from_token(authorization: Optional[str]) -> Dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="로그인이 필요합니다.")
    token = authorization.removeprefix("Bearer ").strip()
    session = SESSIONS.get(token)
    if not session:
        raise HTTPException(status_code=401, detail="세션이 만료되었거나 유효하지 않습니다.")
    user_id, expires_at = session
    if time.time() >= expires_at:
        with USERS_LOCK:
            SESSIONS.pop(token, None)
        raise HTTPException(status_code=401, detail="세션이 만료되었습니다. 다시 로그인해주세요.")
    user = next((u for u in USERS_DB if u["id"] == user_id), None)
    if not user:
        raise HTTPException(status_code=401, detail="사용자를 찾을 수 없습니다.")
    return user


def build_canonical_message(p: Dict[str, Any]) -> bytes:
    return json.dumps(
        p, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")


def decode_base64url(b64_str: str) -> bytes:
    if not isinstance(b64_str, str):
        raise ValueError("서명 데이터는 문자열이어야 합니다.")
    padding = "=" * ((4 - len(b64_str) % 4) % 4)
    return base64.urlsafe_b64decode(b64_str + padding)


def generate_qr_base64_png(data_str: str) -> str:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(data_str)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#090d16", back_color="#ffffff")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64_img = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64_img}"


def sanitize_subject(p: Dict[str, Any]) -> Dict[str, str]:
    return {
        "uid": str(p.get("uid", "")),
        "username": str(p.get("username", "")),
        "name": str(p.get("name", "")),
    }


def verify_qr_code_payload(qr_raw_data: str) -> Dict[str, Any]:
    stages: List[Dict[str, Any]] = []
    verified_at = datetime.now(timezone.utc).isoformat()

    try:
        envelope = json.loads(qr_raw_data)
        if not isinstance(envelope, dict) or "p" not in envelope or "sig" not in envelope:
            raise ValueError("필수 QR 보안 블록(p, sig)이 누락되었습니다.")
        p = envelope["p"]
        sig_b64 = envelope["sig"]
        if not isinstance(p, dict):
            raise ValueError("페이로드(p)는 JSON 객체여야 합니다.")
        if not isinstance(sig_b64, str):
            raise ValueError("서명(sig)은 문자열이어야 합니다.")
        required_keys = ("v", "uid", "username", "name", "totp", "ts")
        for k in required_keys:
            if k not in p:
                raise ValueError(f"필수 필드({k})가 누락되었습니다.")
        if not isinstance(p["ts"], int) or isinstance(p["ts"], bool):
            raise ValueError("발급 시각(ts)은 정수여야 합니다.")
        stages.append(
            {
                "stage": "PARSE",
                "title": "1단계 · 페이로드 파싱",
                "passed": True,
                "detail": f"사용자({p['name']} / @{p['username']}) 데이터 구조 확인 완료",
            }
        )
    except Exception as exc:
        stages.append(
            {
                "stage": "PARSE",
                "title": "1단계 · 페이로드 파싱",
                "passed": False,
                "detail": f"유효하지 않은 QR 데이터 형식입니다 ({exc})",
            }
        )
        return {
            "verified": False,
            "reasonCode": "INVALID_FORMAT",
            "message": "QR 코드 데이터 구조가 손상되었거나 규격에 맞지 않습니다.",
            "verifiedAt": verified_at,
            "stages": stages,
        }

    subject = sanitize_subject(p)
    canonical_bytes = build_canonical_message(p)

    sig_valid = False
    try:
        sig_bytes = decode_base64url(sig_b64)
        if len(sig_bytes) == 64:
            PUBLIC_KEY.verify(sig_bytes, canonical_bytes)
            sig_valid = True
    except (InvalidSignature, Exception):
        sig_valid = False

    if not sig_valid:
        stages.append(
            {
                "stage": "ED25519_SIG",
                "title": "2단계 · Ed25519 전자서명 검증",
                "passed": False,
                "detail": "공개키 대조 실패 — 데이터 위변조 또는 비인가 서명이 감지되었습니다.",
            }
        )
        return {
            "verified": False,
            "reasonCode": "ED25519_SIG_INVALID",
            "message": "Ed25519 전자서명 불일치! 위변조되었거나 유효하지 않은 서명입니다.",
            "verifiedAt": verified_at,
            "subject": subject,
            "stages": stages,
        }

    stages.append(
        {
            "stage": "ED25519_SIG",
            "title": "2단계 · Ed25519 전자서명 검증",
            "passed": True,
            "detail": "Ed25519 공개키로 64바이트 서명 무결성 검증 통과",
        }
    )

    now_ts = int(time.time())
    age = now_ts - p["ts"]
    if age < 0:
        stages.append(
            {
                "stage": "TOTP_WINDOW",
                "title": "3단계 · TOTP 및 유효시간 검증",
                "passed": False,
                "detail": "발급 시각이 현재 서버 시각보다 미래로 설정되어 있습니다.",
            }
        )
        return {
            "verified": False,
            "reasonCode": "TIMESTAMP_EXPIRED",
            "message": "유효하지 않은 발급 시각의 QR 코드입니다.",
            "verifiedAt": verified_at,
            "subject": subject,
            "stages": stages,
        }

    if age > TOTP_INTERVAL:
        stages.append(
            {
                "stage": "TOTP_WINDOW",
                "title": "3단계 · TOTP 및 유효시간 검증",
                "passed": False,
                "detail": f"유효시간 초과 (발급 후 {age}초 경과, 최대 {TOTP_INTERVAL}초)",
            }
        )
        return {
            "verified": False,
            "reasonCode": "TIMESTAMP_EXPIRED",
            "message": f"유효시간({TOTP_INTERVAL}초)이 만료된 QR 코드입니다 ({age}초 경과).",
            "verifiedAt": verified_at,
            "subject": subject,
            "stages": stages,
        }

    user = next((u for u in USERS_DB if u["id"] == p["uid"]), None)
    if not user:
        stages.append(
            {
                "stage": "TOTP_WINDOW",
                "title": "3단계 · TOTP 및 유효시간 검증",
                "passed": False,
                "detail": f"등록되지 않은 사용자({p['uid']})입니다.",
            }
        )
        return {
            "verified": False,
            "reasonCode": "USER_NOT_FOUND",
            "message": "존재하지 않는 사용자입니다.",
            "verifiedAt": verified_at,
            "subject": subject,
            "stages": stages,
        }

    totp = pyotp.TOTP(user["totpSecret"], interval=TOTP_INTERVAL, digits=6)
    if not totp.verify(str(p["totp"]), for_time=now_ts, valid_window=0):
        stages.append(
            {
                "stage": "TOTP_WINDOW",
                "title": "3단계 · TOTP 및 유효시간 검증",
                "passed": False,
                "detail": f"현재 {TOTP_INTERVAL}초 TOTP 구간이 만료되었거나 인증코드가 일치하지 않습니다.",
            }
        )
        return {
            "verified": False,
            "reasonCode": "TOTP_MISMATCH",
            "message": f"TOTP 유효 구간({TOTP_INTERVAL}초)이 만료되었거나 인증코드가 일치하지 않습니다.",
            "verifiedAt": verified_at,
            "subject": subject,
            "stages": stages,
        }

    stages.append(
        {
            "stage": "TOTP_WINDOW",
            "title": "3단계 · TOTP 및 유효시간 검증",
            "passed": True,
            "detail": f"현재 {TOTP_INTERVAL}초 TOTP 구간 일치 확인 완료 (발급 후 {age}초 경과)",
        }
    )

    return {
        "verified": True,
        "reasonCode": "ACCESS_GRANTED",
        "message": f"{p['name']} (@{p['username']})님 입장이 승인되었습니다.",
        "verifiedAt": verified_at,
        "subject": subject,
        "stages": stages,
    }


class RegisterRequest(BaseModel):
    username: str
    name: str
    password: str


class LoginRequest(BaseModel):
    username: str
    password: str


class VerifyQrRequest(BaseModel):
    qrRawData: str


class TamperSimulationRequest(BaseModel):
    attackType: str


app = FastAPI(
    title="Python Ed25519 + TOTP QR Access Control Backend",
    description="In-memory bcrypt auth + Ed25519 & RFC 6238 TOTP QR generator and verifier",
    version="4.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "python-qr-backend",
        "crypto": "Ed25519 + TOTP + bcrypt (In-Memory)",
        "totpInterval": TOTP_INTERVAL,
    }


@app.post("/api/auth/register")
def register_user(req: RegisterRequest):
    username = req.username.strip().lower()
    name = req.name.strip()
    password = req.password

    if not USERNAME_RE.match(username):
        raise HTTPException(
            status_code=400,
            detail="아이디는 2~32자의 영문 소문자, 숫자, '.', '_', '-'만 사용할 수 있습니다.",
        )
    if len(name) < 1 or len(name) > 50:
        raise HTTPException(status_code=400, detail="이름은 1~50자로 입력해주세요.")
    if len(password) < 4:
        raise HTTPException(status_code=400, detail="비밀번호는 4자 이상 입력해주세요.")
    if len(password.encode("utf-8")) > 72:
        raise HTTPException(
            status_code=400, detail="비밀번호는 UTF-8 기준 72바이트 이하로 입력해주세요."
        )

    password_hash = hash_password(password)
    with USERS_LOCK:
        if len(USERS_DB) >= MAX_USERS:
            raise HTTPException(status_code=503, detail="최대 등록 가능 사용자 수를 초과했습니다.")
        if any(u["username"] == username for u in USERS_DB):
            raise HTTPException(status_code=409, detail="이미 사용 중인 아이디입니다.")

        new_user = {
            "id": f"USR-{next(USER_ID_COUNTER):03d}",
            "username": username,
            "name": name,
            "passwordHash": password_hash,
            "totpSecret": pyotp.random_base32(),
            "createdAt": datetime.now(timezone.utc).isoformat(),
        }
        USERS_DB.append(new_user)

    token = create_session(new_user["id"])

    return {
        "token": token,
        "user": to_public_user(new_user),
    }


@app.post("/api/auth/login")
def login_user(req: LoginRequest):
    username = req.username.strip().lower()
    user = next((u for u in USERS_DB if u["username"] == username), None)
    if not user or not verify_password(req.password, user["passwordHash"]):
        raise HTTPException(
            status_code=401, detail="아이디 또는 비밀번호가 일치하지 않습니다."
        )

    token = create_session(user["id"])
    return {
        "token": token,
        "user": to_public_user(user),
    }


@app.post("/api/auth/logout")
def logout_user(authorization: Optional[str] = Header(default=None)):
    if authorization and authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ").strip()
        with USERS_LOCK:
            SESSIONS.pop(token, None)
    return {"status": "logged_out"}


@app.get("/api/auth/me")
def get_me(authorization: Optional[str] = Header(default=None)):
    user = get_user_from_token(authorization)
    return {"user": to_public_user(user)}


@app.get("/api/qr/me")
def generate_my_qr(authorization: Optional[str] = Header(default=None)):
    user = get_user_from_token(authorization)

    now_float = time.time()
    now_ts = int(now_float)
    remaining_ms = max(200, int((TOTP_INTERVAL - (now_float % TOTP_INTERVAL)) * 1000))
    remaining_seconds = max(1, int(math.ceil(remaining_ms / 1000)))

    totp = pyotp.TOTP(user["totpSecret"], interval=TOTP_INTERVAL, digits=6)
    totp_code = totp.at(now_ts)

    payload = {
        "v": 1,
        "uid": user["id"],
        "username": user["username"],
        "name": user["name"],
        "totp": totp_code,
        "ts": now_ts,
    }

    canonical_bytes = build_canonical_message(payload)
    signature_bytes = PRIVATE_KEY.sign(canonical_bytes)
    signature_b64 = (
        base64.urlsafe_b64encode(signature_bytes).decode("ascii").rstrip("=")
    )

    qr_envelope = {
        "p": payload,
        "sig": signature_b64,
        "alg": "Ed25519+TOTP",
    }
    qr_raw_string = json.dumps(qr_envelope, ensure_ascii=False, separators=(",", ":"))
    qr_image_data_url = generate_qr_base64_png(qr_raw_string)

    return {
        "user": to_public_user(user),
        "qrImageDataUrl": qr_image_data_url,
        "qrRawData": qr_raw_string,
        "remainingSeconds": remaining_seconds,
        "remainingMs": remaining_ms,
        "totpInterval": TOTP_INTERVAL,
    }


@app.post("/api/verify")
def verify_qr_endpoint(req: VerifyQrRequest):
    outcome = verify_qr_code_payload(req.qrRawData)
    log_entry = {
        "logId": f"LOG-{int(time.time() * 1000)}-{secrets.token_hex(2).upper()}",
        **outcome,
    }
    ACCESS_LOGS.insert(0, log_entry)
    if len(ACCESS_LOGS) > 100:
        ACCESS_LOGS.pop()
    return log_entry


@app.get("/api/logs")
def get_access_logs(authorization: Optional[str] = Header(default=None)):
    user = get_user_from_token(authorization)
    my_logs = [
        log
        for log in ACCESS_LOGS
        if log.get("subject", {}).get("uid") == user["id"]
    ]
    approved_count = sum(1 for log in my_logs if log.get("verified"))
    rejected_count = sum(1 for log in my_logs if not log.get("verified"))
    return {
        "stats": {
            "total": len(my_logs),
            "approved": approved_count,
            "rejected": rejected_count,
        },
        "logs": my_logs,
    }


@app.post("/api/qr/simulate-attack")
def simulate_attack_qr(req: TamperSimulationRequest):
    now_ts = int(time.time())
    dummy_user = {
        "id": "USR-SIM",
        "username": "sim_tester",
        "name": "시뮬레이션사용자",
    }
    dummy_totp = pyotp.TOTP(pyotp.random_base32(), interval=TOTP_INTERVAL, digits=6)

    if req.attackType == "expired_totp":
        past_ts = now_ts - 300
        payload = {
            "v": 1,
            "uid": dummy_user["id"],
            "username": dummy_user["username"],
            "name": dummy_user["name"],
            "totp": dummy_totp.at(past_ts),
            "ts": past_ts,
        }
        canonical_bytes = build_canonical_message(payload)
        sig_bytes = PRIVATE_KEY.sign(canonical_bytes)
        sig_b64 = base64.urlsafe_b64encode(sig_bytes).decode("ascii").rstrip("=")

    elif req.attackType == "tamper_payload":
        payload = {
            "v": 1,
            "uid": dummy_user["id"],
            "username": dummy_user["username"],
            "name": dummy_user["name"],
            "totp": dummy_totp.at(now_ts),
            "ts": now_ts,
        }
        canonical_bytes = build_canonical_message(payload)
        sig_bytes = PRIVATE_KEY.sign(canonical_bytes)
        sig_b64 = base64.urlsafe_b64encode(sig_bytes).decode("ascii").rstrip("=")
        payload["name"] = "변조된사용자(해커)"

    elif req.attackType == "forged_signature":
        rogue_key = ed25519.Ed25519PrivateKey.generate()
        payload = {
            "v": 1,
            "uid": dummy_user["id"],
            "username": dummy_user["username"],
            "name": dummy_user["name"],
            "totp": dummy_totp.at(now_ts),
            "ts": now_ts,
        }
        canonical_bytes = build_canonical_message(payload)
        sig_bytes = rogue_key.sign(canonical_bytes)
        sig_b64 = base64.urlsafe_b64encode(sig_bytes).decode("ascii").rstrip("=")
    else:
        raise HTTPException(status_code=400, detail="Unknown attackType")

    qr_envelope = {
        "p": payload,
        "sig": sig_b64,
        "alg": "Ed25519+TOTP",
    }
    qr_raw_string = json.dumps(qr_envelope, ensure_ascii=False, separators=(",", ":"))

    return {
        "attackType": req.attackType,
        "qrRawData": qr_raw_string,
    }
