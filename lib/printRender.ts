/**
 * Draws "Scan me" frames and print templates in the browser.
 *
 * Geometry comes from lib/printLayout.ts. Each page is painted on a canvas at
 * PX_PER_MM (≈254 dpi) and placed in a jsPDF page as one image, because
 * jsPDF's built-in fonts have no Cyrillic. Nothing here calls the server.
 */
import { errorCorrectionFor, safeFileName } from '../shared/qr/payloads';
import type { QrRow, QrStyle } from './apiTypes';
import {
  A4,
  FLYER,
  frameGeometry,
  frameLabel,
  printFileSuffix,
  stickerSheet,
  TENT,
  tentPanelWidthMm,
  wrapText,
  type Box,
  type FrameId,
  type PrintTemplateId,
} from './printLayout';
import {
  CAPTION_FONT,
  ensureFont,
  fitFont,
  qrDataForRow,
  qrModuleCount,
  QrRenderError,
  renderQr,
  saveBlob,
} from './qrRender';

import { t } from '../shared/i18n';
export const PX_PER_MM = 10;

const INK = '#15171C';
const MUTED = '#5B6170';
const CUT = '#B8BCC6';
export const PRINT_HINT = 'Утасныхаа камераар уншуулна уу';

export interface PrintOptions {
  template: PrintTemplateId;
  frame: FrameId;
  label?: string | null;
  stickerMm: number;
}

function newCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w);
  canvas.height = Math.round(h);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new QrRenderError('render_failed', t('Хэвлэх хуудсыг үүсгэж чадсангүй.'));
  return { canvas, ctx };
}

function roundedPath(ctx: CanvasRenderingContext2D, b: Box, r: number) {
  const rad = Math.max(0, Math.min(r, b.w / 2, b.h / 2));
  ctx.beginPath();
  ctx.moveTo(b.x + rad, b.y);
  ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, rad);
  ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, rad);
  ctx.arcTo(b.x, b.y + b.h, b.x, b.y, rad);
  ctx.arcTo(b.x, b.y, b.x + b.w, b.y, rad);
  ctx.closePath();
}

