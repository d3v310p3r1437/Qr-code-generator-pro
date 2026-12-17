/**
 * Pure builders for every payload this app puts into a QR code or serves
 * behind a dynamic QR link. Shared by the browser (preview) and the server
 * (what is saved and served), so both always produce the same bytes.
 *
 * Standards followed:
 * - Wi-Fi: ZXing "WIFI:" MECARD-style format (T, S, P, H fields; \ ; , : " escaped).
 * - Phone: RFC 3966 tel: URI.
 * - vCard: RFC 2426 (vCard 3.0), CRLF line endings, TEXT escaping, 75-octet folding.
 * - Event: RFC 5545 iCalendar with PRODID, UID, DTSTAMP, UTC times, TEXT escaping, folding.
 * - URLs: WHATWG URL parsing, http(s) only.
 */

export const DEFAULT_TZ = 'Asia/Ulaanbaatar';

export const DYNAMIC_TYPES = [
  'url', 'bio', 'file', 'app', 'vcard', 'mini_web_contact', 'event', 'vcard_bulk', 'menu',
] as const;
export const STATIC_TYPES = ['phone', 'text', 'wifi', 'phone_bulk'] as const;
export const ALL_TYPES = [...DYNAMIC_TYPES, ...STATIC_TYPES] as const;

export type QrType = (typeof ALL_TYPES)[number];
export type DynamicType = (typeof DYNAMIC_TYPES)[number];
export type StaticType = (typeof STATIC_TYPES)[number];

export function isDynamicType(type: string): type is DynamicType {
  return (DYNAMIC_TYPES as readonly string[]).includes(type);
}

export function isQrType(type: string): type is QrType {
  return (ALL_TYPES as readonly string[]).includes(type);
}

/** Max characters for a static text QR, matching the design's counter. */
export const TEXT_MAX = 300;

// ---------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------

/**
 * Turns user input into an absolute http(s) URL, or returns null when it is
 * not one. Adds https:// when the scheme is missing. Rejects javascript:,
 * data:, file: and every other scheme, and hosts without a dot (except
 * localhost, kept for development).
 */
export function normalizeHttpUrl(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  let raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname) return null;
  if (url.username || url.password) return null;
  if (url.hostname !== 'localhost' && !url.hostname.includes('.')) return null;
  return url.toString();
}

/** The address a dynamic QR encodes. */
export function dynamicQrUrl(origin: string, id: string): string {
  return `${origin.replace(/\/+$/, '')}/r/${encodeURIComponent(id)}`;
}

// ---------------------------------------------------------------------------
// Phone (RFC 3966)
// ---------------------------------------------------------------------------

