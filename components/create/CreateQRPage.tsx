import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { EMPTY_ORGANIZE, organizeErrors, organizeFromRow, organizeInput, type OrganizeState } from './organize';
import { Link } from 'react-router-dom';
import { PageLoader, BusyMark } from '../ui/Spinner';
import { useToast } from '../ui/Toast';
import { DownloadDialog } from '../DownloadDialog';
import { copyText } from '../qrMeta';
import { apiFetch, ApiError, mapError } from '../../lib/api';
import type { Me, QrInput, QrRow, QrStyle } from '../../lib/apiTypes';
import {
  appOrigin,
  downloadData,
  downloadQr,
  qrDataForRow,
  qrModuleCount,
  renderQr,
  renderRowFile,
  saveBlob,
  type DownloadFormat,
} from '../../lib/qrRender';
import {
  buildTelPayload,
  dynamicQrUrl,
  errorCorrectionFor,
  minPrintCm,
  safeFileName,
  scanChecks,
  type QrType,
} from '../../shared/qr/payloads';
import { NOTES, PRESETS, TYPES, typeDef } from './constants';
import { LockNote } from './PlanLock';
import { PLAN_NAMES, asPlan, planAllowsType, planForType } from '../../shared/billing/tiers';
import { FieldContext, type FieldCtx } from './Field';
import {
  buildContent,
  buildProtection,
  changedFields,
  contentFromRow,
  DEFAULT_STYLE,
  draftStaticPayload,
  emptyContent,
  emptyProtection,
  isDynamicType,
  localDateFromIso,
  maskPayload,
  newId,
  protectionFromRow,
  runPool,
  styleFromRow,
  type BuiltContent,
  type BuiltProtection,
  type ContentState,
  type FieldErrors,
  type ProtectionState,
} from './helpers';
import { uploadPublic } from './upload';
import { TypePicker } from './TypePicker';
import { ContentForm } from './ContentForm';
import { EMPTY_BULK, type BulkState } from './BulkForm';
import { StyleSection } from './StyleSection';
import { ProtectionSection } from './ProtectionSection';
import { QrPreview } from './QrPreview';
import { INCOMPLETE, ProofPreview, STATUS, type StatusInfo, type SummaryItem } from './ProofPreview';
import { isAccountExpired } from '../billingMeta';

import { t, tr } from '../../shared/i18n';
export type CreateQRPageProps = { me: Me; mode: 'create' } | { me: Me; mode: 'edit'; qrId: string };

type Phase = 'editing' | 'saving' | 'saved';
type BulkType = 'vcard_bulk' | 'phone_bulk';

interface BulkOutcome {
  created: QrRow[];
  errors: { index: number; message: string }[];
}

const IMAGE_SIZE = 1024;
const POOL = 4;

/** API field names → the ids of the inputs that hold them. */
const SERVER_FIELD_IDS: Record<string, string> = {
  title: 'f-title',
  password: 'f-pw',
  expires_at: 'f-exp',
  scan_limit: 'f-lim',
  routing_rules: 'r-add',
  file_url: 'f-file',
  folder: 'f-folder',
  tags: 'f-tags',
};

function firstType(allowed: QrType[] | null): QrType {
  if (!allowed) return 'url';
  if (allowed.includes('url')) return 'url';
  return TYPES.find((t) => allowed.includes(t.id))?.id ?? 'url';
}

function presetFor(style: QrStyle): string {
  return PRESETS.find((p) => p.fg.toLowerCase() === style.fgColor.toLowerCase() && p.bg.toLowerCase() === style.bgColor.toLowerCase())?.id ?? '';
}

function cleanStyle(s: QrStyle): QrStyle {
  const out: QrStyle = { fgColor: s.fgColor, bgColor: s.bgColor, dotsStyle: s.dotsStyle, cornersStyle: s.cornersStyle };
  if (s.logoSrc) {
    out.logoSrc = s.logoSrc;
    out.logoSize = s.logoSize ?? DEFAULT_STYLE.logoSize;
  } else out.logoSrc = null;
  const cap = (s.caption ?? '').trim();
  out.caption = cap;
  return out;
}

/** The request body (without password) for the current form state. */
function makeInput(type: QrType, title: string, built: BuiltContent, style: QrStyle, prot: BuiltProtection | null, content: ContentState, org: OrganizeState): QrInput {
  const input: QrInput = { title: title.trim(), type, content: built.content, style: cleanStyle(style), ...organizeInput(org) };
  if (prot) {
    input.expires_at = prot.expires_at;
    input.scan_limit = prot.scan_limit;
    input.once_per_device = prot.once_per_device;
    if (type === 'url') input.routing_rules = prot.routing_rules;
  }
  if (type === 'event') input.tz = content.event.tz;
  if (type === 'file') {
    input.file_url = built.file_url ?? null;
    input.file_type = built.file_type ?? null;
  }
  return input;
}

