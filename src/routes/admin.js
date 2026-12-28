'use strict';
const express = require('express');
const db = require('../db');
const s = require('../lib/schemas');
const { notFound, badRequest } = require('../lib/errors');
const { validate } = require('../middleware/validate');
const { requireAdmin } = require('../middleware/auth');
const { upload, assertImageSignature } = require('../middleware/upload');
const products = require('../services/products');
const promos = require('../services/promos');
const orders = require('../services/orders');
const audit = require('../services/audit');
const reviews = require('../services/reviews');

const router = express.Router();
const actor = (req) => `admin:${req.admin.sub}`;
router.use(requireAdmin);

router.get('/stats', (req, res) => {
  const ordersByStatus = db.prepare('SELECT status, COUNT(*) AS count FROM orders GROUP BY status').all();
  const revenue = db.prepare("SELECT COALESCE(SUM(total), 0) AS sum FROM orders WHERE status IN ('paid','packed','shipped','delivered')").get().sum;
  const today = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(total), 0) AS sum FROM orders
    WHERE status NOT IN ('pending_payment','cancelled') AND date(created_at) = date('now')`).get();
  res.json({
    ordersByStatus,
    revenue,
    today: { orders: today.count, revenue: today.sum },
    activeProducts: db.prepare('SELECT COUNT(*) AS n FROM products WHERE active = 1').get().n,
    newMessages: db.prepare("SELECT COUNT(*) AS n FROM contact_messages WHERE status = 'new'").get().n,
    subscribers: db.prepare('SELECT COUNT(*) AS n FROM subscribers WHERE confirmed_at IS NOT NULL').get().n,
    customers: db.prepare('SELECT COUNT(*) AS n FROM customers').get().n,
    openReturns: db.prepare("SELECT COUNT(*) AS n FROM returns WHERE status IN ('requested','approved','received')").get().n,
    lowStock: products.lowStock(3),
  });
});

// ---- Products ----
router.get('/products', (req, res) => {
  res.json({ products: products.list({ includeInactive: true }) });
});
router.post('/products', validate(s.productInput), (req, res) => {
  res.status(201).json({ product: products.save(req.valid, actor(req)) });
});
router.patch('/products/:id', validate(s.productPatch), (req, res) => {
  res.json({ product: products.update(req.params.id, req.valid, actor(req)) });
});
router.delete('/products/:id', (req, res) => {
  res.json({ product: products.deactivate(req.params.id, actor(req)) });
});
router.post('/products/:id/images', upload.single('image'), (req, res) => {
  if (!req.file) throw badRequest('Choose a JPG, PNG or WEBP image.');
  const file = assertImageSignature(req.file.path);
  res.status(201).json({ product: products.addImage(req.params.id, `/uploads/${file}`, actor(req)) });
});

// ---- Orders ----
router.get('/orders', (req, res) => {
  res.json({
    orders: orders.list({
      status: req.query.status ? String(req.query.status) : undefined,
      q: req.query.q ? String(req.query.q).slice(0, 80) : undefined,
      limit: Number(req.query.limit) || 100,
      offset: Number(req.query.offset) || 0,
    }),
  });
});
router.get('/orders/:id', (req, res) => {
  const o = orders.getDetail(req.params.id);
  if (!o) throw notFound('Order not found.');
  res.json({ order: o });
});
router.patch('/orders/:id', validate(s.adminOrderPatch), (req, res) => {
  const { status, trackingNumber, courier } = req.valid;
  res.json({ order: orders.transition(req.params.id, status, { trackingNumber, courier }, actor(req)) });
});

// ---- Returns ----
router.get('/returns', (req, res) => {
  const rows = db.prepare(`SELECT r.*, o.name AS customer_name, o.total AS order_total
    FROM returns r JOIN orders o ON o.id = r.order_id ORDER BY r.created_at DESC LIMIT 200`).all();
  res.json({ returns: rows });
});
router.patch('/returns/:id', validate(s.returnPatch), (req, res) => {
  const ret = db.prepare('SELECT * FROM returns WHERE id = ?').get(req.params.id);
  if (!ret) throw notFound('Return not found.');
  db.prepare('UPDATE returns SET status = ? WHERE id = ?').run(req.valid.status, ret.id);
  audit.log(actor(req), `return.${req.valid.status}`, 'return', ret.id, {});
  res.json({ ok: true });
});

// ---- Messages ----
router.get('/messages', (req, res) => {
  res.json({ messages: db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 200').all() });
});
router.patch('/messages/:id', validate(s.messagePatch), (req, res) => {
  const r = db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(req.valid.status, req.params.id);
  if (!r.changes) throw notFound('Message not found.');
  res.json({ ok: true });
});

// ---- Promos ----
router.get('/promos', (req, res) => res.json({ promos: promos.list() }));
router.post('/promos', validate(s.promoCreate), (req, res) => {
  res.status(201).json({ promo: promos.create(req.valid, actor(req)) });
});
router.patch('/promos/:code', validate(s.promoPatch), (req, res) => {
  res.json({ promo: promos.update(req.params.code.toUpperCase(), req.valid, actor(req)) });
});

// ---- Customers, subscribers, audit ----
router.get('/customers', (req, res) => {
  res.json({
    customers: db.prepare(`SELECT c.id, c.name, c.email, c.phone, c.created_at,
      (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orderCount
      FROM customers c ORDER BY c.created_at DESC LIMIT 200`).all(),
  });
});
router.get('/subscribers', (req, res) => {
  res.json({ subscribers: db.prepare('SELECT email, confirmed_at, created_at FROM subscribers ORDER BY created_at DESC LIMIT 500').all() });
});
router.get('/audit', (req, res) => res.json({ entries: audit.recent(Number(req.query.limit) || 100) }));

// ---- Reviews moderation ----
router.get('/reviews', (req, res) => {
  res.json({ reviews: reviews.adminList(req.query.status ? String(req.query.status) : undefined) });
});
router.patch('/reviews/:id', validate(s.reviewModerate), (req, res) => {
  reviews.moderate(Number(req.params.id), req.valid.status, actor(req));
  res.json({ ok: true });
});

// ---- Refunds (full refund of the captured payment) ----
router.post('/orders/:id/refund', async (req, res) => {
  res.json({ order: await orders.refund(req.params.id, actor(req)) });
});

module.exports = router;
