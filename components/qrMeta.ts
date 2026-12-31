import { DEFAULT_TZ, dynamicQrUrl, isDynamicType, parseDateTimeInZone } from '../shared/qr/payloads';
import type { QrRow } from '../lib/apiTypes';


export { TYPE_LABELS } from '../shared/qr/typeLabels';
import { TYPE_LABELS } from '../shared/qr/typeLabels';
import { ablSuffix, fmtNum as fmtNumIn, getLang, t, translated } from '../shared/i18n';

export { ablSuffix };

export function typeLabel(type: string): string {
  return (TYPE_LABELS as Record<string, string>)[type] ?? type;
}

export function kindLabel(type: string): string {
  return isDynamicType(type) ? t('Засварлах боломжтой') : t('Шууд кодлогдсон');
}

/** Public origin used in QR links (VITE_APP_URL, else this site). */
export function appOrigin(): string {
  const env = import.meta.env.VITE_APP_URL as string | undefined;
  return (env && /^https?:\/\//.test(env) ? env : window.location.origin).replace(/\/+$/, '');
}

export function shortLink(id: string): string {
  return dynamicQrUrl(appOrigin(), id);
}

/** Short link without the scheme, as the design shows it. */
export function shortLinkLabel(id: string): string {
  return shortLink(id).replace(/^https?:\/\//, '');
}

export type QrStatus = 'active' | 'expired' | 'limit' | 'inactive';

export function qrStatus(row: Pick<QrRow, 'type' | 'is_active' | 'expires_at' | 'scan_limit' | 'scan_count'>, now = Date.now()): QrStatus {
  if (row.is_active === false) return 'inactive';
  if (!isDynamicType(row.type)) return 'active';
  if (row.expires_at && new Date(row.expires_at).getTime() <= now) return 'expired';
  if (row.scan_limit != null && row.scan_count >= row.scan_limit) return 'limit';
  return 'active';
}

/** Days before the end date, and share of the scan limit, from which a working code counts as "stopping soon". */
export const SOON_DAYS = 7;
export const SOON_SHARE = 0.9;

export type QrSoon = { kind: 'expiry'; days: number } | { kind: 'limit'; left: number };

/**
 * A dynamic code that still works but will stop soon: its end date is within 7 days, or it has used
 * 90% or more of its scan limit. Null otherwise, and for codes that already stopped.
 */
export function qrSoon(row: Pick<QrRow, 'type' | 'is_active' | 'expires_at' | 'scan_limit' | 'scan_count'>, now = Date.now()): QrSoon | null {
  if (qrStatus(row, now) !== 'active' || !isDynamicType(row.type)) return null;
  if (row.expires_at) {
    const ms = new Date(row.expires_at).getTime() - now;
    if (ms <= SOON_DAYS * 86_400_000) return { kind: 'expiry', days: Math.max(1, Math.ceil(ms / 86_400_000)) };
  }
  if (row.scan_limit != null && row.scan_limit > 0 && row.scan_count >= Math.ceil(row.scan_limit * SOON_SHARE)) {
    return { kind: 'limit', left: row.scan_limit - row.scan_count };
  }
  return null;
}

/** "3 хоногт дуусна" or "2 уншилт үлдсэн". */
export function soonText(s: QrSoon): string {
  return s.kind === 'expiry' ? t('{days} хоногт дуусна', { days: s.days }) : t('{left} уншилт үлдсэн', { left: s.left });
}

export function statusInfo(row: QrRow, now = Date.now()): { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted'; icon: 'ok' | 'clock' | 'stop' | 'pause' } {
  const soon = qrSoon(row, now);
  if (soon) return { label: soonText(soon), tone: 'warn', icon: soon.kind === 'expiry' ? 'clock' : 'stop' };
  switch (qrStatus(row, now)) {
    case 'expired':
      return { label: t('Хугацаа дууссан'), tone: 'bad', icon: 'clock' };
    case 'limit':
      return { label: t('Хязгаарт хүрсэн {scan_limit}/{scan_limit}', { scan_limit: row.scan_limit }), tone: 'warn', icon: 'stop' };
    case 'inactive':
      return { label: t('Идэвхгүй'), tone: 'muted', icon: 'pause' };
    default:
      return { label: t('Идэвхтэй'), tone: 'ok', icon: 'ok' };
  }
}

/** 1 284 — groups of three with a space, as in the design. */
export function fmtNum(n: number | null | undefined): string {
  return fmtNumIn(n);
}

/** "10-аас" in Mongolian; just the number in other languages. */
export function ablative(n: number): string {
  return getLang() === 'mn' ? `${fmtNum(n)}-${ablSuffix(n)}` : fmtNum(n);
}

/** "10-аас 3 ашигласан", or just the count when the limit is 0 (no limit). */
export function usageText(limit: number, count: number): string {
  return limit > 0 ? t('{limit:abl} {count} ашигласан', { limit, count }) : t('{count} QR, хязгааргүй', { count });
}

const TZ_NAMES: Record<string, string> = translated({
  'Asia/Ulaanbaatar': 'Улаанбаатар',
  'Asia/Hovd': 'Ховд',
  'Asia/Choibalsan': 'Чойбалсан',
  'Asia/Shanghai': 'Бээжин',
  'Asia/Seoul': 'Сөүл',
  'Asia/Tokyo': 'Токио',
  'Europe/Moscow': 'Москва',
  'Europe/Berlin': 'Берлин',
  'Europe/London': 'Лондон',
  'America/New_York': 'Нью-Йорк',
  UTC: 'UTC',
});

/** "Улаанбаатар" instead of "Asia/Ulaanbaatar"; unknown zones keep their city part. */
export function tzName(tz?: string | null): string {
  const zone = tz || DEFAULT_TZ;
  return TZ_NAMES[zone] ?? zone.split('/').pop()!.replace(/_/g, ' ');
}

/** "2026.09.02-оос" — a formatted date with the suffix of its day number. */
export function dateAblative(iso: string, tz?: string | null): string {
  const d = fmtDate(iso, tz);
  if (!d) return '';
  return getLang() === 'mn' ? `${d}-${ablSuffix(Number(d.slice(-2)))}` : d;
}

function partsIn(date: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  return p;
}

function safeTz(tz?: string | null): string {
  if (!tz) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TZ;
  }
}

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A day in the language's usual order: 2027.04.30 (mn, ko), 30.04.2027 (ru), Apr 30, 2027 (en). */
function dayText(p: Record<string, string>): string {
  switch (getLang()) {
    case 'ru': return `${p.day}.${p.month}.${p.year}`;
    case 'en': return `${EN_MONTHS[Number(p.month) - 1]} ${Number(p.day)}, ${p.year}`;
    default: return `${p.year}.${p.month}.${p.day}`;
  }
}

/** 2027.04.30 in the given zone (in the order of the current language). */
export function fmtDate(iso: string | null | undefined, tz?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dayText(partsIn(d, safeTz(tz)));
}

/** 2027.04.30 14:05 in the given zone. */
export function fmtDateTime(iso: string | Date | null | undefined, tz?: string | null): string {
  if (!iso) return '';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = partsIn(d, safeTz(tz));
  return `${dayText(p)} ${p.hour}:${p.minute}`;
}

const WEEKDAYS: Record<string, string> = translated({ Mon: 'Даваа', Tue: 'Мягмар', Wed: 'Лхагва', Thu: 'Пүрэв', Fri: 'Баасан', Sat: 'Бямба', Sun: 'Ням' });

export function weekdayIn(date: Date, tz?: string | null): string {
  return WEEKDAYS[partsIn(date, safeTz(tz)).weekday] ?? '';
}

export function timeIn(date: Date, tz?: string | null): string {
  const p = partsIn(date, safeTz(tz));
  return `${p.hour}:${p.minute}`;
}

/** "Өнөөдөр 14:32", "Өчигдөр 19:20" or "2026.12.01 09:10". */
export function fmtRelative(iso: string, tz?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const zone = safeTz(tz);
  const day = fmtDate(iso, zone);
  const today = fmtDate(new Date().toISOString(), zone);
  const yesterday = fmtDate(new Date(Date.now() - 86_400_000).toISOString(), zone);
  if (day === today) return t('Өнөөдөр {time}', { time: timeIn(d, zone) });
  if (day === yesterday) return t('Өчигдөр {time}', { time: timeIn(d, zone) });
  return fmtDateTime(d, zone);
}

/** Whole days from now until `iso` (negative when past). */
export function daysUntil(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

/** YYYY-MM-DD of an ISO instant in a zone, for <input type="date">. */
export function isoToDateInput(iso: string | null | undefined, tz = DEFAULT_TZ): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = partsIn(d, safeTz(tz));
  return `${p.year}-${p.month}-${p.day}`;
}

/** A date picked by a person means "until the end of that day" in their zone. */
export function dateInputToEndOfDayIso(value: string, tz = DEFAULT_TZ): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = parseDateTimeInZone(`${value}T23:59:59`, tz);
  return d ? d.toISOString() : null;
}

