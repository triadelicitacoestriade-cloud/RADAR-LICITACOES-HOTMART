'use strict';

const { setting } = require('./_settings');

const enabled = () => setting('RADAR_CHECKOUT_PROVIDER') === 'hotmart';
const product = () => String(setting('HOTMART_PRODUCT_ID') || '').trim();

function offers() {
  const configured = JSON.parse(setting('HOTMART_OFFERS') || '{}');
  return Object.fromEntries(['mensal', 'trimestral', 'anual'].flatMap(plan => {
    const offer = configured[plan];
    if (!offer || typeof offer.code !== 'string' || !offer.code.trim()) return [];
    const url = new URL(offer.checkout);
    if (url.origin !== 'https://pay.hotmart.com' || url.username || url.password) {
      throw new Error('Checkout Hotmart inválido.');
    }
    return [[plan, { code: offer.code.trim(), checkout: url.href }]];
  }));
}

async function db(path, body, extra = {}) {
  const response = await fetch(String(setting('SUPABASE_URL')).replace(/\/$/, '') + '/rest/v1/' + path, {
    method: 'POST',
    headers: { apikey: setting('SUPABASE_SECRET_KEY'), 'Content-Type': 'application/json', ...extra },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Falha ao consultar o registro Hotmart.');
  return response;
}

async function accessUntil(email) {
  if (!product()) return null;
  const response = await db('rpc/radar_hotmart_acesso', {
    p_email: email.trim().toLowerCase(), p_produto: product()
  });
  return response.json();
}

module.exports = { enabled, product, offers, db, accessUntil };
