import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, imageUrl, setup, style } from './helpers.js';

const create = (app: any, token: string, body: Record<string, unknown>) =>
  request(app).post('/api/qr-codes').set(auth(token)).send({ style, ...body });

describe('POST /api/qr-codes', () => {
  it('creates a url QR owned by the token user with a normalised target', async () => {
    const { app, db, alice } = setup();
    const res = await create(app, alice.token, { title: 'Site', type: 'url', content: { url: 'example.mn/path' } });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      type: 'url', user_id: alice.user.id, target_url: 'https://example.mn/path', has_password: false, scan_count: 0, is_active: true,
    });
    expect(res.body.content).toEqual({ url: 'https://example.mn/path' });
    expect(res.body.style).toEqual(style);
    expect(db.tables.qr_codes[0].user_id).toBe(alice.user.id);
  });

  it('accepts a client pre-generated id and reports a duplicate as conflict', async () => {
    const { app, alice } = setup();
    const id = '0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d10';
    const first = await create(app, alice.token, { id, title: 'A', type: 'text', content: { text: 'hi' } });
    expect(first.status).toBe(201);
    expect(first.body.id).toBe(id);
    const again = await create(app, alice.token, { id, title: 'A', type: 'text', content: { text: 'hi' } });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('conflict');
  });

  it('computes static payloads on the server', async () => {
    const { app, alice } = setup();
    const phone = await create(app, alice.token, { title: 'Call', type: 'phone', content: { phone: '+976 9911-2233' } });
    expect(phone.body.target_url).toBe('tel:+97699112233');
    const wifi = await create(app, alice.token, { title: 'Wi-Fi', type: 'wifi', content: { ssid: 'Cafe;1', password: 'pa:ss,word', encryption: 'WPA' } });
    expect(wifi.body.target_url).toBe('WIFI:T:WPA;S:Cafe\\;1;P:pa\\:ss\\,word;;');
    const text = await create(app, alice.token, { title: 'T', type: 'text', content: { text: 'Сайн уу' } });
    expect(text.body.target_url).toBe('Сайн уу');
  });

  it('rejects a client-supplied target_url, user_id or scan_count (strict schema)', async () => {
    const { app, db, alice, bob } = setup();
    for (const extra of [{ target_url: 'https://evil.example' }, { user_id: bob.user.id }, { scan_count: 999 }, { config: { password: 'x' } }]) {
      const res = await create(app, alice.token, { title: 'X', type: 'text', content: { text: 'hi' }, ...extra });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation');
    }
    expect(db.tables.qr_codes).toHaveLength(0);
  });

  it('rejects javascript: and other non-http URLs everywhere', async () => {
    const { app, alice } = setup();
    const bad = [
      { type: 'url', content: { url: 'javascript:alert(1)' } },
      { type: 'url', content: { url: 'data:text/html,<b>x</b>' } },
      { type: 'url', content: { url: 'https://ok.mn' }, routing_rules: [{ startTime: '09:00', endTime: '10:00', url: 'javascript:alert(1)' }] },
      { type: 'app', content: { iosUrl: 'javascript:alert(1)', androidUrl: 'https://play.google.com/x' } },
      { type: 'bio', content: { name: 'A', links: [{ id: '1', label: 'x', url: 'javascript:alert(1)' }] } },
    ];
    for (const body of bad) {
      const res = await create(app, alice.token, { title: 'X', ...body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error).toBe('validation');
    }
  });

  it('enforces the quota atomically through the RPC', async () => {
    const { app, db, alice } = setup();
    db.tables.profiles.find((p) => p.id === alice.user.id)!.qr_limit = 1;
    expect((await create(app, alice.token, { title: 'A', type: 'url', content: { url: 'https://a.mn' } })).status).toBe(201);
    const res = await create(app, alice.token, { title: 'B', type: 'url', content: { url: 'https://b.mn' } });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('quota_exceeded');
    expect(db.rpcCalls.every((c) => c.args.p_user_id === alice.user.id)).toBe(true);
  });

  it('enforces allowed types', async () => {
    const { app, db, alice } = setup();
    db.tables.profiles.find((p) => p.id === alice.user.id)!.allowed_qr_types = ['url'];
    const res = await create(app, alice.token, { title: 'A', type: 'text', content: { text: '1' } });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('type_not_allowed');
  });

  it('fails closed when the quota RPC is missing', async () => {
    const { app, db, alice } = setup();
    db.missingRpcs.add('create_qr_code');
    const res = await create(app, alice.token, { title: 'A', type: 'text', content: { text: '1' } });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'server_error', ref: expect.stringMatching(/^[0-9a-f]{8}$/) });
    expect(db.tables.qr_codes).toHaveLength(0);
  });

  it('blocks writes for an expired account', async () => {
    const { app, db, alice } = setup();
    const id = db.addQr({ user_id: alice.user.id, title: 'x', type: 'url', target_url: 'https://a.mn', bio_data: { url: 'https://a.mn' } }).id;
    db.tables.profiles.find((p) => p.id === alice.user.id)!.expires_at = '2020-01-01T00:00:00Z';
    const res = await create(app, alice.token, { title: 'A', type: 'text', content: { text: '1' } });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('account_expired');
    const patch = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ title: 'y' });
    expect(patch.body.error).toBe('account_expired');
  });

  it('rejects password, expiry, limit and routing on static types', async () => {
    const { app, alice } = setup();
    for (const extra of [{ password: 'secret1' }, { scan_limit: 5 }, { expires_at: '2030-01-01T00:00:00Z' }]) {
      const res = await create(app, alice.token, { title: 'A', type: 'text', content: { text: '1' }, ...extra });
      expect(res.status).toBe(400);
    }
    const routing = await create(app, alice.token, {
      title: 'A', type: 'vcard', content: { firstName: 'Bat' }, routing_rules: [{ startTime: '09:00', endTime: '10:00', url: 'https://a.mn' }],
    });
    expect(routing.status).toBe(400);
  });

  it('stores a password as a bcrypt hash in qr_secrets, never in config or the response', async () => {
    const { app, db, alice } = setup();
    const res = await create(app, alice.token, { title: 'Locked', type: 'url', content: { url: 'https://a.mn' }, password: 'hunter22' });
    expect(res.status).toBe(201);
    expect(res.body.has_password).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('hunter22');
    expect(db.tables.qr_secrets[0].password_hash).toMatch(/^\$2[aby]\$10\$/);
    expect(db.tables.qr_codes[0].config.password).toBeUndefined();
  });

  it('only accepts storage URLs under the owner folder', async () => {
    const { app, alice, bob } = setup();
    const theirs = await create(app, alice.token, { title: 'A', type: 'text', content: { text: '1' }, qr_image_url: imageUrl(bob.user.id, 'x.png') });
    expect(theirs.status).toBe(400);
    const external = await create(app, alice.token, { title: 'A', type: 'text', content: { text: '1' }, style: { ...style, logoSrc: 'https://evil.example/logo.png' } });
    expect(external.status).toBe(400);
    const own = await create(app, alice.token, {
      title: 'A', type: 'text', content: { text: '1' }, qr_image_url: imageUrl(alice.user.id, 'a.png'),
      style: { ...style, logoSrc: imageUrl(alice.user.id, 'logos/l.png'), logoSize: 20 },
    });
    expect(own.status).toBe(201);
    const file = await create(app, alice.token, {
      id: '0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d11', title: 'F', type: 'file', content: { fileName: 'a.pdf' },
      file_url: `${bob.user.id}/0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d11/a.pdf`, file_type: 'application/pdf',
    });
    expect(file.status).toBe(400);
    const html = await create(app, alice.token, {
      id: '0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d12', title: 'F', type: 'file', content: { fileName: 'a.html' },
      file_url: `${alice.user.id}/0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d12/a.html`, file_type: 'text/html',
    });
    expect(html.status).toBe(400);
  });
});

