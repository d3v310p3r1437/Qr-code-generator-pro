import React, { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiFetch, ApiError, mapError } from '../lib/api';
import type { Analytics, QrRow } from '../lib/apiTypes';
import { useMe, useRequiredMe } from '../lib/profile';
import { isDynamicType } from '../shared/qr/payloads';
import { describeRule } from '../components/create/routingState';
import { ConfirmDialog } from '../components/ui/Dialog';
import { useToast } from '../components/ui/Toast';
import { Icon } from '../components/ui/icons';
import { PageLoader, Spinner } from '../components/ui/Spinner';
import { DownloadDialog } from '../components/DownloadDialog';
import { PasswordChip, QrThumb, StatusChip } from '../components/QrBits';
import { loadQrRow } from '../components/qrApi';
import type { ChartPoint } from '../components/ScanChart';
import {
  copyText, csvCell, dateAblative, daysUntil, deleteText, deviceLabel, downloadText, fmtDate, fmtDateTime, fmtNum, fmtRelative, isUuid, kindLabel,
  shortLink, shortLinkLabel, timeIn, typeLabel, tzName,
} from '../components/qrMeta';

import { FeedbackResponses } from '../components/FeedbackResponses';
import { SequenceImages } from '../components/SequenceImages';
import { LockNote } from '../components/create/PlanLock';

import { t } from '../shared/i18n';
const ScanChart = lazy(() => import('../components/ScanChart'));

// Statistics come from a daily aggregate; every 2 minutes is enough and keeps database calls low.
const POLL_MS = 120_000;
type Range = 'day' | 'month';
const RANGE_DAYS: Record<Range, number> = { day: 30, month: 180 };

