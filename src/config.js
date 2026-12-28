'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ROOT = path.join(__dirname, '..');
const env = process.env;
const isProd = env.NODE_ENV === 'production';

if (isProd && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must be set (32+ chars) when NODE_ENV=production');
}
if (isProd && env.PAYMENT_PROVIDER !== 'razorpay') {
  throw new Error('PAYMENT_PROVIDER=razorpay is required in production (mock payments are dev-only)');
}

const siteUrl = (env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '');

module.exports = Object.freeze({
  root: ROOT,
  isProd,
  nodeEnv: env.NODE_ENV || 'development',
  port: Number(env.PORT) || 3000,
  siteUrl,
  allowedOrigins: [siteUrl, ...(env.EXTRA_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)],
  dataDir: path.join(ROOT, 'data'),
  publicDir: path.join(ROOT, 'public'),
  uploadDir: env.UPLOAD_DIR || path.join(ROOT, 'public', 'uploads'),
  dbPath: env.DB_PATH || path.join(ROOT, 'data', 'carryco.db'),
  backupDir: env.BACKUP_DIR || path.join(ROOT, 'backups'),
  jwtSecret: env.JWT_SECRET || 'dev-only-insecure-secret-change-me',
  logLevel: env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
  payment: {
    provider: env.PAYMENT_PROVIDER === 'razorpay' ? 'razorpay' : 'mock',
    razorpayKeyId: env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: env.RAZORPAY_KEY_SECRET || '',
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
  },
  cod: { enabled: env.COD_ENABLED !== 'false', max: Number(env.COD_MAX) || 5000 },
  fees: { giftWrap: Number(env.GIFT_WRAP_FEE) || 49, cod: Number(env.COD_FEE) || 49 },
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 587,
    secure: env.SMTP_SECURE === 'true',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Carry Co. <hello@carryco.example>',
    adminTo: env.ADMIN_NOTIFY_EMAIL || 'hello@carryco.example',
  },
  turnstile: { siteKey: env.TURNSTILE_SITE_KEY || '', secret: env.TURNSTILE_SECRET || '' },
  adminSeed: { email: env.ADMIN_EMAIL || '', password: env.ADMIN_PASSWORD || '' },
  business: {
    name: 'Carry Co.',
    gstin: env.BUSINESS_GSTIN || '',
    address: env.BUSINESS_ADDRESS || 'Registered business address',
    email: 'hello@carryco.example',
    phone: env.BUSINESS_PHONE || '',
  },
  gstRate: Number(env.GST_RATE) || 18,
  orderHoldMinutes: Number(env.ORDER_HOLD_MINUTES) || 30,
  shipping: { freeOver: 999, fee: 99 },
});