describe('ownership (IDOR)', () => {
  async function aliceRow(app: any, token: string) {
    const res = await create(app, token, { title: 'Mine', type: 'url', content: { url: 'https://alice.mn' } });
    return res.body.id as string;
  }

  it('lists only the caller rows', async () => {
    const { app, alice, bob } = setup();
    await aliceRow(app, alice.token);
    const res = await request(app).get('/api/qr-codes').set(auth(bob.token));
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("answers 404 when another user reads, patches, deletes or reads analytics of a row", async () => {
    const { app, db, alice, bob } = setup();
    const id = await aliceRow(app, alice.token);
    const patch = await request(app).patch(`/api/qr-codes/${id}`).set(auth(bob.token)).send({ title: 'pwned' });
    expect(patch.status).toBe(404);
    const del = await request(app).delete(`/api/qr-codes/${id}`).set(auth(bob.token));
    expect(del.status).toBe(404);
    const stats = await request(app).get(`/api/qr-codes/${id}/analytics`).set(auth(bob.token));
    expect(stats.status).toBe(404);
    expect(db.tables.qr_codes[0].title).toBe('Mine');
  });

  it('lets an admin patch any row', async () => {
    const { app, alice, admin } = setup();
    const id = await aliceRow(app, alice.token);
    const res = await request(app).patch(`/api/qr-codes/${id}`).set(auth(admin.token)).send({ title: 'Fixed by admin' });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Fixed by admin');
    expect(res.body.user_id).toBe(alice.user.id);
  });

  it('ignores mass assignment on PATCH (strict) and never changes type', async () => {
    const { app, alice, bob } = setup();
    const id = await aliceRow(app, alice.token);
    for (const body of [{ user_id: bob.user.id }, { scan_count: 5 }, { type: 'text' }]) {
      const res = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send(body);
      expect(res.status).toBe(400);
    }
  });
});

describe('PATCH /api/qr-codes/:id', () => {
  it('recomputes the target for new content and keeps style when omitted', async () => {
    const { app, alice } = setup();
    const created = await create(app, alice.token, { title: 'Call', type: 'phone', content: { phone: '99112233' } });
    const res = await request(app).patch(`/api/qr-codes/${created.body.id}`).set(auth(alice.token)).send({ content: { phone: '88001122' } });
    expect(res.status).toBe(200);
    expect(res.body.target_url).toBe('tel:88001122');
    expect(res.body.style).toEqual(style);
  });

  it('sets, keeps and removes a password', async () => {
    const { app, db, alice } = setup();
    const created = await create(app, alice.token, { title: 'L', type: 'url', content: { url: 'https://a.mn' } });
    const id = created.body.id;
    const set = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ password: 'newpass1' });
    expect(set.body.has_password).toBe(true);
    const keep = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ title: 'L2' });
    expect(keep.body.has_password).toBe(true);
    const remove = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ password: null });
    expect(remove.body.has_password).toBe(false);
    expect(db.tables.qr_secrets).toHaveLength(0);
  });

  it('moves a legacy config password into qr_secrets and strips legacy config', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({
      user_id: alice.user.id, title: 'old', type: 'url', target_url: 'https://a.mn', bio_data: null,
      config: { ...style, password: '$2b$10$abcdefghijklmnopqrstuuJ3H0W3q1i8lYgS7xYgS7xYgS7xYgS7x', scanLimit: 7, analytics: { cities: {} } },
    });
    const res = await request(app).patch(`/api/qr-codes/${row.id}`).set(auth(alice.token)).send({ title: 'renamed' });
    expect(res.status).toBe(200);
    expect(res.body.has_password).toBe(true);
    expect(res.body.scan_limit).toBe(7);
    const stored = db.tables.qr_codes.find((q) => q.id === row.id)!;
    expect(stored.config.password).toBeUndefined();
    expect(stored.config.analytics).toBeUndefined();
    expect(stored.scan_limit).toBe(7);
    expect(db.tables.qr_secrets[0].qr_code_id).toBe(row.id);
  });
});

