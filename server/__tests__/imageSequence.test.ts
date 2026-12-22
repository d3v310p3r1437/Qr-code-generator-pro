import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { IPHONE_UA, auth, setup, style } from './helpers.js';
import { pickVariant } from '../../shared/qr/imageSequence.js';
import { createSeqToken, verifySeqToken } from '../lib/seqToken.js';

function images(uid: string, qrId: string, n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: crypto.randomUUID(),
    path: `${uid}/${qrId}/zurag-${i + 1}.webp`,
    name: `Зураг ${i + 1}.jpg`,
    mime: 'image/webp',
    size: 1000 + i,
  }));
}

async function makeSequence(
  app: any,
  token: string,
  uid: string,
  opts: { n?: number; repeat?: boolean; order?: 'shuffle' | 'sequence'; scan_limit?: number | null; password?: string; db?: any } = {},
) {
  const id = crypto.randomUUID();
  const imgs = images(uid, id, opts.n ?? 3);
  const body: Record<string, unknown> = {
    id,
    style,
    title: 'Ээлжит',
    type: 'image_sequence',
    content: { heading: ' Азтай зураг ', images: imgs, repeat: opts.repeat ?? false, order: opts.order ?? 'shuffle' },
  };
  if (opts.scan_limit !== undefined) body.scan_limit = opts.scan_limit;
  if (opts.password) body.password = opts.password;
  // The browser uploads before saving: put the files in the fake bucket.
  const bucket = opts.db?.storageObjects.get('qrfiles');
  for (const img of imgs) bucket?.add(img.path);
  const res = await request(app).post('/api/qr-codes').set(auth(token)).send(body);
  return { res, id, imgs };
}

let ip = 0;
const scan = (app: any, id: string, from = `203.0.113.${++ip % 250}`) =>
  request(app).get(`/r/${id}`).set('User-Agent', IPHONE_UA).set('X-Forwarded-For', from);

function tokenOf(location: string): string {
  return new URL(location, 'https://x.mn').searchParams.get('t') ?? '';
}

