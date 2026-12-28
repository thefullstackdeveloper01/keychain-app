'use strict';
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fs = require('fs');

// Isolated environment BEFORE the app/config is loaded.
const dbFile = path.join(os.tmpdir(), `carryco-test-${process.pid}-${Date.now()}.db`);
Object.assign(process.env, {
  NODE_ENV: 'test',
  DB_PATH: dbFile,
  PAYMENT_PROVIDER: 'mock',
  ADMIN_EMAIL: 'admin@test.local',
  ADMIN_PASSWORD: 'test-admin-pass',
  UPLOAD_DIR: path.join(os.tmpdir(), `carryco-test-uploads-${process.pid}`),
  LOG_LEVEL: 'silent',
});

const request = require('supertest');
const { createApp } = require('../src/app');
const db = require('../src/db');
const orders = require('../src/services/orders');

const app = createApp();
const customer = {
  name: 'Test Buyer', email: 'buyer@test.local', phone: '+91 98765 43210',
  address1: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001',
};

after(() => {
  db.close();
  for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
});

describe('catalogue & public API', () => {
  test('health check', async () => {
    const r = await request(app).get('/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });

  test('lists active products with colour-level stock', async () => {
    const r = await request(app).get('/api/products');
    assert.equal(r.status, 200);
    assert.ok(r.body.count >= 8);
    const p = r.body.products[0];
    assert.ok(p.colors.length >= 1);
    assert.equal(typeof p.stock, 'number');
  });

  test('filters by category and search', async () => {
    const byCat = await request(app).get('/api/products?category=Leather');
    assert.ok(byCat.body.products.every((p) => p.category === 'Leather'));
    const bySearch = await request(app).get('/api/products?search=nfc');
    assert.equal(bySearch.body.count, 1);
  });

  test('unknown product returns 404 JSON', async () => {
    const r = await request(app).get('/api/products/does-not-exist');
    assert.equal(r.status, 404);
    assert.ok(r.body.error);
  });

  test('promo check is case-insensitive and hides inactive codes', async () => {
    const r = await request(app).get('/api/promos/check?code=gen10');
    assert.equal(r.body.valid, true);
    assert.equal(r.body.percent, 10);
    const bad = await request(app).get('/api/promos/check?code=NOPE');
    assert.equal(bad.body.valid, false);
  });

  test('serves generated keychain artwork as SVG', async () => {
    const r = await request(app).get('/media/kc-001/1');
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /image\/svg\+xml/);
  });

  test('robots.txt and sitemap.xml', async () => {
    const robots = await request(app).get('/robots.txt');
    assert.match(robots.text, /Disallow: \/admin/);
    const map = await request(app).get('/sitemap.xml');
    assert.match(map.text, /\/product\/kc-001/);
  });

  test('contact form validates and stores the message', async () => {
    const bad = await request(app).post('/api/contact').send({ name: 'A', email: 'nope', message: 'hi' });
    assert.equal(bad.status, 400);
    const ok = await request(app).post('/api/contact').send({
      name: 'Riya Shah', email: 'riya@test.local', topic: 'Wholesale', message: 'We want to stock your keychains.',
    });
    assert.equal(ok.status, 201);
    assert.ok(ok.body.id);
  });

  test('newsletter always answers the same way (no enumeration)', async () => {
    const r = await request(app).post('/api/newsletter').send({ email: 'fan@test.local' });
    assert.equal(r.status, 201);
  });
});

describe('checkout, payments & fulfilment', () => {
  let orderId;
  let token;
  let colour;

  test('creates an order, reserves stock and applies promo + free shipping', async () => {
    const product = (await request(app).get('/api/products/kc-008')).body;
    colour = product.colors[0];
    const r = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-008', color: colour.name, qty: 2 }],
      promo: 'GEN10',
      customer,
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.order.status, 'pending_payment');
    assert.equal(r.body.payment.provider, 'mock');
    // 2 × ₹749 = ₹1498; 10% off = ₹150; ₹1348 ≥ ₹999 so shipping is free.
    assert.equal(r.body.order.subtotal, 1498);
    assert.equal(r.body.order.discount, 150);
    assert.equal(r.body.order.shipping, 0);
    assert.equal(r.body.order.total, 1348);
    assert.ok(r.body.order.gst > 0);
    orderId = r.body.order.id;
    token = r.body.trackToken;

    const after = (await request(app).get('/api/products/kc-008')).body;
    const now = after.colors.find((c) => c.name === colour.name).stock;
    assert.equal(now, colour.stock - 2);
  });

  test('rejects quantity above stock with 409', async () => {
    const r = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-001', color: 'Graphite', qty: 10 }], customer,
    });
    assert.equal(r.status, 409);
  });

  test('rejects invalid address with 400 and a readable message', async () => {
    const r = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-001', color: 'Graphite', qty: 1 }],
      customer: { ...customer, pincode: '12' },
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /pincode/i);
  });

  test('order details require the track token (or an owner/admin)', async () => {
    assert.equal((await request(app).get(`/api/orders/${orderId}`)).status, 404);
    assert.equal((await request(app).get(`/api/orders/${orderId}?token=wrong`)).status, 404);
    assert.equal((await request(app).get(`/api/orders/${orderId}?token=${token}`)).status, 200);
  });

  test('mock payment marks the order paid and issues a GST invoice number', async () => {
    const r = await request(app).post(`/api/orders/${orderId}/mock-pay`).send({ token });
    assert.equal(r.status, 200);
    assert.equal(r.body.order.status, 'paid');
    assert.equal(r.body.order.paymentStatus, 'captured');
    assert.match(r.body.order.invoiceNo, /^CCI\/\d{4}-\d{2}\/\d{5}$/);
  });

  test('payment confirmation is idempotent', async () => {
    const first = (await request(app).get(`/api/orders/${orderId}?token=${token}`)).body.order.invoiceNo;
    const again = await request(app).post(`/api/orders/${orderId}/mock-pay`).send({ token });
    assert.equal(again.status, 200);
    assert.equal(again.body.changed, false);
    assert.equal(again.body.order.invoiceNo, first);
  });

  test('public tracking works with order ID + email and hides the address', async () => {
    const r = await request(app).get(`/api/track?orderId=${orderId}&email=BUYER@test.local`);
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'paid');
    assert.equal(r.body.address, undefined);
    assert.equal((await request(app).get(`/api/track?orderId=${orderId}&email=x@y.com`)).status, 404);
  });

  test('printable invoice is served with the token', async () => {
    const r = await request(app).get(`/api/orders/${orderId}/invoice?token=${token}`);
    assert.equal(r.status, 200);
    assert.match(r.text, /Tax Invoice/);
    assert.equal((await request(app).get(`/api/orders/${orderId}/invoice`)).status, 404);
  });

  test('releasing an unpaid order restores stock (abandoned checkout)', async () => {
    const before = (await request(app).get('/api/products/kc-006')).body;
    const c = before.colors[0];
    const r = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-006', color: c.name, qty: 1 }], customer,
    });
    assert.equal(r.status, 201);
    assert.equal(orders.release(r.body.order.id, 'test_abandon'), true);
    const after = (await request(app).get('/api/products/kc-006')).body;
    assert.equal(after.colors.find((x) => x.name === c.name).stock, c.stock);
  });
});