/** Sort field ids into the order they appear on the page. */
function domOrder(ids: string[]): string[] {
  const pos = (id: string) => document.getElementById(id);
  return [...ids].sort((a, b) => {
    const ea = pos(a);
    const eb = pos(b);
    if (!ea || !eb) return ea ? -1 : eb ? 1 : 0;
    return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

function typeLabelForZip(t: QrType): string {
  return t === 'vcard_bulk' ? 'nerin-khuudas-qr' : 'utas-qr';
}

async function fetchRow(id: string): Promise<QrRow | null> {
  try {
    return await apiFetch<QrRow>(`/api/qr-codes/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'not_found') return null;
    throw e;
  }
}

export default function CreateQRPage(props: CreateQRPageProps) {
  const { me } = props;
  const isEdit = props.mode === 'edit';
  const plan = asPlan(me.plan);
  const editId = props.mode === 'edit' ? props.qrId : null;

  const [qrId, setQrId] = useState<string>(() => editId ?? newId());
  const [type, setTypeState] = useState<QrType>(() => firstType(me.allowed_qr_types));
  const [title, setTitle] = useState('');
  const [org, setOrg] = useState<OrganizeState>(EMPTY_ORGANIZE);
  const [content, setContentState] = useState<ContentState>(emptyContent);
  const [style, setStyleState] = useState<QrStyle>({ ...DEFAULT_STYLE });
  const [preset, setPreset] = useState('classic');
  const [prot, setProtState] = useState<ProtectionState>(emptyProtection);
  const [bulk, setBulk] = useState<BulkState>(EMPTY_BULK);

  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [tried, setTried] = useState(false);
  const [busy, setBusyMap] = useState<Record<string, boolean>>({});
  const [serverFields, setServerFields] = useState<FieldErrors>({});

  const [format, setFormat] = useState<DownloadFormat>('png');
  const [px, setPx] = useState(1024);
  const [showQuiet, setShowQuiet] = useState(false);

  const [phase, setPhase] = useState<Phase>('editing');
  const [apiError, setApiError] = useState('');
  const [summary, setSummary] = useState<SummaryItem[] | null>(null);
  const [savedRow, setSavedRow] = useState<QrRow | null>(null);
  const [moreFormats, setMoreFormats] = useState(false);
  const toast = useToast();
  const [imageError, setImageError] = useState('');
  const [progress, setProgress] = useState<{ label: string; done: number; total: number; cancellable: boolean } | null>(null);
  const [bulkOutcome, setBulkOutcome] = useState<BulkOutcome | null>(null);
  const [dlBusy, setDlBusy] = useState(false);
  const [dlError, setDlError] = useState('');

  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'notfound' | 'error'>(isEdit ? 'loading' : 'ready');
  const [loadError, setLoadError] = useState('');
  const [original, setOriginal] = useState<QrRow | null>(null);
  const initialInput = useRef<QrInput | null>(null);

  const savingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Editing an earlier save clears server-side field errors for that form.
  const clearServer = () => {
    if (Object.keys(serverFields).length) setServerFields({});
  };
  const setContent = useCallback((fn: (c: ContentState) => ContentState) => {
    setContentState(fn);
    setServerFields({});
  }, []);
  const setStyle = useCallback((fn: (s: QrStyle) => QrStyle) => setStyleState(fn), []);
  const setProt = useCallback((fn: (p: ProtectionState) => ProtectionState) => {
    setProtState(fn);
    setServerFields({});
  }, []);
  const onBusy = useCallback((key: string, b: boolean) => setBusyMap((m) => ({ ...m, [key]: b })), []);
  const anyBusy = Object.values(busy).some(Boolean);

  const setType = (t: QrType) => {
    if (t === type) return;
    setTypeState(t);
    setBulk(EMPTY_BULK);
    setTouched(new Set());
    setTried(false);
    setSummary(null);
    setServerFields({});
  };

  // -------------------------------------------------------------------------
  // Edit: load and prefill
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!editId) return;
    let off = false;
    setLoadState('loading');
    fetchRow(editId)
      .then((row) => {
        if (off) return;
        if (!row) {
          setLoadState('notfound');
          return;
        }
        prefill(row);
        setLoadState('ready');
      })
      .catch((e) => {
        if (off) return;
        setLoadError(mapError(e));
        setLoadState('error');
      });
    return () => {
      off = true;
    };
  }, [editId]);

  function prefill(row: QrRow) {
    const c = contentFromRow(row);
    const s = styleFromRow(row.style);
    const p = protectionFromRow(row);
    // "Each picture once" without a typed limit is stored as the picture count: show it empty again.
    if (row.type === 'image_sequence' && !c.seq.repeat && row.scan_limit === c.seq.images.length) p.scanLimit = '';
    setOriginal(row);
    setQrId(row.id);
    setTypeState(row.type);
    setTitle(row.title);
    const o = organizeFromRow(row);
    setOrg(o);
    setContentState(c);
    setStyleState(s);
    setPreset(presetFor(s));
    setProtState(p);
    const builtC = buildContent(row.type, c);
    const builtP = isDynamicType(row.type)
      ? buildProtection(row.type, p, { mode: 'edit', hadPassword: row.has_password, initialExpires: localDateFromIso(row.expires_at) })
      : null;
    const init = makeInput(row.type, row.title, builtC, s, builtP, c, o);
    // A legacy row without stored content gets its content written on the first save.
    if (row.content == null) init.content = null;
    initialInput.current = init;
  }

  // -------------------------------------------------------------------------
  // Derived state
  // -------------------------------------------------------------------------
  const isBulk = type === 'vcard_bulk' || type === 'phone_bulk';
  const dynamic = isDynamicType(type);
  const built = useMemo(() => buildContent(type, content), [type, content]);
  const builtProt = useMemo(
    () =>
      dynamic
        ? buildProtection(type, prot, {
            mode: isEdit ? 'edit' : 'create',
            hadPassword: original?.has_password ?? false,
            initialExpires: original ? localDateFromIso(original.expires_at) : undefined,
          })
        : null,
    [dynamic, type, prot, isEdit, original],
  );

  const errors: FieldErrors = useMemo(() => {
    const e: FieldErrors = {};
    if (isBulk) {
      if (bulk.fatal) e['f-bulk'] = bulk.fatal;
      else if (!bulk.items.length) e['f-bulk'] = t('Excel файлаа оруулна уу.');
    } else {
      const name = title.trim();
      if (!name) e['f-title'] = t('QR-ын нэрийг бичнэ үү.');
      else if (name.length > 120) e['f-title'] = t('Нэр 120 тэмдэгтээс ихгүй байна.');
      Object.assign(e, built.errors);
      if (builtProt) Object.assign(e, builtProt.errors);
    }
    Object.assign(e, organizeErrors(org));
    return { ...e, ...serverFields };
  }, [isBulk, bulk, title, built, builtProt, serverFields, org]);

  const complete = isBulk ? bulk.items.length > 0 && !bulk.fatal : Object.keys(errors).length === 0;

  const origin = appOrigin();
  const data = useMemo(() => {
    if (dynamic) return dynamicQrUrl(origin, savedRow?.id ?? qrId);
    if (isBulk) {
      const first = bulk.items[0]?.content as { phone?: string } | undefined;
      if (first?.phone) {
        try {
          return buildTelPayload(first.phone);
        } catch {
          /* falls through to the draft */
        }
      }
      return draftStaticPayload(type, content);
    }
    return built.staticPayload ?? draftStaticPayload(type, content);
  }, [dynamic, origin, savedRow, qrId, isBulk, bulk.items, type, content, built.staticPayload]);

  const ecl = errorCorrectionFor(!!style.logoSrc);
  const modules = useMemo(() => qrModuleCount(data, ecl), [data, ecl]);
  const checks = useMemo(
    () =>
      scanChecks({
        fg: style.fgColor,
        bg: style.bgColor,
        logo: !!style.logoSrc,
        logoPct: style.logoSize ?? DEFAULT_STYLE.logoSize ?? 18,
        corners: style.cornersStyle,
        dots: style.dotsStyle,
        modules,
      }),
    [style, modules],
  );
  const blocking = checks.some((c) => c.level === 2);
  const warning = checks.some((c) => c.level === 1);
  const status: StatusInfo = blocking ? STATUS[2] : !complete ? INCOMPLETE : warning ? STATUS[1] : STATUS[0];

  const deferredData = useDeferredValue(data);
  const deferredStyle = useDeferredValue(style);

  const payloadShown = dynamic ? data : maskPayload(data);
  const payloadNote = useMemo(() => {
    if (!dynamic) {
      if (isBulk) return NOTES.phone_bulk ?? '';
      return t('Мэдээлэл кодод шууд бичигдсэн. Хэвлэсний дараа өөрчлөх боломжгүй.');
    }
    if (type === 'url') {
      const u = (built.content as { url?: string } | null)?.url ?? t('таны оруулсан');
      return t('Хадгалахад жинхэнэ богино холбоос үүснэ. Уншуулахад {u} хаяг руу шилжинэ. Хаягийг дараа нь сольсон ч хэвлэсэн код хэвээр ажиллана.', { u });
    }
    return t('Хадгалахад жинхэнэ богино холбоос үүснэ. {v}', { v: NOTES[type] ?? '' }).trim();
  }, [dynamic, isBulk, type, built.content]);

  // -------------------------------------------------------------------------
  // Field context
  // -------------------------------------------------------------------------
  const fieldCtx: FieldCtx = useMemo(
    () => ({
      err: (id: string) => (tried || touched.has(id) || id in serverFields ? errors[id] : undefined),
      touch: (id: string) =>
        setTouched((s) => {
          if (s.has(id)) return s;
          const n = new Set(s);
          n.add(id);
          return n;
        }),
    }),
    [tried, touched, errors, serverFields],
  );

  // -------------------------------------------------------------------------
  // Image step
  // -------------------------------------------------------------------------
  // The image lives in the owner's folder (an admin editing someone else's code writes there too).
  // Each picture gets its own file name, so it can be cached for a year; the server removes the old one.
  const imagePath = (row: QrRow) => `${row.user_id || me.id}/${row.id}-${Date.now()}.png`;

  async function makeImage(row: QrRow): Promise<QrRow> {
    const d = qrDataForRow(row);
    if (!d) throw new Error('no_data');
    const blob = await renderQr({ data: d, style: row.style, size: IMAGE_SIZE, format: 'png' });
    const url = await uploadPublic(imagePath(row), blob, 'image/png');
    return apiFetch<QrRow>(`/api/qr-codes/${row.id}`, { method: 'PATCH', body: { qr_image_url: url } });
  }

  function imageErrorText(e: unknown): string {
    const why = e instanceof ApiError ? mapError(e) : e instanceof Error && e.message && e.message !== 'no_data' ? e.message : t('Дахин оролдоно уу.');
    return t('QR код хадгалагдсан ч зургийг хадгалж чадсангүй. {why}', { why });
  }

  async function runImageStep(row: QrRow) {
    setImageError('');
    setProgress({ label: t('QR зургийг хадгалж байна'), done: 0, total: 1, cancellable: false });
    try {
      const updated = await makeImage(row);
      setSavedRow(updated);
    } catch (e) {
      setImageError(imageErrorText(e));
    } finally {
      setProgress(null);
    }
  }

  async function runBulkImages(rows: QrRow[]) {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setImageError('');
    setProgress({ label: t('QR зургуудыг хадгалж байна'), done: 0, total: rows.length, cancellable: true });
    const results = await runPool(rows, POOL, (row) => makeImage(row), {
      signal: ctrl.signal,
      onSettled: (done) => setProgress((p) => (p ? { ...p, done } : p)),
    });
    abortRef.current = null;
    setProgress(null);
    const updated = new Map<string, QrRow>();
    let failed = 0;
    let skipped = 0;
    results.forEach((r) => {
      if (!r) skipped++;
      else if (r.ok) updated.set(r.value.id, r.value);
      else failed++;
    });
    setBulkOutcome((o) => (o ? { ...o, created: o.created.map((row) => updated.get(row.id) ?? row) } : o));
    if (failed || skipped) {
      const parts = [];
      if (failed) parts.push(t('{failed} кодын зургийг хадгалж чадсангүй', { failed }));
      if (skipped) parts.push(t('{skipped} кодын зургийг зогсоосон', { skipped }));
      setImageError(t('QR кодууд үүссэн. {join}. Жагсаалтаас татахад код зөв гарна; зургийг дахин хадгалж болно.', { join: parts.join(', ') }));
    }
  }

  // -------------------------------------------------------------------------
  // Save
  // -------------------------------------------------------------------------
  function failValidation(errs: FieldErrors) {
    const ids = domOrder(Object.keys(errs));
    setSummary(ids.map((id) => ({ id, message: errs[id] })));
    setTimeout(() => {
      const el = ids.length ? document.getElementById(ids[0]) : null;
      if (el) {
        el.focus();
        el.scrollIntoView({ block: 'center' });
      } else document.getElementById('cq-summary')?.focus();
    }, 0);
  }

  function applyApiError(e: unknown) {
    if (e instanceof ApiError && e.fields) {
      const mapped: FieldErrors = {};
      const rest: string[] = [];
      for (const [k, msg] of Object.entries(e.fields)) {
        const id = SERVER_FIELD_IDS[k];
        if (id) mapped[id] = msg;
        else rest.push(msg);
      }
      if (Object.keys(mapped).length) {
        setServerFields(mapped);
        failValidation(mapped);
      }
      setApiError(rest.length ? rest.join(' ') : Object.keys(mapped).length ? '' : mapError(e));
      return;
    }
    setApiError(mapError(e));
  }

  async function save() {
    if (savingRef.current || phase !== 'editing') return;
    setTried(true);
    setApiError('');
    if (anyBusy) {
      setApiError(t('Файл хуулагдаж дуусахыг хүлээнэ үү.'));
      return;
    }
    const errs: FieldErrors = { ...errors };
    if (Object.keys(errs).length) {
      failValidation(errs);
      return;
    }
    if (blocking) {
      setSummary(checks.filter((c) => c.level === 2).map((c) => ({ id: 'pv-h', message: c.text })));
      document.getElementById('pv-h')?.focus();
      return;
    }
    setSummary(null);
    savingRef.current = true;
    setPhase('saving');
    try {
      if (isBulk) await saveBulk();
      else if (isEdit) await saveEdit();
      else await saveCreate();
    } finally {
      savingRef.current = false;
    }
  }

  async function saveCreate() {
    const input: QrInput = { id: qrId, ...makeInput(type, title, built, style, builtProt, content, org) };
    if (builtProt && builtProt.password) input.password = builtProt.password;
    let row: QrRow;
    try {
      try {
        row = await apiFetch<QrRow>('/api/qr-codes', { method: 'POST', body: input });
      } catch (e) {
        // A retry after a lost response: the row already exists under our id.
        if (e instanceof ApiError && e.code === 'conflict') {
          const existing = await fetchRow(qrId).catch(() => null);
          if (!existing) throw e;
          row = existing;
        } else throw e;
      }
    } catch (e) {
      applyApiError(e);
      setPhase('editing');
      return;
    }
    setSavedRow(row);
    setPhase('saved');
    await runImageStep(row);
  }

  async function saveEdit() {
    if (!original || !initialInput.current) return;
    const next = makeInput(type, title, built, style, builtProt, content, org);
    const patch = changedFields(initialInput.current as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>) as Partial<QrInput>;
    delete patch.type;
    if (builtProt && builtProt.password !== undefined) patch.password = builtProt.password;
    let row = original;
    try {
      if (Object.keys(patch).length) row = await apiFetch<QrRow>(`/api/qr-codes/${original.id}`, { method: 'PATCH', body: patch });
    } catch (e) {
      applyApiError(e);
      setPhase('editing');
      return;
    }
    const staticPayloadChanged = !dynamic && row.target_url !== original.target_url;
    const needsImage = !row.qr_image_url || 'style' in patch || staticPayloadChanged || (!dynamic && 'content' in patch);
    setSavedRow(row);
    setOriginal(row);
    setPhase('saved');
    if (needsImage) await runImageStep(row);
  }

  async function saveBulk() {
    const body = {
      type: type as BulkType,
      items: bulk.items.map(({ title: t, content: c }) => ({ title: t, content: c })),
      style: cleanStyle(style),
      ...organizeInput(org),
    };
    let out: BulkOutcome;
    try {
      out = await apiFetch<BulkOutcome>('/api/qr-codes/bulk', { method: 'POST', body });
    } catch (e) {
      applyApiError(e);
      setPhase('editing');
      return;
    }
    setBulkOutcome(out);
    setPhase('saved');
    if (out.created.length) await runBulkImages(out.created);
  }

  function retryImages() {
    if (isBulk && bulkOutcome) {
      const missing = bulkOutcome.created.filter((r) => !r.qr_image_url);
      if (missing.length) void runBulkImages(missing);
    } else if (savedRow) void runImageStep(savedRow);
  }

  // -------------------------------------------------------------------------
  // Downloads
  // -------------------------------------------------------------------------
  async function download() {
    if (dlBusy) return;
    setDlBusy(true);
    setDlError('');
    try {
      if (isBulk && bulkOutcome) await downloadZip(bulkOutcome.created);
      else if (savedRow) await downloadQr(savedRow, format, px);
      else if (!dynamic && complete && !blocking) await downloadData(data, cleanStyle(style), title.trim() || 'qr', format, px);
    } catch (e) {
      setDlError(e instanceof Error && e.message ? t('Татаж чадсангүй: {message}', { message: e.message }) : t('Татаж чадсангүй. Дахин оролдоно уу.'));
    } finally {
      setDlBusy(false);
    }
  }

  async function downloadZip(rows: QrRow[]) {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const used = new Set<string>();
    setProgress({ label: t('ZIP файл бэлтгэж байна'), done: 0, total: rows.length, cancellable: false });
    try {
      const results = await runPool(rows, POOL, (row) => renderRowFile(row, format, px), {
        onSettled: (done) => setProgress((p) => (p ? { ...p, done } : p)),
      });
      results.forEach((r) => {
        if (!r || !r.ok) return;
        let name = r.value.name;
        const dot = name.lastIndexOf('.');
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : '';
        for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}${ext}`;
        used.add(name.toLowerCase());
        zip.file(name, r.value.blob);
      });
      const failed = results.filter((r) => !r || !r.ok).length;
      const blob = await zip.generateAsync({ type: 'blob' });
      await saveBlob(blob, `${safeFileName(typeLabelForZip(type))}.zip`);
      if (failed) setDlError(t('{failed} кодыг ZIP-д оруулж чадсангүй.', { failed }));
    } finally {
      setProgress(null);
    }
  }

  // -------------------------------------------------------------------------
  // Reset ("Өөр QR үүсгэх" / "Үргэлжлүүлэн засах")
  // -------------------------------------------------------------------------
  function startAnother() {
    abortRef.current?.abort();
    setQrId(newId());
    setTitle('');
    setContentState(emptyContent());
    setProtState(emptyProtection());
    setBulk(EMPTY_BULK);
    setTouched(new Set());
    setTried(false);
    setSummary(null);
    setServerFields({});
    setApiError('');
    setSavedRow(null);
    setBulkOutcome(null);
    setImageError('');
    setDlError('');
    setPhase('editing');
    window.scrollTo({ top: 0 });
    setTimeout(() => document.getElementById('cq-h1')?.focus(), 0);
  }

  function continueEditing() {
    if (savedRow) prefill(savedRow);
    setTried(false);
    setTouched(new Set());
    setSummary(null);
    setImageError('');
    setDlError('');
    setPhase('editing');
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  if (loadState !== 'ready') {
    return (
      <div className="cq-page" aria-busy={loadState === 'loading'}>
        <Link to="/dashboard" className="nav-link hidden md:inline-block">
          {t('← Миний QR кодууд')}
        </Link>
        {loadState === 'loading' && <PageLoader label={t('QR кодыг ачаалж байна…')} />}
        {loadState === 'notfound' && (
          <p role="alert" className="cq-alert cq-alert-danger">
            {t('Энэ QR код олдсонгүй эсвэл танд засах эрх алга.')}
          </p>
        )}
        {loadState === 'error' && (
          <p role="alert" className="cq-alert cq-alert-danger">
            {loadError}
          </p>
        )}
      </div>
    );
  }

  // Only dynamic codes count against the limit; static ones (text, phone, wifi) are free.
  const quotaFull = !isEdit && dynamic && me.qr_limit > 0 && me.qr_count >= me.qr_limit;
  // A type the current plan does not include: shown, but not saved (the code keeps scanning).
  const typeLocked = !planAllowsType(plan, type);
  const expired = isAccountExpired(me);
  const bulkCount = bulk.items.length;
  const saveLabel =
    phase === 'saving'
      ? t('Хадгалж байна…')
      : isBulk
        ? bulkCount
          ? t('{bulkCount} QR код үүсгэх', { bulkCount })
          : t('Эхлээд Excel файлаа оруулна уу')
        : isEdit
          ? t('Өөрчлөлтийг хадгалах')
          : t('Хадгалах');
  const saveDisabled = phase !== 'editing' || quotaFull || expired || typeLocked || (isBulk && !bulkCount);
  const saveHint = expired
    ? t('Эрхийн хугацаа дууссан тул хадгалах боломжгүй. «Миний багц» хэсгээс сунгана уу.')
    : typeLocked
    ? t('«{label}» төрөл {v} багцаас эхэлнэ. «Миний багц» хэсгээс багцаа ахиулна уу.', { label: typeDef(type).label, v: PLAN_NAMES[planForType(type)] })
    : quotaFull
    ? t('Динамик QR кодын хязгаартаа хүрсэн байна. «Миний багц» хэсгээс багцаа ахиулна уу.')
    : anyBusy
      ? t('Файл хуулагдаж дуусахыг хүлээнэ үү.')
      : '';

  const dlLabel = isBulk ? t('Бүгдийг ZIP-ээр татах') : t('{toUpperCase} татах', { toUpperCase: format.toUpperCase() });
  const dlDisabled = isBulk ? !bulkOutcome || bulkOutcome.created.length === 0 : !savedRow && (dynamic || !complete || blocking);
  const dlHint = isBulk
    ? t('Кодууд үүссэний дараа бүгдийг нэг ZIP файлаар татна.')
    : dynamic
      ? t('Засварлах боломжтой кодыг хадгалсны дараа татна. Ингэснээр кодонд жинхэнэ богино холбоос орно.')
      : t('Шууд кодлогдох тул одоо ч татаж болно. Хадгалбал жагсаалтаас дахин татахад хялбар.');

  const savedInfo = (() => {
    if (phase !== 'saved') return null;
    if (isBulk) {
      const n = bulkOutcome?.created.length ?? 0;
      const errs = bulkOutcome?.errors ?? [];
      return {
        heading: t('{n} QR код үүслээ', { n }),
        note: errs.length ? t('{count} мөрийг үүсгэж чадсангүй.', { count: errs.length }) : t('Кодууд таны жагсаалтад нэмэгдлээ.'),
        listHref: '/dashboard',
        onAnother: startAnother,
        imageError,
        onRetryImage: imageError ? retryImages : undefined,
        extra: errs.length ? (
          <details>
            <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>{t('Үүсээгүй мөрүүд')}</summary>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>
              {errs.map((er) => (
                <li key={er.index}>
                  {t('{row}-р мөр: {message}', { row: bulk.items[er.index]?.row ?? er.index + 2, message: tr(er.message) })}
                </li>
              ))}
            </ul>
          </details>
        ) : undefined,
      };
    }
    const row = savedRow;
    if (!row) return null;
    const link = dynamicQrUrl(origin, row.id);
    return {
      heading: t('«{title}» хадгалагдлаа', { title: row.title }),
      note: dynamic
        ? t('Кодонд доорх богино холбоос бичигдсэн. Очих хаяг, хамгаалалтыг хүссэн үедээ засахад хэвлэсэн код хэвээрээ ажиллана.')
        : isEdit
          ? t('Шинэ код үүслээ. Хуучин хэвлэсэн кодын оронд үүнийг ашиглана уу.')
          : t('Код таны жагсаалтад нэмэгдлээ.'),
      detailHref: `/qr/${row.id}`,
      detailLabel: isEdit ? t('QR-ын хуудас руу буцах') : t('Дэлгэрэнгүй харах'),
      listHref: '/dashboard',
      onAnother: isEdit ? continueEditing : startAnother,
      anotherLabel: isEdit ? t('Үргэлжлүүлэн засах') : t('Өөр QR үүсгэх'),
      imageError,
      onRetryImage: imageError ? retryImages : undefined,
      link: dynamic ? link : undefined,
      onCopyLink: dynamic
        ? async () => {
            if (await copyText(link)) toast.success(t('Богино холбоос хуулагдлаа'));
            else toast.error(t('Хуулж чадсангүй. Холбоосыг гараар сонгож хуулна уу.'));
          }
        : undefined,
      onMoreFormats: () => setMoreFormats(true),
    };
  })();

  const minCm = modules ? minPrintCm(modules) : null;
  const previewEl = (
    <QrPreview
      data={deferredData}
      style={deferredStyle}
      size={280}
      label={t('QR кодын урьдчилсан зураг. {l}.', { l: status.l })}
      showQuiet={showQuiet}
      dimmed={!complete}
    />
  );

  return (
    <FieldContext.Provider value={fieldCtx}>
      <div className="cq-page">
        <Link to={isEdit && editId ? `/qr/${editId}` : '/dashboard'} className="nav-link hidden md:inline-block">
          ← {isEdit ? t('QR-ын хуудас') : t('Миний QR кодууд')}
        </Link>
        <header style={{ margin: '12px 0 24px' }}>
          <h1 id="cq-h1" tabIndex={-1} style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.25 }}>
            {isEdit ? t('QR код засах') : t('Шинэ QR код үүсгэх')}
          </h1>
          <p style={{ color: 'var(--color-muted)', marginTop: 6, maxWidth: 640 }}>
            {isEdit
              ? t('Өөрчлөлт бүр баруун талын зурагт шууд харагдана. Хадгалах товч дарахад хадгалагдана.')
              : t('Төрлөө сонгоод агуулгаа оруулна уу. Баруун талын зураг таны өөрчлөлт бүрийг шууд харуулна.')}
          </p>
          {isEdit && typeLocked && (
            <div className="cq-alert" style={{ marginTop: 12 }}>
              <LockNote text={t('«{label}» төрөл {v} багцаас эхэлнэ. Код уншигдсаар байгаа ч засах боломжгүй.', { label: typeDef(type).label, v: PLAN_NAMES[planForType(type)] })} />
            </div>
          )}
          {quotaFull && (
            <p role="alert" className="cq-alert cq-alert-danger" style={{ marginTop: 12 }}>
              {t('QR кодын хязгаартаа ({qr_limit}) хүрсэн байна. Шинэ код үүсгэхийн тулд хуучнаа устгах эсвэл', { qr_limit: me.qr_limit })}{' '}<Link to="/billing">{t('«Миний багц»')}</Link>{' '}{t('хэсгээс багцаа ахиулна уу.')}
            </p>
          )}
        </header>
        <div className="cq-layout">
          <fieldset className="cq-main cq-fieldset" disabled={phase !== 'editing'} onChange={clearServer}>
            <legend className="cq-sr">{t('QR кодын тохиргоо')}</legend>
            <TypePicker value={type} onChange={setType} allowed={me.allowed_qr_types} locked={isEdit} plan={plan} />
            <ContentForm
              me={me}
              qrId={qrId}
              ownerId={original?.user_id ?? me.id}
              type={type}
              title={title}
              setTitle={setTitle}
              content={content}
              setContent={setContent}
              bulk={bulk}
              setBulk={setBulk}
              onBusy={onBusy}
              titleRef={titleRef}
              org={org}
              setOrg={setOrg}
              scanLimit={prot.scanLimit}
            />
            <StyleSection me={me} type={type} title={title} style={style} setStyle={setStyle} preset={preset} setPreset={setPreset} onBusy={onBusy} />
            {!isBulk && (
            <ProtectionSection
              type={type}
              dynamic={dynamic}
              mode={isEdit ? 'edit' : 'create'}
              hadPassword={original?.has_password ?? false}
              scanCount={original ? original.scan_count : null}
              p={prot}
              setP={setProt}
              plan={plan}
            />
            )}
          </fieldset>
          <ProofPreview
            preview={previewEl}
            caption={(style.caption ?? '').trim()}
            showQuiet={showQuiet}
            setShowQuiet={setShowQuiet}
            status={status}
            payloadShown={payloadShown}
            payloadNote={payloadNote}
            checks={checks}
            minCm={minCm}
            format={format}
            setFormat={setFormat}
            px={px}
            setPx={setPx}
            phase={phase}
            summary={summary}
            apiError={apiError}
            onSave={save}
            saveLabel={saveLabel}
            saveDisabled={saveDisabled}
            saveHint={saveHint}
            onDownload={download}
            dlLabel={dlLabel}
            dlDisabled={dlDisabled}
            dlHint={dlHint}
            dlBusy={dlBusy}
            dlError={dlError}
            staticEditWarning={isEdit && !dynamic}
            progress={
              progress
                ? {
                    label: progress.label,
                    done: progress.done,
                    total: progress.total,
                    onCancel: progress.cancellable ? () => abortRef.current?.abort() : undefined,
                  }
                : null
            }
            saved={savedInfo}
          />
        </div>
        <DownloadDialog row={moreFormats && phase === 'saved' ? savedRow : null} onClose={() => setMoreFormats(false)} />
        <div className="cq-mbar" role="region" aria-label={t('Товч үйлдэл')}>
          <div className="cq-mbar-qr" aria-hidden="true">
            <QrPreview data={deferredData} style={deferredStyle} size={52} dimmed={!complete} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 14, fontWeight: 600 }}>{phase === 'saved' ? t('Хадгалагдлаа') : status.l}</p>
            <a href="#pv-h" className="cq-mbar-link" onClick={(e) => {
              e.preventDefault();
              const h = document.getElementById('pv-h');
              h?.scrollIntoView({ block: 'start' });
              h?.focus();
            }}>
              {t('Томоор харах')}
            </a>
          </div>
          {phase === 'saved' ? (
            <button type="button" className="btn btn-p" onClick={download} disabled={dlBusy || dlDisabled}>
              {dlBusy && <BusyMark />}
              {t('Татах')}
            </button>
          ) : (
            <button type="button" className="btn btn-p" onClick={save} disabled={saveDisabled}>
              {phase === 'saving' && <BusyMark />}
              {phase === 'saving' ? t('Хадгалж байна…') : isBulk ? t('Үүсгэх') : t('Хадгалах')}
            </button>
          )}
        </div>
      </div>
    </FieldContext.Provider>
  );
}

export { CreateQRPage };
