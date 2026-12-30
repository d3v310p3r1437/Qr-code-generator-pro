import { t } from '../i18n';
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
  'url', 'bio', 'file', 'app', 'vcard', 'mini_web_contact', 'event', 'vcard_bulk', 'menu', 'feedback', 'image_sequence',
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
  if (!normalized) throw new PayloadError('phone', t('Утасны дугаар буруу байна'));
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
  if (!ssid) throw new PayloadError('ssid', t('Wi-Fi сүлжээний нэрийг бичнэ үү'));
  if (ssid.length > 32 && new TextEncoder().encode(ssid).length > 32) {
    throw new PayloadError('ssid', t('Wi-Fi сүлжээний нэр 32 байтаас урт байна'));
  }
  const enc: WifiEncryption = content.encryption === 'WEP' || content.encryption === 'nopass' ? content.encryption : 'WPA';
  let out = `WIFI:T:${enc};S:${escapeWifi(ssid)};`;
  if (enc !== 'nopass') {
    const pw = content.password ?? '';
    if (!pw) throw new PayloadError('password', t('Wi-Fi нууц үгийг бичнэ үү'));
    if (enc === 'WPA' && (pw.length < 8 || pw.length > 63)) {
      throw new PayloadError('password', t('WPA нууц үг 8-63 тэмдэгт байна'));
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
  if (!text || !text.trim()) throw new PayloadError('text', t('Текстээ бичнэ үү'));
  if ([...text].length > TEXT_MAX) throw new PayloadError('text', t('Текст {TEXT_MAX} тэмдэгтээс урт байна', { TEXT_MAX }));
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
  if (!fn) throw new PayloadError('firstName', t('Нэрээ бичнэ үү'));

  const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
  lines.push(`N:${escapeText(last)};${escapeText(first)};;;`);
  lines.push(`FN:${escapeText(fn)}`);

  const dept = clean(content.department);
  if (org || dept) lines.push(`ORG:${escapeText(org)}${dept ? `;${escapeText(dept)}` : ''}`);
  const title = clean(content.title);
  if (title) lines.push(`TITLE:${escapeText(title)}`);

  const mobile = normalizePhone(content.personalPhone);
  if (clean(content.personalPhone) && !mobile) throw new PayloadError('personalPhone', t('Гар утасны дугаар буруу байна'));
  if (mobile) lines.push(`TEL;TYPE=CELL,VOICE:${mobile}`);
  const work = normalizePhone(content.phone);
  if (clean(content.phone) && !work) throw new PayloadError('phone', t('Ажлын утасны дугаар буруу байна'));
  if (work) lines.push(`TEL;TYPE=WORK,VOICE:${work}`);

  const email = clean(content.email);
  if (email) {
    if (!isEmail(email)) throw new PayloadError('email', t('Имэйл хаяг буруу байна'));
    lines.push(`EMAIL;TYPE=INTERNET,PREF:${email}`);
  }
  const website = clean(content.website);
  if (website) {
    const url = normalizeHttpUrl(website);
    if (!url) throw new PayloadError('website', t('Вэб хаяг буруу байна'));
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
  if (!title) throw new PayloadError('title', t('Арга хэмжээний нэрийг бичнэ үү'));
  const tz = content.tz && isValidTimeZone(content.tz) ? content.tz : DEFAULT_TZ;
  const start = parseDateTimeInZone(content.startDate, tz);
  if (!start) throw new PayloadError('startDate', t('Эхлэх цаг буруу байна'));
  const end = parseDateTimeInZone(content.endDate, tz);
  if (!end) throw new PayloadError('endDate', t('Дуусах цаг буруу байна'));
  if (end.getTime() <= start.getTime()) throw new PayloadError('endDate', t('Дуусах цаг эхлэх цагаас хойш байна'));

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
// Smart routing (url type)
// ---------------------------------------------------------------------------

export const ROUTING_DEVICES = ['ios', 'android', 'other'] as const;
export type RoutingDevice = (typeof ROUTING_DEVICES)[number];

export const ROUTING_LIMITS = { rules: 10, langs: 10, countries: 30, maxScans: 10_000_000 } as const;

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const LANG_RE = /^[a-z]{2,3}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;

/**
 * One routing rule. Every condition is optional, a rule needs at least one, and a
 * rule matches only when all of its conditions do. Rules saved before smart
 * routing hold only startTime, endTime and url, and keep working unchanged.
 */
export interface RoutingRule {
  url: string;
  /** HH:mm, with endTime. 22:00-06:00 crosses midnight. */
  startTime?: string;
  endTime?: string;
  devices?: RoutingDevice[];
  /** Primary language subtags of the browser's first language, like "en". */
  langs?: string[];
  /** ISO 3166-1 alpha-2 codes, like "MN". */
  countries?: string[];
  /** Matches while the QR has been scanned at most this many times, this scan included. */
  maxScans?: number;
  /** A/B split: matches this share (1-99 %) of the scans that meet the other conditions. */
  percent?: number;
}

export interface RoutingContext {
  now: Date;
  tz?: string;
  device?: RoutingDevice | null;
  lang?: string | null;
  country?: string | null;
  scanCount?: number | null;
  /** Returns a number in [0, 1); Math.random by default. */
  random?: () => number;
}

function minutesOf(hhmm: string): number | null {
  const m = HHMM_RE.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** True when the rule has at least one condition, so it can ever match. */
export function ruleHasCondition(r: RoutingRule): boolean {
  return (
    (r.startTime !== undefined && r.endTime !== undefined) ||
    !!r.devices?.length ||
    !!r.langs?.length ||
    !!r.countries?.length ||
    r.maxScans !== undefined ||
    r.percent !== undefined
  );
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/**
 * Keeps only the well-formed parts of a stored rule. Returns null when the url is
 * not http(s) or no condition is left.
 */
export function cleanRoutingRule(raw: unknown): RoutingRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const url = typeof r.url === 'string' ? normalizeHttpUrl(r.url) : null;
  if (!url) return null;
  const out: RoutingRule = { url: r.url as string };
  if (typeof r.startTime === 'string' && typeof r.endTime === 'string' && HHMM_RE.test(r.startTime) && HHMM_RE.test(r.endTime) && r.startTime !== r.endTime) {
    out.startTime = r.startTime;
    out.endTime = r.endTime;
  }
  const strings = (v: unknown, re: RegExp, max: number) =>
    Array.isArray(v) ? uniq(v.filter((x): x is string => typeof x === 'string' && re.test(x))).slice(0, max) : [];
  const devices = Array.isArray(r.devices) ? uniq(r.devices.filter((d): d is RoutingDevice => (ROUTING_DEVICES as readonly unknown[]).includes(d))) : [];
  if (devices.length) out.devices = devices;
  const langs = strings(r.langs, LANG_RE, ROUTING_LIMITS.langs);
  if (langs.length) out.langs = langs;
  const countries = strings(r.countries, COUNTRY_RE, ROUTING_LIMITS.countries);
  if (countries.length) out.countries = countries;
  if (typeof r.maxScans === 'number' && Number.isInteger(r.maxScans) && r.maxScans >= 1 && r.maxScans <= ROUTING_LIMITS.maxScans) out.maxScans = r.maxScans;
  if (typeof r.percent === 'number' && Number.isInteger(r.percent) && r.percent >= 1 && r.percent <= 99) out.percent = r.percent;
  return ruleHasCondition(out) ? out : null;
}

function localMinutes(now: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: isValidTimeZone(tz) ? tz : DEFAULT_TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })
    .formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value);
  const mi = Number(parts.find((p) => p.type === 'minute')?.value);
  return h * 60 + mi;
}

/**
 * Picks the url of the first rule whose conditions all match the scan. A condition
 * whose scan value is unknown (no country header, say) does not match. The A/B
 * share is drawn last, only for a rule that meets everything else.
 */
export function pickRoute(rules: RoutingRule[] | null | undefined, ctx: RoutingContext): string | null {
  if (!rules?.length) return null;
  let cur: number | null = null;
  for (const rule of rules) {
    const url = normalizeHttpUrl(rule.url);
    if (!url || !ruleHasCondition(rule)) continue;
    if (rule.startTime !== undefined || rule.endTime !== undefined) {
      const s = minutesOf(rule.startTime ?? '');
      const e = minutesOf(rule.endTime ?? '');
      if (s === null || e === null || s === e) continue;
      cur ??= localMinutes(ctx.now, ctx.tz || DEFAULT_TZ);
      const inside = s < e ? cur >= s && cur < e : cur >= s || cur < e;
      if (!inside) continue;
    }
    if (rule.devices?.length && (!ctx.device || !rule.devices.includes(ctx.device))) continue;
    if (rule.langs?.length && (!ctx.lang || !rule.langs.includes(ctx.lang))) continue;
    if (rule.countries?.length && (!ctx.country || !rule.countries.includes(ctx.country.toUpperCase()))) continue;
    if (rule.maxScans !== undefined && (typeof ctx.scanCount !== 'number' || ctx.scanCount > rule.maxScans)) continue;
    if (rule.percent !== undefined && (ctx.random ?? Math.random)() * 100 >= rule.percent) continue;
    return url;
  }
  return null;
}

/** Time-only form kept for callers that only know the clock. */
export function pickRoutedUrl(rules: RoutingRule[] | null | undefined, now: Date, tz: string = DEFAULT_TZ): string | null {
  return pickRoute(rules, { now, tz, random: () => 1 });
}

/**
 * The primary subtag of the browser's most preferred language in an
 * Accept-Language header: "en-US,mn;q=0.8" gives "en". Null when none.
 */
export function primaryLanguage(header: string | null | undefined): string | null {
  if (!header) return null;
  let best: { tag: string; q: number } | null = null;
  for (const part of header.split(',').slice(0, 20)) {
    const [rawTag, ...params] = part.trim().split(';');
    const tag = rawTag.trim().toLowerCase().split('-')[0];
    if (!LANG_RE.test(tag)) continue;
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([01](?:\.\d{0,3})?)\s*$/.exec(p);
      if (m) q = Number(m[1]);
    }
    if (q > 0 && (!best || q > best.q)) best = { tag, q };
  }
  return best?.tag ?? null;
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
  if (cr >= 4.5) out.push({ level: 0, text: t('Өнгөний ялгарал сайн ({crs}).', { crs }) });
  else if (cr >= 3) out.push({ level: 1, text: t('Өнгөний ялгарал сул ({crs}). Кодын өнгийг бараан болговол найдвартай уншигдана.', { crs }) });
  else out.push({ level: 2, text: t('Өнгөний ялгарал хэт бага ({crs}). Ихэнх утас уншиж чадахгүй.', { crs }) });
  if (relativeLuminance(opts.fg) > relativeLuminance(opts.bg)) {
    out.push({ level: 1, text: t('Цайвар код бараан дэвсгэр дээр байна. Зарим уншигч урвуу өнгийг танихгүй.') });
  }
  if (opts.logo) {
    if (opts.logoPct > LOGO_MAX_RATIO * 100) out.push({ level: 2, text: t('Лого хэт том ({logoPct}%). {v}%-иас бага болгоно уу.', { logoPct: opts.logoPct, v: LOGO_MAX_RATIO * 100 }) });
    else out.push({ level: 0, text: t('Лого {logoPct}%, алдаа засах түвшин H.', { logoPct: opts.logoPct }) });
  }
  out.push({ level: 0, text: t('Эргэн тойронд {QUIET_ZONE_MODULES} модулийн цагаан зай үлдсэн.', { QUIET_ZONE_MODULES }) });
  if (opts.corners !== 'square') {
    out.push({ level: 1, text: t('Дугуй булантай кодыг зарим уншигч танихгүй байж магадгүй. Хэвлэхээс өмнө 2-3 утсаар туршина уу.') });
  }
  if (opts.dots === 'dots') {
    out.push({ level: 1, text: t('Дугуй цэгтэй кодыг сул уншигч алдаж уншиж болно. Хэвлэхээс өмнө 2-3 утсаар туршина уу, эсвэл «Дөрвөлжин»/«Зөөлөн» цэг сонгоно уу.') });
  }
  if (opts.modules === null) out.push({ level: 2, text: t('Мэдээлэл хэт урт тул код үүсэхгүй. Текстээ богиносгоно уу.') });
  else if (opts.modules > 45) {
    out.push({ level: 1, text: t('Код нягт байна ({modules}×{modules}). {replace} см-ээс жижиг хэвлэхгүй байна уу.', { modules: opts.modules, replace: minPrintCm(opts.modules).toString().replace('.', ',') }) });
  } else out.push({ level: 0, text: t('Нягтрал хэвийн ({modules}×{modules} модуль).', { modules: opts.modules }) });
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

const MN_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ү: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'sh', ъ: '', ы: 'y', ь: 'i', э: 'e', ю: 'yu', я: 'ya',
};

