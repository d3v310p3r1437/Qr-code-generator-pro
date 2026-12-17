import { describe, expect, it } from 'vitest';
import { ablSuffix, ablative, tzName, usageText } from './qrMeta';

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
