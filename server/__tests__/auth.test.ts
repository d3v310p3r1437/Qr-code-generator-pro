import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { auth, setTestEnv, setup, style } from './helpers.js';

describe('authentication and hardening', () => {
  it('answers /api/ping without auth', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/ping');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('requires a bearer token and gives a generic 401', async () => {
    const { app } = setup();
    for (const headers of [{}, { Authorization: 'Bearer not-a-real-token-xyz' }, { Authorization: 'Basic abc' }]) {
      const res = await request(app).get('/api/qr-codes').set(headers);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
    }
  });

  it('refuses a user without a profile row', async () => {
    const { app, db, alice } = setup();
    db.tables.profiles = db.tables.profiles.filter((p) => p.id !== alice.user.id);
    const res = await request(app).get('/api/me').set(auth(alice.token));
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('no_profile');
  });

  it('returns /api/me for the token owner', async () => {
    const { app, alice } = setup();
    const res = await request(app).get('/api/me').set(auth(alice.token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: alice.user.id, email: 'alice@example.mn', role: 'user', qr_limit: 10, qr_count: 0 });
  });

  it('no longer exposes /health or /schema-check', async () => {
    const { app } = setup();
    for (const path of ['/api/health', '/api/schema-check']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
      expect(JSON.stringify(res.body)).not.toMatch(/hasServiceKey|nodeEnv|config/);
    }
  });

  it('maps malformed JSON to 400 validation', async () => {
    const { app, alice } = setup();
    const res = await request(app)
      .post('/api/qr-codes')
      .set({ ...auth(alice.token), 'Content-Type': 'application/json' })
      .send('{"title": ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'validation' });
  });

  it('maps a body over 1 MB to 413', async () => {
    const { app, alice } = setup();
    const res = await request(app)
      .post('/api/qr-codes')
      .set(auth(alice.token))
      .send({ title: 'x', type: 'text', content: { text: 'a'.repeat(1_100_000) }, style });
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'payload_too_large' });
  });

  it('answers server_error (never details) when Supabase is not configured', async () => {
    setTestEnv();
    const app = createApp({ adminFactory: () => null });
    const res = await request(app).get('/api/qr-codes').set(auth('tok_abcdefghijkl'));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'server_error', ref: expect.stringMatching(/^[0-9a-f]{8}$/) });
    const scan = await request(app).get('/r/3f1c2b9e-1111-4aaa-8bbb-123456789abc');
    expect(scan.status).toBe(302);
    expect(scan.headers.location).toBe('/qr-error?reason=error');
  });

  it('refuses a cross-site Origin on writes and sends no CORS headers', async () => {
    const { app, alice } = setup();
    const res = await request(app)
      .post('/api/qr-codes')
      .set({ ...auth(alice.token), Origin: 'https://evil.example' })
      .send({ title: 'x', type: 'text', content: { text: 'hi' }, style });
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sets security headers on API responses', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/ping');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns not_found JSON for unknown API paths (after auth)', async () => {
    const { app, alice } = setup();
    const res = await request(app).get('/api/nope').set(auth(alice.token));
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not_found' });
  });

  it('keeps admin endpoints admin-only', async () => {
    const { app, alice } = setup();
    const calls = [
      request(app).get('/api/admin/users'),
      request(app).post('/api/admin/users').send({ email: 'x@y.mn', password: 'longpassword' }),
      request(app).patch('/api/admin/users/3f1c2b9e-1111-4aaa-8bbb-123456789abc').send({ qr_limit: 5 }),
      request(app).delete('/api/admin/users/3f1c2b9e-1111-4aaa-8bbb-123456789abc'),
      request(app).get('/api/admin/qr-codes'),
      request(app).post('/api/admin/qr-codes/bulk-delete').send({ ids: ['3f1c2b9e-1111-4aaa-8bbb-123456789abc'] }),
      request(app).post('/api/admin/sync-counts'),
    ];
    for (const call of calls) {
      const res = await call.set(auth(alice.token));
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'forbidden' });
    }
  });
});
