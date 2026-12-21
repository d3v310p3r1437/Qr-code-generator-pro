import { describe, expect, it } from 'vitest';
import { hidesTabs, screenTitle } from './AppLayout';

describe('app shell routes', () => {
  it('gives inner screens a title (and so a back button)', () => {
    expect(screenTitle('/create')).toBe('Шинэ QR код');
    expect(screenTitle('/qr/abc')).toBe('QR кодын дэлгэрэнгүй');
    expect(screenTitle('/qr/abc/edit')).toBe('QR код засах');
  });

  it('keeps the logo on tab screens', () => {
    for (const p of ['/dashboard', '/settings', '/admin']) expect(screenTitle(p)).toBeNull();
  });

  it('hides the bottom tabs only on the create and edit forms', () => {
    expect(hidesTabs('/create')).toBe(true);
    expect(hidesTabs('/qr/abc/edit')).toBe(true);
    expect(hidesTabs('/qr/abc')).toBe(false);
    expect(hidesTabs('/dashboard')).toBe(false);
  });
});
