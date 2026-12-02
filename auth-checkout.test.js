'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../auth.js'), 'utf8');
const checkoutUrl = 'https://www.mercadopago.com.br/subscriptions/checkout?id=test';
const storageKey = 'radar-triade-plano';

async function openPage({ url = 'https://radar.invalid/', storage = new Map(), confirmEmail = false, emailCode = false } = {}) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      addEventListener(event, listener) { this[event] = listener; }
    });
    return elements.get(id);
  };
  const buttons = ['mensal', 'trimestral', 'anual'].map(plan => ({ dataset: { plan } }));
  const requests = [];
  const redirects = [];
  const location = new URL(url);
  location.assign = target => redirects.push(target);
  const session = { access_token: 'test-user', expires_in: 3600 };
  runInNewContext(source, {
    URL, URLSearchParams, location, history: { replaceState() {} },
    window: { location },
    document: { getElementById: element, querySelectorAll: () => buttons },
    localStorage: {
      getItem: id => storage.get(id),
      setItem: (id, value) => storage.set(id, value),
      removeItem: id => storage.delete(id)
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (url === '/api/config') {
        return Response.json({ url: 'https://supabase.invalid', publishableKey: 'test-key', emailCode });
      }
      if (url.includes('/token?grant_type=password')) return Response.json(session);
      if (url.endsWith('/otp')) return Response.json({});
      if (url.endsWith('/verify')) {
        return JSON.parse(options.body).token === '123456'
          ? Response.json(session)
          : Response.json({ message: 'Código inválido.' }, { status: 400 });
      }
      if (url.includes('/signup?')) return Response.json(confirmEmail ? {} : session);
      if (url === '/api/access') return Response.json({ allowed: false }, { status: 403 });
      if (url === '/api/mercadopago-assinar') return Response.json({ checkoutUrl });
      throw new Error('Requisição inesperada: ' + url);
    }
  });
  await new Promise(setImmediate);
  element('auth-email').value = 'test@example.invalid';
  element('auth-password').value = 'test-password';
  return { element, buttons, requests, redirects };
}

function checkoutPlan(page) {
  const request = page.requests.find(entry => entry.url === '/api/mercadopago-assinar');
  return JSON.parse(request.options.body).plano;
}

test('a seleção trimestral é retomada no login depois de recarregar', async () => {
  const storage = new Map();
  const initial = await openPage({ storage });
  initial.buttons[1].onclick();
  assert.equal(initial.element('auth-panel').hidden, false);
  assert.equal(storage.get(storageKey), 'trimestral');

  const resumed = await openPage({ storage });
  await resumed.element('auth-form').submit({ preventDefault() {} });
  assert.equal(checkoutPlan(resumed), 'trimestral');
  assert.deepEqual(resumed.redirects, [checkoutUrl]);
  assert.equal(storage.has(storageKey), false);
});

test('o link de confirmação de e-mail leva o plano a outro navegador', async () => {
  const initial = await openPage({ confirmEmail: true });
  initial.buttons[2].onclick();
  initial.element('auth-signup').onclick();
  assert.deepEqual(initial.redirects, ['https://radar.invalid/cadastro?plano=anual']);
  const registration = await openPage({ url: initial.redirects[0], confirmEmail: true });
  assert.equal(registration.element('auth-title').textContent, 'Crie sua conta no Radar');
  await registration.element('auth-form').submit({ preventDefault() {} });
  assert.deepEqual(registration.redirects, []);
  const signup = registration.requests.find(x => x.url.includes('/signup?'));
  const redirect = new URL(signup.url).searchParams.get('redirect_to');
  assert.equal(new URL(redirect).searchParams.get('plano'), 'anual');

  const confirmed = await openPage({
    url: redirect + '#type=signup&access_token=user&refresh_token=refresh&expires_in=3600'
  });
  assert.equal(checkoutPlan(confirmed), 'anual');
  assert.deepEqual(confirmed.redirects, [checkoutUrl]);
});


test('login por código só consulta o acesso após verificação bem-sucedida', async () => {
  const page = await openPage({ url: 'https://radar.invalid/cadastro', emailCode: true });
  const submit = () => page.element('auth-form').submit({ preventDefault() {} });
  assert.equal(page.element('auth-submit').textContent, 'Enviar código');
  await submit();
  assert.equal(page.element('auth-submit').textContent, 'Confirmar código');
  assert.ok(page.requests.some(entry => entry.url.endsWith('/otp')));
  assert.ok(!page.requests.some(entry => entry.url === '/api/access'));
  page.element('auth-code').value = '111111';
  await submit();
  assert.equal(page.element('auth-message').textContent, 'Código inválido.');
  assert.ok(!page.requests.some(entry => entry.url === '/api/access'));
  page.element('auth-code').value = '123456';
  await submit();
  assert.ok(page.requests.some(entry => entry.url === '/api/access'));
  assert.ok(!page.requests.some(entry => entry.url.includes('grant_type=password')));
});