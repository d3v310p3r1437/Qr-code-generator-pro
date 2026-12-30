/**
 * Pure logic of the create/edit page: form state, validation with the shared
 * payload builders, legacy row parsing, Excel row parsing, dates. No React,
 * no network, so it is unit-tested in Node (helpers.test.ts).
 */
import {
  buildICalendar,
  buildStaticPayload,
  buildTelPayload,
  buildVCard,
  DEFAULT_TZ,
  isDynamicType,
  isEmail,
  isValidTimeZone,
  normalizeHttpUrl,
  normalizePhone,
  PayloadError,
  type QrType,
  type StaticContent,
  type VCardContent,
  type WifiEncryption,
} from '../../shared/qr/payloads';
import type { BioContent, BioLink, CornersStyle, DotsStyle, QrRow, QrStyle, RoutingRule } from '../../lib/apiTypes';
import { BULK_MAX_ROWS, ROUTING_MAX_RULES } from './constants';
import { buildMenu, emptyMenu, menuFromContent, type MenuState } from './menuState';
import { buildRoutingRules, ruleStateFrom, type RuleState } from './routingState';
import { buildFeedback, emptyFeedback, feedbackFromContent, type FeedbackState } from './feedbackState';
import { buildSequence, emptySequence, sequenceFromContent, type SequenceState } from './imageSequenceState';

import { t, translated } from '../../shared/i18n';
export type FieldErrors = Record<string, string>;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface WifiState {
  ssid: string;
  password: string;
  encryption: WifiEncryption;
  hidden: boolean;
}

export type VCardState = Required<{ [K in keyof VCardContent]: string }>;

export interface EventState {
  title: string;
  description: string;
  location: string;
  startDate: string;
  endDate: string;
  tz: string;
}

export interface AppState {
  iosUrl: string;
  androidUrl: string;
  fallbackUrl: string;
}

export interface FileState {
  fileName: string;
  size: number | null;
  /** Storage path in `qrfiles`, or a legacy full URL. */
  path: string;
  mime: string;
}

export interface BioState extends Omit<BioContent, 'links'> {
  links: BioLink[];
}

export interface ContentState {
  url: string;
  text: string;
  phone: string;
  wifi: WifiState;
  vcard: VCardState;
  event: EventState;
  app: AppState;
  bio: BioState;
  file: FileState | null;
  menu: MenuState;
  feedback: FeedbackState;
  seq: SequenceState;
}

export type { RuleState } from './routingState';

export type PasswordMode = 'keep' | 'change' | 'remove';

export interface ProtectionState {
  /** YYYY-MM-DD in the browser's time zone, or '' */
  expiresDate: string;
  scanLimit: string;
  /** One scan per device: a second scan from the same browser shows "already scanned". */
  oncePerDevice: boolean;
  usePw: boolean;
  password: string;
  /** Edit mode, when the row already has a password. */
  pwMode: PasswordMode;
  routing: boolean;
  rules: RuleState[];
}

export const EMPTY_VCARD: VCardState = {
  firstName: '', lastName: '', organization: '', department: '', title: '',
  phone: '', personalPhone: '', email: '', website: '', address: '', note: '',
};

export const DEFAULT_BIO: BioState = {
  profile_image_url: '',
  name: '',
  position: '',
  company: '',
  bio: '',
  phone: '',
  personalPhone: '',
  email: '',
  website: '',
  address: '',
  links: [],
  theme_color: '#2F3BB0',
  text_color: '#15171C',
  background_color: '#F4F5F7',
  button_color: '#FFFFFF',
  button_text_color: '#15171C',
};

export function emptyContent(): ContentState {
  return {
    url: '',
    text: '',
    phone: '',
    wifi: { ssid: '', password: '', encryption: 'WPA', hidden: false },
    vcard: { ...EMPTY_VCARD },
    event: { title: '', description: '', location: '', startDate: '', endDate: '', tz: DEFAULT_TZ },
    app: { iosUrl: '', androidUrl: '', fallbackUrl: '' },
    bio: { ...DEFAULT_BIO, links: [] },
    file: null,
    menu: emptyMenu(),
    feedback: emptyFeedback(),
    seq: emptySequence(),
  };
}

