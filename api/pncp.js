const trial = require('./_trial');
const {authorize} = require('./_access');
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({error:'Método não permitido.'});
  res.setHeader('Cache-Control','private, no-store');
  const access = await authorize(req);
  const free = trial.enabled() && access.status === 403 && access.verified;
  if (!access.ok && !free) return res.status(access.status).json({error:access.error});
  const q = req.query || {};
  let url;
  const page = Number(q.pagina || 1);
  if (!Number.isInteger(page) || page < 1 || page > 100000) return res.status(400).json({error:'Página inválida.'});
  if (q.tipo === 'itens') {
    if (!/^\d{14}$/.test(q.cnpj || '') || !/^\d{4}$/.test(q.ano || '') || !/^\d{1,8}$/.test(q.sequencial || '')) return res.status(400).json({error:'Contratação inválida.'});
    url = new URL(`https://pncp.gov.br/api/pncp/v1/orgaos/${q.cnpj}/compras/${q.ano}/${q.sequencial}/itens`);
    url.searchParams.set('pagina',page); url.searchParams.set('tamanhoPagina','50');
  } else {
    const date = String(q.dataFinal || '');
    if (!/^\d{8}$/.test(date)) return res.status(400).json({error:'Data inválida.'});
    url = new URL('https://pncp.gov.br/api/consulta/v1/contratacoes/proposta');
    url.searchParams.set('dataFinal',date); url.searchParams.set('pagina',page); url.searchParams.set('tamanhoPagina','50');
    if (q.uf && !UFS.includes(q.uf)) return res.status(400).json({error:'UF inválida.'});
    if (q.uf) url.searchParams.set('uf',q.uf);
    if (q.modalidade) {
      if (!/^([1-9]|1[0-3])$/.test(q.modalidade)) return res.status(400).json({error:'Modalidade inválida.'});
      url.searchParams.set('codigoModalidadeContratacao',q.modalidade);
    }
  }
  let reserved = false;
  let consumed = false;
  try {
    if (free) {
      const grant = await trial.open(access.id, q, page);
      if (grant.error) return res.status(403).json({ error: grant.error });
      reserved = grant.reserved === true;
    }
    const upstream = await fetch(url, {signal:AbortSignal.timeout(20000),headers:{Accept:'application/json'}});
    if (!upstream.ok) return res.status(502).json({error:'PNCP indisponível nesta consulta. Tente novamente.'});
    const data = upstream.status === 204
      ? (q.tipo === 'itens' ? [] : {data:[],totalPaginas:page,totalRegistros:0})
      : await upstream.json();
    if (free && q.tipo !== 'itens') {
      if (!Array.isArray(data?.data)) return res.status(502).json({ error: 'Resposta inesperada do PNCP.' });
      for (const record of data.data) {
        record.provaPesquisa = trial.proof(access.id, q.pesquisa, record.orgaoEntidade?.cnpj,
          record.anoCompra, record.sequencialCompra);
      }
    }
    if (reserved) {
      consumed = await trial.finish(access.id, q.pesquisa, true);
      if (!consumed) return res.status(503).json({ error: 'A reserva expirou. Inicie a pesquisa novamente.' });
    }
    return res.status(200).json(data);
  } catch {
    return res.status(502).json({ error: 'Não foi possível completar a pesquisa. Tente novamente.' });
  } finally {
    if (reserved && !consumed) await trial.finish(access.id, q.pesquisa, false).catch(() => {});
  }
};