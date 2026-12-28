'use strict';
const crypto = require('crypto');

const newToken = () => crypto.randomBytes(24).toString('hex');
const newOrderId = () =>
  `CC${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
const newId = (prefix) => `${prefix}-${crypto.randomBytes(3).toString('hex')}`;

/** Constant-time string comparison (never true for empty values). */
function safeEqual(a, b) {
  if (!a || !b) return false;
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

module.exports = { newToken, newOrderId, newId, safeEqual };
