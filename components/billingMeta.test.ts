import { describe, expect, it } from 'vitest';
import { accountNotice, claimStatusLabel, claimWhat, eventLabel, fmtMnt, isAccountExpired, monthsLabel, revenue, statusLabel } from './billingMeta';

const DAY = 86_400_000;
const now = Date.parse('2027-01-10T00:00:00Z');
const at = (days: number) => new Date(now + days * DAY).toISOString();

describe('billingMeta', () => {
  it('formats money and terms', () => {
    expect(fmtMnt(29900)).toBe('29,900₮');
    expect(fmtMnt(299000)).toBe('299,000₮');
    expect(monthsLabel(3)).toBe('3 сар');
    expect(monthsLabel(12)).toBe('12 сар (2 сар үнэгүй)');
  });

  it('labels statuses', () => {
    expect(statusLabel('expired')).toEqual({ text: 'Хугацаа дууссан', tone: 'bad' });
    expect(statusLabel('trial').tone).toBe('ok');
    expect(claimStatusLabel('pending')).toEqual({ text: 'Шалгагдаж байна', tone: 'warn' });
    const name = (c: string) => ({ basic: 'Энгийн', business: 'Бизнес' })[c] ?? c;
    expect(claimWhat({ kind: 'renew', plan_code: 'basic', months: 3 }, name)).toBe('Энгийн, 3 сар');
    expect(claimWhat({ kind: 'upgrade', plan_code: 'business', months: 0 }, name)).toBe('Бизнес руу ахиулах');
  });

  it('warns a week ahead and when expired, never admins or open-ended accounts', () => {
    expect(accountNotice({ role: 'user', expires_at: at(30) }, now)).toBeNull();
    expect(accountNotice({ role: 'user', expires_at: at(5) }, now)).toEqual({ tone: 'warn', text: 'Эрхийн хугацаа 5 хоногийн дараа дуусна.' });
    expect(accountNotice({ role: 'user', expires_at: at(-1) }, now)?.tone).toBe('bad');
    expect(accountNotice({ role: 'admin', expires_at: at(-1) }, now)).toBeNull();
    expect(accountNotice({ role: 'user', expires_at: null }, now)).toBeNull();
  });

  it('locks create and edit only for an expired non-admin', () => {
    expect(isAccountExpired({ role: 'user', expires_at: at(-1) }, now)).toBe(true);
    expect(isAccountExpired({ role: 'user', expires_at: at(1) }, now)).toBe(false);
    expect(isAccountExpired({ role: 'admin', expires_at: at(-1) }, now)).toBe(false);
  });

  it('adds up real payments for the month (Ulaanbaatar time) and in total', () => {
    const nowUb = new Date('2027-02-10T04:00:00Z');
    const claims = [
      { status: 'approved', paid_mnt: 9000, amount_mnt: 9900, decided_at: '2027-02-01T03:00:00Z' },
      // 31 Jan 17:00 UTC is already 1 Feb in Ulaanbaatar.
      { status: 'approved', paid_mnt: null, amount_mnt: 29900, decided_at: '2027-01-31T17:00:00Z' },
      { status: 'approved', paid_mnt: 9900, amount_mnt: 9900, decided_at: '2027-01-15T03:00:00Z' },
      { status: 'rejected', paid_mnt: null, amount_mnt: 50000, decided_at: '2027-02-02T03:00:00Z' },
    ];
    expect(revenue(claims, nowUb)).toEqual({ month: 38900, total: 48800 });
  });

  it('names every history event', () => {
    for (const t of ['start', 'trial', 'claim', 'cancel', 'approve', 'reject', 'bonus', 'suspend', 'resume', 'revoke', 'restore', 'manual']) {
      expect(eventLabel(t)).not.toBe(t);
    }
  });
});
