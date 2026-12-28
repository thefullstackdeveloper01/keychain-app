'use strict';
const db = require('../db');
const { conflict, notFound } = require('../lib/errors');
const audit = require('./audit');

const toDto = (p) => ({
  code: p.code, percent: p.percent, label: p.label, active: !!p.active,
  maxUses: p.max_uses, uses: p.uses, expiresAt: p.expires_at,
});

/** Returns the promo row only if it is currently usable. */
function findActive(code) {
  if (!code) return null;
  const p = db.prepare('SELECT * FROM promos WHERE code = ?').get(String(code).trim().toUpperCase());
  if (!p || !p.active) return null;
  if (p.expires_at && new Date(p.expires_at).getTime() < Date.now()) return null;
  if (p.max_uses != null && p.uses >= p.max_uses) return null;
  return p;
}

function list() {
  return db.prepare('SELECT * FROM promos ORDER BY code').all().map(toDto);
}

function create(input, actor) {
  if (db.prepare('SELECT 1 FROM promos WHERE code = ?').get(input.code)) throw conflict('That code already exists.');
  db.prepare('INSERT INTO promos (code, percent, label, active, max_uses, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(input.code, input.percent, input.label, input.active ? 1 : 0, input.maxUses ?? null, input.expiresAt || null);
  audit.log(actor, 'promo.create', 'promo', input.code, { percent: input.percent });
  return toDto(db.prepare('SELECT * FROM promos WHERE code = ?').get(input.code));
}

function update(code, patch, actor) {
  const p = db.prepare('SELECT * FROM promos WHERE code = ?').get(code);
  if (!p) throw notFound('Promo not found.');
  const next = {
    percent: patch.percent ?? p.percent,
    label: patch.label ?? p.label,
    active: patch.active ?? !!p.active,
    max_uses: patch.maxUses !== undefined ? patch.maxUses : p.max_uses,
    expires_at: patch.expiresAt !== undefined ? patch.expiresAt : p.expires_at,
  };
  db.prepare('UPDATE promos SET percent = ?, label = ?, active = ?, max_uses = ?, expires_at = ? WHERE code = ?')
    .run(next.percent, next.label, next.active ? 1 : 0, next.max_uses, next.expires_at, code);
  audit.log(actor, 'promo.update', 'promo', code, patch);
  return toDto(db.prepare('SELECT * FROM promos WHERE code = ?').get(code));
}

module.exports = { findActive, list, create, update };
