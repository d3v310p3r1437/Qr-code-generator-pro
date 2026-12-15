import React, { useEffect, useId, useRef, useState } from 'react';
import { apiFetch, ApiError, mapError } from '../lib/api';
import { ALL_TYPES, isEmail, type QrType } from '../shared/qr/payloads';
import type { AdminUser } from '../types';
import { Dialog } from './ui/Dialog';
import { dateInputToEndOfDayIso, isoToDateInput, TYPE_LABELS } from './qrMeta';

interface Props {
  open: boolean;
  /** null = create a new user */
  user: AdminUser | null;
  /** The signed-in admin, who may not demote themselves here. */
  selfId: string;
  onClose: () => void;
  onSaved: (user: AdminUser | null, created: boolean) => void;
}

type Errors = Partial<Record<'email' | 'password' | 'qr_limit' | 'expires_at' | 'allowed_qr_types' | 'form', string>>;

export function EditUserModal({ open, user, selfId, onClose, onSaved }: Props) {
  const id = useId();
  const creating = user === null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [limit, setLimit] = useState('10');
  const [expires, setExpires] = useState('');
  const [types, setTypes] = useState<QrType[]>([...ALL_TYPES]);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setEmail(user?.email ?? '');
    setPassword('');
    setShowPw(false);
    setRole(user?.role ?? 'user');
    setLimit(String(user?.qr_limit ?? 10));
    setExpires(isoToDateInput(user?.expires_at));
    setTypes(user?.allowed_qr_types && user.allowed_qr_types.length ? [...user.allowed_qr_types] : [...ALL_TYPES]);
    setErrors({});
  }, [open, user]);

  function toggleType(t: QrType) {
    setTypes((list) => (list.includes(t) ? list.filter((x) => x !== t) : [...list, t]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const fe: Errors = {};
    if (creating) {
      if (!isEmail(email.trim())) fe.email = 'Имэйл хаяг буруу байна.';
      if (password.length < 8) fe.password = 'Нууц үг 8-аас доошгүй тэмдэгттэй байна.';
    }
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 0 || n > 100000) fe.qr_limit = 'QR кодын хязгаарыг 0-ээс 100 000 хүртэлх бүхэл тоогоор бичнэ үү.';
    const exp = expires ? dateInputToEndOfDayIso(expires) : null;
    if (expires && !exp) fe.expires_at = 'Огноо буруу байна.';
    if (types.length === 0) fe.allowed_qr_types = 'Дор хаяж нэг төрөл сонгоно уу.';
    setErrors(fe);
    if (Object.keys(fe).length) {
      const firstKey = (['email', 'password', 'qr_limit', 'expires_at', 'allowed_qr_types'] as const).find((k) => fe[k]);
      document.getElementById(`${id}-${firstKey}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const allowed = types.length === ALL_TYPES.length ? null : ALL_TYPES.filter((t) => types.includes(t));
      if (creating) {
        const res = await apiFetch<unknown>('/api/admin/users', {
          method: 'POST',
          body: { email: email.trim(), password, role, qr_limit: n, allowed_qr_types: allowed, expires_at: exp },
        });
        onSaved(isAdminUser(res) ? res : isAdminUser((res as { user?: unknown })?.user) ? (res as { user: AdminUser }).user : null, true);
      } else {
        const body = { role: user!.id === selfId ? undefined : role, qr_limit: n, allowed_qr_types: allowed, expires_at: exp };
        const res = await apiFetch<unknown>(`/api/admin/users/${encodeURIComponent(user!.id)}`, { method: 'PATCH', body });
        onSaved(isAdminUser(res) ? { ...user!, ...res } : { ...user!, ...body, role: body.role ?? user!.role }, false);
      }
    } catch (err) {
      const next: Errors = { form: mapError(err) };
      if (err instanceof ApiError && err.fields) {
        for (const k of ['email', 'password', 'qr_limit', 'expires_at', 'allowed_qr_types'] as const) {
          if (err.fields[k]) next[k] = err.fields[k];
        }
      }
      if (err instanceof ApiError && err.code === 'conflict') next.email = 'Энэ имэйлээр бүртгэл аль хэдийн байна.';
      setErrors(next);
    } finally {
      setBusy(false);
    }
  }

  const desc = (k: keyof Errors, hint?: string) =>
    [hint ? `${id}-${k}-h` : '', errors[k] ? `${id}-${k}-e` : ''].filter(Boolean).join(' ') || undefined;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={busy}
      wide
      initialFocusRef={firstRef}
      title={creating ? 'Шинэ хэрэглэгч бүртгэх' : 'Хэрэглэгчийн эрх засах'}
      description={creating ? 'Хэрэглэгч энэ имэйл, нууц үгээр нэвтэрнэ. Нууц үгийг түүнд тусад нь дамжуулна уу.' : user?.email}
    >
      <form id={`${id}-form`} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {creating && (
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div>
              <label className="lbl" htmlFor={`${id}-email`}>Имэйл</label>
              <input ref={firstRef} id={`${id}-email`} className="in" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={errors.email ? true : undefined} aria-describedby={desc('email')} />
              {errors.email && <p id={`${id}-email-e`} className="err">{errors.email}</p>}
            </div>
            <div>
              <label className="lbl" htmlFor={`${id}-password`}>Анхны нууц үг</label>
              <div className="flex gap-2">
                <input id={`${id}-password`} className="in" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={errors.password ? true : undefined} aria-describedby={desc('password', 'h')} />
                <button type="button" className="btn btn-s flex-none" aria-pressed={showPw} aria-controls={`${id}-password`} onClick={() => setShowPw((v) => !v)}>{showPw ? 'Нуух' : 'Харуулах'}</button>
              </div>
              <p id={`${id}-password-h`} className="hint">8-аас доошгүй тэмдэгт.</p>
              {errors.password && <p id={`${id}-password-e`} className="err">{errors.password}</p>}
            </div>
          </div>
        )}
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <div>
            <label className="lbl" htmlFor={`${id}-role`}>Эрх</label>
            <select id={`${id}-role`} className="in" value={role} onChange={(e) => setRole(e.target.value as 'user' | 'admin')} disabled={!creating && user?.id === selfId} aria-describedby={!creating && user?.id === selfId ? `${id}-role-h` : undefined}>
              <option value="user">Хэрэглэгч</option>
              <option value="admin">Админ</option>
            </select>
            {!creating && user?.id === selfId && <p id={`${id}-role-h`} className="hint">Өөрийн эрхийг өөрчлөх боломжгүй.</p>}
          </div>
          <div>
            <label className="lbl" htmlFor={`${id}-qr_limit`}>QR кодын хязгаар</label>
            <input ref={creating ? undefined : firstRef} id={`${id}-qr_limit`} className="in" type="number" min={0} max={100000} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} aria-invalid={errors.qr_limit ? true : undefined} aria-describedby={desc('qr_limit')} />
            {errors.qr_limit && <p id={`${id}-qr_limit-e`} className="err">{errors.qr_limit}</p>}
          </div>
          <div>
            <label className="lbl" htmlFor={`${id}-expires_at`}>Эрх дуусах огноо</label>
            <input id={`${id}-expires_at`} className="in" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} aria-invalid={errors.expires_at ? true : undefined} aria-describedby={desc('expires_at', 'h')} />
            <p id={`${id}-expires_at-h`} className="hint">Хоосон бол хугацаагүй. Тухайн өдрийн 23:59 хүртэл (Улаанбаатарын цагаар).</p>
            {errors.expires_at && <p id={`${id}-expires_at-e`} className="err">{errors.expires_at}</p>}
          </div>
        </div>
        <fieldset className="border-0 m-0 p-0 min-w-0" aria-describedby={errors.allowed_qr_types ? `${id}-allowed_qr_types-e` : undefined}>
          <legend className="lbl p-0">Үүсгэж болох QR төрөл</legend>
          <div className="flex flex-wrap gap-2 mb-2">
            <button id={`${id}-allowed_qr_types`} type="button" className="btn btn-s btn-sm" onClick={() => setTypes([...ALL_TYPES])}>Бүгдийг сонгох</button>
            <button type="button" className="btn btn-s btn-sm" onClick={() => setTypes([])}>Бүгдийг болих</button>
          </div>
          <div className="grid gap-x-4 gap-y-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            {ALL_TYPES.map((t) => (
              <label key={t} className="flex gap-2.5 items-center min-h-11">
                <input type="checkbox" className="w-[18px] h-[18px]" checked={types.includes(t)} onChange={() => toggleType(t)} />
                {TYPE_LABELS[t]}
              </label>
            ))}
          </div>
          {errors.allowed_qr_types && <p id={`${id}-allowed_qr_types-e`} className="err">{errors.allowed_qr_types}</p>}
        </fieldset>
        <div role="alert">{errors.form && <p className="err m-0">{errors.form}</p>}</div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-s" onClick={onClose} disabled={busy}>Болих</button>
          <button type="submit" className="btn btn-p" disabled={busy} aria-busy={busy}>
            {busy ? 'Хадгалж байна…' : creating ? 'Бүртгэх' : 'Хадгалах'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function isAdminUser(v: unknown): v is AdminUser {
  return !!v && typeof v === 'object' && typeof (v as AdminUser).id === 'string' && typeof (v as AdminUser).email === 'string';
}

export default EditUserModal;
