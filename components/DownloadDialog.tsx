import React, { useEffect, useId, useMemo, useState } from 'react';
import { Dialog } from './ui/Dialog';
import { useToast } from './ui/Toast';
import type { QrRow } from '../lib/apiTypes';
import {
  FRAMES,
  LABEL_MAX,
  PRINT_TEMPLATES,
  STICKER_SIZES_MM,
  frameLabel,
  scanSizeCheck,
  smallestSafeSticker,
  stickerSheet,
  templateQrMm,
  type FrameId,
  type PrintTemplateId,
} from '../lib/printLayout';
import { errorCorrectionFor } from '../shared/qr/payloads';
import { qrDataForRow, qrModuleCount } from '../lib/qrRender';

import { t, translated } from '../shared/i18n';
type Format = 'png' | 'svg' | 'pdf' | 'print';

const FORMATS: { id: Format; label: string; hint: string }[] = translated([
  { id: 'png', label: 'PNG зураг', hint: 'Вэб, мессеж, баримт бичигт. «Scan me» хүрээ нэмж болно.' },
  { id: 'svg', label: 'SVG', hint: 'Хэвлэлд. Хэдэн ч томруулсан ч тод.' },
  { id: 'pdf', label: 'PDF', hint: 'Шууд хэвлэхэд бэлэн хуудас.' },
  { id: 'print', label: 'Хэвлэх загвар', hint: 'Наалтын хуудас, ширээний карт, флаер.' },
]);

const SIZES = [512, 1024, 2048];

/** Loads the renderer on demand so qr-code-styling and jspdf stay out of the main bundle. */
export async function downloadQrLazy(row: QrRow, format: Exclude<Format, 'print'>, px?: number) {
  const mod = await import('../lib/qrRender');
  await mod.downloadQr(row, format, px);
}

/**
 * A small live picture of what will be saved: the code with its frame and
 * label, drawn with the same renderer as the download. Label typing is
 * debounced so the preview does not redraw on every key.
 */
