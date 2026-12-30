import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, setup, style } from './helpers.js';

const create = (app: any, token: string, body: Record<string, unknown>) =>
  request(app).post('/api/qr-codes').set(auth(token)).send({ style, ...body });

function withPlans() {
  const ctx = setup();
  const free = ctx.db.addUser({ email: 'free@example.mn', qr_limit: 3, plan_code: 'free' });
  const basic = ctx.db.addUser({ email: 'basic@example.mn', qr_limit: 30, plan_code: 'basic' });
  const biz = ctx.db.addUser({ email: 'biz@example.mn', qr_limit: 300, plan_code: 'business' });
  return { ...ctx, free, basic, biz };
}

describe('plan tiers', () => {
  it('lets each plan create only its own types', async () => {
    const { app, free, basic, biz } = withPlans();
    expect((await create(app, free.token, { title: 'A', type: 'url', content: { url: 'https://a.mn' } })).status).toBe(201);
    expect((await create(app, free.token, { title: 'T', type: 'text', content: { text: 'x' } })).status).toBe(201);
    const ev = await create(app, free.token, { title: 'E', type: 'feedback', content: { question: 'Сайн уу?' } });
    expect([ev.status, ev.body.error]).toEqual([403, 'plan_locked']);
    expect(ev.body.message).toMatch(/Энгийн багцаас/);
    const menu = await create(app, basic.token, { title: 'M', type: 'menu', content: {} });
    expect([menu.status, menu.body.error]).toEqual([403, 'plan_locked']);
    expect(menu.body.message).toMatch(/Бизнес багцаас/);
    const fb = await create(app, basic.token, { title: 'F', type: 'feedback', content: { question: 'Сайн уу?' } });
    expect(fb.status).not.toBe(403);
    const bizUrl = await create(app, biz.token, { title: 'U', type: 'url', content: { url: 'https://a.mn' }, once_per_device: true });
    expect(bizUrl.status).toBe(201);
  });

  it('locks settings by plan on create', async () => {
    const { app, free, basic } = withPlans();
    const url = { title: 'A', type: 'url', content: { url: 'https://a.mn' } };
    for (const [extra, field] of [
      [{ password: 'pass1234' }, 'password'],
      [{ scan_limit: 10 }, 'scan_limit'],
      [{ folder: 'Салбар' }, 'folder'],
      [{ tags: ['a'] }, 'folder'],
    ] as const) {
      const res = await create(app, free.token, { ...url, ...extra });
      expect([res.status, res.body.error, Object.keys(res.body.fields ?? {})]).toEqual([403, 'plan_locked', [field]]);
    }
    expect((await create(app, basic.token, { ...url, password: 'pass1234', folder: 'Салбар', scan_limit: 5 })).status).toBe(201);
    const once = await create(app, basic.token, { ...url, once_per_device: true });
    expect([once.status, once.body.fields]).toEqual([403, { once_per_device: expect.stringMatching(/Бизнес/) }]);
    const routing = await create(app, basic.token, {
      ...url, routing_rules: [{ devices: ['android'], url: 'https://play.mn' }],
    });
    expect(routing.status).toBe(403);
  });

  it('keeps settings from an earlier plan on edit but refuses new ones, and locks types the plan lost', async () => {
    const { app, db, free } = withPlans();
    const row = db.addQr({
      user_id: free.user.id, title: 'Old', type: 'url', target_url: 'https://a.mn', bio_data: { url: 'https://a.mn' },
      scan_limit: 50, folder: 'Хуучин', tags: ['x'],
    });
    const keep = await request(app).patch(`/api/qr-codes/${row.id}`).set(auth(free.token)).send({ title: 'New', scan_limit: 50, folder: 'Хуучин', tags: ['x'] });
    expect(keep.status).toBe(200);
    const off = await request(app).patch(`/api/qr-codes/${row.id}`).set(auth(free.token)).send({ scan_limit: null, folder: null, tags: [] });
    expect(off.status).toBe(200);
    const change = await request(app).patch(`/api/qr-codes/${row.id}`).set(auth(free.token)).send({ scan_limit: 10 });
    expect([change.status, change.body.error]).toEqual([403, 'plan_locked']);
    const pw = await request(app).patch(`/api/qr-codes/${row.id}`).set(auth(free.token)).send({ password: 'pass1234' });
    expect(pw.status).toBe(403);

    const menu = db.addQr({ user_id: free.user.id, title: 'Цэс', type: 'menu', bio_data: {} });
    const edit = await request(app).patch(`/api/qr-codes/${menu.id}`).set(auth(free.token)).send({ title: 'x' });
    expect([edit.status, edit.body.error]).toEqual([403, 'plan_locked']);
    expect(edit.body.message).toMatch(/уншигдсаар/);
    expect((await request(app).delete(`/api/qr-codes/${menu.id}`).set(auth(free.token))).status).toBe(204);
  });

  it('shows the scan count to every plan and the details only on Бизнес', async () => {
    const { app, db, free, biz } = withPlans();
    const a = db.addQr({ user_id: free.user.id, title: 'A', type: 'url', target_url: 'https://a.mn', scan_count: 7 });
    const b = db.addQr({ user_id: biz.user.id, title: 'B', type: 'url', target_url: 'https://a.mn', scan_count: 7 });
    const lockedRes = await request(app).get(`/api/qr-codes/${a.id}/analytics`).set(auth(free.token));
    expect(lockedRes.body).toMatchObject({ total: 7, locked: true, byCountry: {}, recent: [] });
    const full = await request(app).get(`/api/qr-codes/${b.id}/analytics`).set(auth(biz.token));
    expect(full.body.total).toBe(7);
    expect(full.body.locked).toBeUndefined();
  });

  it('marks public pages of Үнэгүй owners and tells the app the plan', async () => {
    const { app, db, free, biz } = withPlans();
    const a = db.addQr({ user_id: free.user.id, title: 'A', type: 'vcard', bio_data: { firstName: 'A' } });
    const b = db.addQr({ user_id: biz.user.id, title: 'B', type: 'vcard', bio_data: { firstName: 'B' } });
    expect((await request(app).get(`/api/public/qr-codes/${a.id}`)).body.badge).toBe(true);
    expect((await request(app).get(`/api/public/qr-codes/${b.id}`)).body.badge).toBe(false);
    expect((await request(app).get('/api/me').set(auth(free.token))).body.plan).toBe('free');
  });

  it('refreshes the plan when its period has ended', async () => {
    const { app, db, free } = withPlans();
    const prof = db.tables.profiles.find((p) => p.id === free.user.id)!;
    prof.plan_code = 'business';
    prof.plan_until = '2020-01-01T00:00:00Z';
    db.rpcStubs.set('billing_refresh', () => {
      prof.plan_code = 'free';
      prof.plan_until = null;
      return { data: null, error: null };
    });
    const me = await request(app).get('/api/me').set(auth(free.token));
    expect(me.body.plan).toBe('free');
    expect(db.rpcCalls.filter((c) => c.name === 'billing_refresh')).toHaveLength(1);
  });
});

describe('plan status after a period ends', () => {
  it('shows Үнэгүй for accounts with a Free window and «expired» for accounts from before', async () => {
    const { billingStatus } = await import('../lib/billing.js');
    const base = {
      user_id: 'u', plan_code: 'business', trial_ends_at: '2020-01-01T00:00:00Z', paid_until: null, bonus_until: null,
      unlimited: false, qr_limit_override: null, custom_price_mnt: null, reference: 'QR-ABCDEF', suspended: false, revoked: false,
    };
    expect(billingStatus({ ...base, free_until: '2020-01-15T00:00:00Z' })).toBe('free');
    expect(billingStatus({ ...base, free_until: null })).toBe('expired');
    expect(billingStatus({ ...base, trial_ends_at: '2999-01-01T00:00:00Z', free_until: '2999-01-15T00:00:00Z' })).toBe('trial');
  });
});
