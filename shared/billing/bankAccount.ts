import { t } from '../i18n';
/**
 * Bank account numbers people transfer to. Shared by the admin form and the
 * server so both accept the same thing: a plain account number (digits, with
 * optional spaces or dashes) or a Mongolian IBAN, MN + 2 check digits + 16
 * digits (20 characters), as banks print it, with or without spaces.
 */

/** Without spaces or dashes, upper case: what goes on the clipboard. */
export function compactAccount(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase();
}

/** ISO 13616 check: move the first four characters to the end, letters to numbers, remainder mod 97 must be 1. */
export function ibanChecksumOk(iban: string): boolean {
  const s = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of s) {
    const code = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of code) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

/** Null when the value is acceptable, otherwise a Mongolian message for the form. */
export function bankAccountError(value: string): string | null {
  const v = value.trim().toUpperCase();
  if (!/^[0-9A-Z][0-9A-Z -]*$/.test(v)) return t('Зөвхөн үсэг, тоо, зай эсвэл зураас бичнэ үү.');
  const c = compactAccount(v);
  if (c.startsWith('MN')) {
    if (!/^MN[0-9]{18}$/.test(c)) return t('IBAN нь MN, дараа нь 18 оронтой тоо байна (жишээ нь MN12 0005 0050 1234 5678).');
    if (!ibanChecksumOk(c)) return t('IBAN-ы шалгах орон таарахгүй байна. Дугаараа дахин шалгана уу.');
    return null;
  }
  if (!/^[0-9]{4,30}$/.test(c)) return t('Дансны дугаар 4–30 оронтой тоо, эсвэл MN-ээр эхэлсэн IBAN байна.');
  return null;
}

/** How the number is stored and shown: trimmed, upper case, single spaces. */
export function normalizeAccount(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, ' ');
}
