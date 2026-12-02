'use strict';

const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { test } = require('node:test');
const access = require('../api/access');
const checkout = require('../api/mercadopago-assinar');
const webhook = require('../api/mercadopago-webhook');

function response(body, status = 200) {
  return status === 204 ? new Response(null, { status }) : Response.json(body, { status });
}

async function call(handler, req) {
  const result = {};
  await handler(req, {
    setHeader() {},
    status(code) { result.status = code; return this; },
    json(body) { result.body = body; }
  });
  return result;
}

function notification(valid = true, topic = 'subscription_authorized_payment', id = '101') {
  const ts = String(Date.now());
  const signature = createHmac('sha256', 'test-secret')
    .update('id:' + id + ';request-id:test-request;ts:' + ts + ';').digest('hex');
  return {
    method: 'POST',
    url: '/api/mercadopago-webhook?data.id=' + id + '&type=' + topic,
    headers: {
      'x-request-id': 'test-request',
      'x-signature': 'ts=' + ts + ',v1=' + (valid ? signature : '0'.repeat(64))
    }
  };
}

test('checkout e liberação de acesso nos três ciclos com APIs simuladas', async t => {
  for (const [plan, months, amount] of [
    ['mensal', 1, 29.90], ['trimestral', 3, 83.70], ['anual', 12, 310.80]
  ]) {
    await t.test(plan, async t => {
      Object.assign(process.env, {
        SUPABASE_URL: 'https://supabase.invalid',
        SUPABASE_PUBLISHABLE_KEY: 'test-public',
        SUPABASE_SECRET_KEY: 'test-admin',
        MERCADOPAGO_ACCESS_TOKEN: 'test-token',
        MP_WEBHOOK_SECRET: 'test-secret',
        RADAR_PUBLIC_URL: 'https://radar.invalid'
      });

      const id = '8da82ce0-616f-4ac9-a4e8-2ec6d06f2fa8';
      const checkoutUrl = 'https://www.mercadopago.com.br/subscriptions/checkout?id=mp-id';
      const request = { method: 'GET', headers: { authorization: 'Bearer test' } };
      const now = new Date().toISOString();
      let reservation;
      let recurring;
      let paymentStatus = 'pending';
      let paidAmount = amount;
      let paymentUpdated = now;
      let ledger;
      let merchantCreates = 0;
      let owner = false;
      const invoice = { preapproval_id: 'mp-id', payment: { id: 42 }, debit_date: now };

      t.mock.method(globalThis, 'fetch', async (url, options) => {
        const path = new URL(url).pathname;
        const body = options.body && JSON.parse(options.body);
        switch (path) {
          case '/auth/v1/user': return response({ id, email: 'test@example.invalid' });
          case '/rest/v1/profiles': return response(owner ? [{ role: 'proprietaria' }] : []);
          case '/rest/v1/assinaturas': return response([]);
          case '/rest/v1/rpc/radar_tem_pagamento':
            return response(Boolean(ledger?.p_acesso_ate && !ledger.p_estornado &&
              new Date(ledger.p_acesso_ate) > new Date()));
          case '/rest/v1/rpc/radar_registrar_pagamento':
            assert.equal(body.p_checkout, id);
            assert.equal(body.p_pagamento, '42');
            if (!ledger || body.p_atualizado > ledger.p_atualizado ||
                (body.p_atualizado === ledger.p_atualizado && body.p_estornado)) ledger = body;
            return response(null, 204);
          case '/rest/v1/radar_checkout':
            if (options.method === 'POST') {
              reservation = { id, ...body };
            } else if (options.method === 'PATCH') {
              Object.assign(reservation, body);
              if (!options.headers.Prefer) return response(null, 204);
            }
            return response(reservation ? [reservation] : []);
          case '/preapproval':
            merchantCreates += 1;
            assert.equal(body.payer_email, 'test@example.invalid');
            assert.equal(body.external_reference, id);
            assert.equal(body.status, 'pending');
            recurring = body.auto_recurring;
            assert.deepEqual(recurring, {
              frequency: months, frequency_type: 'months', currency_id: 'BRL', transaction_amount: amount
            });
            return response({ id: 'mp-id', status: 'pending', init_point: checkoutUrl });
          case '/preapproval/mp-id':
            return response({
              id: 'mp-id', external_reference: id, auto_recurring: recurring,
              status: 'pending', init_point: checkoutUrl
            });
          case '/authorized_payments/101': return response(invoice);
          case '/authorized_payments/search': return response({ results: [invoice] });
          case '/v1/payments/42':
            return response({
              id: 42, status: paymentStatus, currency_id: 'BRL',
              transaction_amount: paidAmount, date_last_updated: paymentUpdated
            });
          default: throw new Error('Unexpected request: ' + path);
        }
      });

      assert.equal((await call(access, request)).status, 403);
      const order = { ...request, method: 'POST', body: { plano: plan, amount: 0.01 } };
      assert.deepEqual(await call(checkout, order), { status: 200, body: { checkoutUrl } });
      assert.equal((await call(checkout, order)).status, 200);
      assert.equal(merchantCreates, 1);
      assert.equal((await call(webhook, notification(false))).status, 401);
      assert.equal((await call(webhook, notification())).status, 200);
      assert.equal((await call(access, request)).status, 403);

      paymentStatus = 'approved';
      paidAmount = 0.01;
      assert.equal((await call(webhook, notification())).status, 200);
      assert.equal((await call(access, request)).status, 403);
      paidAmount = amount;
      assert.equal((await call(access, { ...request, method: 'POST' })).status, 200);
      assert.equal((await call(webhook, notification())).status, 200);
      const expiry = ledger.p_acesso_ate;
      assert.equal((await call(webhook, notification())).status, 200);
      assert.equal(ledger.p_acesso_ate, expiry);
      assert.equal((await call(access, request)).status, 200);
      assert.equal((await call(checkout, order)).status, 409);

      paymentStatus = 'refunded';
      paymentUpdated = new Date(Date.parse(now) + 1000).toISOString();
      assert.equal((await call(webhook, notification(true, 'payment', '42'))).status, 200);
      assert.equal((await call(access, request)).status, 403);

      paymentStatus = 'approved';
      paymentUpdated = now;
      assert.equal((await call(webhook, notification())).status, 200);
      assert.equal((await call(access, request)).status, 403);
      owner = true;
      assert.equal((await call(access, request)).body.role, 'proprietaria');
    });
  }
});
