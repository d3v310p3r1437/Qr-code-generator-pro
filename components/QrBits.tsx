import React from 'react';
import type { QrRow } from '../lib/apiTypes';
import { Icon, Logo } from './ui/icons';
import { statusInfo } from './qrMeta';

import { t } from '../shared/i18n';
/** Status chip: colour + icon + text, never colour alone. */
export function StatusChip({ row }: { row: QrRow }) {
  const s = statusInfo(row);
  return (
    <span className={`chip chip-${s.tone}`}>
      <Icon name={s.icon} size={13} strokeWidth={2.6} />
      {s.label}
    </span>
  );
}

export function PasswordChip() {
  return (
    <span className="text-[13px] text-ink-2 inline-flex items-center gap-1">
      <Icon name="lock" size={13} strokeWidth={2.2} />
      {t('Нууц үгтэй')}
    </span>
  );
}

/** The saved QR image, or a neutral placeholder when it has not been rendered yet. */
export function QrThumb({ row, size = 56, alt = '' }: { row: Pick<QrRow, 'qr_image_url'>; size?: number; alt?: string }) {
  const src = row.qr_image_url && /^https:\/\//i.test(row.qr_image_url) ? row.qr_image_url : null;
  return (
    <span
      className="flex-none inline-grid place-items-center bg-white border border-line rounded-md overflow-hidden"
      style={{ width: size, height: size }}
    >
      {src ? (
        <img src={src} alt={alt} width={size} height={size} loading="lazy" decoding="async" className="block w-full h-full object-contain" />
      ) : (
        <>
          <Logo size={Math.round(size * 0.6)} muted />
          {alt && <span className="sr-only">{t('{alt}: зураг хараахан үүсээгүй', { alt })}</span>}
        </>
      )}
    </span>
  );
}
