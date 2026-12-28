'use strict';
const db = require('../db');
const config = require('../config');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { newOrderId, newToken } = require('../lib/ids');
const audit = require('./audit');
const promos = require('./promos');
const payments = require('./payments');
const invoice = require('./invoice');
const mailer = require('./mailer');

const TRANSITIONS = {
  pending_payment: ['cancelled'],
  paid: ['packed', 'cancelled', 'refunded'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
};

/** All money is whole rupees, prices are GST-inclusive. */
function computeTotals(subtotal, promo, { giftWrap = false, cod = false } = {}) {
  const percent = promo ? promo.percent : 0;
  const discount = Math.round((subtotal * percent) / 100);
  const taxable = subtotal - discount;
  const shipping = taxable >= config.shipping.freeOver ? 0 : config.shipping.fee;
  const fees = (giftWrap ? config.fees.giftWrap : 0) + (cod ? config.fees.cod : 0);
  const total = taxable + shipping + fees;
  const gst = Math.round((total * config.gstRate) / (100 + config.gstRate));
  return { subtotal, discount, shipping, fees, total, gst };
}

function mapOrder(row, items = []) {
  return {
    id: row.id,
    status: row.status,
    paymentStatus: row.payment_status,
    paymentProvider: row.payment_provider,
    paymentMethod: row.payment_method,
    customerId: row.customer_id,
    email: row.email,
    name: row.name,
    phone: row.phone,
    address: { line1: row.address1, line2: row.address2, city: row.city, state: row.state, pincode: row.pincode },
    subtotal: row.subtotal,
    discount: row.discount,
    shipping: row.shipping,
    fees: row.fees,
    giftWrap: !!row.gift_wrap,
    gst: row.gst,
    total: row.total,
    refundedAmount: row.refunded_amount,
    promoCode: row.promo_code,
    trackingNumber: row.tracking_number,
    courier: row.courier,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    paidAt: row.paid_at,
    codCollectedAt: row.cod_collected_at,
    items: items.map((i) => ({
      productId: i.product_id, name: i.name, color: i.color,
      unitPrice: i.unit_price, qty: i.qty, lineTotal: i.line_total,
    })),
  };
}

const getRow = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);

function getDetail(id) {
  const row = getRow(id);
  if (!row) return null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(id);
  const inv = db.prepare('SELECT invoice_no FROM invoices WHERE order_id = ?').get(id);
  return { ...mapOrder(row, items), invoiceNo: inv?.invoice_no || null };
}

function restoreStock(orderId) {
  const items = db.prepare('SELECT product_id, color, qty FROM order_items WHERE order_id = ?').all(orderId);
  const up = db.prepare('UPDATE product_variants SET stock = stock + ? WHERE product_id = ? AND color_name = ?');
  for (const it of items) up.run(it.qty, it.product_id, it.color);
}

/**
 * Creates an order: validates + reserves stock atomically, applies promo, fees and totals,
 * then creates the payment (online) or confirms it immediately (cash on delivery).
 */
