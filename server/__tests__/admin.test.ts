import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, imageUrl, setup } from './helpers.js';

describe('admin endpoints', () => {
  it('lists users with QR counts and no secrets', async () => {
    const { app, db, alice, admin } = setup();
    db.addQr({ user_id: alice.user.id, title: 'a', type: 'url', target_url: 'https://a.mn' });
    db.addQr({ user_id: alice.user.id, title: 'b', type: 'url', target_url: 'https://b.mn' });
    const res = await request(app).get('/api/admin/users').set(auth(admin.token));
    expect(res.status).toBe(200);
    const a = res.body.find((u: any) => u.id === alice.user.id);
    expect(a).toMatchObject({ email: 'alice@example.mn', role: 'user', qr_count: 2, qr_limit: 10 });
  });

  it('shows the plan of each user in the list (admins have none)', async () => {
    const { app, db, admin } = setup();
    const basic = db.addUser({ email: 'basic@example.mn', plan_code: 'basic' });
    db.tables.profiles.find((p) => p.id === admin.user.id)!.plan_code = null;
    const res = await request(app).get('/api/admin/users').set(auth(admin.token));
    expect(res.body.find((u: any) => u.id === basic.user.id).plan).toBe('basic');
    expect(res.body.find((u: any) => u.id === admin.user.id).plan).toBeNull();
  });

  it('creates a user through auth admin and a profile row', async () => {
    const { app, db, admin } = setup();
    const res = await request(app)
      .post('/api/admin/users')
      .set(auth(admin.token))
      .send({ email: 'New@Example.mn', password: 'longenough', role: 'user', qr_limit: 3, allowed_qr_types: ['url', 'text'], expires_at: null });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: 'new@example.mn', qr_limit: 3, allowed_qr_types: ['url', 'text'], qr_count: 0 });
    expect(db.authUsers.get(res.body.id)).toBeTruthy();
    const dup = await request(app).post('/api/admin/users').set(auth(admin.token)).send({ email: 'new@example.mn', password: 'longenough' });
    expect(dup.status).toBe(409);
    const short = await request(app).post('/api/admin/users').set(auth(admin.token)).send({ email: 'x@example.mn', password: 'short' });
    expect(short.status).toBe(400);
  });

  it('patches limits but will not let an admin demote themselves', async () => {
    const { app, alice, admin } = setup();
    const res = await request(app).patch(`/api/admin/users/${alice.user.id}`).set(auth(admin.token)).send({ qr_limit: 50, expires_at: '2030-01-01T00:00:00Z' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ qr_limit: 50, expires_at: '2030-01-01T00:00:00Z' });
    const self = await request(app).patch(`/api/admin/users/${admin.user.id}`).set(auth(admin.token)).send({ role: 'user' });
    expect(self.status).toBe(400);
  });

  it('deletes a user: auth user, profile, rows and storage under the uid in both buckets', async () => {
    const { app, db, alice, bob, admin } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'a', type: 'url', target_url: 'https://a.mn', qr_image_url: imageUrl(alice.user.id, 'x.png') });
    db.tables.scan_logs.push({ id: 1, qr_code_id: row.id, scanned_at: new Date().toISOString() });
    db.addQr({ user_id: bob.user.id, title: 'b', type: 'url', target_url: 'https://b.mn' });
    db.storageObjects.get('qrcodes')!.add(`${alice.user.id}/x.png`).add(`${alice.user.id}/logos/l.png`).add(`${bob.user.id}/y.png`);
    db.storageObjects.get('qrfiles')!.add(`${alice.user.id}/${row.id}/f.pdf`);
    const res = await request(app).delete(`/api/admin/users/${alice.user.id}`).set(auth(admin.token));
    expect(res.status).toBe(204);
    expect(db.authUsers.has(alice.user.id)).toBe(false);
    expect(db.tables.profiles.some((p) => p.id === alice.user.id)).toBe(false);
    expect(db.tables.qr_codes.map((q) => q.user_id)).toEqual([bob.user.id]);
    expect(db.tables.scan_logs).toHaveLength(0);
    expect([...db.storageObjects.get('qrcodes')!]).toEqual([`${bob.user.id}/y.png`]);
    expect(db.storageObjects.get('qrfiles')!.size).toBe(0);
    const again = await request(app).get('/api/qr-codes').set(auth(alice.token));
    expect(again.status).toBe(401);
  });

  it('lists all QR codes with owner email', async () => {
    const { app, db, alice, admin } = setup();
    db.addQr({ user_id: alice.user.id, title: 'a', type: 'url', target_url: 'https://a.mn', config: { password: '$2b$10$x' } });
    const res = await request(app).get('/api/admin/qr-codes').set(auth(admin.token));
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ owner_email: 'alice@example.mn', has_password: true });
    expect(JSON.stringify(res.body)).not.toContain('$2b$');
  });

  it('bulk-deletes and returns the real count', async () => {
    const { app, db, alice, admin } = setup();
    const a = db.addQr({ user_id: alice.user.id, title: 'a', type: 'url', target_url: 'https://a.mn' });
    const b = db.addQr({ user_id: alice.user.id, title: 'b', type: 'url', target_url: 'https://b.mn' });
    const res = await request(app)
      .post('/api/admin/qr-codes/bulk-delete')
      .set(auth(admin.token))
      .send({ ids: [a.id, b.id, '3f1c2b9e-1111-4aaa-8bbb-123456789abc'] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: 2 });
  });

  it('syncs counts with one RPC call', async () => {
    const { app, db, alice, admin } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'a', type: 'url', target_url: 'https://a.mn', scan_count: 9 });
    db.tables.scan_daily.push({ qr_code_id: row.id, day: '2026-12-01', country: '', city: '', device: '', os: '', browser: '', n: 1 });
    const res = await request(app).post('/api/admin/sync-counts').set(auth(admin.token));
    expect(res.body).toEqual({ updated: 1 });
    expect(db.tables.qr_codes[0].scan_count).toBe(1);
    expect(db.rpcCalls.filter((c) => c.name === 'sync_scan_counts')).toHaveLength(1);
  });
});
