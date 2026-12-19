import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { unverifiedSubject } from '../lib/auth.js';
import { auth, setup } from './helpers.js';

/** A JWT-shaped token (signature is not checked by the fake; getUser decides). */
function jwt(sub: string): string {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub, role: 'authenticated' })}.c2lnbmF0dXJl`;
}

async function createQr(app: Parameters<typeof request>[0], token: string, body: Record<string, unknown>) {
  return request(app)
    .post('/api/qr-codes')
    .set(auth(token))
    .send({ style: { fgColor: '#000000', bgColor: '#ffffff', dotsStyle: 'square', cornersStyle: 'square' }, ...body });
}

describe('speed: fewer database round trips', () => {
  it('reads the sub of a JWT without trusting it', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    expect(unverifiedSubject(jwt(id))).toBe(id);
    expect(unverifiedSubject(jwt('not-a-uuid'))).toBeNull();
    expect(unverifiedSubject('not-a-jwt')).toBeNull();
    expect(unverifiedSubject('a.!!!.c')).toBeNull();
  });

  it('reads the profile alongside the token check for a JWT', async () => {
    const { app, db, alice } = setup();
    const token = jwt(alice.user.id);
    db.tokens.set(token, alice.user);
    db.fromCalls.length = 0;
    const res = await request(app).get('/api/me').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: alice.user.id, email: 'alice@example.mn' });
    expect(db.fromCalls.filter((t) => t === 'profiles')).toHaveLength(1);
  });

  it('never uses the early profile when the token belongs to someone else', async () => {
    const { app, db, alice, admin } = setup();
    // Claims to be the admin, but Supabase says the token is Alice's.
    const token = jwt(admin.user.id);
    db.tokens.set(token, alice.user);
    const me = await request(app).get('/api/me').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ id: alice.user.id, role: 'user' });
    const adminRoute = await request(app).get('/api/admin/users').set(auth(token));
    expect(adminRoute.status).toBe(403);
  });

  it('lists codes with the password flag in one query, without reading qr_secrets', async () => {
    const { app, db, alice } = setup();
    await createQr(app, alice.token, { title: 'Open', type: 'url', content: { url: 'https://a.mn' } });
    await createQr(app, alice.token, { title: 'Locked', type: 'url', content: { url: 'https://b.mn' }, password: 'hunter22' });
    db.fromCalls.length = 0;
    const res = await request(app).get('/api/qr-codes').set(auth(alice.token));
    expect(res.status).toBe(200);
    const byTitle = Object.fromEntries(res.body.map((r: { title: string; has_password: boolean }) => [r.title, r.has_password]));
    expect(byTitle).toEqual({ Open: false, Locked: true });
    expect(db.fromCalls).not.toContain('qr_secrets');
    expect(JSON.stringify(res.body)).not.toContain('qr_secrets');

    const one = res.body.find((r: { title: string }) => r.title === 'Locked');
    db.fromCalls.length = 0;
    const detail = await request(app).get(`/api/qr-codes/${one.id}`).set(auth(alice.token));
    expect(detail.body.has_password).toBe(true);
    expect(db.fromCalls).not.toContain('qr_secrets');
  });

  it('falls back to a separate qr_secrets read when the relationship is unavailable', async () => {
    const { app, db, alice } = setup();
    await createQr(app, alice.token, { title: 'Locked', type: 'url', content: { url: 'https://b.mn' }, password: 'hunter22' });
    db.failEmbeds = true;
    const res = await request(app).get('/api/qr-codes').set(auth(alice.token));
    expect(res.status).toBe(200);
    expect(res.body[0].has_password).toBe(true);
    const detail = await request(app).get(`/api/qr-codes/${res.body[0].id}`).set(auth(alice.token));
    expect(detail.status).toBe(200);
    expect(detail.body.has_password).toBe(true);
  });
});

describe('speed: diagnostics', () => {
  it('adds Server-Timing to API and scan responses', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/ping');
    expect(res.headers['server-timing']).toMatch(/^app;dur=\d+(\.\d)?/);
    const scan = await request(app).get('/r/not-a-uuid');
    expect(scan.headers['server-timing']).toMatch(/app;dur=/);
  });

  it('times a database round trip on /api/ping?db=1 and reports the region', async () => {
    const { app } = setup();
    process.env.VERCEL_REGION = 'hkg1';
    try {
      const res = await request(app).get('/api/ping?db=1');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.region).toBe('hkg1');
      expect(typeof res.body.db_ms).toBe('number');
      expect(res.headers['server-timing']).toContain('region;desc=hkg1');
    } finally {
      delete process.env.VERCEL_REGION;
    }
  });
});
