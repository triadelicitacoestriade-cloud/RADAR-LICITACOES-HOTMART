'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { withWorkerBindings } = require('../api/_settings');
const { masterRole } = require('../api/_master');

test('o master exige e-mail confirmado e sessão OTP do mesmo usuário', () => {
  const email = 'master@example.invalid';
  const user = { id: 'user-1', email, email_confirmed_at: '2026-01-01' };
  const token = (method, sub = user.id) =>
    'header.' + Buffer.from(JSON.stringify({ sub, amr: [{ method }] })).toString('base64url') + '.signature';
  withWorkerBindings({ RADAR_SUPER_ADMIN_EMAIL: email }, () => {
    assert.equal(masterRole(user, token('otp')), 'SUPER_ADMIN');
    assert.equal(masterRole(user, token('password')), null);
    assert.equal(masterRole(user, token('otp', 'other-id')), null);
    assert.equal(masterRole({ ...user, email_confirmed_at: null }, token('otp')), null);
    assert.equal(masterRole({ ...user, email: 'other@example.invalid' }, token('otp')), null);
  });
  withWorkerBindings({ RADAR_SUPER_ADMIN_EMAIL: 'replacement@example.invalid' }, () => {
    assert.equal(masterRole(user, token('otp')), null);
  });
});