export function emptyProtection(): ProtectionState {
  return { expiresDate: '', scanLimit: '', oncePerDevice: false, usePw: false, password: '', pwMode: 'keep', routing: false, rules: [] };
}

export const DEFAULT_STYLE: QrStyle = {
  fgColor: '#000000',
  bgColor: '#ffffff',
  dotsStyle: 'square',
  cornersStyle: 'square',
  logoSrc: null,
  logoSize: 18,
  caption: '',
};

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** "Valid until the 31st" means the end of that day in the person's own time zone. */
export function endOfLocalDayIso(date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
  if (Number.isNaN(d.getTime()) || d.getDate() !== Number(m[3])) return null;
  return d.toISOString();
}

/** An ISO instant as YYYY-MM-DD in the browser's time zone. */
export function localDateFromIso(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayLocal(now: Date = new Date()): string {
  return localDateFromIso(now.toISOString());
}

// ---------------------------------------------------------------------------
// Bio links
// ---------------------------------------------------------------------------

/** A link the bio page may open: http(s), or a mailto:/tel: we build ourselves. */
export function normalizeBioLinkUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/^mailto:/i.test(raw)) {
    const addr = raw.slice(7).trim();
    return isEmail(addr) ? `mailto:${addr}` : null;
  }
  if (/^tel:/i.test(raw)) {
    const p = normalizePhone(raw.slice(4));
    return p ? `tel:${p}` : null;
  }
  if (isEmail(raw)) return `mailto:${raw}`;
  if (/^\+?[\d\s().-]+$/.test(raw)) {
    const p = normalizePhone(raw);
    return p ? `tel:${p}` : null;
  }
  return normalizeHttpUrl(raw);
}

/** Back from a stored link to what the person typed. */
export function displayBioLinkUrl(url: string): string {
  if (/^mailto:/i.test(url)) return url.slice(7);
  if (/^tel:/i.test(url)) return url.slice(4);
  return url;
}

// ---------------------------------------------------------------------------
// Content per type
// ---------------------------------------------------------------------------

export interface BuiltContent {
  content: unknown | null;
  /** For static types, what the code encodes. */
  staticPayload: string | null;
  errors: FieldErrors;
  file_url?: string | null;
  file_type?: string | null;
}

const VCARD_FIELD_IDS: Record<string, string> = {
  firstName: 'v-firstName', lastName: 'v-lastName', organization: 'v-organization', personalPhone: 'v-personalPhone',
  phone: 'v-phone', email: 'v-email', website: 'v-website',
};

function trimObject<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string') {
      const t = v.trim();
      if (t) out[k] = t;
    } else if (v !== undefined && v !== null) out[k] = v;
  }
  return out as Partial<T>;
}

export function vcardContent(v: VCardState): VCardContent {
  return trimObject(v) as VCardContent;
}

/** Validates a vCard with the shared builder. Field errors keyed by input id. */
export function vcardErrors(content: VCardContent, prefix = 'v-'): FieldErrors {
  try {
    buildVCard(content);
    return {};
  } catch (e) {
    if (e instanceof PayloadError) {
      const id = prefix === 'v-' ? VCARD_FIELD_IDS[e.field] ?? `v-${e.field}` : `${prefix}${e.field}`;
      return { [id]: e.message };
    }
    throw e;
  }
}

function payloadErr(e: unknown, map: Record<string, string>, fallback: string): FieldErrors {
  if (e instanceof PayloadError) return { [map[e.field] ?? fallback]: e.message };
  throw e;
}

function staticContentFor(type: QrType, c: ContentState): StaticContent | null {
  if (type === 'text') return { type: 'text', text: c.text };
  if (type === 'phone' || type === 'phone_bulk') return { type: 'phone', phone: c.phone };
  if (type === 'wifi') {
    const w = c.wifi;
    return { type: 'wifi', ssid: w.ssid, encryption: w.encryption, hidden: w.hidden, password: w.encryption === 'nopass' ? undefined : w.password };
  }
  return null;
}

