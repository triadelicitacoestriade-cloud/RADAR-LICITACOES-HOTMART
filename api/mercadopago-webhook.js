const { setting } = require('./_settings');

'use strict';

const crypto = require('crypto');

const { plans, mp, db, configured } = require('./_billing');

function validarAssinatura(req) {
  const secret = setting('MP_WEBHOOK_SECRET');

  if (!secret) {
    return { ok: false, configuracao: false };
  }

  const assinatura = String(req.headers['x-signature'] || '');
  const requestId = String(req.headers['x-request-id'] || '');

  const partes = {};

  for (const parte of assinatura.split(',')) {
    const pos = parte.indexOf('=');
    if (pos > 0) {
      partes[parte.slice(0, pos).trim()] =
        parte.slice(pos + 1).trim();
    }
  }

  const ts = partes.ts;
  const v1 = partes.v1;

  // O identificador utilizado na assinatura vem
  // da URL da notificação, não do corpo JSON.
  const url = new URL(
    req.url,
    'https://radar-licitacoes-hazel.vercel.app'
  );

  const id = url.searchParams.get('data.id');

  if (
    !ts ||
    !v1 ||
    !requestId ||
    !id ||
    !/^[a-f0-9]{64}$/i.test(v1)
  ) {
    return { ok: false, configuracao: true };
  }

  const manifesto =
    'id:' + id.toLowerCase() + ';' +
    'request-id:' + requestId + ';' +
    'ts:' + ts + ';';

  const esperado = crypto
    .createHmac('sha256', secret)
    .update(manifesto)
    .digest('hex');

  const recebidoBuffer = Buffer.from(v1, 'hex');
  const esperadoBuffer = Buffer.from(esperado, 'hex');

  const valido =
    recebidoBuffer.length === esperadoBuffer.length &&
    crypto.timingSafeEqual(
      recebidoBuffer,
      esperadoBuffer
    );

  return {
    ok: valido,
    configuracao: true,
    id
  };
}

function endOfCycle(value, months) {
  const end = new Date(value);
  if (!value || !Number.isFinite(end.getTime())) throw new Error('Data de cobrança inválida.');
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months + 1, 0);
  end.setUTCDate(Math.min(day, end.getUTCDate()));
  return end.toISOString();
}

const cents = value => Math.round(Number(value) * 100);

async function reconcile(invoice, payment) {
  if (!invoice?.preapproval_id || String(invoice.payment?.id) !== String(payment.id)) return;
  const subscription = await mp('/preapproval/' + encodeURIComponent(invoice.preapproval_id));
  const reference = String(subscription.external_reference || '');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference)) return;

  const [checkout] = await db('radar_checkout?id=eq.' + reference);
  if (!checkout || checkout.mp_id !== String(invoice.preapproval_id) ||
      checkout.mp_id !== String(subscription.id)) return;

  const plan = plans.get(checkout.plano);
  const recurring = subscription.auto_recurring;
  if (!plan || recurring?.frequency !== plan.months ||
      recurring.frequency_type !== 'months' || recurring.currency_id !== 'BRL' ||
      cents(recurring.transaction_amount) !== plan.cents ||
      payment.currency_id !== 'BRL' || cents(payment.transaction_amount) !== plan.cents) return;

  const reversed = ['refunded', 'charged_back', 'cancelled'].includes(payment.status) ||
    Number(payment.transaction_amount_refunded || 0) > 0;
  if (!reversed && payment.status !== 'approved') return;

  // The scheduled cycle ends on its original date even if collection is retried.
  await db('rpc/radar_registrar_pagamento', {
    method: 'POST',
    body: JSON.stringify({
      p_pagamento: String(payment.id),
      p_checkout: checkout.id,
      p_atualizado: payment.date_last_updated,
      p_acesso_ate: reversed ? null : endOfCycle(invoice.debit_date || payment.date_approved, plan.months),
      p_estornado: reversed
    })
  });
  return true;
}

async function refreshPayment(userId) {
  if (!configured()) throw new Error('Mercado Pago indisponível.');
  const [checkout] = await db('radar_checkout?encerrado=eq.false&usuario_id=eq.' +
    encodeURIComponent(userId) + '&select=mp_id');
  if (!checkout?.mp_id) return;

  const { results } = await mp('/authorized_payments/search?preapproval_id=' +
    encodeURIComponent(checkout.mp_id));
  const invoices = (results || [])
    .filter(item => String(item.preapproval_id) === checkout.mp_id && item.payment?.id)
    .sort((a, b) => Date.parse(b.debit_date) - Date.parse(a.debit_date));
  const invoice = invoices[0];
  if (invoice) {
    const payment = await mp('/v1/payments/' + encodeURIComponent(invoice.payment.id));
    return reconcile(invoice, payment);
  }
  console.info('[RADAR ASSINATURA] Fatura ainda não encontrada.');
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido.' });
  }
  if (!configured()) {
    return res.status(503).json({ error: 'Webhook ainda não configurado.' });
  }

  const validation = validarAssinatura(req);
  if (!validation.ok) {
    return res.status(401).json({ error: 'Assinatura da notificação inválida.' });
  }

  const url = new URL(req.url, 'https://radar.invalid');
  const topic = url.searchParams.get('type') || req.body?.type;
  const id = encodeURIComponent(validation.id);

  try {
    if (topic === 'subscription_authorized_payment') {
      const invoice = await mp('/authorized_payments/' + id);
      if (invoice.payment?.id) {
        const payment = await mp('/v1/payments/' + encodeURIComponent(invoice.payment.id));
        await reconcile(invoice, payment);
      }
    } else if (topic === 'payment') {
      const payment = await mp('/v1/payments/' + id);
      const invoices = await mp('/authorized_payments/search?payment_id=' + id);
      const invoice = invoices.results?.find(item => String(item.payment?.id) === String(payment.id));
      await reconcile(invoice, payment);
    }
    return res.status(200).json({ recebido: true });
  } catch (error) {
    console.error('[RADAR MP WEBHOOK] Falha', { status: error.status || 'integração' });
    return res.status(503).json({ error: 'Processamento temporariamente indisponível.' });
  }
};

module.exports.refreshPayment = refreshPayment;
