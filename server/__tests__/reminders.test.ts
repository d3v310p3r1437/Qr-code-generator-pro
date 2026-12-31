import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { emailConfigured, sendEmail } from '../lib/email.js';
import { fmtDeadline, reminderEmail } from '../lib/reminders.js';
import { auth, setup } from './helpers.js';

const KEY = 're_1234567890abcdefXYZ';
const SECRET = 'cron-secret-0123456789';

function setEmail(key: string | undefined, from: string | undefined) {
  if (key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = key;
  if (from === undefined) delete process.env.EMAIL_FROM; else process.env.EMAIL_FROM = from;
}

afterEach(() => {
  setEmail(undefined, undefined);
  delete process.env.CRON_SECRET;
  vi.unstubAllGlobals();
});

describe('email through Resend', () => {
  it('stays off until the key and the sender look right', async () => {
    const f = vi.fn();
    expect(await sendEmail({ to: 'a@b.mn', subject: 's', text: 't' }, f as never)).toBe(false);
    setEmail('nope', 'QR Manager <noreply@munkhly.com>');
    expect(emailConfigured()).toBe(false);
    setEmail(KEY, 'not an address');
    expect(emailConfigured()).toBe(false);
    setEmail(KEY, 'QR Manager <noreply@munkhly.com>\r\nBcc: x@y.z');
    expect(emailConfigured()).toBe(false);
    setEmail(KEY, 'noreply@munkhly.com');
    expect(emailConfigured()).toBe(true);
    expect(f).not.toHaveBeenCalled();
  });

  it('posts plain text and reports refusals as false', async () => {
    setEmail(KEY, 'QR Manager <noreply@munkhly.com>');
    const f = vi.fn().mockResolvedValue(new Response('{"id":"x"}', { status: 200 }));
    expect(await sendEmail({ to: 'a@b.mn', subject: 'Сайн уу', text: 'текст' }, f as never)).toBe(true);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body)).toEqual({ from: 'QR Manager <noreply@munkhly.com>', to: ['a@b.mn'], subject: 'Сайн уу', text: 'текст' });
    expect(await sendEmail({ to: 'a@b.mn', subject: 's', text: 't' }, vi.fn().mockResolvedValue(new Response('{}', { status: 422 })) as never)).toBe(false);
    expect(await sendEmail({ to: 'a@b.mn', subject: 's', text: 't' }, vi.fn().mockRejectedValue(new TypeError('net')) as never)).toBe(false);
  });
});

describe('reminder text', () => {
  const now = Date.parse('2027-01-10T00:00:00Z');

  it('is Mongolian by default, with days left, the date in Ulaanbaatar time and the billing link', () => {
    const m = reminderEmail({ deadline: '2027-01-16T20:00:00Z', plan_code: 'business', on_trial: false, lang: null }, 'https://qr.mn', now);
    expect(m.subject).toBe('Таны Бизнес багцын эрх 7 хоногийн дараа дуусна');
    expect(m.text).toContain('2027.01.17-нд дуусна');
    expect(m.text).toContain('https://qr.mn/billing');
  });

  it('follows the chosen language and says when it is a trial', () => {
    const en = reminderEmail({ deadline: '2027-01-10T20:00:00Z', plan_code: 'business', on_trial: true, lang: 'en' }, null, now);
    expect(en.subject).toBe('Your free trial ends in 1 day');
    const ru = reminderEmail({ deadline: '2027-01-16T00:00:00Z', plan_code: 'basic', on_trial: false, lang: 'ru' }, null, now);
    expect(ru.subject).toBe('Ваш тариф «Базовый» закончится через 6 дн.');
    expect(reminderEmail({ deadline: '2027-01-16T00:00:00Z', plan_code: 'basic', on_trial: false, lang: 'ko' }, null, now).subject).toBe('베이직 요금제가 6일 후 종료됩니다');
    expect(fmtDeadline('2027-01-16T00:00:00Z', 'ru')).toBe('16.01.2027');
  });
});

describe('daily job and admin test', () => {
  it('sends the claimed reminders and releases the ones that failed', async () => {
    process.env.CRON_SECRET = SECRET;
    setEmail(KEY, 'noreply@munkhly.com');
    const { app, db } = setup();
    const soon = new Date(Date.now() + 6.5 * 86_400_000).toISOString();
    db.rpcStubs.set('billing_reminders_claim', () => ({
      data: [
        { user_id: 'u1', deadline: soon, kind: '7d', plan_code: 'basic', on_trial: false, email: 'ok@test.mn', lang: 'mn' },
        { user_id: 'u2', deadline: soon, kind: '7d', plan_code: 'basic', on_trial: false, email: 'bad@test.mn', lang: 'en' },
      ],
      error: null,
    }));
    db.rpcStubs.set('billing_reminder_release', () => ({ data: null, error: null }));
    const f = vi.fn(async (_url: string, init: { body: string }) =>
      new Response('{}', { status: JSON.parse(init.body).to[0] === 'ok@test.mn' ? 200 : 500 }));
    vi.stubGlobal('fetch', f);
    const res = await request(app).get('/api/cron/maintenance').set('Authorization', `Bearer ${SECRET}`);
    expect(res.body.reminders_sent).toBe(1);
    expect(JSON.parse(f.mock.calls[0][1].body).text).toContain(`${process.env.APP_URL}/billing`);
    expect(db.rpcCalls.find((c: any) => c.name === 'billing_reminders_claim')!.args).toEqual({ p_limit: 30 });
    expect(db.rpcCalls.filter((c: any) => c.name === 'billing_reminder_release').map((c: any) => c.args.p_user)).toEqual(['u2']);
  });

  it('skips reminders without email set up or without migration 0017', async () => {
    process.env.CRON_SECRET = SECRET;
    const { app, db } = setup();
    await request(app).get('/api/cron/maintenance').set('Authorization', `Bearer ${SECRET}`);
    expect(db.rpcCalls.some((c: any) => c.name === 'billing_reminders_claim')).toBe(false);
    setEmail(KEY, 'noreply@munkhly.com');
    db.missingRpcs.add('billing_reminders_claim');
    const res = await request(app).get('/api/cron/maintenance').set('Authorization', `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.body.reminders_sent).toBe(0);
  });

  it('lets an admin send a sample reminder to their own address', async () => {
    const { app, db, admin, alice } = setup();
    db.tables.billing_config = [{ id: true, bank_name: null, account_number: null, account_holder: null, bank_qr_path: null, support_phone: null, trial_days: 14 }];
    expect((await request(app).post('/api/admin/billing/email-test').set(auth(admin.token)).send({})).body).toEqual({ configured: false, sent: false });
    expect((await request(app).get('/api/admin/billing/config').set(auth(admin.token))).body.email_configured).toBe(false);
    setEmail(KEY, 'noreply@munkhly.com');
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const on = await request(app).post('/api/admin/billing/email-test').set(auth(admin.token)).send({ lang: 'en' });
    expect(on.body).toEqual({ configured: true, sent: true, to: 'admin@example.mn' });
    expect(JSON.parse(f.mock.calls[0][1].body).subject).toMatch(/^\[Test\] Your Business plan ends in 7 days$/);
    expect((await request(app).post('/api/admin/billing/email-test').set(auth(alice.token))).status).toBe(403);
  });
});
