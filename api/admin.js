'use strict';
const { authorize } = require('./_access');
const admin = require('./_admin-data');
const hotmart = require('./_hotmart');
const uuid = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Método não permitido.' });
  const access = await authorize(req);
  if (!access.ok || access.kind !== 'SUPER_ADMIN') {
    return res.status(access.status === 401 ? 401 : 403).json({ error: 'Acesso administrativo restrito.' });
  }
  try {
    if (req.method === 'GET') {
      const email = typeof req.query?.email === 'string' ? req.query.email.trim().toLowerCase() : '';
      if (email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return res.status(400).json({ error: 'Informe um e-mail válido.' });
      }
      const response = await hotmart.db('rpc/radar_admin_usuarios', { p_email: email });
      const eventsPath = 'radar_hotmart_eventos?select=ocorrido_em,tipo,resultado,email,oferta,transacao,assinante,pago_ate&order=ocorrido_em.desc&limit=50';
      const [users, events, audit, supportMessage] = await Promise.all([
        response.json(),
        admin.read(eventsPath + (email ? '&email=eq.' + encodeURIComponent('"' + email.replace(/["\\]/g, '\\$&') + '"') : '')),
        admin.read('radar_admin_auditoria?select=ocorrido_em,acao,usuario&order=id.desc&limit=25'),
        admin.supportMessage()
      ]);
      return res.status(200).json({ users, events, audit, supportMessage });
    }

    const { action, userId, message } = req.body || {};
    const settings = action === 'configurar' && typeof message === 'string' && message.length <= 500;
    const accessChange = ['bloquear', 'desbloquear'].includes(action) && uuid(userId) && userId !== access.id;
    if (!settings && !accessChange) return res.status(400).json({ error: 'Operação administrativa inválida.' });
    await hotmart.db('rpc/radar_admin_alterar', {
      p_admin: access.id, p_acao: action, p_usuario: settings ? null : userId,
      p_mensagem: settings ? message.trim() : null
    });
    return res.status(200).json({ saved: true });
  } catch {
    return res.status(503).json({ error: 'Não foi possível concluir a operação administrativa.' });
  }
};
