const trial = require('./_trial');
const hotmart = require('./_hotmart');
const { setting } = require('./_settings');
const {base, publicKey} = require('./_access');
module.exports = async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'Método não permitido'});
  if(!base() || !publicKey())return res.status(503).json({error:'Configuração do login indisponível.'});
  let checkoutLinks = {};
  if (hotmart.enabled() && hotmart.product()) {
    try {
      checkoutLinks = Object.fromEntries(Object.entries(hotmart.offers()).map(([plan, offer]) => [plan, offer.checkout]));
    } catch {
      return res.status(503).json({error:'Configuração de checkout indisponível.'});
    }
  }
  return res.status(200).json({provider:hotmart.enabled()?'hotmart':null,checkoutLinks,url:base(),publishableKey:publicKey(),freeSearch:trial.enabled(),emailCode:hotmart.enabled() || setting('RADAR_EMAIL_OTP') === 'true'});
};
