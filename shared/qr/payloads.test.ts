import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  buildICalendar,
  storageKeyName,
  buildStaticPayload,
  buildTelPayload,
  buildTextPayload,
  buildVCard,
  buildWifiPayload,
  contrastRatio,
  dynamicQrUrl,
  errorCorrectionFor,
  foldLine,
  normalizeHttpUrl,
  normalizePhone,
  parseDateTimeInZone,
  pickRoutedUrl,
  scanChecks,
  type EcLevel,
} from './payloads';

/**
 * Renders `text` to a QR matrix with the `qrcode` package, paints it to an
 * RGBA buffer with a 4-module quiet zone, and decodes it back with jsQR.
 * Returns the decoded string, so a test proves the payload survives a scan.
 */
function roundTrip(text: string, level: EcLevel = 'M', opts: { fg?: [number, number, number]; bg?: [number, number, number]; logoRatio?: number } = {}): string | null {
  const qr = QRCode.create(text, { errorCorrectionLevel: level });
  const n = qr.modules.size;
  const scale = 6;
  const quiet = 4;
  const size = (n + quiet * 2) * scale;
  const fg = opts.fg ?? [0, 0, 0];
  const bg = opts.bg ?? [255, 255, 255];
  const data = new Uint8ClampedArray(size * size * 4);
  const logoPx = opts.logoRatio ? Math.floor(n * scale * opts.logoRatio) : 0;
  const logoStart = Math.floor((size - logoPx) / 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const mx = Math.floor(x / scale) - quiet;
      const my = Math.floor(y / scale) - quiet;
      let dark = mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.get(my, mx) === 1;
      // Simulated logo: a solid light plate in the middle of the code.
      if (logoPx && x >= logoStart && x < logoStart + logoPx && y >= logoStart && y < logoStart + logoPx) dark = false;
      const c = dark ? fg : bg;
      const i = (y * size + x) * 4;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  const result = jsQR(data, size, size, { inversionAttempts: 'dontInvert' });
  return result ? new TextDecoder().decode(new Uint8Array(result.binaryData)) : null;
}

describe('URL', () => {
  it('adds https and keeps valid http(s) URLs', () => {
    expect(normalizeHttpUrl('example.mn')).toBe('https://example.mn/');
    expect(normalizeHttpUrl('http://example.mn/a?b=1&c=д')).toBe('http://example.mn/a?b=1&c=%D0%B4');
    expect(normalizeHttpUrl('https://монгол.мн/хуудас')).toMatch(/^https:\/\/xn--/);
  });
  it('rejects unsafe or broken input', () => {
    for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', '', ' ', '#', 'not a url', 'https://user:pw@example.mn', 'https://intranet', 'ftp://example.mn']) {
      expect(normalizeHttpUrl(bad), bad).toBeNull();
    }
  });
  it('dynamic link round-trips through a QR', () => {
    const link = dynamicQrUrl('https://qr.example.mn/', '3f1c2a64-8a3e-4c7b-9d1e-2b7f0a1c9e55');
    expect(link).toBe('https://qr.example.mn/r/3f1c2a64-8a3e-4c7b-9d1e-2b7f0a1c9e55');
    expect(roundTrip(link)).toBe(link);
  });
});

describe('phone (RFC 3966 tel:)', () => {
  it('normalizes separators and keeps the plus sign', () => {
    expect(normalizePhone('+976 9911-2233')).toBe('+97699112233');
    expect(normalizePhone('(976) 99.11.22.33')).toBe('97699112233');
    expect(buildTelPayload('9911 2233')).toBe('tel:99112233');
  });
  it('rejects letters, empty input and too many digits', () => {
    expect(normalizePhone('call me')).toBeNull();
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('1234567890123456')).toBeNull();
    expect(() => buildTelPayload('abc')).toThrow();
  });
  it('round-trips through a QR', () => {
    expect(roundTrip(buildTelPayload('+976 9911 2233'))).toBe('tel:+97699112233');
  });
});

