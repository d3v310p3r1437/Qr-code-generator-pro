/**
 * Phone and installed-app (PWA) view of the admin lists: two-line rows with filter chips, and a
 * bottom sheet with the details and actions for the row tapped. Wider screens keep the tables
 * (AdminDashboard hides these below the `sm` breakpoint and the tables above it).
 */
import React from 'react';
import { Link } from 'react-router-dom';
import type { QrRow } from '../lib/apiTypes';
import type { AdminUser } from '../types';
import { isDynamicType } from '../shared/qr/payloads';
import { PLAN_NAMES } from '../shared/billing/tiers';
import { Dialog } from './ui/Dialog';
import { Icon } from './ui/icons';
import { PasswordChip, QrThumb, StatusChip } from './QrBits';
import { daysUntil, fmtDate, fmtNum, qrStatus, typeLabel } from './qrMeta';

import { t } from '../shared/i18n';
/** Days before the end date that count as "expiring soon". */
export const SOON_DAYS = 14;

export type UserFilter = 'all' | 'soon' | 'expired' | 'admin';
export type QrFilter = 'all' | 'active' | 'ended' | 'inactive' | 'password';

export function userState(u: Pick<AdminUser, 'expires_at' | 'role'>, now = Date.now()): 'ok' | 'soon' | 'expired' {
  if (u.role === 'admin' || !u.expires_at) return 'ok';
  const days = Math.ceil((new Date(u.expires_at).getTime() - now) / 86_400_000);
  if (days <= 0) return 'expired';
  return days <= SOON_DAYS ? 'soon' : 'ok';
}

export function matchesUser(u: AdminUser, f: UserFilter): boolean {
  if (f === 'all') return true;
  if (f === 'admin') return u.role === 'admin';
  return userState(u) === f;
}

export function matchesQr(r: QrRow, f: QrFilter): boolean {
  const s = qrStatus(r);
  if (f === 'all') return true;
  if (f === 'active') return s === 'active';
  if (f === 'ended') return s === 'expired' || s === 'limit';
  if (f === 'inactive') return s === 'inactive';
  return r.has_password;
}

/** One row of filter buttons; the chosen one is pressed. */
export function FilterChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; text: string; count: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.key)}
            className={`flex-none min-h-11 px-3.5 rounded-full border text-sm font-semibold whitespace-nowrap ${
              on ? 'bg-primary border-primary text-on-primary' : 'bg-surface border-line text-ink-2'
            }`}
          >
            {o.text} <span className="opacity-75 tabular-nums">{fmtNum(o.count)}</span>
          </button>
        );
      })}
    </div>
  );
}

function planLabel(u: AdminUser): { text: string; cls: string } | null {
  if (u.role === 'admin') return { text: t('Админ'), cls: 'chip-warn' };
  if (!u.plan) return null;
  return { text: PLAN_NAMES[u.plan], cls: u.plan === 'business' ? 'chip-info' : 'chip-muted' };
}

