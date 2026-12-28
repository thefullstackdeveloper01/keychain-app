'use strict';
const express = require('express');
const db = require('../db');
const s = require('../lib/schemas');
const { badRequest } = require('../lib/errors');
const { newToken } = require('../lib/ids');
const { validate } = require('../middleware/validate');
const { writeLimiter } = require('../middleware/rateLimit');
const config = require('../config');
const products = require('../services/products');
const promos = require('../services/promos');
const orders = require('../services/orders');
const mailer = require('../services/mailer');
const turnstile = require('../services/turnstile');
const site = require('../services/site');
const reviews = require('../services/reviews');
const restock = require('../services/restock');

const router = express.Router();

router.get('/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ ok: true, time: new Date().toISOString() });
});

router.get('/site', (req, res) => res.json(site.publicSite()));

router.get('/products', validate(s.productQuery, 'query'), (req, res) => {
  const items = products.list(req.valid);
  res.json({ count: items.length, products: items });
});

router.get('/products/:id', (req, res) => res.json(products.get(req.params.id)));

router.get('/products/:id/reviews', (req, res) => {
  products.get(req.params.id);
  res.json({ summary: reviews.summary(req.params.id), reviews: reviews.list(req.params.id) });
});

router.post('/products/:id/reviews', writeLimiter, validate(s.reviewCreate), (req, res) => {
  products.get(req.params.id);
  const customerId = req.customer ? Number(req.customer.sub) : null;
  res.status(201).json(reviews.create(req.params.id, req.valid, customerId));
});

router.post('/products/:id/notify', writeLimiter, validate(s.notifyCreate), (req, res) => {
  res.status(201).json(restock.subscribe(req.params.id, req.valid.colorName, req.valid.email));
});

router.get('/categories', (req, res) => res.json({ categories: products.categories() }));

router.get('/promos/check', (req, res) => {
  const p = promos.findActive(String(req.query.code || ''));
  if (!p) return res.json({ valid: false });
  res.json({ valid: true, code: p.code, percent: p.percent, label: p.label });
});

router.get('/track', validate(s.trackQuery, 'query'), (req, res) => {
  res.json(orders.trackPublic(req.valid.orderId, req.valid.email));
});

router.post('/contact', writeLimiter, validate(s.contact), async (req, res) => {
  const body = req.valid;
  if (body.company) return res.status(201).json({ ok: true }); // honeypot: pretend success
  if (!(await turnstile.verify(body['cf-turnstile-response'], req.ip))) {
    throw badRequest('Bot check failed. Please try again.');
  }
  const r = db.prepare('INSERT INTO contact_messages (name, email, topic, message) VALUES (?, ?, ?, ?)')
    .run(body.name, body.email, body.topic, body.message);
  mailer.contactAlert({ name: body.name, email: body.email, topic: body.topic, message: body.message });
  res.status(201).json({ ok: true, id: Number(r.lastInsertRowid) });
});

router.post('/newsletter', writeLimiter, validate(s.newsletter), async (req, res) => {
  const { email, company } = req.valid;
  if (company) return res.status(201).json({ ok: true });
  const existing = db.prepare('SELECT * FROM subscribers WHERE email = ?').get(email);
  if (!existing || !existing.confirmed_at) {
    const token = existing?.token || newToken();
    if (!existing) db.prepare('INSERT INTO subscribers (email, token) VALUES (?, ?)').run(email, token);
    await mailer.newsletterConfirm(email, `${config.siteUrl}/api/newsletter/confirm?token=${token}`);
  }
  // Identical answer whether or not the address exists (no enumeration).
  res.status(201).json({ ok: true, message: 'Check your inbox to confirm your subscription.' });
});

router.get('/newsletter/confirm', (req, res) => {
  const token = String(req.query.token || '');
  const row = token ? db.prepare('SELECT * FROM subscribers WHERE token = ?').get(token) : null;
  if (row && !row.confirmed_at) {
    db.prepare("UPDATE subscribers SET confirmed_at = datetime('now') WHERE email = ?").run(row.email);
  }
  res.redirect('/?subscribed=1');
});

module.exports = router;
