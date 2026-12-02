'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { withWorkerBindings } = require('../api/_settings');
const admin = require('../api/admin');

test('somente o master verificado pode alterar configurações e suspender terceiros', async t => {
  const master = '00000000-0000-4000-8000-000000000001';
  const client = '00000000-0000-4000-8000-000000000002';
  const masterEmail = 'master@example.invalid';
  const token = (id, method) => 'header.' + Buffer.from(JSON.stringify({ sub: id, amr: [{ method }] })).toString('base64url') + '.test';
  const mutations = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/v1/user')) {
      const id = JSON.parse(Buffer.from(options.headers.Authorization.split('.')[1], 'base64url')).sub;
      return Response.json({ id, email: id === master ? masterEmail : 'client@example.invalid', email_confirmed_at: '2026-01-01' });
    }
    if (url.includes('radar_admin_bloqueios')) return Response.json([]);
    if (url.endsWith('radar_hotmart_acesso')) return Response.json('2027-01-01T00:00:00Z');
    if (url.endsWith('radar_admin_alterar')) {
      mutations.push(JSON.parse(options.body));
      return new Response(null, { status: 204 });
    }
    throw new Error('Requisição inesperada.');
  });
  const request = (id, body, method = 'otp') => admin({
    method: 'POST', headers: { authorization: 'Bearer ' + token(id, method) }, body
  }, {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json() { return this.code; }
  });

  await withWorkerBindings({
    SUPABASE_URL: 'https://db.invalid', SUPABASE_PUBLISHABLE_KEY: 'public-test', SUPABASE_SECRET_KEY: 'secret-test',
    RADAR_CHECKOUT_PROVIDER: 'hotmart', HOTMART_PRODUCT_ID: '123',
    RADAR_SUPER_ADMIN_EMAIL: masterEmail
  }, async () => {
    assert.equal(await request(client, { action: 'configurar', message: 'teste' }), 403);
    assert.equal(await request(master, { action: 'configurar', message: 'teste' }, 'password'), 401);
    assert.equal(await request(master, { action: 'bloquear', userId: master }), 400);
    assert.equal(await request(master, { action: 'bloquear', userId: client }), 200);
    assert.equal(await request(master, { action: 'configurar', message: 'Fale com o suporte.' }), 200);
    assert.deepEqual(mutations.map(item => item.p_acao), ['bloquear', 'configurar']);
    assert.ok(mutations.every(item => item.p_admin === master));
  });
});
