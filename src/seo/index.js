'use strict';
/**
 * Server-side SEO renderer. Every indexable page is returned as real HTML with:
 * unique <title>, meta description, canonical, Open Graph + Twitter cards, robots directives,
 * schema.org structured data (Organization, WebSite+SearchAction, Product, Offer, shipping and
 * returns policy, AggregateRating only from real approved reviews, BreadcrumbList, ItemList,
 * FAQPage, ContactPage), and crawlable body content. Private pages are marked noindex.
 */
const fs = require('fs');
const path = require('path');
const config = require('../config');
const products = require('../services/products');
const reviews = require('../services/reviews');
const site = require('../services/site');

const SITE = 'Carry Co.';
const DEFAULT_DESC = 'Handcrafted titanium, leather, enamel and smart keychains. Free shipping over ₹999, 14-day returns and GST invoices.';
const ROBOTS = 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1';
const NOINDEX = 'noindex,nofollow';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const abs = (p) => `${config.siteUrl}${p}`;
const clamp = (s, n = 158) => (String(s).length > n ? `${String(s).slice(0, n - 1).trim()}…` : String(s));
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

let shellHtml = null;
const shell = () => {
  if (!shellHtml) shellHtml = fs.readFileSync(path.join(config.publicDir, 'index.html'), 'utf8');
  return shellHtml;
};

const socials = () => site.load().social || [];
const categories = () => products.categories();
const xHandle = () => {
  const h = socials().find((s) => /^(x|twitter)$/i.test(s.name))?.handle;
  return h ? `@${h.replace(/^@/, '')}` : null;
};

/* ---------- Structured data ---------- */
function organization() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': abs('/#organization'),
    name: SITE,
    url: abs('/'),
    logo: { '@type': 'ImageObject', url: abs('/icons/icon-512.png'), width: 512, height: 512 },
    email: config.business.email,
    telephone: config.business.phone || undefined,
    sameAs: socials().map((s) => s.url),
    contactPoint: [{
      '@type': 'ContactPoint', contactType: 'customer service', email: config.business.email,
      areaServed: 'IN', availableLanguage: ['English', 'Hindi'],
    }],
  };
}

function website() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': abs('/#website'),
    url: abs('/'),
    name: SITE,
    inLanguage: 'en-IN',
    publisher: { '@id': abs('/#organization') },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: abs('/shop?q={search_term_string}') },
      'query-input': 'required name=search_term_string',
    },
  };
}

function breadcrumb(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: abs(it.path) })),
  };
}

/* ---------- Shared body fragments ---------- */
const cardSsr = (p) => `
  <li><a href="/product/${esc(p.id)}">
    <img src="${esc(p.images[0])}" alt="${esc(p.name)} — ${esc(p.category)}" width="600" height="600" loading="lazy">
    <span class="ssr-meta"><b>${esc(p.name)}</b><span>${esc(p.category)} · ${money(p.price)} incl. GST</span></span>
  </a></li>`;

const socialHtml = () => socials().map((s) =>
  `<a href="${esc(s.url)}" target="_blank" rel="noopener me" aria-label="${esc(s.name)}">${esc(s.name)}</a>`).join('');

/* ---------- Pages ---------- */
function home() {
  const featured = products.list().slice(0, 6);
  return {
    title: 'Titanium & Leather Keychains', fullTitle: `Titanium & Leather Keychains | ${SITE}`,
    description: DEFAULT_DESC, path: '/', ogType: 'website',
    jsonLd: [organization(), website()],
    body: `
    <section class="ssr-hero">
      <h1>Everyday carry, engineered to last.</h1>
      <p>Aerospace titanium carabiners, hand-stitched leather loops, hard-enamel charms and NFC smart keychains.
      Small numbered drops, free shipping over ₹999, 14-day returns and a GST invoice on every order.</p>
      <p><a class="ssr-btn" href="/shop">Shop the collection</a></p>
    </section>
    <section class="ssr-section"><h2>Trending pieces</h2><ul class="ssr-grid">${featured.map(cardSsr).join('')}</ul></section>
    <section class="ssr-section"><h2>Shop by category</h2><ul class="ssr-cats">
      ${categories().map((c) => `<li><a href="/shop?cat=${encodeURIComponent(c)}">${esc(c)}</a></li>`).join('')}</ul></section>`,
  };
}