/**
 * A file name that Supabase Storage accepts as part of an object key.
 * Storage rejects keys with non-ASCII letters (for example "Зураг 1.png"), so
 * Mongolian Cyrillic is written in Latin letters and anything else outside
 * [A-Za-z0-9._-] becomes "_". The extension is kept. The person's own file
 * name is stored separately and shown everywhere; this is only the key.
 */
export function storageKeyName(value: string): string {
  const latin = Array.from(value.normalize('NFC'))
    .map((ch) => {
      const lower = ch.toLowerCase();
      const t = MN_LATIN[lower];
      if (t === undefined) return ch;
      return ch !== lower && t ? t[0].toUpperCase() + t.slice(1) : t;
    })
    .join('');
  const cleaned = latin.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const dot = cleaned.lastIndexOf('.');
  const rawBase = dot > 0 ? cleaned.slice(0, dot) : cleaned;
  const rawExt = dot > 0 ? cleaned.slice(dot + 1) : '';
  const ext = rawExt.replace(/[^A-Za-z0-9]+/g, '').slice(0, 10).toLowerCase();
  const base = rawBase.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[._-]+|[._-]+$/g, '').slice(0, 60) || 'file';
  return ext ? `${base}.${ext}` : base;
}

export class PayloadError extends Error {
  constructor(public field: string, message: string) {
    super(message);
    this.name = 'PayloadError';
  }
}