export function buildContent(type: QrType, c: ContentState): BuiltContent {
  const errors: FieldErrors = {};
  switch (type) {
    case 'url': {
      const url = normalizeHttpUrl(c.url);
      if (!url) errors['f-url'] = c.url.trim() ? t('Вэб хаяг буруу байна. Жишээ нь: example.mn/burtgel') : t('Очих вэб хаягийг бичнэ үү.');
      return { content: url ? { url } : null, staticPayload: null, errors };
    }
    case 'text':
    case 'phone':
    case 'wifi': {
      const sc = staticContentFor(type, c)!;
      try {
        const payload = buildStaticPayload(sc);
        const { type: _t, ...content } = sc;
        void _t;
        return { content: trimUndefined(content), staticPayload: payload, errors };
      } catch (e) {
        const msg = type === 'phone' && !c.phone.trim() ? { 'f-phone': t('Утасны дугаараа бичнэ үү.') } : null;
        return { content: null, staticPayload: null, errors: msg ?? payloadErr(e, { text: 'f-text', phone: 'f-phone', ssid: 'f-ssid', password: 'f-wpass' }, 'f-text') };
      }
    }
    case 'vcard': {
      const content = vcardContent(c.vcard);
      const errs = vcardErrors(content);
      return { content: Object.keys(errs).length ? null : content, staticPayload: null, errors: errs };
    }
    case 'event': {
      const e = c.event;
      const tz = isValidTimeZone(e.tz) ? e.tz : DEFAULT_TZ;
      const content = trimObject({ ...e, tz }) as unknown as { title: string; startDate: string; endDate: string; tz: string };
      if (!e.startDate) errors['e-start'] = t('Эхлэх цагийг оруулна уу.');
      if (!e.endDate) errors['e-end'] = t('Дуусах цагийг оруулна уу.');
      if (!e.title.trim()) errors['e-title'] = t('Арга хэмжээний нэрийг бичнэ үү.');
      if (!Object.keys(errors).length) {
        try {
          buildICalendar({ ...content, title: content.title ?? '' }, { uid: 'preview' });
        } catch (err) {
          Object.assign(errors, payloadErr(err, { title: 'e-title', startDate: 'e-start', endDate: 'e-end' }, 'e-start'));
        }
      }
      return { content: Object.keys(errors).length ? null : content, staticPayload: null, errors };
    }
    case 'app': {
      const ios = normalizeHttpUrl(c.app.iosUrl);
      const android = normalizeHttpUrl(c.app.androidUrl);
      const fallback = c.app.fallbackUrl.trim() ? normalizeHttpUrl(c.app.fallbackUrl) : '';
      if (!ios) errors['a-ios'] = c.app.iosUrl.trim() ? t('App Store холбоос буруу байна.') : t('App Store холбоосыг бичнэ үү.');
      if (!android) errors['a-android'] = c.app.androidUrl.trim() ? t('Google Play холбоос буруу байна.') : t('Google Play холбоосыг бичнэ үү.');
      if (fallback === null) errors['a-fallback'] = t('Вэб хаяг буруу байна.');
      const content = { iosUrl: ios, androidUrl: android, ...(fallback ? { fallbackUrl: fallback } : {}) };
      return { content: Object.keys(errors).length ? null : content, staticPayload: null, errors };
    }
    case 'bio':
    case 'mini_web_contact':
      return buildBio(type, c.bio);
    case 'file': {
      if (!c.file) {
        errors['f-file'] = t('Файлаа сонгоно уу.');
        return { content: null, staticPayload: null, errors };
      }
      const content = { fileName: c.file.fileName, ...(c.file.size ? { size: c.file.size } : {}) };
      return { content, staticPayload: null, errors, file_url: c.file.path, file_type: c.file.mime };
    }
    case 'menu': {
      const m = buildMenu(c.menu);
      return { content: m.content, staticPayload: null, errors: m.errors };
    }
    case 'feedback': {
      const f = buildFeedback(c.feedback);
      return { content: f.content, staticPayload: null, errors: f.errors };
    }
    case 'image_sequence': {
      const q = buildSequence(c.seq);
      return { content: q.content, staticPayload: null, errors: q.errors };
    }
    case 'vcard_bulk':
    case 'phone_bulk':
      return { content: null, staticPayload: null, errors };
  }
}

function trimUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

function buildBio(type: 'bio' | 'mini_web_contact', b: BioState): BuiltContent {
  const errors: FieldErrors = {};
  if (!b.name.trim()) errors['b-name'] = t('Нэр эсвэл байгууллагын нэрийг бичнэ үү.');
  const phone = b.phone?.trim() ? normalizePhone(b.phone) : '';
  if (phone === null) errors['b-phone'] = t('Утасны дугаар буруу байна.');
  const personalPhone = b.personalPhone?.trim() ? normalizePhone(b.personalPhone) : '';
  if (personalPhone === null) errors['b-personalPhone'] = t('Утасны дугаар буруу байна.');
  const email = b.email?.trim() ?? '';
  if (email && !isEmail(email)) errors['b-email'] = t('Имэйл хаяг буруу байна.');
  const website = b.website?.trim() ? normalizeHttpUrl(b.website) : '';
  if (website === null) errors['b-website'] = t('Вэб хаяг буруу байна.');
  if (type === 'mini_web_contact' && !b.phone?.trim() && !email && !errors['b-phone']) {
    errors['b-phone'] = t('Харилцагчаар хадгалахад утас эсвэл имэйлийн аль нэг хэрэгтэй.');
  }
  const links: BioLink[] = [];
  b.links.forEach((l, i) => {
    const label = l.label.trim();
    const url = normalizeBioLinkUrl(l.url);
    if (!label) errors[`b-link-${l.id}-label`] = t('{v}-р холбоосын товчны нэрийг бичнэ үү.', { v: i + 1 });
    if (!url) errors[`b-link-${l.id}-url`] = l.url.trim() ? t('{v}-р холбоосын хаяг буруу байна.', { v: i + 1 }) : t('{v}-р холбоосын хаягийг бичнэ үү.', { v: i + 1 });
    if (label && url) links.push({ id: l.id, label, url, ...(l.icon ? { icon: l.icon } : {}) });
  });
  const content: BioContent = {
    ...(trimObject({
      profile_image_url: b.profile_image_url, name: b.name, position: b.position, company: b.company, bio: b.bio,
      address: b.address, theme_color: b.theme_color, text_color: b.text_color, background_color: b.background_color,
      button_color: b.button_color, button_text_color: b.button_text_color,
    }) as BioContent),
    ...(phone ? { phone } : {}),
    ...(personalPhone ? { personalPhone } : {}),
    ...(email ? { email } : {}),
    ...(website ? { website } : {}),
    name: b.name.trim(),
    links,
  };
  return { content: Object.keys(errors).length ? null : content, staticPayload: null, errors };
}

/** What the preview shows for a static type whose input is not complete yet. */
export function draftStaticPayload(type: QrType, c: ContentState): string {
  if (type === 'text') return c.text || ' ';
  if (type === 'phone' || type === 'phone_bulk') return `tel:${c.phone.replace(/[^\d+]/g, '')}`;
  if (type === 'wifi') return `WIFI:T:${c.wifi.encryption};S:${c.wifi.ssid};;`;
  return ' ';
}

/** Masks the Wi-Fi password before the payload is shown on screen. */
export function maskPayload(payload: string): string {
  return payload.replace(/(^WIFI:.*?)P:(?:\\.|[^;\\])*;/, '$1P:••••••;');
}

// ---------------------------------------------------------------------------
// Protection
// ---------------------------------------------------------------------------

export interface BuiltProtection {
  expires_at: string | null;
  scan_limit: number | null;
  once_per_device: boolean;
  /** undefined = keep, null = remove, string = set */
  password: string | null | undefined;
  routing_rules: RoutingRule[] | null;
  errors: FieldErrors;
}

