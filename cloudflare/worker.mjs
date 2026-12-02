import settings from '../api/_settings.js';
import access from '../api/access.js';
import config from '../api/config.js';
import checkout from '../api/mercadopago-assinar.js';
import createPlan from '../api/mercadopago-criar-plano.js';
import plan from '../api/mercadopago-plano.js';
import webhook from '../api/mercadopago-webhook.js';
import pncp from '../api/pncp.js';
import admin from '../api/admin.js';
import hotmartWebhook from '../api/hotmart-webhook.js';

const routes = new Map([
  ['/api/access', access],
  ['/api/config', config],
  ['/api/mercadopago-assinar', checkout],
  ['/api/mercadopago-criar-plano', createPlan],
  ['/api/mercadopago-plano', plan],
  ['/api/mercadopago-webhook', webhook],
  ['/api/hotmart-webhook', hotmartWebhook],
  ['/api/admin', admin],
  ['/api/pncp', pncp]
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (env.RADAR_CHECKOUT_PROVIDER === 'hotmart' && url.pathname.startsWith('/api/mercadopago-')) {
      return new Response(null, { status: 404 });
    }
    const handler = routes.get(url.pathname);
    if (!handler) {
      return url.pathname.startsWith('/api/')
        ? new Response(null, { status: 404 })
        : env.ASSETS.fetch(request);
    }

    let body;
    if (request.headers.get('content-type')?.includes('application/json')) {
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: 'JSON inválido.' }, { status: 400 });
      }
    }

    const headers = new Headers({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    });
    let status = 200;
    const response = {
      setHeader(name, value) { headers.set(name, value); },
      status(code) { status = code; return this; },
      json(data) { return Response.json(data, { status, headers }); }
    };
    return settings.withWorkerBindings(env, () => handler({
      method: request.method,
      url: url.pathname + url.search,
      headers: Object.fromEntries(request.headers),
      query: Object.fromEntries(url.searchParams),
      body
    }, response));
  }
};
