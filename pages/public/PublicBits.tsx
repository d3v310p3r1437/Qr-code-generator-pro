import React, { useEffect } from 'react';
import { CenteredPage } from '../../components/AppLayout';
import { Spinner } from '../../components/ui/Spinner';
import { useBootHold } from '../../lib/bootSplash';
import { normalizeHttpUrl } from '../../shared/qr/payloads';

export function useTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} | QR Код Үүсгэгч`;
  }, [title]);
}

export function PublicLoading() {
  useBootHold();
  return (
    <div className="min-h-screen grid place-items-center">
      <Spinner label="Хуудсыг ачаалж байна…" />
    </div>
  );
}

export function PublicError({ text, retry }: { text: string; retry: () => void }) {
  useTitle('Алдаа гарлаа');
  return (
    <CenteredPage>
      <div role="alert" className="card p-7 flex flex-col gap-3">
        <h1 className="text-[22px] font-bold m-0">Хуудсыг ачаалж чадсангүй</h1>
        <p className="text-ink-2 m-0">{text}</p>
        <button type="button" className="btn btn-p" onClick={retry}>Дахин оролдох</button>
      </div>
    </CenteredPage>
  );
}

/** https URL only (for images we embed). */
export function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const u = normalizeHttpUrl(value);
  return u && u.startsWith('https://') ? u : null;
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
