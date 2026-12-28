'use strict';
const config = require('../config');
const logger = require('../lib/logger');

/**
 * Cloudflare Turnstile verification. If no secret is configured, the check is skipped
 * (development), and a warning is logged in production.
 */
async function verify(token, ip) {
  if (!config.turnstile.secret) {
    if (config.isProd) logger.warn('TURNSTILE_SECRET not set: bot protection is disabled');
    return true;
  }
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret: config.turnstile.secret, response: token, remoteip: ip || '' });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const data = await res.json();
    return Boolean(data.success);
  } catch (err) {
    logger.error({ err }, 'turnstile verify failed');
    return false;
  }
}

module.exports = { verify };
