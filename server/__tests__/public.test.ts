import { describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { setup } from './helpers.js';

const BS = String.fromCharCode(92);

describe('GET /api/public/qr-codes/:id', () => {
  it('returns public content only (no owner, config, secrets)', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({
      user_id: alice.user.id, title: 'Хангай Кофе', type: 'bio',
      config: { fgColor: '#000000', password: '$2b$10$secret' },
      bio_data: {
        name: 'Хангай', bio: 'Кофе', theme_color: '#123456',
        links: [{ id: '1', label: 'Site', url: 'https://khangai.mn' }, { id: '2', label: 'Bad', url: 'javascript:alert(1)' }],
      },
    });
    db.tables.qr_secrets = [];
    db.tables.qr_codes[0].config = { fgColor: '#000000' };
    const res = await request(app).get(`/api/public/qr-codes/${row.id}`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      id: row.id, type: 'bio', title: 'Хангай Кофе',
      content: { name: 'Хангай', bio: 'Кофе', theme_color: '#123456', links: [{ id: '1', label: 'Site', url: 'https://khangai.mn/' }] },
      badge: false,
    });
  });

  it('applies the same gate as /r and does not count a scan', async () => {
    const { app, db, alice } = setup();
    const expired = db.addQr({ user_id: alice.user.id, title: 'e', type: 'vcard', bio_data: { firstName: 'A' }, expires_at: '2020-01-01T00:00:00Z' });
    const limited = db.addQr({ user_id: alice.user.id, title: 'l', type: 'vcard', bio_data: { firstName: 'A' }, scan_limit: 1, scan_count: 1 });
    const inactive = db.addQr({ user_id: alice.user.id, title: 'i', type: 'vcard', bio_data: { firstName: 'A' }, is_active: false });
    const urlType = db.addQr({ user_id: alice.user.id, title: 'u', type: 'url', target_url: 'https://a.mn' });
    const locked = db.addQr({ user_id: alice.user.id, title: 'p', type: 'vcard', bio_data: { firstName: 'A' } });
    db.tables.qr_secrets.push({ qr_code_id: locked.id, password_hash: await bcrypt.hash('pw12', 4) });

    expect((await request(app).get(`/api/public/qr-codes/${expired.id}`)).body).toEqual({ error: 'expired' });
    expect((await request(app).get(`/api/public/qr-codes/${expired.id}`)).status).toBe(410);
    const lim = await request(app).get(`/api/public/qr-codes/${limited.id}`);
    expect([lim.status, lim.body.error]).toEqual([410, 'limit_reached']);
    expect((await request(app).get(`/api/public/qr-codes/${inactive.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/public/qr-codes/${urlType.id}`)).status).toBe(404);
    const pw = await request(app).get(`/api/public/qr-codes/${locked.id}`);
    expect([pw.status, pw.body.error]).toEqual([401, 'password_required']);
    const vcf = await request(app).get(`/api/public/qr-codes/${locked.id}/vcard`);
    expect(vcf.status).toBe(401);
    expect(db.tables.scan_logs).toHaveLength(0);
  });

  it('hands out a 10-minute signed URL for a private file, and passes legacy public URLs through', async () => {
    const { app, db, alice } = setup();
    const id = '0b6f1b0e-5c1a-4c8e-9a51-2a8f7e3f9d30';
    db.storageObjects.get('qrfiles')!.add(`${alice.user.id}/${id}/menu.pdf`);
    db.addQr({ id, user_id: alice.user.id, title: 'Menu', type: 'file', bio_data: { fileName: 'menu.pdf' }, file_url: `${alice.user.id}/${id}/menu.pdf`, file_type: 'application/pdf' });
    const res = await request(app).get(`/api/public/qr-codes/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.file_url).toContain('/object/sign/qrfiles/');
    expect(res.body.file_url).toContain('ttl=600');
    expect(res.body.file_type).toBe('application/pdf');

    const legacy = db.addQr({ user_id: alice.user.id, title: 'Old', type: 'file', file_url: 'https://test.supabase.co/storage/v1/object/public/qrcodes/files/a.pdf' });
    const res2 = await request(app).get(`/api/public/qr-codes/${legacy.id}`);
    expect(res2.body.file_url).toBe('https://test.supabase.co/storage/v1/object/public/qrcodes/files/a.pdf');
  });
});

describe('GET /api/public/qr-codes/:id/vcard', () => {
  it('returns an escaped RFC 2426 vCard with a UTF-8 filename', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({
      user_id: alice.user.id, title: 'Card', type: 'vcard',
      bio_data: { firstName: 'Бат', lastName: 'Дорж', organization: 'A, B; C', phone: '+976 9911 2233', email: 'bat@example.mn', note: 'line1\nline2' },
    });
    const res = await request(app).get(`/api/public/qr-codes/${row.id}/vcard`).buffer(true).parse((r, cb) => {
      let s = '';
      r.setEncoding('utf8');
      r.on('data', (c: string) => (s += c));
      r.on('end', () => cb(null, s));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/vcard; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="contact.vcf"; filename*=UTF-8''${encodeURIComponent('Бат_Дорж.vcf')}`,
    );
    const body = res.body as string;
    expect(body.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\n')).toBe(true);
    expect(body).toContain('N:Дорж;Бат;;;\r\n');
    expect(body).toContain(`ORG:A${BS}, B${BS}; C\r\n`);
    expect(body).toContain('TEL;TYPE=WORK,VOICE:+97699112233\r\n');
    expect(body).toContain('NOTE:line1\\nline2\r\n');
    expect(body.endsWith('END:VCARD\r\n')).toBe(true);
    expect(body).not.toMatch(/[^\r]\n/);
  });

  it('builds a vCard for a mini-web contact page', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'Mini', type: 'mini_web_contact', bio_data: { name: 'Сараа', company: 'Co', position: 'CEO', links: [] } });
    const res = await request(app).get(`/api/public/qr-codes/${row.id}/vcard`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('FN:Сараа');
    expect(res.text).toContain('ORG:Co');
    expect(res.text).toContain('TITLE:CEO');
  });
});

describe('GET /api/public/qr-codes/:id/ics', () => {
  it('returns an RFC 5545 event in UTC, read from the local time zone', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({
      user_id: alice.user.id, title: 'Event', type: 'event',
      bio_data: { title: 'Хурал; 2026', location: 'УБ, Сүхбаатар', startDate: '2026-12-20T14:00', endDate: '2026-12-20T16:30', tz: 'Asia/Ulaanbaatar' },
    });
    const res = await request(app).get(`/api/public/qr-codes/${row.id}/ics`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="[^"]+\.ics"; filename\*=UTF-8''/);
    const body = res.text;
    expect(body).toContain('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n');
    expect(body).toContain(`UID:${row.id}@qr.example.mn\r\n`);
    expect(body).toContain('DTSTART:20261220T060000Z\r\n');
    expect(body).toContain('DTEND:20261220T083000Z\r\n');
    expect(body).toContain(`SUMMARY:Хурал${BS}; 2026\r\n`);
    expect(body).toContain('LOCATION:УБ\\, Сүхбаатар\r\n');
    expect(body).toMatch(/DTSTAMP:\d{8}T\d{6}Z/);
    expect(body.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('is 404 for other types', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'v', type: 'vcard', bio_data: { firstName: 'A' } });
    expect((await request(app).get(`/api/public/qr-codes/${row.id}/ics`)).status).toBe(404);
  });
});
