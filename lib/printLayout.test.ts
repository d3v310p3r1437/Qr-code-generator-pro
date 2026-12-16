import { describe, expect, it } from 'vitest';
import {
  A4,
  DEFAULT_LABEL,
  FLYER,
  FRAMES,
  LABEL_MAX,
  TENT,
  frameAspect,
  frameGeometry,
  frameLabel,
  isFrameId,
  isPrintTemplateId,
  printFileSuffix,
  qrSideMm,
  scanSizeCheck,
  smallestSafeSticker,
  stickerGrid,
  stickerSheet,
  templateQrMm,
  tentPanelWidthMm,
  wrapText,
} from './printLayout';

describe('frameLabel', () => {
  it('uses the typed text, then the caption, then the default', () => {
    expect(frameLabel('  Цэс  ')).toBe('Цэс');
    expect(frameLabel('', 'Манай цэс')).toBe('Манай цэс');
    expect(frameLabel(null, '   ')).toBe(DEFAULT_LABEL);
  });

  it('collapses whitespace and cuts at LABEL_MAX characters, counting Cyrillic as one each', () => {
    expect(frameLabel('a\n\tb   c')).toBe('a b c');
    const long = 'Ө'.repeat(LABEL_MAX + 10);
    expect(Array.from(frameLabel(long))).toHaveLength(LABEL_MAX);
  });
});

describe('frameGeometry', () => {
  it('is the bare square without a frame', () => {
    const g = frameGeometry('none', 500);
    expect(g).toMatchObject({ width: 500, height: 500, qr: { x: 0, y: 0, size: 500 }, band: null, pill: null, outline: false });
  });

  for (const { id } of FRAMES.filter((f) => f.id !== 'none')) {
    it(`${id}: keeps the code square, inside the panel and clear of the label`, () => {
      for (const width of [300, 591, 1000, 1536]) {
        const g = frameGeometry(id, width);
        for (const v of [g.width, g.height, g.qr.x, g.qr.y, g.qr.size]) expect(Number.isInteger(v)).toBe(true);
        expect(g.qr.x).toBeGreaterThan(0);
        expect(g.qr.x + g.qr.size).toBeLessThanOrEqual(g.width);
        expect(g.qr.y + g.qr.size).toBeLessThanOrEqual(g.height);
        expect(g.qr.size).toBeGreaterThan(width * 0.85);
        const label = g.band ?? g.pill;
        expect(label).not.toBeNull();
        const qrTop = g.qr.y;
        const qrBottom = g.qr.y + g.qr.size;
        const overlaps = label!.y < qrBottom && label!.y + label!.h > qrTop;
        expect(overlaps).toBe(false);
        expect(label!.y + label!.h).toBeLessThanOrEqual(g.height);
      }
    });
  }

  it('puts the band on the side the frame names', () => {
    expect(frameGeometry('label_top', 1000).band!.y).toBe(0);
    const b = frameGeometry('label_bottom', 1000);
    expect(b.band!.y + b.band!.h).toBe(b.height);
  });

  it('frames are taller than wide', () => {
    expect(frameAspect('none')).toBe(1);
    for (const id of ['label_bottom', 'label_top', 'badge'] as const) expect(frameAspect(id)).toBeGreaterThan(1);
  });
});

