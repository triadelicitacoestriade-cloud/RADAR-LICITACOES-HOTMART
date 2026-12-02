'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { withWorkerBindings } = require('../api/_settings');
const webhook = require('../api/hotmart-webhook');

test('webhook Hotmart autentica, filtra ofertas e registra eventos idempotentes', async t => {
  const records = new Map();
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const row = JSON.parse(options.body);
    if (records.has(row.evento_id)) return Response.json([]);
    records.set(row.evento_id, row);
    return Response.json([row]);
  });
  const event = {
    id: 'e1', event: 'PURCHASE_APPROVED', version: '2.0.0', creation_date: 1800000000000,
    data: {
      product: { id: 123 }, buyer: { email: 'Buyer@Example.invalid' },
      purchase: { transaction: 'HP123', offer: { code: 'mensal1' },
        approved_date: 1800000000000, date_next_charge: 1802500000000 }
    }
  };
  const send = (body, key = 'mock-token') => webhook({
    method: 'POST', headers: { 'x-hotmart-hottok': key }, body
  }, {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(data) { return { status: this.code, data }; }
  });
  const config = {
    RADAR_CHECKOUT_PROVIDER: 'hotmart', HOTMART_HOTTOK: 'mock-token', HOTMART_PRODUCT_ID: '123',
    HOTMART_OFFERS: JSON.stringify({ mensal: { code: 'mensal1', checkout: 'https://pay.hotmart.com/sample' } }),
    SUPABASE_URL: 'https://db.invalid', SUPABASE_SECRET_KEY: 'test'
  };
  await withWorkerBindings(config, async () => {
    assert.equal((await send(event, 'wrong')).status, 401);
    assert.equal(records.size, 0);
    const invalidOffer = structuredClone(event);
    invalidOffer.id = 'e2';
    invalidOffer.data.purchase.offer.code = 'wrong-offer';
    assert.equal((await send(invalidOffer)).data.resultado, 'ignorado');
    assert.equal(records.get('e2').email, null);
    const refund = { ...event, id: 'e3', event: 'PURCHASE_REFUNDED' };
    assert.equal((await send(refund)).data.resultado, 'registrado');
    assert.equal((await send(event)).data.resultado, 'registrado');
    assert.equal((await send(event)).data.resultado, 'duplicado');
    assert.equal(records.get('e1').email, 'buyer@example.invalid');
    assert.equal(records.get('e1').pago_ate, new Date(1802500000000).toISOString());
    assert.equal(records.get('e3').pago_ate, null);
    const invalidPeriod = structuredClone(event);
    invalidPeriod.id = 'e4';
    delete invalidPeriod.data.purchase.date_next_charge;
    assert.equal((await send(invalidPeriod)).status, 422);
    assert.ok(!records.has('e4'));
  });
});