export function buildProtection(
  type: QrType,
  p: ProtectionState,
  opts: { mode: 'create' | 'edit'; hadPassword: boolean; initialExpires?: string; today?: string },
): BuiltProtection {
  const errors: FieldErrors = {};
  let expires_at: string | null = null;
  if (p.expiresDate) {
    expires_at = endOfLocalDayIso(p.expiresDate);
    const today = opts.today ?? todayLocal();
    if (!expires_at) errors['f-exp'] = t('Огноо буруу байна.');
    else if (p.expiresDate < today && p.expiresDate !== opts.initialExpires) errors['f-exp'] = t('Өнгөрсөн огноо сонгох боломжгүй.');
  }
  let scan_limit: number | null = null;
  if (p.scanLimit.trim()) {
    const n = Number(p.scanLimit);
    if (!Number.isInteger(n) || n < 1 || n > 1_000_000_000) errors['f-lim'] = t('Уншилтын хязгаар 1-ээс их бүхэл тоо байна.');
    else scan_limit = n;
  }
  let password: string | null | undefined;
  const pwInvalid = (pw: string) => pw.length < 4 || pw.length > 128;
  if (opts.mode === 'edit' && opts.hadPassword) {
    if (p.pwMode === 'remove') password = null;
    else if (p.pwMode === 'change') {
      if (pwInvalid(p.password)) errors['f-pw'] = t('Нууц үг 4-128 тэмдэгт байна.');
      else password = p.password;
    } else password = undefined;
  } else if (p.usePw) {
    if (pwInvalid(p.password)) errors['f-pw'] = t('Нууц үг 4-128 тэмдэгт байна.');
    else password = p.password;
  } else password = opts.mode === 'edit' ? undefined : null;

  let routing_rules: RoutingRule[] | null = null;
  if (type === 'url' && p.routing && p.rules.length) {
    if (p.rules.length > ROUTING_MAX_RULES) errors['r-add'] = t('Дүрэм {ROUTING_MAX_RULES}-аас олон байж болохгүй.', { ROUTING_MAX_RULES });
    const built = buildRoutingRules(p.rules);
    Object.assign(errors, built.errors);
    routing_rules = built.rules;
  }
  return { expires_at, scan_limit, once_per_device: p.oncePerDevice, password, routing_rules, errors };
}

// ---------------------------------------------------------------------------
// Legacy rows
// ---------------------------------------------------------------------------

/** Splits a WIFI: payload into its fields, honouring backslash escapes. */
export function parseWifiPayload(payload: string | null | undefined): WifiState {
  const out: WifiState = { ssid: '', password: '', encryption: 'WPA', hidden: false };
  if (!payload || !/^WIFI:/i.test(payload)) return out;
  const body = payload.slice(5);
  const fields: string[] = [];
  let cur = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && i + 1 < body.length) {
      cur += body[++i];
      continue;
    }
    if (ch === ';') {
      fields.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur) fields.push(cur);
  for (const f of fields) {
    const idx = f.indexOf(':');
    if (idx < 1) continue;
    const key = f.slice(0, idx).toUpperCase();
    const value = f.slice(idx + 1);
    if (key === 'S') out.ssid = value;
    else if (key === 'P') out.password = value;
    else if (key === 'T') out.encryption = value === 'WEP' ? 'WEP' : value === 'nopass' || value === '' ? 'nopass' : 'WPA';
    else if (key === 'H') out.hidden = value.toLowerCase() === 'true';
  }
  if (!out.password && !fields.some((f) => /^T:/i.test(f))) out.encryption = 'nopass';
  return out;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

const DOTS: DotsStyle[] = ['square', 'dots', 'rounded'];
const CORNERS: CornersStyle[] = ['square', 'dot', 'extra-rounded'];

export function styleFromRow(style: Partial<QrStyle> | null | undefined): QrStyle {
  const s = style ?? {};
  const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
  const dots = DOTS.includes(s.dotsStyle as DotsStyle) ? (s.dotsStyle as DotsStyle) : ['classy-rounded', 'extra-rounded'].includes(String(s.dotsStyle)) ? 'rounded' : 'square';
  const corners = CORNERS.includes(s.cornersStyle as CornersStyle) ? (s.cornersStyle as CornersStyle) : 'square';
  const logo = typeof s.logoSrc === 'string' && /^https:\/\//.test(s.logoSrc) ? s.logoSrc : null;
  const size = typeof s.logoSize === 'number' && s.logoSize >= 10 && s.logoSize <= 22 ? Math.round(s.logoSize) : 18;
  return { fgColor: hex(s.fgColor, '#000000'), bgColor: hex(s.bgColor, '#ffffff'), dotsStyle: dots, cornersStyle: corners, logoSrc: logo, logoSize: size, caption: (s.caption ?? '').slice(0, 40) };
}