describe('image sequence QR', () => {
  it('shows each picture once without repeats, then stops at the picture count', async () => {
    const { app, db, alice } = setup();
    const { res, id, imgs } = await makeSequence(app, alice.token, alice.user.id);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.scan_limit).toBe(3);
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await scan(app, id);
      expect(r.status).toBe(302);
      expect(r.headers.location.startsWith(`/g/${id}?t=`)).toBe(true);
      const imageId = verifySeqToken(id, tokenOf(r.headers.location));
      expect(imageId).not.toBeNull();
      seen.push(imageId!);
    }
    expect(new Set(seen).size).toBe(3);
    expect(new Set(seen)).toEqual(new Set(imgs.map((i) => i.id)));
    const after = await scan(app, id);
    expect(after.headers.location).toBe('/qr-error?reason=limit');
    expect(db.tables.qr_codes.find((q) => q.id === id)!.scan_count).toBe(3);
  });

  it('refuses a limit above the picture count without repeats, and cycles evenly with repeats', async () => {
    const { app, db, alice } = setup();
    const bad = await makeSequence(app, alice.token, alice.user.id, { scan_limit: 10 });
    expect(bad.res.status).toBe(400);
    expect(bad.res.body.fields?.scan_limit).toBeTruthy();

    const { res, id, imgs } = await makeSequence(app, alice.token, alice.user.id, { scan_limit: 10, repeat: true, order: 'sequence', db });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const order: string[] = [];
    for (let i = 0; i < 10; i++) order.push(verifySeqToken(id, tokenOf((await scan(app, id)).headers.location))!);
    expect(order).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2, 0].map((i) => imgs[i].id));
    expect((await scan(app, id)).headers.location).toBe('/qr-error?reason=limit');
    const counts = db.tables.qr_codes.find((q) => q.id === id)!.variant_state.counts;
    expect(imgs.map((i) => counts[i.id])).toEqual([4, 3, 3]);

    const own = await request(app).get(`/api/qr-codes/${id}/images`).set(auth(alice.token));
    expect(own.status).toBe(200);
    expect(own.body.images.map((i: { count: number }) => i.count)).toEqual([4, 3, 3]);
    expect(own.body.images[0].url).toContain(imgs[0].path);
  });

  it('serves the picture only with a valid token, also for the last allowed scan', async () => {
    const { app, db, alice } = setup();
    const { id, imgs } = await makeSequence(app, alice.token, alice.user.id, { n: 1, db });
    const r = await scan(app, id);
    const t = tokenOf(r.headers.location);
    const pub = await request(app).get(`/api/public/qr-codes/${id}`).query({ t });
    expect(pub.status).toBe(200);
    expect(pub.body.content).toEqual({ heading: 'Азтай зураг' });
    expect(pub.body.image.url).toContain(imgs[0].path);
    expect(JSON.stringify(pub.body)).not.toContain('Зураг 1.jpg');

    // Without a token (or a forged one) the page gets no picture; here the limit is also reached.
    const forged = `${Math.floor(Date.now() / 1000) + 60}.${imgs[0].id}.AAAA`;
    for (const q of [{}, { t: forged }]) {
      const res = await request(app).get(`/api/public/qr-codes/${id}`).query(q);
      expect([res.status, res.body.error]).toEqual([410, 'limit_reached']);
    }
  });

  it('gives no picture to a page opened without a scan', async () => {
    const { app, alice } = setup();
    const { id } = await makeSequence(app, alice.token, alice.user.id);
    const pub = await request(app).get(`/api/public/qr-codes/${id}`);
    expect(pub.status).toBe(200);
    expect(pub.body.image).toBeNull();
    const old = createSeqToken(id, crypto.randomUUID(), Date.now() - 3_600_000);
    expect(verifySeqToken(id, old)).toBeNull();
    expect(verifySeqToken(crypto.randomUUID(), createSeqToken(id, crypto.randomUUID()))).toBeNull();
  });

  it('gives the same picture to a repeat within 10 seconds without counting it', async () => {
    const { app, db, alice } = setup();
    const { id } = await makeSequence(app, alice.token, alice.user.id);
    const a = verifySeqToken(id, tokenOf((await scan(app, id, '198.51.100.9')).headers.location));
    const b = verifySeqToken(id, tokenOf((await scan(app, id, '198.51.100.9')).headers.location));
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(db.tables.qr_codes.find((q) => q.id === id)!.scan_count).toBe(1);
  });

  it('refuses pictures outside the code folder and empty lists', async () => {
    const { app, alice, bob } = setup();
    const id = crypto.randomUUID();
    const send = (imgs: unknown[]) =>
      request(app)
        .post('/api/qr-codes')
        .set(auth(alice.token))
        .send({ id, style, title: 'S', type: 'image_sequence', content: { images: imgs, repeat: true, order: 'shuffle' } });
    expect((await send([])).status).toBe(400);
    expect((await send(images(bob.user.id, id, 1))).status).toBe(400);
    expect((await send(images(alice.user.id, crypto.randomUUID(), 1))).status).toBe(400);
    expect((await send([{ ...images(alice.user.id, id, 1)[0], mime: 'application/pdf' }])).status).toBe(400);
  });

  it('follows the picture count when pictures are added to a code with each picture once', async () => {
    const { app, db, alice } = setup();
    const { id, imgs } = await makeSequence(app, alice.token, alice.user.id, { n: 2, db });
    const more = [...imgs, ...images(alice.user.id, id, 1).map((i) => ({ ...i, path: `${alice.user.id}/${id}/new.webp` }))];
    const res = await request(app)
      .patch(`/api/qr-codes/${id}`)
      .set(auth(alice.token))
      .send({ content: { images: more, repeat: false, order: 'shuffle' } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.scan_limit).toBe(3);
    const fewer = await request(app)
      .patch(`/api/qr-codes/${id}`)
      .set(auth(alice.token))
      .send({ content: { images: more.slice(0, 1), repeat: false, order: 'shuffle' }, scan_limit: 2 });
    expect(fewer.status).toBe(400);
    // Taking a picture out deletes its file.
    const dropped = await request(app)
      .patch(`/api/qr-codes/${id}`)
      .set(auth(alice.token))
      .send({ content: { images: more.slice(1), repeat: true, order: 'shuffle' } });
    expect(dropped.status, JSON.stringify(dropped.body)).toBe(200);
    expect(db.storageObjects.get('qrfiles')!.has(imgs[0].path)).toBe(false);
    expect(db.storageObjects.get('qrfiles')!.has(imgs[1].path)).toBe(true);
  });
});

describe('pickVariant', () => {
  const ids = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('takes the least shown, in order or at random, avoiding the last one at a new round', () => {
    expect(pickVariant(ids, { a: 1 }, { repeat: false, order: 'sequence' })).toBe('b');
    expect(pickVariant(ids, { a: 1, b: 1, c: 1 }, { repeat: false, order: 'sequence' })).toBeNull();
    expect(pickVariant(ids, { a: 1, b: 1, c: 1 }, { repeat: true, order: 'sequence' })).toBe('a');
    expect(pickVariant(ids, { a: 1, b: 1, c: 1 }, { repeat: true, order: 'shuffle', last: 'a', random: () => 0 })).toBe('b');
    expect(pickVariant(ids, { a: 2, b: 1, c: 2 }, { repeat: true, order: 'shuffle', random: () => 0.99 })).toBe('b');
    expect(pickVariant([], {}, { repeat: true, order: 'shuffle' })).toBeNull();
  });
});
