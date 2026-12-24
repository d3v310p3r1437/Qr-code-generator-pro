import { z } from 'zod';
import {
  DEFAULT_TZ, PayloadError, buildICalendar, buildStaticPayload, buildVCard, isDynamicType, isEmail,
  cleanRoutingRule, normalizeHttpUrl, normalizePhone, type QrType, type RoutingRule,
} from '../../shared/qr/payloads.js';
import { MENU_LIMITS, countMenuItems, menuImageUrls, normalizeLanguages, type Localized, type MenuContent } from '../../shared/qr/menu.js';
import { normalizeFolder, normalizeTags, organizeError } from '../../shared/qr/organize.js';
import { sanitizeFeedback } from '../../shared/qr/feedback.js';
import { seqEffectiveLimit, seqImages, seqLimitError, type ImageSequenceContent } from '../../shared/qr/imageSequence.js';
import type { QrRow, QrStyle } from '../../lib/apiTypes.js';
import { HttpError, zodFields } from './errors.js';
import { FILE_MIME_ALLOWLIST, isOwnFilePath, isOwnImageUrl } from './storage.js';
import {
  appContent, bioContent, eventContent, feedbackContent, fileContent, imageSequenceContent, menuContent, phoneContent, styleSchema, textContent, urlContent,
  vcardContent, wifiContent, type StyleInput,
} from './validation.js';

/** Columns read for owner/admin views. config is read whole (style + legacy fields). */
export const QR_COLUMNS: string =
  'id, user_id, title, description, type, target_url, config, bio_data, expires_at, scan_count, created_at, ' +
  'qr_image_url, file_url, file_type, scan_limit, is_active, tz, routing_rules, folder, tags, once_per_device';

/**
 * QR_COLUMNS plus whether a password row exists, read in the same request
 * (qr_secrets.qr_code_id is a foreign key to qr_codes.id). Only the key is
 * read, never the hash.
 */
export const QR_COLUMNS_WITH_SECRET: string = `${QR_COLUMNS}, qr_secrets(qr_code_id)`;

export interface DbQrRow {
  id: string;
  user_id: string;
  title: string | null;
  description: string | null;
  type: string;
  target_url: string | null;
  config: Record<string, unknown> | null;
  bio_data: unknown;
  expires_at: string | null;
  scan_count: number | null;
  created_at: string;
  qr_image_url: string | null;
  file_url: string | null;
  file_type: string | null;
  scan_limit: number | null;
  is_active: boolean | null;
  tz: string | null;
  routing_rules: unknown;
  /** Added by migration 0008. */
  folder?: string | null;
  tags?: string[] | null;
  /** Added by migration 0012. */
  once_per_device?: boolean | null;
  /** Present only when read with QR_COLUMNS_WITH_SECRET: an object (one-to-one) or an array. */
  qr_secrets?: { qr_code_id: string } | { qr_code_id: string }[] | null;
}

/** Whether an embedded qr_secrets value marks a password; undefined when it was not read. */
export function embeddedHasSecret(row: DbQrRow): boolean | undefined {
  if (!('qr_secrets' in row)) return undefined;
  const v = row.qr_secrets;
  return Array.isArray(v) ? v.length > 0 : !!v;
}

const LEGACY_CONFIG_KEYS = ['password', 'analytics', 'scanLimit', 'routingRules'];

// ---------------------------------------------------------------------------
// legacy fallbacks (rows written before the migration strips config)
// ---------------------------------------------------------------------------

export function legacyPasswordHash(config: unknown): string | null {
  const c = config as Record<string, unknown> | null;
  return c && typeof c.password === 'string' && c.password ? c.password : null;
}

function legacyScanLimit(config: unknown): number | null {
  const v = (config as Record<string, unknown> | null)?.scanLimit;
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
}

export function effectiveScanLimit(row: { scan_limit?: number | null; config?: unknown; legacy_scan_limit?: unknown }): number | null {
  if (typeof row.scan_limit === 'number' && row.scan_limit > 0) return row.scan_limit;
  if (row.legacy_scan_limit !== undefined) return legacyScanLimit({ scanLimit: row.legacy_scan_limit });
  return legacyScanLimit(row.config);
}

function asRules(v: unknown): RoutingRule[] | null {
  if (!Array.isArray(v)) return null;
  const rules = v.map(cleanRoutingRule).filter((r): r is RoutingRule => r !== null);
  return rules.length ? rules : null;
}

