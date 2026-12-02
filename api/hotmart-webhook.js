'use strict';

const { createHash, timingSafeEqual } = require('node:crypto');
const { setting } = require('./_settings');
const hotmart = require('./_hotmart');

const purchaseEvents = new Set([
  'PURCHASE_APPROVED', 'PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK',
  'PURCHASE_COMPLETE', 'PURCHASE_DELAYED', 'PURCHASE_EXPIRED',
  'PURCHASE_CANCELED', 'PURCHASE_BILLET_PRINTED', 'PURCHASE_PROTEST'
]);
const digest = value => createHash('sha256').update(value).digest();
const date = value => Number.isSafeInteger(value) && value > 0 && value < 8640000000000000
  ? new Date(value).toISOString() : null;
const key = value => typeof value === 'string' && value.length <= 256 && value.trim() ? value.trim() : null;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
  const secret = setting('HOTMART_HOTTOK');
  if (!hotmart.enabled() || !secret || !hotmart.product() || !setting('SUPABASE_SECRET_KEY')) {
    return res.status(503).json({ error: 'Integração Hotmart indisponível.' });
  }
  const token = req.headers['x-hotmart-hottok'];
  if (typeof token !== 'string' || !timingSafeEqual(digest(token), digest(secret))) {
    return res.status(401).json({ error: 'Notificação não autenticada.' });
  }

  const { id, event, version, creation_date: created, data } = req.body || {};
  const occurred = date(created);
  if (version !== '2.0.0' || !key(id) || !key(event) || !occurred || !data) {
    return res.status(400).json({ error: 'Notificação inválida.' });
  }

  try {
    const isCancellation = event === 'SUBSCRIPTION_CANCELLATION';
    const purchase = data.purchase;
    const offer = key(purchase?.offer?.code);
    const subscriber = key(isCancellation ? data.subscriber?.code : data.subscription?.subscriber?.code);
    const transaction = key(purchase?.transaction);
    const email = key(isCancellation ? data.subscriber?.email : data.buyer?.email)?.toLowerCase();
    const product = String(data.product?.id ?? '');
    const matches = product === hotmart.product();
    const allowedOffer = offer && Object.values(hotmart.offers()).some(item => item.code === offer);
    const registered = matches && (isCancellation ? Boolean(subscriber)
      : purchaseEvents.has(event) && Boolean(allowedOffer && transaction));
    let until = null;
    if (registered && event === 'PURCHASE_APPROVED') {
      until = date(purchase.date_next_charge);
      const approved = date(purchase.approved_date);
      if (!email || !until || !approved || until <= approved) {
        return res.status(422).json({ error: 'A aprovação não contém o período pago completo.' });
      }
    }
    const response = await hotmart.db('radar_hotmart_eventos?on_conflict=evento_id', {
      evento_id: id, tipo: event, ocorrido_em: occurred, resultado: registered ? 'registrado' : 'ignorado',
      produto: product, oferta: offer, transacao: transaction, assinante: subscriber,
      email: registered ? email || null : null, pago_ate: until
    }, { Prefer: 'resolution=ignore-duplicates,return=representation' });
    const saved = await response.json();
    return res.status(200).json({ resultado: saved.length ? (registered ? 'registrado' : 'ignorado') : 'duplicado' });
  } catch {
    return res.status(503).json({ error: 'Não foi possível registrar a notificação.' });
  }
};
