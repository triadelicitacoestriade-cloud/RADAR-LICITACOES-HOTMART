'use strict';

const { setting } = require('./_settings');

function hasEmailCodeSession(user, validatedToken) {
  if (!user.email || !user.email_confirmed_at) return false;

  // Call only after Supabase Auth has validated this exact bearer token.
  try {
    const payload = JSON.parse(Buffer.from(validatedToken.split('.')[1], 'base64url').toString('utf8'));
    return payload.sub === user.id && Array.isArray(payload.amr) &&
      payload.amr.some(entry => entry.method === 'otp');
  } catch {
    return false;
  }
}

function masterRole(user, validatedToken) {
  const master = String(setting('RADAR_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  return master && user.email?.toLowerCase() === master && hasEmailCodeSession(user, validatedToken)
    ? 'SUPER_ADMIN' : null;
}

module.exports = { masterRole, hasEmailCodeSession };
