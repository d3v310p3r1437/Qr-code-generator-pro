import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ANDROID_UA, IPHONE_UA, MAC_UA, WINDOWS_UA, auth, setup, style } from './helpers.js';
import { destinationFor } from '../routes/redirect.js';

const create = (app: any, token: string, body: Record<string, unknown>) =>
  request(app).post('/api/qr-codes').set(auth(token)).send({ style, title: 'S', type: 'url', content: { url: 'https://main.mn' }, ...body });

let ipCounter = 0;
// A new address per scan: repeat scans from one address within seconds are not counted.
const scan = (app: any, id: string, headers: Record<string, string> = {}) => {
  let r = request(app).get(`/r/${id}`).set('User-Agent', IPHONE_UA).set('X-Forwarded-For', `198.51.100.${++ipCounter}`);
  for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
  return r;
};

describe('smart routing', () => {
  it('saves device, language, country, first-scans and A/B rules and routes by them', async () => {
    const { app, db, alice } = setup();
    const res = await create(app, alice.token, {
      routing_rules: [
        { maxScans: 1, url: 'https://first.mn' },
        { devices: ['android'], url: 'https://play.mn' },
        { langs: ['en'], url: 'https://en.mn' },
        { countries: ['KR'], url: 'https://kr.mn' },
      ],
    });
    expect(res.status).toBe(201);
    const id = res.body.id;
    expect(db.tables.qr_codes[0].routing_rules).toHaveLength(4);

    expect((await scan(app, id)).headers.location).toBe('https://first.mn/');
    expect((await scan(app, id, { 'User-Agent': ANDROID_UA })).headers.location).toBe('https://play.mn/');
    expect((await scan(app, id, { 'Accept-Language': 'en-GB,en;q=0.9' })).headers.location).toBe('https://en.mn/');
    expect((await scan(app, id, { 'x-vercel-ip-country': 'KR' })).headers.location).toBe('https://kr.mn/');
    expect((await scan(app, id, { 'Accept-Language': 'mn', 'x-vercel-ip-country': 'MN' })).headers.location).toBe('https://main.mn/');
  });

  it('rejects rules without a condition, half a time window and bad values', async () => {
    const { app, alice } = setup();
    const bad = [
      [{ url: 'https://a.mn' }],
      [{ startTime: '09:00', url: 'https://a.mn' }],
      [{ devices: ['tv'], url: 'https://a.mn' }],
      [{ langs: ['English'], url: 'https://a.mn' }],
      [{ countries: ['mn'], url: 'https://a.mn' }],
      [{ maxScans: 0, url: 'https://a.mn' }],
      [{ percent: 100, url: 'https://a.mn' }],
      [{ percent: 50, url: 'https://a.mn', extra: 1 }],
    ];
    for (const routing_rules of bad) {
      const res = await create(app, alice.token, { routing_rules });
      expect(res.status, JSON.stringify(routing_rules)).toBe(400);
    }
  });

  it('keeps old time-only rules valid on save', async () => {
    const { app, alice } = setup();
    const res = await create(app, alice.token, { routing_rules: [{ startTime: '22:00', endTime: '06:00', url: 'https://night.mn' }] });
    expect(res.status).toBe(201);
    expect(res.body.routing_rules).toEqual([{ startTime: '22:00', endTime: '06:00', url: 'https://night.mn' }]);
  });
});

describe('destinationFor', () => {
  const rec = (rules: unknown, scan_count = 1) =>
    ({ row: { id: 'x', type: 'url', target_url: 'https://main.mn', routing_rules: rules, scan_count, tz: null }, passwordHash: null }) as any;
  const now = new Date('2026-03-10T04:00:00Z');

  it('treats a Mac or Windows browser as "other"', () => {
    const r = rec([{ devices: ['other'], url: 'https://desk.mn' }]);
    expect(destinationFor(r, { ua: MAC_UA, now })).toBe('https://desk.mn/');
    expect(destinationFor(r, { ua: WINDOWS_UA, now })).toBe('https://desk.mn/');
    expect(destinationFor(r, { ua: IPHONE_UA, now })).toBe('https://main.mn/');
  });

  it('splits by percentage', () => {
    const r = rec([{ percent: 50, url: 'https://b.mn' }]);
    expect(destinationFor(r, { ua: IPHONE_UA, now, random: () => 0.1 })).toBe('https://b.mn/');
    expect(destinationFor(r, { ua: IPHONE_UA, now, random: () => 0.9 })).toBe('https://main.mn/');
  });

  it('stops the first-scans rule after the count', () => {
    expect(destinationFor(rec([{ maxScans: 10, url: 'https://f.mn' }], 11), { ua: IPHONE_UA, now })).toBe('https://main.mn/');
  });
});