describe('DELETE /api/qr-codes/:id', () => {
  it('deletes the row and its storage objects', async () => {
    const { app, db, alice } = setup();
    const id = '0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d20';
    db.storageObjects.get('qrcodes')!.add(`${alice.user.id}/${id}.png`);
    db.storageObjects.get('qrfiles')!.add(`${alice.user.id}/${id}/doc.pdf`);
    db.addQr({ id, user_id: alice.user.id, title: 'f', type: 'file', qr_image_url: imageUrl(alice.user.id, `${id}.png`), file_url: `${alice.user.id}/${id}/doc.pdf` });
    const res = await request(app).delete(`/api/qr-codes/${id}`).set(auth(alice.token));
    expect(res.status).toBe(204);
    expect(db.tables.qr_codes).toHaveLength(0);
    expect(db.storageObjects.get('qrcodes')!.size).toBe(0);
    expect(db.storageObjects.get('qrfiles')!.size).toBe(0);
  });
});

describe('replacing a QR picture', () => {
  it('removes the previous QR picture file, never other files', async () => {
    const { app, db, alice } = setup();
    const id = '0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d21';
    const images = db.storageObjects.get('qrcodes')!;
    images.add(`${alice.user.id}/${id}.png`);
    images.add(`${alice.user.id}/${id}-1700000000000.png`);
    images.add(`${alice.user.id}/logos/l.png`);
    db.addQr({ id, user_id: alice.user.id, title: 't', type: 'text', bio_data: { text: '1' }, qr_image_url: `${imageUrl(alice.user.id, `${id}.png`)}?v=1` });
    const first = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ qr_image_url: imageUrl(alice.user.id, `${id}-1700000000000.png`) });
    expect(first.status).toBe(200);
    expect(images.has(`${alice.user.id}/${id}.png`)).toBe(false);
    expect(images.has(`${alice.user.id}/${id}-1700000000000.png`)).toBe(true);
    const second = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ qr_image_url: imageUrl(alice.user.id, 'logos/l.png') });
    expect(second.status).toBe(200);
    expect(images.has(`${alice.user.id}/${id}-1700000000000.png`)).toBe(false);
    // The logo is now the current picture; replacing it must leave it alone.
    await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ qr_image_url: imageUrl(alice.user.id, `${id}-1700000000001.png`) });
    expect(images.has(`${alice.user.id}/logos/l.png`)).toBe(true);
  });
});

