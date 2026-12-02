
/* Radar Tríade V3 — Autenticação e recuperação de senha */
'use strict';

(() => {
  const $ = id => document.getElementById(id);
  let config, session = null, refreshing = null;
  const store = 'radar-triade-session-v3';
  const planStore = 'radar-triade-plano';
  const plans = {
    mensal: 'Mensal · R$ 29,90 por mês',
    trimestral: 'Trimestral · R$ 83,70 a cada 3 meses',
    anual: 'Anual · R$ 310,80 por ano'
  };
  const query = new URLSearchParams(location.search);
  const registrationPage = /^\/cadastro(?:\.html)?\/?$/.test(location.pathname);
  let selected = null;
  let checkingOut = false;
  let registering = false;
  let codeEmail = '';

  function selectPlan(plan) {
    selected = Object.hasOwn(plans, plan) ? plan : null;
    if (selected) localStorage.setItem(planStore, selected);
    else localStorage.removeItem(planStore);
    $('auth-plan').textContent = selected
      ? plans[selected]
      : 'Entre ou crie sua conta para acessar o Radar.';
  }

  function showSales() {
    $('sales-page').hidden = false;
    $('auth-panel').hidden = true;
    $('radar-app').hidden = true;
    $('admin-panel').hidden = true;
  }

  const notice = msg => {
    $('auth-message').textContent = msg;
  };

  const showLogin = msg => {
    registering = false;
    $('auth-title').textContent = 'Entrar no Radar de Licitações';
    $('auth-submit').textContent = 'Entrar';
    $('auth-password').autocomplete = 'current-password';
    $('auth-existing').hidden = true;
    $('sales-page').hidden = true;
    $('auth-form').hidden = Boolean(session);
    $('auth-signup').hidden = Boolean(session);
    $('auth-reset').hidden = Boolean(session);
    $('retry-checkout').hidden = config?.provider === 'hotmart' || !session || !selected;
    $('check-payment').hidden = !session;
    $('switch-account').hidden = !session;
    $('radar-app').hidden = true;
    $('admin-panel').hidden = true;
    $('auth-panel').hidden = false;
    showEmailCodeForm();
    if (msg) notice(msg);
  };

  function showEmailCodeForm() {
    if (!config?.emailCode) return;
    const verifying = Boolean(codeEmail);
    const email = $('auth-email');
    const password = $('auth-password');
    const code = $('auth-code');
    email.readOnly = verifying;
    password.hidden = true;
    password.required = false;
    password.value = '';
    $('auth-password-label').hidden = true;
    code.hidden = !verifying;
    code.required = verifying;
    $('auth-code-label').hidden = !verifying;
    $('auth-change-email').hidden = !verifying || Boolean(session);
    $('auth-submit').textContent = verifying ? 'Confirmar código' : 'Enviar código';
    $('auth-signup').hidden = true;
    $('auth-reset').hidden = true;
  }

  $('auth-change-email').onclick = () => {
    codeEmail = '';
    $('auth-code').value = '';
    showLogin('Informe o e-mail que você deseja usar.');
  };

  async function submitEmailCode() {
    if (!codeEmail) {
      const email = $('auth-email').value.trim();
      await request('otp', { method: 'POST', body: JSON.stringify({ email, create_user: true }) });
      codeEmail = email;
      showEmailCodeForm();
      notice('Confira seu e-mail e digite o código de 6 dígitos.');
      return;
    }
    const code = $('auth-code').value.trim();
    if (!/^\d{6}$/.test(code)) throw new Error('Digite o código de 6 dígitos.');
    const data = await request('verify', {
      method: 'POST', body: JSON.stringify({ email: codeEmail, token: code, type: 'email' })
    });
    if (!data.access_token) throw new Error('Não foi possível validar o código.');
    codeEmail = '';
    $('auth-code').value = '';
    save({ ...data, expires_at: Math.floor(Date.now() / 1000) + data.expires_in });
    await check({ continueToPayment: true });
  }

  function showSignup() {
    showLogin();
    if (config?.emailCode) {
      $('auth-title').textContent = 'Crie sua conta no Radar';
      notice('Informe um e-mail que você consegue acessar. Vamos enviar um código.');
      return;
    }
    registering = true;
    $('auth-title').textContent = 'Crie sua conta no Radar';
    $('auth-submit').textContent = 'Criar minha conta';
    $('auth-password').autocomplete = 'new-password';
    $('auth-signup').hidden = true;
    $('auth-reset').hidden = true;
    $('auth-existing').hidden = false;
    $('auth-plan').textContent = selected ? plans[selected] : '';
    notice('Informe um e-mail que você consegue acessar e crie uma senha com pelo menos 6 caracteres.');
  }

  function goToSignup() {
    const url = new URL('/cadastro', location.origin);
    if (selected) url.searchParams.set('plano', selected);
    location.assign(url.href);
  }

  $('auth-signup').onclick = registrationPage ? showSignup : goToSignup;
  $('sales-signup').onclick = goToSignup;
  $('auth-existing').onclick = () => showLogin('Entre com o e-mail e a senha da sua conta.');

  async function request(path, options = {}, bearer = null) {
    const response = await fetch(
      config.url.replace(/\/$/, '') + '/auth/v1/' + path,
      {
        ...options,
        headers: {
          apikey: config.publishableKey,
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
          ...(options.headers || {})
        },
        cache: 'no-store'
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.msg ||
        data.error_description ||
        data.message ||
        data.error ||
        'Erro na autenticação.'
      );
    }

    return data;
  }

  function save(value) {
    session = value;
    if (value) {
      localStorage.setItem(store, JSON.stringify(value));
    } else {
      localStorage.removeItem(store);
    }
  }

  async function token() {
    if (!session?.access_token) {
      throw new Error('Entre na sua conta para pesquisar.');
    }

    if (
      session.expires_at &&
      Date.now() < (session.expires_at - 90) * 1000
    ) {
      return session.access_token;
    }

    if (refreshing) return refreshing;

    refreshing = (async () => {
      try {
        const s = await request('token?grant_type=refresh_token', {
          method: 'POST',
          body: JSON.stringify({
            refresh_token: session.refresh_token
          })
        });

        save({
          ...s,
          expires_at: Math.floor(Date.now() / 1000) + s.expires_in
        });

        return session.access_token;
      } catch (e) {
        save(null);
        showLogin('Sua sessão expirou. Entre novamente.');
        throw e;
      } finally {
        refreshing = null;
      }
    })();

    return refreshing;
  }

  async function checkout() {
    if (!selected || checkingOut) return;
    checkingOut = true;
    $('retry-checkout').disabled = true;
    $('switch-account').disabled = true;
    $('back-to-plans').disabled = true;
    showLogin('Abrindo o pagamento no Mercado Pago…');
    try {
      const response = await fetch('/api/mercadopago-assinar', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + await token(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ plano: selected })
      });
      const data = await response.json();
      if (!response.ok || !data.checkoutUrl) {
        throw new Error(data.error || 'Pagamento indisponível.');
      }
      selectPlan(null);
      location.assign(data.checkoutUrl);
    } catch (error) {
      notice(error.message || 'Não foi possível abrir o pagamento.');
    } finally {
      checkingOut = false;
      $('retry-checkout').disabled = false;
      $('switch-account').disabled = false;
      $('back-to-plans').disabled = false;
    }
  }

  async function check({ continueToPayment = false, refreshPayment = false } = {}) {
    const response = await fetch('/api/access', {
      method: refreshPayment ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + await token() },
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));

    const freeSearch = response.status === 403 && data.freeSearch === true && !selected;
    if ((!response.ok || !data.allowed) && !freeSearch) {
      if (response.status === 401) save(null);
      showLogin(data.error || 'Acesso não autorizado.');
      if (response.status === 403) {
        notice(refreshPayment
          ? 'O pagamento ainda não foi localizado. Se já pagou, aguarde alguns instantes e verifique novamente.'
          : 'Seu acesso será liberado após a confirmação do pagamento. Se já pagou, verifique o acesso novamente.');
        if (config.provider === 'hotmart') {
          const message = data.blocked ? data.error
            : 'O acesso depende da confirmação da Hotmart. Se você já comprou, confira se entrou com o mesmo e-mail usado no checkout.';
          notice([message, data.supportMessage].filter(Boolean).join(' '));
        } else if (continueToPayment && selected) await checkout();
      }
      return;
    }

    selectPlan(null);
    $('sales-page').hidden = true;
    $('auth-panel').hidden = true;
    $('radar-app').hidden = false;
    $('trial-plans').hidden = !freeSearch;
    $('open-admin').hidden = data.role !== 'SUPER_ADMIN';
    $('account-info').textContent = freeSearch
      ? 'Uma pesquisa gratuita disponível'
      : data.role === 'SUPER_ADMIN'
      ? 'Administradora · acesso gratuito'
      : data.role === 'proprietaria'
      ? 'Proprietária · acesso gratuito'
      : data.paidUntil
      ? 'Acesso ativo até ' + new Date(data.paidUntil).toLocaleDateString('pt-BR')
      : 'Assinatura ativa';
  }


  function showRecovery(accessToken) {
    showLogin('Defina uma nova senha para concluir a recuperação.');

    const form = $('auth-form');
    const signup = $('auth-signup');
    const reset = $('auth-reset');

    form.hidden = true;
    signup.hidden = true;
    reset.hidden = true;

    let box = $('radar-recovery-box');

    if (!box) {
      box = document.createElement('form');
      box.id = 'radar-recovery-box';
      box.style.cssText =
        'display:grid;gap:12px;margin:18px 0;';

      const title = document.createElement('strong');
      title.textContent = 'Cadastrar nova senha';

      const first = document.createElement('input');
      first.type = 'password';
      first.required = true;
      first.minLength = 8;
      first.autocomplete = 'new-password';
      first.placeholder = 'Nova senha (mínimo 8 caracteres)';

      const second = document.createElement('input');
      second.type = 'password';
      second.required = true;
      second.minLength = 8;
      second.autocomplete = 'new-password';
      second.placeholder = 'Confirmar nova senha';

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.textContent = 'Salvar nova senha';

      box.append(title, first, second, submit);
      $('auth-panel').appendChild(box);

      box.addEventListener('submit', async e => {
        e.preventDefault();

        if (first.value !== second.value) {
          return notice('As duas senhas precisam ser iguais.');
        }

        submit.disabled = true;
        notice('Atualizando senha…');

        try {
          await request(
            'user',
            {
              method: 'PUT',
              body: JSON.stringify({ password: first.value })
            },
            accessToken
          );

          save(null);
          box.remove();

          form.hidden = false;
          signup.hidden = false;
          reset.hidden = false;

          notice(
            'Senha atualizada! Entre com seu e-mail e a nova senha.'
          );
        } catch (err) {
          notice(
            'Não foi possível atualizar: ' +
            err.message +
            '. Solicite um novo link, se necessário.'
          );
        } finally {
          submit.disabled = false;
        }
      });
    }
  }

  async function init() {
    try {
      const response = await fetch('/api/config', {
        cache: 'no-store'
      });

      config = await response.json();

      if (!response.ok) {
        throw new Error(
          config.error || 'Configuração indisponível.'
        );
      }

      if (!config.url || !config.publishableKey) {
        throw new Error(
          'URL ou chave pública não configurada.'
        );
      }

      $('sales-trial').hidden = !config.freeSearch;
      if (config.provider === 'hotmart') {
        $('sales-payment-note').textContent = 'Pague na Hotmart e entre no Radar com o mesmo e-mail usado na compra.';
        $('sales-login').textContent = 'Já comprei, acessar o Radar';
        document.querySelectorAll('[data-plan]').forEach(button => {
          button.disabled = !config.checkoutLinks?.[button.dataset.plan];
          button.textContent = button.disabled ? 'Oferta indisponível' : 'Comprar na Hotmart';
        });
      }
      const returned = query.has('preapproval_id') ||
        /^retorno(?:\?|$)/.test(query.get('pagamento') || '');
      selectPlan(returned ? null : query.get('plano') || localStorage.getItem(planStore));
      const fragment = new URLSearchParams(
        window.location.hash.slice(1)
      );

      const recoveryToken = fragment.get('access_token');
      const recoveryType = fragment.get('type');
      const error =
        fragment.get('error_description') ||
        fragment.get('error');

      if (
        fragment.has('access_token') ||
        fragment.has('refresh_token') ||
        fragment.has('error')
      ) {
        history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search
        );
      }

      if (error) {
        return showLogin('Link inválido ou expirado: ' + error);
      }

      if (!config.emailCode && recoveryType === 'recovery' && recoveryToken) {
        return showRecovery(recoveryToken);
      }

      const saved = localStorage.getItem(store);
      if (!config.emailCode && recoveryToken && recoveryType === 'signup' && fragment.get('refresh_token')) {
        save({
          access_token: recoveryToken,
          refresh_token: fragment.get('refresh_token'),
          expires_at: Math.floor(Date.now() / 1000) + Number(fragment.get('expires_in') || 0)
        });
      } else if (saved) {
        try { session = JSON.parse(saved); }
        catch { save(null); }
      }

      if (returned || query.has('plano')) history.replaceState(null, '', location.pathname);
      if (session) {
        await check({ continueToPayment: !returned, refreshPayment: returned });
      } else if (registrationPage && !returned) {
        showSignup();
      } else if (selected || returned) {
        showLogin(returned ? 'Entre na sua conta para verificar o pagamento.' : '');
      }
    } catch (e) {
      notice('Não foi possível iniciar o login: ' + e.message);
    }
  }

  $('auth-form').addEventListener('submit', async e => {
    e.preventDefault();

    if (config?.emailCode) {
      $('auth-submit').disabled = true;
      try {
        await submitEmailCode();
      } catch (error) {
        notice(error.message);
      } finally {
        $('auth-submit').disabled = false;
      }
      return;
    }

    if (registering) {
      $('auth-submit').disabled = true;
      try {
        await register();
      } finally {
        $('auth-submit').disabled = false;
      }
      return;
    }

    $('auth-submit').disabled = true;
    notice('Verificando acesso…');

    try {
      if (!config) {
        throw new Error('Configuração não disponível.');
      }

      const s = await request('token?grant_type=password', {
        method: 'POST',
        body: JSON.stringify({
          email: $('auth-email').value.trim(),
          password: $('auth-password').value
        })
      });

      save({
        ...s,
        expires_at: Math.floor(Date.now() / 1000) + s.expires_in
      });

      await check({ continueToPayment: true });
    } catch (err) {
      notice(err.message);
    } finally {
      $('auth-submit').disabled = false;
    }
  });

  async function register() {
    if (!config) {
      return notice('Configuração indisponível.');
    }

    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;

    if (!email || password.length < 6) {
      return notice(
        'Informe seu e-mail e uma senha de pelo menos 6 caracteres.'
      );
    }

    try {
      const redirect = new URL('/', location.origin);
      if (selected) redirect.searchParams.set('plano', selected);

      const data = await request('signup?redirect_to=' + encodeURIComponent(redirect.href), {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });

      if (data.access_token) {
        save({
          ...data,
          expires_at: Math.floor(Date.now() / 1000) + data.expires_in
        });
        await check({ continueToPayment: true });
      } else {
        notice('Abra sua caixa de entrada e clique no link de confirmação do Radar. Confira também o spam. Seu plano ficará selecionado.');
      }
    } catch (e) {
      notice(e.message);
    }
  }

  $('auth-reset').onclick = async () => {
    if (!config) {
      return notice('Configuração indisponível.');
    }

    const email = $('auth-email').value.trim();

    if (!email) {
      return notice(
        'Digite seu e-mail antes de solicitar a recuperação.'
      );
    }

    try {
      const redirectTo =
        window.location.origin + window.location.pathname;

      await request(
        'recover?redirect_to=' + encodeURIComponent(redirectTo),
        {
          method: 'POST',
          body: JSON.stringify({ email })
        }
      );

      notice(
        'Se esse e-mail estiver cadastrado, ' +
        'você receberá um link de recuperação.'
      );
    } catch (e) {
      notice(e.message);
    }
  };

  $('logout').onclick = () => {
    save(null);
    selectPlan(null);
    showSales();
  };

  $('sales-trial').onclick = () => {
    selectPlan(null);
    if (session) check().catch(error => notice(error.message));
    else goToSignup();
  };
  $('trial-plans').onclick = () => {
    showSales();
    $('plans-title').scrollIntoView();
  };
  $('sales-login').onclick = () => {
    selectPlan(null);
    showLogin('');
    notice('');
    if (session) check().catch(error => notice(error.message));
  };
  $('back-to-plans').onclick = () => {
    selectPlan(null);
    if (registrationPage) return location.assign('/#planos');
    showSales();
    $('plans-title').scrollIntoView();
  };
  document.querySelectorAll('[data-plan]').forEach(button => {
    button.onclick = () => {
      if (config?.provider === 'hotmart') {
        const url = config.checkoutLinks?.[button.dataset.plan];
        if (url) location.assign(url);
        return;
      }
      selectPlan(button.dataset.plan);
      notice('');
      showLogin();
      if (session) check({ continueToPayment: true }).catch(error => notice(error.message));
    };
  });
  $('retry-checkout').onclick = checkout;
  $('switch-account').onclick = () => {
    save(null);
    location.reload();
  };
  $('check-payment').onclick = async () => {
    $('check-payment').disabled = true;
    notice('Consultando o pagamento…');
    try {
      await check({ refreshPayment: true });
    } catch (error) {
      notice(error.message);
    } finally {
      $('check-payment').disabled = false;
    }
  };

  window.radarAuth = { token };
  init();
})();