describe('customer accounts', () => {
  const agent = request.agent(app);

  test('account routes require login', async () => {
    assert.equal((await request(app).get('/api/account/orders')).status, 401);
  });

  test('register, session, and order history linked to the account', async () => {
    const reg = await agent.post('/api/auth/register').send({
      name: 'Asha Patel', email: 'asha@test.local', password: 'supersecret1',
    });
    assert.equal(reg.status, 201);
    const me = await agent.get('/api/auth/me');
    assert.equal(me.body.customer.email, 'asha@test.local');

    const order = await agent.post('/api/orders').send({
      items: [{ id: 'kc-005', color: 'Olive', qty: 1 }],
      customer: { ...customer, email: 'asha@test.local', name: 'Asha Patel' },
    });
    assert.equal(order.status, 201);
    const history = await agent.get('/api/account/orders');
    assert.equal(history.body.orders.length, 1);
  });

  test('duplicate registration is rejected and wrong password is 401', async () => {
    const dup = await request(app).post('/api/auth/register').send({
      name: 'Asha', email: 'asha@test.local', password: 'supersecret1',
    });
    assert.equal(dup.status, 409);
    const bad = await request(app).post('/api/auth/login').send({ email: 'asha@test.local', password: 'wrong-pass-1' });
    assert.equal(bad.status, 401);
  });
});

