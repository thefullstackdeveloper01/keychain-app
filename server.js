'use strict';
const config = require('./src/config');
const logger = require('./src/lib/logger');
const db = require('./src/db'); // runs migrations + seed before anything uses the DB
const orders = require('./src/services/orders');
const { createApp } = require('./src/app');

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info({ url: config.siteUrl, env: config.nodeEnv, payments: config.payment.provider }, 'Carry Co. is live');
});

// Free up stock from orders that were never paid.
const sweeper = setInterval(() => {
  const released = orders.releaseExpired();
  if (released) logger.info({ released }, 'released expired reservations');
}, 5 * 60 * 1000);
sweeper.unref();

function shutdown(signal) {
  logger.info({ signal }, 'shutting down');
  clearInterval(sweeper);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
