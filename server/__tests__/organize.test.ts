import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, setup, style } from './helpers.js';

const create = (app: any, token: string, body: Record<string, unknown>) =>
  request(app).post('/api/qr-codes').set(auth(token)).send({ style, ...body });

describe('folders and tags', () => {
  it('stores a cleaned folder and tags on create, and returns empty ones by default', async () => {
    const { app, db, alice } = setup();
    const res = await create(app, alice.token, {
      title: 'A', type: 'url', content: { url: 'https://a.mn' }, folder: '  Салбар  1 ', tags: ['Кафе', '#зун', 'кафе'],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ folder: 'Салбар 1', tags: ['кафе', 'зун'] });
    expect(db.tables.qr_codes[0]).toMatchObject({ folder: 'Салбар 1', tags: ['кафе', 'зун'] });
    const plain = await create(app, alice.token, { title: 'B', type: 'text', content: { text: 'x' } });
    expect(plain.body).toMatchObject({ folder: null, tags: [] });
  });

  it('changes, keeps and clears them on PATCH', async () => {
    const { app, alice } = setup();
    const made = await create(app, alice.token, { title: 'A', type: 'text', content: { text: 'x' }, folder: 'Хуучин', tags: ['a'] });
    const id = made.body.id;
    const keep = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ title: 'B' });
    expect(keep.body).toMatchObject({ folder: 'Хуучин', tags: ['a'] });
    const change = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ folder: 'Шинэ', tags: ['b', 'c'] });
    expect(change.body).toMatchObject({ folder: 'Шинэ', tags: ['b', 'c'] });
    const clear = await request(app).patch(`/api/qr-codes/${id}`).set(auth(alice.token)).send({ folder: '  ', tags: [] });
    expect(clear.body).toMatchObject({ folder: null, tags: [] });
  });

  it('rejects a long folder and too many or too long tags', async () => {
    const { app, alice } = setup();
    for (const extra of [
      { folder: 'a'.repeat(61) },
      { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      { tags: ['a'.repeat(31)] },
    ]) {
      const res = await create(app, alice.token, { title: 'A', type: 'text', content: { text: 'x' }, ...extra });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation');
    }
  });

  it('puts a bulk batch in one folder', async () => {
    const { app, db, alice } = setup();
    const res = await request(app)
      .post('/api/qr-codes/bulk')
      .set(auth(alice.token))
      .send({ type: 'phone_bulk', style, folder: 'Ажилтнууд', tags: ['hr'], items: [{ content: { phone: '99112233' } }, { content: { phone: '88112233' } }] });
    expect(res.status).toBeLessThan(300);
    expect(db.tables.qr_codes.map((r: any) => [r.folder, r.tags])).toEqual([['Ажилтнууд', ['hr']], ['Ажилтнууд', ['hr']]]);
  });
});
