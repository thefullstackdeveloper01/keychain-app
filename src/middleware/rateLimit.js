'use strict';
const rateLimit = require('express-rate-limit');

const make = (max, message) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: message },
  });

module.exports = {
  apiLimiter: make(600, 'Too many requests. Please slow down.'),
  authLimiter: make(30, 'Too many login attempts. Try again in 15 minutes.'),
  writeLimiter: make(40, 'Too many submissions. Please try again later.'),
  orderLimiter: make(60, 'Too many order attempts. Please try again later.'),
};