export function effectiveRouting(row: { routing_rules?: unknown; config?: unknown; legacy_routing?: unknown }): RoutingRule[] | null {
  const own = asRules(row.routing_rules);
  if (own) return own;
  const legacy = row.legacy_routing !== undefined ? row.legacy_routing : (row.config as Record<string, unknown> | null)?.routingRules;
  return asRules((legacy as { rules?: unknown } | null)?.rules);
}

/** The style part of a stored config, with legacy and secret fields dropped. */
export function cleanStyle(config: unknown): QrStyle {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>;
  const str = (v: unknown, d: string) => (typeof v === 'string' && v ? v : d);
  const style: QrStyle & { frame?: unknown } = {
    fgColor: str(c.fgColor, '#000000'),
    bgColor: str(c.bgColor, '#ffffff'),
    dotsStyle: str(c.dotsStyle, 'square') as QrStyle['dotsStyle'],
    cornersStyle: str(c.cornersStyle, 'square') as QrStyle['cornersStyle'],
  };
  if (typeof c.logoSrc === 'string' && c.logoSrc) style.logoSrc = c.logoSrc;
  if (typeof c.logoSize === 'number') style.logoSize = Math.min(22, Math.max(10, c.logoSize));
  if (typeof c.caption === 'string' && c.caption) style.caption = c.caption.slice(0, 40);
  if (c.frame !== undefined && c.frame !== null) style.frame = c.frame;
  return style;
}

/** Stored config without the legacy fields (used when a PATCH leaves style alone). */
export function stripLegacyConfig(config: unknown): Record<string, unknown> {
  const c = { ...((config && typeof config === 'object' ? config : {}) as Record<string, unknown>) };
  for (const k of LEGACY_CONFIG_KEYS) delete c[k];
  return c;
}

export function toQrRow(row: DbQrRow, hasPassword: boolean, ownerEmail?: string | null): QrRow {
  const out: QrRow = {
    id: row.id,
    user_id: row.user_id,
    title: row.title ?? '',
    description: row.description ?? null,
    type: row.type as QrType,
    target_url: row.target_url ?? null,
    content: row.bio_data ?? null,
    style: cleanStyle(row.config),
    expires_at: row.expires_at ?? null,
    scan_limit: effectiveScanLimit(row),
    scan_count: row.scan_count ?? 0,
    is_active: row.is_active !== false,
    tz: row.tz || DEFAULT_TZ,
    routing_rules: effectiveRouting(row),
    has_password: hasPassword || !!legacyPasswordHash(row.config),
    created_at: row.created_at,
    qr_image_url: row.qr_image_url ?? null,
    file_url: row.file_url ?? null,
    file_type: row.file_type ?? null,
    folder: row.folder ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    once_per_device: row.once_per_device === true,
  };
  if (ownerEmail !== undefined) out.owner_email = ownerEmail ?? undefined;
  return out;
}

// ---------------------------------------------------------------------------
// content → stored bio_data + target_url
// ---------------------------------------------------------------------------

function parseWith<T extends z.ZodType>(schema: T, value: unknown, prefix: string): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError('validation', undefined, zodFields(r.error, prefix));
  return r.data;
}

function fieldError(field: string, message: string): HttpError {
  return new HttpError('validation', message, { [field]: message });
}

function payload<T>(fn: () => T, prefix = 'content'): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PayloadError) throw fieldError(`${prefix}.${e.field}`, e.message);
    throw e;
  }
}

function httpUrl(value: string, field: string): string {
  const u = normalizeHttpUrl(value);
  if (!u) throw fieldError(field, 'Вэб хаяг буруу байна');
  return u;
}

function trimObj<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    out[k] = typeof v === 'string' ? v.trim() : v;
  }
  return out as T;
}

export interface ContentContext {
  /** Owner of the row: storage URLs must live under this folder. */
  ownerId: string;
  /** The row's id: private files must live under `${ownerId}/${qrId}/`. */
  qrId?: string;
  /** Existing stored content, for legacy URLs that are allowed only if unchanged. */
  previous?: unknown;
  tz: string;
  prefix?: string;
}

/** A link in a bio page: http(s), or tel:/mailto: rebuilt by us. */
function bioLinkUrl(raw: string, field: string): string {
  const v = raw.trim();
  if (/^tel:/i.test(v)) {
    const p = normalizePhone(v.slice(4));
    if (!p) throw fieldError(field, 'Утасны дугаар буруу байна');
    return `tel:${p}`;
  }
  if (/^mailto:/i.test(v)) {
    const e = v.slice(7);
    if (!isEmail(e)) throw fieldError(field, 'Имэйл хаяг буруу байна');
    return `mailto:${e}`;
  }
  return httpUrl(v, field);
}