function shop(query = {}) {
  const q = String(query.q || '').trim().slice(0, 80);
  const cats = categories();
  const cat = cats.find((c) => c.toLowerCase() === String(query.cat || '').toLowerCase()) || '';
  const list = products.list({ search: q || undefined, category: cat || undefined });
  const title = q ? `Search results for “${q}”` : cat ? `${cat} keychains` : 'Shop keychains & EDC accessories';
  const crumbs = [{ name: 'Home', path: '/' }, { name: 'Shop', path: '/shop' }];
  if (cat) crumbs.push({ name: cat, path: `/shop?cat=${encodeURIComponent(cat)}` });
  const jsonLd = [breadcrumb(crumbs)];
  if (!q) {
    jsonLd.push({
      '@context': 'https://schema.org', '@type': 'ItemList', name: title,
      itemListElement: list.slice(0, 50).map((p, i) => ({
        '@type': 'ListItem', position: i + 1, url: abs(`/product/${p.id}`), name: p.name, image: abs(p.images[0]),
      })),
    });
  }
  return {
    title, fullTitle: `${title} | ${SITE}`, path: '/shop',
    canonical: cat ? `/shop?cat=${encodeURIComponent(cat)}` : '/shop',
    robots: q ? 'noindex,follow' : ROBOTS,
    description: cat
      ? clamp(`Shop ${cat.toLowerCase()} keychains from Carry Co. Free shipping over ₹999, 14-day returns and GST invoices.`)
      : DEFAULT_DESC,
    jsonLd,
    body: `
    <nav aria-label="Breadcrumb"><ol class="ssr-crumbs">${crumbs.map((c, i) =>
      i === crumbs.length - 1 ? `<li aria-current="page">${esc(c.name)}</li>` : `<li><a href="${esc(c.path)}">${esc(c.name)}</a></li>`).join('')}</ol></nav>
    <h1>${esc(title)}</h1>
    <p>${list.length} piece${list.length === 1 ? '' : 's'} available.</p>
    <ul class="ssr-grid">${list.map(cardSsr).join('')}</ul>`,
  };
}

