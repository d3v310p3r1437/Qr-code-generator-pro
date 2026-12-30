/**
 * Print templates and "Scan me" frames: the pure geometry.
 *
 * Everything here is plain arithmetic so it can be unit-tested in Node.
 * lib/printRender.ts draws with these numbers in the browser (canvas + jsPDF),
 * so printing adds no server or Supabase work.
 *
 * Units: page and sticker sizes are millimetres; frame geometry is pixels of
 * the panel being drawn (any width).
 */
import { minPrintCm } from '../shared/qr/payloads';

import { translated } from '../shared/i18n';
import { t } from '../shared/i18n';
// ---------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------

export type FrameId = 'none' | 'label_bottom' | 'label_top' | 'badge';

export const FRAMES: { id: FrameId; label: string }[] = translated([
  { id: 'none', label: 'Хүрээгүй' },
  { id: 'label_bottom', label: 'Доор бичигтэй' },
  { id: 'label_top', label: 'Дээр бичигтэй' },
  { id: 'badge', label: 'Товч хэлбэрийн бичигтэй' },
]);

export const DEFAULT_LABEL = 'Уншуулна уу';
export const LABEL_MAX = 24;

export function isFrameId(v: unknown): v is FrameId {
  return typeof v === 'string' && FRAMES.some((f) => f.id === v);
}

/** The label drawn on a frame: what the user typed, else the code's caption, else the default. */
export function frameLabel(input: string | null | undefined, caption?: string | null): string {
  const clean = (s: string | null | undefined) => (s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  const text = clean(input) || clean(caption) || t(DEFAULT_LABEL);
  return Array.from(text).slice(0, LABEL_MAX).join('');
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FrameGeometry {
  width: number;
  height: number;
  /** Where the QR image (with its own quiet zone) goes. */
  qr: { x: number; y: number; size: number };
  /** Filled label band across the frame (label_bottom / label_top). */
  band: Box | null;
  /** Filled rounded label under the code (badge). */
  pill: Box | null;
  /** Rounded outline drawn around the whole panel. */
  outline: boolean;
  radius: number;
  stroke: number;
}

/** Layout of one framed panel `width` px wide. All values are whole pixels. */
export function frameGeometry(frame: FrameId, width: number): FrameGeometry {
  const w = Math.max(1, Math.round(width));
  if (frame === 'none') {
    return { width: w, height: w, qr: { x: 0, y: 0, size: w }, band: null, pill: null, outline: false, radius: 0, stroke: 0 };
  }
  const pad = Math.round(w * 0.06);
  const stroke = Math.max(1, Math.round(w * 0.02));
  const radius = Math.round(w * 0.07);
  const size = w - pad * 2;
  if (frame === 'label_bottom') {
    const bandH = Math.round(w * 0.2);
    return {
      width: w,
      height: pad + size + bandH,
      qr: { x: pad, y: pad, size },
      band: { x: 0, y: pad + size, w, h: bandH },
      pill: null,
      outline: true,
      radius,
      stroke,
    };
  }
  if (frame === 'label_top') {
    const bandH = Math.round(w * 0.2);
    return {
      width: w,
      height: bandH + size + pad,
      qr: { x: pad, y: bandH, size },
      band: { x: 0, y: 0, w, h: bandH },
      pill: null,
      outline: true,
      radius,
      stroke,
    };
  }
  // badge: outlined code with a rounded label below it, outside the outline.
  const gap = Math.round(w * 0.05);
  const pillH = Math.round(w * 0.17);
  const pillW = Math.round(w * 0.84);
  const boxH = pad + size + pad;
  return {
    width: w,
    height: boxH + gap + pillH,
    qr: { x: pad, y: pad, size },
    band: null,
    pill: { x: Math.round((w - pillW) / 2), y: boxH + gap, w: pillW, h: pillH },
    outline: true,
    radius,
    stroke,
  };
}

/** Height ÷ width of a framed panel. */
export function frameAspect(frame: FrameId): number {
  const g = frameGeometry(frame, 1000);
  return g.height / g.width;
}

/** Side of the QR image in mm when the framed panel is printed `panelWidthMm` wide. */
export function qrSideMm(frame: FrameId, panelWidthMm: number): number {
  const g = frameGeometry(frame, 1000);
  return (panelWidthMm * g.qr.size) / g.width;
}

// ---------------------------------------------------------------------------
// Pages and templates
// ---------------------------------------------------------------------------

export interface PageSize {
  w: number;
  h: number;
}

export const A4: PageSize = { w: 210, h: 297 };
export const A5: PageSize = { w: 148, h: 210 };

export type PrintTemplateId = 'stickers' | 'table_tent' | 'flyer';

export const PRINT_TEMPLATES: { id: PrintTemplateId; label: string; hint: string }[] = translated([
  { id: 'stickers', label: 'Наалтын хуудас (A4)', hint: 'Нэг A4 дээр олон наалт, тайрах шугамтай.' },
  { id: 'table_tent', label: 'Ширээний карт (A4)', hint: 'Дундуур нь нугалахад хоёр талаасаа харагдана.' },
  { id: 'flyer', label: 'Флаер (A5)', hint: 'Гарчиг, код, заавартай нэг хуудас.' },
]);

export function isPrintTemplateId(v: unknown): v is PrintTemplateId {
  return typeof v === 'string' && PRINT_TEMPLATES.some((t) => t.id === v);
}

/** Sticker widths offered for the A4 sheet. */
export const STICKER_SIZES_MM = [30, 40, 50, 70] as const;

export interface Grid {
  cols: number;
  rows: number;
  perPage: number;
  cellW: number;
  cellH: number;
  /** Top-left corners in mm, row by row. */
  cells: { x: number; y: number }[];
}

/** Packs cells of cellW × cellH mm onto a page, centred, with margins and gaps. */
export function stickerGrid(page: PageSize, cellW: number, cellH: number, marginMm = 10, gapMm = 5): Grid {
  const fit = (avail: number, cell: number) => (cell <= 0 ? 0 : Math.max(0, Math.floor((avail + gapMm) / (cell + gapMm))));
  const cols = fit(page.w - marginMm * 2, cellW);
  const rows = fit(page.h - marginMm * 2, cellH);
  const usedW = cols * cellW + Math.max(0, cols - 1) * gapMm;
  const usedH = rows * cellH + Math.max(0, rows - 1) * gapMm;
  const x0 = (page.w - usedW) / 2;
  const y0 = (page.h - usedH) / 2;
  const cells: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) cells.push({ x: x0 + c * (cellW + gapMm), y: y0 + r * (cellH + gapMm) });
  }
  return { cols, rows, perPage: cols * rows, cellW, cellH, cells };
}