describe('stickerGrid', () => {
  it('fits 3 × 5 bare 50 mm stickers on A4 with 10 mm margins and 5 mm gaps', () => {
    const g = stickerGrid(A4, 50, 50);
    expect([g.cols, g.rows, g.perPage]).toEqual([3, 5, 15]);
    expect(g.cells).toHaveLength(15);
  });

  it('keeps every sticker inside the margins and centres the block', () => {
    for (const s of [30, 40, 50, 70]) {
      for (const id of FRAMES.map((f) => f.id)) {
        const g = stickerSheet(s, id);
        expect(g.perPage).toBeGreaterThan(0);
        const xs = g.cells.map((c) => c.x);
        const ys = g.cells.map((c) => c.y);
        const left = Math.min(...xs);
        const right = A4.w - (Math.max(...xs) + g.cellW);
        const top = Math.min(...ys);
        const bottom = A4.h - (Math.max(...ys) + g.cellH);
        expect(left).toBeGreaterThanOrEqual(10 - 1e-9);
        expect(top).toBeGreaterThanOrEqual(10 - 1e-9);
        expect(left).toBeCloseTo(right, 6);
        expect(top).toBeCloseTo(bottom, 6);
      }
    }
  });

  it('fits fewer rows once a label makes stickers taller', () => {
    expect(stickerSheet(50, 'label_bottom').rows).toBeLessThan(stickerSheet(50, 'none').rows);
  });

  it('returns no cells when the sticker is bigger than the page', () => {
    expect(stickerGrid(A4, 400, 400).perPage).toBe(0);
  });
});

describe('print size checks', () => {
  it('a 25-module code needs 20 mm', () => {
    expect(scanSizeCheck(25, 20)).toMatchObject({ ok: true, minMm: 20 });
    expect(scanSizeCheck(25, 19.5).ok).toBe(false);
    expect(scanSizeCheck(null, 100).ok).toBe(false);
  });

  it('measures the code inside the frame, not the whole sticker', () => {
    expect(qrSideMm('none', 50)).toBe(50);
    expect(qrSideMm('label_bottom', 50)).toBeCloseTo(44, 6);
    expect(templateQrMm('flyer', 'none', 0)).toBe(FLYER.panelWidth);
    expect(templateQrMm('stickers', 'badge', 40)).toBeCloseTo(qrSideMm('badge', 40), 9);
  });

  it('suggests the smallest sticker that still scans', () => {
    // 57 modules → (57 + 8) × 0.6 mm → 40 mm minimum.
    expect(smallestSafeSticker(57, 'none')).toBe(40);
    expect(smallestSafeSticker(57, 'label_bottom')).toBe(50);
    expect(smallestSafeSticker(177, 'label_bottom')).toBeNull();
  });

  it('table tent and flyer codes print large enough for any version-10 code', () => {
    const min = scanSizeCheck(57, 0).minMm;
    for (const id of FRAMES.map((f) => f.id)) {
      expect(templateQrMm('table_tent', id, 0)).toBeGreaterThanOrEqual(min);
      expect(templateQrMm('flyer', id, 0)).toBeGreaterThanOrEqual(min);
      const w = tentPanelWidthMm(id);
      expect(w * frameAspect(id)).toBeLessThanOrEqual(TENT.face.h - TENT.margin * 2 + 1e-9);
    }
  });
});

describe('wrapText', () => {
  const len = (s: string) => Array.from(s).length;

  it('wraps on spaces', () => {
    expect(wrapText('Манай кафены шинэ цэс', 12, len, 5)).toEqual(['Манай кафены', 'шинэ цэс']);
  });

  it('cuts a word longer than a line', () => {
    expect(wrapText('абвгдеёжзий', 4, len, 5)).toEqual(['абвг', 'деёж', 'зий']);
  });

  it('ends with an ellipsis when lines run out', () => {
    const lines = wrapText('нэг хоёр гурав дөрөв тав', 6, len, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    expect(len(lines[1])).toBeLessThanOrEqual(6);
  });

  it('returns nothing for blank text', () => {
    expect(wrapText('   ', 10, len, 3)).toEqual([]);
  });
});

describe('ids', () => {
  it('guards template and frame ids', () => {
    expect(isFrameId('badge')).toBe(true);
    expect(isFrameId('circle')).toBe(false);
    expect(isPrintTemplateId('flyer')).toBe(true);
    expect(isPrintTemplateId('poster')).toBe(false);
    expect(printFileSuffix('stickers')).toBe('naalt');
  });
});