/**
 * Normalizes a phone number to a global-number-digits string: an optional
 * leading "+" and 3 to 15 digits (E.164 maximum). Spaces, dashes, dots and
 * brackets are visual separators and are dropped. Returns null otherwise.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const plus = trimmed.startsWith('+') ? '+' : '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 3 || digits.length > 15) return null;
  return plus + digits;
}

export function buildTelPayload(phone: string): string {
  const normalized = normalizePhone(phone);
  if (!normalized) throw new PayloadError('phone', 'Утасны дугаар буруу байна');
  return `tel:${normalized}`;
}

// ---------------------------------------------------------------------------
// Wi-Fi
// ---------------------------------------------------------------------------

export type WifiEncryption = 'WPA' | 'WEP' | 'nopass';

export interface WifiContent {
  ssid: string;
  password?: string;
  encryption: WifiEncryption;
  hidden?: boolean;
}

/** Escapes \ ; , : and " with a backslash, as the WIFI: format requires. */
export function escapeWifi(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

export function buildWifiPayload(content: WifiContent): string {
  const ssid = content.ssid ?? '';
  if (!ssid) throw new PayloadError('ssid', 'Wi-Fi сүлжээний нэрийг бичнэ үү');
  if (ssid.length > 32 && new TextEncoder().encode(ssid).length > 32) {
    throw new PayloadError('ssid', 'Wi-Fi сүлжээний нэр 32 байтаас урт байна');
  }
  const enc: WifiEncryption = content.encryption === 'WEP' || content.encryption === 'nopass' ? content.encryption : 'WPA';
  let out = `WIFI:T:${enc};S:${escapeWifi(ssid)};`;
  if (enc !== 'nopass') {
    const pw = content.password ?? '';
    if (!pw) throw new PayloadError('password', 'Wi-Fi нууц үгийг бичнэ үү');
    if (enc === 'WPA' && (pw.length < 8 || pw.length > 63)) {
      throw new PayloadError('password', 'WPA нууц үг 8-63 тэмдэгт байна');
    }
    out += `P:${escapeWifi(pw)};`;
  }
  if (content.hidden) out += 'H:true;';
  return `${out};`;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

export function buildTextPayload(text: string): string {
  if (!text || !text.trim()) throw new PayloadError('text', 'Текстээ бичнэ үү');
  if ([...text].length > TEXT_MAX) throw new PayloadError('text', `Текст ${TEXT_MAX} тэмдэгтээс урт байна`);
  return text;
}

// ---------------------------------------------------------------------------
// Shared helpers for vCard and iCalendar
// ---------------------------------------------------------------------------

/** RFC 2426 / RFC 5545 TEXT escaping: backslash, semicolon, comma, newline. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Folds a content line so no physical line exceeds 75 octets, continuing
 * with CRLF + one space. Never splits a UTF-8 character.
 */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (currentBytes + size > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    currentBytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function joinLines(lines: string[]): string {
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// ---------------------------------------------------------------------------
// vCard 3.0
// ---------------------------------------------------------------------------

export interface VCardContent {
  firstName?: string;
  lastName?: string;
  organization?: string;
  department?: string;
  title?: string;
  /** Work phone */
  phone?: string;
  /** Mobile phone */
  personalPhone?: string;
  email?: string;
  website?: string;
  address?: string;
  note?: string;
}

export function buildVCard(content: VCardContent): string {
  const first = clean(content.firstName);
  const last = clean(content.lastName);
  const org = clean(content.organization);
  const fn = [first, last].filter(Boolean).join(' ') || org;
  if (!fn) throw new PayloadError('firstName', 'Нэрээ бичнэ үү');

  const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
  lines.push(`N:${escapeText(last)};${escapeText(first)};;;`);
  lines.push(`FN:${escapeText(fn)}`);

  const dept = clean(content.department);
  if (org || dept) lines.push(`ORG:${escapeText(org)}${dept ? `;${escapeText(dept)}` : ''}`);
  const title = clean(content.title);
  if (title) lines.push(`TITLE:${escapeText(title)}`);

  const mobile = normalizePhone(content.personalPhone);
  if (clean(content.personalPhone) && !mobile) throw new PayloadError('personalPhone', 'Гар утасны дугаар буруу байна');
  if (mobile) lines.push(`TEL;TYPE=CELL,VOICE:${mobile}`);
  const work = normalizePhone(content.phone);
  if (clean(content.phone) && !work) throw new PayloadError('phone', 'Ажлын утасны дугаар буруу байна');
  if (work) lines.push(`TEL;TYPE=WORK,VOICE:${work}`);

  const email = clean(content.email);
  if (email) {
    if (!isEmail(email)) throw new PayloadError('email', 'Имэйл хаяг буруу байна');
    lines.push(`EMAIL;TYPE=INTERNET,PREF:${email}`);
  }
  const website = clean(content.website);
  if (website) {
    const url = normalizeHttpUrl(website);
    if (!url) throw new PayloadError('website', 'Вэб хаяг буруу байна');
    lines.push(`URL:${url}`);
  }
  const address = clean(content.address);
  if (address) lines.push(`ADR;TYPE=WORK:;;${escapeText(address)};;;;`);
  const note = clean(content.note);
  if (note) lines.push(`NOTE:${escapeText(note)}`);

  lines.push('END:VCARD');
  return joinLines(lines);
}

export function vcardFileName(content: VCardContent): string {
  const base = [clean(content.firstName), clean(content.lastName)].filter(Boolean).join('_') || 'contact';
  return `${safeFileName(base)}.vcf`;
}

// ---------------------------------------------------------------------------
// iCalendar event
// ---------------------------------------------------------------------------

export interface EventContent {
  title: string;
  description?: string;
  location?: string;
  /** ISO 8601 with offset or Z, or a local "YYYY-MM-DDTHH:mm" read in `tz`. */
  startDate: string;
  endDate: string;
  /** IANA time zone used for local times without an offset. */
  tz?: string;
}

/**
 * Converts a date-time string to a UTC Date. Strings with "Z" or an offset are
 * absolute. Strings without one are wall-clock times in `tz`.
 */
export function parseDateTimeInZone(input: string, tz: string = DEFAULT_TZ): Date | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  const s = input.trim();
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, se] = m;
  const asUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, se ? +se : 0);
  // Two passes handle DST edges: guess the offset, then correct with the offset at the result.
  let ts = asUtc - zoneOffsetMs(asUtc, tz);
  ts = asUtc - zoneOffsetMs(ts, tz);
  const out = new Date(ts);
  return Number.isNaN(out.getTime()) ? null : out;
}

/** Offset of `tz` from UTC, in ms, at the given instant. */
export function zoneOffsetMs(instant: number, tz: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const parts: Record<string, number> = {};
  for (const p of fmt.formatToParts(new Date(instant))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return wall - Math.floor(instant / 1000) * 1000;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Formats a Date as an RFC 5545 UTC DATE-TIME: 20261220T060000Z. */
export function icsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function buildICalendar(content: EventContent, opts: { uid: string; now?: Date }): string {
  const title = clean(content.title);
  if (!title) throw new PayloadError('title', 'Арга хэмжээний нэрийг бичнэ үү');
  const tz = content.tz && isValidTimeZone(content.tz) ? content.tz : DEFAULT_TZ;
  const start = parseDateTimeInZone(content.startDate, tz);
  if (!start) throw new PayloadError('startDate', 'Эхлэх цаг буруу байна');
  const end = parseDateTimeInZone(content.endDate, tz);
  if (!end) throw new PayloadError('endDate', 'Дуусах цаг буруу байна');
  if (end.getTime() <= start.getTime()) throw new PayloadError('endDate', 'Дуусах цаг эхлэх цагаас хойш байна');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//QR Code Generator Pro//QR Event//MN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${opts.uid}`,
    `DTSTAMP:${icsUtc(opts.now ?? new Date())}`,
    `DTSTART:${icsUtc(start)}`,
    `DTEND:${icsUtc(end)}`,
    `SUMMARY:${escapeText(title)}`,
  ];
  const description = clean(content.description);
  if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
  const location = clean(content.location);
  if (location) lines.push(`LOCATION:${escapeText(location)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return joinLines(lines);
}

// ---------------------------------------------------------------------------
// Time-based routing (url type)
// ---------------------------------------------------------------------------

export interface RoutingRule {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  url: string;
}

function minutesOf(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * Picks the first rule whose window contains the current wall-clock time in
 * `tz`. Windows that cross midnight (22:00-06:00) are supported. Start is
 * inclusive, end is exclusive.
 */
export function pickRoutedUrl(rules: RoutingRule[] | null | undefined, now: Date, tz: string = DEFAULT_TZ): string | null {
  if (!rules?.length) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: isValidTimeZone(tz) ? tz : DEFAULT_TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })
    .formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value);
  const mi = Number(parts.find((p) => p.type === 'minute')?.value);
  const cur = h * 60 + mi;
  for (const rule of rules) {
    const s = minutesOf(rule.startTime);
    const e = minutesOf(rule.endTime);
    const url = normalizeHttpUrl(rule.url);
    if (s === null || e === null || !url || s === e) continue;
    const inside = s < e ? cur >= s && cur < e : cur >= s || cur < e;
    if (inside) return url;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Static payload dispatcher
// ---------------------------------------------------------------------------

export type StaticContent =
  | { type: 'text'; text: string }
  | { type: 'phone' | 'phone_bulk'; phone: string }
  | { type: 'wifi'; ssid: string; password?: string; encryption: WifiEncryption; hidden?: boolean };

export function buildStaticPayload(content: StaticContent): string {
  switch (content.type) {
    case 'text':
      return buildTextPayload(content.text);
    case 'phone':
    case 'phone_bulk':
      return buildTelPayload(content.phone);
    case 'wifi':
      return buildWifiPayload(content);
  }
}

// ---------------------------------------------------------------------------
// Rendering guidance
// ---------------------------------------------------------------------------

export type EcLevel = 'L' | 'M' | 'Q' | 'H';

/** Error correction: M by default, H when a logo covers part of the code. */
export function errorCorrectionFor(hasLogo: boolean): EcLevel {
  return hasLogo ? 'H' : 'M';
}

/** Largest share of the code's width a centered logo may take. */
export const LOGO_MAX_RATIO = 0.22;
/** Quiet zone in modules (ISO/IEC 18004 requires at least 4). */
export const QUIET_ZONE_MODULES = 4;

function channel(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function parseHexColor(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) return 0;
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

export function contrastRatio(fg: string, bg: string): number {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

export type CheckLevel = 0 | 1 | 2; // ok, warning, error

export interface ScanCheck {
  level: CheckLevel;
  text: string;
}

/** The readability checks the design shows beside the preview. */
export function scanChecks(opts: {
  fg: string;
  bg: string;
  logo: boolean;
  logoPct: number;
  corners: string;
  /** Dot shape; round 'dots' leave gaps that weaker scanners misread. */
  dots?: string;
  modules: number | null;
}): ScanCheck[] {
  const out: ScanCheck[] = [];
  const cr = contrastRatio(opts.fg, opts.bg);
  const crs = `${cr.toFixed(1).replace('.', ',')}:1`;
  if (cr >= 4.5) out.push({ level: 0, text: `Өнгөний ялгарал сайн (${crs}).` });
  else if (cr >= 3) out.push({ level: 1, text: `Өнгөний ялгарал сул (${crs}). Кодын өнгийг бараан болговол найдвартай уншигдана.` });
  else out.push({ level: 2, text: `Өнгөний ялгарал хэт бага (${crs}). Ихэнх утас уншиж чадахгүй.` });
  if (relativeLuminance(opts.fg) > relativeLuminance(opts.bg)) {
    out.push({ level: 1, text: 'Цайвар код бараан дэвсгэр дээр байна. Зарим уншигч урвуу өнгийг танихгүй.' });
  }
  if (opts.logo) {
    if (opts.logoPct > LOGO_MAX_RATIO * 100) out.push({ level: 2, text: `Лого хэт том (${opts.logoPct}%). ${LOGO_MAX_RATIO * 100}%-иас бага болгоно уу.` });
    else out.push({ level: 0, text: `Лого ${opts.logoPct}%, алдаа засах түвшин H.` });
  }
  out.push({ level: 0, text: `Эргэн тойронд ${QUIET_ZONE_MODULES} модулийн цагаан зай үлдсэн.` });
  if (opts.corners !== 'square') {
    out.push({ level: 1, text: 'Дугуй булантай кодыг зарим уншигч танихгүй байж магадгүй. Хэвлэхээс өмнө 2-3 утсаар туршина уу.' });
  }
  if (opts.dots === 'dots') {
    out.push({ level: 1, text: 'Дугуй цэгтэй кодыг сул уншигч алдаж уншиж болно. Хэвлэхээс өмнө 2-3 утсаар туршина уу, эсвэл «Дөрвөлжин»/«Зөөлөн» цэг сонгоно уу.' });
  }
  if (opts.modules === null) out.push({ level: 2, text: 'Мэдээлэл хэт урт тул код үүсэхгүй. Текстээ богиносгоно уу.' });
  else if (opts.modules > 45) {
    out.push({ level: 1, text: `Код нягт байна (${opts.modules}×${opts.modules}). ${minPrintCm(opts.modules).toString().replace('.', ',')} см-ээс жижиг хэвлэхгүй байна уу.` });
  } else out.push({ level: 0, text: `Нягтрал хэвийн (${opts.modules}×${opts.modules} модуль).` });
  return out;
}

/** Smallest print size in cm, assuming at least 0.6 mm per module. */
export function minPrintCm(modules: number): number {
  return Math.max(2, Math.ceil((modules + QUIET_ZONE_MODULES * 2) * 0.06 * 2) / 2);
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export function isEmail(value: string): boolean {
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/.test(value) && value.length <= 254;
}

export function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/^\.+/, '').slice(0, 80) || 'file';
}

export class PayloadError extends Error {
  constructor(public field: string, message: string) {
    super(message);
    this.name = 'PayloadError';
  }
}