export default function QrDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useRequiredMe();
  const { refresh: refreshMe } = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const [row, setRow] = useState<QrRow | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [askDelete, setAskDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [download, setDownload] = useState(false);

  const load = useCallback(async () => {
    if (!isUuid(id)) {
      setState('missing');
      return;
    }
    setState('loading');
    setError(null);
    try {
      const found = await loadQrRow(id, me.role === 'admin');
      setRow(found);
      setState(found ? 'ready' : 'missing');
    } catch (err) {
      setError(mapError(err));
      setState('error');
    }
  }, [id, me.role]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    document.title = t('{v} | QR Код Үүсгэгч', { v: row?.title ?? t('QR код') });
  }, [row?.title]);

  async function confirmDelete() {
    if (!row) return;
    setDeleteError(null);
    try {
      await apiFetch(`/api/qr-codes/${encodeURIComponent(row.id)}`, { method: 'DELETE' });
      toast.success(t('«{title}» устгагдлаа', { title: row.title }));
      refreshMe();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setDeleteError(mapError(err));
    }
  }

  async function copy() {
    if (!row) return;
    if (await copyText(shortLink(row.id))) toast.success(t('Богино холбоос хуулагдлаа'));
    else toast.error(t('Хуулж чадсангүй. Холбоосыг гараар сонгож хуулна уу.'));
  }

  const back = (
    <nav aria-label={t('Байршил')} className="hidden md:block">
      <Link to="/dashboard" className="text-sm font-semibold inline-flex gap-1.5 items-center min-h-11">
        <Icon name="back" size={16} />
        {t('Миний QR кодууд')}
      </Link>
    </nav>
  );

  if (state === 'loading' && !row) return <>{back}<PageLoader label={t('QR кодыг ачаалж байна…')} /></>;
  if (state === 'error') {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <div role="alert" className="card px-6 py-12 flex flex-col items-center gap-3 text-center">
          <h1 className="text-[22px] font-bold m-0">{t('QR кодыг ачаалж чадсангүй')}</h1>
          <p className="text-ink-2 m-0">{error}</p>
          <button type="button" className="btn btn-p" onClick={load}>{t('Дахин оролдох')}</button>
        </div>
      </div>
    );
  }
  if (state === 'missing' || !row) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <div className="card px-6 py-12 flex flex-col items-center gap-3 text-center">
          <h1 className="text-[22px] font-bold m-0">{t('QR код олдсонгүй')}</h1>
          <p className="text-ink-2 m-0">{t('Энэ код устгагдсан эсвэл танд харах эрх алга.')}</p>
          <Link className="btn btn-p" to="/dashboard">{t('Миний QR кодууд руу буцах')}</Link>
        </div>
      </div>
    );
  }

  const dyn = isDynamicType(row.type);
  const ownerNote = row.owner_email && row.user_id !== me.id ? row.owner_email : null;

  return (
    <div className="flex flex-col gap-6">
      {back}

      <div className="flex flex-wrap gap-6 items-center">
        <QrThumb row={row} size={144} alt={t('«{title}» QR код', { title: row.title })} />
        <div className="flex-[1_1_420px] flex flex-col gap-2 min-w-0">
          <h1 className="text-[31px] leading-tight font-bold tracking-[-0.01em] m-0 break-words">{row.title}</h1>
          <div className="flex flex-wrap gap-x-3 gap-y-2 items-center">
            <StatusChip row={row} />
            {row.has_password && <PasswordChip />}
            <span className="text-sm text-ink-2">
              {typeLabel(row.type)}. <span className={`font-semibold ${dyn ? 'text-primary-hover' : ''}`}>{kindLabel(row.type)}</span>
            </span>
          </div>
          {ownerNote && <p className="text-sm text-ink-2 m-0">{t('Эзэмшигч: {ownerNote}', { ownerNote })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="btn btn-p" to={`/qr/${row.id}/edit`}>{t('Засах')}</Link>
          <button type="button" className="btn btn-s" onClick={() => setDownload(true)}>{t('Татах')}</button>
          {dyn && <button type="button" className="btn btn-s" onClick={copy}>{t('Холбоос хуулах')}</button>}
        </div>
      </div>

      <DetailsCard row={row} />

      {row.type === 'feedback' && <FeedbackResponses row={row} />}
      {row.type === 'image_sequence' && <SequenceImages row={row} />}

      {dyn ? (
        <AnalyticsSection row={row} />
      ) : (
        <section className="card p-6 flex flex-col gap-2" aria-labelledby="static-h">
          <h2 id="static-h" className="text-xl font-bold m-0">{t('Уншилт тоологдохгүй')}</h2>
          <p className="text-ink-2 m-0">
            {t('Энэ кодын мэдээлэл кодод шууд бичигдсэн тул уншилт манай серверээр дамжихгүй. Засвал шинэ зураг үүснэ, харин өмнө хэвлэсэн код хуучин агуулгаараа ажилласаар байна.')}
          </p>
        </section>
      )}

      <section className="card p-6 flex flex-wrap items-center justify-between gap-4" aria-labelledby="del-h">
        <div className="flex flex-col gap-1">
          <h2 id="del-h" className="text-lg font-bold m-0">{t('Кодыг устгах')}</h2>
          <p className="text-sm text-ink-2 m-0">{dyn ? t('Хэвлэсэн код ажиллахаа болино.') : t('Хэвлэсэн код ажилласаар байна.')}</p>
        </div>
        <button type="button" className="btn btn-d" onClick={() => { setDeleteError(null); setAskDelete(true); }}>{t('Устгах')}</button>
      </section>

      <ConfirmDialog
        open={askDelete}
        title={t('«{title}» кодыг устгах уу?', { title: row.title })}
        description={deleteText(row)}
        confirmLabel={t('Устгах')}
        danger
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => setAskDelete(false)}
      />
      <DownloadDialog row={download ? row : null} onClose={() => setDownload(false)} />
    </div>
  );
}

function Item({ term, children, mono }: { term: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] font-semibold text-ink-2">{term}</dt>
      <dd className={`m-0 text-sm break-words ${mono ? 'font-mono' : ''}`}>{children}</dd>
    </div>
  );
}