describe('POST /api/qr-codes/bulk', () => {
  it('creates valid rows, reports invalid ones, and stores the single type', async () => {
    const { app, alice } = setup();
    const res = await request(app)
      .post('/api/qr-codes/bulk')
      .set(auth(alice.token))
      .send({
        type: 'phone_bulk',
        style,
        items: [{ content: { phone: '99112233' } }, { title: 'Bad', content: { phone: 'call me' } }, { title: 'Two', content: { phone: '+97688001122' } }],
      });
    expect(res.status).toBe(201);
    expect(res.body.created).toHaveLength(2);
    expect(res.body.created[0]).toMatchObject({ type: 'phone', target_url: 'tel:99112233', title: '99112233' });
    expect(res.body.errors).toEqual([{ index: 1, message: expect.any(String) }]);
  });

  it('checks the quota for the whole batch', async () => {
    const { app, db, alice } = setup();
    db.tables.profiles.find((p) => p.id === alice.user.id)!.qr_limit = 2;
    const res = await request(app)
      .post('/api/qr-codes/bulk')
      .set(auth(alice.token))
      .send({ type: 'vcard_bulk', style, items: [1, 2, 3].map((i) => ({ content: { firstName: `N${i}` } })) });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('quota_exceeded');
    expect(db.tables.qr_codes).toHaveLength(0);
  });
});

describe('GET /api/qr-codes/:id/analytics', () => {
  it('aggregates scans for the owner without IPs', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'x', type: 'url', target_url: 'https://a.mn', scan_count: 2 });
    const now = new Date().toISOString();
    db.tables.scan_logs.push(
      { id: 1, qr_code_id: row.id, scanned_at: now, ip_address: '1.2.3.0', ip_hash: 'h', country: 'MN', city: 'Ulaanbaatar', device_type: 'mobile', os_name: 'iOS', browser_name: 'Safari' },
      { id: 2, qr_code_id: row.id, scanned_at: now, ip_address: '1.2.4.0', ip_hash: 'h2', country: 'MN', city: 'Darkhan', device_type: 'desktop', os_name: 'Windows', browser_name: 'Chrome' },
    );
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    db.addScanDaily({ qr_code_id: row.id, day, country: 'MN', city: 'Ulaanbaatar', device: 'mobile', os: 'iOS', browser: 'Safari', n: 1 });
    db.addScanDaily({ qr_code_id: row.id, day, country: 'MN', city: 'Darkhan', device: 'desktop', os: 'Windows', browser: 'Chrome', n: 1 });
    const res = await request(app).get(`/api/qr-codes/${row.id}/analytics?days=7`).set(auth(alice.token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.today).toBe(2);
    expect(res.body.byDay).toHaveLength(7);
    expect(res.body.byDay.at(-1).count).toBe(2);
    expect(res.body.byCountry).toEqual({ MN: 2 });
    expect(res.body.byCity).toEqual({ Ulaanbaatar: 1, Darkhan: 1 });
    expect(res.body.recent).toHaveLength(2);
    expect(JSON.stringify(res.body)).not.toMatch(/ip_address|ip_hash|1\.2\.3/);
  });

  it('validates days', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'x', type: 'url', target_url: 'https://a.mn' });
    const res = await request(app).get(`/api/qr-codes/${row.id}/analytics?days=5000`).set(auth(alice.token));
    expect(res.status).toBe(400);
  });
});
