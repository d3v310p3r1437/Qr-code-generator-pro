import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, mapError } from '../lib/api';
import type { QrRow } from '../lib/apiTypes';
import { Spinner } from './ui/Spinner';

import { t } from '../shared/i18n';
interface SequenceImagesData {
  images: { id: string; name: string; mime: string; size: number | null; url: string | null; count: number }[];
  last: string | null;
  repeat: boolean;
  order: 'shuffle' | 'sequence';
}

/** The owner's view of an image sequence: each picture and how many times it was shown. */
export function SequenceImages({ row }: { row: QrRow }) {
  const [data, setData] = useState<SequenceImagesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiFetch<SequenceImagesData>(`/api/qr-codes/${encodeURIComponent(row.id)}/images`));
    } catch (e) {
      setError(mapError(e));
    } finally {
      setLoading(false);
    }
  }, [row.id]);

  useEffect(() => {
    load();
  }, [load, row.scan_count]);

  const total = data ? data.images.reduce((n, i) => n + i.count, 0) : 0;
  const left = data && !data.repeat ? data.images.filter((i) => i.count === 0).length : null;

  return (
    <section className="card p-6 flex flex-col gap-4" aria-labelledby="seq-h">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="seq-h" className="text-xl font-bold m-0">{t('Зургууд')}</h2>
        {data && (
          <p className="text-sm text-ink-2 m-0">
            {t('{v}, {v2}. Нийт {total} удаа гарсан{v3}.', { v: data.order === 'sequence' ? t('Дарааллаар') : t('Холимог'), v2: data.repeat ? t('давхардаж болно') : t('давхардахгүй'), total, v3: left !== null ? t(', {left} зураг хараахан гараагүй', { left }) : '' })}
          </p>
        )}
      </div>
      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <p role="alert" className="err m-0">
          {error}{' '}
          <button type="button" className="btn btn-s" onClick={load}>
            {t('Дахин оролдох')}
          </button>
        </p>
      ) : data ? (
        <ol className="m-0 p-0 list-none grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
          {data.images.map((img, i) => {
            const share = total ? Math.round((img.count / total) * 100) : 0;
            return (
              <li key={img.id} className="flex flex-col gap-1">
                <div className="rounded-lg border border-line overflow-hidden bg-white" style={{ aspectRatio: '1 / 1' }}>
                  {img.url ? <img src={img.url} alt="" className="w-full h-full" style={{ objectFit: 'cover' }} /> : null}
                </div>
                <p className="m-0 text-sm truncate" title={img.name}>
                  {i + 1}. {img.name}
                </p>
                <p className="m-0 text-sm text-ink-2">
                  {t('{count} удаа{v}{v2}', { count: img.count, v: total ? ` (${share}%)` : '', v2: data.last === img.id ? t(', сүүлд гарсан') : '' })}
                </p>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