describe('Wi-Fi', () => {
  it('escapes special characters in SSID and password', () => {
    const p = buildWifiPayload({ ssid: 'Cafe;Wi,Fi:"1"\\', password: 'p@ss;w:rd,"x"\\', encryption: 'WPA' });
    expect(p).toBe('WIFI:T:WPA;S:Cafe\\;Wi\\,Fi\\:\\"1\\"\\\\;P:p@ss\\;w\\:rd\\,\\"x\\"\\\\;;');
    expect(roundTrip(p)).toBe(p);
  });
  it('omits the password for open networks and marks hidden ones', () => {
    expect(buildWifiPayload({ ssid: 'Guest', encryption: 'nopass', hidden: true })).toBe('WIFI:T:nopass;S:Guest;H:true;;');
  });
  it('validates WPA password length and required fields', () => {
    expect(() => buildWifiPayload({ ssid: 'x', password: 'short', encryption: 'WPA' })).toThrow();
    expect(() => buildWifiPayload({ ssid: '', password: '12345678', encryption: 'WPA' })).toThrow();
    expect(() => buildWifiPayload({ ssid: 'x', password: '', encryption: 'WEP' })).toThrow();
  });
  it('keeps Mongolian SSIDs intact through a scan', () => {
    const p = buildWifiPayload({ ssid: 'Хангай кофе', password: 'нууцүг123', encryption: 'WPA' });
    expect(roundTrip(p)).toBe(p);
  });
});

describe('text', () => {
  it('round-trips Cyrillic, emoji and newlines', () => {
    const t = 'Сайн байна уу! 👋\nДэлгэрэнгүйг эндээс.';
    expect(roundTrip(buildTextPayload(t))).toBe(t);
  });
  it('enforces the 300-character limit and rejects empty text', () => {
    expect(() => buildTextPayload('а'.repeat(301))).toThrow();
    expect(buildTextPayload('а'.repeat(300))).toHaveLength(300);
    expect(() => buildTextPayload('   ')).toThrow();
  });
  it('a 300-character Cyrillic text still fits in a scannable code with a logo', () => {
    const t = 'ө'.repeat(300);
    expect(roundTrip(t, 'H', { logoRatio: 0.2 })).toBe(t);
  });
});