export function deviceLabel(value: string | null | undefined): string {
  switch ((value || '').toLowerCase()) {
    case 'mobile': return t('Гар утас');
    case 'tablet': return t('Таблет');
    case 'desktop': return t('Компьютер');
    case 'console': return t('Тоглоомын төхөөрөмж');
    case 'smarttv': return t('Ухаалаг ТВ');
    case 'wearable': return t('Ухаалаг цаг');
    case '':
    case 'unknown': return t('Тодорхойгүй');
    default: return value as string;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string | undefined): value is string {
  return !!value && UUID_RE.test(value);
}

/** Download a text file built in the browser. */
export function downloadText(fileName: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** CSV cell, quoted, with spreadsheet formula injection neutralised. */
export function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function deleteText(row: Pick<QrRow, 'type' | 'scan_count'>): string {
  return isDynamicType(row.type)
    ? t('Хэвлэсэн кодыг уншуулахад «QR код олдсонгүй» гэж харагдана. {scan_count} уншилтын статистик хамт устна. Энэ үйлдлийг буцаах боломжгүй.', { scan_count: row.scan_count })
    : t('Жагсаалтаас хасагдана. Хэвлэсэн код ажилласаар байх болно, учир нь мэдээлэл кодод шууд бичигдсэн.');
}
