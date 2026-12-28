'use strict';
const db = require('../db');
const { notFound } = require('../lib/errors');
const { newId } = require('../lib/ids');
const audit = require('./audit');
const restock = require('./restock');

const SORT = {
  featured: 'reviews DESC',
  newest: 'is_new DESC, created_at DESC',
  rating: 'rating DESC, reviews DESC',
  'price-asc': 'price ASC',
  'price-desc': 'price DESC',
};

function variantsFor(ids) {
  const map = new Map();
  if (!ids.length) return map;
  const rows = db.prepare(
    `SELECT * FROM product_variants WHERE product_id IN (${ids.map(() => '?').join(',')}) ORDER BY sort`
  ).all(...ids);
  for (const r of rows) {
    if (!map.has(r.product_id)) map.set(r.product_id, []);
    map.get(r.product_id).push(r);
  }
  return map;
}

function toDto(row, variants = []) {
  const colors = variants.map((v) => ({ name: v.color_name, hex: v.color_hex, stock: v.stock }));
  return {
    id: row.id, name: row.name, tagline: row.tagline, category: row.category,
    price: row.price, compareAt: row.compare_at, currency: row.currency, badge: row.badge,
    rating: row.rating, reviews: row.reviews, isNew: !!row.is_new, active: !!row.active,
    description: row.description,
    updatedAt: row.updated_at,
    specifications: JSON.parse(row.specs), highlights: JSON.parse(row.highlights), images: JSON.parse(row.images),
    colors, stock: colors.reduce((sum, c) => sum + c.stock, 0),
  };
}

function list({ category, search, sort = 'featured', includeInactive = false } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('active = 1');
  if (category && category.toLowerCase() !== 'all') {
    where.push('LOWER(category) = LOWER(?)');
    params.push(category);
  }
  if (search) {
    const q = `%${search.toLowerCase()}%`;
    where.push('(LOWER(name) LIKE ? OR LOWER(tagline) LIKE ? OR LOWER(category) LIKE ? OR LOWER(description) LIKE ?)');
    params.push(q, q, q, q);
  }
  const sql = `SELECT * FROM products ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${SORT[sort] || SORT.featured}`;
  const rows = db.prepare(sql).all(...params);
  const vm = variantsFor(rows.map((r) => r.id));
  return rows.map((r) => toDto(r, vm.get(r.id)));
}

function get(id, { includeInactive = false } = {}) {
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!row || (!row.active && !includeInactive)) throw notFound('That piece is no longer available.');
  return toDto(row, variantsFor([id]).get(id));
}

function categories() {
  return db.prepare('SELECT DISTINCT category FROM products WHERE active = 1 ORDER BY category')
    .all().map((r) => r.category);
}

function toInput(dto) {
  return {
    id: dto.id, name: dto.name, tagline: dto.tagline, category: dto.category, price: dto.price,
    compareAt: dto.compareAt, currency: dto.currency, badge: dto.badge, description: dto.description,
    specifications: dto.specifications, highlights: dto.highlights, images: dto.images,
    isNew: dto.isNew, active: dto.active,
    variants: dto.colors.map((c) => ({ colorName: c.name, colorHex: c.hex, stock: c.stock })),
  };
}

/** Creates or replaces a product (and its colour variants) in one transaction. */
function save(input, actor) {
  const id = input.id || newId('kc');
  const exists = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
  const prevStock = new Map(db.prepare('SELECT color_name, stock FROM product_variants WHERE product_id = ?').all(id).map((r) => [r.color_name, r.stock]));
  db.transaction(() => {
    const p = {
      id, name: input.name, tagline: input.tagline ?? '', category: input.category, price: input.price,
      compare_at: input.compareAt ?? null, currency: input.currency || '₹', badge: input.badge ?? null,
      is_new: input.isNew ? 1 : 0, active: input.active === false ? 0 : 1,
      description: input.description ?? '',
      specs: JSON.stringify(input.specifications ?? {}),
      highlights: JSON.stringify(input.highlights ?? []),
      images: JSON.stringify(input.images ?? []),
    };
    if (exists) {
      db.prepare(`UPDATE products SET name=@name, tagline=@tagline, category=@category, price=@price,
        compare_at=@compare_at, currency=@currency, badge=@badge, is_new=@is_new, active=@active,
        description=@description, specs=@specs, highlights=@highlights, images=@images,
        updated_at=datetime('now') WHERE id=@id`).run(p);
    } else {
      db.prepare(`INSERT INTO products (id, name, tagline, category, price, compare_at, currency, badge,
        is_new, active, description, specs, highlights, images)
        VALUES (@id, @name, @tagline, @category, @price, @compare_at, @currency, @badge,
        @is_new, @active, @description, @specs, @highlights, @images)`).run(p);
    }
    if (input.variants) {
      db.prepare('DELETE FROM product_variants WHERE product_id = ?').run(id);
      const ins = db.prepare('INSERT INTO product_variants (product_id, color_name, color_hex, stock, sort) VALUES (?, ?, ?, ?, ?)');
      input.variants.forEach((v, i) => ins.run(id, v.colorName, v.colorHex, v.stock, i));
    }
    audit.log(actor, exists ? 'product.update' : 'product.create', 'product', id, { name: input.name });
  })();
  // Wake up anyone waiting for a finish that just came back in stock.
  for (const v of input.variants || []) {
    if (v.stock > 0 && prevStock.get(v.colorName) === 0) restock.notify(id, v.colorName).catch(() => {});
  }
  return get(id, { includeInactive: true });
}

function update(id, patch, actor) {
  const current = get(id, { includeInactive: true });
  return save({ ...toInput(current), ...patch, id }, actor);
}

function deactivate(id, actor) {
  const r = db.prepare("UPDATE products SET active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
  if (!r.changes) throw notFound('Product not found.');
  audit.log(actor, 'product.deactivate', 'product', id);
  return get(id, { includeInactive: true });
}

function addImage(id, url, actor) {
  const p = get(id, { includeInactive: true });
  const images = [...p.images, url].slice(0, 8);
  db.prepare("UPDATE products SET images = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(images), id);
  audit.log(actor, 'product.image', 'product', id, { url });
  return get(id, { includeInactive: true });
}

function lowStock(threshold = 3) {
  return db.prepare(`SELECT p.id AS productId, p.name, v.color_name AS color, v.stock
    FROM product_variants v JOIN products p ON p.id = v.product_id
    WHERE v.stock <= ? AND p.active = 1 ORDER BY v.stock, p.name`).all(threshold);
}

module.exports = { list, get, categories, save, update, deactivate, addImage, lowStock };
