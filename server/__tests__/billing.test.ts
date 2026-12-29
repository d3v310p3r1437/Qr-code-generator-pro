import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { accessUntil, billingRpcError, billingStatus, daysLeft, monthlyPrice, renewAmount, type SubscriptionRow } from '../lib/billing.js';
import { auth, setup, style } from './helpers.js';

const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

function sub(over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    user_id: 'u',
    plan_code: 'business',
    trial_ends_at: null,
    paid_until: null,
    bonus_until: null,
    unlimited: false,
    qr_limit_override: null,
    custom_price_mnt: null,
    reference: 'QR-ABCDEF',
    suspended: false,
    revoked: false,
    ...over,
  };
}

const PLANS = [
  { code: 'free', name: 'Үнэгүй', price_mnt: 0, dynamic_limit: 3, rank: 0, active: true },
  { code: 'basic', name: 'Энгийн', price_mnt: 9900, dynamic_limit: 30, rank: 1, active: true },
  { code: 'business', name: 'Бизнес', price_mnt: 29900, dynamic_limit: 300, rank: 2, active: true },
];

function seedBilling(db: ReturnType<typeof setup>['db']) {
  db.tables.plans = PLANS.map((p) => ({ ...p }));
  db.tables.billing_config = [{ id: true, bank_name: null, account_number: null, account_holder: null, bank_qr_path: null, support_phone: null, trial_days: 14 }];
}

describe('billing helpers', () => {
  it('reads the state of a subscription', () => {
    expect(billingStatus(sub({ unlimited: true }))).toBe('unlimited');
    expect(billingStatus(sub({ plan_code: 'free' }))).toBe('free');
    expect(billingStatus(sub({ trial_ends_at: iso(3) }))).toBe('trial');
    expect(billingStatus(sub({ trial_ends_at: iso(3), paid_until: iso(10) }))).toBe('active');
    expect(billingStatus(sub({ paid_until: iso(-1), bonus_until: iso(5) }))).toBe('bonus');
    expect(billingStatus(sub({ paid_until: iso(-1) }))).toBe('expired');
    expect(billingStatus(sub({ paid_until: iso(10), suspended: true }))).toBe('suspended');
    expect(billingStatus(sub({ paid_until: iso(10), suspended: true, revoked: true }))).toBe('revoked');
  });

  it('takes the latest of trial, paid and bonus as the end of access', () => {
    const s = sub({ trial_ends_at: iso(3), paid_until: iso(10), bonus_until: iso(7) });
    expect(Date.parse(accessUntil(s)!)).toBeCloseTo(Date.now() + 10 * DAY, -4);
    expect(daysLeft(s)).toBe(10);
    expect(accessUntil(sub({ unlimited: true, paid_until: iso(10) }))).toBeNull();
    expect(daysLeft(sub({ unlimited: true }))).toBeNull();
    expect(daysLeft(sub({ paid_until: iso(-2) }))).toBe(0);
  });

  it('prices renewals: 12 months cost 10, an agreed price applies to its own plan only', () => {
    expect(renewAmount(9900, 1)).toBe(9900);
    expect(renewAmount(9900, 3)).toBe(29700);
    expect(renewAmount(29900, 12)).toBe(299000);
    const s = sub({ plan_code: 'basic', custom_price_mnt: 5000 });
    expect(monthlyPrice(PLANS[1], s)).toBe(5000);
    expect(monthlyPrice(PLANS[2], s)).toBe(29900);
  });

  it('maps database errors to API errors', () => {
    expect(billingRpcError({ code: 'P0001', message: 'claim_open' }).code).toBe('claim_open');
    expect(billingRpcError({ code: 'P0001', message: 'claim_not_open' }).code).toBe('claim_not_open');
    expect(billingRpcError({ code: 'P0001', message: 'not_upgradable' }).status).toBe(409);
    expect(billingRpcError({ code: 'P0001', message: 'invalid_months' })).toMatchObject({ code: 'validation', fields: { months: expect.any(String) } });
    expect(billingRpcError({ code: 'PGRST202', message: 'Could not find the function' }).code).toBe('billing_unavailable');
    expect(billingRpcError({ code: 'XX000', message: 'boom' }).code).toBe('server_error');
  });
});

