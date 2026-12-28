import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { ANDROID_UA, IPHONE_UA, MAC_UA, WINDOWS_UA, setup } from './helpers.js';
import { createUnlockToken } from '../lib/unlock.js';
import { anonymizeIp } from '../lib/scan.js';

const MISSING = '3f1c2b9e-1111-4aaa-8bbb-123456789abc';

function urlRow(db: any, uid: string, extra: Record<string, unknown> = {}) {
  return db.addQr({ user_id: uid, title: 'u', type: 'url', target_url: 'https://dest.mn/x', bio_data: { url: 'https://dest.mn/x' }, ...extra });
}

const scan = (app: any, id: string, ua = IPHONE_UA) => request(app).get(`/r/${id}`).set('User-Agent', ua);

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /r/:id', () => {
  it('redirects to the target, counts the scan and stores only anonymised IP data', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id);
    const res = await scan(app, row.id)
      .set('X-Forwarded-For', '203.0.113.77')
      .set('x-vercel-ip-country', 'MN')
      .set('x-vercel-ip-city', encodeURIComponent('Улаанбаатар'));
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://dest.mn/x');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(db.tables.qr_codes[0].scan_count).toBe(1);
    const log = db.tables.scan_logs[0];
    expect(log).toMatchObject({ ip_address: '203.0.113.0', country: 'MN', city: 'Улаанбаатар', device_type: 'mobile', os_name: 'iOS' });
    expect(log.ip_hash).toMatch(/^[0-9a-f]{32}$/);
    expect(log.user_agent).toBeNull();
    expect(JSON.stringify(log)).not.toContain('203.0.113.77');
  });

  it('sends missing, malformed and inactive codes to not_found', async () => {
    const { app, db, alice } = setup();
    const inactive = urlRow(db, alice.user.id, { is_active: false });
    for (const id of [MISSING, 'not-a-uuid', inactive.id]) {
      const res = await scan(app, id);
      expect(res.headers.location).toBe('/qr-error?reason=not_found');
    }
  });

  it('sends expired codes to reason=expired without counting', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id, { expires_at: '2020-01-01T00:00:00Z' });
    const res = await scan(app, row.id);
    expect(res.headers.location).toBe('/qr-error?reason=expired');
    expect(db.tables.scan_logs).toHaveLength(0);
  });

  it('stops at the scan limit (column and legacy config.scanLimit)', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id, { scan_limit: 1 });
    expect((await scan(app, row.id)).headers.location).toBe('https://dest.mn/x');
    expect((await scan(app, row.id)).headers.location).toBe('/qr-error?reason=limit');
    const legacy = urlRow(db, alice.user.id, { config: { scanLimit: 2 }, scan_count: 2 });
    expect((await scan(app, legacy.id)).headers.location).toBe('/qr-error?reason=limit');
  });

  it('redirects bots, link previews and prefetches without counting', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id);
    const bots = [
      scan(app, row.id, 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'),
      scan(app, row.id, 'TelegramBot (like TwitterBot)'),
      scan(app, row.id, 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'),
      request(app).get(`/r/${row.id}`),
      scan(app, row.id, IPHONE_UA).set('Purpose', 'prefetch'),
      scan(app, row.id, WINDOWS_UA).set('Sec-Purpose', 'prefetch;prerender'),
    ];
    for (const call of bots) {
      const res = await call;
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('https://dest.mn/x');
    }
    expect(db.tables.qr_codes[0].scan_count).toBe(0);
    expect(db.tables.scan_logs).toHaveLength(0);
  });

  it('routes by time window, including windows over midnight, in the row time zone', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id, {
      tz: 'Asia/Ulaanbaatar',
      routing_rules: [{ startTime: '22:00', endTime: '06:00', url: 'https://night.mn' }],
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-10T17:30:00Z')); // 01:30 in Ulaanbaatar
    expect((await scan(app, row.id)).headers.location).toBe('https://night.mn/');
    vi.setSystemTime(new Date('2026-03-10T04:00:00Z')); // 12:00 in Ulaanbaatar
    expect((await scan(app, row.id)).headers.location).toBe('https://dest.mn/x');
  });

  it('reads legacy config.routingRules', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id, { config: { routingRules: { type: 'time', rules: [{ startTime: '00:00', endTime: '23:59', url: 'https://all-day.mn' }] } } });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-10T04:00:00Z'));
    expect((await scan(app, row.id)).headers.location).toBe('https://all-day.mn/');
  });

  it('never redirects to an unsafe or empty target', async () => {
    const { app, db, alice } = setup();
    for (const target of ['javascript:alert(1)', '#', '', null]) {
      const row = urlRow(db, alice.user.id, { target_url: target });
      expect((await scan(app, row.id)).headers.location).toBe('/qr-error?reason=error');
    }
  });

  it('sends legacy static rows to reason=static', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 't', type: 'text', target_url: 'hello' });
    expect((await scan(app, row.id)).headers.location).toBe('/qr-error?reason=static');
  });

  it('routes dynamic page types to their client pages', async () => {
    const { app, db, alice } = setup();
    const cases: [string, string][] = [['bio', '/p/'], ['mini_web_contact', '/p/'], ['file', '/view/'], ['vcard', '/c/'], ['event', '/e/'], ['menu', '/m/']];
    for (const [type, prefix] of cases) {
      const row = db.addQr({ user_id: alice.user.id, title: type, type, bio_data: {} });
      expect((await scan(app, row.id)).headers.location).toBe(`${prefix}${row.id}`);
    }
  });

  it('picks the app store by user agent', async () => {
    const { app, db, alice } = setup();
    const content = { iosUrl: 'https://apps.apple.com/app/id1', androidUrl: 'https://play.google.com/store/apps/details?id=x', fallbackUrl: 'https://app.mn' };
    const row = db.addQr({ user_id: alice.user.id, title: 'a', type: 'app', bio_data: content });
    expect((await scan(app, row.id, IPHONE_UA)).headers.location).toBe(content.iosUrl);
    expect((await scan(app, row.id, ANDROID_UA)).headers.location).toBe(content.androidUrl);
    expect((await scan(app, row.id, WINDOWS_UA)).headers.location).toBe('https://app.mn/');
    expect((await scan(app, row.id, MAC_UA)).headers.location).toBe(`/a/${row.id}`);
    const noFallback = db.addQr({ user_id: alice.user.id, title: 'a', type: 'app', bio_data: { iosUrl: content.iosUrl, androidUrl: content.androidUrl } });
    expect((await scan(app, noFallback.id, WINDOWS_UA)).headers.location).toBe(`/a/${noFallback.id}`);
  });

  it('fails closed on a limited code when record_scan is missing, open otherwise', async () => {
    const { app, db, alice } = setup();
    db.missingRpcs.add('scan_resolve');
    db.missingRpcs.add('record_scan');
    const limited = urlRow(db, alice.user.id, { scan_limit: 5 });
    expect((await scan(app, limited.id)).headers.location).toBe('/qr-error?reason=error');
    const open = urlRow(db, alice.user.id);
    expect((await scan(app, open.id)).headers.location).toBe('https://dest.mn/x');
  });

  it('records a scan with one database call', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id);
    const res = await scan(app, row.id);
    expect(res.headers.location).toBe('https://dest.mn/x');
    expect(db.rpcCalls.map((c: any) => c.name)).toEqual(['scan_resolve']);
    expect(db.rpcCalls[0].args).toMatchObject({ p_qr_id: row.id, p_record: true, p_unlocked: false });
    expect(db.tables.qr_codes[0].scan_count).toBe(1);
    expect(db.tables.scan_daily).toHaveLength(1);
    expect(db.tables.scan_daily[0]).toMatchObject({ qr_code_id: row.id, device: 'mobile', os: 'iOS', n: 1 });
  });

  it('falls back to two steps when the database has no scan_resolve yet', async () => {
    const { app, db, alice } = setup();
    db.missingRpcs.add('scan_resolve');
    const row = urlRow(db, alice.user.id, { scan_limit: 1 });
    expect((await scan(app, row.id)).headers.location).toBe('https://dest.mn/x');
    expect(db.rpcCalls.map((c: any) => c.name)).toEqual(['scan_resolve', 'scan_resolve', 'record_scan']);
    expect(db.tables.qr_codes[0].scan_count).toBe(1);
    expect((await scan(app, row.id)).headers.location).toBe('/qr-error?reason=limit');
  });

  it('counts the same visitor once within 10 seconds, again after', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T04:00:00Z'));
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id);
    for (let i = 0; i < 3; i++) {
      const res = await scan(app, row.id).set('X-Forwarded-For', '198.51.100.5');
      expect(res.headers.location).toBe('https://dest.mn/x');
    }
    expect(db.tables.qr_codes[0].scan_count).toBe(1);
    expect(db.tables.scan_logs).toHaveLength(1);
    await scan(app, row.id).set('X-Forwarded-For', '198.51.100.6');
    expect(db.tables.qr_codes[0].scan_count).toBe(2);
    vi.setSystemTime(new Date('2026-12-16T04:00:11Z'));
    await scan(app, row.id).set('X-Forwarded-For', '198.51.100.5');
    expect(db.tables.qr_codes[0].scan_count).toBe(3);
    expect(db.tables.scan_daily.reduce((t: number, d: any) => t + d.n, 0)).toBe(3);
  });

  it('asks the database not to record bots and link previews', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id);
    const res = await scan(app, row.id, 'facebookexternalhit/1.1');
    expect(res.headers.location).toBe('https://dest.mn/x');
    expect(db.rpcCalls[0].args.p_record).toBe(false);
    expect(db.tables.scan_logs).toHaveLength(0);
    expect(db.tables.qr_codes[0].scan_count).toBe(0);
  });
});

