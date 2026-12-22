import { DEFAULT_TZ, dynamicQrUrl, isDynamicType, parseDateTimeInZone } from '../shared/qr/payloads';
import type { QrRow, QrType } from '../lib/apiTypes';


export const TYPE_LABELS: Record<QrType, string> = {
  url: 'Вэб холбоос',
  bio: 'Мини вэб',
  file: 'Файл, зураг',
  app: 'Апп татах',
  vcard: 'Нэрийн хуудас',
  mini_web_contact: 'Мини вэб + харилцагч',
  phone: 'Утасны дугаар',
  text: 'Текст',
  wifi: 'Wi-Fi',
  event: 'Арга хэмжээ',
  menu: 'Хоолны цэс',
  feedback: 'Санал, үнэлгээ',
  image_sequence: 'Ээлжит зураг',
  vcard_bulk: 'Нэрийн хуудас (Excel)',
  phone_bulk: 'Утасны дугаар (Excel)',
};

export function typeLabel(type: string): string {
  return (TYPE_LABELS as Record<string, string>)[type] ?? type;
}

export function kindLabel(type: string): string {
  return isDynamicType(type) ? 'Засварлах боломжтой' : 'Шууд кодлогдсон';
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

export function statusInfo(row: QrRow): { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted'; icon: 'ok' | 'clock' | 'stop' | 'pause' } {
  switch (qrStatus(row)) {
    case 'expired':
      return { label: 'Хугацаа дууссан', tone: 'bad', icon: 'clock' };
    case 'limit':
      return { label: `Хязгаарт хүрсэн ${row.scan_limit}/${row.scan_limit}`, tone: 'warn', icon: 'stop' };
    case 'inactive':
      return { label: 'Идэвхгүй', tone: 'muted', icon: 'pause' };
    default:
      return { label: 'Идэвхтэй', tone: 'ok', icon: 'ok' };
  }
}

/** 1 284 — groups of three with a space, as in the design. */
export function fmtNum(n: number | null | undefined): string {
  return String(Math.round(n ?? 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

const ABL_DIGIT = ['', 'ээс', 'оос', 'аас', 'өөс', 'аас', 'аас', 'оос', 'аас', 'өөс'];
// 10 арав→арваас, 20 хорь→хориос, 30 гуч→гучаас, 40 дөч→дөчөөс, 50 тавь→тавиас,
// 60 жар→жараас, 70 дал→далаас, 80 ная→наяас, 90 ер→ерөөс.
const ABL_TENS = ['', 'аас', 'иос', 'аас', 'өөс', 'иас', 'аас', 'аас', 'аас', 'өөс'];

/**
 * Number with the Mongolian ablative suffix ("-аас/-ээс/-оос/-өөс"), which
 * follows the vowel of the last spoken word: 20-оос, 10-аас, 4-өөс, 1-ээс.
 */
export function ablSuffix(n: number): string {
  const v = Math.abs(Math.round(n));
  if (v === 0) return 'ээс';
  if (v % 10) return ABL_DIGIT[v % 10];
  if (v % 100) return ABL_TENS[(v % 100) / 10];
  // 100 зуу→зуугаас, 1000 мянга→мянгаас.
  if (v % 1000) return 'гаас';
  return 'аас';
}

export function ablative(n: number): string {
  return `${fmtNum(n)}-${ablSuffix(n)}`;
}

/** "10-аас 3 ашигласан", or just the count when the limit is 0 (no limit). */
export function usageText(limit: number, count: number): string {
  return limit > 0 ? `${ablative(limit)} ${fmtNum(count)} ашигласан` : `${fmtNum(count)} QR, хязгааргүй`;
}

const TZ_NAMES: Record<string, string> = {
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
};

/** "Улаанбаатар" instead of "Asia/Ulaanbaatar"; unknown zones keep their city part. */
export function tzName(tz?: string | null): string {
  const zone = tz || DEFAULT_TZ;
  return TZ_NAMES[zone] ?? zone.split('/').pop()!.replace(/_/g, ' ');
}

/** "2026.09.02-оос" — a formatted date with the suffix of its day number. */
export function dateAblative(iso: string, tz?: string | null): string {
  const d = fmtDate(iso, tz);
  return d ? `${d}-${ablSuffix(Number(d.slice(-2)))}` : '';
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

/** 2027.04.30 in the given zone. */
export function fmtDate(iso: string | null | undefined, tz?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = partsIn(d, safeTz(tz));
  return `${p.year}.${p.month}.${p.day}`;
}

/** 2027.04.30 14:05 in the given zone. */
export function fmtDateTime(iso: string | Date | null | undefined, tz?: string | null): string {
  if (!iso) return '';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = partsIn(d, safeTz(tz));
  return `${p.year}.${p.month}.${p.day} ${p.hour}:${p.minute}`;
}

const WEEKDAYS: Record<string, string> = { Mon: 'Даваа', Tue: 'Мягмар', Wed: 'Лхагва', Thu: 'Пүрэв', Fri: 'Баасан', Sat: 'Бямба', Sun: 'Ням' };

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
  if (day === today) return `Өнөөдөр ${timeIn(d, zone)}`;
  if (day === yesterday) return `Өчигдөр ${timeIn(d, zone)}`;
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
    case 'mobile': return 'Гар утас';
    case 'tablet': return 'Таблет';
    case 'desktop': return 'Компьютер';
    case 'console': return 'Тоглоомын төхөөрөмж';
    case 'smarttv': return 'Ухаалаг ТВ';
    case 'wearable': return 'Ухаалаг цаг';
    case '':
    case 'unknown': return 'Тодорхойгүй';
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
    ? `Хэвлэсэн кодыг уншуулахад «QR код олдсонгүй» гэж харагдана. ${fmtNum(row.scan_count)} уншилтын статистик хамт устна. Энэ үйлдлийг буцаах боломжгүй.`
    : 'Жагсаалтаас хасагдана. Хэвлэсэн код ажилласаар байх болно, учир нь мэдээлэл кодод шууд бичигдсэн.';
}
