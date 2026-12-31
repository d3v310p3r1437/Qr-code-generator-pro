import React, { useCallback, useEffect, useId, useState } from 'react';
import { apiFetch, mapError } from '../lib/api';
import type { AdminBillingClaim, AdminUserBilling, BillingConfig, BillingInfo } from '../lib/apiTypes';
import { supabase } from '../services/supabaseClient';
import { claimStatusLabel, claimWhat, eventLabel, fmtMnt, revenue, statusLabel, type Tone } from './billingMeta';
import { fmtDate, fmtDateTime } from './qrMeta';
import { bankAccountError } from '../shared/billing/bankAccount';
import { ConfirmDialog, Dialog } from './ui/Dialog';
import { BusyMark, Spinner } from './ui/Spinner';
import { useToast } from './ui/Toast';

import { getLang, t, translated } from '../shared/i18n';
const PLAN_NAMES: Record<string, string> = translated({ free: 'Үнэгүй', basic: 'Энгийн', business: 'Бизнес' });
const planName = (code: string) => PLAN_NAMES[code] ?? code;

function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  const cls = tone === 'ok' ? 'chip-ok' : tone === 'warn' ? 'chip-warn' : tone === 'bad' ? 'chip-bad' : 'chip-muted';
  return <span className={`chip ${cls}`}>{children}</span>;
}

function ErrorBox({ text }: { text: string | null }) {
  return <div role="alert">{text && <p className="m-0 p-3 rounded-lg font-semibold text-sm bg-danger-soft text-danger">{text}</p>}</div>;
}

// ------------------------------------------------------------------ payment claims

type ClaimFilter = 'pending' | 'approved' | 'rejected' | 'all';
const FILTERS: [ClaimFilter, string][] = translated([['pending', 'Шалгах'], ['approved', 'Баталсан'], ['rejected', 'Татгалзсан'], ['all', 'Бүгд']]);