/**
 * Form content from a saved row. Older static rows may have no `content`, so
 * text, phone and Wi-Fi fall back to parsing target_url.
 */
export function contentFromRow(row: Pick<QrRow, 'type' | 'content' | 'target_url' | 'file_url' | 'file_type'>): ContentState {
  const c = emptyContent();
  const raw = (row.content && typeof row.content === 'object' ? row.content : {}) as Record<string, unknown>;
  const has = Object.keys(raw).length > 0;
  const target = row.target_url ?? '';
  switch (row.type) {
    case 'url':
      c.url = str(raw.url) || target;
      break;
    case 'text':
      c.text = has && typeof raw.text === 'string' ? raw.text : target;
      break;
    case 'phone':
    case 'phone_bulk':
      c.phone = has && raw.phone ? str(raw.phone) : target.replace(/^tel:/i, '');
      break;
    case 'wifi':
      if (has && typeof raw.ssid === 'string') {
        const enc = raw.encryption === 'WEP' || raw.encryption === 'nopass' ? raw.encryption : 'WPA';
        c.wifi = { ssid: raw.ssid, password: str(raw.password), encryption: enc, hidden: raw.hidden === true };
      } else c.wifi = parseWifiPayload(target);
      break;
    case 'vcard':
    case 'vcard_bulk':
      for (const k of Object.keys(EMPTY_VCARD) as (keyof VCardState)[]) c.vcard[k] = str(raw[k]);
      break;
    case 'event': {
      const tz = typeof raw.tz === 'string' && isValidTimeZone(raw.tz) ? raw.tz : DEFAULT_TZ;
      c.event = {
        title: str(raw.title), description: str(raw.description), location: str(raw.location),
        startDate: toLocalInput(str(raw.startDate), tz), endDate: toLocalInput(str(raw.endDate), tz), tz,
      };
      break;
    }
    case 'app':
      c.app = { iosUrl: str(raw.iosUrl), androidUrl: str(raw.androidUrl), fallbackUrl: str(raw.fallbackUrl) };
      break;
    case 'bio':
    case 'mini_web_contact': {
      const links = Array.isArray(raw.links) ? raw.links : [];
      c.bio = {
        ...DEFAULT_BIO,
        ...(Object.fromEntries(Object.entries(raw).filter(([k, v]) => k !== 'links' && typeof v === 'string')) as Partial<BioState>),
        name: str(raw.name),
        links: links
          .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
          .map((l, i) => ({ id: str(l.id) || `l${i}-${Date.now()}`, label: str(l.label), url: displayBioLinkUrl(str(l.url)), ...(l.icon ? { icon: str(l.icon) } : {}) })),
      };
      break;
    }
    case 'menu':
      c.menu = menuFromContent(raw);
      break;
    case 'feedback':
      c.feedback = feedbackFromContent(raw);
      break;
    case 'image_sequence':
      c.seq = sequenceFromContent(raw);
      break;
    case 'file':
      if (row.file_url) c.file = { fileName: str(raw.fileName) || row.file_url.split('/').pop() || 'file', size: typeof raw.size === 'number' ? raw.size : null, path: row.file_url, mime: row.file_type ?? '' };
      break;
  }
  return c;
}

/**
 * "YYYY-MM-DDTHH:mm" for a datetime-local input. Local strings pass through;
 * ISO strings with an offset are shown as wall-clock time in `tz`.
 */
