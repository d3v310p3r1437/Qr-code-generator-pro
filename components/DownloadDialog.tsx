import React, { useId, useState } from 'react';
import { Dialog } from './ui/Dialog';
import { useToast } from './ui/Toast';
import type { QrRow } from '../lib/apiTypes';

type Format = 'png' | 'svg' | 'pdf';

const FORMATS: { id: Format; label: string; hint: string }[] = [
  { id: 'png', label: 'PNG зураг', hint: 'Вэб, мессеж, баримт бичигт.' },
  { id: 'svg', label: 'SVG', hint: 'Хэвлэлд. Хэдэн ч томруулсан ч тод.' },
  { id: 'pdf', label: 'PDF', hint: 'Шууд хэвлэхэд бэлэн хуудас.' },
];

const SIZES = [512, 1024, 2048];

/** Runs downloadQr from lib/qrRender, loaded on demand so qr-code-styling and jspdf stay out of the main bundle. */
export async function downloadQrLazy(row: QrRow, format: Format, px?: number) {
  const mod = await import('../lib/qrRender');
  await mod.downloadQr(row, format, px);
}

export function DownloadDialog({ row, onClose }: { row: QrRow | null; onClose: () => void }) {
  const toast = useToast();
  const [format, setFormat] = useState<Format>('png');
  const [px, setPx] = useState(1024);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = useId();

  async function run() {
    if (!row) return;
    setBusy(true);
    setError(null);
    try {
      await downloadQrLazy(row, format, format === 'png' ? px : undefined);
      toast.success(`«${row.title}» татагдлаа`);
      onClose();
    } catch {
      setError('Файлыг үүсгэж чадсангүй. Дахин оролдоно уу.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      busy={busy}
      title={row ? `«${row.title}»-ыг татах` : ''}
      description="Файлын төрлөө сонгоно уу."
      footer={
        <>
          <button type="button" className="btn btn-s" onClick={onClose} disabled={busy}>Болих</button>
          <button type="button" className="btn btn-p" onClick={run} disabled={busy} aria-busy={busy}>
            {busy ? 'Бэлтгэж байна…' : 'Татах'}
          </button>
        </>
      }
    >
      <fieldset className="border-0 m-0 p-0 min-w-0">
        <legend className="lbl p-0">Файлын төрөл</legend>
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
      {format === 'png' && (
        <div>
          <label className="lbl" htmlFor={`${name}-px`}>Хэмжээ</label>
          <select id={`${name}-px`} className="in" value={px} onChange={(e) => setPx(Number(e.target.value))}>
            {SIZES.map((s) => <option key={s} value={s}>{s} × {s} пиксел</option>)}
          </select>
        </div>
      )}
      {error && <p role="alert" className="err m-0">{error}</p>}
    </Dialog>
  );
}
