import React, { useEffect } from 'react';
import { CenteredPage } from '../../components/AppLayout';
import { Spinner } from '../../components/ui/Spinner';
import { useBootHold } from '../../lib/bootSplash';
import { normalizeHttpUrl } from '../../shared/qr/payloads';

import { t } from '../../shared/i18n';
export function useTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = t('{title} | QR Код Үүсгэгч', { title });
  }, [title]);
}

export function PublicLoading() {
  useBootHold();
  return (
    <div className="min-h-screen grid place-items-center">
      <Spinner label={t('Хуудсыг ачаалж байна…')} />
    </div>
  );
}

export function PublicError({ text, retry }: { text: string; retry: () => void }) {
  useTitle(t('Алдаа гарлаа'));
  return (
    <CenteredPage>
      <div role="alert" className="card p-7 flex flex-col gap-3">
        <h1 className="text-[22px] font-bold m-0">{t('Хуудсыг ачаалж чадсангүй')}</h1>
        <p className="text-ink-2 m-0">{text}</p>
        <button type="button" className="btn btn-p" onClick={retry}>{t('Дахин оролдох')}</button>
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

/**
 * The small «QR Manager» mark under pages of codes whose owner is on Үнэгүй. Paid plans show
 * nothing. Links to the site so people who scan can make their own.
 */
export function MadeWith({ show, color }: { show: boolean | undefined; color?: string }) {
  if (!show) return null;
  return (
    <footer className="text-center text-[13px] px-5 pt-2 pb-7" style={color ? { color } : undefined}>
      <a href="/" className="font-semibold underline-offset-2 hover:underline" style={{ color: color ?? 'var(--color-muted)' }}>
        {t('QR Manager-ээр үүсгэсэн')}
      </a>
    </footer>
  );
}