describe('password protection', () => {
  async function locked(db: any, uid: string) {
    const row = urlRow(db, uid);
    db.tables.qr_secrets.push({ qr_code_id: row.id, password_hash: await bcrypt.hash('open-sesame', 4) });
    return row;
  }

  it('sends a protected code to /secure/:id', async () => {
    const { app, db, alice } = setup();
    const row = await locked(db, alice.user.id);
    const res = await scan(app, row.id);
    expect(res.headers.location).toBe(`/secure/${row.id}`);
    expect(db.tables.scan_logs).toHaveLength(0);
  });

  it('rejects a wrong password with 401 and accepts the right one with a signed httpOnly cookie', async () => {
    const { app, db, alice } = setup();
    const row = await locked(db, alice.user.id);
    const wrong = await request(app).post(`/api/public/qr-codes/${row.id}/unlock`).send({ password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('wrong_password');
    const right = await request(app).post(`/api/public/qr-codes/${row.id}/unlock`).send({ password: 'open-sesame' });
    expect(right.status).toBe(204);
    const cookie = right.headers['set-cookie'][0] as string;
    expect(cookie).toMatch(new RegExp(`^qru_${row.id}=\\d+\\.[A-Za-z0-9_-]+;`));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const pass = await scan(app, row.id).set('Cookie', cookie.split(';')[0]);
    expect(pass.headers.location).toBe('https://dest.mn/x');
    expect(db.tables.scan_logs).toHaveLength(1);
  });

  it('rejects forged, expired and cross-QR cookies', async () => {
    const { app, db, alice } = setup();
    const row = await locked(db, alice.user.id);
    const other = await locked(db, alice.user.id);
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const forged = [
      `qru_${row.id}=true`,
      `qru_${row.id}=${exp}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`,
      `qru_${row.id}=${createUnlockToken(other.id)}`,
      `qru_${row.id}=${createUnlockToken(row.id, Date.now() - 2 * 3600_000)}`,
    ];
    for (const cookie of forged) {
      const res = await scan(app, row.id).set('Cookie', cookie);
      expect(res.headers.location, cookie).toBe(`/secure/${row.id}`);
    }
  });

  it('still verifies legacy config.password hashes', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id, { config: { password: await bcrypt.hash('legacy-pw', 4) } });
    expect((await scan(app, row.id)).headers.location).toBe(`/secure/${row.id}`);
    const ok = await request(app).post(`/api/public/qr-codes/${row.id}/unlock`).send({ password: 'legacy-pw' });
    expect(ok.status).toBe(204);
  });

  it('rate limits unlock attempts to 10 per 15 minutes per IP and QR', async () => {
    const { app, db, alice } = setup();
    const row = await locked(db, alice.user.id);
    for (let i = 0; i < 10; i++) {
      const res = await request(app).post(`/api/public/qr-codes/${row.id}/unlock`).send({ password: `bad${i}` });
      expect(res.status).toBe(401);
    }
    const blocked = await request(app).post(`/api/public/qr-codes/${row.id}/unlock`).send({ password: 'open-sesame' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe('rate_limited');
  });

  it('fails closed in production without QR_UNLOCK_SECRET', async () => {
    const { app, db, alice } = setup();
    const row = await locked(db, alice.user.id);
    process.env.NODE_ENV = 'production';
    delete process.env.QR_UNLOCK_SECRET;
    try {
      const res = await request(app).post(`/api/public/qr-codes/${row.id}/unlock`).send({ password: 'open-sesame' });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'server_error', ref: expect.stringMatching(/^[0-9a-f]{8}$/) });
      // No cookie: still the password page (which cannot unlock); any cookie: an error, never the target.
      expect((await scan(app, row.id)).headers.location).toBe(`/secure/${row.id}`);
      const withCookie = await scan(app, row.id).set('Cookie', `qru_${row.id}=${Math.floor(Date.now() / 1000) + 60}.abc`);
      expect(withCookie.headers.location).toBe('/qr-error?reason=error');
    } finally {
      process.env.NODE_ENV = 'test';
    }
  });
});

describe('IP anonymisation', () => {
  it('zeroes the IPv4 last octet and keeps an IPv6 /48', () => {
    expect(anonymizeIp('198.51.100.23')).toBe('198.51.100.0');
    expect(anonymizeIp('::ffff:198.51.100.23')).toBe('198.51.100.0');
    expect(anonymizeIp('2001:db8:abcd:12::1')).toBe('2001:db8:abcd::');
    expect(anonymizeIp('2001:db8::1')).toBe('2001:db8:0::');
    expect(anonymizeIp('garbage')).toBeNull();
  });
});
