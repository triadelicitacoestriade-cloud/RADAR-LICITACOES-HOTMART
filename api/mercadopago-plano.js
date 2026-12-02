const { setting } = require('./_settings');

const { authorize } = require('./_access');

const NOME_PLANO = 'Radar de Licitações - Tríade';
const VALOR = 29.90;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    return res.status(405).json({
      error: 'Método não permitido.'
    });
  }

  // Apenas a proprietária pode consultar esta configuração.
  const acesso = await authorize(req);

  if (!acesso.ok) {
    return res.status(acesso.status).json({
      error: acesso.error
    });
  }

  if (acesso.kind !== 'proprietaria') {
    return res.status(403).json({
      error: 'Acesso restrito à proprietária.'
    });
  }

  const token = setting('MERCADOPAGO_ACCESS_TOKEN');

  if (!token) {
    return res.status(503).json({
      error: 'Token Mercado Pago não configurado.'
    });
  }

  const resultado = {
    integracao: 'Mercado Pago Assinaturas',
    ambiente: 'TESTE',
    tokenConfigurado: true,
    plano: {
      nome: NOME_PLANO,
      valor: VALOR,
      moeda: 'BRL',
      frequencia: 1,
      tipoFrequencia: 'months'
    },
    comunicacaoMercadoPago: false,
    planoExistenteEncontrado: false,
    planosCorrespondentes: [],
    cobrancasHabilitadas: false
  };

  try {
    // Consulta somente leitura.
    const url = new URL(
      'https://api.mercadopago.com/preapproval_plan/search'
    );

   url.searchParams.set('limit', '100');

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store'
    });

    resultado.statusMercadoPago = response.status;

    if (!response.ok) {
      return res.status(502).json({
        ...resultado,
        error: 'Mercado Pago recusou a consulta de planos.'
      });
    }

    const dados = await response.json();

    if (!Array.isArray(dados.results)) {
      return res.status(502).json({
        ...resultado,
        error: 'Formato inesperado da resposta do Mercado Pago.'
      });
    }

    resultado.comunicacaoMercadoPago = true;

    // A busca informa candidatos; não é garantia de
    // inexistência de outros planos.
    resultado.planosCorrespondentes = dados.results
      .filter(item =>
        item.reason === NOME_PLANO &&
        Number(item.auto_recurring?.transaction_amount) === VALOR &&
        item.auto_recurring?.currency_id === 'BRL' &&
        Number(item.auto_recurring?.frequency) === 1 &&
        item.auto_recurring?.frequency_type === 'months'
      )
      .map(item => ({
        id: item.id,
        status: item.status
      }));

    resultado.planoExistenteEncontrado =
      resultado.planosCorrespondentes.length > 0;

    resultado.totalResultadosBusca =
      dados.paging?.total ?? null;

    return res.status(200).json(resultado);

  } catch (error) {
    console.error('[RADAR MP] Erro na consulta de planos', {
      tipo: error.name === 'TimeoutError'
        ? 'timeout'
        : 'erro_rede_ou_resposta'
    });

    return res.status(503).json({
      error: 'Não foi possível consultar os planos do Mercado Pago.'
    });
  }
};
