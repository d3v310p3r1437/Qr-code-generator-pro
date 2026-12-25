import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import { buildWifiPayload } from '../../shared/qr/payloads';
import { qrModuleCount, qrVersionFor, quietZonePx, toQrByteString, qrDataForRow, cornerTypes, dotsType } from '../../lib/qrRender';
import { emptyRule } from './routingState';
import {
  buildContent,
  buildProtection,
  changedFields,
  contentFromRow,
  detectMime,
  emptyContent,
  emptyProtection,
  endOfLocalDayIso,
  localDateFromIso,
  maskPayload,
  normalizeBioLinkUrl,
  parseBulkRows,
  parseWifiPayload,
  protectionFromRow,
  runPool,
  styleFromRow,
  toLocalInput,
} from './helpers';
import { FILE_MIME_BY_EXT } from './constants';

describe('legacy rows', () => {
  it('parses Wi-Fi payloads with escapes back into fields', () => {
    const payload = buildWifiPayload({ ssid: 'Оффис;зочин:1', password: 'pa\\ss,"w"', encryption: 'WPA', hidden: true });
    expect(parseWifiPayload(payload)).toEqual({ ssid: 'Оффис;зочин:1', password: 'pa\\ss,"w"', encryption: 'WPA', hidden: true });
  });
  it('reads the old field order and open networks', () => {
    expect(parseWifiPayload('WIFI:S:Home;T:WEP;P:abcde;;')).toMatchObject({ ssid: 'Home', encryption: 'WEP', password: 'abcde' });
    expect(parseWifiPayload('WIFI:T:nopass;S:Cafe;;')).toMatchObject({ ssid: 'Cafe', encryption: 'nopass', password: '' });
  });
  it('falls back to target_url when content is missing', () => {
    const base = { content: null, file_url: null, file_type: null };
    expect(contentFromRow({ ...base, type: 'text', target_url: 'Сайн уу' }).text).toBe('Сайн уу');
    expect(contentFromRow({ ...base, type: 'phone', target_url: 'tel:+97699112233' }).phone).toBe('+97699112233');
    expect(contentFromRow({ ...base, type: 'wifi', target_url: 'WIFI:T:WPA;S:Net;P:12345678;;' }).wifi.ssid).toBe('Net');
    expect(contentFromRow({ ...base, type: 'phone', target_url: 'x', content: { phone: '99112233' } }).phone).toBe('99112233');
  });
  it('normalises legacy styles', () => {
    expect(styleFromRow({ fgColor: '#123456', dotsStyle: 'classy' as never, logoSrc: 'data:image/png;base64,xx', logoSize: 40 })).toMatchObject({
      fgColor: '#123456', bgColor: '#ffffff', dotsStyle: 'square', logoSrc: null, logoSize: 18,
    });
  });
  it('shows event times stored with an offset in their own zone', () => {
    expect(toLocalInput('2026-12-20T06:00:00Z', 'Asia/Ulaanbaatar')).toBe('2026-12-20T14:00');
    expect(toLocalInput('2026-12-20T14:00', 'Asia/Ulaanbaatar')).toBe('2026-12-20T14:00');
  });
});

