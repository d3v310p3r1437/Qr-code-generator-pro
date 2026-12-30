import { SEQ_LIMITS, sanitizeSequence, type ImageSequenceContent, type SeqOrder } from '../../shared/qr/imageSequence';

import { t } from '../../shared/i18n';
export interface SeqItem {
  id: string;
  /** Path in the private `qrfiles` bucket. */
  path: string;
  name: string;
  mime: string;
  size: number | null;
  /** What the editor shows: a local object URL after upload, or a signed link from the API. */
  preview?: string;
}

export interface SequenceState {
  heading: string;
  caption: string;
  images: SeqItem[];
  repeat: boolean;
  order: SeqOrder;
}

export function emptySequence(): SequenceState {
  return { heading: '', caption: '', images: [], repeat: false, order: 'shuffle' };
}

export function sequenceFromContent(raw: unknown): SequenceState {
  const c = sanitizeSequence(raw);
  return {
    heading: c.heading ?? '',
    caption: c.caption ?? '',
    images: c.images.map((i) => ({ id: i.id, path: i.path, name: i.name, mime: i.mime, size: i.size ?? null })),
    repeat: c.repeat,
    order: c.order,
  };
}

/** Field ids: sq-images, sq-heading, sq-caption. */
export function buildSequence(s: SequenceState): { content: ImageSequenceContent | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!s.images.length) errors['sq-images'] = t('Дор хаяж нэг зураг оруулна уу.');
  else if (s.images.length > SEQ_LIMITS.images) errors['sq-images'] = t('Зураг {images}-оос ихгүй байна.', { images: SEQ_LIMITS.images });
  const heading = s.heading.trim();
  if (heading.length > SEQ_LIMITS.heading) errors['sq-heading'] = t('Гарчиг {heading} тэмдэгтээс ихгүй байна.', { heading: SEQ_LIMITS.heading });
  const caption = s.caption.trim();
  if (caption.length > SEQ_LIMITS.caption) errors['sq-caption'] = t('Тайлбар {caption} тэмдэгтээс ихгүй байна.', { caption: SEQ_LIMITS.caption });
  if (Object.keys(errors).length) return { content: null, errors };
  const content: ImageSequenceContent = {
    images: s.images.map((i) => ({ id: i.id, path: i.path, name: i.name, mime: i.mime, ...(i.size ? { size: i.size } : {}) })),
    repeat: s.repeat,
    order: s.order,
  };
  if (heading) content.heading = heading;
  if (caption) content.caption = caption;
  return { content, errors };
}
