import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { PLAN_SUMMARY, asPlan } from '../shared/billing/tiers';
import { apiFetch, ApiError, mapError } from '../lib/api';
import type { BillingClaim, BillingInfo, BillingPayment, BillingPlan } from '../lib/apiTypes';
import { useMe, useRequiredMe } from '../lib/profile';
import { claimStatusLabel, claimWhat, fmtMnt, monthsLabel, statusLabel, type Tone } from './billingMeta';
import { copyText, fmtDate, fmtDateTime, usageText } from './qrMeta';
import { compactAccount } from '../shared/billing/bankAccount';
import { Icon } from './ui/icons';
import { BusyMark, PageLoader } from './ui/Spinner';
import { useToast } from './ui/Toast';

import { t } from '../shared/i18n';
const RENEW_MONTHS = [1, 3, 6, 12] as const;

function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  const cls = tone === 'ok' ? 'chip-ok' : tone === 'warn' ? 'chip-warn' : tone === 'bad' ? 'chip-bad' : 'chip-muted';
  return <span className={`chip ${cls}`}>{children}</span>;
}

function CopyRow({ label, value, display }: { label: string; value: string; display?: string }) {
  const toast = useToast();
  return (
    <div className="flex items-center gap-3 py-2 border-b border-line last:border-b-0">
      <div className="flex-1 min-w-0">
        <p className="m-0 text-[13px] font-semibold text-ink-2">{label}</p>
        <p className="m-0 font-semibold break-all tabular-nums">{display ?? value}</p>
      </div>
      <button
        type="button"
        className="btn btn-g btn-sm"
        onClick={async () => (await copyText(value)) ? toast.success(t('{label} хуулагдлаа', { label })) : toast.error(t('Хуулж чадсангүй'))}
        aria-label={t('{label} хуулах', { label })}
      >
        <Icon name="copy" size={18} />
        <span className="hidden sm:inline">{t('Хуулах')}</span>
      </button>
    </div>
  );
}

/** Bank details for the transfer, with the exact amount and the reference to write. */
export function TransferDetails({ payment, amount, reference }: { payment: BillingPayment; amount: number; reference: string }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-4 md:grid-cols-[1fr_auto] items-start">
        <div className="rounded-lg border border-line px-4">
          {payment.bank_name && (
            <div className="py-2 border-b border-line">
              <p className="m-0 text-[13px] font-semibold text-ink-2">{t('Банк')}</p>
              <p className="m-0 font-semibold">{payment.bank_name}</p>
            </div>
          )}
          <CopyRow label={/^MN/i.test(payment.account_number.trim()) ? 'IBAN' : t('Дансны дугаар')} value={compactAccount(payment.account_number)} display={payment.account_number} />
          {payment.account_holder && (
            <div className="py-2 border-b border-line">
              <p className="m-0 text-[13px] font-semibold text-ink-2">{t('Хүлээн авагч')}</p>
              <p className="m-0 font-semibold">{payment.account_holder}</p>
            </div>
          )}
          <CopyRow label={t('Шилжүүлэх дүн')} value={String(amount)} display={fmtMnt(amount)} />
          <CopyRow label={t('Гүйлгээний утга')} value={reference} />
        </div>
        {payment.bank_qr_url && (
          <figure className="m-0 flex flex-col items-center gap-2">
            <img src={payment.bank_qr_url} alt={t('Банкны апп-аар уншуулах QR')} width={180} height={180} className="rounded-lg border border-line bg-white p-2 object-contain" style={{ width: 180, height: 180 }} />
            <figcaption className="text-[13px] text-muted text-center max-w-[180px]">{t('Банкны апп-аараа уншуулж болно')}</figcaption>
          </figure>
        )}
      </div>
      <p className="m-0 text-sm text-ink-2">
        {t('Гүйлгээний утгад')}{' '}<strong>{reference}</strong>{' '}{t('гэж заавал бичнэ үү. Ингэснээр таны төлбөрийг хурдан олж баталгаажуулна.{v}', { v: payment.support_phone ? t(' Асуух зүйл байвал {support_phone} дугаарт залгана уу.', { support_phone: payment.support_phone }) : '' })}
      </p>
    </div>
  );
}