/**
 * Validates `content` for `type` and returns what is stored: bio_data and,
 * for url and static types, the target_url the server computes itself.
 */
export function buildContent(type: QrType, content: unknown, ctx: ContentContext): { bio_data: unknown; target_url: string | null } {
  const p = ctx.prefix ?? 'content';
  switch (type) {
    case 'url': {
      const c = parseWith(urlContent, content, p);
      const url = httpUrl(c.url, `${p}.url`);
      return { bio_data: { url }, target_url: url };
    }
    case 'text': {
      const c = parseWith(textContent, content, p);
      return { bio_data: { text: c.text }, target_url: payload(() => buildStaticPayload({ type: 'text', text: c.text }), p) };
    }
    case 'phone':
    case 'phone_bulk': {
      const c = parseWith(phoneContent, content, p);
      const tel = payload(() => buildStaticPayload({ type: 'phone', phone: c.phone }), p);
      return { bio_data: { phone: c.phone.trim() }, target_url: tel };
    }
    case 'wifi': {
      const c = parseWith(wifiContent, content, p);
      const target = payload(() => buildStaticPayload({ type: 'wifi', ...c }), p);
      return { bio_data: c, target_url: target };
    }
    case 'vcard':
    case 'vcard_bulk': {
      const c = trimObj(parseWith(vcardContent, content, p));
      payload(() => buildVCard(c), p);
      return { bio_data: c, target_url: null };
    }
    case 'event': {
      const c = trimObj(parseWith(eventContent, content, p));
      const tz = c.tz || ctx.tz;
      payload(() => buildICalendar({ ...c, tz }, { uid: 'validation@local' }), p);
      return { bio_data: { ...c, tz }, target_url: null };
    }
    case 'app': {
      const c = parseWith(appContent, content, p);
      const out: Record<string, string> = {
        iosUrl: httpUrl(c.iosUrl, `${p}.iosUrl`),
        androidUrl: httpUrl(c.androidUrl, `${p}.androidUrl`),
      };
      if (c.fallbackUrl && c.fallbackUrl.trim()) out.fallbackUrl = httpUrl(c.fallbackUrl, `${p}.fallbackUrl`);
      return { bio_data: out, target_url: null };
    }
    case 'file': {
      const c = parseWith(fileContent, content, p);
      return { bio_data: { fileName: c.fileName.trim(), ...(c.size !== undefined ? { size: c.size } : {}) }, target_url: null };
    }
    case 'bio':
    case 'mini_web_contact': {
      const c = trimObj(parseWith(bioContent, content, p));
      if (type === 'bio' && !c.name) throw fieldError(`${p}.name`, 'Нэрээ бичнэ үү');
      for (const f of ['phone', 'personalPhone'] as const) {
        if (c[f] && !normalizePhone(c[f])) throw fieldError(`${p}.${f}`, 'Утасны дугаар буруу байна');
      }
      if (c.email && !isEmail(c.email)) throw fieldError(`${p}.email`, 'Имэйл хаяг буруу байна');
      if (c.website) c.website = httpUrl(c.website, `${p}.website`);
      c.links = c.links.map((l, i) => ({ ...trimObj(l), url: bioLinkUrl(l.url, `${p}.links.${i}.url`) }));
      if (c.profile_image_url) {
        const prev = (ctx.previous as { profile_image_url?: unknown } | null)?.profile_image_url;
        if (c.profile_image_url !== prev && !isOwnImageUrl(c.profile_image_url, ctx.ownerId)) {
          throw fieldError(`${p}.profile_image_url`, 'Зургийн хаяг буруу байна');
        }
      } else {
        delete c.profile_image_url;
      }
      return { bio_data: c, target_url: null };
    }
    case 'menu':
      return { bio_data: buildMenu(content, ctx, p), target_url: null };
    case 'feedback': {
      const c = parseWith(feedbackContent, content, p);
      if (!c.name.trim()) throw fieldError(`${p}.name`, 'Газар эсвэл арга хэмжээний нэрийг бичнэ үү');
      return { bio_data: sanitizeFeedback(c), target_url: null };
    }
    case 'image_sequence':
      return { bio_data: buildSequence(content, ctx, p), target_url: null };
    default:
      throw fieldError('type', 'QR төрөл буруу байна');
  }
}