function product(id) {
  let p;
  try { p = products.get(id); } catch { return null; }
  const url = abs(`/product/${p.id}`);
  const rs = reviews.summary(p.id);
  const recent = reviews.list(p.id, 5);

  const offer = {
    '@type': 'Offer',
    url,
    priceCurrency: 'INR',
    price: p.price,
    priceValidUntil: '2027-12-31',
    availability: p.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    itemCondition: 'https://schema.org/NewCondition',
    seller: { '@id': abs('/#organization') },
    shippingDetails: {
      '@type': 'OfferShippingDetails',
      shippingRate: { '@type': 'MonetaryAmount', value: config.shipping.fee, currency: 'INR' },
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IN' },
      deliveryTime: {
        '@type': 'ShippingDeliveryTime',
        handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 2, unitCode: 'DAY' },
        transitTime: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 4, unitCode: 'DAY' },
      },
    },
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'IN',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 14,
      returnMethod: 'https://schema.org/ReturnByMail',
      returnFees: 'https://schema.org/FreeReturn',
    },
  };

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    url,
    name: p.name,
    description: p.description || p.tagline,
    sku: p.id,
    mpn: p.id,
    category: p.category,
    brand: { '@type': 'Brand', name: SITE },
    image: p.images.map(abs),
    material: p.specifications.material,
    offers: offer,
  };
  if (rs.count > 0) {
    schema.aggregateRating = { '@type': 'AggregateRating', ratingValue: rs.average, reviewCount: rs.count, bestRating: 5, worstRating: 1 };
    schema.review = recent.map((r) => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: r.name },
      datePublished: String(r.createdAt).slice(0, 10),
      name: r.title,
      reviewBody: r.body,
      reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
    }));
  }

  const crumbs = [
    { name: 'Home', path: '/' }, { name: 'Shop', path: '/shop' },
    { name: p.category, path: `/shop?cat=${encodeURIComponent(p.category)}` }, { name: p.name, path: `/product/${p.id}` },
  ];

  return {
    title: p.name, fullTitle: `${p.name} — ${p.category} | ${SITE}`, path: `/product/${p.id}`, ogType: 'product',
    image: p.images[0],
    description: clamp(`${p.tagline}. ${p.highlights.slice(0, 2).join('. ')}. ${money(p.price)} incl. GST, free shipping over ₹999.`),
    jsonLd: [schema, breadcrumb(crumbs)],
    body: `
    <nav aria-label="Breadcrumb"><ol class="ssr-crumbs">${crumbs.map((c, i) =>
      i === crumbs.length - 1 ? `<li aria-current="page">${esc(c.name)}</li>` : `<li><a href="${esc(c.path)}">${esc(c.name)}</a></li>`).join('')}</ol></nav>
    <article class="ssr-product">
      <figure class="ssr-figure">
        <img src="${esc(p.images[0])}" alt="${esc(p.name)} in ${esc(p.colors[0]?.name || 'signature finish')}" width="600" height="600" fetchpriority="high">
        ${p.images.slice(1).map((src) => `<img src="${esc(src)}" alt="${esc(p.name)} detail" width="600" height="600" loading="lazy">`).join('')}
      </figure>
      <div class="ssr-info">
        <p class="ssr-cat">${esc(p.category)}</p>
        <h1>${esc(p.name)}</h1>
        <p class="ssr-tag">${esc(p.tagline)}</p>
        <p class="ssr-price"><strong>${money(p.price)}</strong>${p.compareAt ? ` <s>${money(p.compareAt)}</s>` : ''} <span>incl. GST</span></p>
        ${rs.count ? `<p class="ssr-rating">Rated ${rs.average} out of 5 from ${rs.count} review${rs.count === 1 ? '' : 's'}</p>` : ''}
        <p>${esc(p.description)}</p>
        <h2>Why you'll love it</h2>
        <ul>${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
        <h2>Finishes</h2>
        <ul>${p.colors.map((c) => `<li>${esc(c.name)}${c.stock === 0 ? ' (sold out)' : ''}</li>`).join('')}</ul>
        <h2>Specifications</h2>
        <table><tbody>${Object.entries(p.specifications).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
        <p><a href="/shop?cat=${encodeURIComponent(p.category)}">← More ${esc(p.category.toLowerCase())}</a></p>
      </div>
    </article>
    <section class="ssr-section">
      <h2>Customer reviews</h2>
      ${recent.length ? recent.map((r) => `
        <article class="ssr-review"><p><b>${'★'.repeat(r.rating)} ${esc(r.title)}</b></p><p>${esc(r.body)}</p>
        <small>${esc(r.name)}${r.verified ? ' · Verified buyer' : ''}</small></article>`).join('') : '<p>No reviews yet.</p>'}
    </section>`,
  };
}

function about() {
  const s = site.load();
  return {
    title: 'About us', fullTitle: `About Carry Co. — small-batch everyday carry | ${SITE}`, path: '/about',
    description: 'The story behind Carry Co.: small numbered drops, honest materials and everyday carry built to last.',
    jsonLd: [organization(), {
      '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About Carry Co.', url: abs('/about'),
      about: { '@id': abs('/#organization') },
    }],
    body: `
    <article class="ssr-prose">
      <h1>We make the small stuff feel big.</h1>
      <p>Carry Co. started with a sketchbook and a pile of offcuts. Today we design the pieces people touch every day.</p>
      <h2>What we stand for</h2>
      <ul>${(s.values || []).map((v) => `<li><b>${esc(v.title)}.</b> ${esc(v.text)}</li>`).join('')}</ul>
      <h2>The makers</h2>
      <ul>${(s.team || []).map((m) => `<li>${esc(m.name)} — ${esc(m.role)}</li>`).join('')}</ul>
    </article>`,
  };
}

function contact() {
  const faqs = site.load().faqs || [];
  return {
    title: 'Contact us', fullTitle: `Contact Carry Co. | ${SITE}`, path: '/contact',
    description: 'Contact Carry Co. for order help, custom engraving, wholesale and collaborations. We reply within one business day.',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'ContactPage', name: 'Contact Carry Co.', url: abs('/contact') },
      {
        '@context': 'https://schema.org', '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      },
    ],
    body: `
    <article class="ssr-prose">
      <h1>Let's talk keys.</h1>
      <p>Email <a href="mailto:${esc(config.business.email)}">${esc(config.business.email)}</a> for order help, custom engraving, wholesale or collabs.</p>
      <h2>Frequently asked questions</h2>
      ${faqs.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}
    </article>`,
  };
}

