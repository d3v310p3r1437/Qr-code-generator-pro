import { PasswordInput } from './ui/PasswordInput';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { supabase, isSupabaseConfigured, SUPABASE_CONFIG_ERROR } from '../services/supabaseClient';
import { useSession } from '../lib/profile';
import { Logo } from './ui/icons';
import { ThemeCycleButton } from './ThemeSwitch';
import { PageLoader, BusyMark } from './ui/Spinner';
import { isEmail } from '../shared/qr/payloads';

export const WRONG_LOGIN = 'Имэйл эсвэл нууц үг буруу байна. Дахин шалгана уу.';
const WRONG = WRONG_LOGIN;

/**
 * Maps a Supabase auth error to a safe message. Everything that could tell an
 * attacker whether an account exists ends up as the same generic text.
 */
export function authErrorMessage(err: unknown): string {
  const e = err as { status?: number; code?: string; name?: string; message?: string } | null;
  if (!e) return WRONG;
  if (e.status === 429 || e.code === 'over_request_rate_limit' || e.code === 'over_email_send_rate_limit') {
    return 'Хэт олон оролдлого хийлээ. Хэдэн минут хүлээгээд дахин оролдоно уу.';
  }
  if (e.name === 'AuthRetryableFetchError' || e.status === 0 || /fetch|network/i.test(e.message || '')) {
    return 'Сүлжээний алдаа гарлаа. Интернэтээ шалгаад дахин оролдоно уу.';
  }
  if (typeof e.status === 'number' && e.status >= 500) return 'Системд алдаа гарлаа. Дахин оролдоно уу.';
  return WRONG;
}

export function AuthView() {
  const { session, loading } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const state = (location.state ?? {}) as { from?: string; expired?: boolean };
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<{ email?: string; password?: string }>({});
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'Нэвтрэх | QR Код Үүсгэгч';
  }, []);

  if (loading) return <PageLoader />;
  if (session) {
    const to = state.from && state.from.startsWith('/') && !state.from.startsWith('//') ? state.from : '/dashboard';
    return <Navigate to={to} replace />;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fe: typeof fieldErr = {};
    if (!email.trim()) fe.email = 'Имэйл хаягаа бичнэ үү.';
    else if (!isEmail(email.trim())) fe.email = 'Имэйл хаяг буруу байна. Жишээ нь: ner@example.mn';
    if (!password) fe.password = 'Нууц үгээ бичнэ үү.';
    setFieldErr(fe);
    if (fe.email) return emailRef.current?.focus();
    if (fe.password) return passRef.current?.focus();
    if (!isSupabaseConfigured) {
      setError(SUPABASE_CONFIG_ERROR);
      return;
    }
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (err) {
        setError(authErrorMessage(err));
        setPassword('');
        passRef.current?.focus();
        return;
      }
      navigate(state.from && state.from.startsWith('/') && !state.from.startsWith('//') ? state.from : '/dashboard', { replace: true });
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-bg relative">
      <div className="absolute right-2 top-[calc(env(safe-area-inset-top)+8px)]">
        <ThemeCycleButton />
      </div>
      <main id="main" className="flex-1 flex flex-col items-center px-4 pt-10 pb-10 box-border">
      <div className="w-full max-w-[440px] flex flex-col gap-6">
      <div className="flex flex-col items-center gap-3 text-white text-center">
        <span className="rounded-[26px] shadow-[0_14px_30px_rgba(0,0,0,0.3)] ring-1 ring-white/15">
          <Logo size={88} />
        </span>
        <p className="m-0 font-bold text-[22px] tracking-[-0.01em]">QR Код Үүсгэгч</p>
      </div>
      <form onSubmit={submit} noValidate className="card p-7 flex flex-col gap-4 shadow-[0_18px_40px_rgba(21,23,28,0.12)]" aria-labelledby={`${id}-h`}>
        <div className="flex flex-col gap-1">
          <h1 id={`${id}-h`} className="text-[24px] font-bold leading-tight m-0">Нэвтрэх</h1>
          <p className="text-ink-2 m-0">Байгууллагаас олгосон имэйл, нууц үгээ оруулна уу.</p>
        </div>
        {state.expired && !error && (
          <p role="status" className="m-0 p-3 rounded-lg bg-warning-soft text-warning font-semibold text-sm">
            Нэвтрэх хугацаа дууссан байна. Дахин нэвтэрнэ үү.
          </p>
        )}
        <div>
          <label className="lbl" htmlFor={`${id}-email`}>Имэйл</label>
          <input
            ref={emailRef}
            id={`${id}-email`}
            className="in"
            type="email"
            inputMode="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={fieldErr.email ? true : undefined}
            aria-describedby={fieldErr.email ? `${id}-email-e` : undefined}
            required
          />
          {fieldErr.email && <p id={`${id}-email-e`} className="err">{fieldErr.email}</p>}
        </div>
        <div>
          <label className="lbl" htmlFor={`${id}-pw`}>Нууц үг</label>
          <PasswordInput
              ref={passRef}
              id={`${id}-pw`}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={fieldErr.password ? true : undefined}
              aria-describedby={fieldErr.password ? `${id}-pw-e` : undefined}
              required
            />
          {fieldErr.password && <p id={`${id}-pw-e`} className="err">{fieldErr.password}</p>}
        </div>
        <div role="alert">{error && <p className="err m-0 text-sm">{error}</p>}</div>
        <button type="submit" className="btn btn-p" disabled={busy} aria-busy={busy}>
          {busy && <BusyMark />}
          {busy ? 'Нэвтэрч байна…' : 'Нэвтрэх'}
        </button>
        <p className="hint m-0">Нууц үгээ мартсан эсвэл бүртгэлгүй бол байгууллагынхаа админд хандана уу.</p>
      </form>
      </div>
      </main>
      <footer className="text-center text-[13px] text-muted px-5 pb-[calc(28px+env(safe-area-inset-bottom))]">© 2026 QR Код Үүсгэгч</footer>
    </div>
  );
}

export default AuthView;
