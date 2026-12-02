import React, { useCallback, useEffect, useState } from 'react';
import { Columns, LogOut, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import AuthCard from './components/AuthCard';
import QrPassCard from './components/QrPassCard';
import QrVerifier from './components/QrVerifier';
import { API_BASE, UserProfile, VerificationOutcome } from './types';

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(() =>
    localStorage.getItem('qr_auth_token')
  );
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [viewMode, setViewMode] = useState<'split' | 'user-pass' | 'verifier'>('split');

  const [manualRawInput, setManualRawInput] = useState<string>('');
  const [latestResult, setLatestResult] = useState<VerificationOutcome | null>(null);
  const [verifyError, setVerifyError] = useState<string>('');
  const [logs, setLogs] = useState<VerificationOutcome[]>([]);
  const [stats, setStats] = useState({ total: 0, approved: 0, rejected: 0 });

  const handleLogout = useCallback(async () => {
    if (authToken) {
      try {
        await fetch(`${API_BASE}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` }
        });
      } catch {
      }
    }
    localStorage.removeItem('qr_auth_token');
    setAuthToken(null);
    setCurrentUser(null);
    setManualRawInput('');
    setLatestResult(null);
    setVerifyError('');
    setLogs([]);
    setStats({ total: 0, approved: 0, rejected: 0 });
  }, [authToken]);

  const fetchMyLogs = useCallback(async (token: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/logs`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return;
      const data = await res.json();
      setLogs(data.logs || []);
      setStats(data.stats || { total: 0, approved: 0, rejected: 0 });
    } catch {
    }
  }, []);

  useEffect(() => {
    if (!authToken || currentUser) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/auth/me`, {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (cancelled) return;
        if (!res.ok) {
          localStorage.removeItem('qr_auth_token');
          setAuthToken(null);
          setCurrentUser(null);
          return;
        }
        const data = await res.json();
        setCurrentUser(data.user);
        fetchMyLogs(authToken);
      } catch {
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authToken, currentUser, fetchMyLogs]);

  const handleAuthenticated = useCallback(
    (token: string, user: UserProfile) => {
      localStorage.setItem('qr_auth_token', token);
      setAuthToken(token);
      setCurrentUser(user);
      fetchMyLogs(token);
    },
    [fetchMyLogs]
  );

  const verifyRawPayload = useCallback(async (rawString: string) => {
    if (!rawString.trim()) return;
    setManualRawInput(rawString);
    setVerifyError('');
    try {
      const res = await fetch(`${API_BASE}/api/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrRawData: rawString })
      });
      let outcome: any = null;
      try {
        outcome = await res.json();
      } catch {
        outcome = null;
      }
      if (!res.ok || !outcome || !Array.isArray(outcome.stages)) {
        setVerifyError(
          outcome?.detail || `검증 서버 응답 오류가 발생했습니다 (HTTP ${res.status}).`
        );
        return;
      }
      setLatestResult(outcome as VerificationOutcome);
      setLogs((prev) => [outcome as VerificationOutcome, ...prev].slice(0, 100));
      setStats((prev) => ({
        total: prev.total + 1,
        approved: prev.approved + (outcome.verified ? 1 : 0),
        rejected: prev.rejected + (outcome.verified ? 0 : 1)
      }));
    } catch {
      setVerifyError('검증 서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.');
    }
  }, []);

  return (
    <div className="min-h-screen relative pb-16 overflow-hidden">
      <div className="fixed -top-48 left-1/4 w-[500px] h-[500px] bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="fixed top-1/3 right-10 w-[400px] h-[400px] bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

      <header className="border-b border-white/10 bg-slate-950/70 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-500 to-emerald-400 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <QrCode className="w-5 h-5 text-slate-950" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-white">
                  QR Pass
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  Ed25519 + TOTP
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                스마트 전자서명 입장 시스템
              </p>
            </div>
          </div>

          <div className="inline-flex p-1 rounded-2xl bg-slate-900/90 border border-white/10">
            <button
              onClick={() => setViewMode('user-pass')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                viewMode === 'user-pass'
                  ? 'bg-indigo-500 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              내 QR 패스
            </button>
            <button
              onClick={() => setViewMode('verifier')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                viewMode === 'verifier'
                  ? 'bg-emerald-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              QR 검증기
            </button>
            <button
              onClick={() => setViewMode('split')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                viewMode === 'split'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Columns className="w-3.5 h-3.5" />
              동시 보기
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {currentUser ? (
              <>
                <div className="px-3 py-1.5 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-2 text-xs">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span className="font-bold text-white">{currentUser.name}</span>
                  <span className="text-slate-400 mono">@{currentUser.username}</span>
                </div>
                <button
                  onClick={handleLogout}
                  className="p-2 rounded-2xl bg-white/5 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-white/10 transition"
                  title="로그아웃"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            ) : (
              <div className="px-3 py-1.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-slate-400">
                비로그인 상태 (검증기 바로 사용 가능)
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 relative z-10">
        <div
          className={`grid grid-cols-1 gap-8 items-start ${
            viewMode === 'split' ? 'lg:grid-cols-12' : 'max-w-xl mx-auto'
          }`}
        >
          {(viewMode === 'split' || viewMode === 'user-pass') && (
            <div className={viewMode === 'split' ? 'lg:col-span-5' : 'w-full'}>
              {!currentUser || !authToken ? (
                <AuthCard onAuthenticated={handleAuthenticated} />
              ) : (
                <QrPassCard
                  authToken={authToken}
                  currentUser={currentUser}
                  onQrIssued={setManualRawInput}
                  onVerifyNow={verifyRawPayload}
                  onAuthExpired={handleLogout}
                />
              )}
            </div>
          )}

          {(viewMode === 'split' || viewMode === 'verifier') && (
            <div className={viewMode === 'split' ? 'lg:col-span-7' : 'w-full'}>
              <QrVerifier
                manualRawInput={manualRawInput}
                onManualRawInputChange={setManualRawInput}
                latestResult={latestResult}
                verifyError={verifyError}
                logs={logs}
                stats={stats}
                isLoggedIn={Boolean(currentUser)}
                onVerify={verifyRawPayload}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
