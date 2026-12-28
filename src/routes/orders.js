'use strict';
const express = require('express');
const { z } = require('zod');
const db = require('../db');
const config = require('../config');
const s = require('../lib/schemas');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { safeEqual } = require('../lib/ids');
const { validate } = require('../middleware/validate');
const { orderLimiter } = require('../middleware/rateLimit');
const orders = require('../services/orders');
const payments = require('../services/payments');
const invoice = require('../services/invoice');

const router = express.Router();

/** Owner (logged-in customer), admin, or anyone holding the order's secret track token. */
function assertAccess(req, row, token) {
  if (req.admin) return;
  if (req.customer && row.customer_id === Number(req.customer.sub)) return;
  if (token && safeEqual(token, row.track_token)) return;
  throw notFound('Order not found.'); // same response as "missing", so IDs can't be probed
}

function loadOrder(id) {
  const row = orders.getRow(id);
  if (!row) throw notFound('Order not found.');
  return row;
}

const tokenOf = (req) => String((req.body && req.body.token) || req.query.token || '');

router.post('/orders', orderLimiter, validate(s.orderCreate), async (req, res) => {
  const result = await orders.create({
    items: req.valid.items,
    promoCode: req.valid.promo,
    customer: req.valid.customer,
    paymentMethod: req.valid.paymentMethod,
    giftWrap: req.valid.giftWrap,
    customerId: req.customer ? Number(req.customer.sub) : null,
  });
  res.status(201).json({ order: result.order, trackToken: result.trackToken, payment: result.payment });
});

router.get('/orders/:id', (req, res) => {
  const row = loadOrder(req.params.id);
  assertAccess(req, row, tokenOf(req));
  res.json({ order: orders.getDetail(row.id) });
});

// Dev/test only. Real money never goes through this route.
router.post('/orders/:id/mock-pay', async (req, res) => {
  if (!payments.mockAllowed()) throw notFound();
  const row = loadOrder(req.params.id);
  assertAccess(req, row, tokenOf(req));
  const r = await orders.markPaid(row.id, { paymentId: `mockpay_${Date.now()}`, source: req.customer ? 'customer' : 'guest' });
  res.json({ order: r.order, changed: r.changed });
});

router.post('/orders/:id/cancel', async (req, res) => {
  const row = loadOrder(req.params.id);
  assertAccess(req, row, tokenOf(req));
  const order = await orders.cancel(row.id, req.admin ? 'admin' : 'customer');
  res.json({ order });
});

router.post('/orders/:id/returns', validate(s.returnRequest), (req, res) => {
  const row = loadOrder(req.params.id);
  assertAccess(req, row, req.valid.token);
  const ret = orders.requestReturn(row.id, req.valid.reason, req.admin ? 'admin' : 'customer');
  res.status(201).json({ return: ret });
});

router.get('/orders/:id/invoice', (req, res) => {
  const row = loadOrder(req.params.id);
  assertAccess(req, row, tokenOf(req));
  const inv = db.prepare('SELECT * FROM invoices WHERE order_id = ?').get(row.id);
  if (!inv) throw notFound('The invoice is available once payment is confirmed.');
  // Invoice page needs one small inline script (print button). Allow only that.
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:");
  res.type('html').send(invoice.renderHtml(orders.getDetail(row.id), inv.invoice_no, inv.issued_at));
});

// ---- Razorpay ----
const verifySchema = z.object({
  orderId: z.string().min(4),
  razorpay_order_id: z.string().min(4),
  razorpay_payment_id: z.string().min(4),
  razorpay_signature: z.string().min(16),
  token: z.string().optional(),
});

router.post('/payments/razorpay/verify', async (req, res) => {
  if (!payments.isRazorpay()) throw notFound();
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) throw badRequest('Payment details are incomplete.');
  const b = parsed.data;
  const row = loadOrder(b.orderId);
  assertAccess(req, row, b.token);
  if (row.payment_ref !== b.razorpay_order_id) throw badRequest('Payment does not match this order.');
  if (!payments.verifyCheckoutSignature({ orderRef: b.razorpay_order_id, paymentId: b.razorpay_payment_id, signature: b.razorpay_signature })) {
    throw badRequest('Payment verification failed. If money was debited, it will be refunded automatically.');
  }
  const r = await orders.markPaid(row.id, { paymentId: b.razorpay_payment_id, source: 'checkout' });
  res.json({ order: r.order });
});

// Webhook: raw body (signature is computed over the exact bytes). See app.js.
router.post('/payments/webhook', async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!payments.verifyWebhookSignature(raw, req.get('x-razorpay-signature') || '')) {
    return res.status(400).json({ error: 'Invalid signature.' });
  }
  let event;
  try { event = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Invalid payload.' }); }

  if (event.event === 'payment.captured') {
    const p = event.payload?.payment?.entity;
    const row = p?.order_id ? db.prepare('SELECT * FROM orders WHERE payment_ref = ?').get(p.order_id) : null;
    if (row) await orders.markPaid(row.id, { paymentId: p.id, source: 'webhook' });
  }
  res.json({ received: true });
});

module.exports = router;
