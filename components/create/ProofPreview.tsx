import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DownloadFormat } from '../../lib/qrRender';
import type { ScanCheck } from '../../shared/qr/payloads';
import { CHECK_ICONS } from './constants';
import { TileGroup } from './Field';
import { BusyMark } from '../ui/Spinner';

import { t, translated } from '../../shared/i18n';
export const STATUS = translated([
  { l: 'Уншигдахад бэлэн', cls: 'cq-pill-ok', i: CHECK_ICONS.ok },
  { l: 'Анхаарах зүйл байна', cls: 'cq-pill-warn', i: CHECK_ICONS.warn },
  { l: 'Засах шаардлагатай', cls: 'cq-pill-bad', i: CHECK_ICONS.bad },
] as const);

export const INCOMPLETE = translated({ l: 'Мэдээллээ бөглөнө үү', cls: 'cq-pill-warn', i: CHECK_ICONS.warn } as const);

export type StatusInfo = { l: string; cls: string; i: string };

const CHECK_META = translated([
  { color: 'var(--color-success)', sr: 'Хэвийн', icon: CHECK_ICONS.ok },
  { color: 'var(--color-warning)', sr: 'Анхааруулга', icon: CHECK_ICONS.warn },
  { color: 'var(--color-danger)', sr: 'Алдаа', icon: CHECK_ICONS.bad },
]);

export interface SummaryItem {
  id: string;
  message: string;
}

export interface ProofPreviewProps {
  preview: React.ReactNode;
  caption: string;
  showQuiet: boolean;
  setShowQuiet: (v: boolean) => void;
  status: StatusInfo;
  payloadShown: string;
  payloadNote: string;
  checks: ScanCheck[];
  minCm: number | null;
  format: DownloadFormat;
  setFormat: (f: DownloadFormat) => void;
  px: number;
  setPx: (n: number) => void;
  /** Before save */
  phase: 'editing' | 'saving' | 'saved';
  summary: SummaryItem[] | null;
  apiError: string;
  onSave: () => void;
  saveLabel: string;
  saveDisabled: boolean;
  saveHint: string;
  onDownload: () => void;
  dlLabel: string;
  dlDisabled: boolean;
  dlHint: string;
  dlBusy: boolean;
  dlError: string;
  /** Static edit: the printed code changes. */
  staticEditWarning: boolean;
  /** Progress of image / bulk work */
  progress: { label: string; done: number; total: number; onCancel?: () => void } | null;
  /** After save */
  saved: {
    heading: string;
    note: string;
    detailHref?: string;
    detailLabel?: string;
    listHref: string;
    onAnother?: () => void;
    anotherLabel?: string;
    imageError?: string;
    onRetryImage?: () => void;
    extra?: React.ReactNode;
    /** Dynamic codes: the short link shown in a copy box. */
    link?: string;
    onCopyLink?: () => void;
    /** Opens the full download dialog (frames, print templates). */
    onMoreFormats?: () => void;
  } | null;
}