function ApproveDialog({ claim, onClose, onDone }: { claim: AdminBillingClaim | null; onClose: () => void; onDone: () => void }) {
  const id = useId();
  const [paid, setPaid] = useState('');
  const [months, setMonths] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!claim) return;
    setPaid(String(claim.amount_mnt));
    setMonths(claim.kind === 'renew' ? String(claim.months) : '');
    setNote('');
    setError(null);
  }, [claim]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!claim) return;
    const paidN = Number(paid.replace(/[\s,]/g, ''));
    const monthsN = Number(months);
    if (!Number.isInteger(paidN) || paidN < 0) return setError(t('Орсон дүнг бүхэл тоогоор бичнэ үү.'));
    if (claim.kind === 'renew' && (!Number.isInteger(monthsN) || monthsN < 1 || monthsN > 24)) return setError(t('Сарын тоо 1–24 байна.'));
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/admin/billing/claims/${encodeURIComponent(claim.id)}/approve`, {
        method: 'POST',
        body: {
          paid_mnt: paidN,
          ...(claim.kind === 'renew' && monthsN !== claim.months ? { months: monthsN } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      onDone();
    } catch (err) {
      setError(mapError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={!!claim}
      onClose={onClose}
      busy={busy}
      title={t('Төлбөр батлах')}
      description={claim ? t('{v}: {claimWhat}, {fmtMnt}, гүйлгээний утга {reference}', { v: claim.email ?? '', claimWhat: claimWhat(claim, planName), fmtMnt: fmtMnt(claim.amount_mnt), reference: claim.reference }) : undefined}
    >
      <form id={`${id}-f`} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="m-0 text-sm text-ink-2">{t('Дансны хуулгаас')}{' '}<strong>{claim?.reference}</strong>{' '}{t('утгатай гүйлгээ орсныг шалгаад батална уу.')}</p>
        <div>
          <label className="lbl" htmlFor={`${id}-paid`}>{t('Данс руу орсон дүн (₮)')}</label>
          <input id={`${id}-paid`} className="in" inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value)} />
          <p className="hint">{t('Орлогын тайланд энэ дүн бичигдэнэ.')}</p>
        </div>
        {claim?.kind === 'renew' && (
          <div>
            <label className="lbl" htmlFor={`${id}-months`}>{t('Сунгах сар')}</label>
            <input id={`${id}-months`} className="in" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
            <p className="hint">{t('Хүсэлтэд {months} сар гэж байна. Өөр дүн орсон бол өөрчилж болно.', { months: claim.months })}</p>
          </div>
        )}
        <div>
          <label className="lbl" htmlFor={`${id}-note`}>{t('Тэмдэглэл (заавал биш)')}</label>
          <input id={`${id}-note`} className="in" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <ErrorBox text={error} />
        <div className="flex flex-wrap gap-2 justify-end">
          <button type="button" className="btn btn-s" onClick={onClose} disabled={busy}>{t('Болих')}</button>
          <button type="submit" className="btn btn-p" disabled={busy} aria-busy={busy}>{busy && <BusyMark />}{t('Батлах')}</button>
        </div>
      </form>
    </Dialog>
  );
}

function RejectDialog({ claim, onClose, onDone }: { claim: AdminBillingClaim | null; onClose: () => void; onDone: () => void }) {
  const id = useId();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNote('');
    setError(null);
  }, [claim]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!claim) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/admin/billing/claims/${encodeURIComponent(claim.id)}/reject`, { method: 'POST', body: note.trim() ? { note: note.trim() } : {} });
      onDone();
    } catch (err) {
      setError(mapError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!claim} onClose={onClose} busy={busy} title={t('Хүсэлт татгалзах')} description={claim ? `${claim.email ?? ''}: ${claimWhat(claim, planName)}, ${fmtMnt(claim.amount_mnt)}` : undefined}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div>
          <label className="lbl" htmlFor={`${id}-note`}>{t('Шалтгаан')}</label>
          <input id={`${id}-note`} className="in" maxLength={500} placeholder={t('Жишээ нь: мөнгө ороогүй')} value={note} onChange={(e) => setNote(e.target.value)} />
          <p className="hint">{t('Хэрэглэгч «Миний багц» хуудасныхаа түүхэнд үүнийг харна.')}</p>
        </div>
        <ErrorBox text={error} />
        <div className="flex flex-wrap gap-2 justify-end">
          <button type="button" className="btn btn-s" onClick={onClose} disabled={busy}>{t('Болих')}</button>
          <button type="submit" className="btn btn-d" disabled={busy} aria-busy={busy}>{busy && <BusyMark />}{t('Татгалзах')}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** «Төлбөр» tab: claims to check, approve or reject, and what came in. */
export function ClaimsPanel({ onPending }: { onPending?: (n: number) => void }) {
  const toast = useToast();
  const [filter, setFilter] = useState<ClaimFilter>('pending');
  const [rows, setRows] = useState<AdminBillingClaim[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [money, setMoney] = useState<{ month: number; total: number } | null>(null);
  const [approving, setApproving] = useState<AdminBillingClaim | null>(null);
  const [rejecting, setRejecting] = useState<AdminBillingClaim | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const [list, approved] = await Promise.all([
        apiFetch<AdminBillingClaim[]>(`/api/admin/billing/claims?status=${filter}`),
        apiFetch<AdminBillingClaim[]>('/api/admin/billing/claims?status=approved'),
      ]);
      setRows(list);
      setMoney(revenue(approved));
      if (filter === 'pending') onPending?.(list.length);
    } catch (err) {
      setError(mapError(err));
    }
  }, [filter, onPending]);

  useEffect(() => {
    load();
  }, [load]);

  function done(text: string) {
    setApproving(null);
    setRejecting(null);
    toast.success(text);
    load();
  }

  return (
    <div className="flex flex-col gap-4">
      {money && (
        <div className="grid gap-3 grid-cols-2 max-w-[520px]">
          <div className="card p-4">
            <p className="m-0 text-[13px] font-semibold text-ink-2">{t('Энэ сарын орлого')}</p>
            <p className="m-0 stat-num text-2xl font-bold tabular-nums">{fmtMnt(money.month)}</p>
          </div>
          <div className="card p-4">
            <p className="m-0 text-[13px] font-semibold text-ink-2">{t('Нийт орлого')}</p>
            <p className="m-0 stat-num text-2xl font-bold tabular-nums">{fmtMnt(money.total)}</p>
          </div>
        </div>
      )}
      <div role="radiogroup" aria-label={t('Хүсэлтийн төлөв')} className="flex flex-wrap gap-2">
        {FILTERS.map(([k, label]) => (
          <label className="opt" key={k}>
            <input type="radio" name="claim-filter" value={k} checked={filter === k} onChange={() => setFilter(k)} />
            <span className="opt-pill">{label}</span>
          </label>
        ))}
      </div>

      {error && (
        <div role="alert" className="card p-6 flex flex-col gap-3">
          <p className="m-0">{error}</p>
          <div><button type="button" className="btn btn-s" onClick={load}>{t('Дахин оролдох')}</button></div>
        </div>
      )}
      {!rows && !error && <div className="card p-6"><Spinner label={t('Хүсэлтүүдийг ачаалж байна…')} /></div>}
      {rows && rows.length === 0 && <p className="card p-6 m-0 text-ink-2">{filter === 'pending' ? t('Шалгах хүсэлт алга.') : t('Хүсэлт алга.')}</p>}
      {rows && rows.length > 0 && (
        <ul className="list-none m-0 p-0 flex flex-col gap-3">
          {rows.map((c) => {
            const s = claimStatusLabel(c.status);
            return (
              <li key={c.id} className="card p-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex-1 min-w-[220px]">
                  <p className="m-0 font-semibold break-all">{c.email ?? t('Устсан хэрэглэгч')}</p>
                  <p className="m-0 text-sm">{claimWhat(c, planName)} · <strong className="tabular-nums">{fmtMnt(c.paid_mnt ?? c.amount_mnt)}</strong></p>
                  <p className="m-0 text-[13px] text-muted">
                    {t('Утга:')}{' '}<span className="font-semibold text-ink-2">{c.reference}</span> · {fmtDateTime(c.created_at)}
                    {c.decision_note ? ` · ${c.decision_note}` : ''}
                  </p>
                </div>
                {c.status === 'pending' ? (
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-s btn-sm" onClick={() => setRejecting(c)} aria-label={t('{email}: татгалзах', { email: c.email })}>{t('Татгалзах')}</button>
                    <button type="button" className="btn btn-p btn-sm" onClick={() => setApproving(c)} aria-label={t('{email}: батлах', { email: c.email })}>{t('Батлах')}</button>
                  </div>
                ) : (
                  <Chip tone={s.tone}>{s.text}</Chip>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ApproveDialog claim={approving} onClose={() => setApproving(null)} onDone={() => done(t('Төлбөр батлагдлаа, эрх сунгагдлаа'))} />
      <RejectDialog claim={rejecting} onClose={() => setRejecting(null)} onDone={() => done(t('Хүсэлт татгалзагдлаа'))} />
    </div>
  );
}

// ------------------------------------------------------------------ one person's billing

type BlockAction = 'suspend' | 'resume' | 'revoke' | 'restore';
const BLOCK_TEXT: Record<BlockAction, { label: string; ask: string; body: string; danger: boolean }> = translated({
  suspend: { label: 'Түр хаах', ask: 'Бүртгэлийг түр хаах уу?', body: 'Шинээр үүсгэх, засах боломжгүй болно. Хэвлэсэн QR кодууд уншигдсаар байна. Дараа нь дахин нээж болно.', danger: true },
  resume: { label: 'Дахин нээх', ask: 'Бүртгэлийг дахин нээх үү?', body: 'Төлсөн хугацаа нь хэвээр сэргэнэ.', danger: false },
  revoke: { label: 'Цуцлах', ask: 'Эрхийг цуцлах уу?', body: 'Залилан, давхар бүртгэл зэрэгт хэрэглэнэ. Сэргээх боломжтой.', danger: true },
  restore: { label: 'Сэргээх', ask: 'Цуцалсан эрхийг сэргээх үү?', body: 'Төлсөн хугацаа нь хэвээр сэргэнэ.', danger: false },
});

/** Billing of one person: state, bonus days, suspend or revoke, and the history. */
export function UserBillingDialog({ user, onClose, onChanged }: { user: { id: string; email: string } | null; onClose: () => void; onChanged: () => void }) {
  const id = useId();
  const toast = useToast();
  const [data, setData] = useState<AdminUserBilling | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState('7');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [asking, setAsking] = useState<BlockAction | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      setData(await apiFetch<AdminUserBilling>(`/api/admin/billing/users/${encodeURIComponent(user.id)}`));
    } catch (err) {
      setError(mapError(err));
    }
  }, [user]);

  useEffect(() => {
    setData(null);
    setDays('7');
    setNote('');
    setActionError(null);
    load();
  }, [load]);

  async function bonus(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 366) return setActionError(t('Хоногийн тоо 1–366 байна.'));
    setBusy(true);
    setActionError(null);
    try {
      await apiFetch(`/api/admin/billing/users/${encodeURIComponent(user.id)}/bonus`, { method: 'POST', body: { days: n, ...(note.trim() ? { note: note.trim() } : {}) } });
      toast.success(t('{n} хоног нэмэгдлээ', { n }));
      setNote('');
      await load();
      onChanged();
    } catch (err) {
      setActionError(mapError(err));
    } finally {
      setBusy(false);
    }
  }

  async function block(action: BlockAction) {
    if (!user) return;
    await apiFetch(`/api/admin/billing/users/${encodeURIComponent(user.id)}/status`, { method: 'POST', body: { action } });
    setAsking(null);
    toast.success(t('Хадгалагдлаа'));
    await load();
    onChanged();
  }

  const sub = data?.subscription ?? null;
  const st = sub ? statusLabel(sub.revoked ? 'revoked' : sub.suspended ? 'suspended' : sub.status) : null;
  const actions: BlockAction[] = sub ? [sub.suspended ? 'resume' : 'suspend', sub.revoked ? 'restore' : 'revoke'] : [];

  return (
    <>
      <Dialog open={!!user && !asking} onClose={onClose} busy={busy} wide title={t('Төлбөр, эрх')} description={user?.email}>
        {error && <ErrorBox text={error} />}
        {!data && !error && <Spinner label={t('Ачаалж байна…')} />}
        {data && !sub && <p className="m-0 text-ink-2">{t('Энэ бүртгэлд төлбөрийн мэдээлэл алга (админ эсвэл migration 0014-өөс өмнөх).')}</p>}
        {sub && st && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="m-0 font-bold text-lg flex-1">{sub.plan_name}</p>
              <Chip tone={st.tone}>{st.text}</Chip>
            </div>
            <dl className="grid gap-x-6 gap-y-2 m-0 text-sm" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
              <div><dt className="text-[13px] font-semibold text-ink-2">{t('Эрх дуусах')}</dt><dd className="m-0">{sub.unlimited ? t('Хугацаагүй') : fmtDate(sub.access_until) || '—'}</dd></div>
              <div><dt className="text-[13px] font-semibold text-ink-2">{t('Динамик QR хязгаар')}</dt><dd className="m-0">{sub.qr_limit ?? '—'}</dd></div>
              <div><dt className="text-[13px] font-semibold text-ink-2">{t('Гүйлгээний утга')}</dt><dd className="m-0 font-semibold">{sub.reference}</dd></div>
              <div><dt className="text-[13px] font-semibold text-ink-2">{t('Сүүлд төлсөн')}</dt><dd className="m-0">{sub.last_paid_at ? fmtDate(sub.last_paid_at) : '—'}</dd></div>
            </dl>

            {!sub.unlimited && (
              <form onSubmit={bonus} noValidate className="flex flex-wrap items-end gap-3">
                <div className="w-[110px]">
                  <label className="lbl" htmlFor={`${id}-days`}>{t('Бонус хоног')}</label>
                  <input id={`${id}-days`} className="in" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
                </div>
                <div className="flex-1 min-w-[180px]">
                  <label className="lbl" htmlFor={`${id}-note`}>{t('Тэмдэглэл')}</label>
                  <input id={`${id}-note`} className="in" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
                <button type="submit" className="btn btn-s" disabled={busy} aria-busy={busy}>{busy && <BusyMark />}{t('Хоног нэмэх')}</button>
              </form>
            )}
            <ErrorBox text={actionError} />

            <div className="flex flex-wrap gap-2">
              {actions.map((a) => (
                <button key={a} type="button" className={`btn btn-sm ${BLOCK_TEXT[a].danger ? 'btn-g btn-g-danger' : 'btn-s'}`} onClick={() => setAsking(a)}>{BLOCK_TEXT[a].label}</button>
              ))}
            </div>

            {data && data.events.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="m-0 font-semibold">{t('Түүх')}</p>
                <ul className="list-none m-0 p-0 text-sm max-h-[260px] overflow-auto">
                  {data.events.map((ev) => (
                    <li key={ev.id} className="py-2 border-b border-line last:border-b-0 flex flex-wrap gap-x-3">
                      <span className="text-muted tabular-nums">{fmtDateTime(ev.created_at)}</span>
                      <span className="flex-1 min-w-[160px]">
                        {eventLabel(ev.type)}
                        {ev.amount_mnt ? `, ${fmtMnt(ev.amount_mnt)}` : ''}
                        {ev.access_until ? ` → ${fmtDate(ev.access_until)}` : ''}
                        {ev.note ? ` · ${ev.note}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={!!asking}
        title={asking ? BLOCK_TEXT[asking].ask : ''}
        description={asking ? `${user?.email}: ${BLOCK_TEXT[asking].body}` : ''}
        confirmLabel={asking ? BLOCK_TEXT[asking].label : ''}
        danger={asking ? BLOCK_TEXT[asking].danger : false}
        error={null}
        onConfirm={async () => {
          try {
            if (asking) await block(asking);
          } catch (err) {
            toast.error(mapError(err));
            setAsking(null);
          }
        }}
        onClose={() => setAsking(null)}
      />
    </>
  );
}

// ------------------------------------------------------------------ payment settings

const QR_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const QR_MAX_BYTES = 2 * 1024 * 1024;

/** Uploads the bank's QR picture to the public bucket under billing/ (admins may write there). */
async function uploadBankQr(file: File): Promise<string> {
  const ext = (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? '').toLowerCase();
  const mime = QR_MIME[ext];
  if (!mime || (file.type && file.type !== mime)) throw new Error(t('Зөвхөн PNG, JPG эсвэл WEBP зураг оруулна уу.'));
  if (file.size > QR_MAX_BYTES) throw new Error(t('Зураг 2 MB-аас ихгүй байна.'));
  const path = `billing/${crypto.randomUUID()}.${ext === 'jpeg' ? 'jpg' : ext}`;
  const { error } = await supabase.storage.from('qrcodes').upload(path, file, { contentType: mime, upsert: false, cacheControl: '31536000' });
  if (error) throw new Error(t('Зураг хуулж чадсангүй. Дахин оролдоно уу.'));
  return path;
}

/** «Төлбөрийн тохиргоо» tab: the bank account people transfer to, the bank QR and the trial length. */
export function BillingSettingsPanel() {
  const id = useId();
  const toast = useToast();
  const [cfg, setCfg] = useState<BillingConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState({ bank_name: '', account_number: '', account_holder: '', support_phone: '', trial_days: '14' });
  const [qrPath, setQrPath] = useState<string | null>(null);
  const [signupOpen, setSignupOpen] = useState(false);
  const [qrPreview, setQrPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<BillingInfo | null>(null);
  const [testing, setTesting] = useState(false);

  async function testTelegram() {
    setTesting(true);
    try {
      const r = await apiFetch<{ configured: boolean; sent: boolean }>('/api/admin/billing/notify-test', { method: 'POST' });
      if (!r.configured) toast.error(t('Telegram тохируулаагүй байна'));
      else if (r.sent) toast.success(t('Туршилтын мэдэгдэл илгээгдлээ. Telegram-аа шалгана уу.'));
      else toast.error(t('Telegram хүлээж авсангүй. Token болон chat ID-гаа шалгана уу.'));
    } catch (err) {
      toast.error(mapError(err));
    } finally {
      setTesting(false);
    }
  }

  async function testEmail() {
    setTesting(true);
    try {
      const r = await apiFetch<{ configured: boolean; sent: boolean; to?: string }>('/api/admin/billing/email-test', { method: 'POST', body: { lang: getLang() } });
      if (!r.configured) toast.error(t('Имэйл тохируулаагүй байна'));
      else if (r.sent) toast.success(t('Туршилтын имэйл {to} хаяг руу илгээгдлээ.', { to: r.to ?? '' }));
      else toast.error(t('Resend хүлээж авсангүй. Түлхүүр болон илгээгчийн хаягаа шалгана уу.'));
    } catch (err) {
      toast.error(mapError(err));
    } finally {
      setTesting(false);
    }
  }

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const c = await apiFetch<BillingConfig | null>('/api/admin/billing/config');
      if (!c) throw new Error(t('Төлбөрийн хэсэг идэвхжээгүй байна (migration 0014).'));
      setCfg(c);
      setForm({
        bank_name: c.bank_name ?? '',
        account_number: c.account_number ?? '',
        account_holder: c.account_holder ?? '',
        support_phone: c.support_phone ?? '',
        trial_days: String(c.trial_days),
      });
      setQrPath(c.bank_qr_path);
      setSignupOpen(c.signup_open === true);
      setQrPreview(c.bank_qr_url);
    } catch (err) {
      setLoadError(err instanceof Error && !('code' in err) ? err.message : mapError(err));
    }
  }, []);

  useEffect(() => {
    load();
    apiFetch<BillingInfo>('/api/billing').then(setPreview).catch(() => undefined);
  }, [load]);

  async function pickQr(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const path = await uploadBankQr(file);
      setQrPath(path);
      setQrPreview(URL.createObjectURL(file));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const trial = Number(form.trial_days);
    const fe: Record<string, string> = {};
    if (!Number.isInteger(trial) || trial < 0 || trial > 90) fe.trial_days = t('Туршилтын хоног 0–90 байна.');
    const acct = form.account_number.trim() ? bankAccountError(form.account_number) : null;
    if (acct) fe.account_number = acct;
    if (Object.keys(fe).length) {
      setFields(fe);
      setError(t('Улаанаар тэмдэглэсэн талбарыг шалгана уу.'));
      return;
    }
    setFields({});
    setSaving(true);
    setError(null);
    try {
      const saved = await apiFetch<BillingConfig>('/api/admin/billing/config', {
        method: 'PUT',
        body: {
          bank_name: form.bank_name.trim() || null,
          account_number: form.account_number.trim() || null,
          account_holder: form.account_holder.trim() || null,
          support_phone: form.support_phone.trim() || null,
          bank_qr_path: qrPath,
          trial_days: trial,
          signup_open: signupOpen,
        },
      });
      setCfg(saved);
      toast.success(t('Төлбөрийн тохиргоо хадгалагдлаа'));
    } catch (err) {
      const f = (err as { fields?: Record<string, string> }).fields ?? {};
      setFields(f);
      setError(Object.keys(f).length ? t('Улаанаар тэмдэглэсэн талбарыг шалгана уу.') : mapError(err));
    } finally {
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <div role="alert" className="card p-6 flex flex-col gap-3">
        <p className="m-0">{loadError}</p>
        <div><button type="button" className="btn btn-s" onClick={load}>{t('Дахин оролдох')}</button></div>
      </div>
    );
  }
  if (!cfg) return <div className="card p-6"><Spinner label={t('Ачаалж байна…')} /></div>;

  const text = (key: keyof typeof form, label: string, hint?: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label className="lbl" htmlFor={`${id}-${key}`}>{label}</label>
      <input
        id={`${id}-${key}`}
        className="in"
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        aria-invalid={fields[key] ? true : undefined}
        {...extra}
      />
      {hint && <p className="hint">{hint}</p>}
      {fields[key] && <p className="err">{fields[key]}</p>}
    </div>
  );

  const basic = preview?.plans.find((p) => p.code === 'basic');

  return (
    <form onSubmit={save} noValidate className="card p-6 flex flex-col gap-5 max-w-[720px]">
      <div>
        <h2 className="text-xl font-bold m-0">{t('Дансны мэдээлэл')}</h2>
        <p className="text-sm text-ink-2 m-0">{t('Хэрэглэгчид «Миний багц» хуудсанд эдгээрийг хараад шилжүүлнэ. Дансны дугаар оруулах хүртэл «Төлсөн» товч идэвхгүй байна.')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {text('bank_name', t('Банк'), t('Жишээ нь: Хаан банк'), { maxLength: 80 })}
        {text('account_number', t('Дансны дугаар эсвэл IBAN'), t('Жишээ нь 5000 1234 56 эсвэл MN12 0005 0050 1234 5678'), { autoCapitalize: 'characters', autoComplete: 'off', spellCheck: false, maxLength: 60 })}
        {text('account_holder', t('Данс эзэмшигч'), t('Банкны апп-д харагдах нэр'), { maxLength: 120 })}
        {text('support_phone', t('Холбоо барих утас'), t('Заавал биш'), { inputMode: 'tel', maxLength: 22 })}
      </div>

      <div className="flex flex-col gap-2">
        <p className="lbl m-0">{t('Банкны QR зураг')}</p>
        <div className="flex flex-wrap items-center gap-4">
          {qrPreview ? (
            <img src={qrPreview} alt={t('Банкны QR')} width={140} height={140} className="rounded-lg border border-line bg-white p-2 object-contain" style={{ width: 140, height: 140 }} />
          ) : (
            <span className="inline-grid place-items-center w-[140px] h-[140px] rounded-lg border border-dashed border-line-strong text-sm text-muted text-center p-2">{t('Зураг алга')}</span>
          )}
          <div className="flex flex-col gap-2">
            <label className="btn btn-s cursor-pointer" aria-busy={uploading}>
              {uploading && <BusyMark />}
              {qrPreview ? t('Зураг солих') : t('Зураг оруулах')}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pickQr} disabled={uploading} />
            </label>
            {qrPreview && (
              <button type="button" className="btn btn-g btn-g-danger btn-sm" onClick={() => { setQrPath(null); setQrPreview(null); }}>{t('Зургийг хасах')}</button>
            )}
            <p className="hint m-0">{t('Банкны апп-аас татсан «миний данс» QR. PNG, JPG, WEBP, 2 MB хүртэл.')}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <p className="m-0 font-semibold">{t('Шинэ хэрэглэгч бүртгүүлэх')}</p>
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-1 w-5 h-5 accent-[var(--color-primary)]" checked={signupOpen} onChange={(e) => setSignupOpen(e.target.checked)} />
          <span>
            <span className="font-semibold">{t('Хэн ч бүртгүүлж болно')}</span>
            <span className="block text-sm text-ink-2">{t('Нэвтрэх хуудсанд «Бүртгүүлэх», Google, Facebook товч гарна. Шинэ хэрэглэгч доорх хоногоор Бизнес багцыг үнэгүй туршина. Хаалттай үед зөвхөн та хэрэглэгч нэмнэ.')}</span>
          </span>
        </label>
        <div className="max-w-[200px]">{text('trial_days', t('Туршилтын хоног'), t('0–90 хоног'), { inputMode: 'numeric', maxLength: 2 })}</div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="m-0 font-semibold flex-1">{t('Telegram мэдэгдэл')}</p>
          <span className={`chip ${cfg.telegram_configured ? 'chip-ok' : 'chip-muted'}`}>{cfg.telegram_configured ? t('Тохируулсан') : t('Тохируулаагүй')}</span>
        </div>
        <p className="m-0 text-sm text-ink-2">
          {t('Хэрэглэгч «Төлсөн» дармагц Telegram-аар мэдэгдэнэ. Бот token болон chat ID-г Cloudflare-ийн нууц утгаар (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID) оруулна.')}
        </p>
        {cfg.telegram_configured && (
          <div>
            <button type="button" className="btn btn-s btn-sm" onClick={testTelegram} disabled={testing} aria-busy={testing}>{testing && <BusyMark />}{t('Туршилтын мэдэгдэл илгээх')}</button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="m-0 font-semibold flex-1">{t('Имэйл сануулга')}</p>
          <span className={`chip ${cfg.email_configured ? 'chip-ok' : 'chip-muted'}`}>{cfg.email_configured ? t('Тохируулсан') : t('Тохируулаагүй')}</span>
        </div>
        <p className="m-0 text-sm text-ink-2">
          {t('Туршилт эсвэл төлбөртэй эрх дуусахаас 7 ба 1 хоногийн өмнө хэрэглэгчид имэйл очно. Resend-ийн түлхүүр болон илгээгчийн хаягийг Cloudflare-ийн нууц утгаар (RESEND_API_KEY, EMAIL_FROM) оруулна.')}
        </p>
        {cfg.email_configured && (
          <div>
            <button type="button" className="btn btn-s btn-sm" onClick={testEmail} disabled={testing} aria-busy={testing}>{testing && <BusyMark />}{t('Өөр лүүгээ туршилтын имэйл илгээх')}</button>
          </div>
        )}
      </div>

      {basic && (
        <p className="m-0 text-[13px] text-muted">{t('Үнэ: Энгийн {fmtMnt} / сар, Бизнес {fmtMnt2} / сар. 12 сар = 10 сарын үнэ.', { fmtMnt: fmtMnt(basic.price_mnt), fmtMnt2: fmtMnt(preview?.plans.find((p) => p.code === 'business')?.price_mnt ?? 0) })}</p>
      )}
      <ErrorBox text={error} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-p" disabled={saving || uploading} aria-busy={saving}>{saving && <BusyMark />}{saving ? t('Хадгалж байна…') : t('Хадгалах')}</button>
        {cfg.updated_at && <span className="text-[13px] text-muted">{t('Сүүлд хадгалсан: {fmtDateTime}', { fmtDateTime: fmtDateTime(cfg.updated_at) })}</span>}
      </div>
    </form>
  );
}