describe('content validation', () => {
  it('builds static payloads with the shared builders', () => {
    const c = emptyContent();
    c.phone = '+976 9911-2233';
    expect(buildContent('phone', c)).toMatchObject({ staticPayload: 'tel:+97699112233', content: { phone: '+976 9911-2233' }, errors: {} });
    c.wifi = { ssid: 'Net', password: 'short', encryption: 'WPA', hidden: false };
    expect(buildContent('wifi', c).errors).toHaveProperty('f-wpass');
    c.wifi.encryption = 'nopass';
    expect(buildContent('wifi', c)).toMatchObject({ staticPayload: 'WIFI:T:nopass;S:Net;;', content: { ssid: 'Net', encryption: 'nopass' } });
  });
  it('rejects unsafe URLs and maps errors to fields', () => {
    const c = emptyContent();
    c.url = 'javascript:alert(1)';
    expect(buildContent('url', c).errors).toHaveProperty('f-url');
    c.url = 'example.mn/a';
    expect(buildContent('url', c).content).toEqual({ url: 'https://example.mn/a' });
    c.vcard.firstName = 'Бат';
    c.vcard.email = 'bad';
    expect(buildContent('vcard', c).errors).toEqual({ 'v-email': 'Имэйл хаяг буруу байна' });
  });
  it('validates events in their time zone', () => {
    const c = emptyContent();
    c.event = { title: 'Хурал', description: '', location: '', startDate: '2026-12-20T14:00', endDate: '2026-12-20T13:00', tz: 'Asia/Ulaanbaatar' };
    expect(buildContent('event', c).errors).toHaveProperty('e-end');
    c.event.endDate = '2026-12-20T16:00';
    expect(buildContent('event', c).content).toMatchObject({ startDate: '2026-12-20T14:00', tz: 'Asia/Ulaanbaatar' });
  });
  it('builds bio links as http(s), mailto or tel only', () => {
    expect(normalizeBioLinkUrl('a@b.mn')).toBe('mailto:a@b.mn');
    expect(normalizeBioLinkUrl('9911 2233')).toBe('tel:99112233');
    expect(normalizeBioLinkUrl('example.mn')).toBe('https://example.mn/');
    expect(normalizeBioLinkUrl('javascript:alert(1)')).toBeNull();
    const c = emptyContent();
    c.bio.name = 'Кофе';
    c.bio.links = [{ id: 'x', label: 'Цэс', url: 'data:text/html,hi' }];
    expect(buildContent('bio', c).errors).toHaveProperty('b-link-x-url');
    expect(buildContent('mini_web_contact', { ...c, bio: { ...c.bio, links: [] } }).errors).toHaveProperty('b-phone');
  });
  it('masks the Wi-Fi password, escapes included', () => {
    expect(maskPayload('WIFI:T:WPA;S:Net;P:se\\;cret;H:true;;')).toBe('WIFI:T:WPA;S:Net;P:••••••;H:true;;');
    expect(maskPayload('tel:123')).toBe('tel:123');
  });
});

describe('protection', () => {
  it('stores the expiry date as the end of that local day', () => {
    const iso = endOfLocalDayIso('2026-12-31')!;
    const d = new Date(iso);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 11, 31, 23, 59]);
    expect(localDateFromIso(iso)).toBe('2026-12-31');
    expect(endOfLocalDayIso('2026-02-30')).toBeNull();
  });
  it('validates limit, password and routing', () => {
    const p = { ...emptyProtection(), scanLimit: '0', usePw: true, password: 'abc', routing: true, rules: [{ ...emptyRule('a'), startTime: '22:00', endTime: '06:00', url: 'example.mn' }] };
    const r = buildProtection('url', p, { mode: 'create', hadPassword: false, today: '2026-12-15' });
    expect(Object.keys(r.errors).sort()).toEqual(['f-lim', 'f-pw']);
    expect(r.routing_rules).toEqual([{ startTime: '22:00', endTime: '06:00', url: 'https://example.mn/' }]);
  });
  it('keeps, changes or removes an existing password in edit mode', () => {
    const base = { ...emptyProtection(), usePw: true };
    expect(buildProtection('url', { ...base, pwMode: 'keep' }, { mode: 'edit', hadPassword: true }).password).toBeUndefined();
    expect(buildProtection('url', { ...base, pwMode: 'remove' }, { mode: 'edit', hadPassword: true }).password).toBeNull();
    expect(buildProtection('url', { ...base, pwMode: 'change', password: 'newpass' }, { mode: 'edit', hadPassword: true }).password).toBe('newpass');
  });
  it('carries the one-scan-per-device switch both ways', () => {
    expect(emptyProtection().oncePerDevice).toBe(false);
    expect(buildProtection('file', { ...emptyProtection(), oncePerDevice: true }, { mode: 'create', hadPassword: false }).once_per_device).toBe(true);
    const row = { expires_at: null, scan_limit: 3, has_password: false, routing_rules: null };
    expect(protectionFromRow({ ...row, once_per_device: true }).oncePerDevice).toBe(true);
    expect(protectionFromRow(row).oncePerDevice).toBe(false);
  });
});

describe('edit diff', () => {
  it('returns only changed fields, deep and order-independent', () => {
    const prev = { title: 'A', style: { fgColor: '#000', bgColor: '#fff' }, scan_limit: null as number | null };
    const next = { title: 'A', style: { bgColor: '#fff', fgColor: '#000' }, scan_limit: 5 as number | null };
    expect(changedFields(prev, next)).toEqual({ scan_limit: 5 });
  });
});