function SmallChip({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={`chip ${cls} !text-xs !px-2 !py-0.5 whitespace-nowrap`}>{children}</span>;
}

function stateChip(u: AdminUser): React.ReactNode {
  const st = userState(u);
  if (st === 'expired') return <SmallChip cls="chip-bad">{t('Дууссан')}</SmallChip>;
  if (st === 'soon' && u.expires_at) return <SmallChip cls="chip-warn">{t('{daysUntil} хоног', { daysUntil: daysUntil(u.expires_at) })}</SmallChip>;
  return null;
}

/** Users as two-line rows; a tap opens the sheet. */
export function UserRows({ users, meId, onOpen }: { users: AdminUser[]; meId: string; onOpen: (u: AdminUser) => void }) {
  return (
    <ul className="list-none m-0 p-0 card overflow-hidden divide-y divide-[var(--color-row-line)]">
      {users.map((u) => {
        const plan = planLabel(u);
        return (
          <li key={u.id}>
            <button
              type="button"
              onClick={() => onOpen(u)}
              className="w-full min-h-16 flex items-center gap-3 px-4 py-2.5 bg-transparent border-0 text-left text-ink cursor-pointer hover:bg-hover"
            >
              <span aria-hidden="true" className="flex-none w-10 h-10 rounded-full bg-primary-tint text-primary grid place-items-center font-bold uppercase">
                {u.email.charAt(0) || '?'}
              </span>
              <span className="flex-1 min-w-0 flex flex-col gap-1">
                <span className="font-semibold truncate">
                  {u.email}
                  {u.id === meId && <span className="font-normal text-ink-2">{' '}{t('(та)')}</span>}
                </span>
                <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
                  {plan && <SmallChip cls={plan.cls}>{plan.text}</SmallChip>}
                  <span className="tabular-nums">QR {fmtNum(u.qr_count ?? 0)} / {fmtNum(u.qr_limit)}</span>
                </span>
              </span>
              <span className="flex-none flex flex-col items-end gap-1">
                <span className="text-[13px] text-ink-2 tabular-nums">{u.expires_at ? fmtDate(u.expires_at) : t('Хугацаагүй')}</span>
                {stateChip(u)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="m-0 font-semibold tabular-nums break-words">{children}</dd>
    </div>
  );
}

function Usage({ used, limit }: { used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used * 100) / limit)) : 0;
  const color = used >= limit && limit > 0 ? 'bg-[var(--color-danger)]' : pct >= 80 ? 'bg-[var(--color-warning)]' : 'bg-primary';
  return (
    <>
      {fmtNum(used)} / {fmtNum(limit)}
      <span aria-hidden="true" className="block h-1.5 mt-1.5 rounded bg-[var(--color-row-line)] overflow-hidden">
        <span className={`block h-full ${color}`} style={{ width: `${pct}%` }} />
      </span>
    </>
  );
}

/** Bottom sheet for one user (the dialog turns into a sheet on narrow screens). */
export function UserSheet({
  user,
  meId,
  onClose,
  onBilling,
  onEdit,
  onDelete,
}: {
  user: AdminUser | null;
  meId: string;
  onClose: () => void;
  onBilling: (u: AdminUser) => void;
  onEdit: (u: AdminUser) => void;
  onDelete: (u: AdminUser) => void;
}) {
  const u = user;
  const plan = u ? planLabel(u) : null;
  return (
    <Dialog open={!!u} onClose={onClose} title={u?.email ?? ''} description={u ? (u.role === 'admin' ? t('Админ') : t('Хэрэглэгч')) : undefined}>
      {u && (
        <>
          <dl className="m-0 grid grid-cols-2 gap-3.5 p-3.5 rounded-xl bg-paper">
            <Fact label={t('Багц')}>{plan ? <SmallChip cls={plan.cls}>{plan.text}</SmallChip> : '—'}</Fact>
            <Fact label={t('Эрх дуусах')}>
              {u.expires_at ? fmtDate(u.expires_at) : t('Хугацаагүй')}
              {stateChip(u) && <span className="block mt-1">{stateChip(u)}</span>}
            </Fact>
            <Fact label={t('QR код (ашигласан / хязгаар)')}><Usage used={u.qr_count ?? 0} limit={u.qr_limit} /></Fact>
            <Fact label={t('Бүртгүүлсэн')}>{u.created_at ? fmtDate(u.created_at) : '—'}</Fact>
          </dl>
          <div className="grid grid-cols-2 gap-2.5">
            {u.role !== 'admin' && (
              <button type="button" className="btn btn-p" onClick={() => onBilling(u)}>{t('Төлбөр, эрх')}</button>
            )}
            <button type="button" className={`btn btn-s${u.role === 'admin' ? ' col-span-2' : ''}`} onClick={() => onEdit(u)}>{t('Засах')}</button>
          </div>
          {u.id !== meId && (
            <button type="button" className="btn btn-d" onClick={() => onDelete(u)}>
              <Icon name="trash" />
              {t('Хэрэглэгчийг устгах')}
            </button>
          )}
        </>
      )}
    </Dialog>
  );
}

function shortStatus(r: QrRow): { text: string; cls: string } {
  switch (qrStatus(r)) {
    case 'expired':
      return { text: t('Дууссан'), cls: 'chip-bad' };
    case 'limit':
      return { text: t('Хязгаарт'), cls: 'chip-warn' };
    case 'inactive':
      return { text: t('Идэвхгүй'), cls: 'chip-muted' };
    default:
      return { text: t('Идэвхтэй'), cls: 'chip-ok' };
  }
}

/** QR codes as two-line rows. In select mode each row is a checkbox; otherwise a tap opens the sheet. */
export function QrRows({
  rows,
  selecting,
  selected,
  onToggle,
  onOpen,
}: {
  rows: QrRow[];
  selecting: boolean;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onOpen: (r: QrRow) => void;
}) {
  return (
    <ul className="list-none m-0 p-0 card overflow-hidden divide-y divide-[var(--color-row-line)]">
      {rows.map((r) => {
        const st = shortStatus(r);
        const inner = (
          <>
            <QrThumb row={r} size={40} />
            <span className="flex-1 min-w-0 flex flex-col gap-1">
              <span className="font-semibold truncate">{r.title}</span>
              <span className="text-[13px] text-ink-2 truncate">
                {typeLabel(r.type)}
                {r.owner_email ? ` · ${r.owner_email}` : ''}
              </span>
            </span>
            <span className="flex-none flex flex-col items-end gap-1">
              <span className="text-sm font-bold tabular-nums">{isDynamicType(r.type) ? fmtNum(r.scan_count) : '—'}</span>
              <SmallChip cls={st.cls}>{st.text}</SmallChip>
            </span>
          </>
        );
        const cls = 'w-full min-h-16 flex items-center gap-3 px-4 py-2.5 bg-transparent border-0 text-left text-ink cursor-pointer hover:bg-hover';
        return (
          <li key={r.id}>
            {selecting ? (
              <label className={cls}>
                <input type="checkbox" className="flex-none w-[18px] h-[18px]" checked={selected.has(r.id)} onChange={() => onToggle(r.id)} />
                <span className="sr-only">{t('Сонгох:')}</span>
                {inner}
              </label>
            ) : (
              <button type="button" className={cls} onClick={() => onOpen(r)}>
                {inner}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Bottom sheet for one QR code. */
export function QrSheet({
  row,
  onClose,
  onDownload,
  onDelete,
}: {
  row: QrRow | null;
  onClose: () => void;
  onDownload: (r: QrRow) => void;
  onDelete: (r: QrRow) => void;
}) {
  const r = row;
  return (
    <Dialog
      open={!!r}
      onClose={onClose}
      title={r?.title ?? ''}
      description={r ? `${typeLabel(r.type)}${r.owner_email ? ` · ${r.owner_email}` : ''}` : undefined}
    >
      {r && (
        <>
          <dl className="m-0 grid grid-cols-2 gap-3.5 p-3.5 rounded-xl bg-paper">
            <Fact label={t('Төлөв')}>
              <span className="flex flex-col items-start gap-1">
                <StatusChip row={r} />
                {r.has_password && <PasswordChip />}
              </span>
            </Fact>
            <Fact label={t('Уншилт')}>{isDynamicType(r.type) ? fmtNum(r.scan_count) : t('Тоологдохгүй')}</Fact>
            <Fact label={t('Үүсгэсэн')}>{fmtDate(r.created_at, r.tz)}</Fact>
            <Fact label={t('Эзэмшигч')}>{r.owner_email ?? '—'}</Fact>
          </dl>
          <div className="grid grid-cols-2 gap-2.5">
            <Link className="btn btn-p" to={`/qr/${r.id}`}>{t('Дэлгэрэнгүй')}</Link>
            <button type="button" className="btn btn-s" onClick={() => onDownload(r)}>{t('Татах')}</button>
          </div>
          <button type="button" className="btn btn-d" onClick={() => onDelete(r)}>
            <Icon name="trash" />
            {t('QR кодыг устгах')}
          </button>
        </>
      )}
    </Dialog>
  );
}