function legal(slug) {
  const page = site.load().legal?.[slug];
  if (!page) return null;
  const pathMap = { privacy: '/privacy', terms: '/terms', shipping: '/shipping-returns' };
  return {
    title: page.title, fullTitle: `${page.title} | ${SITE}`, path: pathMap[slug],
    description: clamp(`${page.title} for Carry Co. Clear, plain-language terms for shopping with us in India.`),
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: page.title, url: abs(pathMap[slug]) }],
    body: `<article class="ssr-prose"><h1>${esc(page.title)}</h1>${page.body}</article>`,
  };
}

function privatePage(title, canonical) {
  return {
    title, fullTitle: `${title} | ${SITE}`, path: canonical, canonical, robots: NOINDEX,
    description: 'Private account page. Open it in the Carry Co. app.',
    body: `<section class="ssr-section"><h1>${esc(title)}</h1>
      <p>This page is personal to you, so it isn’t indexed. <a href="/shop">Continue shopping →</a></p></section>`,
  };
}

function notFound() {
  return {
    status: 404, title: 'Page not found', fullTitle: `Page not found | ${SITE}`, path: '/404',
    description: 'This page does not exist. Browse our titanium, leather, enamel and smart keychains instead.',
    robots: NOINDEX,
    body: `<section class="ssr-section"><h1>Lost in the carry.</h1>
      <p>This page doesn’t exist, but great pieces do. <a href="/shop">Shop keychains →</a></p></section>`,
  };
}

/* ---------- Routing ---------- */
const ROUTES = [
  ['/', () => home()],
  ['/shop', (_p, q) => shop(q)],
  ['/product/:id', (p) => product(p.id)],
  ['/about', () => about()],
  ['/contact', () => contact()],
  ['/privacy', () => legal('privacy')],
  ['/terms', () => legal('terms')],
  ['/shipping-returns', () => legal('shipping')],
  ['/track', () => privatePage('Track your order', '/track')],
  ['/account', () => privatePage('Your account', '/account')],
  ['/checkout', () => privatePage('Checkout', '/shop')],
  ['/order/:id', () => privatePage('Your order', '/account')],
  ['/wishlist', () => privatePage('Your wishlist', '/shop')],
  ['/reset', () => privatePage('Reset password', '/account')],
];

function resolve(pathname, query) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  for (const [pattern, build] of ROUTES) {
    const keys = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
    const m = clean.match(re);
    if (m) {
      const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      return build(params, query);
    }
  }
  return null;
}

function headFor(pg) {
  const full = pg.fullTitle || `${pg.title} | ${SITE}`;
  const desc = pg.description || DEFAULT_DESC;
  const canonical = abs(pg.canonical || pg.path || '/');
  const image = abs(pg.image || '/og-image.png');
  const x = xHandle();
  return [
    `<title>${esc(full)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<meta name="robots" content="${pg.robots || ROBOTS}">`,
    `<link rel="canonical" href="${esc(canonical)}">`,
    `<meta property="og:site_name" content="${SITE}">`,
    '<meta property="og:locale" content="en_IN">',
    `<meta property="og:type" content="${pg.ogType || 'website'}">`,
    `<meta property="og:title" content="${esc(full)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(canonical)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(full)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    `<meta name="twitter:image" content="${esc(image)}">`,
    ...(x ? [`<meta name="twitter:site" content="${esc(x)}">`] : []),
    ...(pg.jsonLd || []).map(ld),
  ].join('\n  ');
}

/** Returns { status, html } for any HTML request. */
function render(pathname, query = {}) {
  let page = null;
  try { page = resolve(pathname, query); } catch { page = null; }
  if (!page) page = notFound();
  const html = shell()
    .replace('<!--SEO_HEAD-->', () => headFor(page))
    .replace('<!--SOCIAL_LINKS-->', () => socialHtml())
    .replace('<!--SSR_BODY-->', () => page.body);
  return { status: page.status || 200, html };
}

module.exports = { render, organization, DEFAULT_DESC };
