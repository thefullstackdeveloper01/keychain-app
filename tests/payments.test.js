'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const fs = require('fs');

const dbFile = path.join(os.tmpdir(), `carryco-pay-test-${process.pid}-${Date.now()}.db`);
Object.assign(process.env, {
  NODE_ENV: 'test',
  DB_PATH: dbFile,
  PAYMENT_PROVIDER: 'razorpay',
  RAZORPAY_KEY_ID: 'rzp_test_123',
  RAZORPAY_KEY_SECRET: 'checkout-secret-xyz',
  RAZORPAY_WEBHOOK_SECRET: 'webhook-secret-abc',
  ADMIN_EMAIL: 'admin@test.local',
  ADMIN_PASSWORD: 'test-admin-pass',
  LOG_LEVEL: 'silent',
  UPLOAD_DIR: path.join(os.tmpdir(), `carryco-pay-uploads-${process.pid}`),
});

const request = require('supertest');
const { createApp } = require('../src/app');
const db = require('../src/db');
const payments = require('../src/services/payments');

const app = createApp();
after(() => {
  db.close();
  for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
});

const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

test('checkout signature: accepts the genuine HMAC, rejects tampering', () => {
  const sig = hmac('checkout-secret-xyz', 'order_abc|pay_123');
  assert.equal(payments.verifyCheckoutSignature({ orderRef: 'order_abc', paymentId: 'pay_123', signature: sig }), true);
  assert.equal(payments.verifyCheckoutSignature({ orderRef: 'order_abc', paymentId: 'pay_999', signature: sig }), false);
  assert.equal(payments.verifyCheckoutSignature({ orderRef: 'order_abc', paymentId: 'pay_123', signature: '' }), false);
});

test('webhook: rejects bad signature, marks paid on good signature, idempotent on redelivery', async () => {
  db.prepare(`INSERT INTO orders (id, status, email, name, phone, address1, city, state, pincode,
      subtotal, total, payment_provider, payment_ref, payment_status, track_token)
    VALUES ('CCHOOK1', 'pending_payment', 'hook@test.local', 'Hook Buyer', '+91 98765 43210', '1 Test Street',
      'Pune', 'Maharashtra', '411001', 749, 749, 'razorpay', 'order_rzp_hook1', 'unpaid', 'tok-hook-1')`).run();

  const body = JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_hook_1', order_id: 'order_rzp_hook1', status: 'captured' } } },
  });

  const bad = await request(app).post('/api/payments/webhook')
    .set('Content-Type', 'application/json').set('x-razorpay-signature', 'forged').send(body);
  assert.equal(bad.status, 400);
  assert.equal(db.prepare("SELECT status FROM orders WHERE id = 'CCHOOK1'").get().status, 'pending_payment');

  const sig = hmac('webhook-secret-abc', body);
  const good = await request(app).post('/api/payments/webhook')
    .set('Content-Type', 'application/json').set('x-razorpay-signature', sig).send(body);
  assert.equal(good.status, 200);
  const row = db.prepare("SELECT status, payment_id FROM orders WHERE id = 'CCHOOK1'").get();
  assert.equal(row.status, 'paid');
  assert.equal(row.payment_id, 'pay_hook_1');

  const again = await request(app).post('/api/payments/webhook')
    .set('Content-Type', 'application/json').set('x-razorpay-signature', sig).send(body);
  assert.equal(again.status, 200);
  const invoices = db.prepare("SELECT COUNT(*) AS n FROM invoices WHERE order_id = 'CCHOOK1'").get().n;
  assert.equal(invoices, 1, 'invoice must be issued exactly once');
});

test('mock payments are unavailable on the razorpay provider', async () => {
  const r = await request(app).post('/api/orders/CCHOOK1/mock-pay').send({ token: 'tok-hook-1' });
  assert.equal(r.status, 404);
});

test('razorpay verify endpoint rejects a bad signature', async () => {
  const r = await request(app).post('/api/payments/razorpay/verify').send({
    orderId: 'CCHOOK1', token: 'tok-hook-1',
    razorpay_order_id: 'order_rzp_hook1', razorpay_payment_id: 'pay_x', razorpay_signature: 'nope-nope-nope-nope',
  });
  assert.equal(r.status, 400);
});