function FilePreview({ row, frame, label, sheet }: { row: QrRow; frame: FrameId; label: string; sheet: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const text = frameLabel(label, row.style?.caption);

  useEffect(() => {
    const data = qrDataForRow(row);
    if (!data) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const mod = await import('../lib/printRender');
        const canvas = await mod.renderFramedCanvas(data, row.style, frame, text, 360);
        if (alive) {
          setSrc(canvas.toDataURL('image/png'));
          setFailed(false);
        }
      } catch {
        if (alive) setFailed(true);
      }
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [row, frame, text]);

  return (
    <figure className="m-0 flex flex-col items-center gap-2 rounded-xl bg-paper p-4">
      <div className="grid place-items-center w-[180px] min-h-[180px]">
        {src ? (
          <img src={src} alt={frame === 'none' ? t('Татах кодны урьдчилсан харагдац') : t('«{text}» бичигтэй хүрээтэй кодны урьдчилсан харагдац', { text })} className="max-w-full h-auto max-h-[240px] object-contain" />
        ) : failed ? (
          <span className="text-[13px] text-muted text-center">{t('Урьдчилж харуулж чадсангүй. Татахад нөлөөлөхгүй.')}</span>
        ) : (
          <span className="block w-[160px] h-[160px] rounded-lg bg-line/60 motion-safe:animate-pulse" aria-hidden="true" />
        )}
      </div>
      <figcaption className="text-[13px] text-muted">{sheet ? t('Хуудсан дээрх нэг код ингэж харагдана') : t('Урьдчилсан харагдац')}</figcaption>
    </figure>
  );
}

function mm(n: number): string {
  return t('{replace} мм', { replace: (Math.round(n * 10) / 10).toString().replace('.', ',') });
}

export function DownloadDialog({ row, onClose }: { row: QrRow | null; onClose: () => void }) {
  const toast = useToast();
  const [format, setFormat] = useState<Format>('png');
  const [px, setPx] = useState(1024);
  const [frame, setFrame] = useState<FrameId>('none');
  const [label, setLabel] = useState('');
  const [template, setTemplate] = useState<PrintTemplateId>('stickers');
  const [stickerMm, setStickerMm] = useState<number>(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = useId();

  const modules = useMemo(() => {
    if (!row) return null;
    const data = qrDataForRow(row);
    return data ? qrModuleCount(data, errorCorrectionFor(!!row.style?.logoSrc)) : null;
  }, [row]);

  const isPrint = format === 'print';
  const showFrame = format === 'png' || isPrint;
  const activeFrame: FrameId = showFrame ? frame : 'none';
  const sizeCheck = isPrint ? scanSizeCheck(modules, templateQrMm(template, activeFrame, stickerMm)) : null;
  const perSheet = isPrint && template === 'stickers' ? stickerSheet(stickerMm, activeFrame).perPage : 0;
  const safeSticker = isPrint && template === 'stickers' ? smallestSafeSticker(modules, activeFrame) : null;
  const defaultLabel = row ? frameLabel(null, row.style?.caption) : '';

  async function run() {
    if (!row) return;
    setBusy(true);
    setError(null);
    try {
      if (format === 'print') {
        const mod = await import('../lib/printRender');
        await mod.downloadPrint(row, { template, frame, label, stickerMm });
      } else if (format === 'png' && frame !== 'none') {
        const mod = await import('../lib/printRender');
        await mod.downloadFramedPng(row, frame, label, px);
      } else {
        await downloadQrLazy(row, format, format === 'png' ? px : undefined);
      }
      toast.success(t('«{title}» татагдлаа', { title: row.title }));
      onClose();
    } catch {
      setError(t('Файлыг үүсгэж чадсангүй. Дахин оролдоно уу.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      busy={busy}
      title={t('QR код татах')}
      description={row ? t('«{title}». Файлын төрөл, хүрээгээ сонгоно уу.', { title: row.title }) : undefined}
      footer={
        <>
          <button type="button" className="btn btn-s" onClick={onClose} disabled={busy}>{t('Болих')}</button>
          <button type="button" className="btn btn-p" onClick={run} disabled={busy} aria-busy={busy}>
            {busy ? t('Бэлтгэж байна…') : t('Татах')}
          </button>
        </>
      }
    >
      {row && <FilePreview row={row} frame={activeFrame} label={label} sheet={isPrint} />}

      <fieldset className="border-0 m-0 p-0 min-w-0">
        <legend className="lbl p-0">{t('Файлын төрөл')}</legend>
        <div className="grid gap-2">
          {FORMATS.map((f) => (
            <label key={f.id} className="opt">
              <input type="radio" name={name} value={f.id} checked={format === f.id} onChange={() => setFormat(f.id)} />
              <span className="opt-b flex-col !gap-0">
                <span className="font-semibold">{f.label}</span>
                <span className="text-[13px] text-muted">{f.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {isPrint && (
        <div>
          <label className="lbl" htmlFor={`${name}-tpl`}>{t('Загвар')}</label>
          <select id={`${name}-tpl`} className="in" value={template} onChange={(e) => setTemplate(e.target.value as PrintTemplateId)}>
            {PRINT_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <p className="hint">{PRINT_TEMPLATES.find((t) => t.id === template)?.hint}</p>
        </div>
      )}

      {isPrint && template === 'stickers' && (
        <div>
          <label className="lbl" htmlFor={`${name}-st`}>{t('Наалтын өргөн')}</label>
          <select id={`${name}-st`} className="in" value={stickerMm} onChange={(e) => setStickerMm(Number(e.target.value))}>
            {STICKER_SIZES_MM.map((s) => <option key={s} value={s}>{t('{s} мм', { s })}</option>)}
          </select>
          <p className="hint">{t('Нэг A4 хуудсанд {perSheet} наалт.', { perSheet })}</p>
        </div>
      )}

      {showFrame && (
        <div>
          <label className="lbl" htmlFor={`${name}-fr`}>{t('Хүрээ')}</label>
          <select id={`${name}-fr`} className="in" value={frame} onChange={(e) => setFrame(e.target.value as FrameId)}>
            {FRAMES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </div>
      )}

      {showFrame && frame !== 'none' && (
        <div>
          <label className="lbl" htmlFor={`${name}-lb`}>{t('Хүрээн дээрх бичиг')}</label>
          <input
            id={`${name}-lb`}
            className="in"
            value={label}
            maxLength={LABEL_MAX}
            placeholder={defaultLabel}
            onChange={(e) => setLabel(e.target.value)}
          />
          <p className="hint">{t('Хоосон үлдээвэл «{defaultLabel}» гэж бичнэ. {LABEL_MAX} тэмдэгт хүртэл.', { defaultLabel, LABEL_MAX })}</p>
        </div>
      )}

      {format === 'png' && (
        <div>
          <label className="lbl" htmlFor={`${name}-px`}>{frame !== 'none' ? t('Өргөн') : t('Хэмжээ')}</label>
          <select id={`${name}-px`} className="in" value={px} onChange={(e) => setPx(Number(e.target.value))}>
            {SIZES.map((s) => <option key={s} value={s}>{frame !== 'none' ? t('{s} пиксел', { s }) : t('{s} × {s} пиксел', { s })}</option>)}
          </select>
        </div>
      )}

      {sizeCheck && !sizeCheck.ok && (
        <p role="status" className="err m-0">
          {t('Код {mm} болж хэвлэгдэнэ. Найдвартай уншуулахад дор хаяж {mm2} хэрэгтэй.{v}', { mm: mm(sizeCheck.qrMm), mm2: mm(sizeCheck.minMm), v: template === 'stickers' && (safeSticker ? t(' {safeSticker} мм-ийн наалт сонгоно уу.', { safeSticker }) : t(' Илүү том загвар сонгоно уу.')) })}
        </p>
      )}
      {sizeCheck && sizeCheck.ok && <p className="hint m-0">{t('Код {mm} болж хэвлэгдэнэ. Хэвлэсний дараа 2–3 утсаар туршина уу.', { mm: mm(sizeCheck.qrMm) })}</p>}

      {error && <p role="alert" className="err m-0">{error}</p>}
    </Dialog>
  );
}
