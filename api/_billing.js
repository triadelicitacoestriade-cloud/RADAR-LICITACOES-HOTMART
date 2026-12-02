'use strict';

const { setting } = require('./_settings');

const { base } = require('./_access');

const plans = new Map([
  ['mensal', { name: 'Mensal', cents: 2990, months: 1 }],
  ['trimestral', { name: 'Trimestral', cents: 8370, months: 3 }],
  ['anual', { name: 'Anual', cents: 31080, months: 12 }]
]);

async function json(url, headers, options = {}, service) {
  const response = await fetch(url, {
    ...options,
    headers: { ...headers, ...options.headers },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    const error = new Error('Falha na integração de assinaturas.');
    error.status = response.status;
    error.service = service;
    if (service === 'mercado_pago' && response.status === 400) {
      const body = await response.json().catch(() => null);
      const message = typeof body?.message === 'string' ? body.message : '';
      if (/both payer and collector|invalid users involved/i.test(message)) {
        error.reason = 'contas_incompativeis';
      } else if (/card.token|card_token_id/i.test(message)) {
        error.reason = 'token_cartao';
      } else if (/back_url|back url/i.test(message)) {
        error.reason = 'url_retorno';
      } else if (/payer_email|payer email/i.test(message)) {
        error.reason = 'email_pagador';
      }
    }
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

function mp(path, options) {
  return json('https://api.mercadopago.com' + path, {
    Authorization: 'Bearer ' + setting('MERCADOPAGO_ACCESS_TOKEN'),
    'Content-Type': 'application/json'
  }, options, 'mercado_pago');
}

function db(path, options) {
  return json(base() + '/rest/v1/' + path, {
    apikey: setting('SUPABASE_SECRET_KEY'),
    'Content-Type': 'application/json'
  }, options, 'supabase');
}

async function sellerTestStatus() {
  const seller = await json('https://api.mercadolibre.com/users/me', {
    Authorization: 'Bearer ' + setting('MERCADOPAGO_ACCESS_TOKEN')
  }, undefined, 'mercado_pago');
  return Array.isArray(seller.tags) ? seller.tags.includes('test_user') : null;
}

function configured() {
  return Boolean(base() && setting('SUPABASE_SECRET_KEY') &&
    setting('MERCADOPAGO_ACCESS_TOKEN') && setting('MP_WEBHOOK_SECRET'));
}

module.exports = { plans, mp, db, configured, sellerTestStatus };
