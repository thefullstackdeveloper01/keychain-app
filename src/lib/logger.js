'use strict';
const pino = require('pino');
const config = require('../config');

module.exports = pino({
  level: config.logLevel,
  redact: ['req.headers.cookie', 'req.headers.authorization', 'password', '*.password', '*.password_hash', '*.token'],
});
