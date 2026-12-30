import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { claimMessage, notifyAdmin, telegramConfigured } from '../lib/notify.js';
import { auth, setup } from './helpers.js';

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawABC';

function setTelegram(token: string | undefined, chat: string | undefined) {
  if (token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = token;
  if (chat === undefined) delete process.env.TELEGRAM_CHAT_ID; else process.env.TELEGRAM_CHAT_ID = chat;
}

afterEach(() => {
  setTelegram(undefined, undefined);
  vi.unstubAllGlobals();
});

describe('telegram alerts', () => {
  it('stays off until both the token and the chat id look right', async () => {
    const f = vi.fn();
    expect(await notifyAdmin('hi', f as never)).toBe(false);
    setTelegram('not-a-token', '12345');
    expect(telegramConfigured()).toBe(false);
    setTelegram(TOKEN, 'abc');
    expect(telegramConfigured()).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('sends plain text to the chat and reports Telegram refusals as false', async () => {
    setTelegram(TOKEN, '-1001234567890');
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    expect(await notifyAdmin('сайн уу', f as never)).toBe(true);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(init.body)).toEqual({ chat_id: '-1001234567890', text: 'сайн уу', disable_web_page_preview: true });
    expect(JSON.parse(init.body).parse_mode).toBeUndefined();
    const bad = vi.fn().mockResolvedValue(new Response('{"ok":false}', { status: 401 }));
    expect(await notifyAdmin('x', bad as never)).toBe(false);
    const down = vi.fn().mockRejectedValue(new TypeError('network'));
    expect(await notifyAdmin('x', down as never)).toBe(false);
  });

  it('writes the claim alert in Mongolian with the reference and the admin link', () => {
    const text = claimMessage({ email: 'a@b.mn', kind: 'renew', plan_name: 'Энгийн', months: 3, amount_mnt: 29700, reference: 'QR-ABCDEF' }, 'https://qr.example.mn/admin');
    expect(text).toContain('a@b.mn');
    expect(text).toContain('Энгийн, 3 сар');
    expect(text).toContain('29,700₮');
    expect(text).toContain('QR-ABCDEF');
    expect(text).toContain('https://qr.example.mn/admin');
    expect(claimMessage({ email: null, kind: 'upgrade', plan_name: 'Бизнес', months: 0, amount_mnt: 10000, reference: 'QR-ABCDEF' }, null)).toContain('Бизнес руу ахиулах');
  });

  it('alerts the admin when a person presses «Төлсөн», and the claim still succeeds if Telegram is down', async () => {
    const { app, db, alice } = setup();
    setTelegram(TOKEN, '12345');
    db.tables.plans = [{ code: 'basic', name: 'Энгийн', price_mnt: 9900, dynamic_limit: 30, rank: 1, active: true }];
    db.rpcStubs.set('create_payment_claim', (a) => ({
      data: { id: '6a1f2f0e-0000-4000-8000-000000000009', user_id: a.p_user, kind: 'renew', plan_code: 'basic', months: 1, amount_mnt: 9900, reference: 'QR-ABCDEF', status: 'pending', created_at: new Date().toISOString() },
      error: null,
    }));
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const res = await request(app).post('/api/billing/claims').set(auth(alice.token)).send({ kind: 'renew', plan_code: 'basic', months: 1 });
    expect(res.status).toBe(201);
    const sent = JSON.parse(f.mock.calls[0][1].body).text as string;
    expect(sent).toContain('alice@example.mn');
    expect(sent).toContain('Энгийн, 1 сар');
    expect(sent).toContain('/admin');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('down')));
    const again = await request(app).post('/api/billing/claims').set(auth(alice.token)).send({ kind: 'renew', plan_code: 'basic', months: 1 });
    expect(again.status).toBe(201);
  });

  it('lets an admin send a test alert and see whether it is set up', async () => {
    const { app, db, admin, alice } = setup();
    db.tables.billing_config = [{ id: true, bank_name: null, account_number: null, account_holder: null, bank_qr_path: null, support_phone: null, trial_days: 14 }];
    const off = await request(app).post('/api/admin/billing/notify-test').set(auth(admin.token));
    expect(off.body).toEqual({ configured: false, sent: false });
    expect((await request(app).get('/api/admin/billing/config').set(auth(admin.token))).body.telegram_configured).toBe(false);
    setTelegram(TOKEN, '12345');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));
    const on = await request(app).post('/api/admin/billing/notify-test').set(auth(admin.token));
    expect(on.body).toEqual({ configured: true, sent: true });
    expect((await request(app).post('/api/admin/billing/notify-test').set(auth(alice.token))).status).toBe(403);
  });
});
