import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setup } from './helpers.js';

const SECRET = 'cron-secret-0123456789';

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.SCAN_LOG_RETENTION_DAYS;
});

describe('GET /api/cron/maintenance', () => {
  it('is off without CRON_SECRET and refuses a wrong token', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/cron/maintenance').set('Authorization', `Bearer ${SECRET}`)).status).toBe(404);
    process.env.CRON_SECRET = SECRET;
    expect((await request(app).get('/api/cron/maintenance')).status).toBe(401);
    expect((await request(app).get('/api/cron/maintenance').set('Authorization', 'Bearer nope')).status).toBe(401);
  });

  it('deletes raw scan logs older than the retention period and keeps the daily totals', async () => {
    process.env.CRON_SECRET = SECRET;
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'u', type: 'url', target_url: 'https://a.mn' });
    const old = new Date(Date.now() - 100 * 86_400_000).toISOString();
    db.tables.scan_logs.push({ id: 1, qr_code_id: row.id, scanned_at: old }, { id: 2, qr_code_id: row.id, scanned_at: new Date().toISOString() });
    db.addScanDaily({ qr_code_id: row.id, day: '2026-09-01', n: 1 });
    const res = await request(app).get('/api/cron/maintenance').set('Authorization', `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, deleted: 1, plans_refreshed: 0, reminders_sent: 0 });
    expect(db.rpcCalls.some((c: any) => c.name === 'billing_refresh_due')).toBe(true);
    expect(db.tables.scan_logs.map((s: any) => s.id)).toEqual([2]);
    expect(db.tables.scan_daily).toHaveLength(1);
    expect(db.rpcCalls.find((c: any) => c.name === 'purge_scan_logs')!.args).toEqual({ p_keep_days: 90 });
  });
});
