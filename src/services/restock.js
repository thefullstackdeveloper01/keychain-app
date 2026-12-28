'use strict';
const db = require('../db');
const { notFound } = require('../lib/errors');
const mailer = require('./mailer');
const config = require('../config');

/** Stores a "notify me when back" request for a colour. Safe to call repeatedly. */
function subscribe(productId, colorName, email) {
  const variant = db.prepare('SELECT 1 FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.product_id = ? AND v.color_name = ? AND p.active = 1')
    .get(productId, colorName);
  if (!variant) throw notFound('That finish is not available.');
  db.prepare('INSERT OR IGNORE INTO restock_alerts (product_id, color_name, email) VALUES (?, ?, ?)').run(productId, colorName, email);
  return { ok: true };
}

/** Emails everyone waiting for a colour that just came back in stock. */
async function notify(productId, colorName) {
  const product = db.prepare('SELECT name FROM products WHERE id = ?').get(productId);
  if (!product) return 0;
  const waiting = db.prepare('SELECT id, email FROM restock_alerts WHERE product_id = ? AND color_name = ? AND notified_at IS NULL')
    .all(productId, colorName);
  for (const w of waiting) {
    await mailer.send({
      to: w.email,
      subject: `${product.name} (${colorName}) is back in stock`,
      text: `Good news! ${product.name} in ${colorName} is back.\n\nShop it before it's gone: ${config.siteUrl}/product/${productId}\n\n— Carry Co.`,
    });
    db.prepare("UPDATE restock_alerts SET notified_at = datetime('now') WHERE id = ?").run(w.id);
  }
  return waiting.length;
}

module.exports = { subscribe, notify };
