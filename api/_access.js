const hotmart = require('./_hotmart');
const adminData = require('./_admin-data');
const { masterRole, hasEmailCodeSession } = require('./_master');
const { setting } = require('./_settings');

 // Segurança no servidor: nunca confiar em perfis ou pagamentos enviados pelo navegador.

const base = () =>
  String(setting('SUPABASE_URL') || '').replace(/\/$/, '');

const publicKey = () =>
  setting('SUPABASE_PUBLISHABLE_KEY') || '';

const adminKey = () =>
  setting('SUPABASE_SECRET_KEY') || '';

function configured() {
  return Boolean(base() && publicKey() && adminKey());
}

async function asJson(url, headers) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(12000),
    cache: 'no-store'
  });

  if (!response.ok) {
    const error = new Error('Falha na consulta ao Supabase.');
    error.status = response.status;
    throw error;
  }

  return response.json();
}

async function pagamentoAtivo(userId, headers) {
  const response = await fetch(base() + '/rest/v1/rpc/radar_tem_pagamento', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_usuario: userId }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Falha ao verificar o pagamento.');
  return (await response.json()) === true;
}
async function authorize(req) {
  if (!configured()) {
    console.error('[RADAR AUTH] Configuracao incompleta.');

    return {
      ok: false,
      status: 503,
      error: 'Autenticação em configuração. Contate a administração.'
    };
  }

  const bearer = /^Bearer\s+(.+)$/i.exec(
    String(req.headers.authorization || '')
  );

  if (!bearer) {
    console.warn('[RADAR AUTH] Token de acesso ausente.');

    return {
      ok: false,
      status: 401,
      error: 'Faça login para pesquisar.'
    };
  }

  let etapa = 'validacao_usuario';

  try {
    // ETAPA 1: Validar o token do usuario.
    const user = await asJson(base() + '/auth/v1/user', {
      apikey: publicKey(),
      Authorization: 'Bearer ' + bearer[1]
    });

    if (!user.id) {
      console.warn('[RADAR AUTH] Usuario sem identificador.');

      return {
        ok: false,
        status: 401,
        error: 'Sessão inválida.'
      };
    }

    if (setting('RADAR_EMAIL_OTP') === 'true' && !hasEmailCodeSession(user, bearer[1])) {
      return { ok: false, status: 401, error: 'Entre com o código enviado ao seu e-mail.' };
    }
    const role = masterRole(user, bearer[1]);
    if (role) return { ok: true, kind: role, id: user.id };

    if (hotmart.enabled()) {
      if (!hasEmailCodeSession(user, bearer[1])) {
        return { ok: false, status: 401, error: 'Entre com o código enviado ao seu e-mail.' };
      }
      etapa = 'bloqueio_administrativo';
      if (await adminData.blocked(user.id)) {
        return { ok: false, status: 403, blocked: true, error: 'Seu acesso está suspenso. Fale com o suporte.' };
      }
      etapa = 'consulta_hotmart';
      const paidUntil = await hotmart.accessUntil(user.email);
      return paidUntil
        ? { ok: true, kind: 'cliente', id: user.id, paidUntil }
        : { ok: false, status: 403, id: user.id, verified: true,
            error: 'Aguardando a confirmação da compra pela Hotmart.' };
    }

    // ETAPA 2: Consultas administrativas apenas no servidor.
    // A nova chave sb_secret_ deve ir somente em apikey.
    const headers = {
      apikey: adminKey()
    };

    etapa = 'consulta_perfil';

    const profiles = await asJson(
      base() +
        '/rest/v1/profiles?id=eq.' +
        encodeURIComponent(user.id) +
        '&select=role',
      headers
    );

    if (!setting('RADAR_SUPER_ADMIN_EMAIL') && profiles[0]?.role === 'proprietaria') {
      console.info('[RADAR AUTH] Proprietaria autorizada.');

      return {
        ok: true,
        kind: 'proprietaria',
        id: user.id
      };
    }

    // ETAPA 3: Verificar assinatura dos demais usuarios.
    etapa = 'consulta_assinatura';

    const subscriptions = await asJson(
      base() +
        '/rest/v1/assinaturas?usuario_id=eq.' +
        encodeURIComponent(user.id) +
        '&select=status,acesso_ate',
      headers
    );

    const legacyAccess = subscriptions.some(
      s =>
        s.status === 'ativa' &&
        s.acesso_ate &&
        new Date(s.acesso_ate).getTime() > Date.now()
    );

    etapa = 'consulta_pagamento';
    const allowed = legacyAccess || await pagamentoAtivo(user.id, headers);
    return allowed
      ? {
          ok: true,
          kind: 'cliente',
          id: user.id
        }
      : {
          ok: false,
          status: 403,
          id: user.id,
          email: user.email,
          verified: Boolean(user.email_confirmed_at),
          error: 'Sua assinatura ainda não está ativa.'
        };

  } catch (err) {
    // Nunca registrar tokens, senhas ou chaves.
    console.error('[RADAR AUTH] Falha de autorizacao', {
      etapa: etapa,
      statusSupabase: err.status || 'erro_rede_ou_servidor'
    });

    if (
      etapa === 'validacao_usuario' &&
      (err.status === 401 || err.status === 403)
    ) {
      return {
        ok: false,
        status: 401,
        error: 'Sessão expirada. Entre novamente.'
      };
    }

    return {
      ok: false,
      status: 503,
      error: 'Não foi possível verificar o acesso. Tente novamente.'
    };
  }
}

module.exports = {
  authorize,
  base,
  publicKey
};
