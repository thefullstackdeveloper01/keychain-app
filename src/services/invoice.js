'use strict';
const db = require('../db');
const config = require('../config');

/** Indian fiscal year label, e.g. 2026-27 for dates from 1 Apr 2026. */
function fiscalYear(date) {
  const y = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

/** Issues a gap-free sequential invoice number once per order (idempotent). */
function issue(orderId) {
  return db.transaction(() => {
    const existing = db.prepare('SELECT * FROM invoices WHERE order_id = ?').get(orderId);
    if (existing) return existing;
    db.prepare(`INSERT INTO counters (name, value) VALUES ('invoice', 1)
      ON CONFLICT(name) DO UPDATE SET value = value + 1`).run();
    const { value } = db.prepare("SELECT value FROM counters WHERE name = 'invoice'").get();
    const now = new Date();
    const invoiceNo = `CCI/${fiscalYear(now)}/${String(value).padStart(5, '0')}`;
    db.prepare('INSERT INTO invoices (order_id, invoice_no, issued_at) VALUES (?, ?, ?)')
      .run(orderId, invoiceNo, now.toISOString());
    return { order_id: orderId, invoice_no: invoiceNo, issued_at: now.toISOString() };
  })();
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

/** Printable HTML tax invoice. GST is shown as included in the price (prices are GST-inclusive). */
function renderHtml(order, invoiceNo, issuedAt) {
  const rows = order.items.map((i) => `
    <tr><td>${esc(i.name)}<br><small>${esc(i.color)}</small></td><td>${i.qty}</td>
    <td>${inr(i.unitPrice)}</td><td>${inr(i.lineTotal)}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<title>Invoice ${esc(invoiceNo)}</title>
<style>
 body{font-family:Inter,Arial,sans-serif;color:#0B0B0F;max-width:780px;margin:32px auto;padding:0 20px}
 h1{font-family:'Space Grotesk',Arial,sans-serif;margin:0} table{width:100%;border-collapse:collapse;margin-top:20px}
 th,td{padding:10px;border-bottom:1px solid #e5e7eb;text-align:left;font-size:14px} th{background:#f6f6f8}
 .tot td{border:0} .r{text-align:right} .muted{color:#6b7280;font-size:13px}
 @media print{.noprint{display:none}}
</style></head><body>
<button class="noprint" onclick="window.print()">Print / Save as PDF</button>
<h1>${esc(config.business.name)}</h1>
<p class="muted">${esc(config.business.address)}<br>GSTIN: ${esc(config.business.gstin || 'Not configured')}<br>${esc(config.business.email)} · ${esc(config.business.phone)}</p>
<p><b>Tax Invoice:</b> ${esc(invoiceNo)}<br><b>Order:</b> ${esc(order.id)}<br><b>Date:</b> ${esc(new Date(issuedAt).toDateString())}</p>
<p><b>Bill to:</b><br>${esc(order.name)}<br>${esc(order.address.line1)}${order.address.line2 ? ', ' + esc(order.address.line2) : ''}<br>
${esc(order.address.city)}, ${esc(order.address.state)} ${esc(order.address.pincode)}<br>${esc(order.email)} · ${esc(order.phone)}</p>
<table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${rows}
<tr class="tot"><td colspan="3" class="r">Subtotal</td><td>${inr(order.subtotal)}</td></tr>
${order.discount ? `<tr class="tot"><td colspan="3" class="r">Promo ${esc(order.promoCode)}</td><td>−${inr(order.discount)}</td></tr>` : ''}
<tr class="tot"><td colspan="3" class="r">Shipping</td><td>${order.shipping ? inr(order.shipping) : 'Free'}</td></tr>
<tr class="tot"><td colspan="3" class="r"><b>Total (incl. GST @ ${config.gstRate}%)</b></td><td><b>${inr(order.total)}</b></td></tr>
<tr class="tot"><td colspan="3" class="r muted">of which GST</td><td class="muted">${inr(order.gst)}</td></tr>
</tbody></table>
<p class="muted">Computer-generated invoice. Thank you for carrying Carry Co.</p>
</body></html>`;
}

module.exports = { issue, renderHtml };
