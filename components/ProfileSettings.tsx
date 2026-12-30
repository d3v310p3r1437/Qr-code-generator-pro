import { InstallHint } from './InstallHint';
import { ThemeSwitch } from './ThemeSwitch';
import { LanguageSelect } from './LanguageSwitch';
import { PasswordInput } from './ui/PasswordInput';
import React, { useEffect, useId, useRef, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { useRequiredMe } from '../lib/profile';
import { daysUntil, fmtDate, typeLabel, usageText } from './qrMeta';
import { authErrorMessage, WRONG_LOGIN } from './AuthView';
import { BusyMark } from './ui/Spinner';
import { Link } from 'react-router-dom';

import { t } from '../shared/i18n';
const MIN_LEN = 8;

function updateErrorMessage(err: unknown): string {
  const e = err as { code?: string; status?: number } | null;
  if (e?.code === 'weak_password') return t('Нууц үг хэт сул байна. Үсэг, тоо холилдсон урт нууц үг сонгоно уу.');
  if (e?.code === 'same_password') return t('Шинэ нууц үг одоогийнхоос өөр байх ёстой.');
  if (e?.code === 'reauthentication_needed') return t('Аюулгүй байдлын үүднээс дахин нэвтэрч байгаад солино уу.');
  const msg = authErrorMessage(err);
  return msg === t(WRONG_LOGIN) ? t('Нууц үгийг сольж чадсангүй. Дахин оролдоно уу.') : msg;
}

/** Account summary and password change. */
export function ProfileSettings() {
  const me = useRequiredMe();
  const id = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const refs = { current: useRef<HTMLInputElement>(null), next: useRef<HTMLInputElement>(null), confirm: useRef<HTMLInputElement>(null) };

  useEffect(() => {
    document.title = t('Тохиргоо | QR Код Үүсгэгч');
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    const fe: typeof errors = {};
    if (!current) fe.current = t('Одоогийн нууц үгээ бичнэ үү.');
    if (next.length < MIN_LEN) fe.next = t('Шинэ нууц үг {MIN_LEN}-аас доошгүй тэмдэгттэй байна.', { MIN_LEN });
    else if (next === current) fe.next = t('Шинэ нууц үг одоогийнхоос өөр байх ёстой.');
    if (!fe.next && confirm !== next) fe.confirm = t('Давтан бичсэн нууц үг таарахгүй байна.');
    setErrors(fe);
    const firstBad = (['current', 'next', 'confirm'] as const).find((k) => fe[k]);
    if (firstBad) {
      refs[firstBad].current?.focus();
      return;
    }
    setBusy(true);
    try {
      // Confirm the current password before changing it, so an unattended
      // signed-in browser is not enough to take over the account.
      const check = await supabase.auth.signInWithPassword({ email: me.email, password: current });
      if (check.error) {
        setErrors({ current: check.error.status === 429 ? authErrorMessage(check.error) : t('Одоогийн нууц үг буруу байна.') });
        refs.current.current?.focus();
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: next });
      if (error) {
        setResult({ ok: false, text: updateErrorMessage(error) });
        return;
      }
      setCurrent('');
      setNext('');
      setConfirm('');
      setResult({ ok: true, text: t('Нууц үг амжилттай солигдлоо. Дараагийн удаа шинэ нууц үгээрээ нэвтэрнэ.') });
    } catch (err) {
      setResult({ ok: false, text: updateErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const left = me.expires_at ? daysUntil(me.expires_at) : null;
  const field = (key: 'current' | 'next' | 'confirm', label: string, value: string, set: (v: string) => void, auto: string, hint?: string) => (
    <div>
      <label className="lbl" htmlFor={`${id}-${key}`}>{label}</label>
      <PasswordInput
        ref={refs[key]}
        id={`${id}-${key}`}
        shown={show}
        onShownChange={setShow}
        autoComplete={auto}
        value={value}
        onChange={(e) => set(e.target.value)}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={[hint ? `${id}-${key}-h` : '', errors[key] ? `${id}-${key}-e` : ''].filter(Boolean).join(' ') || undefined}
      />
      {hint && <p id={`${id}-${key}-h`} className="hint">{hint}</p>}
      {errors[key] && <p id={`${id}-${key}-e`} className="err">{errors[key]}</p>}
    </div>
  );

  return (
    <div className="flex flex-col gap-6 max-w-[720px]">
      <h1 className="text-[31px] leading-tight font-bold m-0">{t('Тохиргоо')}</h1>

      <section className="card p-6 flex flex-col gap-4" aria-labelledby={`${id}-acc`}>
        <h2 id={`${id}-acc`} className="text-xl font-bold m-0">{t('Миний бүртгэл')}</h2>
        <dl className="grid gap-x-6 gap-y-3 m-0" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <div><dt className="text-[13px] font-semibold text-ink-2">{t('Имэйл')}</dt><dd className="m-0 break-all">{me.email}</dd></div>
          <div><dt className="text-[13px] font-semibold text-ink-2">{t('Эрх')}</dt><dd className="m-0">{me.role === 'admin' ? t('Админ') : t('Хэрэглэгч')}</dd></div>
          <div><dt className="text-[13px] font-semibold text-ink-2">{t('QR кодын хязгаар')}</dt><dd className="m-0">{usageText(me.qr_limit, me.qr_count)}</dd></div>
          <div>
            <dt className="text-[13px] font-semibold text-ink-2">{t('Эрхийн хугацаа')}</dt>
            <dd className="m-0">{me.expires_at ? `${fmtDate(me.expires_at)}${left != null && left > 0 ? t(' ({left} хоног үлдсэн)', { left }) : ''}` : t('Хугацаагүй')}</dd>
            {me.role !== 'admin' && <dd className="m-0 mt-1"><Link to="/billing" className="text-primary font-semibold">{t('Багц, сунгалт')}</Link></dd>}
          </div>
        </dl>
        <div>
          <p className="text-[13px] font-semibold text-ink-2 m-0 mb-1">{t('Үүсгэх боломжтой төрөл')}</p>
          <p className="m-0 text-sm">{me.allowed_qr_types && me.allowed_qr_types.length ? me.allowed_qr_types.map(typeLabel).join(', ') : t('Бүх төрөл')}</p>
        </div>
      </section>

      <section className="card p-6 flex flex-col gap-3" aria-labelledby={`${id}-look`}>
        <div>
          <h2 id={`${id}-look`} className="text-xl font-bold m-0">{t('Харагдах байдал')}</h2>
          <p className="text-sm text-ink-2 m-0">{t('«Систем» нь утас, компьютерынхаа тохиргоог дагана. Сонголт энэ төхөөрөмж дээр хадгалагдана.')}</p>
        </div>
        <ThemeSwitch label={t('Харагдах байдал')} />
      </section>

      <section className="card p-6 flex flex-col gap-3" aria-labelledby={`${id}-lang`}>
        <div>
          <h2 id={`${id}-lang`} className="text-xl font-bold m-0">{t('Хэл')}</h2>
          <p className="text-sm text-ink-2 m-0">{t('Сонгосон хэл таны бүртгэлд хадгалагдаж, бүх төхөөрөмж дээр ижил хэлээр нээгдэнэ.')}</p>
        </div>
        <LanguageSelect hideLabel />
      </section>

      <section className="card p-6 flex flex-col gap-3" aria-labelledby={`${id}-app`}>
        <div>
          <h2 id={`${id}-app`} className="text-xl font-bold m-0">{t('Утсандаа апп болгон суулгах')}</h2>
          <p className="text-sm text-ink-2 m-0">{t('Нүүр дэлгэцэнд нэмбэл бусад апп шиг нэг товшилтоор, бүтэн дэлгэцээр нээгдэнэ.')}</p>
        </div>
        <InstallHint inline />
      </section>

      <section className="card p-6" aria-labelledby={`${id}-pw`}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div>
            <h2 id={`${id}-pw`} className="text-xl font-bold m-0">{t('Нууц үг солих')}</h2>
            <p className="text-sm text-ink-2 m-0">{t('Аюулгүй байдлын үүднээс одоогийн нууц үгээ эхлээд оруулна.')}</p>
          </div>
          {field('current', t('Одоогийн нууц үг'), current, setCurrent, 'current-password')}
          {field('next', t('Шинэ нууц үг'), next, setNext, 'new-password', t('{MIN_LEN}-аас доошгүй тэмдэгт. Үсэг, тоо холино уу.', { MIN_LEN }))}
          {field('confirm', t('Шинэ нууц үгээ давтах'), confirm, setConfirm, 'new-password')}
          <div role="status">
            {result?.ok && <p className="m-0 p-3 rounded-lg font-semibold text-sm bg-success-soft text-success">{result.text}</p>}
          </div>
          <div role="alert">
            {result && !result.ok && <p className="m-0 p-3 rounded-lg font-semibold text-sm bg-danger-soft text-danger">{result.text}</p>}
          </div>
          <div>
            <button type="submit" className="btn btn-p" disabled={busy} aria-busy={busy}>{busy && <BusyMark />}{busy ? t('Сольж байна…') : t('Нууц үг солих')}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default ProfileSettings;