function DetailsCard({ row }: { row: QrRow }) {
  const dyn = isDynamicType(row.type);
  const c = (row.content ?? {}) as Record<string, any>;
  let target: React.ReactNode = null;
  let targetTerm = t('Очих хаяг');
  const publicLink = (path: string, label: string) => (
    <a href={path} target="_blank" rel="noopener noreferrer">{label}<span className="sr-only">{' '}{t('(шинэ цонхонд нээгдэнэ)')}</span></a>
  );

  switch (row.type) {
    case 'url':
      target = row.target_url ?? c.url ?? '';
      break;
    case 'bio':
    case 'mini_web_contact':
      targetTerm = t('Хуудас');
      target = <>{c.name ? `${c.name}. ` : ''}{publicLink(`/p/${row.id}`, t('Хуудсыг үзэх'))}</>;
      break;
    case 'file':
      targetTerm = t('Файл');
      target = <>{c.fileName ?? t('Файл')}{typeof c.size === 'number' ? ` (${(c.size / 1024 / 1024).toFixed(1)} MB)` : ''}. {publicLink(`/view/${row.id}`, t('Нээх'))}</>;
      break;
    case 'vcard':
    case 'vcard_bulk':
      targetTerm = t('Харилцагч');
      target = <>{[c.lastName, c.firstName].filter(Boolean).join(' ') || c.organization || ''}. {publicLink(`/c/${row.id}`, t('Хуудсыг үзэх'))}</>;
      break;
    case 'event':
      targetTerm = t('Арга хэмжээ');
      target = <>{c.title ?? ''}. {publicLink(`/e/${row.id}`, t('Хуудсыг үзэх'))}</>;
      break;
    case 'menu': {
      targetTerm = t('Цэс');
      const sections: { items?: unknown[] }[] = Array.isArray(c.sections) ? c.sections : [];
      const items = sections.reduce((n, sec) => n + (Array.isArray(sec.items) ? sec.items.length : 0), 0);
      target = <>{t('{v}{items} хоол. {publicLink}', { v: c.name ? `${c.name}, ` : '', items, publicLink: publicLink(`/m/${row.id}`, t('Цэсийг үзэх')) })}</>;
      break;
    }
    case 'image_sequence': {
      targetTerm = t('Зургууд');
      const n = Array.isArray(c.images) ? c.images.length : 0;
      target = <>{t('{n} зураг, {v}, {v2}. {publicLink}', { n, v: c.repeat ? t('давхардаж болно') : t('давхардахгүй'), v2: c.order === 'sequence' ? t('дарааллаар') : t('холимог'), publicLink: publicLink(`/g/${row.id}`, t('Хуудсыг үзэх')) })}</>;
      break;
    }
    case 'feedback':
      targetTerm = t('Маягт');
      target = <>{c.name ? `${c.name}. ` : ''}{c.question ? `«${c.question}» ` : ''}{publicLink(`/f/${row.id}`, t('Маягтыг үзэх'))}</>;
      break;
    case 'app':
      targetTerm = t('Апп');
      target = [c.iosUrl && `App Store: ${c.iosUrl}`, c.androidUrl && `Google Play: ${c.androidUrl}`].filter(Boolean).join(' · ');
      break;
    case 'wifi':
      targetTerm = t('Wi-Fi сүлжээ');
      target = `${c.ssid ?? ''}${c.encryption === 'nopass' ? t(', нууц үггүй') : ''}${c.hidden ? t(', нуугдмал') : ''}`;
      break;
    case 'phone':
    case 'phone_bulk':
      targetTerm = t('Утасны дугаар');
      target = c.phone ?? (row.target_url ?? '').replace(/^tel:/, '');
      break;
    case 'text':
      targetTerm = t('Текст');
      target = <span className="whitespace-pre-line">{c.text ?? row.target_url ?? ''}</span>;
      break;
  }

  let expiry = t('Хугацаагүй');
  if (row.expires_at) {
    const left = daysUntil(row.expires_at);
    expiry = `${fmtDate(row.expires_at, row.tz)} (${left > 0 ? t('{left} хоног үлдсэн', { left }) : t('дууссан')})`;
  }

  return (
    <dl className="card px-6 py-5 grid gap-x-6 gap-y-4 m-0" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
      {dyn && <Item term={t('Богино холбоос')} mono>{shortLinkLabel(row.id)}</Item>}
      <Item term={targetTerm}>{target || '—'}</Item>
      {(row.folder || (row.tags ?? []).length > 0) && (
        <Item term={t('Хавтас, шошго')}>
          {[row.folder, ...(row.tags ?? []).map((t) => `#${t}`)].filter(Boolean).join(' · ')}
        </Item>
      )}
      {row.type === 'url' && row.routing_rules && row.routing_rules.length > 0 && (
        <Item term={t('Ухаалаг чиглүүлэлт')}>
          <ol className="m-0 pl-4">
            {row.routing_rules.map((r, i) => (
              <li key={i}>
                {describeRule(r)}: {r.url}
              </li>
            ))}
          </ol>
        </Item>
      )}
      {dyn && <Item term={t('Дуусах огноо')}>{expiry}</Item>}
      <Item term={t('Хамгаалалт')}>
        {dyn
          ? `${row.has_password ? t('Нууц үгтэй') : t('Нууц үггүй')}. ${row.scan_limit != null ? t('Уншилтын хязгаар {scan_limit}.', { scan_limit: row.scan_limit }) : t('Уншилтын хязгааргүй.')}`
          : t('Шууд кодлогдсон кодод хамгаалалт тавих боломжгүй.')}
      </Item>
      <Item term={t('Үүсгэсэн')}>{fmtDate(row.created_at, row.tz)}</Item>
      {row.description && <Item term={t('Тайлбар')}>{row.description}</Item>}
    </dl>
  );
}

