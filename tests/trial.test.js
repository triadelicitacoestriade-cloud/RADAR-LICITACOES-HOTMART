'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const trial = require('../api/_trial');
const { withWorkerBindings } = require('../api/_settings');

test('a tentativa continua disponível após falha e limita paginação e itens à busca concluída', async t => {
  const user = '12';
  const search = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const query = { pesquisa: search, dataFinal: '20261231', uf: 'RJ' };
  let row;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/radar_reservar_pesquisa_gratuita')) {
      const body = JSON.parse(options.body);
      if (row?.success) return Response.json(row.id === body.p_pesquisa ? 'same_search' : 'used');
      row = { id: body.p_pesquisa, filtros: body.p_filtros };
      return Response.json('reserved');
    }
    if (url.pathname.endsWith('/radar_finalizar_pesquisa_gratuita')) {
      row.success = JSON.parse(options.body).p_sucesso;
      return Response.json(true);
    }
    const id = url.searchParams.get('pesquisa_id');
    return Response.json(row?.success && (!id || id === 'eq.' + row.id) ? [row] : []);
  });
  await withWorkerBindings({ SUPABASE_URL: 'https://db.invalid', SUPABASE_SECRET_KEY: 'test' }, async () => {
    assert.equal((await trial.open(user, query, 1)).reserved, true);
    await trial.finish(user, search, false);
    assert.equal(await trial.used(user), false);
    assert.equal((await trial.open(user, query, 1)).reserved, true);
    await trial.finish(user, search, true);
    assert.equal(await trial.used(user), true);
    assert.deepEqual(await trial.open(user, query, 2), {});
    assert.match((await trial.open(user, { ...query, uf: 'SP' }, 2)).error, /já foi usada/);
    assert.match((await trial.open(user, { ...query, pesquisa: other }, 1)).error, /já foi usada/);
    const item = { pesquisa: search, tipo: 'itens', cnpj: '00000000000000', ano: '2026', sequencial: '1' };
    item.prova = trial.proof(user, search, item.cnpj, item.ano, item.sequencial);
    assert.deepEqual(await trial.open(user, item, 1), {});
    assert.match((await trial.open(user, { ...item, sequencial: '2' }, 1)).error, /não pertence/);
  });
});
