import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { IPHONE_UA, WINDOWS_UA, auth, setup, style } from './helpers.js';
import { DEVICE_COOKIE, hashDeviceId, isDeviceId } from '../lib/scan.js';

afterEach(() => {
  vi.useRealTimers();
});

/** One browser: keeps its cookies between scans. */
function device(app: any, ua = IPHONE_UA, ip = '203.0.113.10') {
  const agent = request.agent(app);
  return () => agent.get(`/r/${currentId}`).set('User-Agent', ua).set('X-Forwarded-For', ip);
}
let currentId = '';

function urlRow(db: any, uid: string, extra: Record<string, unknown> = {}) {
  const row = db.addQr({
    user_id: uid, title: 'u', type: 'url', target_url: 'https://dest.mn/x', bio_data: { url: 'https://dest.mn/x' }, once_per_device: true, ...extra,
  });
  currentId = row.id;
  return row;
}

function deviceCookie(res: { headers: Record<string, unknown> }): string | null {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const c = list.find((v: string) => v.startsWith(`${DEVICE_COOKIE}=`));
  return c ?? null;
}

describe('one scan per device', () => {
  it('lets a device in once, then shows "already scanned" without counting', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T04:00:00Z'));
    const { app, db, alice } = setup();
    urlRow(db, alice.user.id, { scan_limit: 5 });
    const phone = device(app);
    const first = await phone();
    expect(first.headers.location).toBe('https://dest.mn/x');
    const cookie = deviceCookie(first);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/r/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    // A double open within 10 seconds still goes through, uncounted.
    vi.setSystemTime(new Date('2026-12-25T04:00:05Z'));
    expect((await phone()).headers.location).toBe('https://dest.mn/x');

    vi.setSystemTime(new Date('2026-12-25T05:00:00Z'));
    expect((await phone()).headers.location).toBe('/qr-error?reason=repeat');
    expect(db.tables.qr_codes[0].scan_count).toBe(1);
    expect(db.tables.scan_logs).toHaveLength(1);
  });

  it('counts other devices on the same network', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T04:00:00Z'));
    const { app, db, alice } = setup();
    urlRow(db, alice.user.id);
    const a = device(app, IPHONE_UA, '203.0.113.50');
    const b = device(app, WINDOWS_UA, '203.0.113.50');
    expect((await a()).headers.location).toBe('https://dest.mn/x');
    expect((await b()).headers.location).toBe('https://dest.mn/x');
    expect(db.tables.qr_codes[0].scan_count).toBe(2);
    vi.setSystemTime(new Date('2026-12-25T04:01:00Z'));
    expect((await a()).headers.location).toBe('/qr-error?reason=repeat');
    expect((await b()).headers.location).toBe('/qr-error?reason=repeat');
  });

  it('shows "already scanned" to an earlier scanner after the limit is reached, "limit" to new ones', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T04:00:00Z'));
    const { app, db, alice } = setup();
    urlRow(db, alice.user.id, { scan_limit: 1 });
    const a = device(app);
    expect((await a()).headers.location).toBe('https://dest.mn/x');
    vi.setSystemTime(new Date('2026-12-25T04:01:00Z'));
    expect((await a()).headers.location).toBe('/qr-error?reason=repeat');
    expect((await device(app, WINDOWS_UA, '198.51.100.1')()).headers.location).toBe('/qr-error?reason=limit');
  });

  it('stores only a salted hash of the browser id and ignores bad cookies', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id);
    const res = await request(app).get(`/r/${row.id}`).set('User-Agent', IPHONE_UA).set('Cookie', `${DEVICE_COOKIE}=bad value`);
    const value = /qr_did=([^;]+)/.exec(deviceCookie(res) ?? '')?.[1] ?? '';
    expect(isDeviceId(value)).toBe(true);
    const call = db.rpcCalls.find((c: any) => c.name === 'scan_resolve');
    expect(call?.args.p_device_id).toBe(hashDeviceId(value));
    expect(call?.args.p_device_id).not.toContain(value);
    expect(db.tables.qr_device_scans[0].device_hash).toBe(hashDeviceId(value));
  });

  it('does nothing for codes with the switch off', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T04:00:00Z'));
    const { app, db, alice } = setup();
    urlRow(db, alice.user.id, { once_per_device: false });
    const a = device(app);
    expect((await a()).headers.location).toBe('https://dest.mn/x');
    vi.setSystemTime(new Date('2026-12-25T04:01:00Z'));
    expect((await a()).headers.location).toBe('https://dest.mn/x');
    expect(db.tables.qr_codes[0].scan_count).toBe(2);
    expect(db.tables.qr_device_scans ?? []).toHaveLength(0);
  });

  it('gives bots no cookie and never blocks them', async () => {
    const { app, db, alice } = setup();
    const row = urlRow(db, alice.user.id);
    const res = await request(app).get(`/r/${row.id}`).set('User-Agent', 'TelegramBot (like TwitterBot)');
    expect(res.headers.location).toBe('https://dest.mn/x');
    expect(deviceCookie(res)).toBeNull();
  });

  it('keeps working on a database without migration 0012', async () => {
    const { app, db, alice } = setup();
    db.before0012 = true;
    const row = urlRow(db, alice.user.id, { scan_limit: 3 });
    expect((await device(app)()).headers.location).toBe('https://dest.mn/x');
    expect(db.rpcCalls.map((c: any) => c.name)).toEqual(['scan_resolve', 'scan_resolve']);
    expect(db.rpcCalls[1].args).not.toHaveProperty('p_device_id');
    expect(db.tables.qr_codes.find((q: any) => q.id === row.id)?.scan_count).toBe(1);
  });

  it('shows the same picture of an image sequence on a double open and refuses later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T04:00:00Z'));
    const { app, db, alice } = setup();
    const imgs = [1, 2, 3].map((n) => ({ id: crypto.randomUUID(), path: `${alice.user.id}/seq/${n}.webp`, name: `${n}.webp`, mime: 'image/webp' }));
    urlRow(db, alice.user.id, { type: 'image_sequence', target_url: null, bio_data: { images: imgs, repeat: true } });
    const a = device(app);
    const first = (await a()).headers.location;
    expect(first.startsWith(`/g/${currentId}?t=`)).toBe(true);
    vi.setSystemTime(new Date('2026-12-25T04:00:03Z'));
    const again = await a();
    expect(again.headers.location.startsWith(`/g/${currentId}?t=`)).toBe(true);
    expect(db.tables.qr_codes[0].variant_state.counts).toEqual(
      Object.fromEntries(imgs.map((i) => [i.id, i.id === db.tables.qr_device_scans[0].variant_id ? 1 : 0])),
    );
    vi.setSystemTime(new Date('2026-12-25T04:01:00Z'));
    expect((await a()).headers.location).toBe('/qr-error?reason=repeat');
    expect(db.tables.qr_codes[0].scan_count).toBe(1);
  });
});

