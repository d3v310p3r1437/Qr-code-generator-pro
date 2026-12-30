/**
 * Renders QR codes for preview, upload and download.
 *
 * Rules (shared/qr/payloads.ts is the source of truth):
 * - error correction M, or H when a logo sits in the middle (errorCorrectionFor);
 * - a quiet zone of QUIET_ZONE_MODULES modules on every side;
 * - logo at most LOGO_MAX_RATIO, drawn on a cleared plate (hideBackgroundDots);
 * - dynamic types encode `${origin}/r/{id}`, static types encode target_url.
 *
 * qr-code-styling, jspdf and file-saver are loaded on demand, so the pure
 * helpers here can be unit-tested in Node and the libraries stay out of the
 * main bundle.
 */
import {
  dynamicQrUrl,
  errorCorrectionFor,
  isDynamicType,
  LOGO_MAX_RATIO,
  minPrintCm,
  QUIET_ZONE_MODULES,
  safeFileName,
  type EcLevel,
} from '../shared/qr/payloads';
import type { CornersStyle, DotsStyle, QrRow, QrStyle } from './apiTypes';

import { t } from '../shared/i18n';
export type RenderFormat = 'png' | 'svg';
export type DownloadFormat = 'png' | 'svg' | 'pdf';

export interface RenderOptions {
  data: string;
  style: QrStyle;
  size: number;
  format: RenderFormat;
  ecl?: EcLevel;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** The public origin the dynamic links point to. */
export function appOrigin(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const fromEnv = env?.VITE_APP_URL;
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  return typeof window !== 'undefined' ? window.location.origin : '';
}

/** What a saved row's QR encodes. Null when a static row has no payload. */
export function qrDataForRow(row: Pick<QrRow, 'id' | 'type' | 'target_url'>, origin: string = appOrigin()): string | null {
  if (isDynamicType(row.type)) return dynamicQrUrl(origin, row.id);
  return row.target_url || null;
}

/**
 * qr-code-styling 1.9.2 turns each UTF-16 code unit into one byte (it keeps
 * only the low 8 bits), which garbles Cyrillic text and Wi-Fi names. Feeding
 * it the UTF-8 bytes as a "binary string" makes the code carry real UTF-8,
 * which every phone reader decodes.
 */
export function toQrByteString(data: string): string {
  const bytes = new TextEncoder().encode(data);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

/** Data codewords per version (index 0 = version 1), ISO/IEC 18004 table 7. */
const DATA_CODEWORDS: Record<EcLevel, number[]> = {
  L: [19, 34, 55, 80, 108, 136, 156, 194, 232, 274, 324, 370, 428, 461, 523, 589, 647, 721, 795, 861, 932, 1006, 1094, 1174, 1276, 1370, 1468, 1531, 1631, 1735, 1843, 1955, 2071, 2191, 2306, 2434, 2566, 2702, 2812, 2956],
  M: [16, 28, 44, 64, 86, 108, 124, 154, 182, 216, 254, 290, 334, 365, 415, 453, 507, 563, 627, 669, 714, 782, 860, 914, 1000, 1062, 1128, 1193, 1267, 1373, 1455, 1541, 1631, 1725, 1812, 1914, 1992, 2102, 2216, 2334],
  Q: [13, 22, 34, 48, 62, 76, 88, 110, 132, 154, 180, 206, 244, 261, 295, 325, 367, 397, 445, 485, 512, 568, 614, 664, 718, 754, 808, 871, 911, 985, 1033, 1115, 1171, 1231, 1286, 1354, 1426, 1502, 1582, 1666],
  H: [9, 16, 26, 36, 46, 60, 66, 86, 100, 122, 140, 158, 180, 197, 223, 253, 283, 313, 341, 385, 406, 442, 464, 514, 538, 596, 628, 661, 701, 745, 793, 845, 901, 961, 986, 1054, 1096, 1142, 1222, 1276],
};

type Mode = 'numeric' | 'alnum' | 'byte';

/** Same single-mode choice qr-code-styling makes. */
function modeOf(byteString: string): Mode {
  if (/^[0-9]*$/.test(byteString)) return 'numeric';
  if (/^[0-9A-Z $%*+\-./:]*$/.test(byteString)) return 'alnum';
  return 'byte';
}

function lengthBits(mode: Mode, version: number): number {
  if (version < 10) return mode === 'numeric' ? 10 : mode === 'alnum' ? 9 : 8;
  if (version < 27) return mode === 'numeric' ? 12 : mode === 'alnum' ? 11 : 16;
  return mode === 'numeric' ? 14 : mode === 'alnum' ? 13 : 16;
}

function dataBits(mode: Mode, length: number): number {
  if (mode === 'numeric') return Math.floor(length / 3) * 10 + [0, 4, 7][length % 3];
  if (mode === 'alnum') return Math.floor(length / 2) * 11 + (length % 2) * 6;
  return length * 8;
}

/**
 * The QR version (1–40) qr-code-styling will pick for this text, or null when
 * the text does not fit any version at this error-correction level.
 */
export function qrVersionFor(data: string, ecl: EcLevel): number | null {
  const bytes = toQrByteString(data);
  const mode = modeOf(bytes);
  for (let v = 1; v <= 40; v++) {
    const bits = 4 + lengthBits(mode, v) + dataBits(mode, bytes.length);
    if (bits <= DATA_CODEWORDS[ecl][v - 1] * 8) return v;
  }
  return null;
}

/** Modules per side (without the quiet zone), or null when it does not fit. */
export function qrModuleCount(data: string, ecl: EcLevel): number | null {
  const v = qrVersionFor(data, ecl);
  return v === null ? null : 17 + 4 * v;
}

/** Margin in px that leaves at least QUIET_ZONE_MODULES modules on each side. */
export function quietZonePx(size: number, modules: number): number {
  return Math.ceil((size * QUIET_ZONE_MODULES) / (modules + QUIET_ZONE_MODULES * 2));
}

export function dotsType(style: DotsStyle | string | undefined): 'square' | 'dots' | 'rounded' {
  return style === 'dots' ? 'dots' : style === 'rounded' ? 'rounded' : 'square';
}

export function cornerTypes(style: CornersStyle | string | undefined): { square: 'square' | 'dot' | 'extra-rounded'; dot: 'square' | 'dot' } {
  if (style === 'dot') return { square: 'dot', dot: 'dot' };
  if (style === 'extra-rounded') return { square: 'extra-rounded', dot: 'dot' };
  return { square: 'square', dot: 'square' };
}

/** Logo share of the code, clamped to 10–22 %. */
export function logoRatio(style: QrStyle): number {
  const pct = typeof style.logoSize === 'number' && Number.isFinite(style.logoSize) ? style.logoSize : 18;
  return Math.min(LOGO_MAX_RATIO, Math.max(0.1, pct / 100));
}

/**
 * qr-code-styling's `imageSize` is not a width: the library hides
 * `imageSize × EC share × modules²` dots (EC share of H = 0.3). For a square
 * logo of width w (share of the code), hidden dots ≈ (w × modules)², so
 * imageSize = w² / 0.3. A 22% logo therefore covers ≈ 4.8% of the modules,
 * well inside what level H can recover.
 */
export function stylingImageSize(style: QrStyle): number {
  const w = logoRatio(style);
  return (w * w) / 0.3;
}

/** Options object for qr-code-styling. Throws when the data does not fit. */
export function stylingOptions(opts: RenderOptions & { type: 'canvas' | 'svg' }) {
  const ecl = opts.ecl ?? errorCorrectionFor(!!opts.style.logoSrc);
  const modules = qrModuleCount(opts.data, ecl);
  if (modules === null) throw new QrRenderError('too_long', t('Мэдээлэл хэт урт тул код үүсэхгүй.'));
  const corners = cornerTypes(opts.style.cornersStyle);
  const fg = opts.style.fgColor || '#000000';
  const bg = opts.style.bgColor || '#ffffff';
  return {
    type: opts.type,
    width: opts.size,
    height: opts.size,
    margin: quietZonePx(opts.size, modules),
    data: toQrByteString(opts.data),
    image: opts.style.logoSrc || undefined,
    qrOptions: { typeNumber: 0 as const, mode: undefined, errorCorrectionLevel: ecl },
    imageOptions: { hideBackgroundDots: true, imageSize: stylingImageSize(opts.style), crossOrigin: 'anonymous', margin: 0, saveAsBlob: true },
    dotsOptions: { type: dotsType(opts.style.dotsStyle), color: fg, roundSize: true },
    cornersSquareOptions: { type: corners.square, color: fg },
    cornersDotOptions: { type: corners.dot, color: fg },
    backgroundOptions: { color: bg },
  };
}

export class QrRenderError extends Error {
  constructor(public code: 'too_long' | 'no_data' | 'render_failed', message: string) {
    super(message);
    this.name = 'QrRenderError';
  }
}

// ---------------------------------------------------------------------------
// Browser rendering
// ---------------------------------------------------------------------------

type QRCodeStylingCtor = typeof import('qr-code-styling').default;
let stylingPromise: Promise<QRCodeStylingCtor> | null = null;

/** Loads qr-code-styling once (it is a CommonJS/UMD bundle). */
export function loadQrStyling(): Promise<QRCodeStylingCtor> {
  if (!stylingPromise) {
    stylingPromise = import('qr-code-styling').then((m) => {
      const mod = m as unknown as { default?: unknown };
      const ctor = (typeof mod.default === 'function' ? mod.default : (mod.default as { default?: unknown })?.default) as QRCodeStylingCtor;
      return ctor;
    });
  }
  return stylingPromise;
}

export const CAPTION_FONT = '"Golos Text", system-ui, -apple-system, "Segoe UI", sans-serif';

function captionText(style: QrStyle): string {
  return (style.caption || '').trim().slice(0, 40);
}

export async function ensureFont(px: number) {
  try {
    if (typeof document !== 'undefined' && document.fonts?.load) await document.fonts.load(`600 ${px}px "Golos Text"`);
  } catch {
    /* fall back to the system font */
  }
}

/** Shrinks the font until the text fits `maxWidth`. */
export function fitFont(ctx: CanvasRenderingContext2D, text: string, startPx: number, maxWidth: number): number {
  let px = startPx;
  while (px > 8) {
    ctx.font = `600 ${px}px ${CAPTION_FONT}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 1;
  }
  return px;
}

async function rawQr(opts: RenderOptions): Promise<Blob> {
  if (!opts.data) throw new QrRenderError('no_data', t('QR-д бичих мэдээлэл алга.'));
  const QRCodeStyling = await loadQrStyling();
  const options = stylingOptions({ ...opts, type: opts.format === 'svg' ? 'svg' : 'canvas' });
  const qr = new QRCodeStyling(options);
  const blob = await qr.getRawData(opts.format === 'svg' ? 'svg' : 'png');
  if (!blob || !(blob instanceof Blob)) throw new QrRenderError('render_failed', t('QR зураг үүсгэж чадсангүй.'));
  return blob;
}

async function withCaptionPng(qrBlob: Blob, style: QrStyle, size: number, caption: string): Promise<Blob> {
  const capH = Math.round(size * 0.16);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size + capH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new QrRenderError('render_failed', t('QR зураг үүсгэж чадсангүй.'));
  ctx.fillStyle = style.bgColor || '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const bitmap = await createImageBitmap(qrBlob);
  ctx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close?.();
  const start = Math.round(size * 0.065);
  await ensureFont(start);
  fitFont(ctx, caption, start, size * 0.9);
  ctx.fillStyle = style.fgColor || '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(caption, size / 2, size + capH * 0.38);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new QrRenderError('render_failed', t('QR зураг үүсгэж чадсангүй.')))), 'image/png'),
  );
}

async function withCaptionSvg(qrBlob: Blob, style: QrStyle, size: number, caption: string): Promise<Blob> {
  const capH = Math.round(size * 0.16);
  const NS = 'http://www.w3.org/2000/svg';
  const inner = new DOMParser().parseFromString(await qrBlob.text(), 'image/svg+xml').documentElement;
  const doc = document.implementation.createDocument(NS, 'svg', null);
  const root = doc.documentElement;
  root.setAttribute('width', String(size));
  root.setAttribute('height', String(size + capH));
  root.setAttribute('viewBox', `0 0 ${size} ${size + capH}`);
  const bg = doc.createElementNS(NS, 'rect');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', style.bgColor || '#ffffff');
  root.appendChild(bg);
  const nested = doc.importNode(inner, true) as Element;
  nested.setAttribute('x', '0');
  nested.setAttribute('y', '0');
  nested.setAttribute('width', String(size));
  nested.setAttribute('height', String(size));
  root.appendChild(nested);
  const text = doc.createElementNS(NS, 'text');
  text.setAttribute('x', String(size / 2));
  text.setAttribute('y', String(size + capH * 0.38));
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('dominant-baseline', 'middle');
  text.setAttribute('font-family', CAPTION_FONT);
  text.setAttribute('font-weight', '600');
  text.setAttribute('font-size', String(Math.round(size * 0.06)));
  text.setAttribute('fill', style.fgColor || '#000000');
  text.textContent = caption; // DOM escaping, never string concatenation
  root.appendChild(text);
  const xml = new XMLSerializer().serializeToString(doc);
  return new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${xml}`], { type: 'image/svg+xml' });
}

/**
 * Renders a QR code to a PNG or SVG blob, with the caption under the code
 * when the style has one.
 */
export async function renderQr(opts: RenderOptions): Promise<Blob> {
  const raw = await rawQr(opts);
  const caption = captionText(opts.style);
  if (!caption) return opts.format === 'svg' ? new Blob([await raw.text()], { type: 'image/svg+xml' }) : raw;
  return opts.format === 'svg' ? withCaptionSvg(raw, opts.style, opts.size, caption) : withCaptionPng(raw, opts.style, opts.size, caption);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

/**
 * jsPDF's built-in fonts have no Cyrillic, so text goes in as an image drawn
 * with the page font. Returns the data URL and its aspect ratio.
 */
async function textImage(text: string, widthPx: number, startPx: number, color: string): Promise<{ url: string; ratio: number } | null> {
  if (!text) return null;
  await ensureFont(startPx);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const px = fitFont(ctx, text, startPx, widthPx);
  canvas.width = widthPx;
  canvas.height = Math.round(px * 1.5);
  ctx.font = `600 ${px}px ${CAPTION_FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, widthPx / 2, canvas.height / 2);
  return { url: canvas.toDataURL('image/png'), ratio: canvas.height / canvas.width };
}

/** A6 page with the title on top, the code centred at a scannable size and the caption under it. */
async function renderPdf(data: string, style: QrStyle, title: string): Promise<Blob> {
  const ecl = errorCorrectionFor(!!style.logoSrc);
  const modules = qrModuleCount(data, ecl);
  if (modules === null) throw new QrRenderError('too_long', t('Мэдээлэл хэт урт тул код үүсэхгүй.'));
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a6', orientation: 'portrait' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const sideMm = Math.min(pageW - 20, Math.max(minPrintCm(modules) * 10, 70));
  const qrPng = await renderQr({ data, style: { ...style, caption: null }, size: 1536, format: 'png', ecl });
  const x = (pageW - sideMm) / 2;
  const y = (pageH - sideMm) / 2;
  const contentW = pageW - 20;
  const head = await textImage(title.trim(), 1200, 64, '#15171C');
  if (head) pdf.addImage(head.url, 'PNG', 10, Math.max(8, y - 6 - contentW * head.ratio), contentW, contentW * head.ratio);
  pdf.addImage(await blobToDataUrl(qrPng), 'PNG', x, y, sideMm, sideMm);
  const cap = await textImage(captionText(style), 1200, 56, '#15171C');
  if (cap) pdf.addImage(cap.url, 'PNG', 10, y + sideMm + 4, contentW, contentW * cap.ratio);
  return pdf.output('blob');
}

/** The file for one saved row: blob + safe file name. */
export async function renderRowFile(row: QrRow, format: DownloadFormat, px = 1024): Promise<{ blob: Blob; name: string }> {
  const data = qrDataForRow(row);
  if (!data) throw new QrRenderError('no_data', t('Энэ QR-ын мэдээлэл олдсонгүй.'));
  const base = safeFileName(row.title || 'qr-code');
  if (format === 'pdf') return { blob: await renderPdf(data, row.style, row.title || ''), name: `${base}.pdf` };
  const blob = await renderQr({ data, style: row.style, size: px, format });
  return { blob, name: `${base}.${format}` };
}

export async function saveBlob(blob: Blob, name: string): Promise<void> {
  const { saveAs } = await import('file-saver');
  saveAs(blob, name);
}

/** Renders a saved row and starts the browser download. */
export async function downloadQr(row: QrRow, format: DownloadFormat, px = 1024): Promise<void> {
  const { blob, name } = await renderRowFile(row, format, px);
  await saveBlob(blob, name);
}

/** Renders unsaved data (static types before saving) and starts the download. */
export async function downloadData(data: string, style: QrStyle, title: string, format: DownloadFormat, px = 1024): Promise<void> {
  const base = safeFileName(title || 'qr-code');
  if (format === 'pdf') return saveBlob(await renderPdf(data, style, title), `${base}.pdf`);
  return saveBlob(await renderQr({ data, style, size: px, format }), `${base}.${format}`);
}
