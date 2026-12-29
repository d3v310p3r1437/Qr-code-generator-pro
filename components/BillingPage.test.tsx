import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { matchRoute } from '../lib/routes';
import { TransferDetails } from './BillingPage';
import { ToastProvider } from './ui/Toast';

describe('billing page', () => {
  it('is a signed-in page that loads its own chunk', () => {
    expect(matchRoute('/billing')).toEqual({ kind: 'signed-in', pages: ['session', 'requireAuth', 'billing'], list: false });
  });

  it('shows the exact amount, the account and the reference to write', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <TransferDetails
          payment={{ bank_name: 'Хаан банк', account_number: '5000 1234 56', account_holder: 'Б. Бат', support_phone: '99112233', bank_qr_url: 'https://x.supabase.co/storage/v1/object/public/qrcodes/billing/qr.png' }}
          amount={29700}
          reference="QR-ABCDEF"
        />
      </ToastProvider>,
    );
    expect(html).toContain('29,700₮');
    expect(html).toContain('5000 1234 56');
    expect(html).toContain('Б. Бат');
    expect(html).toContain('QR-ABCDEF');
    expect(html).toContain('billing/qr.png');
    expect(html).toContain('99112233');
  });

  it('leaves out the QR picture and phone when the admin has not set them', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <TransferDetails payment={{ bank_name: null, account_number: '5000123456', account_holder: null, support_phone: null, bank_qr_url: null }} amount={9900} reference="QR-ABCDEF" />
      </ToastProvider>,
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('залгана');
    expect(html).toContain('9,900₮');
  });
});