function OpenClaim({ claim, info, planName, onCancel, busy }: { claim: BillingClaim; info: BillingInfo; planName: (c: string) => string; onCancel: () => void; busy: boolean }) {
  return (
    <section className="card p-6 flex flex-col gap-4" aria-labelledby="open-claim">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="open-claim" className="text-xl font-bold m-0 flex-1">{t('Таны төлбөр шалгагдаж байна')}</h2>
        <Chip tone="warn">{t('Шалгагдаж байна')}</Chip>
      </div>
      <p className="m-0 text-ink-2">
        {claimWhat(claim, planName)}, <strong>{fmtMnt(claim.amount_mnt)}</strong>{t('. {fmtDateTime}-д илгээсэн. Админ дансаа шалгаад баталгаажуулмагц эрх тань автоматаар сунгагдана.', { fmtDateTime: fmtDateTime(claim.created_at) })}
      </p>
      {info.payment && (
        <details className="rounded-lg border border-line p-3">
          <summary className="cursor-pointer font-semibold">{t('Шилжүүлгийн мэдээлэл дахин харах')}</summary>
          <div className="pt-3">
            <TransferDetails payment={info.payment} amount={claim.amount_mnt} reference={claim.reference} />
          </div>
        </details>
      )}
      <div>
        <button type="button" className="btn btn-s" onClick={onCancel} disabled={busy} aria-busy={busy}>
          {busy && <BusyMark />}{t('Хүсэлтээ цуцлах')}
        </button>
        <p className="hint">{t('Мөнгөө шилжүүлээгүй эсвэл буруу багц сонгосон бол цуцлаад дахин илгээнэ үү.')}</p>
      </div>
    </section>
  );
}