describe('billing endpoints for a person', () => {
  it('shows plans, subscription, payment details and prices', async () => {
    const { app, db, alice } = setup();
    seedBilling(db);
    db.tables.billing_config[0] = { ...db.tables.billing_config[0], bank_name: 'Хаан банк', account_number: '5000 1234 56', account_holder: 'Б. Бат', bank_qr_path: 'billing/qr.png' };
    db.rpcStubs.set('ensure_subscription', (a) => ({ data: sub({ user_id: a.p_user, plan_code: 'basic', paid_until: iso(5), custom_price_mnt: 8000 }), error: null }));
    db.tables.payment_claims = [{ id: '6a1f2f0e-0000-4000-8000-000000000001', user_id: alice.user.id, kind: 'renew', plan_code: 'basic', months: 1, amount_mnt: 8000, reference: 'QR-ABCDEF', status: 'pending', created_at: iso(0) }];

    const res = await request(app).get('/api/billing').set(auth(alice.token));
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.plans.map((p: any) => p.code)).toEqual(['free', 'basic', 'business']);
    expect(res.body.subscription).toMatchObject({ plan_code: 'basic', plan_name: 'Энгийн', status: 'active', days_left: 5, qr_limit: 30, reference: 'QR-ABCDEF' });
    expect(res.body.open_claim).toMatchObject({ amount_mnt: 8000, status: 'pending' });
    expect(res.body.payment).toMatchObject({ bank_name: 'Хаан банк', account_number: '5000 1234 56' });
    expect(res.body.payment.bank_qr_url).toMatch(/\/storage\/v1\/object\/public\/qrcodes\/billing\/qr\.png$/);
    const opt = (plan: string, m: number) => res.body.renew_options.find((o: any) => o.plan_code === plan && o.months === m).amount_mnt;
    expect(opt('basic', 12)).toBe(80000);
    expect(opt('business', 1)).toBe(29900);
    expect(res.body.renew_options.some((o: any) => o.plan_code === 'free')).toBe(false);
  });

  it('works for an expired account, which must be able to pay', async () => {
    const { app, db, alice } = setup();
    seedBilling(db);
    db.tables.profiles.find((p) => p.id === alice.user.id)!.expires_at = iso(-3);
    db.rpcStubs.set('ensure_subscription', () => ({ data: sub({ paid_until: iso(-3) }), error: null }));
    const res = await request(app).get('/api/billing').set(auth(alice.token));
    expect(res.status).toBe(200);
    expect(res.body.subscription.status).toBe('expired');
    expect(res.body.payment).toBeNull();
  });

  it('hides payment details and prices from a blocked account', async () => {
    const { app, db, alice } = setup();
    seedBilling(db);
    db.tables.billing_config[0].account_number = '5000123456';
    db.rpcStubs.set('ensure_subscription', () => ({ data: sub({ paid_until: iso(10), suspended: true }), error: null }));
    const res = await request(app).get('/api/billing').set(auth(alice.token));
    expect(res.body.subscription.status).toBe('suspended');
    expect(res.body.payment).toBeNull();
    expect(res.body.renew_options).toEqual([]);
  });

  it('tells an admin that billing does not apply', async () => {
    const { app, db, admin } = setup();
    seedBilling(db);
    const res = await request(app).get('/api/billing').set(auth(admin.token));
    expect(res.body).toMatchObject({ role: 'admin', subscription: null });
    expect(db.rpcCalls.some((c) => c.name === 'ensure_subscription')).toBe(false);
  });

  it('says billing is not ready when migration 0014 has not run', async () => {
    const { app, alice } = setup();
    const res = await request(app).get('/api/billing').set(auth(alice.token));
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('billing_unavailable');
  });

  it('needs a sign-in', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/billing')).status).toBe(401);
  });

  it('creates a claim with the amount from the database, never from the browser', async () => {
    const { app, db, alice } = setup();
    db.rpcStubs.set('create_payment_claim', (a) => ({
      data: { id: '6a1f2f0e-0000-4000-8000-000000000002', user_id: a.p_user, kind: a.p_kind, plan_code: a.p_plan, months: a.p_months, amount_mnt: 29700, reference: 'QR-ABCDEF', status: 'pending', created_at: iso(0) },
      error: null,
    }));
    const extra = await request(app).post('/api/billing/claims').set(auth(alice.token)).send({ kind: 'renew', plan_code: 'basic', months: 3, amount_mnt: 1 });
    expect(extra.status).toBe(400);
    const res = await request(app).post('/api/billing/claims').set(auth(alice.token)).send({ kind: 'renew', plan_code: 'basic', months: 3 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount_mnt: 29700, status: 'pending', reference: 'QR-ABCDEF' });
    const call = db.rpcCalls.find((c) => c.name === 'create_payment_claim')!;
    expect(call.args).toEqual({ p_user: alice.user.id, p_kind: 'renew', p_plan: 'basic', p_months: 3 });
  });

  it('refuses a second open claim and a blocked account', async () => {
    const { app, db, alice } = setup();
    db.rpcStubs.set('create_payment_claim', () => ({ data: null, error: { code: 'P0001', message: 'claim_open' } }));
    const open = await request(app).post('/api/billing/claims').set(auth(alice.token)).send({ kind: 'renew', plan_code: 'basic', months: 1 });
    expect(open.status).toBe(409);
    expect(open.body.error).toBe('claim_open');
    db.rpcStubs.set('create_payment_claim', () => ({ data: null, error: { code: 'P0001', message: 'account_blocked' } }));
    const blocked = await request(app).post('/api/billing/claims').set(auth(alice.token)).send({ kind: 'upgrade', plan_code: 'business' });
    expect(blocked.status).toBe(403);
    const free = await request(app).post('/api/billing/claims').set(auth(alice.token)).send({ kind: 'renew', plan_code: 'free', months: 1 });
    expect(free.status).toBe(400);
  });

  it('quotes a price and cancels the open claim', async () => {
    const { app, db, alice } = setup();
    db.rpcStubs.set('ensure_subscription', () => ({ data: sub(), error: null }));
    db.rpcStubs.set('billing_quote', () => ({ data: 10000, error: null }));
    const q = await request(app).post('/api/billing/quote').set(auth(alice.token)).send({ kind: 'upgrade', plan_code: 'business' });
    expect(q.status).toBe(200);
    expect(q.body).toEqual({ kind: 'upgrade', plan_code: 'business', months: 0, amount_mnt: 10000 });
    db.rpcStubs.set('cancel_payment_claim', () => ({ data: true, error: null }));
    expect((await request(app).delete('/api/billing/claims/open').set(auth(alice.token))).status).toBe(204);
    db.rpcStubs.set('cancel_payment_claim', () => ({ data: false, error: null }));
    expect((await request(app).delete('/api/billing/claims/open').set(auth(alice.token))).status).toBe(404);
  });
});

