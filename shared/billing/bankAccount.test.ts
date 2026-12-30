import { describe, expect, it } from 'vitest';
import { bankAccountError, compactAccount, ibanChecksumOk, normalizeAccount } from './bankAccount';

/** Builds a valid MN IBAN for 16 account digits, so the tests do not depend on a real account. */
function mnIban(bban: string): string {
  for (let k = 2; k <= 98; k++) {
    const iban = `MN${String(k).padStart(2, '0')}${bban}`;
    if (ibanChecksumOk(iban)) return iban;
  }
  throw new Error('no check digits');
}

describe('bank account', () => {
  const iban = mnIban('0005005012345678');

  it('accepts plain account numbers with spaces or dashes', () => {
    expect(bankAccountError('5000123456')).toBeNull();
    expect(bankAccountError('5000 1234 56')).toBeNull();
    expect(bankAccountError('5000-1234-56')).toBeNull();
    expect(bankAccountError('12')).not.toBeNull();
  });

  it('accepts a Mongolian IBAN in any case and spacing, and checks its digits', () => {
    expect(iban).toMatch(/^MN\d{18}$/);
    expect(bankAccountError(iban)).toBeNull();
    expect(bankAccountError(iban.toLowerCase())).toBeNull();
    const spaced = iban.replace(/(.{4})/g, '$1 ').trim();
    expect(bankAccountError(spaced)).toBeNull();
    const wrong = iban.slice(0, 4) + (iban[4] === '9' ? '8' : '9') + iban.slice(5);
    expect(bankAccountError(wrong)).toMatch(/шалгах орон/);
    expect(bankAccountError('MN12 3456')).toMatch(/18 оронтой/);
  });

  it('refuses anything else', () => {
    expect(bankAccountError('DE89370400440532013000')).not.toBeNull();
    expect(bankAccountError('5000<script>')).not.toBeNull();
  });

  it('copies without spaces and stores tidy', () => {
    expect(compactAccount('mn12 0005-0050')).toBe('MN1200050050');
    expect(normalizeAccount('  mn12   0005 0050 ')).toBe('MN12 0005 0050');
  });
});
