import { t } from '../i18n';
/**
 * Pure helpers for the "image sequence" type (Ээлжит зураг): the owner uploads
 * several pictures and each counted scan shows one of them. Shared by the
 * editor, the server and the tests, so all agree on limits and on the rule
 * that picks the next picture. The database (migration 0011) runs the same
 * rule inside the scan transaction; pickVariant mirrors it for tests.
 */

export const SEQ_LIMITS = {
  /** Pictures per code. */
  images: 20,
  heading: 120,
  caption: 300,
  name: 120,
  /** Bytes per picture after shrinking (the private bucket allows 10 MB). */
  bytes: 10 * 1024 * 1024,
} as const;

/** Longest side of a picture, enough for a phone screen and a zoom. */
export const SEQ_IMAGE_SIDE = 1600;

export const SEQ_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export type SeqOrder = 'shuffle' | 'sequence';

export interface SeqImage {
  /** Random UUID, stable across edits: counts are kept per id. */
  id: string;
  /** Path in the private `qrfiles` bucket: `${uid}/${qrId}/${name}`. */
  path: string;
  /** Original file name, shown to the owner only. */
  name: string;
  mime: string;
  size?: number;
}

export interface ImageSequenceContent {
  /** Shown above the picture on the public page. */
  heading?: string;
  /** Shown under the picture. */
  caption?: string;
  images: SeqImage[];
  /** true: start again when every picture was shown. false: each picture once. */
  repeat: boolean;
  /** shuffle: random among the least shown. sequence: the owner's order. */
  order: SeqOrder;
}

/** What the public page may see: no storage paths, no file names. */
export interface PublicSequenceContent {
  heading?: string;
  caption?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSeqImageId(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

function text(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

/** The pictures of stored content, dropping anything malformed. */
export function seqImages(raw: unknown): SeqImage[] {
  const list = (raw && typeof raw === 'object' ? (raw as { images?: unknown }).images : null) ?? [];
  if (!Array.isArray(list)) return [];
  const out: SeqImage[] = [];
  const seen = new Set<string>();
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const r = it as Record<string, unknown>;
    if (!isSeqImageId(r.id) || seen.has(r.id) || typeof r.path !== 'string' || !r.path) continue;
    seen.add(r.id);
    const img: SeqImage = { id: r.id, path: r.path, name: text(r.name, SEQ_LIMITS.name) ?? 'image', mime: typeof r.mime === 'string' ? r.mime : 'image/jpeg' };
    if (typeof r.size === 'number' && Number.isFinite(r.size) && r.size >= 0) img.size = r.size;
    out.push(img);
  }
  return out;
}

/** Stored content, read leniently. */
export function sanitizeSequence(raw: unknown): ImageSequenceContent {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: ImageSequenceContent = {
    images: seqImages(raw),
    repeat: c.repeat === true,
    order: c.order === 'sequence' ? 'sequence' : 'shuffle',
  };
  const heading = text(c.heading, SEQ_LIMITS.heading);
  if (heading) out.heading = heading;
  const caption = text(c.caption, SEQ_LIMITS.caption);
  if (caption) out.caption = caption;
  return out;
}

export function publicSequence(raw: unknown): PublicSequenceContent {
  const s = sanitizeSequence(raw);
  const out: PublicSequenceContent = {};
  if (s.heading) out.heading = s.heading;
  if (s.caption) out.caption = s.caption;
  return out;
}

/**
 * The rule between the scan limit and the number of pictures. Without repeats a
 * picture may not show twice, so the limit cannot be above the picture count.
 * Returns an error message, or null when the pair is fine.
 */
export function seqLimitError(repeat: boolean, imageCount: number, scanLimit: number | null): string | null {
  if (imageCount < 1) return t('Дор хаяж нэг зураг оруулна уу.');
  if (imageCount > SEQ_LIMITS.images) return t('Зураг {images}-оос ихгүй байна.', { images: SEQ_LIMITS.images });
  if (!repeat && scanLimit !== null && scanLimit > imageCount) {
    return t('Давхардахгүй горимд уншилтын хязгаар зургийн тооноос ({imageCount}) их байж болохгүй. Хязгаарыг багасгах, зураг нэмэх эсвэл «Давхардаж болно»-г сонгоно уу.', { imageCount });
  }
  return null;
}

/**
 * The scan limit to store: without repeats and without a limit, the code stops
 * after every picture was shown once, so the limit becomes the picture count.
 */
export function seqEffectiveLimit(repeat: boolean, imageCount: number, scanLimit: number | null): number | null {
  if (!repeat && scanLimit === null) return imageCount;
  return scanLimit;
}

/** Times each picture was shown, in the owner's order, from the stored state. */
export function seqCounts(state: unknown, images: { id: string }[]): number[] {
  const counts = (state && typeof state === 'object' ? (state as { counts?: unknown }).counts : null) as Record<string, unknown> | null;
  return images.map((img) => {
    const n = counts && typeof counts === 'object' ? counts[img.id] : 0;
    return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
  });
}

/**
 * The next picture for a counted scan: among the pictures shown the fewest
 * times, the first in the owner's order (sequence) or a random one (shuffle),
 * avoiding the picture shown last when another one is possible. Null when
 * repeats are off and every picture was shown, or when there is none.
 * Mirrors _record_scan_v in migration 0011.
 */
export function pickVariant(
  images: { id: string }[],
  counts: Record<string, number>,
  opts: { repeat: boolean; order: SeqOrder; last?: string | null; random?: () => number },
): string | null {
  if (!images.length) return null;
  const n = (id: string) => (Number.isInteger(counts[id]) && counts[id] > 0 ? counts[id] : 0);
  const min = Math.min(...images.map((i) => n(i.id)));
  if (!opts.repeat && min >= 1) return null;
  const least = images.filter((i) => n(i.id) === min);
  if (opts.order === 'sequence') return least[0].id;
  const pool = least.length > 1 && opts.last ? least.filter((i) => i.id !== opts.last) : least;
  const r = (opts.random ?? Math.random)();
  return pool[Math.min(pool.length - 1, Math.floor(r * pool.length))].id;
}
