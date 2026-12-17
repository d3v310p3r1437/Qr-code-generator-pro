import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, setup, style } from './helpers.js';

const form = { name: 'Хангай кофе', question: 'Үйлчилгээ таалагдсан уу?', ask_comment: true, ask_contact: false };

async function makeFeedback(app: any, token: string, content: Record<string, unknown> = form) {
  const res = await request(app).post('/api/qr-codes').set(auth(token)).send({ style, title: 'Санал', type: 'feedback', content });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}

let ip = 0;
const answer = (app: any, id: string, body: Record<string, unknown>, from = `203.0.113.${++ip}`) =>
  request(app).post(`/api/public/qr-codes/${id}/feedback`).set('X-Forwarded-For', from).send(body);

describe('feedback QR', () => {
  it('saves the form, redirects scans to /f/ and shows only public fields', async () => {
    const { app, alice } = setup();
    const id = await makeFeedback(app, alice.token, { ...form, intro: '  Сайн уу ', theme_color: '#123456' });
    const scan = await request(app).get(`/r/${id}`);
    expect(scan.headers.location).toBe(`/f/${id}`);
    const pub = await request(app).get(`/api/public/qr-codes/${id}`);
    expect(pub.status).toBe(200);
    expect(pub.body.content).toEqual({ ...form, intro: 'Сайн уу', theme_color: '#123456' });
  });

  it('requires a name and refuses unknown fields', async () => {
    const { app, alice } = setup();
    for (const content of [{ ...form, name: ' ' }, { ...form, extra: 1 }, { name: 'A' }]) {
      const res = await request(app).post('/api/qr-codes').set(auth(alice.token)).send({ style, title: 'S', type: 'feedback', content });
      expect(res.status).toBe(400);
    }
  });

  it('stores answers, drops fields the form does not ask for, and summarises for the owner', async () => {
    const { app, db, alice } = setup();
    const id = await makeFeedback(app, alice.token);
    expect((await answer(app, id, { rating: 5, comment: '  Маш сайн\u0000 ', contact: '99112233' })).status).toBe(201);
    expect((await answer(app, id, { rating: 2 })).status).toBe(201);
    expect((await answer(app, id, { rating: 4, comment: '' })).status).toBe(201);
    const rows = db.tables.feedback_responses;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ rating: 5, comment: 'Маш сайн', contact: null });
    expect(rows[0].ip_hash).toMatch(/^[0-9a-f]{32}$/);

    const list = await request(app).get(`/api/qr-codes/${id}/feedback`).set(auth(alice.token));
    expect(list.status).toBe(200);
    expect(list.body.summary).toEqual({ count: 3, average: 3.7, distribution: [0, 1, 0, 1, 1] });
    expect(list.body.responses).toHaveLength(3);
    expect(list.body.responses[0]).not.toHaveProperty('ip_hash');
  });

  it('refuses bad ratings and answers for other types', async () => {
    const { app, db, alice } = setup();
    const id = await makeFeedback(app, alice.token);
    for (const body of [{ rating: 0 }, { rating: 6 }, { rating: 3.5 }, {}, { rating: 3, extra: 'x' }]) {
      expect((await answer(app, id, body)).status, JSON.stringify(body)).toBe(400);
    }
    const url = db.addQr({ user_id: alice.user.id, title: 'u', type: 'url', target_url: 'https://a.mn', bio_data: { url: 'https://a.mn' } });
    expect((await answer(app, url.id, { rating: 3 })).status).toBe(404);
  });

  it('counts a double tap from one address once', async () => {
    const { app, db, alice } = setup();
    const id = await makeFeedback(app, alice.token);
    expect((await answer(app, id, { rating: 5 }, '198.51.100.9')).status).toBe(201);
    expect((await answer(app, id, { rating: 5 }, '198.51.100.9')).status).toBe(201);
    expect(db.tables.feedback_responses).toHaveLength(1);
  });

  it('does not accept answers for an inactive code', async () => {
    const { app, db, alice } = setup();
    const id = await makeFeedback(app, alice.token);
    db.tables.qr_codes.find((r: any) => r.id === id)!.is_active = false;
    expect((await answer(app, id, { rating: 5 })).status).toBe(404);
  });

  it('keeps responses private to the owner and lets the owner delete one', async () => {
    const { app, db, alice, bob } = setup();
    const id = await makeFeedback(app, alice.token);
    await answer(app, id, { rating: 1, comment: 'муу' });
    expect((await request(app).get(`/api/qr-codes/${id}/feedback`).set(auth(bob.token))).status).toBe(404);
    const rid = db.tables.feedback_responses[0].id;
    expect((await request(app).delete(`/api/qr-codes/${id}/feedback/${rid}`).set(auth(bob.token))).status).toBe(404);
    expect((await request(app).delete(`/api/qr-codes/${id}/feedback/${rid}`).set(auth(alice.token))).status).toBe(204);
    expect(db.tables.feedback_responses).toHaveLength(0);
    expect((await request(app).delete(`/api/qr-codes/${id}/feedback/${rid}`).set(auth(alice.token))).status).toBe(404);
  });

  it('removes responses with their code', async () => {
    const { app, db, alice } = setup();
    const id = await makeFeedback(app, alice.token);
    await answer(app, id, { rating: 3 });
    expect((await request(app).delete(`/api/qr-codes/${id}`).set(auth(alice.token))).status).toBe(204);
    expect(db.tables.feedback_responses).toHaveLength(0);
  });
});
