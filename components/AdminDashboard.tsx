import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, mapError } from '../lib/api';
import type { QrRow } from '../lib/apiTypes';
import { useMe, useRequiredMe } from '../lib/profile';
import { isDynamicType } from '../shared/qr/payloads';
import type { AdminUser } from '../types';
import { ConfirmDialog } from './ui/Dialog';
import { useToast } from './ui/Toast';
import { Icon } from './ui/icons';
import { Spinner } from './ui/Spinner';
import { DownloadDialog } from './DownloadDialog';
import { EditUserModal } from './EditUserModal';
import { BillingSettingsPanel, ClaimsPanel, UserBillingDialog } from './AdminBilling';
import { PasswordChip, QrThumb, StatusChip } from './QrBits';
import { ablative, daysUntil, deleteText, fmtDate, fmtNum, TYPE_LABELS, typeLabel } from './qrMeta';
import { FilterChips, QrRows, QrSheet, UserRows, UserSheet, matchesQr, matchesUser, type QrFilter, type UserFilter } from './AdminMobileLists';

type Tab = 'users' | 'claims' | 'qrs' | 'billing';
const PAGE = 100;
// Short labels so all four fit one row on a laptop; phones get a 2 × 2 grid instead of a row that scrolls out of sight.
const TABS: [Tab, string][] = [['users', 'Хэрэглэгчид'], ['claims', 'Төлбөр'], ['qrs', 'QR кодууд'], ['billing', 'Тохиргоо']];

