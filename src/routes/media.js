'use strict';
const express = require('express');
const products = require('../services/products');
const { keychainSvg } = require('../services/media');
const { notFound } = require('../lib/errors');

const router = express.Router();

// GET /media/:id/:shot  (shot 1..3) → animated SVG artwork
router.get('/media/:id/:shot', (req, res) => {
  const shot = Number.parseInt(req.params.shot, 10);
  if (!(shot >= 1 && shot <= 3)) throw notFound();
  const product = products.get(req.params.id);
  res.type('image/svg+xml')
    .set('Cache-Control', 'public, max-age=86400')
    .send(keychainSvg(product, shot));
});

module.exports = router;
