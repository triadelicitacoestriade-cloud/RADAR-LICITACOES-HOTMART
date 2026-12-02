'use strict';

const { setting } = require('./_settings');

const { authorize, publicKey } = require('./_access');
const { plans, mp, db, configured, sellerTestStatus } = require('./_billing');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Allow', 'POST');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const bearer = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''));
  if (!bearer) {
    return res.status(401).json({ error: 'Entre na sua conta para assinar.' });
  }

  const key = req.body?.plano;
  const plan = plans.get(key);
  if (!plan) return res.status(400).json({ error: 'Selecione um plano válido.' });

  let compradorDeTeste;
  try {
    const origin = new URL(setting('RADAR_PUBLIC_URL'));
    if (origin.protocol !== 'https:' || !configured() || !publicKey()) {
      throw new Error('Checkout indisponível.');
    }
    const access = await authorize(req);
    if (access.ok) return res.status(409).json({ error: 'Sua conta já tem acesso ao Radar.' });
    if (access.status !== 403) return res.status(access.status).json({ error: access.error });

    const user = access;
    if (!user.id || !user.email) {
      return res.status(401).json({ error: 'Usuário não identificado.' });
    }
    compradorDeTeste = /@testuser\.com$/i.test(user.email);

    const query = 'radar_checkout?encerrado=eq.false&usuario_id=eq.' +
      encodeURIComponent(user.id);
    let [checkout] = await db(query);
    if (!checkout) {
      try {
        [checkout] = await db('radar_checkout', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ usuario_id: user.id, plano: key })
        });
      } catch (error) {
        if (error.status !== 409) throw error;
        [checkout] = await db(query);
      }
    }

    // Only a terminal cancellation allows a new recurring contract.
    let subscription = checkout.mp_id
      ? await mp('/preapproval/' + encodeURIComponent(checkout.mp_id))
      : null;

    if (subscription?.status === 'cancelled') {
      await db('radar_checkout?id=eq.' + checkout.id, {
        method: 'PATCH',
        body: JSON.stringify({ encerrado: true })
      });
      return res.status(409).json({
        error: 'A contratação anterior foi cancelada. Selecione um plano para continuar.'
      });
    }
    if (subscription && subscription.status !== 'pending') {
      return res.status(409).json({
        error: 'Já existe uma assinatura no Mercado Pago. Consulte seu acesso ou gerencie a assinatura no Mercado Pago.'
      });
    }
    if (checkout.plano !== key) {
      return res.status(409).json({
        error: 'Já existe uma contratação em aberto para o plano ' +
          plans.get(checkout.plano).name + '. Retome esse plano.'
      });
    }

    if (!subscription) {
      const row = 'radar_checkout?id=eq.' + checkout.id;
      const [claimed] = await db(row + '&criando=eq.false&encerrado=eq.false', {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ criando: true })
      });

      if (claimed) {
        try {
          subscription = await mp('/preapproval', {
            method: 'POST',
            headers: { 'X-Idempotency-Key': checkout.id },
            body: JSON.stringify({
              reason: 'Radar de Licitações - ' + plan.name,
              external_reference: checkout.id,
              payer_email: user.email,
              back_url: new URL('/', origin).href,
              status: 'pending',
              auto_recurring: {
                frequency: plan.months,
                frequency_type: 'months',
                transaction_amount: plan.cents / 100,
                currency_id: 'BRL'
              }
            })
          });
        } catch (error) {
          // An ambiguous failure must never trigger a second provider create.
          if ([400, 401, 403, 422].includes(error.status)) {
            await db(row, {
              method: 'PATCH',
              body: JSON.stringify({ encerrado: true })
            });
          }
          throw error;
        }
      } else {
        const results = await mp('/preapproval/search?payer_email=' + encodeURIComponent(user.email));
        subscription = results.results?.find(item => item.external_reference === checkout.id);
      }

      if (!subscription?.id) {
        return res.status(503).json({
          error: 'A contratação está sendo confirmada. Aguarde um momento e tente novamente.'
        });
      }
      await db(row, {
        method: 'PATCH',
        body: JSON.stringify({ mp_id: String(subscription.id) })
      });
      if (subscription.status !== 'pending') {
        return res.status(409).json({ error: 'Consulte sua assinatura no Mercado Pago.' });
      }
    }


    const url = new URL(subscription.init_point);
    if (url.protocol !== 'https:' || url.hostname !== 'www.mercadopago.com.br') {
      throw new Error('Endereço de checkout inválido.');
    }
    return res.status(200).json({ checkoutUrl: url.href });
  } catch (error) {
    const vendedorDeTeste = error.reason === 'contas_incompativeis' &&
      setting('VERCEL_ENV') === 'preview'
      ? await sellerTestStatus().catch(() => null)
      : undefined;
    console.error('[RADAR ASSINATURA] Falha', {
      status: error.status || 'integração',
      servico: error.service,
      motivo: error.reason,
      compradorDeTeste,
      vendedorDeTeste
    });
    return res.status(503).json({ error: 'Não foi possível iniciar o pagamento. Tente novamente.' });
  }
};
