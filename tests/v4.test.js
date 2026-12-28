'use strict';
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const dbFile = path.join(os.tmpdir(), `carryco-v4-${process.pid}-${Date.now()}.db`);
Object.assign(process.env, {
  NODE_ENV: 'test', DB_PATH: dbFile, PAYMENT_PROVIDER: 'mock',
  ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'test-admin-pass', LOG_LEVEL: 'silent',
  UPLOAD_DIR: path.join(os.tmpdir(), `carryco-v4-uploads-${process.pid}`),
});

const request = require('supertest');
const { createApp } = require('../src/app');
const db = require('../src/db');

const app = createApp();
after(() => {
  db.close();
  for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
});

const buyer = {
  name: 'Ravi Kumar', email: 'ravi@test.local', phone: '+91 98765 43210',
  address1: '4 Lake View Road', city: 'Pune', state: 'Maharashtra', pincode: '411001',
};

describe('SEO: server-rendered pages', () => {
  test('home is crawlable HTML with title, canonical, OG and organization data', async () => {
    const r = await request(app).get('/');
    assert.equal(r.status, 200);
    assert.match(r.text, /<title>Titanium &amp; Leather Keychains \| Carry Co\.<\/title>/);
    assert.match(r.text, /<link rel="canonical" href="http:\/\/localhost:3000\/">/);
    assert.match(r.text, /property="og:image"/);
    assert.match(r.text, /<h1>Everyday carry, engineered to last\.<\/h1>/);
    assert.match(r.text, /"@type":"Organization"/);
    assert.match(r.text, /"@type":"SearchAction"/);
    assert.match(r.text, /"sameAs":\["https:\/\/www\.instagram\.com/);
    assert.match(r.text, /href="https:\/\/www\.instagram\.com\/carryco\.in"/, 'social links rendered in footer');
  });

  test('product page: Product + Offer + policies + breadcrumb, no fake aggregateRating without reviews', async () => {
    const r = await request(app).get('/product/kc-001');
    assert.equal(r.status, 200);
    assert.match(r.text, /<h1>Aerospace Titanium Carabiner<\/h1>/);
    const ld = JSON.parse(r.text.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"Product".*?)<\/script>/)[1]);
    assert.equal(ld['@type'], 'Product');
    assert.equal(ld.offers.priceCurrency, 'INR');
    assert.equal(ld.offers.price, 2499);
    assert.ok(ld.offers.hasMerchantReturnPolicy);
    assert.ok(ld.offers.shippingDetails);
    assert.equal(ld.aggregateRating, undefined, 'no rating claims without real reviews');
    assert.match(r.text, /"@type":"BreadcrumbList"/);
  });

  test('unknown pages return a real 404 with noindex (no soft-404)', async () => {
    const r = await request(app).get('/this-does-not-exist');
    assert.equal(r.status, 404);
    assert.match(r.text, /noindex,nofollow/);
    assert.equal((await request(app).get('/product/nope-nope')).status, 404);
  });

  test('private pages are noindex; search results are noindex, category pages canonicalise to themselves', async () => {
    const acc = await request(app).get('/account');
    assert.match(acc.text, /noindex,nofollow/);
    const search = await request(app).get('/shop?q=nfc');
    assert.match(search.text, /noindex,follow/);
    const cat = await request(app).get('/shop?cat=Leather');
    assert.match(cat.text, /<link rel="canonical" href="http:\/\/localhost:3000\/shop\?cat=Leather">/);
  });

  test('contact page carries FAQPage structured data', async () => {
    const r = await request(app).get('/contact');
    assert.match(r.text, /"@type":"FAQPage"/);
  });

  test('legal pages are indexable and rendered from site content', async () => {
    const r = await request(app).get('/privacy');
    assert.equal(r.status, 200);
    assert.match(r.text, /<h1>Privacy policy<\/h1>/);
    assert.doesNotMatch(r.text, /noindex/);
  });

  test('sitemap lists products with image entries and excludes private pages', async () => {
    const r = await request(app).get('/sitemap.xml');
    assert.match(r.headers['content-type'], /xml/);
    assert.match(r.text, /xmlns:image=/);
    assert.match(r.text, /<loc>http:\/\/localhost:3000\/product\/kc-008<\/loc>/);
    assert.match(r.text, /<image:loc>http:\/\/localhost:3000\/media\/kc-008\/1<\/image:loc>/);
    assert.doesNotMatch(r.text, /\/account|\/checkout|\/track/);
  });

  test('robots.txt blocks private areas and points to the sitemap; llms.txt lists products', async () => {
    const robots = await request(app).get('/robots.txt');
    assert.match(robots.text, /Disallow: \/checkout/);
    assert.match(robots.text, /Sitemap: http:\/\/localhost:3000\/sitemap\.xml/);
    const llms = await request(app).get('/llms.txt');
    assert.match(llms.text, /^# Carry Co\./);
    assert.match(llms.text, /Aerospace Titanium Carabiner/);
  });

  test('security.txt, manifest and service worker are served', async () => {
    assert.equal((await request(app).get('/.well-known/security.txt')).status, 200);
    const m = await request(app).get('/manifest.webmanifest');
    assert.equal(m.status, 200);
    assert.equal(JSON.parse(m.text).display, 'standalone');
    assert.equal((await request(app).get('/sw.js')).status, 200);
    assert.equal((await request(app).get('/icons/icon-512.png')).status, 200);
  });
});

describe('security headers & CSRF defence', () => {
  test('hardened response headers are present', async () => {
    const r = await request(app).get('/');
    assert.match(r.headers['strict-transport-security'], /max-age=63072000/);
    assert.match(r.headers['cross-origin-opener-policy'], /same-origin/);
    assert.match(r.headers['permissions-policy'], /geolocation=\(\)/);
    assert.match(r.headers['content-security-policy'], /worker-src 'self'/);
    assert.equal(r.headers['x-powered-by'], undefined);
  });

  test('state-changing API requests from a foreign origin are refused', async () => {
    const evil = await request(app).post('/api/contact').set('Origin', 'https://evil.example')
      .send({ name: 'Eve', email: 'eve@test.local', message: 'please click here now' });
    assert.equal(evil.status, 403);
    const crossSite = await request(app).post('/api/contact').set('Sec-Fetch-Site', 'cross-site')
      .send({ name: 'Eve', email: 'eve@test.local', message: 'please click here now' });
    assert.equal(crossSite.status, 403);
    const ok = await request(app).post('/api/contact').set('Origin', 'http://localhost:3000')
      .send({ name: 'Ravi Kumar', email: 'ravi@test.local', message: 'Hello from the same origin.' });
    assert.equal(ok.status, 201);
  });

  test('public site config never leaks promo codes and exposes fees + socials', async () => {
    const r = await request(app).get('/api/site');
    assert.equal(r.body.promos, undefined);
    assert.ok(r.body.social.length >= 4);
    assert.equal(r.body.fees.cod, 49);
    assert.equal(r.body.codEnabled, true);
  });
});

describe('payments: cash on delivery, gift wrap, refunds', () => {
  let codOrder;
  test('COD order is confirmed on placement, fees applied, invoice issued', async () => {
    const product = (await request(app).get('/api/products/kc-004')).body;
    const r = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-004', color: product.colors[0].name, qty: 1 }],
      customer: buyer, paymentMethod: 'cod', giftWrap: true,
    });
    assert.equal(r.status, 201);
    codOrder = r.body.order;
    assert.equal(r.body.payment.provider, 'cod');
    assert.equal(codOrder.status, 'paid');
    assert.equal(codOrder.paymentStatus, 'cod_pending');
    assert.equal(codOrder.fees, 98); // gift wrap 49 + COD 49
    assert.equal(codOrder.total, codOrder.subtotal - codOrder.discount + codOrder.shipping + codOrder.fees);
    assert.match(codOrder.invoiceNo, /^CCI\//);
  });

  test('COD is refused above the limit', async () => {
    const r = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-003', color: 'Champagne', qty: 2 }], customer: buyer, paymentMethod: 'cod',
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /up to/);
  });

  test('delivering a COD order records cash collection', async () => {
    const admin = request.agent(app);
    await admin.post('/api/admin/login').send({ email: 'admin@test.local', password: 'test-admin-pass' });
    await admin.patch(`/api/admin/orders/${codOrder.id}`).send({ status: 'packed' });
    await admin.patch(`/api/admin/orders/${codOrder.id}`).send({ status: 'shipped', trackingNumber: 'XB999', courier: 'Delhivery' });
    const done = await admin.patch(`/api/admin/orders/${codOrder.id}`).send({ status: 'delivered' });
    assert.equal(done.body.order.paymentStatus, 'captured');
    assert.ok(done.body.order.codCollectedAt);
  });

  test('cancelling a paid online order refunds it and restores stock', async () => {
    const before = (await request(app).get('/api/products/kc-003')).body;
    const color = before.colors[0];
    const created = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-003', color: color.name, qty: 1 }], customer: buyer,
    });
    const id = created.body.order.id; const token = created.body.trackToken;
    await request(app).post(`/api/orders/${id}/mock-pay`).send({ token });
    const cancelled = await request(app).post(`/api/orders/${id}/cancel`).send({ token });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.order.status, 'refunded');
    assert.equal(cancelled.body.order.paymentStatus, 'refunded');
    assert.match(cancelled.body.order.paymentStatus, /refunded/);
    const after = (await request(app).get('/api/products/kc-003')).body;
    assert.equal(after.colors.find((c) => c.name === color.name).stock, color.stock);
    const again = await request(app).post(`/api/orders/${id}/cancel`).send({ token });
    assert.equal(again.status, 409);
  });
});

