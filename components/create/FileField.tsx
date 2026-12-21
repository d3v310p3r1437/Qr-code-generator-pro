import React, { useEffect, useRef, useState } from 'react';
import { storageKeyName } from '../../shared/qr/payloads';
import { FILE_MAX_BYTES, FILE_MIME_BY_EXT } from './constants';
import { describedBy, ErrorText, useFieldCtx } from './Field';
import { detectMime, formatBytes, type FileState } from './helpers';
import { uploadPrivateFile, UploadError } from './upload';

const ACCEPT = Object.keys(FILE_MIME_BY_EXT).map((e) => `.${e}`).join(',');

export function FileField({
  uid,
  qrId,
  file,
  onChange,
  onBusy,
}: {
  uid: string;
  qrId: string;
  file: FileState | null;
  onChange: (f: FileState | null) => void;
  onBusy: (key: string, busy: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [current, setCurrent] = useState('');
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const { err } = useFieldCtx();
  const fieldError = err('f-file');

  useEffect(() => () => abortRef.current?.abort(), []);

  const start = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    const mime = detectMime(f.name, f.type, FILE_MIME_BY_EXT);
    if (!mime) {
      setError('Энэ төрлийн файлыг хүлээн авахгүй. PDF, Word, Excel, PowerPoint, зураг, бичлэг, MP3 эсвэл ZIP оруулна уу.');
      return;
    }
    if (f.size > FILE_MAX_BYTES) {
      setError(`Файл ${formatBytes(f.size)} байна. 10 MB-аас ихгүй файл оруулна уу.`);
      return;
    }
    if (f.size === 0) {
      setError('Файл хоосон байна.');
      return;
    }
    const path = `${uid}/${qrId}/${storageKeyName(f.name)}`;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setCurrent(f.name);
    setProgress(0);
    onBusy('file', true);
    try {
      await uploadPrivateFile(path, f, mime, setProgress, ctrl.signal);
      onChange({ fileName: f.name, size: f.size, path, mime });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') setError('Хуулахыг зогсоолоо.');
      else setError(e instanceof UploadError ? e.message : 'Файл хуулахад алдаа гарлаа. Дахин оролдоно уу.');
    } finally {
      setProgress(null);
      onBusy('file', false);
      abortRef.current = null;
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const busy = progress !== null;
  const pct = Math.round((progress ?? 0) * 100);

  return (
    <div>
      <div
        className={drag ? 'cq-drop cq-drop-on' : 'cq-drop'}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (!busy) start(e.dataTransfer.files?.[0]);
        }}
      >
        {file && !busy ? (
          <>
            <p style={{ fontWeight: 600 }}>{file.fileName}</p>
            <p className="hint" style={{ margin: 0 }}>
              {file.size ? `${formatBytes(file.size)}. ` : ''}Хуулагдсан. Уншуулсан хүнд 10 минутын хугацаатай холбоосоор нээгдэнэ.
            </p>
          </>
        ) : (
          <>
            <p style={{ fontWeight: 600 }}>Файлаа энд чирж оруулна уу</p>
            <p id="f-file-h" className="hint" style={{ margin: 0 }}>
              PDF, Word, Excel, PowerPoint, зураг, бичлэг, MP3, ZIP. 10 MB хүртэл. .exe, .html, .svg зэрэг файлыг хүлээн авахгүй.
            </p>
          </>
        )}
        {busy ? (
          <div style={{ width: '100%', maxWidth: 360, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="f-file-p" style={{ fontSize: 14 }}>
              «{current}» хуулж байна: {pct}%
            </label>
            <progress id="f-file-p" max={100} value={pct} style={{ width: '100%' }} />
            <button type="button" className="btn btn-s" onClick={() => abortRef.current?.abort()}>
              Зогсоох
            </button>
          </div>
        ) : (
          <button
            type="button"
            id="f-file"
            className="btn btn-s"
            onClick={() => inputRef.current?.click()}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={describedBy(!file && 'f-file-h', fieldError && 'f-file-e')}
          >
            {file ? 'Файл солих' : 'Файл сонгох'}
          </button>
        )}
        <input ref={inputRef} type="file" accept={ACCEPT} hidden onChange={(e) => start(e.target.files?.[0])} />
      </div>
      {error && (
        <p role="alert" className="err">
          {error}
        </p>
      )}
      <ErrorText id="f-file" error={fieldError} />
    </div>
  );
}
