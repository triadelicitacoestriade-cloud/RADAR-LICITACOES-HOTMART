'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const date = value => value ? new Date(value).toLocaleString('pt-BR') : '—';
  const notice = message => { $('admin-message').textContent = message; };

  async function request(path, options = {}) {
    const response = await fetch('/api/admin' + path, {
      ...options,
      headers: { Authorization: 'Bearer ' + await window.radarAuth.token(), 'Content-Type': 'application/json' },
      cache: 'no-store'
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a operação.');
    return data;
  }

  function render(id, rows, row) {
    const list = $(id);
    list.replaceChildren();
    if (!rows.length) rows = [null];
    for (const value of rows) {
      const item = document.createElement('li');
      if (value) row(item, value);
      else item.textContent = 'Nenhum registro.';
      list.append(item);
    }
  }

  async function save(body) {
    await request('', { method: 'POST', body: JSON.stringify(body) });
    await load();
    notice('Alteração salva.');
  }

  async function load() {
    const email = $('admin-email').value.trim();
    const data = await request(email ? '?email=' + encodeURIComponent(email) : '');
    $('admin-support').value = data.supportMessage;
    render('admin-users', data.users, (item, user) => {
      item.textContent = [user.email, user.confirmado_em ? 'E-mail confirmado' : 'E-mail pendente',
        user.bloqueado ? 'Suspenso' : 'Sem bloqueio administrativo'].join(' · ') + ' ';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = user.bloqueado ? 'Restaurar acesso' : 'Suspender acesso';
      button.onclick = () => {
        if (window.confirm(button.textContent + ' para ' + user.email + '?')) {
          save({ action: user.bloqueado ? 'desbloquear' : 'bloquear', userId: user.id }).catch(error => notice(error.message));
        }
      };
      item.append(button);
    });
    render('admin-events', data.events, (item, event) => {
      item.textContent = [date(event.ocorrido_em), event.tipo, event.resultado, event.email,
        event.oferta, event.transacao, event.assinante, event.pago_ate && 'Pago até ' + date(event.pago_ate)].filter(Boolean).join(' · ');
    });
    render('admin-audit', data.audit, (item, event) => {
      item.textContent = [date(event.ocorrido_em), event.acao, event.usuario].filter(Boolean).join(' · ');
    });
  }

  $('open-admin').onclick = () => {
    $('radar-app').hidden = true;
    $('admin-panel').hidden = false;
    notice('Carregando painel…');
    load().then(() => notice('')).catch(error => notice(error.message));
  };
  $('close-admin').onclick = () => {
    $('admin-panel').hidden = true;
    $('radar-app').hidden = false;
  };
  $('admin-search').onsubmit = event => {
    event.preventDefault();
    load().then(() => notice('')).catch(error => notice(error.message));
  };
  $('admin-settings').onsubmit = event => {
    event.preventDefault();
    save({ action: 'configurar', message: $('admin-support').value }).catch(error => notice(error.message));
  };
})();