/** Trimmed text per language, only for the menu's own languages; undefined when empty. */
function menuText(v: Localized | undefined, langs: readonly string[]): Localized | undefined {
  if (!v) return undefined;
  const out: Localized = {};
  for (const [k, t] of Object.entries(v)) {
    if (typeof t === 'string' && t.trim() && langs.includes(k)) out[k as keyof Localized] = t.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

function buildMenu(content: unknown, ctx: ContentContext, p: string): MenuContent {
  const c = parseWith(menuContent, content, p);
  const name = c.name.trim();
  if (!name) throw fieldError(`${p}.name`, 'Газрын нэрийг бичнэ үү');
  if (countMenuItems(c.sections) > MENU_LIMITS.items) {
    throw fieldError(`${p}.sections`, `Цэсэнд ${MENU_LIMITS.items}-аас олон хоол оруулах боломжгүй`);
  }
  const languages = normalizeLanguages(c.languages);
  const out: MenuContent = { name, languages, sections: [] };
  const intro = menuText(c.intro, languages);
  if (intro) out.intro = intro;
  if (c.phone?.trim()) {
    const phone = normalizePhone(c.phone);
    if (!phone) throw fieldError(`${p}.phone`, 'Утасны дугаар буруу байна');
    out.phone = phone;
  }
  if (c.address?.trim()) out.address = c.address.trim();
  if (c.hours?.trim()) out.hours = c.hours.trim();
  if (c.theme_color) out.theme_color = c.theme_color;
  const previousImages = menuImageUrls(ctx.previous);
  c.sections.forEach((s, si) => {
    const sectionName = menuText(s.name, languages);
    if (!sectionName?.mn) throw fieldError(`${p}.sections.${si}.name.mn`, 'Ангиллын нэрийг монголоор бичнэ үү');
    out.sections.push({
      id: s.id,
      name: sectionName,
      items: s.items.map((it, ii) => {
        const f = `${p}.sections.${si}.items.${ii}`;
        const itemName = menuText(it.name, languages);
        if (!itemName?.mn) throw fieldError(`${f}.name.mn`, 'Хоолны нэрийг монголоор бичнэ үү');
        const item: MenuContent['sections'][number]['items'][number] = { id: it.id, name: itemName };
        const description = menuText(it.description, languages);
        if (description) item.description = description;
        if (it.price != null) item.price = it.price;
        if (it.image_url) {
          if (!previousImages.has(it.image_url) && !isOwnImageUrl(it.image_url, ctx.ownerId)) {
            throw fieldError(`${f}.image_url`, 'Зургийн хаяг буруу байна');
          }
          item.image_url = it.image_url;
        }
        if (it.sold_out) item.sold_out = true;
        return item;
      }),
    });
  });
  return out;
}

function buildSequence(content: unknown, ctx: ContentContext, p: string): ImageSequenceContent {
  const c = parseWith(imageSequenceContent, content, p);
  if (!c.images.length) throw fieldError(`${p}.images`, 'Дор хаяж нэг зураг оруулна уу');
  const previous = new Map(seqImages(ctx.previous).map((i) => [i.id, i.path]));
  const seen = new Set<string>();
  const images = c.images.map((img, i) => {
    const f = `${p}.images.${i}`;
    const id = img.id.toLowerCase();
    if (seen.has(id)) throw fieldError(`${f}.id`, 'Зураг давхардсан байна');
    seen.add(id);
    const unchanged = previous.get(id) === img.path;
    if (!unchanged && (!ctx.qrId || !isOwnFilePath(img.path, ctx.ownerId, ctx.qrId))) {
      throw fieldError(`${f}.path`, 'Зургийн зам буруу байна');
    }
    const out: ImageSequenceContent['images'][number] = { id, path: img.path, name: img.name.trim() || 'image', mime: img.mime };
    if (img.size !== undefined) out.size = img.size;
    return out;
  });
  const out: ImageSequenceContent = { images, repeat: c.repeat, order: c.order };
  if (c.heading?.trim()) out.heading = c.heading.trim();
  if (c.caption?.trim()) out.caption = c.caption.trim();
  return out;
}

/**
 * Cleans folder and tags from a request. `undefined` means "not sent" (keep on PATCH).
 * Throws a field error when a limit is broken.
 */
export function buildOrganize(input: { folder?: string | null; tags?: string[] }): { folder?: string | null; tags?: string[] } {
  const out: { folder?: string | null; tags?: string[] } = {};
  if (input.folder !== undefined) out.folder = normalizeFolder(input.folder);
  if (input.tags !== undefined) out.tags = normalizeTags(input.tags);
  const problem = organizeError(out.folder ?? null, out.tags ?? []);
  if (problem) throw fieldError(problem.field, problem.message);
  return out;
}

/** Validates a style object's logo URL against the owner's folder. */
export function buildStyle(style: StyleInput, ownerId: string, previousConfig?: unknown): Record<string, unknown> {
  const s = styleSchema.parse(style);
  const out: Record<string, unknown> = {
    fgColor: s.fgColor,
    bgColor: s.bgColor,
    dotsStyle: s.dotsStyle,
    cornersStyle: s.cornersStyle,
  };
  if (s.logoSrc) {
    const prev = (previousConfig as { logoSrc?: unknown } | null)?.logoSrc;
    if (s.logoSrc !== prev && !isOwnImageUrl(s.logoSrc, ownerId)) throw fieldError('style.logoSrc', 'Логоны хаяг буруу байна');
    out.logoSrc = s.logoSrc;
    if (s.logoSize != null) out.logoSize = s.logoSize;
  }
  if (s.caption) out.caption = s.caption;
  if (s.frame != null) out.frame = s.frame;
  return out;
}

export function checkImageUrl(value: string | null | undefined, ownerId: string, previous?: string | null): string | null | undefined {
  if (value === undefined || value === null || value === '') return value === '' ? null : value;
  if (value === previous) return value;
  if (!isOwnImageUrl(value, ownerId)) throw fieldError('qr_image_url', 'Зургийн хаяг буруу байна');
  return value;
}

export function checkFileUrl(value: string | null | undefined, ownerId: string, id: string, previous?: string | null): string | null | undefined {
  if (value === undefined || value === null || value === '') return value === '' ? null : value;
  if (value === previous) return value;
  if (!isOwnFilePath(value, ownerId, id)) throw fieldError('file_url', 'Файлын зам буруу байна');
  return value;
}

export function checkFileType(value: string | null | undefined, previous?: string | null): string | null | undefined {
  if (value === undefined || value === null || value === '') return value === '' ? null : value;
  if (value === previous) return value;
  if (!(FILE_MIME_ALLOWLIST as readonly string[]).includes(value)) throw fieldError('file_type', 'Энэ төрлийн файл зөвшөөрөгдөхгүй');
  return value;
}

/** Password, expiry, scan limit and routing exist only for dynamic types; routing only for url. */
export function checkDynamicOnly(
  type: QrType,
  input: {
    password?: string | null;
    expires_at?: string | null;
    scan_limit?: number | null;
    routing_rules?: unknown[] | null;
    once_per_device?: boolean;
  },
): void {
  const fields: Record<string, string> = {};
  if (!isDynamicType(type)) {
    for (const f of ['password', 'expires_at', 'scan_limit', 'routing_rules'] as const) {
      if (input[f] !== undefined && input[f] !== null) fields[f] = 'Статик QR-д энэ тохиргоо ажиллахгүй';
    }
    if (input.once_per_device === true) fields.once_per_device = 'Статик QR-д энэ тохиргоо ажиллахгүй';
  } else if (type !== 'url' && input.routing_rules && input.routing_rules.length) {
    fields.routing_rules = 'Ухаалаг чиглүүлэлт нь зөвхөн URL төрөлд';
  }
  if (Object.keys(fields).length) throw new HttpError('validation', undefined, fields);
}

/**
 * For an image sequence: checks the scan limit against the pictures and returns the
 * limit to store (without repeats and without a limit, the picture count).
 */
export function sequenceScanLimit(bioData: unknown, scanLimit: number | null): number | null {
  const s = bioData as ImageSequenceContent;
  const count = Array.isArray(s?.images) ? s.images.length : 0;
  const problem = seqLimitError(s?.repeat === true, count, scanLimit);
  if (problem) throw fieldError(count < 1 ? 'content.images' : 'scan_limit', problem);
  return seqEffectiveLimit(s?.repeat === true, count, scanLimit);
}

/** The type stored on the row (bulk types create their single counterpart). */
export function storedType(type: QrType): QrType {
  if (type === 'vcard_bulk') return 'vcard';
  if (type === 'phone_bulk') return 'phone';
  return type;
}