describe('vCard 3.0', () => {
  const card = buildVCard({
    firstName: 'Бат',
    lastName: 'Дорж',
    organization: 'Хангай, ХХК',
    department: 'Борлуулалт',
    title: 'Менежер; ахлах',
    phone: '7011 2233',
    personalPhone: '+976 9911 2233',
    email: 'bat@example.mn',
    website: 'example.mn',
    address: 'СБД, 1-р хороо\nБарилга 5',
  });

  it('uses CRLF line endings and the required properties', () => {
    expect(card.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\n')).toBe(true);
    expect(card.endsWith('END:VCARD\r\n')).toBe(true);
    expect(card).not.toMatch(/[^\r]\n/);
    const unfolded = card.replace(/\r\n /g, '');
    expect(unfolded).toContain('N:Дорж;Бат;;;\r\n');
    expect(unfolded).toContain('FN:Бат Дорж\r\n');
    expect(unfolded).toContain('ORG:Хангай\\, ХХК;Борлуулалт\r\n');
    expect(unfolded).toContain('TITLE:Менежер\\; ахлах\r\n');
    expect(unfolded).toContain('TEL;TYPE=CELL,VOICE:+97699112233\r\n');
    expect(unfolded).toContain('TEL;TYPE=WORK,VOICE:70112233\r\n');
    expect(unfolded).toContain('EMAIL;TYPE=INTERNET,PREF:bat@example.mn\r\n');
    expect(unfolded).toContain('URL:https://example.mn/\r\n');
    expect(unfolded).toContain('ADR;TYPE=WORK:;;СБД\\, 1-р хороо\\nБарилга 5;;;;\r\n');
  });
  it('folds every physical line to 75 octets or fewer', () => {
    const long = buildVCard({ firstName: 'А', note: 'Урт тэмдэглэл '.repeat(20) });
    for (const line of long.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(long.replace(/\r\n /g, '')).toContain(`NOTE:${'Урт тэмдэглэл '.repeat(20).trim()}`);
  });
  it('omits empty fields instead of writing blank properties', () => {
    const min = buildVCard({ firstName: 'Сараа' });
    expect(min).toBe('BEGIN:VCARD\r\nVERSION:3.0\r\nN:;Сараа;;;\r\nFN:Сараа\r\nEND:VCARD\r\n');
  });
  it('rejects invalid email, phone and website', () => {
    expect(() => buildVCard({ firstName: 'A', email: 'not-an-email' })).toThrow();
    expect(() => buildVCard({ firstName: 'A', phone: 'abc' })).toThrow();
    expect(() => buildVCard({ firstName: 'A', website: 'javascript:alert(1)' })).toThrow();
    expect(() => buildVCard({})).toThrow();
  });
  it('a full card still fits in a scannable QR (offline contact fallback)', () => {
    expect(roundTrip(card, 'M')).toBe(card);
  });
  it('foldLine never splits a multi-byte character', () => {
    const folded = foldLine('X:' + 'ү'.repeat(100));
    expect(folded.replace(/\r\n /g, '')).toBe('X:' + 'ү'.repeat(100));
  });
});

describe('iCalendar event', () => {
  const now = new Date('2026-12-15T00:00:00Z');
  it('treats local times as Asia/Ulaanbaatar and writes UTC', () => {
    const ics = buildICalendar(
      { title: 'Шинэ жилийн үдэшлэг', location: 'УБ, Төв талбай', description: 'Хувцас: албан ёсны;\nОрох: үнэгүй', startDate: '2026-12-31T20:00', endDate: '2027-01-01T02:00' },
      { uid: 'abc@qr.example.mn', now },
    );
    const u = ics.replace(/\r\n /g, '');
    expect(u.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:')).toBe(true);
    expect(u).toContain('UID:abc@qr.example.mn\r\n');
    expect(u).toContain('DTSTAMP:20261215T000000Z\r\n');
    expect(u).toContain('DTSTART:20261231T120000Z\r\n');
    expect(u).toContain('DTEND:20261231T180000Z\r\n');
    expect(u).toContain('SUMMARY:Шинэ жилийн үдэшлэг\r\n');
    expect(u).toContain('LOCATION:УБ\\, Төв талбай\r\n');
    expect(u).toContain('DESCRIPTION:Хувцас: албан ёсны\\;\\nОрох: үнэгүй\r\n');
    expect(u.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n')).toBe(true);
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
  it('honours explicit offsets and other zones', () => {
    expect(parseDateTimeInZone('2026-06-01T09:00:00+08:00')?.toISOString()).toBe('2026-06-01T01:00:00.000Z');
    expect(parseDateTimeInZone('2026-06-01T09:00', 'Europe/Berlin')?.toISOString()).toBe('2026-06-01T07:00:00.000Z');
    expect(parseDateTimeInZone('2026-01-01T09:00', 'Europe/Berlin')?.toISOString()).toBe('2026-01-01T08:00:00.000Z');
  });
  it('rejects an end before the start and missing fields', () => {
    expect(() => buildICalendar({ title: 'x', startDate: '2026-12-31T20:00', endDate: '2026-12-31T19:00' }, { uid: 'u' })).toThrow();
    expect(() => buildICalendar({ title: '', startDate: '2026-12-31T20:00', endDate: '2026-12-31T21:00' }, { uid: 'u' })).toThrow();
    expect(() => buildICalendar({ title: 'x', startDate: 'tomorrow', endDate: '2026-12-31T21:00' }, { uid: 'u' })).toThrow();
  });
});

describe('time-based routing', () => {
  const rules = [
    { startTime: '08:00', endTime: '12:00', url: 'https://example.mn/ugluu' },
    { startTime: '22:00', endTime: '06:00', url: 'https://example.mn/shunu' },
  ];
  it('uses the QR time zone, not the server clock', () => {
    // 01:30 UTC = 09:30 in Ulaanbaatar
    expect(pickRoutedUrl(rules, new Date('2026-12-15T01:30:00Z'))).toBe('https://example.mn/ugluu');
  });
  it('supports windows that cross midnight', () => {
    expect(pickRoutedUrl(rules, new Date('2026-12-15T15:00:00Z'))).toBe('https://example.mn/shunu'); // 23:00
    expect(pickRoutedUrl(rules, new Date('2026-12-15T19:00:00Z'))).toBe('https://example.mn/shunu'); // 03:00
    expect(pickRoutedUrl(rules, new Date('2026-12-15T06:00:00Z'))).toBeNull(); // 14:00
  });
  it('skips rules with unsafe URLs', () => {
    expect(pickRoutedUrl([{ startTime: '00:00', endTime: '23:59', url: 'javascript:alert(1)' }], new Date())).toBeNull();
  });
});

describe('rendering rules', () => {
  it('uses H with a logo and M without', () => {
    expect(errorCorrectionFor(true)).toBe('H');
    expect(errorCorrectionFor(false)).toBe('M');
  });
  it('a dynamic link stays scannable under a 22% logo at level H', () => {
    const link = dynamicQrUrl('https://qr.example.mn', '3f1c2a64-8a3e-4c7b-9d1e-2b7f0a1c9e55');
    expect(roundTrip(link, 'H', { logoRatio: 0.22 })).toBe(link);
  });
  it('the fixed colour presets meet 4.5:1 and decode', () => {
    const presets: Array<[string, string]> = [
      ['#000000', '#ffffff'], ['#1e293b', '#ffffff'], ['#1d4ed8', '#f0f9ff'], ['#064e3b', '#f0fdf4'],
      ['#9a3412', '#fff7ed'], ['#6d28d9', '#f5f3ff'], ['#be123c', '#fff1f2'], ['#0f766e', '#f0fdfa'],
      ['#a21caf', '#fdf4ff'], ['#047857', '#ffffff'],
    ];
    const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
    for (const [fg, bg] of presets) {
      expect(contrastRatio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(roundTrip('https://qr.example.mn/r/x', 'M', { fg: hex(fg), bg: hex(bg) })).toBe('https://qr.example.mn/r/x');
    }
  });
  it('flags low contrast, inverted colours and oversized logos', () => {
    const levels = (o: Parameters<typeof scanChecks>[0]) => scanChecks(o).map((c) => c.level);
    expect(Math.max(...levels({ fg: '#d946ef', bg: '#fdf4ff', logo: false, logoPct: 0, corners: 'square', modules: 25 }))).toBe(1); // old Neon theme
    expect(Math.max(...levels({ fg: '#fde047', bg: '#ffffff', logo: false, logoPct: 0, corners: 'square', modules: 25 }))).toBe(2);
    expect(levels({ fg: '#ffffff', bg: '#000000', logo: false, logoPct: 0, corners: 'square', modules: 25 })).toContain(1);
    expect(levels({ fg: '#000000', bg: '#ffffff', logo: true, logoPct: 30, corners: 'square', modules: 25 })).toContain(2);
    expect(levels({ fg: '#000000', bg: '#ffffff', logo: false, logoPct: 0, corners: 'square', dots: 'dots', modules: 25 })).toContain(1);
    expect(Math.max(...levels({ fg: '#000000', bg: '#ffffff', logo: true, logoPct: 18, corners: 'square', modules: 25 }))).toBe(0);
  });
});

describe('static dispatcher', () => {
  it('builds every static type', () => {
    expect(buildStaticPayload({ type: 'text', text: 'Сайн уу' })).toBe('Сайн уу');
    expect(buildStaticPayload({ type: 'phone', phone: '99112233' })).toBe('tel:99112233');
    expect(buildStaticPayload({ type: 'phone_bulk', phone: '+97688112233' })).toBe('tel:+97688112233');
    expect(buildStaticPayload({ type: 'wifi', ssid: 'Net', password: '12345678', encryption: 'WPA' })).toBe('WIFI:T:WPA;S:Net;P:12345678;;');
  });
});

describe('storageKeyName', () => {
  it('keeps plain ASCII names', () => {
    expect(storageKeyName('photo.png')).toBe('photo.png');
    expect(storageKeyName('IMG_0001.JPG')).toBe('IMG_0001.jpg');
  });
  it('writes Mongolian Cyrillic in Latin letters', () => {
    expect(storageKeyName('Зураг 1.png')).toBe('Zurag_1.png');
    expect(storageKeyName('Өдрийн хөтөлбөр.pdf')).toBe('Odriin_khotolbor.pdf');
    expect(storageKeyName('Үнийн санал.docx')).toBe('Uniin_sanal.docx');
  });
  it('replaces other characters and keeps a name', () => {
    expect(storageKeyName('写真 #1 (2).jpeg')).toBe('1_2.jpeg');
    expect(storageKeyName('日本.png')).toBe('file.png');
    expect(storageKeyName('...')).toBe('file');
    expect(storageKeyName('café.pdf')).toBe('cafe.pdf');
  });
  it('only uses characters Supabase Storage accepts', () => {
    for (const n of ['Зураг 1.png', 'a/b\\\\c?.pdf', '😀.png', 'x'.repeat(300) + '.pdf']) {
      expect(storageKeyName(n)).toMatch(/^[A-Za-z0-9._-]{1,71}$/);
    }
  });
});
