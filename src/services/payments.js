'use strict';
const crypto = require('crypto');
const config = require('../config');
const { HttpError } = require('../lib/errors');
const { safeEqual } = require('../lib/ids');
const logger = require('../lib/logger');

const isRazorpay = () => config.payment.provider === 'razorpay';
const mockAllowed = () => !isRazorpay() && !config.isProd;
const authHeader = () =>
  `Basic ${Buffer.from(`${config.payment.razorpayKeyId}:${config.payment.razorpayKeySecret}`).toString('base64')}`;

async function razorpay(method, route, body) {
  const res = await fetch(`https://api.razorpay.com/v1${route}`, {
    method,
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    logger.error({ status: res.status, route }, 'razorpay request failed');
    throw new HttpError(502, 'Payment provider is unavailable. Please try again in a moment.');
  }
  return res.json();
}

/** Creates the provider-side payment for an order. Mock is for development/tests only. */
async function createIntent(order) {
  if (!isRazorpay()) {
    return { provider: 'mock', ref: `mock_${order.id}`, amount: order.total * 100, currency: 'INR', keyId: null };
  }
  const data = await razorpay('POST', '/orders', {
    amount: order.total * 100, currency: 'INR', receipt: order.id, notes: { orderId: order.id },
  });
  return { provider: 'razorpay', ref: data.id, amount: data.amount, currency: data.currency, keyId: config.payment.razorpayKeyId };
}

const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

function verifyCheckoutSignature({ orderRef, paymentId, signature }) {
  if (!config.payment.razorpayKeySecret) return false;
  return safeEqual(hmac(config.payment.razorpayKeySecret, `${orderRef}|${paymentId}`), signature);
}

function verifyWebhookSignature(rawBody, signature) {
  if (!config.payment.razorpayWebhookSecret) return false;
  return safeEqual(hmac(config.payment.razorpayWebhookSecret, rawBody), signature);
}

/** Full refund of a captured payment. Amount is in whole rupees. */
async function refund({ paymentId, amount }) {
  if (!isRazorpay()) return { id: `mockrfnd_${paymentId}` };
  const data = await razorpay('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, {
    amount: amount * 100, speed: 'normal', notes: { reason: 'order_refund' },
  });
  return { id: data.id };
}

module.exports = { createIntent, verifyCheckoutSignature, verifyWebhookSignature, refund, isRazorpay, mockAllowed };
