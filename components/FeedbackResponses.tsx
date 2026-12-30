import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, mapError } from '../lib/api';
import type { FeedbackResponse, FeedbackSummary, QrRow } from '../lib/apiTypes';
import { RATING_LABELS } from '../shared/qr/feedback';
import { ConfirmDialog } from './ui/Dialog';
import { Spinner } from './ui/Spinner';
import { useToast } from './ui/Toast';
import { csvCell, downloadText, fmtDateTime, fmtNum } from './qrMeta';

import { t } from '../shared/i18n';
interface FeedbackData {
  summary: FeedbackSummary;
  responses: FeedbackResponse[];
}

const SHOWN = 30;

function stars(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

/** The owner's view of a feedback code: average, star counts, newest answers, CSV and delete. */
export function FeedbackResponses({ row }: { row: QrRow }) {
  const toast = useToast();
  const [data, setData] = useState<FeedbackData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [toDelete, setToDelete] = useState<FeedbackResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiFetch<FeedbackData>(`/api/qr-codes/${encodeURIComponent(row.id)}/feedback`));
    } catch (e) {
      setError(mapError(e));
    } finally {
      setLoading(false);
    }
  }, [row.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleteError(null);
    try {
      await apiFetch(`/api/qr-codes/${encodeURIComponent(row.id)}/feedback/${encodeURIComponent(toDelete.id)}`, { method: 'DELETE' });
      setToDelete(null);
      toast.success(t('Хариу устгагдлаа'));
      await load();
    } catch (e) {
      setDeleteError(mapError(e));
    }
  }

  function exportCsv() {
    if (!data) return;
    const head = [t('Хэзээ'), t('Үнэлгээ'), t('Сэтгэгдэл'), t('Холбоо барих')];
    const lines = data.responses.map((r) => [fmtDateTime(r.created_at, row.tz), r.rating, r.comment ?? '', r.contact ?? ''].map(csvCell).join(','));
    const safeName = row.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'qr';
    downloadText(`${safeName}-unelgee.csv`, `\uFEFF${[head.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`, 'text/csv;charset=utf-8');
  }

  if (!data && loading) return <div className="card p-6"><Spinner label={t('Үнэлгээ ачаалж байна…')} /></div>;
  if (!data) {
    return (
      <div role="alert" className="card px-6 py-10 flex flex-col items-center gap-3 text-center">
        <h2 className="text-xl font-bold m-0">{t('Үнэлгээг ачаалж чадсангүй')}</h2>
        {error && <p className="text-ink-2 m-0">{error}</p>}
        <button type="button" className="btn btn-p" onClick={() => void load()}>{t('Дахин оролдох')}</button>
      </div>
    );
  }

  const { summary, responses } = data;
  const max = Math.max(1, ...summary.distribution);
  const shown = showAll ? responses : responses.slice(0, SHOWN);

  return (
    <section className="card p-6 flex flex-col gap-5" aria-labelledby="fb-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="fb-h" className="text-xl font-bold m-0">{t('Санал, үнэлгээ')}</h2>
        <div className="flex gap-2">
          <button type="button" className="btn btn-s" onClick={() => void load()} disabled={loading}>{t('Шинэчлэх')}</button>
          <button type="button" className="btn btn-s" onClick={exportCsv} disabled={!responses.length}>{t('CSV татах')}</button>
        </div>
      </div>

      {summary.count === 0 ? (
        <p className="text-ink-2 m-0">{t('Одоогоор хариу ирээгүй байна. Кодыг уншуулсан хүн од дарж үнэлэхэд энд харагдана.')}</p>
      ) : (
        <div className="flex flex-wrap gap-8 items-center">
          <div className="flex flex-col">
            <span className="text-[40px] font-bold leading-none">{summary.average?.toFixed(1)}</span>
            <span className="text-sm text-ink-2 mt-1">{t('5-аас, {count} хариу', { count: summary.count })}</span>
          </div>
          <ul className="flex-[1_1_260px] m-0 p-0 list-none flex flex-col gap-1.5" aria-label={t('Одны тоогоор')}>
            {[5, 4, 3, 2, 1].map((n) => {
              const count = summary.distribution[n - 1];
              return (
                <li key={n} className="flex items-center gap-3 text-sm">
                  <span className="w-[104px] shrink-0">{t('{n} од, {toLowerCase}', { n, toLowerCase: RATING_LABELS[n - 1].toLowerCase() })}</span>
                  <span className="flex-1 h-2.5 rounded-full bg-paper overflow-hidden" aria-hidden="true">
                    <span className="block h-full bg-primary rounded-full" style={{ width: `${(count / max) * 100}%` }} />
                  </span>
                  <span className="w-10 text-right tabular-nums">{fmtNum(count)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {responses.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-bold m-0">{t('Сүүлийн хариунууд')}</h3>
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-line">
            {shown.map((r) => (
              <li key={r.id} className="py-3 flex gap-3 items-start">
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex flex-wrap gap-x-3 items-baseline">
                    <span className="text-primary-hover tracking-wide" aria-hidden="true">{stars(r.rating)}</span>
                    <span className="sr-only">{t('{rating} од, {v}.', { rating: r.rating, v: RATING_LABELS[r.rating - 1] })}</span>
                    <span className="text-sm text-ink-2">{fmtDateTime(r.created_at, row.tz)}</span>
                  </div>
                  {r.comment && <p className="m-0 whitespace-pre-line break-words">{r.comment}</p>}
                  {r.contact && <p className="m-0 text-sm text-ink-2 break-words">{t('Холбоо барих: {contact}', { contact: r.contact })}</p>}
                </div>
                <button type="button" className="btn btn-s" onClick={() => { setDeleteError(null); setToDelete(r); }} aria-label={t('{fmtDateTime}-ны хариуг устгах', { fmtDateTime: fmtDateTime(r.created_at, row.tz) })}>
                  {t('Устгах')}
                </button>
              </li>
            ))}
          </ul>
          {!showAll && responses.length > SHOWN && (
            <button type="button" className="btn btn-s self-start" onClick={() => setShowAll(true)}>
              {t('Бүгдийг харах ({length})', { length: responses.length })}
            </button>
          )}
          {summary.count > responses.length && (
            <p className="hint m-0">{t('Сүүлийн {length} хариуг харуулж, CSV-д оруулж байна. Дундаж үнэлгээ бүх {count} хариугаас бодогдсон.', { length: responses.length, count: summary.count })}</p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        title={t('Энэ хариуг устгах уу?')}
        description={t('Дундаж үнэлгээнээс хасагдана. Энэ үйлдлийг буцаах боломжгүй.')}
        confirmLabel={t('Устгах')}
        danger
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </section>
  );
}
