import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Download, QrCode, Zap } from 'lucide-react';
import { API_BASE, PythonQrResponse, UserProfile } from '../types';

interface QrPassCardProps {
  authToken: string;
  currentUser: UserProfile;
  onQrIssued: (qrRawData: string) => void;
  onVerifyNow: (qrRawData: string) => void;
  onAuthExpired: () => void;
}

export default function QrPassCard({
  authToken,
  currentUser,
  onQrIssued,
  onVerifyNow,
  onAuthExpired
}: QrPassCardProps) {
  const [qrData, setQrData] = useState<PythonQrResponse | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(30);
  const [totpInterval, setTotpInterval] = useState<number>(30);
  const expiresAtRef = useRef<number>(0);
  const fetchingRef = useRef<boolean>(false);

  const fetchMyQr = useCallback(async () => {
    if (!authToken || fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const res = await fetch(`${API_BASE}/api/qr/me`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (res.status === 401) {
        onAuthExpired();
        return;
      }
      if (!res.ok) return;
      const data: PythonQrResponse = await res.json();
      setQrData(data);
      setTotpInterval(data.totpInterval);
      setRemainingSec(data.remainingSeconds);
      expiresAtRef.current =
        Date.now() + (data.remainingMs ?? data.remainingSeconds * 1000);
      onQrIssued(data.qrRawData);
    } catch (err) {
      console.error('Failed to generate QR:', err);
    } finally {
      fetchingRef.current = false;
    }
  }, [authToken, onAuthExpired, onQrIssued]);

  useEffect(() => {
    fetchMyQr();
  }, [fetchMyQr, currentUser.id]);

  useEffect(() => {
    function syncTimer() {
      if (!expiresAtRef.current) return;
      const msLeft = expiresAtRef.current - Date.now();
      if (msLeft <= 0) {
        setRemainingSec(0);
        fetchMyQr();
      } else {
        setRemainingSec(Math.ceil(msLeft / 1000));
      }
    }

    const intervalId = setInterval(syncTimer, 500);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncTimer();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetchMyQr]);

  if (!qrData) {
    return (
      <div className="glass-card border border-white/10 rounded-[32px] p-10 text-center text-xs text-slate-400">
        보안 QR 출입증을 생성하는 중...
      </div>
    );
  }

  const pctRemaining = Math.max(0, Math.min(100, (remainingSec / totpInterval) * 100));

  return (
    <div className="rounded-[32px] p-[1px] bg-gradient-to-b from-white/20 via-white/5 to-transparent shadow-2xl">
      <div className="rounded-[31px] bg-slate-900/90 backdrop-blur-2xl overflow-hidden">
        <div className="px-6 pt-6 pb-4 flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-semibold mb-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
              ACTIVE ENTRY PASS
            </div>
            <h2 className="text-2xl font-extrabold text-white tracking-tight">
              {qrData.user.name}
            </h2>
            <p className="text-xs text-slate-400 mono mt-0.5">
              @{qrData.user.username}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
            <QrCode className="w-6 h-6 text-indigo-400" />
          </div>
        </div>

        <div className="px-6 pb-6 flex flex-col items-center">
          <div className="w-full bg-white rounded-3xl p-6 flex flex-col items-center justify-center shadow-inner">
            <img
              src={qrData.qrImageDataUrl}
              alt="User Entry QR"
              className="w-52 h-52 object-contain"
            />
          </div>

          <div className="w-full mt-5">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-slate-400 font-medium flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-indigo-400" />
                보안 QR 유효시간
              </span>
              <span className="mono font-bold text-white">{remainingSec}초</span>
            </div>
            <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-400 transition-all duration-300 rounded-full"
                style={{ width: `${pctRemaining}%` }}
              />
            </div>
          </div>

          <div className="w-full mt-6 space-y-2.5">
            <a
              href={qrData.qrImageDataUrl}
              download={`qr-pass-${qrData.user.username}.png`}
              className="w-full py-3 px-4 rounded-2xl bg-white/5 hover:bg-white/10 text-slate-200 font-semibold text-xs border border-white/10 transition flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              이미지 저장
            </a>

            <button
              onClick={() => onVerifyNow(qrData.qrRawData)}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-500 to-emerald-500 hover:opacity-95 text-slate-950 font-extrabold text-xs transition flex items-center justify-center gap-1.5 shadow-lg shadow-indigo-500/20"
            >
              <Zap className="w-4 h-4" />
              이 QR로 바로 입장 인증하기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
