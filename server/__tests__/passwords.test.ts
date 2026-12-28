import { describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { checkPassword, hashPassword, isBcryptHash } from '../lib/passwords.js';
import { FakeSupabase } from './fakeSupabase.js';
import { auth, setup, style } from './helpers.js';

describe('password hashing in the database (0013)', () => {
  it('hashes and checks through the RPCs when they exist', async () => {
    const db = new FakeSupabase();
    const hash = await hashPassword(db as never, 'нууц-үг-1');
    expect(hash).toMatch(/^\$2a\$/);
    expect(db.rpcCalls.map((c) => c.name)).toEqual(['qr_password_hash']);
    expect(await checkPassword(db as never, 'нууц-үг-1', hash)).toBe(true);
    expect(await checkPassword(db as never, 'wrong', hash)).toBe(false);
    expect(db.rpcCalls.filter((c) => c.name === 'qr_password_check')).toHaveLength(2);
  });

  it('checks hashes made by the old server ($2b$) the same way', async () => {
    const db = new FakeSupabase();
    const old = await bcrypt.hash('open-sesame', 4);
    expect(old).toMatch(/^\$2b\$/);
    expect(await checkPassword(db as never, 'open-sesame', old)).toBe(true);
  });

  it('falls back to bcrypt in JavaScript while 0013 has not been run', async () => {
    const db = new FakeSupabase();
    db.missingRpcs.add('qr_password_hash');
    db.missingRpcs.add('qr_password_check');
    const hash = await hashPassword(db as never, 'pw-1234');
    expect(isBcryptHash(hash)).toBe(true);
    expect(await checkPassword(db as never, 'pw-1234', hash)).toBe(true);
    expect(await checkPassword(db as never, 'nope', hash)).toBe(false);
  });

  it('never sends a stored value that is not a bcrypt hash to the database', async () => {
    const db = new FakeSupabase();
    expect(await checkPassword(db as never, 'x', 'plain-text')).toBe(false);
    expect(db.rpcCalls).toHaveLength(0);
  });

  it('answers server_error, not wrong_password, when the database fails', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({ user_id: alice.user.id, title: 'p', type: 'url', target_url: 'https://dest.mn/x', bio_data: { url: 'https://dest.mn/x' } });
    db.tables.qr_secrets.push({ qr_code_id: row.id, password_hash: await bcrypt.hash('pw12', 4) });
    const orig = db.rpc.bind(db);
    db.rpc = (async (name: string, args: any) =>
      name === 'qr_password_check' ? { data: null, error: { code: '57014', message: 'timeout' } } : orig(name, args)) as never;
    const res = await request(app).post(`/api/public/qr-codes/${row.id}/unlock`).send({ password: 'pw12' });
    expect(res.status).toBe(500);
  });

  it('stores the database hash when a code is created with a password', async () => {
    const { app, db, alice } = setup();
    const res = await request(app)
      .post('/api/qr-codes')
      .set(auth(alice.token))
      .send({ type: 'url', title: 'p', content: { url: 'https://dest.mn/x' }, style, password: 'secret-1' });
    expect(res.status).toBe(201);
    expect(db.tables.qr_secrets[0].password_hash).toMatch(/^\$2a\$/);
  });
});