async function create({ items, promoCode = '', customer, customerId = null, paymentMethod = 'online', giftWrap = false }) {
  const id = newOrderId();
  const trackToken = newToken();
  const isCod = paymentMethod === 'cod';
  if (isCod && !config.cod.enabled) throw badRequest('Cash on delivery is not available right now.');

  const merged = new Map();
  for (const it of items) {
    const key = `${it.id}::${it.color}`;
    merged.set(key, { ...it, qty: (merged.get(key)?.qty || 0) + it.qty });
  }

  db.transaction(() => {
    const getProduct = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1');
    const getVariant = db.prepare('SELECT * FROM product_variants WHERE product_id = ? AND color_name = ?');
    const takeStock = db.prepare('UPDATE product_variants SET stock = stock - ? WHERE product_id = ? AND color_name = ? AND stock >= ?');

    const lines = [];
    let subtotal = 0;
    for (const it of merged.values()) {
      const product = getProduct.get(it.id);
      if (!product) throw badRequest(`"${it.id}" is no longer available.`);
      const variant = getVariant.get(it.id, it.color);
      if (!variant) throw badRequest(`${product.name} is not available in ${it.color}.`);
      if (variant.stock < it.qty) throw conflict(`Only ${variant.stock} left of ${product.name} (${it.color}).`);
      if (takeStock.run(it.qty, it.id, it.color, it.qty).changes !== 1) {
        throw conflict(`Stock just changed for ${product.name}. Please review your bag.`);
      }
      const lineTotal = product.price * it.qty;
      subtotal += lineTotal;
      lines.push({ product_id: product.id, name: product.name, color: it.color, unit_price: product.price, qty: it.qty, line_total: lineTotal });
    }

    let promo = null;
    if (promoCode) {
      promo = promos.findActive(promoCode);
      if (!promo) throw badRequest('That promo code is not active.');
      db.prepare('UPDATE promos SET uses = uses + 1 WHERE code = ?').run(promo.code);
    }

    const t = computeTotals(subtotal, promo, { giftWrap, cod: isCod });
    if (isCod && t.total > config.cod.max) {
      throw badRequest(`Cash on delivery is available for orders up to ₹${config.cod.max.toLocaleString('en-IN')}.`);
    }

    db.prepare(`INSERT INTO orders (id, customer_id, status, email, name, phone, address1, address2, city, state, pincode,
        subtotal, discount, shipping, fees, gift_wrap, gst, total, promo_code, payment_provider, payment_method,
        payment_status, track_token)
      VALUES (@id, @customer_id, 'pending_payment', @email, @name, @phone, @address1, @address2, @city, @state, @pincode,
        @subtotal, @discount, @shipping, @fees, @gift_wrap, @gst, @total, @promo_code, @payment_provider, @payment_method,
        'unpaid', @track_token)`).run({
      id, customer_id: customerId, email: customer.email, name: customer.name, phone: customer.phone,
      address1: customer.address1, address2: customer.address2 || '', city: customer.city, state: customer.state,
      pincode: customer.pincode, subtotal: t.subtotal, discount: t.discount, shipping: t.shipping, fees: t.fees,
      gift_wrap: giftWrap ? 1 : 0, gst: t.gst, total: t.total, promo_code: promo?.code ?? null,
      payment_provider: isCod ? 'cod' : config.payment.provider, payment_method: isCod ? 'cod' : 'online',
      track_token: trackToken,
    });

    const ins = db.prepare('INSERT INTO order_items (order_id, product_id, name, color, unit_price, qty, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const l of lines) ins.run(id, l.product_id, l.name, l.color, l.unit_price, l.qty, l.line_total);
    audit.log(customerId ? `customer:${customerId}` : 'guest', 'order.create', 'order', id, { method: isCod ? 'cod' : 'online' });
  })();

  if (isCod) {
    db.prepare("UPDATE orders SET status = 'paid', payment_status = 'cod_pending', updated_at = datetime('now') WHERE id = ?").run(id);
    invoice.issue(id);
    const detail = getDetail(id);
    mailer.orderConfirmation(detail);
    return { order: detail, trackToken, payment: { provider: 'cod', orderRef: null, amount: 0, currency: 'INR', keyId: null } };
  }

  let intent;
  try {
    intent = await payments.createIntent({ id, total: getRow(id).total });
  } catch (err) {
    release(id, 'payment_init_failed');
    throw err;
  }
  db.prepare("UPDATE orders SET payment_ref = ?, updated_at = datetime('now') WHERE id = ?").run(intent.ref, id);
  return {
    order: getDetail(id),
    trackToken,
    payment: { provider: intent.provider, orderRef: intent.ref, amount: intent.amount, currency: intent.currency, keyId: intent.keyId },
  };
}

/** Releases a pending reservation (abandoned or failed payment). Idempotent. */
function release(orderId, reason) {
  return db.transaction(() => {
    const o = getRow(orderId);
    if (!o || o.status !== 'pending_payment') return false;
    restoreStock(orderId);
    if (o.promo_code) db.prepare('UPDATE promos SET uses = MAX(uses - 1, 0) WHERE code = ?').run(o.promo_code);
    db.prepare("UPDATE orders SET status = 'cancelled', payment_status = ?, updated_at = datetime('now') WHERE id = ?").run(reason, orderId);
    audit.log('system', 'order.release', 'order', orderId, { reason });
    return true;
  })();
}

function releaseExpired() {
  const stale = db.prepare("SELECT id FROM orders WHERE status = 'pending_payment' AND created_at < datetime('now', ?)")
    .all(`-${config.orderHoldMinutes} minutes`);
  return stale.reduce((n, o) => n + (release(o.id, 'expired') ? 1 : 0), 0);
}

/** Confirms payment. Idempotent: safe from the browser, the webhook, or both. */
async function markPaid(orderId, { paymentId = null, source = 'system' } = {}) {
  const row = getRow(orderId);
  if (!row) throw notFound('Order not found.');
  if (row.status !== 'pending_payment') return { order: getDetail(orderId), changed: false };

  db.transaction(() => {
    db.prepare(`UPDATE orders SET status = 'paid', payment_status = 'captured', payment_id = COALESCE(?, payment_id),
      paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND status = 'pending_payment'`).run(paymentId, orderId);
    audit.log(source, 'order.paid', 'order', orderId, { paymentId });
  })();

  invoice.issue(orderId);
  const detail = getDetail(orderId);
  mailer.orderConfirmation(detail);
  return { order: detail, changed: true };
}

/** Status change with stock and payment side-effects. Enforces the allowed transitions. */
function transition(orderId, next, { trackingNumber, courier } = {}, actor) {
  const o = getRow(orderId);
  if (!o) throw notFound('Order not found.');
  if (!(TRANSITIONS[o.status] || []).includes(next)) {
    throw conflict(`Cannot move an order from "${o.status}" to "${next}".`);
  }
  db.transaction(() => {
    const restock = next === 'cancelled' || (next === 'refunded' && o.status === 'paid');
    if (restock) restoreStock(orderId);
    db.prepare(`UPDATE orders SET status = ?, tracking_number = COALESCE(?, tracking_number), courier = COALESCE(?, courier),
        payment_status = CASE
          WHEN ? = 'refunded' THEN 'refunded'
          WHEN ? = 'cancelled' AND payment_status = 'captured' THEN 'refund_pending'
          ELSE payment_status END,
        updated_at = datetime('now') WHERE id = ?`)
      .run(next, trackingNumber || null, courier || null, next, next, orderId);
    if (next === 'delivered' && o.payment_method === 'cod') {
      db.prepare("UPDATE orders SET payment_status = 'captured', cod_collected_at = datetime('now') WHERE id = ?").run(orderId);
    }
    audit.log(actor, `order.${next}`, 'order', orderId, { trackingNumber: trackingNumber || null });
  })();
  const detail = getDetail(orderId);
  mailer.orderStatus(detail);
  return detail;
}

/** Full refund of an online payment (or records a COD order as refunded). */
async function refund(orderId, actor) {
  const o = getRow(orderId);
  if (!o) throw notFound('Order not found.');
  if (o.refund_id || o.status === 'refunded') throw conflict('This order has already been refunded.');
  if (!(TRANSITIONS[o.status] || []).includes('refunded')) {
    throw conflict(`Cannot refund an order that is "${o.status}".`);
  }
  if (o.payment_method === 'online') {
    if (!o.payment_id) throw conflict('No captured payment was found for this order.');
    const r = await payments.refund({ paymentId: o.payment_id, amount: o.total });
    db.prepare('UPDATE orders SET refund_id = ?, refunded_amount = ? WHERE id = ?').run(r.id, o.total, orderId);
  }
  return transition(orderId, 'refunded', {}, actor);
}

/** Customer/admin cancellation. Paid online orders are refunded instead of just cancelled. */
async function cancel(orderId, actor) {
  const o = getRow(orderId);
  if (!o) throw notFound('Order not found.');
  if (o.status === 'pending_payment') return transition(orderId, 'cancelled', {}, actor);
  if (o.status === 'paid') {
    return o.payment_method === 'online' && o.payment_id
      ? refund(orderId, actor)
      : transition(orderId, 'cancelled', {}, actor);
  }
  throw conflict('This order can no longer be cancelled. Please request a return once delivered.');
}

function list({ status, q, limit = 100, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (status) { where.push('status = ?'); params.push(status); }
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    where.push('(LOWER(id) LIKE ? OR LOWER(email) LIKE ? OR LOWER(name) LIKE ? OR phone LIKE ?)');
    params.push(like, like, like, like);
  }
  const rows = db.prepare(`SELECT * FROM orders ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, Math.min(limit, 200), offset);
  return rows.map((r) => {
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(r.id);
    return mapOrder(r, items);
  });
}

function forCustomer(customerId) {
  return db.prepare('SELECT id FROM orders WHERE customer_id = ? ORDER BY created_at DESC').all(customerId)
    .map((r) => getDetail(r.id));
}

/** Public tracking view: no address and no contact details. */
function trackPublic(orderId, email) {
  const row = db.prepare('SELECT * FROM orders WHERE id = ? AND LOWER(email) = LOWER(?)').get(orderId, email);
  if (!row) throw notFound('We could not find an order with those details.');
  const items = db.prepare('SELECT name, color, qty FROM order_items WHERE order_id = ?').all(orderId);
  return {
    id: row.id, status: row.status, paymentStatus: row.payment_status, paymentMethod: row.payment_method,
    createdAt: row.created_at, trackingNumber: row.tracking_number, courier: row.courier, total: row.total, items,
  };
}

function requestReturn(orderId, reason, actor) {
  const o = getRow(orderId);
  if (!o) throw notFound('Order not found.');
  if (o.status !== 'delivered') throw conflict('Returns can be requested once the order is delivered.');
  const open = db.prepare("SELECT id FROM returns WHERE order_id = ? AND status IN ('requested','approved','received')").get(orderId);
  if (open) throw conflict('A return is already in progress for this order.');
  const r = db.prepare('INSERT INTO returns (order_id, reason) VALUES (?, ?)').run(orderId, reason);
  audit.log(actor, 'return.request', 'order', orderId, { returnId: r.lastInsertRowid });
  return { id: Number(r.lastInsertRowid), status: 'requested' };
}

module.exports = {
  create, release, releaseExpired, markPaid, transition, refund, cancel, list, forCustomer,
  trackPublic, requestReturn, getDetail, getRow, computeTotals, TRANSITIONS,
};