/** Choose a plan and term, see what to transfer, then press «Төлсөн». */
function PayForm({ info, onSent }: { info: BillingInfo; onSent: () => void }) {
  const id = useId();
  const toast = useToast();
  const sub = info.subscription!;
  const paidPlans = info.plans.filter((p) => p.price_mnt > 0);
  const currentIndex = info.plans.findIndex((p) => p.code === sub.plan_code);
  const higher = info.plans.filter((p, i) => p.price_mnt > 0 && i > currentIndex);
  // Upgrading needs paid time left to price the difference.
  const canUpgrade = sub.status === 'active' && higher.length > 0;

  const [kind, setKind] = useState<'renew' | 'upgrade'>('renew');
  const startPlan = paidPlans.some((p) => p.code === sub.plan_code) ? sub.plan_code : (paidPlans[paidPlans.length - 1]?.code ?? '');
  const [plan, setPlan] = useState(startPlan);
  const [months, setMonths] = useState<number>(1);
  const [upPlan, setUpPlan] = useState(higher[0]?.code ?? '');
  const [quote, setQuote] = useState<{ amount: number; error?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const renewAmount = info.renew_options.find((o) => o.plan_code === plan && o.months === months)?.amount_mnt ?? null;

  useEffect(() => {
    if (kind !== 'upgrade' || !upPlan) return;
    let live = true;
    setQuote(null);
    apiFetch<{ amount_mnt: number }>('/api/billing/quote', { method: 'POST', body: { kind: 'upgrade', plan_code: upPlan } })
      .then((r) => live && setQuote({ amount: r.amount_mnt }))
      .catch((e) => live && setQuote({ amount: 0, error: mapError(e) }));
    return () => {
      live = false;
    };
  }, [kind, upPlan]);

  const amount = kind === 'renew' ? renewAmount : quote && !quote.error ? quote.amount : null;
  const ready = !!info.payment && amount !== null && amount > 0;

  async function send() {
    setError('');
    setSending(true);
    try {
      await apiFetch('/api/billing/claims', {
        method: 'POST',
        body: kind === 'renew' ? { kind, plan_code: plan, months } : { kind, plan_code: upPlan },
      });
      toast.success(t('Хүсэлт илгээгдлээ. Админ шалгаад баталгаажуулна.'));
      onSent();
    } catch (e) {
      setError(mapError(e));
    } finally {
      setSending(false);
    }
  }

  const planCard = (p: BillingPlan, name: string, checked: boolean, onPick: () => void, extra?: string) => (
    <label className="opt" key={p.code}>
      <input type="radio" name={name} value={p.code} checked={checked} onChange={onPick} />
      <span className="opt-b flex-col gap-0.5">
        <span className="font-bold">{p.name}</span>
        <span className="text-sm">{t('{fmtMnt} / сар', { fmtMnt: fmtMnt(p.price_mnt) })}</span>
        <span className="text-[13px] text-muted">{t('{count} динамик QR', { count: p.dynamic_limit }) + (extra ? ` · ${extra}` : '')}</span>
        {asPlan(p.code) && <span className="text-[13px] text-muted">{PLAN_SUMMARY[asPlan(p.code)!]}</span>}
      </span>
    </label>
  );

  return (
    <section className="card p-6 flex flex-col gap-5" aria-labelledby={`${id}-h`}>
      <div>
        <h2 id={`${id}-h`} className="text-xl font-bold m-0">{sub.status === 'expired' || sub.status === 'free' ? t('Багц сонгох') : t('Сунгах эсвэл ахиулах')}</h2>
        <p className="text-sm text-ink-2 m-0">{t('Дансаар шилжүүлээд «Төлсөн» товчийг дарна. Админ шалгаад эрхийг тань сунгана.')}</p>
      </div>

      {canUpgrade && (
        <div role="radiogroup" aria-label={t('Юу хийх вэ')} className="flex flex-wrap gap-2">
          {([['renew', t('Хугацаа сунгах')], ['upgrade', t('Багц ахиулах')]] as const).map(([k, label]) => (
            <label className="opt" key={k}>
              <input type="radio" name={`${id}-kind`} value={k} checked={kind === k} onChange={() => setKind(k)} />
              <span className="opt-pill">{label}</span>
            </label>
          ))}
        </div>
      )}

      {kind === 'renew' ? (
        <>
          <fieldset className="border-0 p-0 m-0 flex flex-col gap-2">
            <legend className="lbl">{t('Багц')}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {paidPlans.map((p) => planCard(p, `${id}-plan`, plan === p.code, () => setPlan(p.code), p.code === sub.plan_code ? t('одоогийн') : undefined))}
            </div>
          </fieldset>
          <fieldset className="border-0 p-0 m-0 flex flex-col gap-2">
            <legend className="lbl">{t('Хугацаа')}</legend>
            <div className="flex flex-wrap gap-2">
              {RENEW_MONTHS.map((m) => (
                <label className="opt" key={m}>
                  <input type="radio" name={`${id}-months`} value={m} checked={months === m} onChange={() => setMonths(m)} />
                  <span className="opt-pill">{monthsLabel(m)}</span>
                </label>
              ))}
            </div>
            <p className="hint m-0">
              {sub.status === 'expired' || sub.status === 'free'
                ? t('Төлбөр баталгаажсан өдрөөс эхлэн тоологдоно.')
                : t('Одоогийн хугацаа дуусах өдрөөс ({fmtDate}) үргэлжилнэ, үлдсэн хоног тань алдагдахгүй.', { fmtDate: fmtDate(sub.access_until) })}
            </p>
          </fieldset>
        </>
      ) : (
        <fieldset className="border-0 p-0 m-0 flex flex-col gap-2">
          <legend className="lbl">{t('Шинэ багц')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">{higher.map((p) => planCard(p, `${id}-up`, upPlan === p.code, () => setUpPlan(p.code)))}</div>
          <p className="hint m-0">{t('Дуусах огноо ({fmtDate}) хэвээр, үлдсэн хоногийн зөрүүг л төлнө.', { fmtDate: fmtDate(sub.access_until) })}</p>
          {quote?.error && <p className="err m-0">{quote.error}</p>}
        </fieldset>
      )}

      <div className="flex items-baseline justify-between gap-3 rounded-lg bg-primary-soft px-4 py-3">
        <span className="font-semibold">{t('Төлөх дүн')}</span>
        <span className="stat-num text-2xl font-bold tabular-nums">{amount === null ? '…' : fmtMnt(amount)}</span>
      </div>

      {info.payment ? (
        amount !== null && amount > 0 && <TransferDetails payment={info.payment} amount={amount} reference={sub.reference} />
      ) : (
        <p className="cq-alert cq-alert-warn m-0">{t('Дансны мэдээлэл удахгүй нэмэгдэнэ. Одоохондоо админд хандаж төлбөрөө тохирно уу.')}</p>
      )}

      <div role="alert">{error && <p className="m-0 p-3 rounded-lg font-semibold text-sm bg-danger-soft text-danger">{error}</p>}</div>
      <div>
        <button type="button" className="btn btn-p" onClick={send} disabled={!ready || sending} aria-busy={sending}>
          {sending && <BusyMark />}
          {sending ? t('Илгээж байна…') : t('Төлсөн')}
        </button>
        <p className="hint">{t('Мөнгөө шилжүүлсний дараа дарна уу. Нэг удаад нэг л хүсэлт илгээх боломжтой.')}</p>
      </div>
    </section>
  );
}

function History({ claims, planName }: { claims: BillingClaim[]; planName: (c: string) => string }) {
  const done = claims.filter((c) => c.status !== 'pending');
  if (!done.length) return null;
  return (
    <section className="card p-6 flex flex-col gap-3" aria-labelledby="billing-history">
      <h2 id="billing-history" className="text-xl font-bold m-0">{t('Төлбөрийн түүх')}</h2>
      <ul className="list-none m-0 p-0 flex flex-col">
        {done.map((c) => {
          const s = claimStatusLabel(c.status);
          return (
            <li key={c.id} className="py-3 border-b border-line last:border-b-0 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex-1 min-w-[180px]">
                <span className="font-semibold">{claimWhat(c, planName)}</span>
                <span className="block text-[13px] text-muted">{fmtDate(c.created_at)}{c.decision_note ? ` · ${c.decision_note}` : ''}</span>
              </span>
              <span className="tabular-nums font-semibold">{fmtMnt(c.paid_mnt ?? c.amount_mnt)}</span>
              <Chip tone={s.tone}>{s.text}</Chip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** «Миний багц»: plan, end date, quota, paying by bank transfer and the history of payments. */
export function BillingPage() {
  const me = useRequiredMe();
  const { refresh } = useMe();
  const toast = useToast();
  const [info, setInfo] = useState<BillingInfo | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    document.title = t('Миний багц | QR Код Үүсгэгч');
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<BillingInfo>('/api/billing');
      setInfo(data);
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
  }, []);

  useEffect(() => {
    load();
    // An approval changes the end date and limit shown in the app bar.
    refresh().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const planName = useMemo(() => {
    const names = new Map((info?.plans ?? []).map((p) => [p.code, p.name]));
    return (code: string) => names.get(code) ?? code;
  }, [info]);

  async function cancel() {
    setCancelling(true);
    try {
      await apiFetch('/api/billing/claims/open', { method: 'DELETE' });
      toast.success(t('Хүсэлт цуцлагдлаа'));
      await load();
    } catch (e) {
      toast.error(mapError(e));
    } finally {
      setCancelling(false);
    }
  }

  const heading = <h1 className="text-[31px] leading-tight font-bold m-0">{t('Миний багц')}</h1>;

  if (error) {
    const unavailable = error instanceof ApiError && error.code === 'billing_unavailable';
    return (
      <div className="flex flex-col gap-6 max-w-[760px]">
        {heading}
        <div role="alert" className="card p-6 flex flex-col gap-3">
          <p className="m-0">{unavailable ? t('Төлбөрийн хэсэг одоохондоо идэвхжээгүй байна. Эрхээ сунгах бол админд хандана уу.') : mapError(error)}</p>
          {!unavailable && (
            <div>
              <button type="button" className="btn btn-s" onClick={load}>{t('Дахин оролдох')}</button>
            </div>
          )}
        </div>
      </div>
    );
  }
  if (!info) return <PageLoader />;

  if (info.role === 'admin' || !info.subscription) {
    return (
      <div className="flex flex-col gap-6 max-w-[760px]">
        {heading}
        <p className="card p-6 m-0">{t('Админ бүртгэлд багц, хугацаа хамаарахгүй. Хэрэглэгчдийн төлбөрийг Админ хэсгээс шалгана.')}</p>
      </div>
    );
  }

  const sub = info.subscription;
  const st = statusLabel(sub.status);
  const blocked = sub.status === 'suspended' || sub.status === 'revoked';
  const until = sub.access_until
    ? `${fmtDate(sub.access_until)}${sub.days_left && sub.days_left > 0 ? t(' ({days_left} хоног үлдсэн)', { days_left: sub.days_left }) : ''}`
    : sub.unlimited
      ? t('Хугацаагүй')
      : '—';

  return (
    <div className="flex flex-col gap-6 max-w-[760px]">
      {heading}

      <section className="card p-6 flex flex-col gap-4" aria-labelledby="current-plan">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="current-plan" className="text-xl font-bold m-0 flex-1">{sub.plan_name}</h2>
          <Chip tone={st.tone}>{st.text}</Chip>
        </div>
        <dl className="grid gap-x-6 gap-y-3 m-0" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <div>
            <dt className="text-[13px] font-semibold text-ink-2">{sub.status === 'trial' ? t('Туршилт дуусах') : sub.status === 'free' ? t('Засах эрх дуусах') : t('Эрх дуусах')}</dt>
            <dd className="m-0">{until}</dd>
          </div>
          <div>
            <dt className="text-[13px] font-semibold text-ink-2">{t('Динамик QR код')}</dt>
            <dd className="m-0">{usageText(me.qr_limit, me.qr_count)}</dd>
          </div>
          <div>
            <dt className="text-[13px] font-semibold text-ink-2">{t('Гүйлгээний утга')}</dt>
            <dd className="m-0 font-semibold tabular-nums">{sub.reference}</dd>
          </div>
        </dl>
        <p className="m-0 text-[13px] text-muted">
          {t('Текст, утас, Wi-Fi код хязгаарт тоологдохгүй. Хугацаа дууссан ч хэвлэсэн QR кодууд уншигдсаар байна.')}
        </p>
      </section>

      {blocked ? (
        <p role="alert" className="cq-alert cq-alert-danger m-0">
          {t('Таны бүртгэл {v} байна. Дэлгэрэнгүйг админаас асууна уу.', { v: sub.status === 'revoked' ? t('цуцлагдсан') : t('түр хаагдсан') })}
        </p>
      ) : info.open_claim ? (
        <OpenClaim claim={info.open_claim} info={info} planName={planName} onCancel={cancel} busy={cancelling} />
      ) : sub.unlimited ? (
        <p className="card p-6 m-0">{t('Таны эрх хугацаагүй тул одоогоор сунгах шаардлагагүй.')}</p>
      ) : (
        <PayForm info={info} onSent={load} />
      )}

      <History claims={info.claims} planName={planName} />
    </div>
  );
}

export default BillingPage;