async function drawCentredText(ctx: CanvasRenderingContext2D, text: string, box: Box, color: string) {
  const start = Math.round(box.h * 0.46);
  await ensureFont(start);
  const px = fitFont(ctx, text, start, box.w * 0.86);
  ctx.font = `600 ${px}px ${CAPTION_FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, box.x + box.w / 2, box.y + box.h / 2 + px * 0.04);
}

/**
 * One code with its frame, `widthPx` wide. Corners outside a rounded frame
 * stay transparent, so the PNG can sit on any background.
 */
export async function renderFramedCanvas(data: string, style: QrStyle, frame: FrameId, label: string, widthPx: number): Promise<HTMLCanvasElement> {
  const g = frameGeometry(frame, widthPx);
  const fg = style.fgColor || '#000000';
  const bg = style.bgColor || '#ffffff';
  const qrPng = await renderQr({ data, style: { ...style, caption: null }, size: g.qr.size, format: 'png', ecl: errorCorrectionFor(!!style.logoSrc) });
  const { canvas, ctx } = newCanvas(g.width, g.height);

  if (!g.outline) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, g.width, g.height);
  } else {
    const half = g.stroke / 2;
    const outer: Box = g.pill
      ? { x: half, y: half, w: g.width - g.stroke, h: g.pill.y - Math.round(g.width * 0.05) - g.stroke }
      : { x: half, y: half, w: g.width - g.stroke, h: g.height - g.stroke };
    roundedPath(ctx, outer, g.radius);
    ctx.fillStyle = bg;
    ctx.fill();
    if (g.band) {
      ctx.save();
      roundedPath(ctx, outer, g.radius);
      ctx.clip();
      ctx.fillStyle = fg;
      ctx.fillRect(g.band.x, g.band.y, g.band.w, g.band.h);
      ctx.restore();
    }
    roundedPath(ctx, outer, g.radius);
    ctx.lineWidth = g.stroke;
    ctx.strokeStyle = fg;
    ctx.stroke();
  }

  const bitmap = await createImageBitmap(qrPng);
  ctx.drawImage(bitmap, g.qr.x, g.qr.y, g.qr.size, g.qr.size);
  bitmap.close?.();

  if (g.band) await drawCentredText(ctx, label, g.band, bg);
  if (g.pill) {
    roundedPath(ctx, g.pill, g.pill.h / 2);
    ctx.fillStyle = fg;
    ctx.fill();
    await drawCentredText(ctx, label, g.pill, bg);
  }
  return canvas;
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new QrRenderError('render_failed', t('Зураг үүсгэж чадсангүй.')))), 'image/png'),
  );
}

async function drawParagraph(
  ctx: CanvasRenderingContext2D,
  text: string,
  opts: { x: number; y: number; maxWidth: number; px: number; weight: number; color: string; maxLines: number; align: CanvasTextAlign },
): Promise<number> {
  if (!text.trim()) return opts.y;
  await ensureFont(opts.px);
  ctx.font = `${opts.weight} ${opts.px}px ${CAPTION_FONT}`;
  const lines = wrapText(text, opts.maxWidth, (s) => ctx.measureText(s).width, opts.maxLines);
  ctx.fillStyle = opts.color;
  ctx.textAlign = opts.align;
  ctx.textBaseline = 'top';
  const lineH = Math.round(opts.px * 1.25);
  lines.forEach((line, i) => ctx.fillText(line, opts.x, opts.y + i * lineH));
  return opts.y + lines.length * lineH;
}

function dashedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.setLineDash([PX_PER_MM * 1.5, PX_PER_MM]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = CUT;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

function whitePage(wMm: number, hMm: number) {
  const page = newCanvas(wMm * PX_PER_MM, hMm * PX_PER_MM);
  page.ctx.fillStyle = '#ffffff';
  page.ctx.fillRect(0, 0, page.canvas.width, page.canvas.height);
  return page;
}

async function stickerPage(data: string, style: QrStyle, opts: PrintOptions, label: string): Promise<HTMLCanvasElement> {
  const grid = stickerSheet(opts.stickerMm, opts.frame);
  if (grid.perPage === 0) throw new QrRenderError('render_failed', t('Наалтын хэмжээ хуудсанд багтахгүй байна.'));
  const panel = await renderFramedCanvas(data, style, opts.frame, label, Math.round(grid.cellW * PX_PER_MM));
  const { canvas, ctx } = whitePage(A4.w, A4.h);
  const cut = 1.5 * PX_PER_MM;
  for (const c of grid.cells) {
    const x = c.x * PX_PER_MM;
    const y = c.y * PX_PER_MM;
    ctx.drawImage(panel, x, y, grid.cellW * PX_PER_MM, grid.cellH * PX_PER_MM);
    dashedRect(ctx, x - cut, y - cut, grid.cellW * PX_PER_MM + cut * 2, grid.cellH * PX_PER_MM + cut * 2);
  }
  return canvas;
}

async function tentFace(data: string, style: QrStyle, opts: PrintOptions, label: string, title: string): Promise<HTMLCanvasElement> {
  const K = PX_PER_MM;
  const panelMm = tentPanelWidthMm(opts.frame);
  const panel = await renderFramedCanvas(data, style, opts.frame, label, Math.round(panelMm * K));
  const { canvas, ctx } = whitePage(TENT.face.w, TENT.face.h);
  const px = TENT.margin * K;
  const py = Math.round((canvas.height - panel.height) / 2);
  ctx.drawImage(panel, px, py);
  const textX = px + panel.width + TENT.gap * K;
  const textW = canvas.width - textX - TENT.margin * K;
  const titleEnd = await drawParagraph(ctx, title, { x: textX, y: py + 4 * K, maxWidth: textW, px: 9 * K, weight: 700, color: INK, maxLines: 4, align: 'left' });
  await drawParagraph(ctx, t(PRINT_HINT), { x: textX, y: titleEnd + 5 * K, maxWidth: textW, px: Math.round(4.5 * K), weight: 500, color: MUTED, maxLines: 3, align: 'left' });
  return canvas;
}

async function tentPage(data: string, style: QrStyle, opts: PrintOptions, label: string, title: string): Promise<HTMLCanvasElement> {
  const face = await tentFace(data, style, opts, label, title);
  const { canvas, ctx } = whitePage(A4.w, A4.h);
  // Top face upside down, so both read upright once folded into a tent.
  ctx.save();
  ctx.translate(face.width, face.height);
  ctx.rotate(Math.PI);
  ctx.drawImage(face, 0, 0);
  ctx.restore();
  ctx.drawImage(face, 0, face.height);
  ctx.save();
  ctx.setLineDash([PX_PER_MM * 2, PX_PER_MM * 1.5]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = CUT;
  ctx.beginPath();
  ctx.moveTo(0, face.height);
  ctx.lineTo(canvas.width, face.height);
  ctx.stroke();
  ctx.restore();
  return canvas;
}

async function flyerPage(data: string, style: QrStyle, opts: PrintOptions, label: string, title: string, description: string): Promise<HTMLCanvasElement> {
  const K = PX_PER_MM;
  const { canvas, ctx } = whitePage(FLYER.page.w, FLYER.page.h);
  const contentW = canvas.width - FLYER.margin * 2 * K;
  let y = FLYER.margin * K;
  y = await drawParagraph(ctx, title, { x: canvas.width / 2, y, maxWidth: contentW, px: 9 * K, weight: 700, color: INK, maxLines: 3, align: 'center' });
  if (description.trim()) {
    y = await drawParagraph(ctx, description, { x: canvas.width / 2, y: y + 3 * K, maxWidth: contentW, px: Math.round(4.5 * K), weight: 500, color: MUTED, maxLines: 3, align: 'center' });
  }
  const panel = await renderFramedCanvas(data, style, opts.frame, label, FLYER.panelWidth * K);
  const bottomReserve = 14 * K;
  const room = canvas.height - FLYER.margin * K - bottomReserve - (y + 6 * K);
  const scale = Math.min(1, room / panel.height);
  const pw = panel.width * scale;
  const ph = panel.height * scale;
  const py = y + 6 * K + Math.max(0, (room - ph) / 2);
  ctx.drawImage(panel, (canvas.width - pw) / 2, py, pw, ph);
  await drawParagraph(ctx, t(PRINT_HINT), { x: canvas.width / 2, y: py + ph + 5 * K, maxWidth: contentW, px: Math.round(4.5 * K), weight: 500, color: MUTED, maxLines: 2, align: 'center' });
  return canvas;
}

function rowData(row: QrRow): string {
  const data = qrDataForRow(row);
  if (!data) throw new QrRenderError('no_data', t('Энэ QR-ын мэдээлэл олдсонгүй.'));
  if (qrModuleCount(data, errorCorrectionFor(!!row.style?.logoSrc)) === null) throw new QrRenderError('too_long', t('Мэдээлэл хэт урт тул код үүсэхгүй.'));
  return data;
}

/** The print PDF for a saved row. */
export async function renderPrintPdf(row: QrRow, opts: PrintOptions): Promise<Blob> {
  const data = rowData(row);
  const label = frameLabel(opts.label, row.style?.caption);
  const title = (row.title || '').trim();
  let page: HTMLCanvasElement;
  let size: { w: number; h: number };
  if (opts.template === 'stickers') {
    page = await stickerPage(data, row.style, opts, label);
    size = A4;
  } else if (opts.template === 'table_tent') {
    page = await tentPage(data, row.style, opts, label, title);
    size = A4;
  } else {
    page = await flyerPage(data, row.style, opts, label, title, row.description || '');
    size = FLYER.page;
  }
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: [size.w, size.h], orientation: 'portrait' });
  pdf.addImage(page.toDataURL('image/png'), 'PNG', 0, 0, size.w, size.h);
  return pdf.output('blob');
}

export async function downloadPrint(row: QrRow, opts: PrintOptions): Promise<void> {
  const blob = await renderPrintPdf(row, opts);
  await saveBlob(blob, `${safeFileName(row.title || 'qr-code')}-${printFileSuffix(opts.template)}.pdf`);
}

/** A framed PNG of a saved row, `px` wide. */
export async function downloadFramedPng(row: QrRow, frame: FrameId, label: string | null | undefined, px: number): Promise<void> {
  const data = rowData(row);
  const canvas = await renderFramedCanvas(data, row.style, frame, frameLabel(label, row.style?.caption), px);
  await saveBlob(await canvasBlob(canvas), `${safeFileName(row.title || 'qr-code')}.png`);
}
