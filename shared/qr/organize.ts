import { t } from '../i18n';
/**
 * Folders, tags and UTM campaign tags. Shared by the editor, the dashboard
 * filters and the server, so all three clean names the same way.
 */

export const FOLDER_MAX = 60;
export const TAG_MAX = 30;
export const TAGS_MAX = 10;

function squash(v: string): string {
  return v.replace(/\s+/g, ' ').trim();
}

/** One folder name, spaces collapsed; null for none. Longer names are an error for the caller. */
export function normalizeFolder(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const v = squash(input);
  return v ? v : null;
}

/**
 * Tags from a list or from "кафе, #зун, Кафе": trimmed, a leading # dropped,
 * lower case, repeats removed, in the order first written.
 */
export function normalizeTags(input: string | readonly string[] | null | undefined): string[] {
  const parts = typeof input === 'string' ? input.split(/[,،、，\n]/) : input ?? [];
  const out: string[] = [];
  for (const raw of parts) {
    if (typeof raw !== 'string') continue;
    const t = squash(raw).replace(/^#+/, '').trim().toLocaleLowerCase('mn');
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** A message when the folder or tags break a limit, else null. */
export function organizeError(folder: string | null, tags: readonly string[]): { field: 'folder' | 'tags'; message: string } | null {
  if (folder && folder.length > FOLDER_MAX) return { field: 'folder', message: t('Хавтасны нэр {FOLDER_MAX} тэмдэгтээс ихгүй байна.', { FOLDER_MAX }) };
  if (tags.length > TAGS_MAX) return { field: 'tags', message: t('Шошго {TAGS_MAX}-аас ихгүй байна.', { TAGS_MAX }) };
  const long = tags.find((t) => t.length > TAG_MAX);
  if (long) return { field: 'tags', message: t('«{slice}…» шошго {TAG_MAX} тэмдэгтээс ихгүй байна.', { slice: long.slice(0, 12), TAG_MAX }) };
  return null;
}

// ---------------------------------------------------------------------------
// UTM
// ---------------------------------------------------------------------------

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
export type UtmKey = (typeof UTM_KEYS)[number];
export type Utm = Partial<Record<UtmKey, string>>;

/** Common sources and mediums for printed QR codes, offered as suggestions. */
export const UTM_SOURCE_HINTS = ['qr', 'poster', 'flyer', 'menu', 'sticker', 'packaging', 'billboard'] as const;
export const UTM_MEDIUM_HINTS = ['qr', 'print', 'offline', 'event'] as const;

function parseUrl(url: string): URL | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

/** The UTM tags already in a URL; empty when there are none or it isn't a URL. */
export function readUtm(url: string): Utm {
  const u = parseUrl(url) ?? parseUrl(`https://${url.trim()}`);
  const out: Utm = {};
  if (!u) return out;
  for (const k of UTM_KEYS) {
    const v = u.searchParams.get(k);
    if (v) out[k] = v;
  }
  return out;
}

/**
 * Sets the UTM tags on a URL: a non-empty value is set, an empty one removes
 * the tag, and keys left out stay as they are. Other query parameters and the
 * fragment are kept. Returns null when `url` is not an http(s) address; adds
 * https:// when the scheme is missing, as the URL field does.
 */
export function applyUtm(url: string, utm: Utm): string | null {
  const raw = url.trim();
  if (!raw) return null;
  const u = parseUrl(raw) ?? (/^[a-z][a-z0-9+.-]*:/i.test(raw) ? null : parseUrl(`https://${raw}`));
  if (!u) return null;
  for (const k of UTM_KEYS) {
    if (!(k in utm)) continue;
    // Kept as typed (not trimmed) so a space can be typed between words.
    const v = utm[k] ?? '';
    if (v.trim()) u.searchParams.set(k, v);
    else u.searchParams.delete(k);
  }
  return u.toString();
}
