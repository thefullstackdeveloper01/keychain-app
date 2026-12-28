'use strict';
const express = require('express');
const auth = require('../services/auth');
const orders = require('../services/orders');
const s = require('../lib/schemas');
const { validate } = require('../middleware/validate');
const { authLimiter, writeLimiter } = require('../middleware/rateLimit');
const { requireCustomer, requireAdmin } = require('../middleware/auth');

const { COOKIE, cookieOptions, signToken } = auth;
const router = express.Router();

// ---- Customers ----
router.post('/auth/register', authLimiter, validate(s.register), async (req, res) => {
  const { customer, token } = await auth.register(req.valid);
  res.cookie(COOKIE.customer, token, cookieOptions('customer')).status(201).json({ customer });
});

router.post('/auth/login', authLimiter, validate(s.login), async (req, res) => {
  const { customer, token } = await auth.loginCustomer(req.valid.email, req.valid.password);
  res.cookie(COOKIE.customer, token, cookieOptions('customer')).json({ customer });
});

router.post('/auth/logout', (req, res) => {
  res.clearCookie(COOKIE.customer, { path: '/' }).json({ ok: true });
});

router.get('/auth/me', (req, res) => {
  res.json({ customer: req.customer ? auth.getCustomer(Number(req.customer.sub)) : null });
});

router.post('/auth/forgot', writeLimiter, validate(s.forgot), (req, res) => {
  auth.requestPasswordReset(req.valid.email);
  res.json({ ok: true, message: 'If that email has an account, a reset link is on its way.' });
});

router.post('/auth/reset', authLimiter, validate(s.resetPassword), async (req, res) => {
  await auth.resetPassword(req.valid.token, req.valid.password);
  res.clearCookie(COOKIE.customer, { path: '/' }).json({ ok: true });
});

router.get('/account/orders', requireCustomer, (req, res) => {
  res.json({ orders: orders.forCustomer(Number(req.customer.sub)) });
});

// ---- Admin ----
router.post('/admin/login', authLimiter, validate(s.login), async (req, res) => {
  const admin = await auth.loginAdmin(req.valid.email, req.valid.password);
  res.cookie(COOKIE.admin, signToken(admin.id, 'admin', { name: admin.name, adminRole: admin.role }), cookieOptions('admin'))
    .json({ admin });
});

router.post('/admin/logout', (req, res) => {
  res.clearCookie(COOKIE.admin, { path: '/' }).json({ ok: true });
});

router.get('/admin/me', requireAdmin, (req, res) => {
  res.json({ admin: { id: Number(req.admin.sub), name: req.admin.name, role: req.admin.adminRole } });
});

module.exports = router;