describe('reviews: moderation, verified buyers, structured ratings', () => {
  const reviewer = 'reviewer@test.local';
  test('a purchased piece can be reviewed; the review waits for approval', async () => {
    const product = (await request(app).get('/api/products/kc-006')).body;
    const created = await request(app).post('/api/orders').send({
      items: [{ id: 'kc-006', color: product.colors[0].name, qty: 1 }], customer: { ...buyer, email: reviewer },
    });
    await request(app).post(`/api/orders/${created.body.order.id}/mock-pay`).send({ token: created.body.trackToken });

    const r = await request(app).post('/api/products/kc-006/reviews').send({
      name: 'Meera T.', email: reviewer, rating: 5, title: 'Lovely and light', body: 'Clicks shut with one hand. Love it.',
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.status, 'pending');

    const pub = await request(app).get('/api/products/kc-006/reviews');
    assert.equal(pub.body.summary.count, 0, 'pending reviews are not public');
    const dup = await request(app).post('/api/products/kc-006/reviews').send({
      name: 'Meera T.', email: reviewer, rating: 4, title: 'Again', body: 'Trying to review twice here.',
    });
    assert.equal(dup.status, 409);
  });

  test('approval publishes the review and adds a real AggregateRating to the page', async () => {
    const admin = request.agent(app);
    await admin.post('/api/admin/login').send({ email: 'admin@test.local', password: 'test-admin-pass' });
    const queue = await admin.get('/api/admin/reviews?status=pending');
    const mine = queue.body.reviews.find((x) => x.email === reviewer);
    assert.ok(mine, 'review is in the moderation queue');
    assert.equal(mine.verified, 1, 'purchase verified');
    await admin.patch(`/api/admin/reviews/${mine.id}`).send({ status: 'approved' });

    const pub = await request(app).get('/api/products/kc-006/reviews');
    assert.equal(pub.body.summary.count, 1);
    assert.equal(pub.body.summary.average, 5);
    const page = await request(app).get('/product/kc-006');
    assert.match(page.text, /"aggregateRating":\{"@type":"AggregateRating","ratingValue":5,"reviewCount":1/);
    assert.match(page.text, /Rated 5 out of 5 from 1 review/);
  });

  test('rejects too-short review text', async () => {
    const r = await request(app).post('/api/products/kc-002/reviews').send({ name: 'Al', email: 'al@test.local', rating: 3, title: 'ok', body: 'short' });
    assert.equal(r.status, 400);
  });
});

describe('back-in-stock alerts', () => {
  test('a shopper waiting for a finish gets an email when it is restocked', async () => {
    const admin = request.agent(app);
    await admin.post('/api/admin/login').send({ email: 'admin@test.local', password: 'test-admin-pass' });
    const p = (await request(app).get('/api/products/kc-007')).body;
    const colour = p.colors[0];
    await admin.patch('/api/admin/products/kc-007').send({
      variants: p.colors.map((c, i) => ({ colorName: c.name, colorHex: c.hex, stock: i === 0 ? 0 : c.stock })),
    });
    const sub = await request(app).post('/api/products/kc-007/notify').send({ email: 'wait@test.local', colorName: colour.name });
    assert.equal(sub.status, 201);
    await admin.patch('/api/admin/products/kc-007').send({
      variants: p.colors.map((c, i) => ({ colorName: c.name, colorHex: c.hex, stock: i === 0 ? 5 : c.stock })),
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const row = db.prepare("SELECT notified_at FROM restock_alerts WHERE email = 'wait@test.local'").get();
    assert.ok(row.notified_at, 'alert marked as sent');
  });
});

describe('accounts: lockout, password reset, session revocation', () => {
  test('five wrong passwords lock the account even for the right password', async () => {
    await request(app).post('/api/auth/register').send({ name: 'Lock Test', email: 'lock@test.local', password: 'correct-horse-1' });
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login').send({ email: 'lock@test.local', password: 'wrong-guess-1' });
      assert.equal(r.status, 401);
    }
    const locked = await request(app).post('/api/auth/login').send({ email: 'lock@test.local', password: 'correct-horse-1' });
    assert.equal(locked.status, 429);
  });

  test('reset link sets a new password and logs out existing sessions', async () => {
    const reg = await request(app).post('/api/auth/register').send({ name: 'Reset Me', email: 'reset@test.local', password: 'old-password-1' });
    const session = reg.headers['set-cookie'][0].split(';')[0];
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', session)).body.customer.email, 'reset@test.local');

    // Simulate the emailed token (the real one only exists in the email).
    const token = crypto.randomBytes(24).toString('hex');
    const cust = db.prepare("SELECT id FROM customers WHERE email = 'reset@test.local'").get();
    db.prepare("INSERT INTO password_resets (token_hash, customer_id, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))")
      .run(crypto.createHash('sha256').update(token).digest('hex'), cust.id);

    const bad = await request(app).post('/api/auth/reset').send({ token: 'x'.repeat(30), password: 'brand-new-pass-2' });
    assert.equal(bad.status, 400);
    const ok = await request(app).post('/api/auth/reset').send({ token, password: 'brand-new-pass-2' });
    assert.equal(ok.status, 200);

    assert.equal((await request(app).get('/api/auth/me').set('Cookie', session)).body.customer, null, 'old session revoked');
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'reset@test.local', password: 'brand-new-pass-2' })).status, 200);
    assert.equal((await request(app).post('/api/auth/reset').send({ token, password: 'again-again-3' })).status, 400, 'token is single-use');
  });

  test('forgot-password never reveals whether an account exists', async () => {
    const a = await request(app).post('/api/auth/forgot').send({ email: 'nobody@test.local' });
    const b = await request(app).post('/api/auth/forgot').send({ email: 'reset@test.local' });
    assert.equal(a.status, 200);
    assert.deepEqual(a.body, b.body);
  });
});
