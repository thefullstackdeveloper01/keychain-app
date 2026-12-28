'use strict';
const fs = require('fs');
const path = require('path');
const config = require('../config');

let cache = null;

/** Loads data/site.json once. Edit the file and restart to apply changes. */
function load() {
  if (!cache) cache = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'site.json'), 'utf8'));
  return cache;
}

/** Everything the browser may see. Promo codes are deliberately excluded. */
function publicSite() {
  const { promos: _hidden, ...rest } = load();
  return {
    ...rest,
    business: { name: config.business.name, email: config.business.email, phone: config.business.phone },
    shipping: config.shipping,
    fees: config.fees,
    codEnabled: config.cod.enabled,
    codMax: config.cod.max,
    turnstileSiteKey: config.turnstile.siteKey || null,
    paymentProvider: config.payment.provider,
    gstRate: config.gstRate,
  };
}

module.exports = { load, publicSite };