/** The A4 sticker sheet for one sticker width and frame. */
export function stickerSheet(stickerMm: number, frame: FrameId): Grid {
  return stickerGrid(A4, stickerMm, stickerMm * frameAspect(frame));
}

/**
 * A4 portrait folded across the middle: two A5-landscape faces. The code panel
 * sits on the left of each face; the title fills the right.
 */
export const TENT = {
  page: A4,
  face: { w: A4.w, h: A4.h / 2 },
  margin: 12,
  gap: 10,
} as const;

export function tentPanelWidthMm(frame: FrameId): number {
  const availH = TENT.face.h - TENT.margin * 2;
  return Math.min(availH / frameAspect(frame), TENT.face.w * 0.55);
}

export const FLYER = { page: A5, margin: 14, panelWidth: 100 } as const;

/** Side of the printed QR image in mm for a template. */
export function templateQrMm(template: PrintTemplateId, frame: FrameId, stickerMm: number): number {
  if (template === 'stickers') return qrSideMm(frame, stickerMm);
  if (template === 'table_tent') return qrSideMm(frame, tentPanelWidthMm(frame));
  return qrSideMm(frame, FLYER.panelWidth);
}

export interface ScanSizeCheck {
  ok: boolean;
  /** Smallest safe QR side in mm. */
  minMm: number;
  qrMm: number;
}

/** Whether a code with `modules` modules per side reads reliably at `qrMm` mm. */
export function scanSizeCheck(modules: number | null, qrMm: number): ScanSizeCheck {
  const minMm = modules === null ? 0 : minPrintCm(modules) * 10;
  return { ok: modules !== null && qrMm + 1e-9 >= minMm, minMm, qrMm: Math.round(qrMm * 10) / 10 };
}

/** The smallest offered sticker size that still scans, or null when none does. */
export function smallestSafeSticker(modules: number | null, frame: FrameId): number | null {
  for (const s of STICKER_SIZES_MM) if (scanSizeCheck(modules, qrSideMm(frame, s)).ok) return s;
  return null;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/**
 * Greedy word wrap with a caller-supplied measure (canvas measureText in the
 * browser). Words longer than a line are cut by characters. When the text
 * needs more than `maxLines`, the last line ends with an ellipsis.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  const pushLongWord = (word: string) => {
    let part = '';
    for (const ch of Array.from(word)) {
      if (part && measure(part + ch) > maxWidth) {
        lines.push(part);
        part = ch;
      } else part += ch;
    }
    return part;
  };
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (measure(next) <= maxWidth) {
      cur = next;
      continue;
    }
    if (cur) lines.push(cur);
    cur = measure(word) <= maxWidth ? word : pushLongWord(word);
  }
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, Math.max(1, maxLines));
  let last = kept[kept.length - 1];
  while (last && measure(`${last}…`) > maxWidth) last = Array.from(last).slice(0, -1).join('');
  kept[kept.length - 1] = `${last.trimEnd()}…`;
  return kept;
}

export function printFileSuffix(template: PrintTemplateId): string {
  return template === 'stickers' ? 'naalt' : template === 'table_tent' ? 'shireenii-kart' : 'flyer';
}