export function toLocalInput(value: string, tz: string): string {
  if (!value) return '';
  const local = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(value);
  if (local && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) return `${local[1]}T${local[2]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d)) {
    parts[p.type] = p.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function protectionFromRow(
  row: Pick<QrRow, 'expires_at' | 'scan_limit' | 'has_password' | 'routing_rules' | 'once_per_device'>,
): ProtectionState {
  const rules = (row.routing_rules ?? []).map((r, i) => ruleStateFrom(r, `r${i}`));
  return {
    expiresDate: localDateFromIso(row.expires_at),
    scanLimit: row.scan_limit ? String(row.scan_limit) : '',
    oncePerDevice: row.once_per_device === true,
    usePw: row.has_password,
    password: '',
    pwMode: 'keep',
    routing: rules.length > 0,
    rules,
  };
}

// ---------------------------------------------------------------------------
// Edit diff
// ---------------------------------------------------------------------------

function stable(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
}

/** Fields of `next` that differ from `prev` (deep, key-order independent). `undefined` values are skipped. */
export function changedFields<T extends Record<string, unknown>>(prev: T, next: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(next) as (keyof T)[]) {
    if (next[k] === undefined) continue;
    if (stable(prev[k]) !== stable(next[k])) out[k] = next[k];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Excel bulk
// ---------------------------------------------------------------------------

const VCARD_COLS_MN: { key: keyof VCardState; title: string; example: string }[] = [
  { key: 'lastName', title: 'Овог', example: 'Бат' },
  { key: 'firstName', title: 'Нэр', example: 'Болд' },
  { key: 'organization', title: 'Байгууллага', example: 'Компани ХХК' },
  { key: 'department', title: 'Хэлтэс', example: 'Мэдээллийн технологи' },
  { key: 'title', title: 'Албан тушаал', example: 'Ахлах хөгжүүлэгч' },
  { key: 'phone', title: 'Ажлын утас', example: '70112233' },
  { key: 'personalPhone', title: 'Гар утас', example: '99112233' },
  { key: 'email', title: 'Имэйл', example: 'bold@example.mn' },
  { key: 'website', title: 'Вэб хаяг', example: 'example.mn' },
  { key: 'address', title: 'Хаяг', example: 'Улаанбаатар, Сүхбаатар дүүрэг' },
];

const PHONE_COLS_MN = [
  { key: 'title', title: 'Нэр', example: 'Бат' },
  { key: 'phone', title: 'Утасны дугаар', example: '+976 9911 2233' },
] as const;

/** Template columns, titled in the current language. A file keeps working with Mongolian titles too. */
export const VCARD_BULK_COLUMNS = translated(VCARD_COLS_MN);
export const PHONE_BULK_COLUMNS = translated(PHONE_COLS_MN);

/** Old template headers still accepted. */
const HEADER_ALIASES: Record<string, string> = {
  'цахим шуудан': 'имэйл',
  'хувийн утас': 'гар утас',
  'и-мэйл': 'имэйл',
  email: 'имэйл',
};

export interface BulkItem {
  title: string;
  content: VCardContent | { phone: string };
  /** 1-based row number in the sheet, for messages. */
  row: number;
}

export interface BulkParseResult {
  items: BulkItem[];
  rowErrors: { row: number; message: string }[];
  fatal: string | null;
}

export function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v).trim();
}

function normHeader(h: string): string {
  const k = h.trim().toLowerCase().replace(/\s+/g, ' ');
  return HEADER_ALIASES[k] ?? k;
}

/**
 * Turns sheet rows (first row = headers) into bulk items, validating each row
 * with the shared builders. Empty rows are skipped.
 */
export function parseBulkRows(type: 'vcard_bulk' | 'phone_bulk', rows: unknown[][]): BulkParseResult {
  const result: BulkParseResult = { items: [], rowErrors: [], fatal: null };
  if (!rows.length) {
    result.fatal = t('Файл хоосон байна.');
    return result;
  }
  const headers = rows[0].map((h) => normHeader(cellText(h)));
  const cols = type === 'vcard_bulk' ? VCARD_BULK_COLUMNS : PHONE_BULK_COLUMNS;
  const colsMn: readonly { key: string; title: string }[] = type === 'vcard_bulk' ? VCARD_COLS_MN : PHONE_COLS_MN;
  const index: Record<string, number> = {};
  cols.forEach((col, ci) => {
    // The title in this language, or in Mongolian (a template downloaded in another language).
    let i = headers.indexOf(normHeader(col.title));
    if (i < 0) i = headers.indexOf(normHeader(colsMn[ci].title));
    if (i >= 0) index[col.key] = i;
  });
  const required = type === 'vcard_bulk' ? ['firstName'] : ['phone'];
  const missing = cols.filter((c) => required.includes(c.key) && index[c.key] === undefined).map((c) => `«${c.title}»`);
  if (missing.length) {
    result.fatal = t('{join} багана олдсонгүй. Excel загварыг татаж, баганын нэрийг өөрчлөхгүйгээр бөглөнө үү.', { join: missing.join(', ') });
    return result;
  }
  const data = rows.slice(1).map((r, i) => ({ r, n: i + 2 })).filter(({ r }) => r.some((v) => cellText(v) !== ''));
  if (!data.length) {
    result.fatal = t('Файлд мэдээлэлтэй мөр алга.');
    return result;
  }
  if (data.length > BULK_MAX_ROWS) {
    result.fatal = t('Нэг файлд {BULK_MAX_ROWS} хүртэл мөр байна. Таны файлд {length} мөр байна.', { BULK_MAX_ROWS, length: data.length });
    return result;
  }
  for (const { r, n } of data) {
    const get = (k: string) => (index[k] === undefined ? '' : cellText(r[index[k]]));
    if (type === 'phone_bulk') {
      const phone = get('phone');
      try {
        buildTelPayload(phone);
        const title = (get('title') || phone).slice(0, 120);
        result.items.push({ title, content: { phone }, row: n });
      } catch {
        result.rowErrors.push({ row: n, message: phone ? t('Утасны дугаар буруу байна ({phone}).', { phone }) : t('Утасны дугаар хоосон байна.') });
      }
    } else {
      const raw: Record<string, string> = {};
      for (const col of VCARD_BULK_COLUMNS) raw[col.key] = get(col.key);
      const content = vcardContent({ ...EMPTY_VCARD, ...raw } as VCardState);
      try {
        buildVCard(content);
        const title = ([content.firstName, content.lastName].filter(Boolean).join(' ') || content.organization || t('Мөр {n}', { n })).slice(0, 120);
        result.items.push({ title, content, row: n });
      } catch (e) {
        result.rowErrors.push({ row: n, message: e instanceof PayloadError ? e.message : t('Мөр буруу байна.') });
      }
    }
  }
  return result;
}

export function bulkTemplateRows(type: 'vcard_bulk' | 'phone_bulk'): string[][] {
  const cols = type === 'vcard_bulk' ? VCARD_BULK_COLUMNS : PHONE_BULK_COLUMNS;
  return [cols.map((c) => c.title), cols.map((c) => c.example)];
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export function fileExt(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/**
 * The MIME type to store, or null when the file is not allowed. The browser's
 * type is trusted only when it is on the allowlist and agrees with the
 * extension; some systems report '' for Office files, so the extension decides then.
 */
export function detectMime(name: string, browserType: string, allow: Record<string, string>): string | null {
  const ext = fileExt(name);
  const byExt = allow[ext];
  if (!byExt) return null;
  const t = (browserType || '').toLowerCase();
  if (!t || t === 'application/octet-stream') return byExt;
  if (t === byExt) return byExt;
  if (byExt === 'application/zip' && t === 'application/x-zip-compressed') return byExt;
  return null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

// ---------------------------------------------------------------------------
// Async pool
// ---------------------------------------------------------------------------

/** Runs `fn` over `items` with at most `limit` at a time. Stops starting new work when aborted. */
export async function runPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  opts: { signal?: AbortSignal; onSettled?: (done: number) => void } = {},
): Promise<({ ok: true; value: R } | { ok: false; error: unknown } | undefined)[]> {
  const results: ({ ok: true; value: R } | { ok: false; error: unknown } | undefined)[] = new Array(items.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length && !opts.signal?.aborted) {
      const i = next++;
      try {
        results[i] = { ok: true, value: await fn(items[i], i) };
      } catch (error) {
        results[i] = { ok: false, error };
      }
      done++;
      opts.onSettled?.(done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export { isDynamicType };
