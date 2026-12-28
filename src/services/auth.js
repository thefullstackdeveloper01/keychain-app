'use strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db');
const { conflict, unauthorized, badRequest, HttpError } = require('../lib/errors');
const { newToken } = require('../lib/ids');
const crypto = require('crypto');
const mailer = require('./mailer');

const COOKIE = { customer: 'cc_session', admin: 'cc_admin' };
const TTL_MS = { customer: 7 * 24 * 3600e3, admin: 12 * 3600e3 };
const TTL_JWT = { customer: '7d', admin: '12h' };
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

const cookieOptions = (role) => ({ httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/', maxAge: TTL_MS[role] });
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function signToken(sub, role, extra = {}) {
  // Session role is set last so extra claims can never override it.
  return jwt.sign({ ...extra, sub: String(sub), role }, config.jwtSecret, { expiresIn: TTL_JWT[role], issuer: 'carryco' });
}

function verifyToken(token, role) {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { issuer: 'carryco' });
    return payload.role === role ? payload : null;
  } catch {
    return null;
  }
}

/** Customer tokens carry session_version; bumping it (password reset) logs out every device. */
function verifyCustomer(token) {
  const p = verifyToken(token, 'customer');
  if (!p) return null;
  const row = db.prepare('SELECT session_version FROM customers WHERE id = ?').get(Number(p.sub));
  return row && row.session_version === p.ver ? p : null;
}

const customerToken = (row) => signToken(row.id, 'customer', { ver: row.session_version });
const publicCustomer = (row) => ({ id: row.id, name: row.name, email: row.email, phone: row.phone || '' });

function assertNotLocked(key) {
  const locked = db.prepare("SELECT 1 FROM login_attempts WHERE key = ? AND locked_until > datetime('now')").get(key);
  if (locked) throw new HttpError(429, `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes.`);
}

function recordFailure(key) {
  db.prepare('INSERT INTO login_attempts (key, failures) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET failures = failures + 1').run(key);
  const { failures } = db.prepare('SELECT failures FROM login_attempts WHERE key = ?').get(key);
  if (failures >= MAX_FAILURES) {
    db.prepare("UPDATE login_attempts SET failures = 0, locked_until = datetime('now', ?) WHERE key = ?").run(`+${LOCK_MINUTES} minutes`, key);
  }
}

async function verifyLogin(table, email, password) {
  const key = `${table}:${email}`;
  assertNotLocked(key);
  const row = db.prepare(`SELECT * FROM ${table} WHERE email = ?`).get(email);
  const ok = await bcrypt.compare(password, row?.password_hash || DUMMY_HASH);
  if (!row || !ok) {
    recordFailure(key);
    throw unauthorized('Email or password is incorrect.');
  }
  db.prepare('DELETE FROM login_attempts WHERE key = ?').run(key);
  return row;
}

async function register({ name, email, phone, password }) {
  if (db.prepare('SELECT 1 FROM customers WHERE email = ?').get(email)) {
    throw conflict('An account with this email already exists. Please log in.');
  }
  const hash = await bcrypt.hash(password, 12);
  const r = db.prepare('INSERT INTO customers (name, email, phone, password_hash) VALUES (?, ?, ?, ?)').run(name, email, phone || null, hash);
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(r.lastInsertRowid);
  return { customer: publicCustomer(row), token: customerToken(row) };
}

async function loginCustomer(email, password) {
  const row = await verifyLogin('customers', email, password);
  return { customer: publicCustomer(row), token: customerToken(row) };
}

async function loginAdmin(email, password) {
  const row = await verifyLogin('admins', email, password);
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

function getCustomer(id) {
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  return row ? publicCustomer(row) : null;
}

/** Always answers the same way: never reveals whether the email has an account. */
function requestPasswordReset(email) {
  const row = db.prepare('SELECT id, name, email FROM customers WHERE email = ?').get(email);
  if (!row) return;
  const token = newToken();
  db.prepare("INSERT INTO password_resets (token_hash, customer_id, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))")
    .run(sha256(token), row.id);
  mailer.send({
    to: row.email,
    subject: 'Reset your Carry Co. password',
    text: `Hi ${row.name},\n\nUse this link within 1 hour to choose a new password:\n${config.siteUrl}/reset?token=${token}\n\nIf you didn't ask for this, you can ignore this email.`,
  });
}

async function resetPassword(token, password) {
  const row = db.prepare("SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
    .get(sha256(token));
  if (!row) throw badRequest('This reset link is invalid or has expired. Request a new one.');
  const hash = await bcrypt.hash(password, 12);
  db.transaction(() => {
    db.prepare('UPDATE customers SET password_hash = ?, session_version = session_version + 1 WHERE id = ?').run(hash, row.customer_id);
    db.prepare("UPDATE password_resets SET used_at = datetime('now') WHERE customer_id = ? AND used_at IS NULL").run(row.customer_id);
  })();
}

module.exports = {
  COOKIE, cookieOptions, signToken, verifyToken, verifyCustomer, register, loginCustomer, loginAdmin, getCustomer,
  requestPasswordReset, resetPassword,
};
