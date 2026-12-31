import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { IPHONE_UA, setup } from './helpers.js';
import { createScanPass, scanPassCookieName, verifyScanPass } from '../lib/scanPass.js';
import { createUnlockToken } from '../lib/unlock.js';

const ID = '3f1c2b9e-1111-4aaa-8bbb-123456789abc';
const OTHER = '3f1c2b9e-2222-4aaa-8bbb-123456789abc';

function passCookie(res: request.Response, id: string): string | null {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const c = (raw ?? []).find((v) => v.startsWith(`${scanPassCookieName(id)}=`));
  return c ? c.split(';')[0] : null;
}

describe('scan pass token', () => {
  it('holds for its own code until it ends', () => {
    const now = Date.now();
    const pass = createScanPass(ID, now);
    expect(verifyScanPass(ID, pass, now)).toBe(true);
    expect(verifyScanPass(ID.toUpperCase(), pass, now)).toBe(true);
    expect(verifyScanPass(OTHER, pass, now)).toBe(false);
    expect(verifyScanPass(ID, pass, now + 31 * 60_000)).toBe(false);
    expect(verifyScanPass(ID, 'x.y', now)).toBe(false);
  });

  it('is not an unlock cookie and an unlock cookie is not a pass', () => {
    expect(verifyScanPass(ID, createUnlockToken(ID))).toBe(false);
  });
});

describe('the scan that reaches the limit', () => {
  it('sees its own page; the next scan gets the limit page', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'v', type: 'vcard', bio_data: { firstName: 'Болд' }, scan_limit: 2, scan_count: 1 });

    const last = await request(app).get(`/r/${row.id}`).set('User-Agent', IPHONE_UA);
    expect(last.headers.location).toBe(`/c/${row.id}`);
    expect(db.tables.qr_codes[0].scan_count).toBe(2);
    const cookie = passCookie(last, row.id);
    expect(cookie).toBeTruthy();

    const page = await request(app).get(`/api/public/qr-codes/${row.id}`).set('Cookie', cookie!);
    expect(page.status).toBe(200);
    expect(page.body.type).toBe('vcard');
    const vcf = await request(app).get(`/api/public/qr-codes/${row.id}/vcard`).set('Cookie', cookie!);
    expect(vcf.status).toBe(200);

    // Without the pass (another phone opening the page address), the limit holds.
    const other = await request(app).get(`/api/public/qr-codes/${row.id}`);
    expect([other.status, other.body.error]).toEqual([410, 'limit_reached']);

    const next = await request(app).get(`/r/${row.id}`).set('User-Agent', IPHONE_UA);
    expect(next.headers.location).toBe('/qr-error?reason=limit');
    expect(passCookie(next, row.id)).toBeNull();
    expect(db.tables.qr_codes[0].scan_count).toBe(2);
  });

  it('can still send the feedback form it opened', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'f', type: 'feedback', bio_data: { name: 'Кафе', question: 'Сайн уу?' }, scan_limit: 1, scan_count: 0 });
    const scan = await request(app).get(`/r/${row.id}`).set('User-Agent', IPHONE_UA);
    expect(scan.headers.location).toBe(`/f/${row.id}`);
    const cookie = passCookie(scan, row.id)!;
    const sent = await request(app).post(`/api/public/qr-codes/${row.id}/feedback`).set('Cookie', cookie).send({ rating: 5 });
    expect(sent.status).toBe(201);
    const blocked = await request(app).post(`/api/public/qr-codes/${row.id}/feedback`).send({ rating: 4 });
    expect(blocked.status).toBe(410);
  });

  it('does not open a pass for another code', async () => {
    const { app, db, alice } = setup();
    const a = db.addQr({ user_id: alice.user.id, title: 'a', type: 'vcard', bio_data: { firstName: 'A' }, scan_limit: 1, scan_count: 0 });
    const b = db.addQr({ user_id: alice.user.id, title: 'b', type: 'vcard', bio_data: { firstName: 'B' }, scan_limit: 1, scan_count: 1 });
    const scan = await request(app).get(`/r/${a.id}`).set('User-Agent', IPHONE_UA);
    const cookie = passCookie(scan, a.id)!.replace(scanPassCookieName(a.id), scanPassCookieName(b.id));
    const res = await request(app).get(`/api/public/qr-codes/${b.id}`).set('Cookie', cookie);
    expect(res.status).toBe(410);
  });
});