describe('Excel bulk rows', () => {
  it('validates each phone row with the shared builder', () => {
    const r = parseBulkRows('phone_bulk', [['Нэр', 'Утасны дугаар'], ['Бат', 99112233], [null, null], ['Дорж', 'abc'], [null, '+976 8811 2233']]);
    expect(r.fatal).toBeNull();
    expect(r.items.map((i) => [i.title, i.row])).toEqual([['Бат', 2], ['+976 8811 2233', 5]]);
    expect(r.rowErrors).toEqual([{ row: 4, message: 'Утасны дугаар буруу байна (abc).' }]);
  });
  it('accepts old vCard headers and reports bad rows', () => {
    const r = parseBulkRows('vcard_bulk', [['Овог', 'Нэр', 'Цахим шуудан'], ['Бат', 'Болд', 'bold@example.mn'], ['', '', 'x@y.mn'], ['Б', 'Сараа', 'bad']]);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].content).toMatchObject({ firstName: 'Болд', lastName: 'Бат', email: 'bold@example.mn' });
    expect(r.rowErrors.map((e) => e.row)).toEqual([3, 4]);
  });
  it('refuses a sheet without the required column or with too many rows', () => {
    expect(parseBulkRows('phone_bulk', [['Name', 'Phone']]).fatal).toMatch('Утасны дугаар');
    const many = [['Утасны дугаар'], ...Array.from({ length: 501 }, () => ['99112233'])];
    expect(parseBulkRows('phone_bulk', many).fatal).toMatch('500');
  });
});

describe('files', () => {
  it('allows only the contract MIME types', () => {
    expect(detectMime('a.pdf', 'application/pdf', FILE_MIME_BY_EXT)).toBe('application/pdf');
    expect(detectMime('a.docx', '', FILE_MIME_BY_EXT)).toBe(FILE_MIME_BY_EXT.docx);
    expect(detectMime('a.html', 'text/html', FILE_MIME_BY_EXT)).toBeNull();
    expect(detectMime('a.svg', 'image/svg+xml', FILE_MIME_BY_EXT)).toBeNull();
    expect(detectMime('evil.pdf', 'text/html', FILE_MIME_BY_EXT)).toBeNull();
  });
});

describe('runPool', () => {
  it('limits concurrency and keeps results in order', async () => {
    let active = 0;
    let peak = 0;
    const out = await runPool([1, 2, 3, 4, 5, 6, 7], 4, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (n === 3) throw new Error('x');
      return n * 2;
    });
    expect(peak).toBe(4);
    expect(out.map((r) => (r?.ok ? r.value : 'err'))).toEqual([2, 4, 'err', 8, 10, 12, 14]);
  });
});

describe('qrRender pure helpers', () => {
  it('predicts the same version as a reference encoder', () => {
    const samples = [
      'https://qr.example.mn/r/3f1c2a64-8a3e-4c7b-9d1e-2b7f0a1c9e55',
      'tel:+97699112233',
      'WIFI:T:WPA;S:Оффис зочин;P:havar2027;;',
      'Хурлын танхим 3 давхарт, 302 тоот. Ирэхдээ ресепшнд нэрээ хэлнэ үү.',
      'x'.repeat(300),
      'я'.repeat(300),
    ];
    for (const s of samples) {
      for (const ecl of ['M', 'H'] as const) {
        const ref = QRCode.create([{ data: new TextEncoder().encode(s), mode: 'byte' }], { errorCorrectionLevel: ecl });
        expect(qrVersionFor(s, ecl), `${s.slice(0, 20)} ${ecl}`).toBe(ref.version);
      }
    }
    expect(qrModuleCount('a'.repeat(3000), 'H')).toBeNull();
  });
  it('keeps a 4-module quiet zone at any size', () => {
    for (const modules of [21, 33, 57, 97]) {
      for (const size of [260, 512, 1024, 2048]) {
        const margin = quietZonePx(size, modules);
        const dot = Math.floor((size - 2 * margin) / modules);
        const actual = (size - dot * modules) / 2;
        expect(actual / dot).toBeGreaterThanOrEqual(4);
      }
    }
  });
  it('encodes UTF-8 and picks the right data per type', () => {
    expect(toQrByteString('я')).toBe('\xd1\x8f');
    expect(qrDataForRow({ id: 'abc', type: 'vcard', target_url: null }, 'https://x.mn/')).toBe('https://x.mn/r/abc');
    expect(qrDataForRow({ id: 'abc', type: 'phone', target_url: 'tel:1' }, 'https://x.mn')).toBe('tel:1');
    expect(dotsType('rounded')).toBe('rounded');
    expect(cornerTypes('extra-rounded')).toEqual({ square: 'extra-rounded', dot: 'dot' });
  });
});
