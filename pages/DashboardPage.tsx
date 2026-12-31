import { InstallHint } from '../components/InstallHint';
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, mapError } from '../lib/api';
import { takePrefetched } from '../lib/prefetch';
import type { QrRow } from '../lib/apiTypes';
import { useMe } from '../lib/profile';
import { isDynamicType } from '../shared/qr/payloads';
import { ConfirmDialog } from '../components/ui/Dialog';
import { useToast } from '../components/ui/Toast';
import { Icon, Logo } from '../components/ui/icons';
import { PageLoader } from '../components/ui/Spinner';
import { DownloadDialog } from '../components/DownloadDialog';
import { PasswordChip, QrThumb, StatusChip } from '../components/QrBits';
import {
  copyText, deleteText, fmtDate, fmtNum, kindLabel, qrSoon, qrStatus, shortLink, shortLinkLabel, soonText, TYPE_LABELS, typeLabel,
} from '../components/qrMeta';

import { t } from '../shared/i18n';
type StatusFilter = 'all' | 'active' | 'attn';
type Sort = 'new' | 'scans' | 'name';

/** Filter values that can't be a folder or tag name (those are trimmed). */
const ALL = ' all';
const NONE = ' none';

export default function DashboardPage() {
  const { refresh } = useMe();
  const toast = useToast();
  const id = useId();
  const [rows, setRows] = useState<QrRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [type, setType] = useState('all');
  const [folder, setFolder] = useState(ALL);
  const [tag, setTag] = useState(ALL);
  const [sort, setSort] = useState<Sort>('new');
  const [toDelete, setToDelete] = useState<QrRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [toDownload, setToDownload] = useState<QrRow | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    document.title = t('Миний QR кодууд | QR Код Үүсгэгч');
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setRows(await (takePrefetched<QrRow[]>('/api/qr-codes') ?? apiFetch<QrRow[]>('/api/qr-codes')));
    } catch (err) {
      setLoadError(mapError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const live = useMemo(() => rows ?? [], [rows]);
  const broken = live.filter((r) => qrStatus(r) !== 'active');
  const soon = live.filter((r) => qrSoon(r) !== null);
  const attnCount = broken.length + soon.length;
  const totalScans = live.reduce((s, r) => s + (isDynamicType(r.type) ? r.scan_count : 0), 0);

  const typesPresent = useMemo(
    () => Array.from(new Set(live.map((r) => r.type))).sort((a, b) => typeLabel(a).localeCompare(typeLabel(b), 'mn')),
    [live],
  );

  const foldersPresent = useMemo(
    () => Array.from(new Set(live.map((r) => r.folder).filter((f): f is string => !!f))).sort((a, b) => a.localeCompare(b, 'mn')),
    [live],
  );
  const tagsPresent = useMemo(
    () => Array.from(new Set(live.flatMap((r) => r.tags ?? []))).sort((a, b) => a.localeCompare(b, 'mn')),
    [live],
  );
  const hasNoFolder = live.some((r) => !r.folder);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = live.filter((r) => {
      const st = qrStatus(r);
      if (status === 'active' && st !== 'active') return false;
      if (status === 'attn' && st === 'active' && !qrSoon(r)) return false;
      if (type !== 'all' && r.type !== type) return false;
      if (folder === NONE ? !!r.folder : folder !== ALL && r.folder !== folder) return false;
      if (tag !== ALL && !(r.tags ?? []).includes(tag)) return false;
      if (needle) {
        const hay = `${r.title} ${typeLabel(r.type)} ${isDynamicType(r.type) ? shortLinkLabel(r.id) : ''} ${r.folder ?? ''} ${(r.tags ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    list.sort((a, b) =>
      sort === 'scans' ? b.scan_count - a.scan_count
        : sort === 'name' ? a.title.localeCompare(b.title, 'mn')
          : b.created_at.localeCompare(a.created_at));
    return list;
  }, [live, q, status, type, sort, folder, tag]);

  function clearFilters() {
    setQ('');
    setStatus('all');
    setType('all');
    setFolder(ALL);
    setTag(ALL);
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleteError(null);
    try {
      await apiFetch(`/api/qr-codes/${encodeURIComponent(toDelete.id)}`, { method: 'DELETE' });
      const title = toDelete.title;
      setRows((list) => (list ?? []).filter((r) => r.id !== toDelete.id));
      setToDelete(null);
      toast.success(t('«{title}» устгагдлаа', { title }));
      refresh();
    } catch (err) {
      setDeleteError(mapError(err));
    }
  }

  async function copy(row: QrRow) {
    const ok = await copyText(shortLink(row.id));
    if (ok) toast.success(t('Богино холбоос хуулагдлаа'));
    else toast.error(t('Хуулж чадсангүй. Холбоосыг гараар сонгож хуулна уу.'));
  }

  const activeFilters = (status !== 'all' ? 1 : 0) + (type !== 'all' ? 1 : 0) + (folder !== ALL ? 1 : 0) + (tag !== ALL ? 1 : 0);

  const filters: [StatusFilter, string, number][] = [
    ['all', t('Бүгд'), live.length],
    ['active', t('Идэвхтэй'), live.length - broken.length],
    ['attn', t('Анхаарах'), attnCount],
  ];

  return (
    <div className="flex flex-col gap-6 pt-2">
      <InstallHint />
      <div className="flex flex-wrap justify-between items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[31px] leading-tight font-bold tracking-[-0.01em] m-0">{t('Миний QR кодууд')}</h1>
          {rows && rows.length > 0 && (
            <p className="text-ink-2 m-0">
              {t('Нийт {totalScans} удаа уншуулсан. Идэвхтэй {v}, анхаарах {length}.', { totalScans, v: live.length - broken.length, length: attnCount })}
            </p>
          )}
        </div>
        {/* On phones the raised "Шинэ QR" tab does this. */}
        <Link className="btn btn-p hidden md:inline-flex" to="/create">
          <Icon name="plus" strokeWidth={2.2} />
          {t('Шинэ QR үүсгэх')}
        </Link>
      </div>

      {loading && !rows && <PageLoader label={t('QR кодуудыг ачаалж байна…')} />}

      {loadError && (
        <div role="alert" className="card px-6 py-12 flex flex-col items-center gap-3 text-center">
          <h2 className="text-[22px] font-bold m-0">{t('QR кодуудыг ачаалж чадсангүй')}</h2>
          <p className="text-ink-2 max-w-[460px] m-0">{t('{loadError} Таны кодууд устаагүй.', { loadError })}</p>
          <button type="button" className="btn btn-p" onClick={load}>{t('Дахин оролдох')}</button>
        </div>
      )}

      {rows && rows.length === 0 && !loadError && (
        <div className="card px-6 py-14 flex flex-col items-center gap-3 text-center">
          <Logo size={56} muted />
          <h2 className="text-[22px] font-bold m-0">{t('Танд одоогоор QR код алга')}</h2>
          <p className="text-ink-2 max-w-[460px] m-0">
            {t('Эхний кодоо үүсгээд хэвлэх, хуваалцах боломжтой. Засварлах боломжтой код сонговол хэвлэсний дараа ч хаягаа сольж, уншилтаа хянана.')}
          </p>
          <Link className="btn btn-p" to="/create">{t('Эхний QR кодоо үүсгэх')}</Link>
        </div>
      )}

      {rows && rows.length > 0 && (
        <>
          {attnCount > 0 && status !== 'attn' && (
            <div role="region" aria-label={t('Анхаарах зүйл')} className="flex flex-wrap items-center gap-x-5 gap-y-3 bg-warning-soft rounded-xl px-[18px] py-3.5">
              <span className="text-warning"><Icon name="warn" size={20} strokeWidth={2.2} /></span>
              <p className="flex-[1_1_420px] text-[var(--color-warning-ink)] m-0">
                {broken.length > 0 && (
                  <>
                    <strong>{t('{length} код ажиллахгүй байна.', { length: broken.length })}</strong>{' '}
                    {broken.slice(0, 3).map((r, i) => (
                      <React.Fragment key={r.id}>
                        {i > 0 && ', '}«{r.title}» {qrStatus(r) === 'expired' ? t('хугацаа дууссан') : qrStatus(r) === 'limit' ? t('уншилтын хязгаартаа хүрсэн') : t('идэвхгүй')}
                      </React.Fragment>
                    ))}
                    {t('{v}. Уншуулсан хүмүүст алдааны хуудас харагдаж байна.', { v: broken.length > 3 ? t(' болон бусад {v}', { v: broken.length - 3 }) : '' })}
                  </>
                )}
                {broken.length > 0 && soon.length > 0 && ' '}
                {soon.length > 0 && (
                  <>
                    <strong>{t('{length} код удахгүй зогсоно:', { length: soon.length })}</strong>{' '}
                    {soon.slice(0, 3).map((r, i) => {
                      const s = qrSoon(r);
                      return (
                        <React.Fragment key={r.id}>
                          {i > 0 && ', '}«{r.title}» {s ? soonText(s) : ''}
                        </React.Fragment>
                      );
                    })}
                    {t('{v}. Хугацааг сунгах эсвэл хязгаарыг нэмэх боломжтой.', { v: soon.length > 3 ? t(' болон бусад {v}', { v: soon.length - 3 }) : '' })}
                  </>
                )}
              </p>
              <button type="button" className="btn btn-s" onClick={() => { setStatus('attn'); setQ(''); setType('all'); }}>
                {t('Тэдгээрийг харах')}
              </button>
            </div>
          )}

          <div role="search" className="flex flex-wrap gap-x-4 gap-y-3 items-end">
            <div className="flex-[1_1_280px]">
              <label className="lbl" htmlFor={`${id}-q`}>{t('Хайх')}</label>
              <input id={`${id}-q`} className="in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Нэр, хавтас, шошго, холбоос')} aria-controls={`${id}-table`} />
            </div>
            <button
              type="button"
              className="btn btn-s md:!hidden"
              aria-expanded={filtersOpen}
              aria-controls={`${id}-filters`}
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <Icon name="filter" />
              {t('Шүүлтүүр{v}', { v: activeFilters ? ` (${activeFilters})` : '' })}
            </button>
            <div id={`${id}-filters`} className={`${filtersOpen ? 'flex' : 'hidden'} flex-wrap gap-x-4 gap-y-3 items-end w-full md:contents`}>
              <fieldset className="border-0 m-0 p-0 min-w-0">
                <legend className="lbl p-0">{t('Төлөв')}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {filters.map(([key, label, count]) => (
                    <label key={key} className="opt">
                      <input type="radio" name={`${id}-status`} checked={status === key} onChange={() => setStatus(key)} />
                      <span className="opt-pill">{label} <span className="font-medium text-ink-2">{count}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex-[0_1_200px]">
                <label className="lbl" htmlFor={`${id}-ty`}>{t('Төрөл')}</label>
                <select id={`${id}-ty`} className="in" value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="all">{t('Бүх төрөл')}</option>
                  {typesPresent.map((t) => <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>)}
                </select>
              </div>
              {foldersPresent.length > 0 && (
                <div className="flex-[0_1_200px]">
                  <label className="lbl" htmlFor={`${id}-fo`}>{t('Хавтас')}</label>
                  <select id={`${id}-fo`} className="in" value={folder} onChange={(e) => setFolder(e.target.value)}>
                    <option value={ALL}>{t('Бүх хавтас')}</option>
                    {foldersPresent.map((f) => <option key={f} value={f}>{f}</option>)}
                    {hasNoFolder && <option value={NONE}>{t('Хавтасгүй')}</option>}
                  </select>
                </div>
              )}
              {tagsPresent.length > 0 && (
                <div className="flex-[0_1_180px]">
                  <label className="lbl" htmlFor={`${id}-tg`}>{t('Шошго')}</label>
                  <select id={`${id}-tg`} className="in" value={tag} onChange={(e) => setTag(e.target.value)}>
                    <option value={ALL}>{t('Бүх шошго')}</option>
                    {tagsPresent.map((t) => <option key={t} value={t}>#{t}</option>)}
                  </select>
                </div>
              )}
              <div className="flex-[0_1_220px]">
                <label className="lbl" htmlFor={`${id}-so`}>{t('Эрэмбэлэх')}</label>
                <select id={`${id}-so`} className="in" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="new">{t('Шинэ нь эхэндээ')}</option>
                  <option value="scans">{t('Их уншилттай нь эхэндээ')}</option>
                  <option value="name">{t('Нэрээр (А-Я)')}</option>
                </select>
              </div>
            </div>
          </div>
          <p role="status" className="text-sm text-ink-2 -mt-2">
            {shown.length === live.length ? t('{count} QR код', { count: live.length }) : t('{total:abl} {shown} QR код харагдаж байна', { total: live.length, shown: shown.length })}
          </p>

          {shown.length > 0 ? (
            <>
            <ul className="lg:hidden list-none m-0 p-0 grid gap-3 sm:grid-cols-2" aria-label={t('QR кодуудын жагсаалт')}>
              {shown.map((r) => (
                <QrCard
                  key={r.id}
                  row={r}
                  onCopy={() => copy(r)}
                  onDownload={() => setToDownload(r)}
                  onDelete={() => { setDeleteError(null); setToDelete(r); }}
                />
              ))}
            </ul>
            <div className="tbl-wrap hidden lg:block">
              <table id={`${id}-table`} className="tbl min-w-[980px]">
                <caption className="sr-only">{t('QR кодуудын жагсаалт')}</caption>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: '36%' }}>{t('QR код')}</th>
                    <th scope="col" style={{ width: '16%' }}>{t('Төлөв')}</th>
                    <th scope="col" style={{ width: '13%' }}>{t('Уншилт')}</th>
                    <th scope="col" style={{ width: '12%' }}>{t('Дуусах')}</th>
                    <th scope="col" style={{ width: '23%' }}><span className="sr-only">{t('Үйлдэл')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const dyn = isDynamicType(r.type);
                    const st = qrStatus(r);
                    return (
                      <tr key={r.id}>
                        <th scope="row">
                          <div className="flex gap-3.5 items-center">
                            <QrThumb row={r} />
                            <div className="flex flex-col gap-0.5 min-w-0">
                              <Link to={`/qr/${r.id}`} className="font-semibold text-ink no-underline hover:underline break-words">{r.title}</Link>
                              <span className="text-[13px] text-ink-2">
                                {typeLabel(r.type)}. <span className={`font-semibold ${dyn ? 'text-primary-hover' : 'text-ink-2'}`}>{kindLabel(r.type)}</span>
                              </span>
                              {(r.folder || (r.tags ?? []).length > 0) && (
                                <span className="text-[13px] text-ink-2 break-words">
                                  {r.folder && <span className="font-semibold">{r.folder}</span>}
                                  {r.folder && (r.tags ?? []).length > 0 && ' · '}
                                  {(r.tags ?? []).map((t) => `#${t}`).join(' ')}
                                </span>
                              )}
                              {dyn && (
                                <span className="flex items-center gap-0.5 text-[13px]">
                                  <span className="font-mono text-ink-2 break-all">{shortLinkLabel(r.id)}</span>
                                  <button type="button" className="btn btn-g btn-sm" onClick={() => copy(r)} aria-label={t('«{title}»-ын богино холбоосыг хуулах', { title: r.title })}>
                                    {t('Хуулах')}
                                  </button>
                                </span>
                              )}
                            </div>
                          </div>
                        </th>
                        <td>
                          <div className="flex flex-col gap-1 items-start">
                            <StatusChip row={r} />
                            {r.has_password && <PasswordChip />}
                          </div>
                        </td>
                        <td>
                          {dyn ? (
                            <div className="flex flex-col">
                              <span className="font-bold text-[17px] tabular-nums">{fmtNum(r.scan_count)}</span>
                              {r.scan_limit != null && <span className="text-xs text-muted">{t('хязгаар {scan_limit}', { scan_limit: r.scan_limit })}</span>}
                            </div>
                          ) : (
                            <span className="text-[13px] text-ink-2">{t('Тоологдохгүй')}</span>
                          )}
                        </td>
                        <td className="tabular-nums" style={{ fontSize: 14, color: st === 'expired' ? 'var(--color-danger)' : undefined }}>
                          {r.expires_at ? fmtDate(r.expires_at, r.tz) : t('Хугацаагүй')}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-0.5 justify-end">
                            <Link className="btn btn-g" to={`/qr/${r.id}`} aria-label={dyn ? t('«{title}»-ын статистик', { title: r.title }) : t('«{title}»-ын дэлгэрэнгүй', { title: r.title })}>
                              {dyn ? t('Статистик') : t('Дэлгэрэнгүй')}
                            </Link>
                            <Link className="btn btn-g" to={`/qr/${r.id}/edit`} aria-label={t('«{title}»-ыг засах', { title: r.title })}>{t('Засах')}</Link>
                            <button type="button" className="btn btn-g" onClick={() => setToDownload(r)} aria-label={t('«{title}»-ыг татах', { title: r.title })}>{t('Татах')}</button>
                            <button
                              type="button"
                              className="btn btn-g btn-g-danger w-11 !p-0"
                              onClick={() => { setDeleteError(null); setToDelete(r); }}
                              aria-label={t('«{title}»-ыг устгах', { title: r.title })}
                            >
                              <Icon name="trash" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <div className="card px-6 py-10 flex flex-col items-center gap-2.5 text-center">
              <h2 className="text-xl font-bold m-0">{t('Тохирох QR код олдсонгүй')}</h2>
              <p className="text-ink-2 max-w-[440px] m-0">{t('Хайлтын үгээ өөрчлөх эсвэл шүүлтүүрээ арилгаад дахин үзнэ үү.')}</p>
              <button type="button" className="btn btn-s" onClick={clearFilters}>{t('Шүүлтүүр арилгах')}</button>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={!!toDelete}
        title={toDelete ? t('«{title}» кодыг устгах уу?', { title: toDelete.title }) : ''}
        description={toDelete ? deleteText(toDelete) : ''}
        confirmLabel={t('Устгах')}
        danger
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
      <DownloadDialog row={toDownload} onClose={() => setToDownload(null)} />
    </div>
  );
}

/** One code as a card, for phones where the table would scroll sideways. */
function QrCard({ row: r, onCopy, onDownload, onDelete }: { row: QrRow; onCopy: () => void; onDownload: () => void; onDelete: () => void }) {
  const dyn = isDynamicType(r.type);
  const st = qrStatus(r);
  return (
    <li className="card p-4 flex flex-col gap-3">
      <div className="flex gap-3 items-start">
        <QrThumb row={r} size={64} />
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <Link to={`/qr/${r.id}`} className="font-semibold text-ink no-underline hover:underline break-words leading-snug">{r.title}</Link>
          <span className="text-[13px] text-ink-2">{typeLabel(r.type)}</span>
          <div className="flex flex-wrap gap-x-2 gap-y-1 items-center">
            <StatusChip row={r} />
            {r.has_password && <PasswordChip />}
          </div>
        </div>
        {dyn && (
          <div className="flex flex-col items-end flex-none">
            <span className="font-bold text-[20px] leading-tight tabular-nums">{fmtNum(r.scan_count)}</span>
            <span className="text-xs text-ink-2">{t('уншилт')}</span>
          </div>
        )}
      </div>
      {(r.folder || (r.tags ?? []).length > 0 || r.expires_at) && (
        <p className="m-0 text-[13px] text-ink-2 break-words">
          {[r.folder, (r.tags ?? []).map((t) => `#${t}`).join(' '), r.expires_at && `${st === 'expired' ? t('Дууссан') : t('Дуусах')}: ${fmtDate(r.expires_at, r.tz)}`].filter(Boolean).join(' · ')}
        </p>
      )}
      <div className="flex flex-wrap gap-1 -mx-1 -mb-1 border-t border-line pt-2">
        <Link className="btn btn-g btn-sm" to={`/qr/${r.id}`} aria-label={t('«{title}»-ын {v}', { title: r.title, v: dyn ? t('статистик') : t('дэлгэрэнгүй') })}>{dyn ? t('Статистик') : t('Дэлгэрэнгүй')}</Link>
        <Link className="btn btn-g btn-sm" to={`/qr/${r.id}/edit`} aria-label={t('«{title}»-ыг засах', { title: r.title })}>{t('Засах')}</Link>
        <button type="button" className="btn btn-g btn-sm" onClick={onDownload} aria-label={t('«{title}»-ыг татах', { title: r.title })}>{t('Татах')}</button>
        {dyn && <button type="button" className="btn btn-g btn-sm" onClick={onCopy} aria-label={t('«{title}»-ын богино холбоосыг хуулах', { title: r.title })}>{t('Холбоос хуулах')}</button>}
        <button type="button" className="btn btn-g btn-g-danger btn-sm ml-auto w-11 !p-0" onClick={onDelete} aria-label={t('«{title}»-ыг устгах', { title: r.title })}>
          <Icon name="trash" />
        </button>
      </div>
    </li>
  );
}
