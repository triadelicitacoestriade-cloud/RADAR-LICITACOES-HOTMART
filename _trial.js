'use strict';

const { createHmac, timingSafeEqual } = require('node:crypto');
const { setting } = require('./_settings');

const enabled = () => setting('RADAR_FREE_SEARCH') === 'true';
const uuid = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);

async function database(path, options = {}) {
  const response = await fetch(setting('SUPABASE_URL').replace(/\/$/, '') + '/rest/v1/' + path, {
    ...options,
    headers: { apikey: setting('SUPABASE_SECRET_KEY'), 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Falha no registro da pesquisa gratuita.');
  return response.json();
}

function rpc(name, body) {
  return database('rpc/' + name, { method: 'POST', body: JSON.stringify(body) });
}

async function used(user) {
  const rows = await database('radar_pesquisa_gratuita?usuario_id=eq.' +
    encodeURIComponent(user) + '&concluida_em=not.is.null&select=pesquisa_id');
  return rows.length > 0;
}

function proof(user, search, cnpj, year, sequence) {
  return createHmac('sha256', setting('SUPABASE_SECRET_KEY'))
    .update(JSON.stringify(['radar-pncp-item', user, search, String(cnpj), String(year), String(sequence)]))
    .digest('hex');
}

async function open(user, q, page) {
  if (!uuid(q.pesquisa)) return { error: 'Inicie a pesquisa gratuita pelo formulário.' };
  const filters = {
    dataFinal: q.dataFinal,
    uf: q.uf || '',
    modalidade: q.modalidade || ''
  };
  if (q.tipo === 'itens' || page !== 1) {
    const rows = await database('radar_pesquisa_gratuita?usuario_id=eq.' +
      encodeURIComponent(user) + '&pesquisa_id=eq.' + encodeURIComponent(q.pesquisa) +
      '&concluida_em=not.is.null&select=filtros');
    if (!rows.length) return { error: 'Inicie a pesquisa gratuita antes de consultar mais resultados.' };
    if (q.tipo === 'itens') {
      const expected = proof(user, q.pesquisa, q.cnpj, q.ano, q.sequencial);
      if (typeof q.prova !== 'string' || !/^[a-f0-9]{64}$/.test(q.prova) ||
          !timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(q.prova, 'hex'))) {
        return { error: 'Este item não pertence à pesquisa gratuita.' };
      }
    } else if (Object.entries(filters).some(([key, value]) => rows[0].filtros[key] !== value)) {
      return { error: 'A pesquisa gratuita já foi usada. Assine para iniciar outra busca.' };
    }
    return {};
  }
  const result = await rpc('radar_reservar_pesquisa_gratuita', {
    p_usuario: user, p_pesquisa: q.pesquisa, p_filtros: filters
  });
  if (result === 'reserved') return { reserved: true };
  if (result === 'same_search') return {};
  return { error: result === 'in_progress'
    ? 'Sua pesquisa gratuita já está em andamento. Aguarde para continuar.'
    : 'A pesquisa gratuita já foi usada. Assine para iniciar outra busca.' };
}

function finish(user, search, success) {
  return rpc('radar_finalizar_pesquisa_gratuita', {
    p_usuario: user, p_pesquisa: search, p_sucesso: success
  });
}

module.exports = { enabled, used, open, finish, proof };
