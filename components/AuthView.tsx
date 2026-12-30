import { PasswordInput } from './ui/PasswordInput';
import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { enabledAuthProviders, supabase, isSupabaseConfigured, SUPABASE_CONFIG_ERROR } from '../services/supabaseClient';
import { apiFetch } from '../lib/api';
import { useSession } from '../lib/profile';
import { Logo } from './ui/icons';
import { ThemeCycleButton } from './ThemeSwitch';
import { LanguageCornerSelect } from './LanguageSwitch';
import { PageLoader, BusyMark } from './ui/Spinner';
import { isEmail } from '../shared/qr/payloads';
import { recovery } from '../lib/recovery';
import { useToast } from './ui/Toast';

import { t, translated } from '../shared/i18n';
export const WRONG_LOGIN = 'Имэйл эсвэл нууц үг буруу байна. Дахин шалгана уу.';
const WRONG = WRONG_LOGIN;

/**
 * Maps a Supabase auth error to a safe message. Everything that could tell an
 * attacker whether an account exists ends up as the same generic text.
 */
export function authErrorMessage(err: unknown): string {
  const e = err as { status?: number; code?: string; name?: string; message?: string } | null;
  if (!e) return t(WRONG);
  if (e.status === 429 || e.code === 'over_request_rate_limit' || e.code === 'over_email_send_rate_limit') {
    return t('Хэт олон оролдлого хийлээ. Хэдэн минут хүлээгээд дахин оролдоно уу.');
  }
  if (e.name === 'AuthRetryableFetchError' || e.status === 0 || /fetch|network/i.test(e.message || '')) {
    return t('Сүлжээний алдаа гарлаа. Интернэтээ шалгаад дахин оролдоно уу.');
  }
  if (typeof e.status === 'number' && e.status >= 500) return t('Системд алдаа гарлаа. Дахин оролдоно уу.');
  return t(WRONG);
}

const MIN_PASSWORD = 8;
const LINK_BTN = 'bg-transparent border-0 p-0 font-semibold text-primary cursor-pointer underline-offset-2 hover:underline';

/** Messages for sign-up. Still never says whether an address already has an account. */
export function signupErrorMessage(err: unknown): string {
  const e = err as { status?: number; code?: string } | null;
  if (e?.code === 'weak_password') return t('Нууц үг хэт сул байна. Үсэг, тоо холилдсон урт нууц үг сонгоно уу.');
  if (e?.code === 'signup_disabled' || e?.code === 'email_provider_disabled') return t('Шинээр бүртгүүлэх одоогоор хаалттай байна.');
  if (e?.code === 'email_address_invalid') return t('Энэ имэйл хаягаар бүртгүүлэх боломжгүй. Өөр хаяг оруулна уу.');
  const msg = authErrorMessage(err);
  return msg === t(WRONG) ? t('Бүртгүүлж чадсангүй. Дахин оролдоно уу.') : msg;
}

/** An error Supabase put in the address after a confirmation or social sign-in link, as a Mongolian message. */
export function linkErrorMessage(hash: string, search: string): string | null {
  const params = new URLSearchParams((hash.startsWith('#') ? hash.slice(1) : hash) || search.replace(/^\?/, ''));
  const code = params.get('error_code') || params.get('error');
  if (!code) return null;
  if (code === 'otp_expired') return t('Баталгаажуулах холбоосын хугацаа дууссан байна. Дахин бүртгүүлж шинэ холбоос авна уу.');
  if (code === 'access_denied') return t('Нэвтрэх зөвшөөрөл өгөөгүй тул цуцлагдлаа.');
  return t('Нэвтэрч чадсангүй. Дахин оролдоно уу.');
}

/** Messages for "forgot password". Never says whether the address has an account. */
export function resetRequestErrorMessage(err: unknown): string | null {
  const msg = authErrorMessage(err);
  // Any answer that is not about the rate limit or the network looks like success.
  return msg === t(WRONG) ? null : msg;
}

