const { setting } = require('./_settings');

'use strict';

const { authorize, base } = require('./_access');

const CHAVE = 'mercadopago_plano_mensal_v1';

const PLANO = {
  nome: 'Radar de Licitações - Tríade',
  valor: 29.90,
  moeda: 'BRL',
  frequencia: 1,
  tipoFrequencia: 'months',
  retorno: 'https://radar-licitacoes-git-teste-triade.vercel.app/'
};

function headersSupabase() {
  return {
    apikey: setting('SUPABASE_SECRET_KEY'),
    'Content-Type': 'application/json'
  };
}

async function consultarRegistro() {
  const url = new URL(base() + '/rest/v1/configuracoes_pagamento');
  url.searchParams.set('chave', 'eq.' + CHAVE);
  url.searchParams.set('select', 'chave,valor,atualizado_em');

  const response = await fetch(url, {
    headers: headersSupabase(),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000)
  });

  if (!response.ok) {
    throw new Error('Falha na consulta do registro.');
  }

  const registros = await response.json();
  return registros[0] || null;
}

async function reservarPlano() {
  const response = await fetch(
    base() + '/rest/v1/rpc/reservar_criacao_plano_mp',
    {
      method: 'POST',
      headers: headersSupabase(),
      body: '{}',
      cache: 'no-store',
      signal: AbortSignal.timeout(12000)
    }
  );

  if (!response.ok) {
    throw new Error('Falha na reserva do plano.');
  }

  return (await response.json()) === true;
}


async function salvarPlano(id) {
  const response = await fetch(
    base() + '/rest/v1/rpc/confirmar_criacao_plano_mp',
    {
      method: 'POST',
      headers: headersSupabase(),
      body: JSON.stringify({
        p_plano_id: id
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(12000)
    }
  );

  if (!response.ok) {
    throw new Error(
      'Falha ao confirmar o plano no Supabase.'
    );
  }

  const confirmado = await response.json();

  if (confirmado !== true) {
    throw new Error(
      'Registro do plano não confirmado.'
    );
  }
}


module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).json({
      error: 'Método não permitido.'
    });
  }

  const acesso = await authorize(req);

  if (!acesso.ok) {
    return res.status(acesso.status).json({
      error: acesso.error
    });
  }

  if (acesso.kind !== 'proprietaria') {
    return res.status(403).json({
      error: 'Acesso exclusivo da proprietária.'
    });
  }

  if (
    !base() ||
    !setting('SUPABASE_SECRET_KEY')
  ) {
    return res.status(503).json({
      error: 'Configuração do Supabase incompleta.'
    });
  }

  const criacaoHabilitada =
    setting('MP_PLAN_CREATE_ENABLED') === 'true';

  if (req.method === 'GET') {
    try {
      const registro = await consultarRegistro();

      return res.status(200).json({
        ambiente: 'TESTE',
        plano: PLANO,
        registroEncontrado: Boolean(registro),
        estado: registro?.valor || 'nao_encontrado',
        mercadoPagoConfigurado: Boolean(
          setting('MERCADOPAGO_ACCESS_TOKEN')
        ),
        criacaoHabilitada,
        cobrancasHabilitadas: false
      });
    } catch {
      return res.status(503).json({
        error: 'Falha ao consultar o plano.'
      });
    }
  }

  // Duas autorizações são necessárias para criar:
  // habilitação no servidor e confirmação explícita.
  if (
    !criacaoHabilitada ||
    req.headers['x-confirm-create-plan'] !==
      'CRIAR_PLANO_2990'
  ) {
    return res.status(423).json({
      error: 'Criação ainda bloqueada.',
      cobrancasHabilitadas: false
    });
  }

  if (!setting('MERCADOPAGO_ACCESS_TOKEN')) {
    return res.status(503).json({
      error: 'Mercado Pago não configurado.'
    });
  }

  try {
    // Somente uma solicitação poderá mudar
    // o registro de pendente para criando.
    const reservado = await reservarPlano();

    if (!reservado) {
      return res.status(409).json({
        error: 'Plano já reservado ou criado. Não repetir.'
      });
    }
  } catch {
    // Estado incerto: não chamar o Mercado Pago.
    return res.status(503).json({
      error: 'Reserva não confirmada. Verifique o Supabase.'
    });
  }

  // Depois da reserva, nunca fazemos nova
  // tentativa automática de criação.
  try {
    const response = await fetch(
      'https://api.mercadopago.com/preapproval_plan',
      {
        method: 'POST',
        headers: {
          Authorization:
            'Bearer ' + setting('MERCADOPAGO_ACCESS_TOKEN'),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reason: PLANO.nome,
          back_url: PLANO.retorno,
          auto_recurring: {
            frequency: 1,
            frequency_type: 'months',
            transaction_amount: 29.90,
            currency_id: 'BRL'
          }
        }),
        signal: AbortSignal.timeout(12000),
        cache: 'no-store'
      }
    );

    if (!response.ok) {
      console.error('[RADAR MP] Criacao nao confirmada', {
        statusMercadoPago: response.status
      });

      return res.status(502).json({
        error: 'Criação não confirmada. Conferência manual necessária.',
        novaTentativaPermitida: false
      });
    }

    const dados = await response.json();

    if (typeof dados.id !== 'string' || !dados.id) {
      return res.status(502).json({
        error: 'Mercado Pago não retornou ID válido.',
        novaTentativaPermitida: false
      });
    }

    // Salvar o ID antes de considerar a operação concluída.
    await salvarPlano(dados.id);

    return res.status(201).json({
      planoCriado: true,
      id: dados.id,
      valor: 29.90,
      cobrancasHabilitadas: false
    });

  } catch (error) {
    console.error('[RADAR MP] Resultado incerto', {
      tipo: error.name || 'erro'
    });

    // Mantemos o estado "criando" no Supabase.
    // Uma nova solicitação não poderá criar outro plano.
    return res.status(503).json({
      error: 'Resultado incerto. Verificação manual necessária.',
      novaTentativaPermitida: false
    });
  }
};
