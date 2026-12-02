# QR Pass — Ed25519 + TOTP + bcrypt 스마트 입장관리 시스템

**Python(FastAPI)** 백엔드가 **bcrypt 기반 인메모리 회원가입/로그인, QR 코드 생성 및 3단계 보안 검증(Ed25519 + 30초 TOTP)**을 담당하고, 사용자가 보는 화면(모바일 QR 패스 + 비로그인 QR 검증기)은 **React**로 구성된 시스템입니다.

---

## 시스템 아키텍처

```
[qrcode.example.com -> Server :9000 (Docker Nginx + React UI)]
 ├─ /          -> React (TypeScript) 정적 빌드 제공 (번들링된 Tailwind CSS, 외부 CDN 미사용)
 ├─ /api/auth/(login|register) -> Nginx Rate Limit 적용 후 Python FastAPI 백엔드(qr-backend:8000)로 프록시
 └─ /api/*     -> 내부 Docker 네트워크를 통해 Python FastAPI 백엔드(qr-backend:8000)로 프록시
                   ├─ 인메모리 bcrypt 비밀번호 해싱 로그인/회원가입 (세션 만료 TTL 적용)
                   ├─ 사용자별 RFC 6238 TOTP(30초) + Ed25519 정규화 JSON 서명 QR 발급 (`/api/qr/me`)
                   └─ 3단계 보안 검증: ① 페이로드 파싱 → ② Ed25519 서명 검증 → ③ 30초 TOTP 검증 (`/api/verify`)
```
