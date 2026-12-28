'use strict';
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const config = require('../config');
const logger = require('../lib/logger');

const readJSON = (name) => JSON.parse(fs.readFileSync(path.join(config.dataDir, name), 'utf8'));

/** Seeds catalogue, promos and the first admin, only when those tables are empty. */
function run(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM products').get().n === 0) {
    const products = readJSON('products.json');
    const insProduct = db.prepare(`INSERT INTO products
      (id, name, tagline, category, price, compare_at, currency, badge, rating, reviews, is_new, description, specs, highlights, images)
      VALUES (@id, @name, @tagline, @category, @price, @compare_at, @currency, @badge, @rating, @reviews, @is_new, @description, @specs, @highlights, @images)`);
    const insVariant = db.prepare('INSERT INTO product_variants (product_id, color_name, color_hex, stock, sort) VALUES (?, ?, ?, ?, ?)');

    db.transaction(() => {
      for (const p of products) {
        insProduct.run({
          id: p.id, name: p.name, tagline: p.tagline, category: p.category, price: p.price,
          compare_at: p.compareAt ?? null, currency: p.currency || '₹', badge: p.badge ?? null,
          rating: p.rating, reviews: p.reviews, is_new: p.isNew ? 1 : 0, description: p.description,
          specs: JSON.stringify(p.specifications || {}), highlights: JSON.stringify(p.highlights || []),
          images: JSON.stringify(p.images || []),
        });
        const colors = p.colors || [];
        const base = Math.floor(p.stock / colors.length);
        const remainder = p.stock - base * colors.length;
        colors.forEach((c, i) => insVariant.run(p.id, c.name, c.hex, base + (i === 0 ? remainder : 0), i));
      }
    })();
    logger.info({ count: products.length }, 'seeded products');
  }

  if (db.prepare('SELECT COUNT(*) AS n FROM promos').get().n === 0) {
    const site = readJSON('site.json');
    const ins = db.prepare('INSERT INTO promos (code, percent, label, active) VALUES (?, ?, ?, 1)');
    db.transaction(() => {
      for (const [code, def] of Object.entries(site.promos || {})) ins.run(code, def.percent, def.label);
    })();
    logger.info('seeded promos');
  }

  if (db.prepare('SELECT COUNT(*) AS n FROM admins').get().n === 0) {
    let { email, password } = config.adminSeed;
    if (!email || !password) {
      if (config.isProd) {
        logger.warn('No admin exists. Run: npm run create-admin -- <email> <password> <name>');
        return;
      }
      email = 'admin@carryco.local';
      password = 'admin1234';
      logger.warn('Dev admin created: admin@carryco.local / admin1234 (change it!)');
    }
    db.prepare('INSERT INTO admins (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('Store Owner', email.toLowerCase(), bcrypt.hashSync(password, 12), 'owner');
    logger.info({ email }, 'admin account bootstrapped');
  }
}

module.exports = { run };
