'use strict';
const db = require('../db');
const { conflict, notFound } = require('../lib/errors');
const audit = require('./audit');

/** Aggregate of APPROVED reviews only. This is what powers real structured-data ratings. */
function summary(productId) {
  const rows = db.prepare("SELECT rating FROM reviews WHERE product_id = ? AND status = 'approved'").all(productId);
  const count = rows.length;
  const total = rows.reduce((s, r) => s + r.rating, 0);
  return {
    count,
    average: count ? Math.round((total / count) * 10) / 10 : 0,
    distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: rows.filter((r) => r.rating === stars).length })),
  };
}

function list(productId, limit = 50) {
  return db.prepare(`SELECT id, name, rating, title, body, verified, created_at AS createdAt FROM reviews
    WHERE product_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT ?`)
    .all(productId, Math.min(limit, 100))
    .map((r) => ({ ...r, verified: !!r.verified }));
}

function create(productId, input, customerId) {
  const exists = db.prepare('SELECT id FROM products WHERE id = ? AND active = 1').get(productId);
  if (!exists) throw notFound('That piece is no longer available.');
  const verified = db.prepare(`SELECT 1 FROM orders o JOIN order_items i ON i.order_id = o.id
    WHERE i.product_id = ? AND o.status IN ('paid','packed','shipped','delivered')
      AND (LOWER(o.email) = ? OR (o.customer_id IS NOT NULL AND o.customer_id = ?)) LIMIT 1`)
    .get(productId, input.email, customerId ?? -1);
  try {
    db.prepare(`INSERT INTO reviews (product_id, customer_id, name, email, rating, title, body, verified)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(productId, customerId ?? null, input.name, input.email, input.rating,
      input.title, input.body, verified ? 1 : 0);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) throw conflict('You have already reviewed this piece. Thank you!');
    throw err;
  }
  return { ok: true, status: 'pending' };
}

function adminList(status) {
  return db.prepare(`SELECT r.*, p.name AS product_name FROM reviews r JOIN products p ON p.id = r.product_id
    ${status ? 'WHERE r.status = ?' : ''} ORDER BY r.created_at DESC LIMIT 200`).all(...(status ? [status] : []));
}

function moderate(id, status, actor) {
  const r = db.prepare('SELECT id FROM reviews WHERE id = ?').get(id);
  if (!r) throw notFound('Review not found.');
  db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(status, id);
  audit.log(actor, `review.${status}`, 'review', id, {});
}

module.exports = { summary, list, create, adminList, moderate };
