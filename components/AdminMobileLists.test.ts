import { describe, expect, it } from 'vitest';
import { matchesQr, matchesUser, userState } from './AdminMobileLists';

const day = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * day).toISOString();
const user = (over: Record<string, unknown>) =>
  ({ id: 'u', email: 'a@b.mn', role: 'user', qr_limit: 30, qr_count: 1, allowed_qr_types: null, expires_at: null, ...over }) as any;
const qr = (over: Record<string, unknown>) =>
  ({ id: 'q', title: 'A', type: 'url', is_active: true, expires_at: null, scan_limit: null, scan_count: 0, has_password: false, ...over }) as any;

describe('admin phone lists', () => {
  it('sorts users into expiring soon, expired and the rest', () => {
    expect(userState(user({ expires_at: iso(5) }))).toBe('soon');
    expect(userState(user({ expires_at: iso(40) }))).toBe('ok');
    expect(userState(user({ expires_at: iso(-1) }))).toBe('expired');
    expect(userState(user({ expires_at: null }))).toBe('ok');
    expect(userState(user({ role: 'admin', expires_at: iso(-1) }))).toBe('ok');
    expect(matchesUser(user({ role: 'admin' }), 'admin')).toBe(true);
    expect(matchesUser(user({ expires_at: iso(-3) }), 'expired')).toBe(true);
    expect(matchesUser(user({ expires_at: iso(-3) }), 'soon')).toBe(false);
  });

  it('filters QR codes by state and password', () => {
    expect(matchesQr(qr({}), 'active')).toBe(true);
    expect(matchesQr(qr({ expires_at: iso(-1) }), 'ended')).toBe(true);
    expect(matchesQr(qr({ scan_limit: 5, scan_count: 5 }), 'ended')).toBe(true);
    expect(matchesQr(qr({ is_active: false }), 'inactive')).toBe(true);
    expect(matchesQr(qr({ has_password: true }), 'password')).toBe(true);
    expect(matchesQr(qr({}), 'password')).toBe(false);
  });
});
