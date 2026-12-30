import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, setup } from './helpers.js';

describe('self sign-up', () => {
  it('tells the login page whether sign-up is open, and fails closed', async () => {
    const { app, db } = setup();
    expect((await request(app).get('/api/signup')).body).toEqual({ open: false, trial_days: 0 });
    db.tables.billing_config = [{ id: true, signup_open: false, trial_days: 14 }];
    expect((await request(app).get('/api/signup')).body).toEqual({ open: false, trial_days: 14 });
    db.tables.billing_config[0].signup_open = true;
    const res = await request(app).get('/api/signup');
    expect(res.body).toEqual({ open: true, trial_days: 14 });
    expect(res.headers['cache-control']).toBe('public, max-age=60');
  });

  it('lets an admin open sign-up from settings', async () => {
    const { app, db, admin } = setup();
    db.tables.billing_config = [{ id: true, bank_name: null, account_number: null, account_holder: null, bank_qr_path: null, support_phone: null, trial_days: 14, signup_open: false }];
    const res = await request(app).put('/api/admin/billing/config').set(auth(admin.token)).send({ signup_open: true, trial_days: 7 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ signup_open: true, trial_days: 7 });
    expect((await request(app).put('/api/admin/billing/config').set(auth(admin.token)).send({ signup_open: 'yes' })).status).toBe(400);
  });

  it('marks accounts made on the admin screen so the sign-up trigger starts no trial', async () => {
    const { app, db, admin } = setup();
    const res = await request(app).post('/api/admin/users').set(auth(admin.token)).send({ email: 'staff@example.mn', password: 'longenough' });
    expect(res.status).toBe(201);
    expect(db.lastCreateUser?.app_metadata).toEqual({ qr_admin_created: true });
  });
});
