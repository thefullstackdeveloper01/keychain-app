'use strict';
const express = require('express');
const config = require('../config');
const products = require('../services/products');
const site = require('../services/site');
const seo = require('../seo');

const router = express.Router();
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

router.get('/robots.txt', (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=86400').send([
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /account',
    'Disallow: /checkout',
    'Disallow: /order/',
    'Disallow: /track',
    'Disallow: /wishlist',
    'Disallow: /reset',
    `Sitemap: ${config.siteUrl}/sitemap.xml`,
    '',
  ].join('\n'));
});

router.get('/sitemap.xml', (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const plist = products.list();
  const cats = products.categories();
  const entries = [
    { loc: '/', priority: '1.0', freq: 'daily', lastmod: today },
    { loc: '/shop', priority: '0.9', freq: 'daily', lastmod: today },
    ...cats.map((c) => ({ loc: `/shop?cat=${encodeURIComponent(c)}`, priority: '0.8', freq: 'weekly', lastmod: today })),
    ...plist.map((p) => ({
      loc: `/product/${p.id}`, priority: '0.8', freq: 'weekly', lastmod: String(p.updatedAt).slice(0, 10),
      images: p.images,
      title: p.name,
    })),
    { loc: '/about', priority: '0.5', freq: 'monthly', lastmod: today },
    { loc: '/contact', priority: '0.5', freq: 'monthly', lastmod: today },
    { loc: '/shipping-returns', priority: '0.3', freq: 'yearly', lastmod: today },
    { loc: '/privacy', priority: '0.2', freq: 'yearly', lastmod: today },
    { loc: '/terms', priority: '0.2', freq: 'yearly', lastmod: today },
  ];
  const body = entries.map((e) => `  <url>
    <loc>${xml(config.siteUrl + e.loc)}</loc>
    <lastmod>${e.lastmod}</lastmod>
    <changefreq>${e.freq}</changefreq>
    <priority>${e.priority}</priority>${(e.images || []).map((img) => `
    <image:image><image:loc>${xml(config.siteUrl + img)}</image:loc><image:title>${xml(e.title)}</image:title></image:image>`).join('')}
  </url>`).join('\n');
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${body}
</urlset>
`);
});

/** Plain-text map for AI assistants and LLM crawlers (llmstxt.org convention). */
router.get('/llms.txt', (req, res) => {
  const s = site.load();
  const lines = [
    '# Carry Co.',
    '',
    `> ${s.brand?.tagline || 'Everyday carry keychains.'} Titanium carabiners, leather loops, enamel charms and NFC smart keychains, sold in India. Prices include GST. Free shipping over ₹999. 14-day returns.`,
    '',
    '## Key pages',
    `- [Shop](${config.siteUrl}/shop): all keychains and EDC accessories`,
    `- [About](${config.siteUrl}/about): our story and makers`,
    `- [Contact](${config.siteUrl}/contact): help, wholesale and collabs (with FAQ)`,
    `- [Shipping & returns](${config.siteUrl}/shipping-returns)`,
    `- [Privacy](${config.siteUrl}/privacy) · [Terms](${config.siteUrl}/terms)`,
    '',
    '## Products',
    ...products.list().map((p) => `- [${p.name}](${config.siteUrl}/product/${p.id}): ${p.tagline} — ₹${p.price} incl. GST`),
    '',
  ];
  res.type('text/plain; charset=utf-8').set('Cache-Control', 'public, max-age=3600').send(lines.join('\n'));
});

router.get('/.well-known/security.txt', (req, res) => {
  res.type('text/plain').send([
    `Contact: mailto:${config.business.email}`,
    'Expires: 2027-12-31T00:00:00.000Z',
    'Preferred-Languages: en, hi',
    `Canonical: ${config.siteUrl}/.well-known/security.txt`,
    '',
  ].join('\n'));
});

module.exports = router;
