import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  FileUp,
  ShieldAlert,
  UserCheck,
  XCircle,
  Zap
} from 'lucide-react';
import { API_BASE, VerificationOutcome } from '../types';

interface QrVerifierProps {
  manualRawInput: string;
  onManualRawInputChange: (val: string) => void;
  latestResult: VerificationOutcome | null;
  verifyError: string;
  logs: VerificationOutcome[];
  stats: { total: number; approved: number; rejected: number };
  isLoggedIn: boolean;
  onVerify: (rawString: string) => Promise<void>;
}

export default function QrVerifier({
  manualRawInput,
  onManualRawInputChange,
  latestResult,
  verifyError,
  logs,
  stats,
  isLoggedIn,
  onVerify
}: QrVerifierProps) {
  const [scannerTab, setScannerTab] = useState<'instant' | 'camera' | 'upload' | 'attack'>('instant');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (scannerTab !== 'camera') {
      stopCamera();
    }
  }, [scannerTab, stopCamera]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  function tickCameraFrame() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        canvas.height = video.videoHeight;
        canvas.width = video.videoWidth;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert'
        });
        if (code && code.data) {
          stopCamera();
          onVerify(code.data);
          return;
        }
      }
    }
    rafIdRef.current = requestAnimationFrame(tickCameraFrame);
  }

  async function startCamera() {
    setCameraError('');
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }
      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      await video.play();
      setCameraActive(true);
      rafIdRef.current = requestAnimationFrame(tickCameraFrame);
    } catch {
      stopCamera();
      setCameraError(
        '카메라 권한을 얻을 수 없거나 연결된 웹캠이 없습니다. 이미지 업로드 또는 즉시 스캔을 이용해주세요.'
      );
    }
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code && code.data) {
          onVerify(code.data);
        } else {
          alert('업로드한 이미지에서 QR 코드를 인식하지 못했습니다.');
        }
      };
      img.src = ev.target?.result as string;
    };
    reader.readAsDataURL(file);
  }

  async function runAttackSimulation(
    attackType: 'tamper_payload' | 'forged_signature' | 'expired_totp'
  ) {
    try {
      const res = await fetch(`${API_BASE}/api/qr/simulate-attack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attackType })
      });
      if (!res.ok) return;
      const attackData = await res.json();
      await onVerify(attackData.qrRawData);
    } catch (err) {
      console.error('Attack simulation failed:', err);
    }
  }

  return (
    <div className="space-y-6">
      <div className="glass-card border border-white/10 rounded-[32px] p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 block">
              QR ACCESS VERIFIER (NO LOGIN REQUIRED)
            </span>
            <h2 className="text-lg font-bold text-white mt-0.5">출입 QR 스캔 및 검증기</h2>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 rounded-2xl bg-slate-950/90 border border-white/5 mb-5">
          <button
            onClick={() => setScannerTab('instant')}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              scannerTab === 'instant'
                ? 'bg-white/10 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
            즉시 스캔
          </button>
          <button
            onClick={() => setScannerTab('camera')}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              scannerTab === 'camera'
                ? 'bg-white/10 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Camera className="w-3.5 h-3.5 text-indigo-400" />
            웹캠 스캔
          </button>
          <button
            onClick={() => setScannerTab('upload')}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              scannerTab === 'upload'
                ? 'bg-white/10 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileUp className="w-3.5 h-3.5 text-violet-400" />
            이미지 스캔
          </button>
          <button
            onClick={() => setScannerTab('attack')}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              scannerTab === 'attack'
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            위변조 테스트
          </button>
        </div>

        {scannerTab === 'instant' && (
          <div className="bg-slate-950/70 border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <p className="text-xs text-slate-400">
                스캔된 QR 데이터(또는 직접 입력한 QR 문자열)의 Ed25519 서명과 30초 TOTP를 즉시 검증합니다.
              </p>
              <button
                onClick={() => onVerify(manualRawInput)}
                disabled={!manualRawInput.trim()}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-xs shrink-0 transition"
              >
                QR 검증 실행
              </button>
            </div>
            <input
              type="text"
              value={manualRawInput}
              onChange={(e) => onManualRawInputChange(e.target.value)}
              placeholder="QR 원문 JSON 데이터를 붙여넣거나 좌측에서 QR을 발급받으세요..."
              className="w-full mono text-xs bg-slate-900/90 border border-white/10 rounded-xl px-3.5 py-2.5 text-emerald-300 placeholder-slate-600 focus:outline-none focus:border-indigo-500"
            />
          </div>
        )}

        {scannerTab === 'camera' && (
          <div className="bg-slate-950/70 border border-white/10 rounded-2xl p-6 flex flex-col items-center text-center">
            {!cameraActive && (
              <div className="py-4 space-y-3">
                <Camera className="w-9 h-9 text-indigo-400 mx-auto" />
                <p className="text-xs text-slate-300 max-w-sm">
                  카메라에 QR 코드를 비추면 로그인 없이도 자동으로 인식하여 입장 검증을 수행합니다.
                </p>
                <button
                  onClick={startCamera}
                  className="px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs transition"
                >
                  카메라 켜기
                </button>
              </div>
            )}

            <div className={cameraActive ? 'space-y-3 w-full flex flex-col items-center' : 'hidden'}>
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full max-w-sm rounded-2xl border border-indigo-500/50"
              />
              <canvas ref={canvasRef} className="hidden" />
              <button
                onClick={stopCamera}
                className="px-4 py-2 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-semibold"
              >
                카메라 끄기
              </button>
            </div>

            {cameraError && <p className="text-xs text-amber-400 mt-3">{cameraError}</p>}
          </div>
        )}

        {scannerTab === 'upload' && (
          <div className="bg-slate-950/70 border border-white/10 rounded-2xl p-6 text-center space-y-3">
            <FileUp className="w-8 h-8 text-violet-400 mx-auto" />
            <div className="text-xs text-slate-300">
              저장한 QR 이미지 파일(`.png`, `.jpg`)을 업로드하여 로그인 없이 바로 검증합니다.
            </div>
            <label className="inline-block cursor-pointer px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs transition border border-white/10">
              이미지 파일 선택
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
            </label>
          </div>
        )}

        {scannerTab === 'attack' && (
          <div className="bg-slate-950/70 border border-rose-500/20 rounded-2xl p-4 space-y-3">
            <div className="text-xs text-slate-300">
              테스트 전용 가상 사용자(`USR-SIM`)로 공격 시나리오를 실행해 Ed25519와 30초 TOTP 방어를 확인합니다.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                onClick={() => runAttackSimulation('tamper_payload')}
                className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left transition"
              >
                <div className="text-xs font-bold text-rose-400">1. 데이터 위변조 공격</div>
                <div className="text-[11px] text-slate-400 mt-1">
                  서명 후 이름 변조 → Ed25519 서명 검증에서 차단
                </div>
              </button>
              <button
                onClick={() => runAttackSimulation('forged_signature')}
                className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left transition"
              >
                <div className="text-xs font-bold text-rose-400">2. 가짜 개인키 위조 서명</div>
                <div className="text-[11px] text-slate-400 mt-1">
                  비인가 Ed25519 키 서명 → 공개키 검증에서 차단
                </div>
              </button>
              <button
                onClick={() => runAttackSimulation('expired_totp')}
                className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left transition"
              >
                <div className="text-xs font-bold text-amber-400">3. 만료된 캡처 QR 제시</div>
                <div className="text-[11px] text-slate-400 mt-1">
                  5분 전 캡처된 QR 사용 → 30초 유효시간 초과로 차단
                </div>
              </button>
            </div>
          </div>
        )}

        <div className="mt-6 space-y-3">
          {verifyError && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{verifyError}</span>
            </div>
          )}

          {!latestResult ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-xs text-slate-500">
              QR 이미지를 업로드하거나 웹캠 스캔 또는 위변조 테스트를 실행하면 3단계 검증 결과가 표시됩니다.
            </div>
          ) : (
            <div
              className={`rounded-2xl border p-5 transition-all ${
                latestResult.verified
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-rose-500/10 border-rose-500/30'
              }`}
            >
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div className="flex items-center gap-3">
                  {latestResult.verified ? (
                    <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-7 h-7 text-rose-400 shrink-0" />
                  )}
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-base font-extrabold ${
                          latestResult.verified ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {latestResult.verified ? '입장 승인' : '입장 거부'}
                      </span>
                      <span className="mono text-[10px] px-2 py-0.5 rounded-full bg-slate-950/80 text-slate-300 border border-white/10">
                        {latestResult.reasonCode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 mt-0.5">{latestResult.message}</p>
                  </div>
                </div>
                <span className="mono text-[11px] text-slate-400">
                  {new Date(latestResult.verifiedAt).toLocaleTimeString('ko-KR')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-4">
                {latestResult.stages.map((st, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border text-xs ${
                      st.passed
                        ? 'bg-slate-950/60 border-white/10 text-slate-200'
                        : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between">
                      <span>{st.title}</span>
                      <span className={st.passed ? 'text-emerald-400' : 'text-rose-400'}>
                        {st.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">{st.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="glass-card border border-white/10 rounded-[32px] p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-white">
              {isLoggedIn ? '입장 및 스캔 인증 기록' : '현재 브라우저 스캔 기록'}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              전체 <b>{stats.total}</b> · 승인{' '}
              <b className="text-emerald-400">{stats.approved}</b> · 거부{' '}
              <b className="text-rose-400">{stats.rejected}</b>
            </p>
          </div>
        </div>

        {logs.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-white/10 rounded-2xl">
            아직 기록된 입장 내역이 없습니다.
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {logs.map((log, i) => (
              <div
                key={log.logId || i}
                className="p-3.5 rounded-2xl bg-slate-950/60 border border-white/5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  {log.verified ? (
                    <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-bold ${
                          log.verified ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {log.verified ? '승인' : '거부'}
                      </span>
                      {log.subject && (
                        <span className="font-semibold text-white">
                          {log.subject.name}{' '}
                          <span className="text-slate-400 font-normal mono">
                            (@{log.subject.username})
                          </span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{log.message}</p>
                  </div>
                </div>
                <span className="mono text-[11px] text-slate-500 shrink-0">
                  {new Date(log.verifiedAt).toLocaleTimeString('ko-KR')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