describe('billing endpoints for an admin', () => {
  it('keeps people out', async () => {
    const { app, alice } = setup();
    const id = '6a1f2f0e-0000-4000-8000-000000000003';
    for (const [method, path] of [
      ['get', '/api/admin/billing/claims'],
      ['post', `/api/admin/billing/claims/${id}/approve`],
      ['post', `/api/admin/billing/claims/${id}/reject`],
      ['post', `/api/admin/billing/users/${id}/bonus`],
      ['post', `/api/admin/billing/users/${id}/status`],
      ['get', `/api/admin/billing/users/${id}`],
      ['get', '/api/admin/billing/config'],
      ['put', '/api/admin/billing/config'],
    ] as const) {
      const res = await (request(app) as any)[method](path).set(auth(alice.token)).send({});
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it('lists open claims with the email of each person', async () => {
    const { app, db, alice, bob, admin } = setup();
    db.tables.payment_claims = [
      { id: '6a1f2f0e-0000-4000-8000-000000000004', user_id: alice.user.id, kind: 'renew', plan_code: 'basic', months: 1, amount_mnt: 9900, reference: 'QR-AAAAAA', status: 'pending', created_at: iso(-1) },
      { id: '6a1f2f0e-0000-4000-8000-000000000005', user_id: bob.user.id, kind: 'renew', plan_code: 'basic', months: 1, amount_mnt: 9900, reference: 'QR-BBBBBB', status: 'approved', created_at: iso(-2) },
    ];
    const res = await request(app).get('/api/admin/billing/claims').set(auth(admin.token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ email: 'alice@example.mn', reference: 'QR-AAAAAA' });
    const all = await request(app).get('/api/admin/billing/claims?status=all').set(auth(admin.token));
    expect(all.body).toHaveLength(2);
  });

  it('approves, rejects, gives bonus days and blocks, always naming the admin', async () => {
    const { app, db, alice, admin } = setup();
    seedBilling(db);
    const claim = '6a1f2f0e-0000-4000-8000-000000000006';
    db.rpcStubs.set('approve_payment_claim', () => ({ data: sub({ plan_code: 'basic', paid_until: iso(31) }), error: null }));
    const ok = await request(app).post(`/api/admin/billing/claims/${claim}/approve`).set(auth(admin.token)).send({ paid_mnt: 9000, note: 'хаан банк' });
    expect(ok.status).toBe(200);
    expect(ok.body.subscription).toMatchObject({ plan_code: 'basic', status: 'active', qr_limit: 30 });
    expect(db.rpcCalls.find((c) => c.name === 'approve_payment_claim')!.args).toEqual({ p_claim: claim, p_admin: admin.user.id, p_paid_mnt: 9000, p_months: null, p_note: 'хаан банк' });

    db.rpcStubs.set('approve_payment_claim', () => ({ data: null, error: { code: 'P0001', message: 'claim_not_open' } }));
    expect((await request(app).post(`/api/admin/billing/claims/${claim}/approve`).set(auth(admin.token)).send({})).status).toBe(409);

    db.rpcStubs.set('reject_payment_claim', (a) => ({ data: { id: a.p_claim, user_id: alice.user.id, kind: 'renew', plan_code: 'basic', months: 1, amount_mnt: 9900, reference: 'QR-AAAAAA', status: 'rejected', decision_note: a.p_note, created_at: iso(0) }, error: null }));
    const rej = await request(app).post(`/api/admin/billing/claims/${claim}/reject`).set(auth(admin.token)).send({ note: 'мөнгө ороогүй' });
    expect(rej.body).toMatchObject({ status: 'rejected', decision_note: 'мөнгө ороогүй' });

    db.rpcStubs.set('grant_bonus', () => ({ data: sub({ paid_until: iso(-1), bonus_until: iso(7) }), error: null }));
    const bonus = await request(app).post(`/api/admin/billing/users/${alice.user.id}/bonus`).set(auth(admin.token)).send({ days: 7 });
    expect(bonus.body.subscription.status).toBe('bonus');
    expect((await request(app).post(`/api/admin/billing/users/${alice.user.id}/bonus`).set(auth(admin.token)).send({ days: 0 })).status).toBe(400);

    db.rpcStubs.set('set_subscription_block', () => ({ data: sub({ paid_until: iso(7), suspended: true }), error: null }));
    const block = await request(app).post(`/api/admin/billing/users/${alice.user.id}/status`).set(auth(admin.token)).send({ action: 'suspend' });
    expect(block.body.subscription.status).toBe('suspended');
    expect((await request(app).post(`/api/admin/billing/users/${admin.user.id}/status`).set(auth(admin.token)).send({ action: 'suspend' })).status).toBe(400);
  });

  it('saves the payment details for the bank transfer', async () => {
    const { app, db, admin } = setup();
    seedBilling(db);
    const bad = await request(app).put('/api/admin/billing/config').set(auth(admin.token)).send({ bank_qr_path: '../secret.png' });
    expect(bad.status).toBe(400);
    const res = await request(app)
      .put('/api/admin/billing/config')
      .set(auth(admin.token))
      .send({ bank_name: 'Хаан банк', account_number: '5000 1234 56', account_holder: 'Б. Бат', support_phone: '+976 9911 2233', trial_days: 14, bank_qr_path: 'billing/qr.png' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ bank_name: 'Хаан банк', account_number: '5000 1234 56', trial_days: 14 });
    expect(db.tables.billing_config[0]).toMatchObject({ account_holder: 'Б. Бат', updated_by: admin.user.id });
    const read = await request(app).get('/api/admin/billing/config').set(auth(admin.token));
    expect(read.body.bank_qr_url).toMatch(/billing\/qr\.png$/);
  });

  it('keeps billing in step when the existing admin screen changes a date or limit', async () => {
    const { app, db, alice, admin } = setup();
    db.rpcStubs.set('admin_set_access', () => ({ data: sub(), error: null }));
    const res = await request(app).patch(`/api/admin/users/${alice.user.id}`).set(auth(admin.token)).send({ expires_at: '2030-01-01T00:00:00Z' });
    expect(res.status).toBe(200);
    expect(db.rpcCalls.find((c) => c.name === 'admin_set_access')!.args).toEqual({
      p_user: alice.user.id, p_admin: admin.user.id, p_set_expiry: true, p_expires_at: '2030-01-01T00:00:00Z', p_qr_limit: null, p_note: null,
    });
    db.rpcCalls.length = 0;
    await request(app).patch(`/api/admin/users/${alice.user.id}`).set(auth(admin.token)).send({ allowed_qr_types: ['url'] });
    expect(db.rpcCalls.some((c) => c.name === 'admin_set_access')).toBe(false);
  });
});

describe('quota counts dynamic codes only', () => {
  it('lets a full account still make static codes, and /me counts what the limit counts', async () => {
    const { app, db, alice } = setup();
    db.tables.profiles.find((p) => p.id === alice.user.id)!.qr_limit = 1;
    db.addQr({ user_id: alice.user.id, title: 't', type: 'text', config: { content: 'hi' } });
    const dyn = await request(app).post('/api/qr-codes').set(auth(alice.token)).send({ type: 'url', title: 'u', content: { url: 'https://a.mn' }, style });
    expect(dyn.status).toBe(201);
    const more = await request(app).post('/api/qr-codes').set(auth(alice.token)).send({ type: 'url', title: 'u2', content: { url: 'https://b.mn' }, style });
    expect(more.status).toBe(403);
    const txt = await request(app).post('/api/qr-codes').set(auth(alice.token)).send({ type: 'text', title: 't2', content: { text: 'hello' }, style });
    expect(txt.status).toBe(201);
    const me = await request(app).get('/api/me').set(auth(alice.token));
    expect(me.body.qr_count).toBe(1);
  });
});
