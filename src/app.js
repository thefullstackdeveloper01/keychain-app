'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const config = require('./config');
const logger = require('./lib/logger');
const { loadSession } = require('./middleware/auth');
const { apiLimiter } = require('./middleware/rateLimit');
const { originGuard } = require('./middleware/security');
const errorHandler = require('./middleware/errorHandler');
const publicRoutes = require('./routes/public');
const authRoutes = require('./routes/auth');
const orderRoutes = require('./routes/orders');
const adminRoutes = require('./routes/admin');
const mediaRoutes = require('./routes/media');
const seoRoutes = require('./routes/seo');
const seo = require('./seo');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url.startsWith('/icons') || req.url.startsWith('/uploads') } }));

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': ["'self'", 'https://checkout.razorpay.com', 'https://challenges.cloudflare.com'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'connect-src': ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
        'frame-src': ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com', 'https://challenges.cloudflare.com'],
        'worker-src': ["'self'"],
        'manifest-src': ["'self'"],
        'form-action': ["'self'", 'https://api.razorpay.com'],
        'frame-ancestors': ["'none'"],
        'object-src': ["'none'"],
        'base-uri': ["'self'"],
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true, preload: true },
  }));
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")');
    next();
  });

  app.use(compression());
  // The webhook needs the raw bytes for its HMAC, so it is parsed before express.json().
  app.use('/api/payments/webhook', express.raw({ type: '*/*', limit: '512kb' }));
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());
  app.use(loadSession);

  app.use('/api', originGuard);
  app.use('/api', apiLimiter);
  app.use('/api', publicRoutes);
  app.use('/api', authRoutes);
  app.use('/api', orderRoutes);
  app.use('/api/admin', adminRoutes);
  app.use(mediaRoutes);
  app.use(seoRoutes);

  app.use(express.static(config.publicDir, {
    index: false,
    maxAge: config.isProd ? '7d' : 0,
    setHeaders: (res, file) => {
      if (file.endsWith('sw.js') || file.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  app.get(/^\/admin(\/.*)?$/, (req, res) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.sendFile(path.join(config.publicDir, 'admin', 'index.html'));
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

  // Crawlable HTML for every public route (correct status codes included).
  app.get(/.*/, (req, res, next) => {
    if (!req.accepts('html')) return next();
    const out = seo.render(req.path, req.query);
    res.status(out.status).type('html').set('Cache-Control', 'no-cache').send(out.html);
  });
  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