function top(o: Record<string, number> | undefined, label: (k: string) => string, n = 4) {
  const entries = Object.entries(o ?? {}).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const head = entries.slice(0, n).map(([k, v]) => ({ name: label(k), n: v, p: Math.round((v / total) * 100) }));
  const rest = entries.slice(n).reduce((s, [, v]) => s + v, 0);
  if (rest > 0) head.push({ name: t('Бусад'), n: rest, p: Math.round((rest / total) * 100) });
  return head;
}

const unknown = (k: string) => (!k || k === 'null' || k.toLowerCase() === 'unknown' ? t('Тодорхойгүй') : k);

function buildPoints(a: Analytics, range: Range): ChartPoint[] {
  const days = [...a.byDay].sort((x, y) => x.date.localeCompare(y.date));
  if (range === 'day') {
    return days.map((d) => {
      const [, m, dd] = d.date.split('-');
      return { label: `${m}.${dd}`, full: t('{Number}-р сарын {Number2}', { Number: Number(m), Number2: Number(dd) }), count: d.count };
    });
  }
  const months = new Map<string, number>();
  for (const d of days) {
    const key = d.date.slice(0, 7);
    months.set(key, (months.get(key) ?? 0) + d.count);
  }
  return Array.from(months.entries()).map(([key, count]) => {
    const [y, m] = key.split('-');
    return { label: t('{Number}-р сар', { Number: Number(m) }), full: t('{y} оны {Number}-р сар', { y, Number: Number(m) }), count };
  });
}