describe('admin console', () => {
  const agent = request.agent(app);
  let paidOrderId;
  let paidToken;

  test('admin routes are protected', async () => {
    assert.equal((await request(app).get('/api/admin/stats')).status, 401);
  });

  test('wrong admin password is rejected', async () => {
    const r = await request(app).post('/api/admin/login').send({ email: 'admin@test.local', password: 'nope-nope' });
    assert.equal(r.status, 401);
  });

  test('admin login unlocks stats', async () => {
    const login = await agent.post('/api/admin/login').send({ email: 'admin@test.local', password: 'test-admin-pass' });
    assert.equal(login.status, 200);
    const stats = await agent.get('/api/admin/stats');
    assert.equal(stats.status, 200);
    assert.ok(stats.body.revenue >= 1348);
    assert.ok(Array.isArray(stats.body.lowStock));
  });

  test('order lifecycle enforces transitions and records tracking', async () => {
    const created = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-002', color: 'Cognac', qty: 1 }], customer: { ...customer, email: 'ship@test.local' },
    });
    paidOrderId = created.body.order.id;
    paidToken = created.body.trackToken;
    await request(app).post(`/api/orders/${paidOrderId}/mock-pay`).send({ token: paidToken });

    const skip = await agent.patch(`/api/admin/orders/${paidOrderId}`).send({ status: 'delivered' });
    assert.equal(skip.status, 409);

    const packed = await agent.patch(`/api/admin/orders/${paidOrderId}`).send({ status: 'packed' });
    assert.equal(packed.status, 200);
    const shipped = await agent.patch(`/api/admin/orders/${paidOrderId}`).send({
      status: 'shipped', trackingNumber: 'DL123456', courier: 'Delhivery',
    });
    assert.equal(shipped.body.order.trackingNumber, 'DL123456');
    await agent.patch(`/api/admin/orders/${paidOrderId}`).send({ status: 'delivered' });
  });

  test('customer can request a return once delivered', async () => {
    const r = await request(app).post(`/api/orders/${paidOrderId}/returns`).send({
      token: paidToken, reason: 'Wrong colour arrived',
    });
    assert.equal(r.status, 201);
    const again = await request(app).post(`/api/orders/${paidOrderId}/returns`).send({
      token: paidToken, reason: 'Wrong colour arrived',
    });
    assert.equal(again.status, 409);
  });

  test('product create validates colour hex and then publishes', async () => {
    const bad = await agent.post('/api/admin/products').send({
      name: 'Test Charm', category: 'Enamel & Art', price: 500, description: 'x',
      variants: [{ colorName: 'Red', colorHex: 'red', stock: 5 }],
    });
    assert.equal(bad.status, 400);

    const ok = await agent.post('/api/admin/products').send({
      id: 'kc-test-01', name: 'Test Charm', category: 'Enamel & Art', price: 500,
      tagline: 'A test piece', description: 'Dummy description for tests.',
      variants: [{ colorName: 'Red', colorHex: '#FF0000', stock: 5 }],
      highlights: ['One', 'Two'], images: [],
    });
    assert.equal(ok.status, 201);
    assert.equal((await request(app).get('/api/products/kc-test-01')).status, 200);
  });

  test('admin sees contact messages and can close them', async () => {
    const list = await agent.get('/api/admin/messages');
    assert.ok(list.body.messages.length >= 1);
    const id = list.body.messages[0].id;
    const r = await agent.patch(`/api/admin/messages/${id}`).send({ status: 'closed' });
    assert.equal(r.status, 200);
  });

  test('promo codes can be created and used at checkout', async () => {
    const created = await agent.post('/api/admin/promos').send({ code: 'LAUNCH50', percent: 50, label: '50% launch offer' });
    assert.equal(created.status, 201);
    const check = await request(app).get('/api/promos/check?code=LAUNCH50');
    assert.equal(check.body.valid, true);
  });

  test('audit log records admin actions', async () => {
    const r = await agent.get('/api/admin/audit');
    assert.ok(r.body.entries.some((e) => e.action === 'order.shipped'));
  });
});