export default function AdminDashboard() {
  const id = useId();
  const [tab, setTab] = useState<Tab>('users');
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ users: null, claims: null, qrs: null, billing: null });
  const [pending, setPending] = useState<number | null>(null);

  // How many «Төлсөн» claims wait, shown on the tab from the start.
  useEffect(() => {
    apiFetch<unknown[]>('/api/admin/billing/claims?status=pending').then((r) => setPending(r.length)).catch(() => undefined);
  }, []);

  useEffect(() => {
    document.title = 'Админ | QR Код Үүсгэгч';
  }, []);

  function onTabKey(e: React.KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const idx = TABS.findIndex(([k]) => k === tab);
    const nextIdx = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    const next = TABS[nextIdx][0];
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-6 pt-2">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[31px] leading-tight font-bold tracking-[-0.01em] m-0">Админ</h1>
        <p className="text-ink-2 m-0">Хэрэглэгчийн эрх, төлбөр, квот болон бүх QR кодыг удирдана. «Тохиргоо»-нд дансны мэдээлэл, банкны QR оруулна.</p>
      </div>
      <div role="tablist" aria-label="Админы хэсэг" className="grid grid-cols-2 gap-2 sm:flex sm:gap-1 sm:border-0 sm:border-b sm:border-solid sm:border-line" onKeyDown={onTabKey}>
        {TABS.map(([key, label]) => (
          <button
            key={key}
            ref={(el) => { tabRefs.current[key] = el; }}
            id={`${id}-tab-${key}`}
            role="tab"
            type="button"
            aria-selected={tab === key}
            aria-controls={`${id}-panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => setTab(key)}
            className={`min-h-11 px-3 rounded-lg border border-solid font-semibold cursor-pointer text-[15px] whitespace-nowrap inline-flex items-center justify-center sm:px-4 sm:rounded-none sm:-mb-px sm:border-0 sm:border-b-[3px] sm:bg-transparent ${
              tab === key
                ? 'bg-primary-soft border-primary text-primary-hover sm:border-primary'
                : 'bg-surface border-line text-ink-2 hover:text-ink sm:border-transparent'
            }`}
          >
            {label}
            {key === 'claims' && !!pending && (
              <span className="chip chip-warn ml-2 !py-0" aria-label={`${pending} хүсэлт хүлээгдэж байна`}>{pending}</span>
            )}
          </button>
        ))}
      </div>
      {TABS.map(([key]) => (
        <div key={key} role="tabpanel" id={`${id}-panel-${key}`} aria-labelledby={`${id}-tab-${key}`} hidden={tab !== key}>
          {tab === key &&
            (key === 'users' ? <UsersPanel /> : key === 'claims' ? <ClaimsPanel onPending={setPending} /> : key === 'billing' ? <BillingSettingsPanel /> : <QrsPanel />)}
        </div>
      ))}
    </div>
  );
}

function LoadError({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div role="alert" className="card px-6 py-10 flex flex-col items-center gap-3 text-center">
      <h2 className="text-xl font-bold m-0">Мэдээллийг ачаалж чадсангүй</h2>
      <p className="text-ink-2 m-0">{text}</p>
      <button type="button" className="btn btn-p" onClick={retry}>Дахин оролдох</button>
    </div>
  );
}

function UsersPanel() {
  const me = useRequiredMe();
  const toast = useToast();
  const id = useId();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<{ user: AdminUser | null } | null>(null);
  const [toDelete, setToDelete] = useState<AdminUser | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [billingFor, setBillingFor] = useState<AdminUser | null>(null);
  // Phone view: filter chips and the sheet of the row tapped.
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [sheetUser, setSheetUser] = useState<AdminUser | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setUsers(await apiFetch<AdminUser[]>('/api/admin/users'));
    } catch (err) {
      setError(mapError(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (users ?? []).filter((u) => !needle || u.email.toLowerCase().includes(needle));
  }, [users, q]);

  const mobileUsers = useMemo(() => shown.filter((u) => matchesUser(u, userFilter)), [shown, userFilter]);
  const userFilters = useMemo(
    () =>
      ([['all', 'Бүгд'], ['soon', 'Дуусах дөхсөн'], ['expired', 'Дууссан'], ['admin', 'Админ']] as [UserFilter, string][]).map(([key, text]) => ({
        key,
        text,
        count: shown.filter((u) => matchesUser(u, key)).length,
      })),
    [shown],
  );

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(toDelete.id)}`, { method: 'DELETE' });
      setUsers((list) => (list ?? []).filter((u) => u.id !== toDelete.id));
      toast.success(`${toDelete.email} устгагдлаа`);
      setToDelete(null);
    } catch (err) {
      setDeleteError(mapError(err));
    }
  }

  function onSaved(user: AdminUser | null, created: boolean) {
    setEditing(null);
    if (created) {
      toast.success('Хэрэглэгч бүртгэгдлээ');
      load();
    } else if (user) {
      setUsers((list) => (list ?? []).map((u) => (u.id === user.id ? { ...u, ...user } : u)));
      toast.success('Хэрэглэгчийн эрх шинэчлэгдлээ');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 items-end justify-between">
        <div className="flex-[1_1_280px] max-w-[420px]">
          <label className="lbl" htmlFor={`${id}-q`}>Имэйлээр хайх</label>
          <input id={`${id}-q`} className="in" type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-controls={`${id}-table`} />
        </div>
        <button type="button" className="btn btn-p" onClick={() => setEditing({ user: null })}>
          <Icon name="plus" strokeWidth={2.2} />
          Шинэ хэрэглэгч
        </button>
      </div>

      {error && <LoadError text={error} retry={load} />}
      {!users && !error && <div className="card p-6"><Spinner label="Хэрэглэгчдийг ачаалж байна…" /></div>}

      {users && (
        <>
          <p role="status" className="text-sm text-ink-2 m-0">
            {shown.length === users.length ? `${users.length} хэрэглэгч` : `${ablative(users.length)} ${shown.length} хэрэглэгч харагдаж байна`}
          </p>
          <div className="sm:hidden flex flex-col gap-3">
            <FilterChips label="Хэрэглэгчдийг шүүх" options={userFilters} value={userFilter} onChange={setUserFilter} />
            {mobileUsers.length > 0 ? (
              <UserRows users={mobileUsers} meId={me.id} onOpen={setSheetUser} />
            ) : (
              <p className="card p-6 m-0 text-center text-ink-2">Тохирох хэрэглэгч алга.</p>
            )}
          </div>
          <div className="tbl-wrap hidden sm:block">
            <table id={`${id}-table`} className="tbl min-w-[860px]">
              <caption className="sr-only">Хэрэглэгчид</caption>
              <thead>
                <tr>
                  <th scope="col">Имэйл</th>
                  <th scope="col">Эрх</th>
                  <th scope="col">QR код (ашигласан / хязгаар)</th>
                  <th scope="col">Эрхийн хугацаа</th>
                  <th scope="col"><span className="sr-only">Үйлдэл</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => {
                  const expired = !!u.expires_at && daysUntil(u.expires_at) <= 0;
                  return (
                    <tr key={u.id}>
                      <th scope="row" className="break-all !font-semibold">
                        {u.email}
                        {u.id === me.id && <span className="text-[13px] font-normal text-ink-2"> (та)</span>}
                      </th>
                      <td>{u.role === 'admin' ? <span className="chip chip-warn">Админ</span> : 'Хэрэглэгч'}</td>
                      <td className="tabular-nums">{fmtNum(u.qr_count ?? 0)} / {fmtNum(u.qr_limit)}</td>
                      <td>
                        {u.expires_at ? (
                          <span className="flex flex-col items-start gap-1">
                            <span className="tabular-nums text-sm">{fmtDate(u.expires_at)}</span>
                            {expired && <span className="chip chip-bad"><Icon name="clock" size={13} strokeWidth={2.6} />Дууссан</span>}
                          </span>
                        ) : 'Хугацаагүй'}
                      </td>
                      <td>
                        <div className="flex gap-0.5 justify-end">
                          {u.role !== 'admin' && (
                            <button type="button" className="btn btn-g" onClick={() => setBillingFor(u)} aria-label={`${u.email}: төлбөр, эрх`}>Төлбөр</button>
                          )}
                          <button type="button" className="btn btn-g" onClick={() => setEditing({ user: u })} aria-label={`${u.email}: эрхийг засах`}>Засах</button>
                          {u.id !== me.id && (
                            <button
                              type="button"
                              className="btn btn-g btn-g-danger w-11 !p-0"
                              onClick={() => { setDeleteError(null); setToDelete(u); }}
                              aria-label={`${u.email}: хэрэглэгчийг устгах`}
                            >
                              <Icon name="trash" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <UserSheet
        user={sheetUser}
        meId={me.id}
        onClose={() => setSheetUser(null)}
        onBilling={(u) => { setSheetUser(null); setBillingFor(u); }}
        onEdit={(u) => { setSheetUser(null); setEditing({ user: u }); }}
        onDelete={(u) => { setSheetUser(null); setDeleteError(null); setToDelete(u); }}
      />
      <UserBillingDialog user={billingFor} onClose={() => setBillingFor(null)} onChanged={load} />
      <EditUserModal open={!!editing} user={editing?.user ?? null} selfId={me.id} onClose={() => setEditing(null)} onSaved={onSaved} />
      <ConfirmDialog
        open={!!toDelete}
        title={toDelete ? `${toDelete.email} хэрэглэгчийг устгах уу?` : ''}
        description={toDelete ? `Бүртгэл, түүний ${fmtNum(toDelete.qr_count ?? 0)} QR код, файлууд бүгд устна. Хэвлэсэн кодууд ажиллахаа болино. Энэ үйлдлийг буцаах боломжгүй.` : ''}
        confirmLabel="Устгах"
        danger
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}

type Ask = { kind: 'one'; row: QrRow } | { kind: 'bulk' } | { kind: 'sync' };

function QrsPanel() {
  const { refresh } = useMe();
  const toast = useToast();
  const id = useId();
  const [rows, setRows] = useState<QrRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [toDownload, setToDownload] = useState<QrRow | null>(null);
  // Phone view: filter chips, select mode for bulk delete, and the sheet of the row tapped.
  const [qrFilter, setQrFilter] = useState<QrFilter>('all');
  const [selecting, setSelecting] = useState(false);
  const [sheetRow, setSheetRow] = useState<QrRow | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await apiFetch<QrRow[]>('/api/admin/qr-codes'));
    } catch (err) {
      setError(mapError(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => {
      if (type !== 'all' && r.type !== type) return false;
      if (needle && !`${r.title} ${r.owner_email ?? ''}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, q, type]);
  const visible = filtered.slice(0, limit);
  const mobileFiltered = useMemo(() => filtered.filter((r) => matchesQr(r, qrFilter)), [filtered, qrFilter]);
  const mobileVisible = mobileFiltered.slice(0, limit);
  const qrFilters = useMemo(
    () =>
      ([['all', 'Бүгд'], ['active', 'Идэвхтэй'], ['ended', 'Дууссан, хязгаарт'], ['inactive', 'Идэвхгүй'], ['password', 'Нууц үгтэй']] as [QrFilter, string][])
        .map(([key, text]) => ({ key, text, count: filtered.filter((r) => matchesQr(r, key)).length }))
        .filter((o) => o.key === 'all' || o.count > 0 || o.key === qrFilter),
    [filtered, qrFilter],
  );
  const typesPresent = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.type))), [rows]);
  const visibleSelected = visible.filter((r) => selected.has(r.id)).length;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = visibleSelected > 0 && visibleSelected < visible.length;
  }, [visibleSelected, visible.length]);

  function toggle(rowId: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((s) => {
      const next = new Set(s);
      if (visibleSelected === visible.length) visible.forEach((r) => next.delete(r.id));
      else visible.forEach((r) => next.add(r.id));
      return next;
    });
  }

  async function runAsk() {
    if (!ask) return;
    setAskError(null);
    try {
      if (ask.kind === 'one') {
        await apiFetch(`/api/qr-codes/${encodeURIComponent(ask.row.id)}`, { method: 'DELETE' });
        setRows((list) => (list ?? []).filter((r) => r.id !== ask.row.id));
        setSelected((s) => {
          const n = new Set(s);
          n.delete(ask.row.id);
          return n;
        });
        toast.success(`«${ask.row.title}» устгагдлаа`);
        refresh();
      } else if (ask.kind === 'bulk') {
        const ids = Array.from(selected).slice(0, 500);
        const res = await apiFetch<{ deleted: number }>('/api/admin/qr-codes/bulk-delete', { method: 'POST', body: { ids } });
        setSelected((s) => {
          const n = new Set(s);
          ids.forEach((x) => n.delete(x));
          return n;
        });
        toast.success(`${fmtNum(res?.deleted ?? 0)} QR код устгагдлаа`);
        refresh();
        await load();
      } else {
        const res = await apiFetch<{ updated: number }>('/api/admin/sync-counts', { method: 'POST' });
        toast.success(`${fmtNum(res?.updated ?? 0)} QR кодын уншилтын тоо шинэчлэгдлээ`);
        await load();
      }
      setAsk(null);
    } catch (err) {
      setAskError(mapError(err));
    }
  }

  let askText: { title: string; body: string; label: string; danger: boolean } | null = null;
  if (ask?.kind === 'one') askText = { title: `«${ask.row.title}» кодыг устгах уу?`, body: deleteText(ask.row), label: 'Устгах', danger: true };
  else if (ask?.kind === 'bulk') {
    askText = {
      title: `Сонгосон ${fmtNum(Math.min(selected.size, 500))} QR кодыг устгах уу?`,
      body: `${selected.size > 500 ? 'Нэг удаад 500 хүртэлх кодыг устгана. ' : ''}Засварлах боломжтой кодуудыг уншуулахад «QR код олдсонгүй» гэж харагдаж, статистик нь хамт устна. Энэ үйлдлийг буцаах боломжгүй.`,
      label: 'Устгах',
      danger: true,
    };
  } else if (ask?.kind === 'sync') {
    askText = { title: 'Уншилтын тоог тулгах уу?', body: 'Бүх QR кодын уншилтын тоог уншилтын бүртгэлтэй нь тулгаж шинэчилнэ.', label: 'Тулгах', danger: false };
  }

  return (
    <div className="flex flex-col gap-4">
      <div role="search" className="flex flex-wrap gap-3 items-end">
        <div className="flex-[1_1_280px]">
          <label className="lbl" htmlFor={`${id}-q`}>Нэр эсвэл эзэмшигчийн имэйлээр хайх</label>
          <input id={`${id}-q`} className="in" type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} aria-controls={`${id}-table`} />
        </div>
        <div className="flex-[0_1_220px]">
          <label className="lbl" htmlFor={`${id}-ty`}>Төрөл</label>
          <select id={`${id}-ty`} className="in" value={type} onChange={(e) => { setType(e.target.value); setLimit(PAGE); }}>
            <option value="all">Бүх төрөл</option>
            {typesPresent.map((t) => <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-2 ml-auto">
          <button type="button" className="btn btn-s" onClick={() => { setAskError(null); setAsk({ kind: 'sync' }); }}>Уншилтын тоог тулгах</button>
          <button type="button" className="btn btn-d" disabled={selected.size === 0} onClick={() => { setAskError(null); setAsk({ kind: 'bulk' }); }}>
            Сонгосныг устгах{selected.size ? ` (${fmtNum(selected.size)})` : ''}
          </button>
        </div>
      </div>

      {error && <LoadError text={error} retry={load} />}
      {!rows && !error && <div className="card p-6"><Spinner label="QR кодуудыг ачаалж байна…" /></div>}

      {rows && (
        <>
          <p role="status" className="text-sm text-ink-2 m-0">
            {filtered.length === rows.length ? `${fmtNum(rows.length)} QR код` : `${ablative(rows.length)} ${fmtNum(filtered.length)} QR код олдлоо`}
            {selected.size > 0 ? `. ${fmtNum(selected.size)} сонгосон.` : ''}
          </p>
          <div className="sm:hidden flex flex-col gap-3">
            <FilterChips label="QR кодуудыг шүүх" options={qrFilters} value={qrFilter} onChange={(f) => { setQrFilter(f); setLimit(PAGE); }} />
            <div className="flex items-center gap-2">
              <p className="m-0 flex-1 text-sm text-ink-2">{selecting ? 'Устгах кодуудаа сонгоно уу.' : 'Мөр дээр дарж дэлгэрэнгүйг харна.'}</p>
              <button type="button" className="btn btn-s btn-sm" aria-pressed={selecting} onClick={() => setSelecting((v) => !v)}>
                {selecting ? 'Болих' : 'Сонгох'}
              </button>
            </div>
            {mobileVisible.length > 0 ? (
              <QrRows rows={mobileVisible} selecting={selecting} selected={selected} onToggle={toggle} onOpen={setSheetRow} />
            ) : (
              <p className="card p-6 m-0 text-center text-ink-2">Тохирох QR код олдсонгүй.</p>
            )}
            {mobileFiltered.length > mobileVisible.length && (
              <button type="button" className="btn btn-s self-center" onClick={() => setLimit((l) => l + PAGE)}>
                Цааш үзэх ({fmtNum(mobileFiltered.length - mobileVisible.length)} үлдсэн)
              </button>
            )}
          </div>
          <div className="hidden sm:contents">
          {visible.length > 0 ? (
            <div className="tbl-wrap">
              <table id={`${id}-table`} className="tbl min-w-[1040px]">
                <caption className="sr-only">Бүх хэрэглэгчийн QR кодууд</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-12">
                      <label className="inline-grid place-items-center w-11 h-11 -m-3 cursor-pointer">
                        <input ref={selectAllRef} type="checkbox" className="w-[18px] h-[18px]" checked={visible.length > 0 && visibleSelected === visible.length} onChange={toggleAllVisible} />
                        <span className="sr-only">Харагдаж буй бүх кодыг сонгох</span>
                      </label>
                    </th>
                    <th scope="col">QR код</th>
                    <th scope="col">Эзэмшигч</th>
                    <th scope="col">Төлөв</th>
                    <th scope="col">Уншилт</th>
                    <th scope="col">Үүсгэсэн</th>
                    <th scope="col"><span className="sr-only">Үйлдэл</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <label className="inline-grid place-items-center w-11 h-11 -m-3 cursor-pointer">
                          <input type="checkbox" className="w-[18px] h-[18px]" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                          <span className="sr-only">«{r.title}»-ыг сонгох</span>
                        </label>
                      </td>
                      <th scope="row">
                        <div className="flex gap-3 items-center">
                          <QrThumb row={r} size={44} />
                          <div className="flex flex-col min-w-0">
                            <Link to={`/qr/${r.id}`} className="font-semibold text-ink no-underline hover:underline break-words">{r.title}</Link>
                            <span className="text-[13px] text-ink-2">{typeLabel(r.type)}</span>
                          </div>
                        </div>
                      </th>
                      <td className="break-all text-sm">{r.owner_email ?? '—'}</td>
                      <td>
                        <div className="flex flex-col gap-1 items-start">
                          <StatusChip row={r} />
                          {r.has_password && <PasswordChip />}
                        </div>
                      </td>
                      <td className="tabular-nums">{isDynamicType(r.type) ? fmtNum(r.scan_count) : <span className="text-[13px] text-ink-2">Тоологдохгүй</span>}</td>
                      <td className="tabular-nums text-sm">{fmtDate(r.created_at, r.tz)}</td>
                      <td>
                        <div className="flex gap-0.5 justify-end">
                          <Link className="btn btn-g" to={`/qr/${r.id}`} aria-label={`«${r.title}»-ын дэлгэрэнгүй`}>Дэлгэрэнгүй</Link>
                          <button type="button" className="btn btn-g" onClick={() => setToDownload(r)} aria-label={`«${r.title}»-ыг татах`}>Татах</button>
                          <button type="button" className="btn btn-g btn-g-danger w-11 !p-0" onClick={() => { setAskError(null); setAsk({ kind: 'one', row: r }); }} aria-label={`«${r.title}»-ыг устгах`}>
                            <Icon name="trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="card px-6 py-10 text-center">
              <h2 className="text-xl font-bold m-0">Тохирох QR код олдсонгүй</h2>
            </div>
          )}
          {filtered.length > visible.length && (
            <button type="button" className="btn btn-s self-center" onClick={() => setLimit((l) => l + PAGE)}>
              Цааш үзэх ({fmtNum(filtered.length - visible.length)} үлдсэн)
            </button>
          )}
          </div>
        </>
      )}

      <ConfirmDialog
        open={!!ask}
        title={askText?.title ?? ''}
        description={askText?.body ?? ''}
        confirmLabel={askText?.label ?? ''}
        danger={askText?.danger}
        error={askError}
        onConfirm={runAsk}
        onClose={() => setAsk(null)}
      />
      <QrSheet
        row={sheetRow}
        onClose={() => setSheetRow(null)}
        onDownload={(r) => { setSheetRow(null); setToDownload(r); }}
        onDelete={(r) => { setSheetRow(null); setAskError(null); setAsk({ kind: 'one', row: r }); }}
      />
      <DownloadDialog row={toDownload} onClose={() => setToDownload(null)} />
    </div>
  );
}