/** Messages for setting the new password from a reset link. */
export function newPasswordErrorMessage(err: unknown): string {
  const e = err as { code?: string } | null;
  if (e?.code === 'same_password') return t('Шинэ нууц үг хуучнаасаа өөр байх ёстой.');
  if (e?.code === 'weak_password') return t('Нууц үг хэт сул байна. Үсэг, тоо холилдсон урт нууц үг сонгоно уу.');
  const msg = authErrorMessage(err);
  return msg === t(WRONG) ? t('Нууц үг солигдсонгүй. Шинэ холбоос аваад дахин оролдоно уу.') : msg;
}

/** An error in the address after a reset link, as a Mongolian message. */
export function resetLinkErrorMessage(hash: string, search: string): string | null {
  return linkErrorMessage(hash, search)
    ? t('Нууц үг сэргээх холбоосын хугацаа дууссан эсвэл аль хэдийн ашиглагдсан байна. Шинэ холбоос авна уу.')
    : null;
}

type Mode = 'signin' | 'signup' | 'forgot';

const TITLES: Record<Mode, string> = translated({ signin: 'Нэвтрэх', signup: 'Бүртгүүлэх', forgot: 'Нууц үг сэргээх' });

export function AuthView() {
  const { session, loading } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const state = (location.state ?? {}) as { from?: string; expired?: boolean; mode?: Mode };
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<{ email?: string; password?: string }>({});
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>(state.mode === 'forgot' ? 'forgot' : 'signin');
  const [signup, setSignup] = useState<{ open: boolean; trial_days: number } | null>(null);
  const [providers, setProviders] = useState({ google: false, facebook: false });
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [linkError] = useState(() => linkErrorMessage(window.location.hash, window.location.search));

  useEffect(() => {
    document.title = t('{v} | QR Код Үүсгэгч', { v: TITLES[mode] });
  }, [mode]);

  useEffect(() => {
    let live = true;
    apiFetch<{ open: boolean; trial_days: number }>('/api/signup', { auth: false })
      .then((r) => {
        if (!live || !r.open) return;
        setSignup(r);
        enabledAuthProviders().then((p) => live && setProviders(p));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (loading) return <PageLoader />;
  if (session) {
    const to = state.from && state.from.startsWith('/') && !state.from.startsWith('//') ? state.from : '/dashboard';
    return <Navigate to={to} replace />;
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setFieldErr({});
    setSentTo(null);
  }

  async function social(provider: 'google' | 'facebook') {
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: `${window.location.origin}/dashboard` } });
    if (err) {
      setError(authErrorMessage(err));
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fe: typeof fieldErr = {};
    if (!email.trim()) fe.email = t('Имэйл хаягаа бичнэ үү.');
    else if (!isEmail(email.trim())) fe.email = t('Имэйл хаяг буруу байна. Жишээ нь: ner@example.mn');
    if (mode === 'forgot') {
      // Only the email is asked for.
    } else if (!password) fe.password = t('Нууц үгээ бичнэ үү.');
    else if (mode === 'signup' && password.length < MIN_PASSWORD) fe.password = t('Нууц үг {MIN_PASSWORD}-аас доошгүй тэмдэгттэй байна.', { MIN_PASSWORD });
    setFieldErr(fe);
    if (fe.email) return emailRef.current?.focus();
    if (fe.password) return passRef.current?.focus();
    if (!isSupabaseConfigured) {
      setError(SUPABASE_CONFIG_ERROR);
      return;
    }
    setBusy(true);
    if (mode === 'forgot') {
      try {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        const msg = err ? resetRequestErrorMessage(err) : null;
        if (msg) {
          setError(msg);
          return;
        }
        // Same answer whether or not the address has an account.
        setSentTo(email.trim());
      } catch (err) {
        setError(resetRequestErrorMessage(err) ?? authErrorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (mode === 'signup') {
      try {
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}/login` },
        });
        if (err) {
          setError(signupErrorMessage(err));
          return;
        }
        if (data.session) {
          navigate('/dashboard', { replace: true });
          return;
        }
        // Same answer whether or not the address already had an account.
        setSentTo(email.trim());
        setPassword('');
      } catch (err) {
        setError(signupErrorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (err) {
        setError(authErrorMessage(err));
        setPassword('');
        passRef.current?.focus();
        return;
      }
      recovery.clear();
      navigate(state.from && state.from.startsWith('/') && !state.from.startsWith('//') ? state.from : '/dashboard', { replace: true });
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <form onSubmit={submit} noValidate className="card p-7 flex flex-col gap-4 shadow-[0_18px_40px_rgba(21,23,28,0.12)]" aria-labelledby={`${id}-h`}>
        <div className="flex flex-col gap-1">
          <h1 id={`${id}-h`} className="text-[24px] font-bold leading-tight m-0">{TITLES[mode]}</h1>
          <p className="text-ink-2 m-0">
            {mode === 'signup'
              ? t('Бизнес багцыг {v} хоног үнэгүй туршина. Карт шаардахгүй.', { v: signup?.trial_days ?? 14 })
              : mode === 'forgot'
                ? t('Бүртгэлтэй имэйлээ оруулна уу. Нууц үг шинэчлэх холбоос илгээнэ.')
                : t('Имэйл, нууц үгээрээ нэвтэрнэ үү.')}
          </p>
        </div>
        {linkError && !error && <p role="alert" className="m-0 p-3 rounded-lg bg-danger-soft text-danger font-semibold text-sm">{linkError}</p>}
        {sentTo && (
          <p role="status" className="m-0 p-3 rounded-lg bg-success-soft text-success font-semibold text-sm">
            {mode === 'forgot'
              ? t('{sentTo} бүртгэлтэй бол нууц үг шинэчлэх холбоос илгээлээ. Имэйлээ (Spam хавтсыг ч) шалгаад холбоос дээр дарна уу.', { sentTo })
              : t('{sentTo} хаяг руу баталгаажуулах холбоос илгээлээ. Имэйлээ (Spam хавтсыг ч) шалгаад холбоос дээр дарна уу.', { sentTo })}
          </p>
        )}
        {signup && mode !== 'forgot' && (providers.google || providers.facebook) && (
          <div className="flex flex-col gap-2">
            {providers.google && (
              <button type="button" className="btn btn-s" onClick={() => social('google')} disabled={busy}>{t('Google-ээр үргэлжлүүлэх')}</button>
            )}
            {providers.facebook && (
              <button type="button" className="btn btn-s" onClick={() => social('facebook')} disabled={busy}>{t('Facebook-ээр үргэлжлүүлэх')}</button>
            )}
            <p className="m-0 text-center text-[13px] text-muted">{t('эсвэл имэйлээр')}</p>
          </div>
        )}
        {state.expired && !error && (
          <p role="status" className="m-0 p-3 rounded-lg bg-warning-soft text-warning font-semibold text-sm">
            {t('Нэвтрэх хугацаа дууссан байна. Дахин нэвтэрнэ үү.')}
          </p>
        )}
        <div>
          <label className="lbl" htmlFor={`${id}-email`}>{t('Имэйл')}</label>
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
        {mode !== 'forgot' && (
        <div>
          <label className="lbl" htmlFor={`${id}-pw`}>{t('Нууц үг')}</label>
          <PasswordInput
              ref={passRef}
              id={`${id}-pw`}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={fieldErr.password ? true : undefined}
              aria-describedby={fieldErr.password ? `${id}-pw-e` : undefined}
              required
            />
          {mode === 'signup' && !fieldErr.password && <p className="hint">{t('{MIN_PASSWORD}-аас доошгүй тэмдэгт. Үсэг, тоо холино уу.', { MIN_PASSWORD })}</p>}
          {fieldErr.password && <p id={`${id}-pw-e`} className="err">{fieldErr.password}</p>}
          {mode === 'signin' && (
            <p className="m-0 mt-2 text-right text-sm">
              <button type="button" className={LINK_BTN} onClick={() => switchMode('forgot')}>
                {t('Нууц үгээ мартсан уу?')}
              </button>
            </p>
          )}
        </div>
        )}
        <div role="alert">{error && <p className="err m-0 text-sm">{error}</p>}</div>
        <button type="submit" className="btn btn-p" disabled={busy} aria-busy={busy}>
          {busy && <BusyMark />}
          {mode === 'signup'
            ? busy ? t('Бүртгэж байна…') : t('Бүртгүүлэх')
            : mode === 'forgot'
              ? busy ? t('Илгээж байна…') : t('Холбоос илгээх')
              : busy ? t('Нэвтэрч байна…') : t('Нэвтрэх')}
        </button>
        {mode === 'forgot' ? (
          <p className="m-0 text-sm text-center">
            <button type="button" className={LINK_BTN} onClick={() => switchMode('signin')}>
              {t('Нэвтрэх рүү буцах')}
            </button>
          </p>
        ) : (
          signup && (
            <p className="m-0 text-sm text-center">
              {mode === 'signup' ? t('Бүртгэлтэй юу? ') : t('Бүртгэлгүй юу? ')}
              <button type="button" className={LINK_BTN} onClick={() => switchMode(mode === 'signup' ? 'signin' : 'signup')}>
                {mode === 'signup' ? t('Нэвтрэх') : t('Бүртгүүлэх')}
              </button>
            </p>
          )
        )}
      </form>
    </AuthShell>
  );
}

/** The logo page that wraps sign-in, sign-up and password reset. */
function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-bg relative">
      <div className="absolute right-2 top-[calc(env(safe-area-inset-top)+8px)] flex items-center gap-1">
        <LanguageCornerSelect />
        <ThemeCycleButton />
      </div>
      <main id="main" className="flex-1 flex flex-col items-center px-4 pt-10 pb-10 box-border">
      <div className="w-full max-w-[440px] flex flex-col gap-6">
      <div className="flex flex-col items-center gap-3 text-white text-center">
        <span className="rounded-[26px] shadow-[0_14px_30px_rgba(0,0,0,0.3)] ring-1 ring-white/15">
          <Logo size={88} />
        </span>
        <p className="m-0 font-bold text-[22px] tracking-[-0.01em]">{t('QR Код Үүсгэгч')}</p>
      </div>
      {children}
      </div>
      </main>
      <footer className="text-center text-[13px] text-muted px-5 pb-[calc(28px+env(safe-area-inset-bottom))]">{t('© 2026 QR Код Үүсгэгч')}</footer>
    </div>
  );
}

/** How long the reset page waits for Supabase to accept the link before calling it broken. */
const LINK_WAIT_MS = 8000;

/**
 * Opened from the reset email (/reset-password). Supabase signs the person in
 * from the link; the form appears only after its PASSWORD_RECOVERY event, so
 * an ordinary signed-in visit cannot change the password without the old one.
 */
export function ResetPasswordView() {
  const { session, loading } = useSession();
  const rec = useSyncExternalStore(recovery.subscribe, recovery.get, () => 'none' as const);
  const navigate = useNavigate();
  const toast = useToast();
  const id = useId();
  const [linkError] = useState(() => resetLinkErrorMessage(window.location.hash, window.location.search));
  const [waited, setWaited] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [fieldErr, setFieldErr] = useState<{ password?: string; repeat?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = t('Шинэ нууц үг | QR Код Үүсгэгч');
  }, []);

  useEffect(() => {
    if (rec !== 'link') return;
    const t = setTimeout(() => setWaited(true), LINK_WAIT_MS);
    return () => clearTimeout(t);
  }, [rec]);

  const ready = Boolean(session) && rec === 'confirmed';
  const waiting = !linkError && (loading || (rec === 'link' && !waited));
  const broken = !ready && !waiting;

  useEffect(() => {
    if (broken && rec === 'link') recovery.clear();
  }, [broken, rec]);

  if (!ready && waiting) return <PageLoader />;

  if (!ready) {
    return (
      <AuthShell>
        <div role="alert" className="card p-7 flex flex-col gap-4 shadow-[0_18px_40px_rgba(21,23,28,0.12)]">
          <h1 className="text-[24px] font-bold leading-tight m-0">{t('Холбоос хүчингүй байна')}</h1>
          <p className="text-ink-2 m-0">
            {linkError ?? t('Нууц үг сэргээх холбоос хүчингүй эсвэл хугацаа нь дууссан байна. Шинэ холбоос авна уу.')}
          </p>
          <button type="button" className="btn btn-p" onClick={() => navigate('/login', { replace: true, state: { mode: 'forgot' } })}>
            {t('Шинэ холбоос авах')}
          </button>
        </div>
      </AuthShell>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fe: typeof fieldErr = {};
    if (!password) fe.password = t('Шинэ нууц үгээ бичнэ үү.');
    else if (password.length < MIN_PASSWORD) fe.password = t('Нууц үг {MIN_PASSWORD}-аас доошгүй тэмдэгттэй байна.', { MIN_PASSWORD });
    if (!fe.password && repeat !== password) fe.repeat = t('Хоёр нууц үг таарахгүй байна.');
    setFieldErr(fe);
    if (fe.password) return passRef.current?.focus();
    if (fe.repeat) return repeatRef.current?.focus();
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) {
        setError(newPasswordErrorMessage(err));
        return;
      }
      recovery.clear();
      toast.success(t('Нууц үг шинэчлэгдлээ.'));
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(newPasswordErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <form onSubmit={submit} noValidate className="card p-7 flex flex-col gap-4 shadow-[0_18px_40px_rgba(21,23,28,0.12)]" aria-labelledby={`${id}-h`}>
        <div className="flex flex-col gap-1">
          <h1 id={`${id}-h`} className="text-[24px] font-bold leading-tight m-0">{t('Шинэ нууц үг')}</h1>
          <p className="text-ink-2 m-0">{session?.user.email ? t('{email} бүртгэлийн шинэ нууц үгээ оруулна уу.', { email: session.user.email }) : t('Шинэ нууц үгээ оруулна уу.')}</p>
        </div>
        <div>
          <label className="lbl" htmlFor={`${id}-pw`}>{t('Шинэ нууц үг')}</label>
          <PasswordInput
            ref={passRef}
            id={`${id}-pw`}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={fieldErr.password ? true : undefined}
            aria-describedby={fieldErr.password ? `${id}-pw-e` : `${id}-pw-h`}
            required
          />
          {fieldErr.password
            ? <p id={`${id}-pw-e`} className="err">{fieldErr.password}</p>
            : <p id={`${id}-pw-h`} className="hint">{t('{MIN_PASSWORD}-аас доошгүй тэмдэгт. Үсэг, тоо холино уу.', { MIN_PASSWORD })}</p>}
        </div>
        <div>
          <label className="lbl" htmlFor={`${id}-rp`}>{t('Шинэ нууц үгээ давтах')}</label>
          <PasswordInput
            ref={repeatRef}
            id={`${id}-rp`}
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            aria-invalid={fieldErr.repeat ? true : undefined}
            aria-describedby={fieldErr.repeat ? `${id}-rp-e` : undefined}
            required
          />
          {fieldErr.repeat && <p id={`${id}-rp-e`} className="err">{fieldErr.repeat}</p>}
        </div>
        <div role="alert">{error && <p className="err m-0 text-sm">{error}</p>}</div>
        <button type="submit" className="btn btn-p" disabled={busy} aria-busy={busy}>
          {busy && <BusyMark />}
          {busy ? t('Хадгалж байна…') : t('Нууц үг хадгалах')}
        </button>
      </form>
    </AuthShell>
  );
}

export default AuthView;
