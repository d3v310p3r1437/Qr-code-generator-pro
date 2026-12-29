import React, { useRef, useState } from 'react';
import type { Me } from '../../lib/apiTypes';
import { BULK_MAX_BYTES, BULK_MAX_ROWS } from './constants';
import { describedBy, ErrorText, useFieldCtx } from './Field';
import { bulkTemplateRows, fileExt, formatBytes, parseBulkRows, type BulkItem } from './helpers';
import { BusyMark } from '../ui/Spinner';

export interface BulkState {
  fileName: string;
  items: BulkItem[];
  rowErrors: { row: number; message: string }[];
  fatal: string | null;
  loading: boolean;
}

export const EMPTY_BULK: BulkState = { fileName: '', items: [], rowErrors: [], fatal: null, loading: false };

export function BulkForm({
  type,
  bulk,
  setBulk,
  me,
}: {
  type: 'vcard_bulk' | 'phone_bulk';
  bulk: BulkState;
  setBulk: React.Dispatch<React.SetStateAction<BulkState>>;
  me: Me;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const tokenRef = useRef(0);
  const [tplBusy, setTplBusy] = useState(false);
  const [tplError, setTplError] = useState('');
  const { err } = useFieldCtx();
  const fieldError = err('f-bulk');

  const downloadTemplate = async () => {
    setTplBusy(true);
    setTplError('');
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      const [head, example] = bulkTemplateRows(type);
      const rows = [head.map((value) => ({ value, fontWeight: 'bold' as const })), example.map((value) => ({ value, type: String }))];
      await writeXlsxFile(rows, { columns: head.map(() => ({ width: 24 })), sheet: 'QR' }).toFile(type === 'vcard_bulk' ? 'nereer-huudas-zagvar.xlsx' : 'utas-zagvar.xlsx');
    } catch {
      setTplError('Загвар татахад алдаа гарлаа. Дахин оролдоно уу.');
    } finally {
      setTplBusy(false);
    }
  };

  const load = async (file: File | undefined) => {
    if (!file) return;
    const token = ++tokenRef.current;
    const fail = (fatal: string) => setBulk({ ...EMPTY_BULK, fileName: file.name, fatal });
    if (fileExt(file.name) !== 'xlsx') return fail('Зөвхөн .xlsx файл оруулна уу. Excel-ээс «Excel Workbook (.xlsx)» гэж хадгална уу.');
    if (file.size > BULK_MAX_BYTES) return fail(`Файл ${formatBytes(file.size)} байна. 2 MB-аас ихгүй файл оруулна уу.`);
    setBulk({ ...EMPTY_BULK, fileName: file.name, loading: true });
    try {
      const { readSheet } = await import('read-excel-file/browser');
      const rows = await readSheet(file);
      if (token !== tokenRef.current) return; // cancelled or replaced
      const parsed = parseBulkRows(type, rows as unknown[][]);
      setBulk({ fileName: file.name, items: parsed.items, rowErrors: parsed.rowErrors, fatal: parsed.fatal, loading: false });
    } catch {
      if (token !== tokenRef.current) return;
      fail('Excel файлыг уншиж чадсангүй. Файл эвдэрсэн эсвэл .xlsx биш байж магадгүй.');
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const cancel = () => {
    tokenRef.current++;
    setBulk(EMPTY_BULK);
  };

  const remaining = Math.max(0, me.qr_limit - me.qr_count);
  const ok = !bulk.loading && !bulk.fatal && bulk.items.length > 0;

  return (
    <div>
      <ol className="cq-steps">
        <li>
          <p style={{ fontWeight: 600 }}>Excel загвар татаж аваад бөглөнө үү</p>
          <p className="hint" style={{ margin: '2px 0 8px' }}>
            Нэг файлд {BULK_MAX_ROWS} хүртэл мөр. Баганын нэрийг өөрчлөхгүй байна уу.
            {type === 'vcard_bulk' ? ' «Нэр» багана заавал бөглөгдөнө.' : ' «Утасны дугаар» багана заавал бөглөгдөнө.'}
          </p>
          <button type="button" className="btn btn-s" onClick={downloadTemplate} disabled={tplBusy}>
            {tplBusy && <BusyMark />}
            {tplBusy ? 'Бэлтгэж байна…' : 'Excel загвар татах'}
          </button>
          {tplError && (
            <p role="alert" className="err">
              {tplError}
            </p>
          )}
        </li>
        <li>
          <p style={{ fontWeight: 600 }}>Бөглөсөн файлаа оруулна уу</p>
          <div className="cq-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              id="f-bulk"
              className="btn btn-s"
              onClick={() => inputRef.current?.click()}
              disabled={bulk.loading}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={describedBy('f-bulk-h', fieldError && 'f-bulk-e')}
            >
              {bulk.fileName ? 'Өөр файл сонгох (.xlsx)' : 'Файл сонгох (.xlsx)'}
            </button>
            {(bulk.loading || bulk.fileName) && (
              <button type="button" className="btn btn-s" onClick={cancel}>
                {bulk.loading ? 'Цуцлах' : 'Файлыг хасах'}
              </button>
            )}
          </div>
          <p id="f-bulk-h" className="hint">
            .xlsx, 2 MB хүртэл.{bulk.fileName ? ` Сонгосон: ${bulk.fileName}` : ''}
          </p>
          <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => load(e.target.files?.[0])} />
          <ErrorText id="f-bulk" error={fieldError} />
          <div role="status" aria-live="polite" style={{ marginTop: 8 }}>
            {bulk.loading && (
              <p className="inline-flex items-center gap-2">
                <BusyMark />
                Файлыг уншиж байна…
              </p>
            )}
            {bulk.fatal && <p className="cq-alert cq-alert-danger">{bulk.fatal}</p>}
            {ok && (
              <p style={{ color: bulk.rowErrors.length ? 'var(--color-warning)' : 'var(--color-success)', fontWeight: 600 }}>
                {bulk.items.length} мөр уншигдлаа.{' '}
                {bulk.rowErrors.length ? `${bulk.rowErrors.length} мөрт алдаа байна. Алдаатай мөрийг алгасна.` : 'Алдаатай мөр алга.'}
              </p>
            )}
            {!bulk.loading && !bulk.fatal && bulk.fileName && bulk.items.length === 0 && bulk.rowErrors.length > 0 && (
              <p className="cq-alert cq-alert-danger">Зөв мөр олдсонгүй. Доорх алдааг засаад файлаа дахин оруулна уу.</p>
            )}
          </div>
          {bulk.rowErrors.length > 0 && (
            <details style={{ marginTop: 8 }} open={bulk.rowErrors.length <= 5}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 44, display: 'flex', alignItems: 'center' }}>Алдаатай мөрүүд ({bulk.rowErrors.length})</summary>
              <ul style={{ margin: '4px 0 0', paddingLeft: 20, fontSize: 14 }}>
                {bulk.rowErrors.slice(0, 100).map((e) => (
                  <li key={e.row}>
                    {e.row}-р мөр: {e.message}
                  </li>
                ))}
                {bulk.rowErrors.length > 100 && <li>…бас {bulk.rowErrors.length - 100} мөр.</li>}
              </ul>
            </details>
          )}
          {ok && type === 'vcard_bulk' && me.qr_limit > 0 && bulk.items.length > remaining && (
            <p className="cq-alert cq-alert-warn" style={{ marginTop: 8 }}>
              Танд {remaining} QR үүсгэх эрх үлдсэн байна. {bulk.items.length} мөрийг бүгдийг нь үүсгэх боломжгүй. Мөрийг цөөлөх эсвэл «Миний багц» хэсгээс багцаа ахиулна уу.
            </p>
          )}
        </li>
      </ol>
    </div>
  );
}
