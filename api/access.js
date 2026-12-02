const trial = require('./_trial');
const hotmart = require('./_hotmart');
const adminData = require('./_admin-data');
const {authorize} = require('./_access');
const {refreshPayment} = require('./mercadopago-webhook');
module.exports = async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET' && req.method!=='POST')return res.status(405).json({error:'Método não permitido'});
  let result = await authorize(req);
  if (!hotmart.enabled() && req.method === 'POST' && result.status === 403 && result.id) {
    try {
      if (await refreshPayment(result.id)) result = await authorize(req);
    } catch (error) {
      console.error('[RADAR ASSINATURA] Falha ao consultar pagamento', {
        servico: error.service, status: error.status
      });
      return res.status(503).json({allowed:false,error:'Não foi possível consultar o pagamento agora. Tente novamente em instantes.'});
    }
  }
  if (hotmart.enabled() && result.status === 403) {
    try {
      const trialAccount = result.verified && !result.blocked && trial.enabled() ? result.id : null;
      const freeSearchUsed = Boolean(trialAccount && await trial.used(trialAccount));
      return res.status(403).json({
        allowed: false,
        error: result.error,
        blocked: Boolean(result.blocked),
        supportMessage: await adminData.supportMessage(),
        freeSearch: Boolean(trialAccount && !freeSearchUsed),
        freeSearchUsed,
        trialAccount
      });
    } catch {
      return res.status(503).json({allowed:false,error:'Não foi possível consultar o acesso.'});
    }
  }
  if (!result.ok && result.status === 403 && result.verified && trial.enabled()) {
    try {
      return res.status(403).json({allowed:false,error:result.error,freeSearch:!(await trial.used(result.id))});
    } catch {
      return res.status(503).json({allowed:false,error:'Não foi possível consultar a pesquisa gratuita.'});
    }
  }
  return result.ok ? res.status(200).json({allowed:true,role:result.kind,paidUntil:result.paidUntil}) : res.status(result.status).json({allowed:false,error:result.error});
};
