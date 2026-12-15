import React, { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { CenteredPage } from '../../components/AppLayout';
import { Icon } from '../../components/ui/icons';
import { isUuid } from '../../components/qrMeta';
import { errorPath } from './usePublicQr';
import { useTitle } from './PublicBits';

const WRONG = 'Нууц үг таарсангүй. Том, жижиг үсгийг шалгаад дахин оролдоно уу.';
const LIMIT = 'Олон удаа буруу оруулсан тул 15 минутын дараа дахин оролдоно уу.';

export default function SecureQR() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const fid = useId();
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useTitle('Нууц үгтэй QR код');

  useEffect(() => {
    if (!isUuid(id)) navigate(errorPath('not_found'), { replace: true });
    else inputRef.current?.focus();
  }, [id, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!id || busy) return;
    if (!pw) {
      setErr('Нууц үгээ оруулна уу.');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/public/qr-codes/${encodeURIComponent(id)}/unlock`, { method: 'POST', body: { password: pw }, auth: false });
      setOpen(true);
      setPw('');
      // The signed httpOnly cookie now lets the scan link through.
      window.location.replace(`/r/${encodeURIComponent(id)}`);
    } catch (e2) {
      const code = e2 instanceof ApiError ? e2.code : 'server_error';
      const status = e2 instanceof ApiError ? e2.status : 0;
      if (code === 'rate_limited' || status === 429) setErr(LIMIT);
      else if (code === 'wrong_password' || status === 401) setErr(WRONG);
      else if (code === 'not_found' || status === 404) return navigate(errorPath('not_found'), { replace: true });
      else if (code === 'expired') return navigate(errorPath('expired'), { replace: true });
      else if (code === 'limit_reached') return navigate(errorPath('limit'), { replace: true });
      else if (code === 'network') setErr('Сүлжээний алдаа гарлаа. Интернэтээ шалгаад дахин оролдоно уу.');
      else setErr('Системд алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.');
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <CenteredPage footer="QR Код Үүсгэгчээр хамгаалагдсан холбоос">
      {open ? (
        <div role="status" className="bg-surface border border-line rounded-[14px] px-[22px] py-7 flex flex-col gap-3.5">
          <span aria-hidden="true" className="inline-flex w-[52px] h-[52px] rounded-xl bg-success-soft text-success items-center justify-center">
            <Icon name="ok" size={26} strokeWidth={2.4} />
          </span>
          <h1 className="text-[22px] font-bold m-0">Нууц үг зөв байна</h1>
          <p className="text-ink-2 m-0">Таныг шилжүүлж байна. Автоматаар нээгдэхгүй бол доорх товчийг дарна уу.</p>
          <a className="btn btn-p min-h-12" href={`/r/${encodeURIComponent(id ?? '')}`}>Хуудсыг нээх</a>
        </div>
      ) : (
        <form onSubmit={submit} noValidate aria-labelledby={`${fid}-h`} className="bg-surface border border-line rounded-[14px] px-[22px] py-7 flex flex-col gap-4">
          <span aria-hidden="true" className="inline-flex w-[52px] h-[52px] rounded-xl bg-primary-tint text-primary items-center justify-center">
            <Icon name="lock" size={26} />
          </span>
          <div className="flex flex-col gap-1.5">
            <h1 id={`${fid}-h`} className="text-[22px] font-bold leading-tight m-0">Энэ QR код нууц үгээр хамгаалагдсан</h1>
            <p className="text-ink-2 m-0">Нээхийн тулд кодын эзний өгсөн нууц үгийг оруулна уу.</p>
          </div>
          <div>
            <label htmlFor={`${fid}-pw`} className="lbl">Нууц үг</label>
            <div className="flex">
              <input
                ref={inputRef}
                id={`${fid}-pw`}
                className="in min-h-12 !rounded-r-none"
                type={show ? 'text' : 'password'}
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={err ? true : undefined}
                aria-describedby={`${fid}-e`}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-pressed={show}
                aria-controls={`${fid}-pw`}
                className="font-semibold text-sm min-h-12 min-w-[92px] px-3 border border-field border-l-0 rounded-r-lg bg-white text-ink cursor-pointer hover:bg-hover"
              >
                {show ? 'Нуух' : 'Харуулах'}
              </button>
            </div>
            <div id={`${fid}-e`} role="alert">
              {err && <p className="text-sm text-danger font-semibold mt-2 mb-0">{err}</p>}
            </div>
          </div>
          <button type="submit" className="btn btn-p min-h-12" disabled={busy} aria-busy={busy}>{busy ? 'Шалгаж байна…' : 'Нээх'}</button>
          <p className="text-[13px] text-muted m-0">Нууц үгээ мэдэхгүй бол энэ QR кодыг байршуулсан байгууллагаас асууна уу.</p>
        </form>
      )}
    </CenteredPage>
  );
}