describe('once_per_device in the API', () => {
  it('saves, returns and changes the switch', async () => {
    const { app, alice } = setup();
    const created = await request(app)
      .post('/api/qr-codes')
      .set(auth(alice.token))
      .send({ style, title: 'Нэг удаа', type: 'url', content: { url: 'https://dest.mn' }, scan_limit: 10, once_per_device: true });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.once_per_device).toBe(true);
    const off = await request(app).patch(`/api/qr-codes/${created.body.id}`).set(auth(alice.token)).send({ once_per_device: false });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(off.body.once_per_device).toBe(false);
    const kept = await request(app).patch(`/api/qr-codes/${created.body.id}`).set(auth(alice.token)).send({ title: 'Шинэ нэр' });
    expect(kept.body.once_per_device).toBe(false);
  });

  it('defaults to off and is refused on static types', async () => {
    const { app, alice } = setup();
    const plain = await request(app).post('/api/qr-codes').set(auth(alice.token)).send({ style, title: 'u', type: 'url', content: { url: 'https://dest.mn' } });
    expect(plain.body.once_per_device).toBe(false);
    const text = await request(app)
      .post('/api/qr-codes')
      .set(auth(alice.token))
      .send({ style, title: 't', type: 'text', content: { text: 'сайн уу' }, once_per_device: true });
    expect(text.status).toBe(400);
    expect(text.body.fields?.once_per_device).toBeTruthy();
  });
});
