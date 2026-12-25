import React, { useEffect, useRef, useState } from 'react';
import { SEQ_IMAGE_SIDE, SEQ_LIMITS } from '../../shared/qr/imageSequence';
import { apiFetch } from '../../lib/api';
import { ErrorText, TextArea, TextField, TileGroup, useFieldCtx } from './Field';
import { detectMime, formatBytes } from './helpers';
import type { SeqItem, SequenceState } from './imageSequenceState';
import { shrinkImage, uploadPrivateFile, UploadError } from './upload';
import { BusyMark } from '../ui/Spinner';

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};
const ACCEPT = Object.keys(MIME_BY_EXT).map((e) => `.${e}`).join(',');

interface OwnImages {
  images: { id: string; url: string | null; count: number }[];
}

export function ImageSequenceEditor({
  uid,
  qrId,
  value,
  onChange,
  onBusy,
  scanLimit,
}: {
  uid: string;
  qrId: string;
  value: SequenceState;
  onChange: (fn: (s: SequenceState) => SequenceState) => void;
  onBusy: (key: string, busy: boolean) => void;
  /** The scan limit typed in the protection step, '' when empty. */
  scanLimit: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const { err } = useFieldCtx();
  const set = (patch: Partial<SequenceState>) => onChange((s) => ({ ...s, ...patch }));
  const count = value.images.length;

  // Editing: saved pictures have no local preview, so ask the API for short-lived links.
  const needPreviews = value.images.some((i) => !i.preview);
  useEffect(() => {
    if (!needPreviews) return;
    let off = false;
    apiFetch<OwnImages>(`/api/qr-codes/${encodeURIComponent(qrId)}/images`)
      .then((data) => {
        if (off) return;
        const urls = new Map(data.images.map((i) => [i.id, i.url]));
        onChange((s) => ({ ...s, images: s.images.map((i) => (i.preview || !urls.get(i.id) ? i : { ...i, preview: urls.get(i.id) ?? undefined })) }));
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrId, needPreviews]);

  const add = async (list: FileList | File[] | null | undefined) => {
    const files = Array.from(list ?? []);
    if (!files.length || busy) return;
    setError('');
    const room = SEQ_LIMITS.images - count;
    if (room <= 0) {
      setError(`Нэг QR-д ${SEQ_LIMITS.images} хүртэл зураг оруулна.`);
      return;
    }
    const take = files.slice(0, room);
    const problems: string[] = [];
    if (files.length > room) problems.push(`${files.length - room} зургийг хязгаараас (${SEQ_LIMITS.images}) хэтэрсэн тул алгаслаа.`);
    setBusy(true);
    onBusy('sequence', true);
    try {
      for (let i = 0; i < take.length; i++) {
        const f = take[i];
        setStatus(`${i + 1}/${take.length}: «${f.name}» хуулж байна`);
        const mime = detectMime(f.name, f.type, MIME_BY_EXT);
        if (!mime) {
          problems.push(`«${f.name}»: зөвхөн PNG, JPG, WEBP, GIF зураг оруулна.`);
          continue;
        }
        // Photos are shrunk to a phone-friendly WebP; GIFs keep their animation.
        const small = mime === 'image/gif' ? null : await shrinkImage(f, SEQ_IMAGE_SIDE);
        const body: Blob = small ? small.body : f;
        const type = small ? small.mime : mime;
        if (body.size > SEQ_LIMITS.bytes) {
          problems.push(`«${f.name}»: ${formatBytes(body.size)} байна, 10 MB-аас ихгүй зураг оруулна уу.`);
          continue;
        }
        const id = crypto.randomUUID();
        const ext = type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : type === 'image/gif' ? 'gif' : 'jpg';
        const path = `${uid}/${qrId}/seq-${id}.${ext}`;
        try {
          await uploadPrivateFile(path, body, type, () => undefined);
        } catch (e) {
          problems.push(`«${f.name}»: ${e instanceof UploadError ? e.message : 'хуулахад алдаа гарлаа.'}`);
          continue;
        }
        const item: SeqItem = { id, path, name: f.name.slice(0, SEQ_LIMITS.name), mime: type, size: body.size, preview: URL.createObjectURL(body) };
        onChange((s) => ({ ...s, images: [...s.images, item] }));
      }
    } finally {
      setBusy(false);
      setStatus('');
      onBusy('sequence', false);
      if (inputRef.current) inputRef.current.value = '';
    }
    if (problems.length) setError(problems.join(' '));
  };

  const move = (index: number, by: -1 | 1) =>
    onChange((s) => {
      const images = [...s.images];
      const j = index + by;
      if (j < 0 || j >= images.length) return s;
      [images[index], images[j]] = [images[j], images[index]];
      return { ...s, images };
    });
  const remove = (id: string) => onChange((s) => ({ ...s, images: s.images.filter((i) => i.id !== id) }));

  const limit = Number(scanLimit);
  const hasLimit = scanLimit.trim() !== '' && Number.isInteger(limit) && limit > 0;
  let rule: string;
  if (!count) rule = 'Зураг оруулсны дараа уншилт бүрт аль нь гарахыг энд харуулна.';
  else if (!value.repeat) {
    rule = hasLimit
      ? limit > count
        ? `Давхардахгүй горимд уншилтын хязгаар (${limit}) зургийн тооноос (${count}) их байж болохгүй. Хязгаарыг багасгах эсвэл «Давхардаж болно»-г сонгоно уу.`
        : `Эхний ${limit} уншилтад өөр өөр зураг гарч, дараа нь код хаагдана.`
      : `Уншилтын хязгаар хоосон тул ${count} зураг тус бүр нэг удаа гараад код хаагдана.`;
  } else {
    rule = hasLimit
      ? `${limit} уншилтад ${count} зураг ээлжлэн гарна: зураг бүр ${Math.floor(limit / count)}${limit % count ? `-${Math.ceil(limit / count)}` : ''} удаа.`
      : `${count} зураг ээлжлэн, хязгааргүй гарна. Бүх зураг гарахаас өмнө аль нэг нь давтагдахгүй.`;
  }
  const ruleBad = !value.repeat && hasLimit && limit > count;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
          add(e.dataTransfer.files);
        }}
      >
        <p style={{ fontWeight: 600 }}>Зургуудаа энд чирж оруулна уу</p>
        <p id="sq-images-h" className="hint" style={{ margin: 0 }}>
          PNG, JPG, WEBP, GIF. {SEQ_LIMITS.images} хүртэл зураг. Утсанд хурдан нээгдэхээр автоматаар жижигрүүлнэ. Зураг хаана ч нийтэд харагдахгүй, зөвхөн уншуулсан хүнд нэг нь гарна.
        </p>
        {busy ? (
          <p role="status" className="inline-flex items-center gap-2" style={{ margin: 0, fontSize: 14 }}>
            <BusyMark />
            {status}
          </p>
        ) : (
          <button
            type="button"
            id="sq-images"
            className="btn btn-s"
            onClick={() => inputRef.current?.click()}
            disabled={count >= SEQ_LIMITS.images}
            aria-invalid={err('sq-images') ? true : undefined}
            aria-describedby="sq-images-h"
          >
            Зураг нэмэх
          </button>
        )}
        <input ref={inputRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => add(e.target.files)} />
      </div>
      {error && (
        <p role="alert" className="err">
          {error}
        </p>
      )}
      <ErrorText id="sq-images" error={err('sq-images')} />

      {count > 0 && (
        <ol aria-label="Зургууд" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
          {value.images.map((img, i) => (
            <li key={img.id} className="card" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ aspectRatio: '1 / 1', borderRadius: 8, overflow: 'hidden', background: 'var(--color-hover)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {img.preview ? (
                  <img src={img.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <span className="hint">{i + 1}</span>
                )}
              </div>
              <p style={{ margin: 0, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={img.name}>
                {i + 1}. {img.name}
              </p>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn btn-s" style={{ flex: 1, minHeight: 36, padding: 0 }} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${i + 1}-р зургийг өмнө нь`}>
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn-s"
                  style={{ flex: 1, minHeight: 36, padding: 0 }}
                  onClick={() => move(i, 1)}
                  disabled={i === count - 1}
                  aria-label={`${i + 1}-р зургийг дараа нь`}
                >
                  ↓
                </button>
                <button type="button" className="btn btn-s" style={{ flex: 1, minHeight: 36, padding: 0 }} onClick={() => remove(img.id)} aria-label={`${i + 1}-р зургийг хасах`}>
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <TileGroup<'no' | 'yes'>
        legend="Зураг давтагдах уу?"
        name="sq-repeat"
        columns={2}
        value={value.repeat ? 'yes' : 'no'}
        onChange={(v) => set({ repeat: v === 'yes' })}
        options={[
          { id: 'no', label: 'Давхардахгүй', desc: 'Зураг бүр нэг л удаа гарна' },
          { id: 'yes', label: 'Давхардаж болно', desc: 'Бүгд гарсны дараа дахин эхэлнэ' },
        ]}
      />
      <TileGroup<'shuffle' | 'sequence'>
        legend="Ямар дарааллаар гарах вэ?"
        name="sq-order"
        columns={2}
        value={value.order}
        onChange={(order) => set({ order })}
        options={[
          { id: 'shuffle', label: 'Холимог', desc: 'Аль зураг гарахыг таах боломжгүй' },
          { id: 'sequence', label: 'Дарааллаар', desc: 'Дээрх жагсаалтын дарааллаар' },
        ]}
      />
      <p role="status" className={ruleBad ? 'err' : 'hint'} style={{ margin: 0 }}>
        {rule} Уншилтын хязгаарыг доорх «Хамгаалалт ба хугацаа» хэсэгт тохируулна.
      </p>

      <TextField
        id="sq-heading"
        label="Гарчиг (заавал биш)"
        placeholder="Жишээ нь: Таны азын зураг"
        maxLength={SEQ_LIMITS.heading}
        value={value.heading}
        onChange={(heading) => set({ heading })}
        hint="Зургийн дээр харагдана. Хоосон бол QR-ын нэр гарна."
      />
      <TextArea
        id="sq-caption"
        label="Тайлбар (заавал биш)"
        rows={2}
        maxLength={SEQ_LIMITS.caption}
        value={value.caption}
        onChange={(caption) => set({ caption })}
        hint="Зургийн доор бүх уншуулсан хүнд ижил харагдана."
      />
    </div>
  );
}
