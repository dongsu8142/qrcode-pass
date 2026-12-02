import React, { useState } from 'react';
import { ArrowRight, Lock, Sparkles, User, UserPlus, XCircle } from 'lucide-react';
import { API_BASE, UserProfile } from '../types';

interface AuthCardProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

const DEMO_ACCOUNTS = [
  { username: 'minjun', label: '김민준 (@minjun)', dotClass: 'bg-emerald-400' },
  { username: 'seoyeon', label: '이서연 (@seoyeon)', dotClass: 'bg-indigo-400' }
];

export default function AuthCard({ onAuthenticated }: AuthCardProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submitAuth(
    endpoint: string,
    body: { username: string; password: string; name?: string }
  ) {
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (!res.ok) {
        if (res.status === 429) {
          setError(data?.detail || '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.');
        } else {
          setError(data?.detail || `인증 처리 중 오류가 발생했습니다 (HTTP ${res.status}).`);
        }
        return;
      }
      setUsername('');
      setName('');
      setPassword('');
      onAuthenticated(data.token, data.user);
    } catch {
      setError('백엔드 서버에 연결할 수 없습니다.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const endpoint = authTab === 'login' ? '/api/auth/login' : '/api/auth/register';
    const body =
      authTab === 'login'
        ? { username, password }
        : { username, name, password };
    submitAuth(endpoint, body);
  }

  return (
    <div className="glass-card border border-white/10 rounded-[32px] p-6 sm:p-7 shadow-2xl">
      <div className="mb-5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 block">
          USER AUTHENTICATION
        </span>
        <h2 className="text-xl font-extrabold text-white mt-0.5">
          QR 패스 로그인 · 회원가입
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          비밀번호는 메모리 내에서 <b className="text-slate-200">bcrypt</b>로 해싱되어 저장됩니다.
        </p>
      </div>

      <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-950/90 border border-white/5 mb-5">
        <button
          type="button"
          onClick={() => {
            setAuthTab('login');
            setError('');
          }}
          className={`py-2.5 rounded-xl text-xs font-bold transition-all ${
            authTab === 'login'
              ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/25'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          로그인
        </button>
        <button
          type="button"
          onClick={() => {
            setAuthTab('register');
            setError('');
          }}
          className={`py-2.5 rounded-xl text-xs font-bold transition-all ${
            authTab === 'register'
              ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/25'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          회원가입
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">아이디</label>
          <div className="relative">
            <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              required
              pattern="[a-zA-Z0-9_.\-]{2,32}"
              title="2~32자의 영문, 숫자, ., _, -만 사용할 수 있습니다."
              placeholder="영문/숫자 2~32자 (예: minjun)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full bg-slate-950/80 border border-white/10 focus:border-indigo-500 rounded-2xl pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none transition"
            />
          </div>
        </div>

        {authTab === 'register' && (
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">이름</label>
            <div className="relative">
              <UserPlus className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                maxLength={50}
                placeholder="이름 입력 (예: 홍길동)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-slate-950/80 border border-white/10 focus:border-indigo-500 rounded-2xl pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none transition"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">비밀번호</label>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              required
              minLength={4}
              placeholder={
                authTab === 'register'
                  ? '비밀번호 4자 이상 (bcrypt 암호화)'
                  : '비밀번호 입력'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-slate-950/80 border border-white/10 focus:border-indigo-500 rounded-2xl pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none transition"
            />
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-600 hover:opacity-95 disabled:opacity-50 text-white font-bold text-sm shadow-xl shadow-indigo-500/20 transition flex items-center justify-center gap-2"
        >
          <span>{authTab === 'login' ? '로그인하고 QR 발급받기' : '회원가입 완료'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>

      <div className="mt-5 pt-4 border-t border-white/10">
        <div className="text-[11px] text-slate-400 text-center mb-2.5 flex items-center justify-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          <span>데모 계정 원클릭 로그인</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {DEMO_ACCOUNTS.map((acct) => (
            <button
              key={acct.username}
              type="button"
              disabled={loading}
              onClick={() => submitAuth('/api/auth/login', { username: acct.username, password: '1234' })}
              className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 text-xs text-slate-200 font-medium transition flex items-center justify-center gap-1.5"
            >
              <span className={`w-2 h-2 rounded-full ${acct.dotClass}`} />
              {acct.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