function AnalyticsSection({ row }: { row: QrRow }) {
  const id = useId();
  const [range, setRange] = useState<Range>('day');
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastRef = useRef(0);

  const fetchStats = useCallback(async (quiet: boolean) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    if (!quiet) setLoading(true);
    try {
      const res = await apiFetch<Analytics>(`/api/qr-codes/${encodeURIComponent(row.id)}/analytics?days=${RANGE_DAYS[range]}`, { signal: ac.signal });
      setData(res);
      setError(null);
      setUpdatedAt(new Date());
      lastRef.current = Date.now();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      // A failed background poll keeps the numbers on screen.
      if (!quiet || !(err instanceof ApiError && err.code === 'network')) setError(mapError(err));
    } finally {
      if (abortRef.current === ac) setLoading(false);
    }
  }, [row.id, range]);

  useEffect(() => {
    fetchStats(false);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') fetchStats(true);
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRef.current >= POLL_MS) fetchStats(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      abortRef.current?.abort();
    };
  }, [fetchStats]);

  const points = useMemo(() => (data ? buildPoints(data, range) : []), [data, range]);
  const periodTotal = points.reduce((s, p) => s + p.count, 0);
  const maxPoint = points.reduce<ChartPoint | null>((m, p) => (!m || p.count > m.count ? p : m), null);
  const chartAlt = data
    ? t('{v} уншилт: нийт {periodTotal}{v2}.', { v: range === 'day' ? t('Сүүлийн 30 хоногийн') : t('Сүүлийн 6 сарын'), periodTotal, v2: maxPoint && maxPoint.count > 0 ? t(', хамгийн их нь {full}-нд {count}', { full: maxPoint.full, count: maxPoint.count }) : '' })
    : '';

  function exportCsv() {
    if (!data) return;
    const head = [t('Хэзээ'), t('Улс'), t('Хот'), t('Төхөөрөмж'), t('Үйлдлийн систем'), t('Хөтөч')];
    const lines = data.recent.map((r) => [
      fmtDateTime(r.scanned_at, row.tz), r.country ?? '', r.city ?? '', deviceLabel(r.device_type), r.os_name ?? '', r.browser_name ?? '',
    ].map(csvCell).join(','));
    const safeName = row.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'qr';
    downloadText(`${safeName}-unshilt.csv`, `\uFEFF${[head.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`, 'text/csv;charset=utf-8');
  }

  if (!data && loading) return <div className="card p-6"><Spinner label={t('Статистик ачаалж байна…')} /></div>;
  if (!data && error) {
    return (
      <div role="alert" className="card px-6 py-10 flex flex-col items-center gap-3 text-center">
        <h2 className="text-xl font-bold m-0">{t('Статистикийг ачаалж чадсангүй')}</h2>
        <p className="text-ink-2 m-0">{error}</p>
        <button type="button" className="btn btn-p" onClick={() => fetchStats(false)}>{t('Дахин оролдох')}</button>
      </div>
    );
  }
  if (!data) return null;

  const avg = points.length ? Math.round(periodTotal / RANGE_DAYS[range]) : 0;
  const breakdowns = [
    { title: t('Төхөөрөмж'), items: top(data.byDevice, deviceLabel) },
    { title: t('Үйлдлийн систем'), items: top(data.byOs, unknown) },
    { title: t('Хот'), items: top(Object.keys(data.byCity ?? {}).length ? data.byCity : data.byCountry, unknown) },
    { title: t('Хөтөч'), items: top(data.byBrowser, unknown) },
  ].filter((b) => b.items.length > 0);

  return (
    <>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="card px-5 py-[18px]">
          <p className="text-sm text-ink-2 font-semibold m-0">{t('Нийт уншилт')}</p>
          <p className="stat-num m-0">{fmtNum(Math.max(row.scan_count, data.total))}</p>
          <p className="text-[13px] text-ink-2 m-0">{t('{date} хойш', { date: dateAblative(row.created_at, row.tz) })}</p>
        </div>
        <div className="card px-5 py-[18px]">
          <p className="text-sm text-ink-2 font-semibold m-0">{t('Өнөөдөр')}</p>
          <p className="stat-num m-0">{fmtNum(data.today)}</p>
          <p className="text-[13px] text-ink-2 m-0">{t('Цагийн бүс: {tzName}', { tzName: tzName(row.tz) })}</p>
        </div>
        <div className="card px-5 py-[18px]">
          <p className="text-sm text-ink-2 font-semibold m-0">{t('Өдрийн дундаж')}</p>
          <p className="stat-num m-0">{fmtNum(avg)}</p>
          <p className="text-[13px] text-ink-2 m-0">{range === 'day' ? t('Сүүлийн 30 хоногоор') : t('Сүүлийн 6 сараар')}</p>
        </div>
      </div>

      <section className="card p-6 flex flex-col gap-4" aria-labelledby={`${id}-ch`}>
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h2 id={`${id}-ch`} className="text-xl font-bold m-0">{t('Уншилт')}</h2>
            <p className="text-[13px] text-ink-2 m-0">
              {t('{v}Хуудас нээлттэй байхад 2 минут тутам шинэчлэгдэнэ.', { v: updatedAt ? t('Сүүлд шинэчилсэн: өнөөдөр {v}. ', { v: timeIn(updatedAt, row.tz) }) : '' })}
            </p>
          </div>
          <fieldset className="border-0 m-0 p-0 min-w-0">
            <legend className="sr-only">{t('Хугацааны алхам')}</legend>
            <div className="flex gap-1.5">
              {([['day', t('Өдрөөр, 30 хоног')], ['month', t('Сараар, 6 сар')]] as [Range, string][]).map(([key, label]) => (
                <label key={key} className="opt">
                  <input type="radio" name={`${id}-range`} checked={range === key} onChange={() => setRange(key)} />
                  <span className="opt-pill">{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        {error && <p role="alert" className="err m-0">{error} <button type="button" className="btn btn-g btn-sm" onClick={() => fetchStats(false)}>{t('Дахин оролдох')}</button></p>}
        <div role="img" aria-label={chartAlt} aria-busy={loading}>
          {periodTotal === 0 ? (
            <p className="text-ink-2 m-0 py-10 text-center">{t('Энэ хугацаанд уншилт бүртгэгдээгүй байна.')}</p>
          ) : (
            <Suspense fallback={<div className="h-[240px] grid place-items-center"><Spinner label={t('График ачаалж байна…')} /></div>}>
              <ScanChart data={points} />
            </Suspense>
          )}
        </div>
        <table className="sr-only">
          <caption>{chartAlt}</caption>
          <thead><tr><th scope="col">{t('Хугацаа')}</th><th scope="col">{t('Уншилт')}</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.full}><td>{p.full}</td><td>{p.count}</td></tr>)}</tbody>
        </table>
      </section>

      {data.locked ? (
        <section className="card p-6 flex flex-col gap-2" aria-labelledby={`${id}-lk`}>
          <h2 id={`${id}-lk`} className="text-xl font-bold m-0">{t('Дэлгэрэнгүй статистик')}</h2>
          <p className="text-ink-2 m-0">{t('Хаанаас, ямар төхөөрөмжөөс уншуулсныг Бизнес багцад харуулна. Уншилтын тоо бүх багцад харагдана.')}</p>
          <LockNote text={t('Дэлгэрэнгүй статистик Бизнес багцаас эхэлнэ.')} />
        </section>
      ) : (
      <>
      {breakdowns.length > 0 && (
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
          {breakdowns.map((bd) => (
            <section key={bd.title} className="card px-6 py-5 flex flex-col gap-3.5" aria-label={bd.title}>
              <h2 className="text-[17px] font-bold m-0">{bd.title}</h2>
              <ul className="list-none m-0 p-0 flex flex-col gap-3">
                {bd.items.map((it) => (
                  <li key={it.name} className="flex flex-col gap-1">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="font-semibold">{it.name}</span>
                      <span className="tabular-nums text-ink-2">{fmtNum(it.n)} ({it.p}%)</span>
                    </div>
                    <div aria-hidden="true" className="h-2 bg-[var(--color-row-line)] rounded overflow-hidden">
                      <div className="h-full bg-primary rounded" style={{ width: `${it.p}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <section className="card pt-6 pb-2 flex flex-col gap-3" aria-labelledby={`${id}-rs`}>
        <div className="flex flex-wrap justify-between items-center gap-3 px-6">
          <div>
            <h2 id={`${id}-rs`} className="text-xl font-bold m-0">{t('Сүүлийн уншилтууд')}</h2>
            <p className="text-[13px] text-ink-2 m-0">{t('Хувийн нууцыг хамгаалах үүднээс IP хаягийг харуулахгүй.')}</p>
          </div>
          <button type="button" className="btn btn-s" onClick={exportCsv} disabled={data.recent.length === 0}>{t('CSV татах')}</button>
        </div>
        {data.recent.length === 0 ? (
          <p className="px-6 pb-4 text-ink-2 m-0">{t('Одоогоор уншилт алга.')}</p>
        ) : (
          <>
          <ul className="sm:hidden list-none m-0 px-6 pb-4 flex flex-col divide-y divide-line">
            {data.recent.map((r, i) => (
              <li key={`${r.scanned_at}-${i}`} className="py-3 flex flex-col gap-0.5">
                <span className="text-sm font-semibold">{fmtRelative(r.scanned_at, row.tz)} · {r.city || r.country || t('Тодорхойгүй')}</span>
                <span className="text-[13px] text-ink-2">{[deviceLabel(r.device_type), r.os_name, r.browser_name].filter(Boolean).join(', ') || t('Төхөөрөмж тодорхойгүй')}</span>
              </li>
            ))}
          </ul>
          <div className="overflow-x-auto hidden sm:block">
            <table className="tbl min-w-[640px]">
              <caption className="sr-only">{t('Сүүлийн {length} уншилт', { length: data.recent.length })}</caption>
              <thead>
                <tr>
                  <th scope="col" style={{ width: '22%' }}>{t('Хэзээ')}</th>
                  <th scope="col" style={{ width: '22%' }}>{t('Хот')}</th>
                  <th scope="col" style={{ width: '32%' }}>{t('Төхөөрөмж')}</th>
                  <th scope="col">{t('Хөтөч')}</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((r, i) => (
                  <tr key={`${r.scanned_at}-${i}`}>
                    <td style={{ fontSize: 14 }}>{fmtRelative(r.scanned_at, row.tz)}</td>
                    <td style={{ fontSize: 14 }}>{r.city || r.country || t('Тодорхойгүй')}</td>
                    <td style={{ fontSize: 14 }}>{[deviceLabel(r.device_type), r.os_name].filter(Boolean).join(', ')}</td>
                    <td style={{ fontSize: 14 }}>{r.browser_name || t('Тодорхойгүй')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
      </>
      )}
    </>
  );
}
