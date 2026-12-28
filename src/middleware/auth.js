'use strict';
const auth = require('../services/auth');
const { unauthorized } = require('../lib/errors');

/** Attaches req.customer / req.admin from the session cookies (or null). */
function loadSession(req, _res, next) {
  const cookies = req.cookies || {};
  req.customer = cookies[auth.COOKIE.customer] ? auth.verifyCustomer(cookies[auth.COOKIE.customer]) : null;
  req.admin = cookies[auth.COOKIE.admin] ? auth.verifyToken(cookies[auth.COOKIE.admin], 'admin') : null;
  next();
}

const requireCustomer = (req, _res, next) => (req.customer ? next() : next(unauthorized()));
const requireAdmin = (req, _res, next) => (req.admin ? next() : next(unauthorized('Admin login required.')));

module.exports = { loadSession, requireCustomer, requireAdmin };
