'use strict';
const { setting } = require('./_settings');

async function read(path) {
  const response = await fetch(setting('SUPABASE_URL').replace(/\/$/, '') + '/rest/v1/' + path, {
    headers: { apikey: setting('SUPABASE_SECRET_KEY') },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Falha ao consultar informações administrativas.');
  return response.json();
}

async function blocked(id) {
  const rows = await read('radar_admin_bloqueios?select=usuario_id&limit=1&usuario_id=eq.' + encodeURIComponent(id));
  return rows.length > 0;
}

async function supportMessage() {
  const rows = await read('radar_admin_config?select=mensagem_suporte&limit=1');
  return rows[0]?.mensagem_suporte || '';
}

module.exports = { read, blocked, supportMessage };
