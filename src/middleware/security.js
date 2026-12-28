'use strict';
const config = require('../config');
const { forbidden } = require('../lib/errors');

/**
 * CSRF defence in depth (on top of SameSite cookies):
 * state-changing requests must not come from another site or a foreign Origin.
 * The payment webhook is server-to-server and is protected by its HMAC signature instead.
 */
function originGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.originalUrl.startsWith('/api/payments/webhook')) return next();
  if (req.get('sec-fetch-site') === 'cross-site') return next(forbidden('Cross-site request blocked.'));
  const origin = req.get('origin');
  if (origin && !config.allowedOrigins.includes(origin)) return next(forbidden('Request origin is not allowed.'));
  next();
}

module.exports = { originGuard };