export function ProofPreview(p: ProofPreviewProps) {
  const savedRef = useRef<HTMLDivElement>(null);
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    if (p.phase === 'saved') savedRef.current?.focus();
  }, [p.phase]);

  // Announce only when the overall verdict changes, not on every keystroke.
  useEffect(() => {
    setAnnounce(t('Урьдчилан харах: {l}.', { l: p.status.l }));
  }, [p.status.l]);

  const isPng = p.format === 'png';

  return (
    <aside className="cq-aside" aria-labelledby="pv-h">
      <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 id="pv-h" tabIndex={-1} style={{ fontSize: 18, fontWeight: 700 }}>
            {t('Урьдчилан харах')}
          </h2>
          <span className={`cq-pill ${p.status.cls}`}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={p.status.i} />
            </svg>
            {p.status.l}
          </span>
        </div>
        <p className="cq-sr" role="status" aria-live="polite">
          {announce}
        </p>
        <figure className="cq-figure">
          <span aria-hidden="true" className="cq-crop cq-crop-tl" />
          <span aria-hidden="true" className="cq-crop cq-crop-tr" />
          <span aria-hidden="true" className="cq-crop cq-crop-bl" />
          <span aria-hidden="true" className="cq-crop cq-crop-br" />
          {p.preview}
          {p.caption && <figcaption style={{ fontWeight: 600, textAlign: 'center' }}>{p.caption}</figcaption>}
        </figure>
        <label className="cq-check" style={{ fontSize: 14, marginTop: -8 }}>
          <input type="checkbox" checked={p.showQuiet} onChange={(e) => p.setShowQuiet(e.target.checked)} />
          <span>{t('Цагаан хүрээний хилийг тасархай шугамаар харуулах')}</span>
        </label>

        <div>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-ink-2)' }}>{t('Кодод бичигдэх мэдээлэл')}</p>
          <p className="cq-payload">{p.payloadShown}</p>
          <p className="hint">{p.payloadNote}</p>
        </div>

        <div>
          <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{t('Уншигдах эсэх шалгалт')}</h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {p.checks.map((c, i) => {
              const m = CHECK_META[c.level];
              return (
                <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, lineHeight: 1.45 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={m.color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', marginTop: 1 }}>
                    <path d={m.icon} />
                  </svg>
                  <span>
                    <span className="cq-sr">{m.sr}: </span>
                    {c.text}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <TileGroup<DownloadFormat>
          legend={t('Татах формат')}
          legendClass="cq-legend-lg"
          name="fmt"
          value={p.format}
          onChange={p.setFormat}
          options={[
            { id: 'png', label: 'PNG', desc: t('Вэб, оффис') },
            { id: 'svg', label: 'SVG', desc: t('Дизайнер, том хэвлэл') },
            { id: 'pdf', label: 'PDF', desc: t('Хэвлэхэд бэлэн') },
          ]}
        />
        {isPng && (
          <div style={{ marginTop: -6 }}>
            <label className="lbl" htmlFor="f-px">
              {t('Зургийн хэмжээ')}
            </label>
            <select id="f-px" className="in" value={p.px} onChange={(e) => p.setPx(Number(e.target.value))}>
              <option value={512}>{t('512 px: дэлгэц, имэйл')}</option>
              <option value={1024}>{t('1024 px: A5 хүртэл хэвлэл')}</option>
              <option value={2048}>{t('2048 px: том хэвлэл, баннер')}</option>
            </select>
          </div>
        )}
        {p.minCm !== null && (
          <p className="hint" style={{ marginTop: -8 }}>
            {t('Хэвлэхдээ {replace} см-ээс багагүй хэмжээтэй хэвлэнэ үү.', { replace: String(p.minCm).replace('.', ',') })}
          </p>
        )}

        {p.progress && (
          <div className="cq-panel" style={{ gap: 8 }}>
            <label htmlFor="cq-progress" style={{ fontSize: 14, fontWeight: 600 }}>
              {p.progress.label} {p.progress.done} / {p.progress.total}
            </label>
            <progress id="cq-progress" max={Math.max(1, p.progress.total)} value={p.progress.done} style={{ width: '100%' }} />
            {p.progress.onCancel && (
              <button type="button" className="btn btn-s" onClick={p.progress.onCancel}>
                {t('Зогсоох')}
              </button>
            )}
          </div>
        )}

        {p.phase !== 'saved' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {p.staticEditWarning && (
              <p className="cq-alert cq-alert-warn">
                {t('Хадгалахад шинэ QR зураг үүснэ. Өмнө нь хэвлэсэн, тараасан код хуучин мэдээллээ харуулсаар байх тул шинэ кодыг дахин хэвлэнэ үү.')}
              </p>
            )}
            {p.summary && p.summary.length > 0 && (
              <div role="alert" className="cq-alert cq-alert-danger" id="cq-summary">
                <p>{t('Хадгалахын өмнө дараах зүйлийг засна уу:')}</p>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {p.summary.map((s, i) => (
                    <li key={`${s.id}-${i}`}>
                      <a
                        href={`#${s.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          const el = document.getElementById(s.id);
                          el?.focus();
                          el?.scrollIntoView({ block: 'center' });
                        }}
                        style={{ color: 'inherit' }}
                      >
                        {s.message}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {p.apiError && (
              <p role="alert" className="cq-alert cq-alert-danger">
                {p.apiError}
              </p>
            )}
            <button type="button" className="btn btn-p" onClick={p.onSave} disabled={p.saveDisabled} aria-describedby={p.saveHint ? 'save-h' : undefined} style={{ width: '100%' }}>
              {p.phase === 'saving' && <BusyMark />}
              {p.saveLabel}
            </button>
            {p.saveHint && (
              <p id="save-h" className="hint" style={{ margin: 0 }}>
                {p.saveHint}
              </p>
            )}
            <button type="button" className="btn btn-s" onClick={p.onDownload} disabled={p.dlDisabled || p.dlBusy} aria-describedby="dl-h" style={{ width: '100%' }}>
              {p.dlBusy && <BusyMark />}
              {p.dlBusy ? t('Бэлтгэж байна…') : p.dlLabel}
            </button>
            <p id="dl-h" className="hint" style={{ margin: 0 }}>
              {p.dlHint}
            </p>
            {p.dlError && (
              <p role="alert" className="err" style={{ margin: 0 }}>
                {p.dlError}
              </p>
            )}
          </div>
        )}

        {p.phase === 'saved' && p.saved && (
          <div ref={savedRef} tabIndex={-1} role="status" className="cq-saved">
            <p style={{ fontWeight: 700, color: 'var(--color-success)' }}>{p.saved.heading}</p>
            <p style={{ fontSize: 14 }}>{p.saved.note}</p>
            {p.saved.link && (
              <div className="cq-linkbox">
                <span className="sr-only">{t('Богино холбоос:')}{' '}</span>
                <code className="cq-linkbox-url">{p.saved.link.replace(/^https?:\/\//, '')}</code>
                {p.saved.onCopyLink && (
                  <button type="button" className="btn btn-s" onClick={p.saved.onCopyLink}>
                    {t('Хуулах')}
                  </button>
                )}
              </div>
            )}
            {p.saved.extra}
            {p.saved.imageError && (
              <div role="alert" className="cq-alert cq-alert-danger" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <p>{p.saved.imageError}</p>
                {p.saved.onRetryImage && (
                  <button type="button" className="btn btn-s" onClick={p.saved.onRetryImage}>
                    {t('Зургийг дахин хадгалах')}
                  </button>
                )}
              </div>
            )}
            <button type="button" className="btn btn-p" onClick={p.onDownload} disabled={p.dlBusy || p.dlDisabled}>
              {p.dlBusy && <BusyMark />}
              {p.dlBusy ? t('Бэлтгэж байна…') : p.dlLabel}
            </button>
            {p.dlError && (
              <p role="alert" className="err" style={{ margin: 0 }}>
                {p.dlError}
              </p>
            )}
            {p.saved.onMoreFormats && (
              <button type="button" className="btn btn-s" onClick={p.saved.onMoreFormats}>
                {t('Хүрээтэй, хэвлэх загвараар татах')}
              </button>
            )}
            {p.saved.detailHref && (
              <Link className="btn btn-s" to={p.saved.detailHref}>
                {p.saved.detailLabel}
              </Link>
            )}
            <Link className="btn btn-s" to={p.saved.listHref}>
              {t('Жагсаалт руу очих')}
            </Link>
            {p.saved.onAnother && (
              <button type="button" className="btn btn-s" onClick={p.saved.onAnother}>
                {p.saved.anotherLabel ?? t('Өөр QR үүсгэх')}
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
