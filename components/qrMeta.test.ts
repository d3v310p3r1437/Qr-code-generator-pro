import { describe, expect, it } from 'vitest';
import { ablSuffix, ablative, qrSoon, statusInfo, tzName, usageText } from './qrMeta';

describe('ablSuffix', () => {
  it('follows the vowel of the spoken number', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(ablSuffix)).toEqual(['ээс', 'оос', 'аас', 'өөс', 'аас', 'аас', 'оос', 'аас', 'өөс']);
    expect([10, 20, 30, 40, 50, 60, 70, 80, 90].map(ablSuffix)).toEqual(['аас', 'иос', 'аас', 'өөс', 'иас', 'аас', 'аас', 'аас', 'өөс']);
  });
  it('handles hundreds and thousands', () => {
    expect(ablative(100)).toBe('100-гаас');
    expect(ablative(500)).toBe('500-гаас');
    expect(ablative(1000)).toBe('1 000-аас');
    expect(ablative(25)).toBe('25-аас');
  });
});

describe('usageText', () => {
  it('shows the limit, or no limit when it is 0', () => {
    expect(usageText(10, 3)).toBe('10-аас 3 ашигласан');
    expect(usageText(0, 7)).toBe('7 QR, хязгааргүй');
  });
});

describe('tzName', () => {
  it('names zones in Mongolian', () => {
    expect(tzName('Asia/Ulaanbaatar')).toBe('Улаанбаатар');
    expect(tzName(null)).toBe('Улаанбаатар');
    expect(tzName('America/Los_Angeles')).toBe('Los Angeles');
  });
});

describe('qrSoon', () => {
  const now = Date.parse('2027-01-10T00:00:00Z');
  const base = { type: 'url' as const, is_active: true, expires_at: null as string | null, scan_limit: null as number | null, scan_count: 0 };

  it('warns when the end date is within 7 days', () => {
    expect(qrSoon({ ...base, expires_at: '2027-01-13T00:00:00Z' }, now)).toEqual({ kind: 'expiry', days: 3 });
    expect(qrSoon({ ...base, expires_at: '2027-01-17T00:00:00Z' }, now)).toEqual({ kind: 'expiry', days: 7 });
    expect(qrSoon({ ...base, expires_at: '2027-01-18T00:00:01Z' }, now)).toBeNull();
    expect(qrSoon({ ...base, expires_at: '2027-01-10T05:00:00Z' }, now)).toEqual({ kind: 'expiry', days: 1 });
  });

  it('warns at 90% of the scan limit', () => {
    expect(qrSoon({ ...base, scan_limit: 100, scan_count: 89 }, now)).toBeNull();
    expect(qrSoon({ ...base, scan_limit: 100, scan_count: 90 }, now)).toEqual({ kind: 'limit', left: 10 });
    expect(qrSoon({ ...base, scan_limit: 5, scan_count: 4 }, now)).toBeNull();
    expect(qrSoon({ ...base, scan_limit: 5, scan_count: 5 }, now)).toBeNull();
    expect(qrSoon({ ...base, scan_limit: 10, scan_count: 9 }, now)).toEqual({ kind: 'limit', left: 1 });
  });

  it('says nothing for codes that stopped, are paused or are static', () => {
    expect(qrSoon({ ...base, expires_at: '2027-01-09T00:00:00Z' }, now)).toBeNull();
    expect(qrSoon({ ...base, is_active: false, expires_at: '2027-01-12T00:00:00Z' }, now)).toBeNull();
    expect(qrSoon({ ...base, type: 'text' as never, expires_at: '2027-01-12T00:00:00Z' }, now)).toBeNull();
  });

  it('shows a yellow chip with what is left', () => {
    const row = { ...base, id: 'x', title: 'x', scan_limit: 10, scan_count: 9 } as never;
    expect(statusInfo(row, now)).toMatchObject({ tone: 'warn', icon: 'stop', label: '1 уншилт үлдсэн' });
  });
});
