(() => {
  'use strict';

  /* =========================================================
     Helpers
     ========================================================= */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const initials = (name) => name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } },
  };

  async function api(url, opts = {}) {
    const options = { credentials: 'same-origin', headers: {}, ...opts };
    if (options.body && !(options.body instanceof FormData)) {
      options.headers = { 'Content-Type': 'application/json', ...options.headers };
      options.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Something went wrong. Please try again.');
      err.details = data.details;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load a required service. Check your connection.'));
      document.head.appendChild(s);
    });
  }

  /* =========================================================
     State
     ========================================================= */
  const S = {
    site: { shipping: { freeOver: 999, fee: 99 }, fees: { giftWrap: 49, cod: 49 }, codEnabled: false, codMax: 5000, social: [], stats: [], values: [], team: [], testimonials: [], faqs: [], announcements: [], drop: null, paymentProvider: 'mock' },
    products: [],
    categories: [],
    customer: null,
    bag: store.get('cc-bag', []),
    promo: store.get('cc-promo', null),
    orders: store.get('cc-orders', {}),   // orderId -> { token, payment }
    filter: { category: 'All', search: '', sort: 'featured' },
    pdp: null, gallery: 0, color: 0, qty: 1,
    topic: 'General',
    opts: { giftWrap: false, cod: false },
    reviews: null,
    renderId: 0,
    reqId: 0,
  };

  /* =========================================================
     Toast, effects, SEO helpers
     ========================================================= */
  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function burst(x, y, n = 16) {
    if (reduced) return;
    const colors = ['#6D28D9', '#FF3D7F', '#C6F432', '#0B0B0F', '#F5C451'];
    for (let i = 0; i < n; i++) {
      const el = document.createElement('i');
      const a = Math.random() * Math.PI * 2;
      const d = 60 + Math.random() * 90;
      el.className = 'spark';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.background = colors[i % colors.length];
      el.style.setProperty('--x', `${Math.cos(a) * d}px`);
      el.style.setProperty('--y', `${Math.sin(a) * d}px`);
      el.style.setProperty('--r', `${Math.random() * 540 - 270}deg`);
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 950);
    }
  }

  function ripple(btn, e) {
    if (reduced) return;
    const r = btn.getBoundingClientRect();
    const size = Math.max(r.width, r.height);
    const dot = document.createElement('span');
    dot.className = 'ripple';
    Object.assign(dot.style, { width: `${size}px`, height: `${size}px`, left: `${e.clientX - r.left - size / 2}px`, top: `${e.clientY - r.top - size / 2}px` });
    btn.appendChild(dot);
    setTimeout(() => dot.remove(), 650);
  }

  let revealIO;
  function observeReveals() {
    revealIO?.disconnect();
    const targets = $$('[data-reveal]:not(.in)');
    if (reduced || !('IntersectionObserver' in window)) { targets.forEach((el) => el.classList.add('in')); return; }
    revealIO = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('in'); revealIO.unobserve(en.target); }
    }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    targets.forEach((el) => revealIO.observe(el));
  }

  function observeCounters() {
    const els = $$('[data-count]');
    const run = (el) => {
      const target = Number(el.dataset.count);
      const dec = Number(el.dataset.dec || 0);
      const suffix = el.dataset.suffix || '';
      const fmt = (v) => `${v.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })}${suffix}`;
      if (reduced) { el.textContent = fmt(target); return; }
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 1400);
        el.textContent = fmt(target * (1 - Math.pow(1 - t, 3)));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    if (!('IntersectionObserver' in window)) return els.forEach(run);
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { run(en.target); io.unobserve(en.target); }
    }), { threshold: 0.5 });
    els.forEach((el) => io.observe(el));
  }

  function setSeo({ title, description, path, robots }) {
    document.title = title ? `${title} · Carry Co.` : 'Carry Co. — Everyday Carry Drops';
    const desc = description || 'Titanium, leather, enamel and smart keychains. Free shipping over ₹999.';
    let meta = $('meta[name="description"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'description'; document.head.appendChild(meta); }
    meta.content = desc;
    let canon = $('link[rel="canonical"]');
    if (!canon) { canon = document.createElement('link'); canon.rel = 'canonical'; document.head.appendChild(canon); }
    canon.href = `${location.origin}${path || location.pathname}`;
    let og = $('meta[property="og:title"]');
    if (!og) { og = document.createElement('meta'); og.setAttribute('property', 'og:title'); document.head.appendChild(og); }
    og.content = document.title;
    let robotsMeta = $('meta[name="robots"]');
    if (!robotsMeta) { robotsMeta = document.createElement('meta'); robotsMeta.name = 'robots'; document.head.appendChild(robotsMeta); }
    robotsMeta.content = robots || 'index,follow,max-image-preview:large';
  }

  function setJsonLd() { /* structured data is server-rendered for crawlers */ }

  /* =========================================================
     Router (History API) + navigation
     ========================================================= */
  const ROUTES = [
    ['/', 'home'],
    ['/shop', 'shop'],
    ['/product/:id', 'product'],
    ['/about', 'about'],
    ['/contact', 'contact'],
    ['/track', 'track'],
    ['/account', 'account'],
    ['/checkout', 'checkout'],
    ['/order/:id', 'orderPage'],
    ['/wishlist', 'wishlist'],
    ['/reset', 'reset'],
    ['/privacy', 'legal'],
    ['/terms', 'legal'],
    ['/shipping-returns', 'legal'],
  ];

  function matchRoute(pathname) {
    const clean = pathname.replace(/\/+$/, '') || '/';
    for (const [pattern, name] of ROUTES) {
      const keys = [];
      const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
      const m = clean.match(re);
      if (m) return { name, params: Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
    }
    return { name: 'notFound', params: {} };
  }

  function go(url, { replace = false } = {}) {
    const u = new URL(url, location.origin);
    if (u.origin !== location.origin) { location.href = url; return; }
    const next = u.pathname + u.search + u.hash;
    if (next === location.pathname + location.search + location.hash) return;
    history[replace ? 'replaceState' : 'pushState'](null, '', next);
    render();
  }

  function markNav() {
    const path = location.pathname;
    $$('[data-link]').forEach((a) => {
      const link = a.dataset.link;
      const active = link === '/' ? path === '/' : path.startsWith(link);
      if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  async function render() {
    const id = ++S.renderId;
    const { name, params } = matchRoute(location.pathname);
    const app = $('#app');
    closeBag(true);
    closeOverlays();
    app.innerHTML = `<div class="wrap loading" aria-busy="true"><div class="skeleton-line"></div><div class="skeleton-line short"></div><div class="skeleton-line"></div></div>`;
    try {
      const view = await PAGES[name](params);
      if (id !== S.renderId) return;  // a newer navigation won
      app.innerHTML = view.html;
      app.classList.remove('enter');
      void app.offsetWidth;
      app.classList.add('enter');
      setSeo({ title: view.title, description: view.description, path: view.path, robots: view.robots });
      setJsonLd(view.jsonLd || null);
      markNav();
      window.scrollTo(0, 0);
      observeReveals();
      view.after?.();
      document.documentElement.dataset.route = name;
    } catch (err) {
      if (id !== S.renderId) return;
      document.documentElement.dataset.route = `${name}:error`;
      console.error('[render]', err);
      app.innerHTML = `<section class="wrap"><div class="empty"><h2>We hit a snag</h2><p>${esc(err.message)}</p><a class="btn btn-ink" href="/">Back to home</a></div></section>`;
    }
  }

  /* =========================================================
     Bag & totals
     ========================================================= */
  const lineKey = (id, color) => `${id}::${color}`;
  const subtotal = () => S.bag.reduce((s, l) => s + l.price * l.qty, 0);

  function totals() {
    const sub = subtotal();
    const pct = S.promo?.percent || 0;
    const discount = Math.round((sub * pct) / 100);
    const { freeOver, fee } = S.site.shipping;
    const shipping = sub - discount >= freeOver ? 0 : fee;
    const fees = (S.opts.giftWrap ? S.site.fees.giftWrap : 0) + (S.opts.cod ? S.site.fees.cod : 0);
    return { sub, discount, shipping, fees, total: sub - discount + shipping + fees, freeOver };
  }

  function persistBag() {
    store.set('cc-bag', S.bag);
    store.set('cc-promo', S.promo);
    const count = S.bag.reduce((n, l) => n + l.qty, 0);
    ['#bagCount', '#tabCount'].forEach((sel) => { const el = $(sel); el.textContent = count; el.dataset.zero = String(!count); });
  }

  function bump() {
    const b = $('#bagBtn');
    b.classList.remove('bump');
    void b.offsetWidth;
    b.classList.add('bump');
  }

  function addToBag(p, colorIdx, qty, origin) {
    const color = p.colors[colorIdx] || p.colors[0];
    if (!color || color.stock < 1) { toast('That colour is sold out right now.'); return; }
    const key = lineKey(p.id, color.name);
    const line = S.bag.find((l) => l.key === key);
    const current = line ? line.qty : 0;
    const allowed = Math.max(0, Math.min(10, color.stock) - current);
    if (!allowed) { toast(`You already have all ${color.stock} left in ${color.name}.`); return; }
    const add = Math.min(qty, allowed);
    if (line) line.qty += add;
    else S.bag.push({ key, id: p.id, name: p.name, price: p.price, image: p.images[0], color: color.name, stock: color.stock, qty: add });
    persistBag();
    bump();
    if (origin) burst(origin.x, origin.y);
    toast(add < qty ? `Added ${add} — that's all we have in ${color.name}.` : `${p.name} (${color.name}) is in your bag ✓`);
  }

  function bagSummaryHTML() {
    const t = totals();
    const freeMsg = t.sub >= t.freeOver
      ? '🎉 You unlocked <b>free shipping</b>!'
      : `Add <b>${money(t.freeOver - t.sub)}</b> more for free shipping`;
    return {
      bar: `<div>${freeMsg}</div><div class="ship-track"><div class="ship-fill" style="width:${Math.min(100, (t.sub / t.freeOver) * 100)}%"></div></div>`,
      t,
    };
  }

  function sumsHTML(t) {
    return `
      <div class="sums">
        <div><span>Subtotal (incl. GST)</span><span>${money(t.sub)}</span></div>
        ${t.discount ? `<div class="disc"><span>Promo ${esc(S.promo.code)}</span><span>−${money(t.discount)}</span></div>` : ''}
        <div><span>Shipping</span><span>${t.shipping ? money(t.shipping) : 'Free'}</span></div>
        ${t.fees ? `<div><span>Gift wrap &amp; COD fees</span><span>${money(t.fees)}</span></div>` : ''}
        <div class="grand"><span>Total</span><span>${money(t.total)}</span></div>
      </div>`;
  }

  function promoBlockHTML() {
    return `
      <div class="promo">
        <input id="promoIn" class="input" placeholder="Promo code" aria-label="Promo code" autocomplete="off" value="${S.promo ? esc(S.promo.code) : ''}">
        <button class="btn btn-ghost" type="button" data-action="promo-apply">Apply</button>
      </div>
      <p class="promo-msg ${S.promo ? 'ok' : ''}" id="promoMsg">${S.promo ? `✓ ${esc(S.promo.label)}` : ''}</p>`;
  }

  function renderBag() {
    const { bar, t } = bagSummaryHTML();
    $('#shipBar').innerHTML = bar;
    if (!S.bag.length) {
      $('#bagBody').innerHTML = `<div class="bag-empty"><strong>Your bag is feeling lonely 🥲</strong>Start with a best seller and build your everyday set.</div>`;
      $('#bagFoot').innerHTML = `<a class="btn btn-ink block" href="/shop" data-action="bag-close">Browse the shop →</a>`;
      return;
    }
    $('#bagBody').innerHTML = S.bag.map((l) => `
      <div class="bag-line">
        <img src="${esc(l.image)}" alt="">
        <div>
          <h4>${esc(l.name)}</h4>
          <div class="meta">${esc(l.color)} · ${money(l.price)} each</div>
          <div class="row2">
            <div class="mini">
              <button type="button" data-action="line" data-op="dec" data-key="${esc(l.key)}" aria-label="Decrease">−</button>
              <span>${l.qty}</span>
              <button type="button" data-action="line" data-op="inc" data-key="${esc(l.key)}" aria-label="Increase">+</button>
              <button type="button" class="mini-rm" data-action="line" data-op="rm" data-key="${esc(l.key)}">Remove</button>
            </div>
            <strong>${money(l.price * l.qty)}</strong>
          </div>
        </div>
      </div>`).join('');
    $('#bagFoot').innerHTML = `
      ${promoBlockHTML()}
      ${sumsHTML(t)}
      <a class="btn btn-grad block" href="/checkout" data-action="bag-close">Checkout · ${money(t.total)}</a>
      <button class="link-btn" type="button" data-action="clear-bag">Clear bag</button>`;
  }

  function openBag() {
    renderBag();
    $('#drawer').hidden = false;
    syncScrollLock();
    $('#drawer .close').focus();
  }

  function closeBag(silent = false) {
    if ($('#drawer').hidden) return;
    $('#drawer').hidden = true;
    syncScrollLock();
    if (!silent) $('#bagBtn').focus();
  }

  function closeOverlays() { /* reserved for future modals */ }

  function syncScrollLock() {
    document.body.style.overflow = $('#drawer').hidden ? '' : 'hidden';
  }

  async function applyPromo() {
    const code = ($('#promoIn')?.value || '').trim().toUpperCase();
    const msg = $('#promoMsg');
    if (!code) { S.promo = null; persistBag(); refreshTotals(); return; }
    try {
      const r = await api(`/api/promos/check?code=${encodeURIComponent(code)}`);
      if (r.valid) {
        S.promo = { code: r.code, percent: r.percent, label: r.label };
        toast(`🎟️ ${r.code} applied`);
      } else {
        S.promo = null;
        if (msg) { msg.className = 'promo-msg bad'; msg.textContent = 'That code isn’t active right now.'; }
      }
    } catch (err) {
      toast(err.message);
    }
    persistBag();
    refreshTotals();
  }

  // Re-draws whichever summary is on screen (drawer or checkout).
  function refreshTotals() {
    if (!$('#drawer').hidden) renderBag();
    if (location.pathname === '/checkout') render();
  }

  /* =========================================================
     Pages
     ========================================================= */
  const words = (text, start = 0) =>
    text.split(' ').map((w, i) => `<span class="word" style="--i:${start + i}">${esc(w)}</span>`).join(' ');

  const card = (p, i = 0) => {
    const badgeCls = p.isNew ? 'new' : p.badge === 'Trending' ? 'trend' : '';
    const dots = p.colors.slice(0, 4).map((c) => `<span class="swatch" style="background:${esc(c.hex)}" title="${esc(c.name)}"></span>`).join('');
    const soldOut = p.stock === 0;
    const wished = isWished(p.id);
    return `
      <a class="card" href="/product/${esc(p.id)}" data-reveal style="--d:${Math.min(i, 8) * 70}ms" aria-label="${esc(p.name)}">
        <div class="card-media">
          ${p.badge ? `<span class="pill-badge ${badgeCls}">${esc(p.badge)}</span>` : ''}
          ${soldOut ? '<span class="urgent">Sold out</span>' : p.stock <= 5 ? `<span class="urgent">Only ${p.stock} left</span>` : ''}
          <img class="main" src="${esc(p.images[0])}" alt="${esc(p.name)}" loading="lazy" width="600" height="600">
          <img class="alt" src="${esc(p.images[1] || p.images[0])}" alt="" aria-hidden="true" loading="lazy" width="600" height="600">
          <span class="wish-btn ${wished ? 'on' : ''}" role="button" tabindex="0" data-action="wish" data-id="${esc(p.id)}" aria-pressed="${wished}" aria-label="Save ${esc(p.name)}">♥</span>
          <span class="quick-add">View piece →</span>
        </div>
        <div class="card-body">
          <div class="row"><span class="cat">${esc(p.category)}</span><span class="rating">★ ${Number(p.rating).toFixed(1)} <small>(${p.reviews})</small></span></div>
          <h3>${esc(p.name)}</h3>
          <p class="tagline">${esc(p.tagline)}</p>
          <div class="row price-row">
            <span class="price">${money(p.price)}</span>
            ${p.compareAt ? `<s class="price-old">${money(p.compareAt)}</s>` : ''}
            <span class="swatches">${dots}</span>
          </div>
        </div>
      </a>`;
  };

  const skeleton = () => `<div class="skeleton" aria-hidden="true"><div class="sk-img"></div><div class="sk-line"></div><div class="sk-line short"></div></div>`;

  async function home() {
    const s = S.site;
    const drop = s.drop || {};
    const featured = S.products.slice(0, 4);
    return {
      title: '',
      description: s.brand?.tagline,
      html: `
      <section class="hero"><div class="wrap hero-grid">
        <div>
          <span class="eyebrow">✦ New drops every month</span>
          <h1>${words('Everyday carry,', 0)} <span class="gradient-text">${words('engineered', 2)}</span> ${words('to last.', 3)}</h1>
          <p class="lede" data-reveal>Titanium, leather, enamel and smart tech, made in small numbered runs. Prices include GST.</p>
          <div class="hero-cta" data-reveal style="--d:200ms">
            <a class="btn btn-ink" href="/shop">Shop the collection →</a>
            <a class="btn btn-ghost" href="/about">Our story</a>
          </div>
          <div class="hero-proof" data-reveal style="--d:300ms">
            <div class="avatars"><span style="background:#6D28D9">PK</span><span style="background:#FF3D7F">DS</span><span style="background:#0B0B0F">MT</span><span style="background:#22C55E">AR</span></div>
            <div><div class="stars" aria-label="Rated 4.8 out of 5">★★★★★ <b style="color:var(--ink)">4.8</b></div><span>Loved by 12,000+ carriers</span></div>
          </div>
        </div>
        <div class="hero-visual" data-reveal>
          <div class="blob" aria-hidden="true"></div>
          <img src="/media/kc-001/1" alt="Aerospace Titanium Carabiner illustration" width="600" height="600">
          <div class="sticker" aria-hidden="true"><svg viewBox="0 0 120 120" style="width:100%;height:100%">
            <defs><path id="ring" d="M60,60 m-44,0 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0"/></defs>
            <text font-size="11.5" font-weight="700" letter-spacing="2.2" fill="#0B0B0F"><textPath href="#ring">NEW DROP · FREE SHIP OVER ₹999 · NEW DROP · </textPath></text>
          </svg></div>
          <div class="hero-chip"><span class="dot-live"></span><div><b>${esc(drop.name || 'Midnight Drop')}</b>Only a few pieces left</div></div>
        </div>
      </div></section>

      <section style="padding-top:1rem"><div class="wrap">
        <div class="drop" data-reveal>
          <div>
            <span class="eyebrow" style="background:rgba(198,244,50,.16);color:#C6F432">● Live now</span>
            <h2>${esc(drop.name || 'Next drop')}</h2>
            <p>Numbered runs, no restocks. When it's gone, it's gone. Early access goes to people on the list.</p>
            <div style="margin-top:1.4rem"><a class="btn btn-grad" href="/shop">Shop the drop →</a></div>
          </div>
          <div class="timer" aria-label="Time remaining">
            <div><strong data-u="d">00</strong><small>Days</small></div>
            <div><strong data-u="h">00</strong><small>Hours</small></div>
            <div><strong data-u="m">00</strong><small>Mins</small></div>
            <div><strong data-u="s">00</strong><small>Secs</small></div>
          </div>
        </div>
      </div></section>

      <section><div class="wrap trust">
        <div class="trust-item" data-reveal><span class="ico">🚚</span><strong>Fast dispatch</strong><span>Shipped within 48 hours</span></div>
        <div class="trust-item" data-reveal style="--d:90ms"><span class="ico">↩️</span><strong>14-day returns</strong><span>Free, no-questions returns</span></div>
        <div class="trust-item" data-reveal style="--d:180ms"><span class="ico">🧾</span><strong>GST invoice</strong><span>Automatic tax invoice on every order</span></div>
        <div class="trust-item" data-reveal style="--d:270ms"><span class="ico">🌱</span><strong>Plastic-free</strong><span>Recyclable packaging, always</span></div>
      </div></section>

      <section><div class="wrap">
        <div class="section-head" data-reveal>
          <div><span class="eyebrow">🔥 Trending now</span><h2 class="section-title">Most carried this week</h2></div>
          <a class="btn btn-ghost" href="/shop">View all pieces →</a>
        </div>
        <div class="grid">${featured.length ? featured.map(card).join('') : '<p class="muted">Pieces are loading…</p>'}</div>
      </div></section>

      <section><div class="wrap">
        <div class="section-head" data-reveal><div><span class="eyebrow">Carrier love</span><h2 class="section-title">Real carries, real reviews</h2></div></div>
        <div class="reviews">
          ${(s.testimonials || []).map((r, i) => `
            <article class="review" data-reveal style="--d:${i * 80}ms">
              <div class="stars" aria-label="${r.rating} out of 5">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</div>
              <p>“${esc(r.text)}”</p>
              <footer><span class="who">${esc(initials(r.name))}</span><div><b>${esc(r.name)}</b><small>${esc(r.handle)}</small></div></footer>
            </article>`).join('')}
        </div>
      </div></section>

      <section><div class="wrap">
        <div class="cta-band" data-reveal>
          <h2>Your keys deserve <span class="gradient-text">better.</span></h2>
          <p>Get early access to every drop. Use <b>GEN10</b> for 10% off your first order.</p>
          <form class="inline-form" id="newsletterForm" novalidate>
            <label class="sr-only" for="nlEmail">Email</label>
            <input id="nlEmail" name="email" type="email" class="input" placeholder="you@email.com" autocomplete="email" required>
            <input class="hp" name="company" tabindex="-1" autocomplete="off" aria-hidden="true">
            <button class="btn btn-grad" type="submit">Join the list →</button>
          </form>
          <p class="small muted" style="margin-top:.8rem"><a href="/shop">or start shopping →</a></p>
        </div>
      </div></section>`,
    };
  }

  async function shop() {
    const sp = new URLSearchParams(location.search);
    if (sp.get('q')) S.filter.search = sp.get('q').slice(0, 80);
    if (sp.get('cat')) S.filter.category = sp.get('cat');
    const cats = ['All', ...S.categories];
    return {
      title: 'Shop',
      description: 'Shop titanium carabiners, leather loops, enamel charms, paracord lanyards and NFC keychains.',
      path: '/shop',
      html: `
      <div class="wrap shop-head">
        <span class="eyebrow">The shop</span>
        <h1 class="section-title" style="margin-top:1rem">Find your <span class="gradient-text">everyday</span> piece.</h1>
        <div class="toolbar">
          <div class="chips" role="group" aria-label="Filter by category">
            ${cats.map((c) => `<button class="chip" type="button" data-action="cat" data-cat="${esc(c)}" aria-pressed="${S.filter.category === c}">${esc(c)}</button>`).join('')}
          </div>
          <div class="tools">
            <label class="search-wrap">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
              <span class="sr-only">Search pieces</span>
              <input id="q" class="field" type="search" placeholder="Search keychains…" autocomplete="off" value="${esc(S.filter.search)}">
            </label>
            <select id="sort" class="field" aria-label="Sort products">
              <option value="featured" ${S.filter.sort === 'featured' ? 'selected' : ''}>Most loved</option>
              <option value="newest" ${S.filter.sort === 'newest' ? 'selected' : ''}>New drops</option>
              <option value="rating" ${S.filter.sort === 'rating' ? 'selected' : ''}>Top rated</option>
              <option value="price-asc" ${S.filter.sort === 'price-asc' ? 'selected' : ''}>Price: low to high</option>
              <option value="price-desc" ${S.filter.sort === 'price-desc' ? 'selected' : ''}>Price: high to low</option>
            </select>
          </div>
        </div>
        <p id="count" class="muted small" style="margin-bottom:1rem"></p>
        <div id="grid" class="grid">${Array.from({ length: 6 }, skeleton).join('')}</div>
      </div>`,
      after: refreshShop,
    };
  }

  async function refreshShop() {
    const grid = $('#grid');
    if (!grid) return;
    const id = ++S.reqId;
    const params = new URLSearchParams({ sort: S.filter.sort });
    if (S.filter.category !== 'All') params.set('category', S.filter.category);
    if (S.filter.search) params.set('search', S.filter.search);
    try {
      const { products, count } = await api(`/api/products?${params}`);
      if (id !== S.reqId || !$('#grid')) return;
      $('#count').textContent = `${count} piece${count === 1 ? '' : 's'}`;
      grid.innerHTML = products.length ? products.map(card).join('') : `
        <div class="empty"><h3>Nothing matched that vibe.</h3>
        <p>Try a different search, or <button class="link-btn" type="button" data-action="cat" data-cat="All">clear filters</button>.</p></div>`;
      observeReveals();
    } catch (err) {
      if (id === S.reqId) grid.innerHTML = `<div class="empty"><h3>Couldn't load pieces</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  async function product({ id }) {
    const [p, rv] = await Promise.all([
      api(`/api/products/${encodeURIComponent(id)}`),
      api(`/api/products/${encodeURIComponent(id)}/reviews`),
    ]);
    S.reviews = rv;
    S.pdp = p;
    S.gallery = 0;
    S.color = 0;
    S.qty = 1;
    const related = S.products.filter((x) => x.id !== p.id && x.category === p.category).slice(0, 4);
    const pick = related.length ? related : S.products.filter((x) => x.id !== p.id).slice(0, 4);
    return {
      title: p.name,
      description: p.tagline,
      path: `/product/${p.id}`,
      jsonLd: {
        '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.description,
        image: p.images.map((src) => `${location.origin}${src}`), brand: { '@type': 'Brand', name: 'Carry Co.' },
        offers: { '@type': 'Offer', priceCurrency: 'INR', price: p.price, availability: p.stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' },
        aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.reviews },
      },
      html: `
      <div class="wrap">
        <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/shop">Shop</a> / <span>${esc(p.name)}</span></nav>
        <div class="detail detail-page">
          <div>
            <div class="stage" id="stage" title="Click to zoom">
              <img id="mainImg" src="${esc(p.images[0])}" alt="${esc(p.name)} view 1" width="600" height="600">
              ${p.images.length > 1 ? `
                <button class="nav-arrow prev" type="button" data-action="img-step" data-step="-1" aria-label="Previous photo">‹</button>
                <button class="nav-arrow next" type="button" data-action="img-step" data-step="1" aria-label="Next photo">›</button>` : ''}
            </div>
            <div class="thumbs">
              ${p.images.map((src, i) => `<button class="thumb" type="button" data-action="img" data-i="${i}" aria-current="${i === 0}" aria-label="Photo ${i + 1}"><img src="${esc(src)}" alt="" width="72" height="72"></button>`).join('')}
            </div>
          </div>
          <div class="info">
            <div class="row"><span class="cat">${esc(p.category)}</span><span class="rating">★ ${Number(p.rating).toFixed(1)} <small>(${p.reviews} reviews)</small></span></div>
            <h1 class="pdp-title">${esc(p.name)}</h1>
            <p class="tagline">${esc(p.tagline)}</p>
            <div class="row price-row"><span class="price">${money(p.price)}</span>${p.compareAt ? `<s class="price-old">${money(p.compareAt)}</s>` : ''}<span class="small muted">incl. GST</span></div>
            <p class="desc">${esc(p.description)}</p>

            <div class="label">Finish <strong id="colorName">${esc(p.colors[0]?.name || '')}</strong></div>
            <div class="colors" role="group" aria-label="Choose finish">
              ${p.colors.map((c, i) => `
                <button class="color-pill" type="button" data-action="color" data-i="${i}" aria-pressed="${i === 0}" ${c.stock === 0 ? 'disabled' : ''}>
                  <i style="background:${esc(c.hex)}"></i>${esc(c.name)}${c.stock === 0 ? ' · sold out' : ''}
                </button>`).join('')}
            </div>
            <p class="stock-line" id="stockLine"></p>
            <form id="notifyForm" class="notify" hidden novalidate>
              <p class="small">This finish is sold out. Get an email the moment it's back.</p>
              <input type="hidden" name="colorName">
              <div class="notify-row"><input name="email" type="email" class="input" placeholder="you@email.com" required autocomplete="email"><button class="btn btn-ink" type="submit">Notify me</button></div>
            </form>

            <div class="buy">
              <div class="qty" role="group" aria-label="Quantity">
                <button type="button" data-action="qty" data-op="-1" aria-label="Decrease quantity">−</button>
                <span id="qtyVal" aria-live="polite">1</span>
                <button type="button" data-action="qty" data-op="1" aria-label="Increase quantity">+</button>
              </div>
              <button class="btn btn-grad" type="button" id="addBtn" data-action="add-bag">Add to bag · <span id="addTotal">${money(p.price)}</span></button>
            </div>
            ${wishShareHTML(p)}
            <div class="perks"><span>🚚 Free shipping over ₹999</span><span>↩︎ 14-day returns</span><span>🧾 GST invoice included</span></div>

            <div class="label">Why you'll love it</div>
            <ul class="highlights">${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>

            <div class="label">Specifications</div>
            <table class="specs"><tbody>
              ${Object.entries(p.specifications).map(([k, v]) => `<tr><th>${esc(k[0].toUpperCase() + k.slice(1))}</th><td>${esc(v)}</td></tr>`).join('')}
            </tbody></table>
          </div>
        </div>

        ${reviewsHTML(p)}

        ${pick.length ? `
          <section class="related" style="padding-top:3rem">
            <div class="section-head"><div><span class="eyebrow">Pair it with</span><h2 class="section-title">You might also like</h2></div></div>
            <div class="grid">${pick.map(card).join('')}</div>
          </section>` : ''}
      </div>`,
      after: refreshPdpPanel,
    };
  }


  /* ---------- Wishlist, reviews, share, payment options ---------- */
  const wishIds = () => store.get('cc-wish', []);
  function isWished(id) { return wishIds().includes(id); }
  function toggleWish(id) {
    const next = isWished(id) ? wishIds().filter((x) => x !== id) : [...wishIds(), id];
    store.set('cc-wish', next);
    const on = next.includes(id);
    toast(on ? 'Saved to your wishlist ♥' : 'Removed from your wishlist');
    $$('[data-action="wish"]').filter((el) => el.dataset.id === id).forEach((el) => {
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', String(on));
      const label = el.querySelector('span');
      if (label) label.textContent = on ? 'Saved' : 'Save';
    });
  }

  function socialHTML() {
    return (S.site.social || []).map((x) =>
      `<a href="${esc(x.url)}" target="_blank" rel="noopener me" aria-label="${esc(x.name)}">${esc(x.name)}</a>`).join('');
  }

  function wishShareHTML(p) {
    const url = encodeURIComponent(`${location.origin}/product/${p.id}`);
    const text = encodeURIComponent(`${p.name} — Carry Co.`);
    const on = isWished(p.id);
    return `
      <div class="pdp-tools">
        <button type="button" class="wish-pdp ${on ? 'on' : ''}" data-action="wish" data-id="${esc(p.id)}" aria-pressed="${on}"><span aria-hidden="true">♥</span> <span>${on ? 'Saved' : 'Save'}</span></button>
        <a class="share" href="https://wa.me/?text=${text}%20${url}" target="_blank" rel="noopener">WhatsApp</a>
        <a class="share" href="https://twitter.com/intent/tweet?text=${text}&url=${url}" target="_blank" rel="noopener">Post on X</a>
        <button type="button" class="share" data-action="copy-link">Copy link</button>
      </div>`;
  }

  const starsHTML = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

  function reviewsHTML(p) {
    const rv = S.reviews || { summary: { count: 0, average: 0, distribution: [] }, reviews: [] };
    const sum = rv.summary;
    const bars = sum.distribution.map((d) =>
      `<li><span>${d.stars}★</span><div class="bar"><i style="width:${sum.count ? (d.count / sum.count) * 100 : 0}%"></i></div><span>${d.count}</span></li>`).join('');
    return `
      <section class="reviews-block" id="reviews">
        <div class="section-head"><div>
          <span class="eyebrow">Reviews</span>
          <h2 class="section-title">${sum.count ? `${sum.average.toFixed(1)} out of 5` : 'Be the first to review'}</h2>
          <p class="muted small">${sum.count} approved review${sum.count === 1 ? '' : 's'}</p>
        </div></div>
        <div class="rv-grid">
          <div>
            ${rv.reviews.length ? rv.reviews.map((r) => `
              <article class="rv"><div class="stars">${starsHTML(r.rating)}</div><h4>${esc(r.title)}</h4><p>${esc(r.body)}</p>
              <small class="muted">${esc(r.name)}${r.verified ? ' · ✓ Verified buyer' : ''}</small></article>`).join('')
              : '<p class="muted">No reviews yet. Bought it? Tell others how it feels.</p>'}
            <ul class="rating-bars">${bars}</ul>
          </div>
          <form id="reviewForm" class="form-card" novalidate>
            <h3 style="font-size:1.15rem;margin-bottom:.8rem">Write a review</h3>
            <fieldset class="stars-input"><legend class="lbl">Rating</legend>
              ${[5, 4, 3, 2, 1].map((n) => `<label><input type="radio" name="rating" value="${n}" ${n === 5 ? 'checked' : ''}><span>${n}★</span></label>`).join('')}
            </fieldset>
            <label class="lbl">Name<input name="name" class="input" required maxlength="60" autocomplete="name"></label>
            <label class="lbl" style="margin-top:.7rem">Email (never shown)<input name="email" type="email" class="input" required autocomplete="email"></label>
            <label class="lbl" style="margin-top:.7rem">Title<input name="title" class="input" required maxlength="80"></label>
            <label class="lbl" style="margin-top:.7rem">Review<textarea name="body" class="input" required minlength="10" maxlength="1000"></textarea></label>
            <input type="hidden" name="productId" value="${esc(p.id)}">
            <div class="form-foot"><span class="muted small">Reviews are checked before publishing.</span><button class="btn btn-ink" type="submit">Submit review</button></div>
          </form>
        </div>
      </section>`;
  }

  function paymentOptionsHTML() {
    const codBlock = S.site.codEnabled
      ? `<label class="opt"><input type="radio" name="paymentMethod" value="cod" ${S.opts.cod ? 'checked' : ''}>
           <span><b>Cash on delivery</b><small>+ ${money(S.site.fees.cod)} handling · orders up to ${money(S.site.codMax)}</small></span></label>`
      : '';
    return `
      <fieldset class="payment-opts"><legend class="lbl">Payment</legend>
        <label class="opt"><input type="radio" name="paymentMethod" value="online" ${S.opts.cod ? '' : 'checked'}>
          <span><b>UPI, cards, netbanking &amp; wallets</b><small>Secured by Razorpay</small></span></label>
        ${codBlock}
      </fieldset>
      <label class="opt"><input type="checkbox" name="giftWrap" ${S.opts.giftWrap ? 'checked' : ''}>
        <span><b>Gift wrap it 🎁</b><small>+ ${money(S.site.fees.giftWrap)} · includes a note card</small></span></label>`;
  }

  function refreshCheckoutTotals() {
    const t = totals();
    const box = $('#sumTotals');
    if (box) box.innerHTML = sumsHTML(t);
    const btn = $('#payBtn');
    if (btn) btn.textContent = `Pay ${money(t.total)} →`;
  }

  async function submitForgot(form) {
    try {
      await api('/api/auth/forgot', { method: 'POST', body: { email: form.elements.email.value } });
      toast('If that email has an account, a reset link is on its way.');
      form.reset();
    } catch (err) { toast(err.message); }
  }

  async function submitReset(form) {
    try {
      await api('/api/auth/reset', { method: 'POST', body: { token: form.elements.token.value, password: form.elements.password.value } });
      toast('Password updated. Please log in.');
      go('/account');
    } catch (err) { toast(err.message); }
  }

  async function submitReview(form) {
    const pid = form.elements.productId.value;
    const body = Object.fromEntries(new FormData(form));
    body.rating = Number(body.rating);
    delete body.productId;
    try {
      await api(`/api/products/${encodeURIComponent(pid)}/reviews`, { method: 'POST', body });
      toast('Thanks! Your review is in our queue.');
      form.reset();
    } catch (err) {
      if (err.details) fieldErrors(form, err.details);
      toast(err.message);
    }
  }

  async function submitNotify(form) {
    try {
      await api(`/api/products/${encodeURIComponent(S.pdp.id)}/notify`, {
        method: 'POST', body: { email: form.elements.email.value, colorName: form.elements.colorName.value },
      });
      form.innerHTML = '<p class="success-line">✓ We’ll email you the moment it’s back.</p>';
    } catch (err) { toast(err.message); }
  }

  async function wishlistPage() {
    const ids = wishIds();
    const items = S.products.filter((p) => ids.includes(p.id));
    return {
      title: 'Your wishlist', description: 'Pieces you saved to your Carry Co. wishlist.', path: '/wishlist', robots: 'noindex,follow',
      html: `<div class="wrap" style="padding-top:3.6rem"><span class="eyebrow">Saved</span>
        <h1 class="section-title">Your <span class="gradient-text">wishlist.</span></h1>
        ${items.length ? `<div class="grid" style="margin-top:2rem">${items.map(card).join('')}</div>`
          : '<div class="empty"><h3>Nothing saved yet</h3><p>Tap the ♥ on any piece to keep it here.</p><a class="btn btn-ink" href="/shop">Browse pieces →</a></div>'}
      </div>`,
    };
  }

  async function resetPage() {
    const token = new URLSearchParams(location.search).get('token') || '';
    return {
      title: 'Reset password', description: 'Choose a new password for your Carry Co. account.', path: '/reset', robots: 'noindex,nofollow',
      html: `<div class="wrap narrow" style="padding-top:3.6rem"><span class="eyebrow">Password</span>
        <h1 class="section-title">Choose a new <span class="gradient-text">password.</span></h1>
        <form id="resetForm" class="form-card auth-form" novalidate>
          <input type="hidden" name="token" value="${esc(token)}">
          <label class="lbl" for="newPass">New password (8+ characters)</label>
          <input id="newPass" name="password" type="password" class="input" minlength="8" required autocomplete="new-password">
          <div class="form-foot"><span></span><button class="btn btn-ink" type="submit">Save password →</button></div>
        </form></div>`,
    };
  }

  function refreshPdpPanel() {
    const p = S.pdp;
    if (!p || !$('#stockLine')) return;
    const c = p.colors[S.color];
    const left = c?.stock ?? 0;
    const stockLine = $('#stockLine');
    if (left === 0) { stockLine.className = 'stock-line'; stockLine.textContent = 'Sold out in this finish. Try another colour.'; }
    else if (left <= 5) { stockLine.className = 'stock-line'; stockLine.textContent = `🔥 Only ${left} left in ${c.name}`; }
    else { stockLine.className = 'stock-line ok'; stockLine.textContent = '✓ In stock · ships within 48 hours'; }
    $('#colorName').textContent = c.name;
    $('#qtyVal').textContent = S.qty;
    $('#addTotal').textContent = money(p.price * S.qty);
    const btn = $('#addBtn');
    btn.disabled = left === 0;
    const notify = $('#notifyForm');
    if (notify) { notify.hidden = left !== 0; notify.elements.colorName.value = c.name; }
    if (left === 0) btn.firstChild.textContent = 'Sold out';
  }

  function refreshGallery() {
    const p = S.pdp;
    const img = $('#mainImg');
    img.classList.remove('swap');
    void img.offsetWidth;
    img.src = p.images[S.gallery];
    img.alt = `${p.name} view ${S.gallery + 1}`;
    img.classList.add('swap');
    $('#stage').classList.remove('zoomed');
    $$('.thumb').forEach((t, i) => t.setAttribute('aria-current', String(i === S.gallery)));
  }

  async function about() {
    const s = S.site;
    const stats = (s.stats || []).map((st, i) => `
      <div class="stat" data-reveal style="--d:${i * 80}ms">
        <strong data-count="${st.value}" data-dec="${st.decimals || 0}" data-suffix="${esc(st.suffix || '')}">0</strong>
        <span>${esc(st.label)}</span>
      </div>`).join('');
    return {
      title: 'About',
      description: 'The story behind Carry Co.: small batches, honest materials and everyday carry that lasts.',
      path: '/about',
      html: `
      <div class="wrap page-hero">
        <span class="eyebrow" data-reveal>Our story</span>
        <h1 data-reveal style="--d:80ms">We make the <span class="gradient-text">small stuff</span> feel big.</h1>
        <p class="lede" data-reveal style="--d:160ms;max-width:620px;font-size:1.12rem;color:var(--muted)">Carry Co. started with a sketchbook and a pile of offcuts. Today we design the pieces people touch every single day.</p>
      </div>
      <section class="wrap" style="padding-top:2.5rem"><div class="story">
        <div data-reveal><h2 class="section-title" style="font-size:clamp(2rem,4vw,3rem)">Built in small batches, for real daily wear.</h2></div>
        <div data-reveal style="--d:120ms">
          <p>Every piece starts as a rough sketch and ends as something you reach for without thinking. We test each design the way life tests it: drops on concrete, keys in tight pockets, and a little rain.</p>
          <p>We release numbered runs on purpose. It keeps your EDC personal, keeps our makers busy, and means nothing gets dumped on a clearance rack.</p>
        </div>
      </div></section>
      <section class="wrap" style="padding-top:1rem"><div class="stats">${stats}</div></section>
      <section class="wrap"><div class="section-head" data-reveal><div><span class="eyebrow">What we stand for</span><h2 class="section-title">Four promises.</h2></div></div>
        <div class="values">${(s.values || []).map((v, i) => `
          <article class="value" data-reveal style="--d:${i * 90}ms"><span class="num">0${i + 1}</span><h3>${esc(v.title)}</h3><p>${esc(v.text)}</p></article>`).join('')}
        </div></section>
      <section class="wrap"><div class="section-head" data-reveal><div><span class="eyebrow">The journey</span><h2 class="section-title">How we got here.</h2></div></div>
        <div class="timeline" data-reveal>
          <div><strong>2023</strong> — First titanium carabiner sketched on a kitchen table.</div>
          <div><strong>2024</strong> — Our first numbered drop sold out in 36 hours.</div>
          <div><strong>2025</strong> — Smart NFC line launched with plastic-free packaging.</div>
          <div><strong>2026</strong> — Passed 12,000 carriers and still counting.</div>
        </div></section>
      <section class="wrap"><div class="section-head" data-reveal><div><span class="eyebrow">The makers</span><h2 class="section-title">The people behind the pieces.</h2></div></div>
        <div class="team">${(s.team || []).map((m, i) => `
          <div class="member" data-reveal style="--d:${i * 100}ms"><div class="avatar">${esc(m.initials || initials(m.name))}</div><h3>${esc(m.name)}</h3><span>${esc(m.role)}</span></div>`).join('')}
        </div></section>
      <section class="wrap"><div class="cta-band" data-reveal>
        <h2>Ready to <span class="gradient-text">carry it?</span></h2>
        <p>Browse the current drop or tell us what you're dreaming up.</p>
        <a class="btn btn-grad" href="/shop">Shop the drop →</a>
        <a class="btn btn-ghost" href="/contact">Contact us</a>
      </div></section>`,
      after: observeCounters,
    };
  }

  async function contact() {
    S.topic = 'General';
    const topics = ['General', 'Order help', 'Wholesale', 'Custom engraving', 'Collab'];
    const faqs = S.site.faqs || [];
    return {
      title: 'Contact',
      description: 'Contact Carry Co. for order help, custom engraving, wholesale or collabs.',
      path: '/contact',
      html: `
      <div class="wrap" style="padding-top:3.6rem">
        <span class="eyebrow" data-reveal>Say hi 👋</span>
        <h1 class="section-title" data-reveal style="--d:80ms">Let's talk <span class="gradient-text">keys.</span></h1>
        <p class="lede" data-reveal style="--d:140ms;color:var(--muted);max-width:560px;margin-bottom:2.4rem">Order help, custom engraving, wholesale or a collab idea. We reply within one business day, usually faster on WhatsApp.</p>
        <div class="contact-grid">
          <div class="form-card" id="formCard" data-reveal>
            <h2>Send us a message</h2>
            <p class="muted small">No spam. Ever.</p>
            <form id="contactForm" novalidate>
              <div class="topics" role="group" aria-label="What's this about?" style="margin-top:1.3rem">
                ${topics.map((t, i) => `<button type="button" data-action="topic" data-topic="${esc(t)}" aria-pressed="${i === 0}">${esc(t)}</button>`).join('')}
              </div>
              <div class="form-grid">
                <div><label class="lbl" for="cName">Name</label><input id="cName" name="name" class="input" autocomplete="name" placeholder="Your name"><span class="err" data-err="name"></span></div>
                <div><label class="lbl" for="cEmail">Email</label><input id="cEmail" name="email" type="email" class="input" autocomplete="email" placeholder="you@email.com"><span class="err" data-err="email"></span></div>
                <div class="full"><label class="lbl" for="cMsg">Message</label><textarea id="cMsg" name="message" class="input" placeholder="Tell us what you're carrying…"></textarea><span class="err" data-err="message"></span></div>
                <input class="hp" name="company" tabindex="-1" autocomplete="off" aria-hidden="true">
              </div>
              <div id="turnstileSlot" class="turnstile-slot"></div>
              <div class="form-foot">
                <span class="muted small">We only use your details to reply to you.</span>
                <button class="btn btn-ink" type="submit">Send message →</button>
              </div>
            </form>
          </div>
          <aside class="info-stack" data-reveal style="--d:120ms">
            <a class="info-card" href="https://wa.me/919999999999" target="_blank" rel="noopener" style="background:#25D366;color:#fff">
              <span class="ico" style="background:#fff">💬</span><div><strong style="color:#fff">WhatsApp us</strong><span style="color:#fff;opacity:.9">Fastest route · usually within minutes</span></div>
            </a>
            <a class="info-card" href="mailto:hello@carryco.example"><span class="ico">✉️</span><div><strong>hello@carryco.example</strong><span>For wholesale, collabs and press</span></div></a>
            <div class="info-card"><span class="ico">🕒</span><div><strong>Mon–Sat, 10am–7pm IST</strong><span>Closed Sundays, so we can recharge</span></div></div>
            <div class="info-card"><span class="ico">🎁</span><div><strong>Use GEN10 for 10% off</strong><span>Applies to your first order</span></div></div>
          </aside>
        </div>
        <section class="faq" style="padding-top:0">
          <span class="eyebrow" data-reveal>FAQ</span>
          <h2 class="section-title" data-reveal>Quick answers</h2>
          <div class="faq-list">${faqs.map((f, i) => `
            <details data-reveal style="--d:${i * 60}ms" ${i === 0 ? 'open' : ''}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}
          </div>
        </section>
      </div>`,
      after: () => {
        if (S.site.turnstileSiteKey && $('#turnstileSlot')) {
          $('#turnstileSlot').innerHTML = `<div class="cf-turnstile" data-sitekey="${esc(S.site.turnstileSiteKey)}"></div>`;
          loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js').catch(() => {});
        }
      },
    };
  }

  async function track() {
    const pre = new URLSearchParams(location.search);
    return {
      title: 'Track order',
      description: 'Track your Carry Co. order with your order ID and email.',
      path: '/track',
      html: `
      <div class="wrap narrow" style="padding-top:3.6rem">
        <span class="eyebrow">Order tracking</span>
        <h1 class="section-title">Where's my <span class="gradient-text">order?</span></h1>
        <p class="muted" style="margin:.6rem 0 1.6rem">Enter the order ID from your confirmation email and the email you ordered with.</p>
        <form id="trackForm" class="form-card" novalidate>
          <div class="form-grid">
            <div><label class="lbl" for="tId">Order ID</label><input id="tId" name="orderId" class="input" placeholder="CC…" value="${esc(pre.get('orderId') || '')}" required></div>
            <div><label class="lbl" for="tEmail">Email</label><input id="tEmail" name="email" type="email" class="input" placeholder="you@email.com" required></div>
          </div>
          <div class="form-foot"><span class="muted small">Need help? <a href="/contact">Contact us</a></span><button class="btn btn-ink" type="submit">Track →</button></div>
        </form>
        <div id="trackResult" style="margin-top:1.6rem"></div>
      </div>`,
    };
  }

  const STEPS = [
    { key: 'paid', label: 'Payment confirmed' },
    { key: 'packed', label: 'Packed' },
    { key: 'shipped', label: 'Shipped' },
    { key: 'delivered', label: 'Delivered' },
  ];

  function stepsHTML(status) {
    const order = ['pending_payment', 'paid', 'packed', 'shipped', 'delivered'];
    const current = order.indexOf(status);
    return `<ol class="steps">${STEPS.map((s) => {
      const idx = order.indexOf(s.key);
      const cls = current >= idx ? 'done' : '';
      return `<li class="${cls}"><span class="dot"></span>${esc(s.label)}</li>`;
    }).join('')}</ol>`;
  }

  async function account() {
    await loadMe();
    if (!S.customer) {
      return {
        title: 'Account',
        description: 'Log in to see your Carry Co. orders.',
        path: '/account',
        html: `
        <div class="wrap narrow" style="padding-top:3.6rem">
          <span class="eyebrow">Your account</span>
          <h1 class="section-title">Log in or <span class="gradient-text">join us.</span></h1>
          <div class="tabs" role="tablist">
            <button type="button" role="tab" data-action="auth-tab" data-tab="login" aria-selected="true">Log in</button>
            <button type="button" role="tab" data-action="auth-tab" data-tab="register" aria-selected="false">Create account</button>
          </div>
          <form id="loginForm" class="form-card auth-form" novalidate>
            <label class="lbl" for="lEmail">Email</label><input id="lEmail" name="email" type="email" class="input" autocomplete="email" required>
            <label class="lbl" for="lPass" style="margin-top:1rem">Password</label><input id="lPass" name="password" type="password" class="input" autocomplete="current-password" required>
            <div class="form-foot"><button class="link-btn" type="button" data-action="forgot-toggle">Forgot password?</button><button class="btn btn-ink" type="submit">Log in →</button></div>
          </form>
          <form id="forgotForm" class="form-card auth-form" novalidate hidden>
            <label class="lbl" for="fEmail">Email for your account</label><input id="fEmail" name="email" type="email" class="input" autocomplete="email" required>
            <div class="form-foot"><button class="link-btn" type="button" data-action="forgot-toggle">← Back to log in</button><button class="btn btn-ink" type="submit">Send reset link →</button></div>
          </form>
          <form id="registerForm" class="form-card auth-form" novalidate hidden>
            <label class="lbl" for="rName">Name</label><input id="rName" name="name" class="input" autocomplete="name" required>
            <label class="lbl" for="rEmail" style="margin-top:1rem">Email</label><input id="rEmail" name="email" type="email" class="input" autocomplete="email" required>
            <label class="lbl" for="rPhone" style="margin-top:1rem">Phone (optional)</label><input id="rPhone" name="phone" class="input" autocomplete="tel">
            <label class="lbl" for="rPass" style="margin-top:1rem">Password (8+ characters)</label><input id="rPass" name="password" type="password" class="input" autocomplete="new-password" minlength="8" required>
            <div class="form-foot"><span class="muted small">Track orders and see history.</span><button class="btn btn-ink" type="submit">Create account →</button></div>
          </form>
        </div>`,
      };
    }
    const { orders } = await api('/api/account/orders');
    return {
      title: 'Account',
      description: 'Your Carry Co. orders and account.',
      path: '/account',
      html: `
      <div class="wrap" style="padding-top:3.6rem">
        <div class="section-head">
          <div><span class="eyebrow">Hi, ${esc(S.customer.name.split(' ')[0])} 👋</span><h1 class="section-title" style="margin-top:.8rem">Your <span class="gradient-text">orders</span></h1></div>
          <button class="btn btn-ghost" type="button" data-action="logout">Log out</button>
        </div>
        ${orders.length ? `<div class="order-list">${orders.map((o) => `
          <a class="order-card" href="/order/${esc(o.id)}">
            <div><b>${esc(o.id)}</b><span class="muted small">${esc(new Date(o.createdAt + 'Z').toDateString())} · ${o.items.length} item(s)</span></div>
            <span class="pill-status ${esc(o.status)}">${esc(o.status.replace('_', ' '))}</span>
            <strong>${money(o.total)}</strong>
          </a>`).join('')}</div>`
          : `<div class="empty"><h3>No orders yet</h3><p>Your future carries will show up here.</p><a class="btn btn-ink" href="/shop">Shop now →</a></div>`}
      </div>`,
    };
  }

  async function loadMe() {
    try {
      const { customer } = await api('/api/auth/me');
      S.customer = customer;
    } catch {
      S.customer = null;
    }
    return S.customer;
  }

  async function checkout() {
    await loadMe();
    if (!S.bag.length) {
      return {
        title: 'Checkout',
        path: '/checkout',
        html: `<section class="wrap"><div class="empty"><h2>Your bag is empty</h2><p>Add a piece you love, then come back.</p><a class="btn btn-ink" href="/shop">Shop pieces →</a></div></section>`,
      };
    }
    const c = S.customer || {};
    const t = totals();
    return {
      title: 'Checkout',
      description: 'Secure checkout for Carry Co.',
      path: '/checkout',
      html: `
      <div class="wrap" style="padding-top:3rem">
        <span class="eyebrow">Secure checkout 🔒</span>
        <h1 class="section-title" style="margin:.8rem 0 2rem">Almost <span class="gradient-text">yours.</span></h1>
        <div class="checkout-grid">
          <form id="checkoutForm" class="form-card" novalidate>
            <h2 style="font-size:1.3rem;margin-bottom:1rem">Delivery details</h2>
            <div class="form-grid">
              <div><label class="lbl" for="kName">Full name</label><input id="kName" name="name" class="input" autocomplete="name" value="${esc(c.name || '')}" required></div>
              <div><label class="lbl" for="kEmail">Email</label><input id="kEmail" name="email" type="email" class="input" autocomplete="email" value="${esc(c.email || '')}" required></div>
              <div><label class="lbl" for="kPhone">Phone</label><input id="kPhone" name="phone" class="input" autocomplete="tel" value="${esc(c.phone || '')}" placeholder="+91 98765 43210" required></div>
              <div><label class="lbl" for="kPin">Pincode</label><input id="kPin" name="pincode" class="input" inputmode="numeric" maxlength="6" placeholder="6 digits" required></div>
              <div class="full"><label class="lbl" for="kA1">Address line 1</label><input id="kA1" name="address1" class="input" autocomplete="address-line1" placeholder="House no., street" required></div>
              <div class="full"><label class="lbl" for="kA2">Address line 2 (optional)</label><input id="kA2" name="address2" class="input" autocomplete="address-line2" placeholder="Landmark, area"></div>
              <div><label class="lbl" for="kCity">City</label><input id="kCity" name="city" class="input" autocomplete="address-level2" required></div>
              <div><label class="lbl" for="kState">State</label><input id="kState" name="state" class="input" autocomplete="address-level1" required></div>
            </div>
            ${paymentOptionsHTML()}
            <p class="err" id="checkoutErr" role="alert"></p>
            <div class="form-foot">
              <span class="muted small">Payments are processed securely. You'll get a GST invoice by email.</span>
              <button class="btn btn-grad" type="submit" id="payBtn">Pay ${money(t.total)} →</button>
            </div>
          </form>
          <aside class="summary card-panel">
            <h2 style="font-size:1.2rem;margin-bottom:1rem">Your order</h2>
            ${S.bag.map((l) => `<div class="sum-line"><img src="${esc(l.image)}" alt=""><div><b>${esc(l.name)}</b><span class="muted small">${esc(l.color)} × ${l.qty}</span></div><strong>${money(l.price * l.qty)}</strong></div>`).join('')}
            ${promoBlockHTML()}
            <div id="sumTotals">${sumsHTML(t)}</div>
            <p class="small muted" style="margin-top:.8rem">Prices include GST. Free shipping on orders over ₹999.</p>
          </aside>
        </div>
      </div>`,
      after: () => {
        $('#promoIn')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } });
      },
    };
  }

  async function orderPage({ id }) {
    const q = new URLSearchParams(location.search);
    const saved = S.orders[id] || {};
    let token = q.get('token') || saved.token || '';
    if (q.get('token')) {
      S.orders[id] = { ...saved, token };
      store.set('cc-orders', S.orders);
      history.replaceState(null, '', `/order/${encodeURIComponent(id)}`);
    }
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const { order: o } = await api(`/api/orders/${encodeURIComponent(id)}${qs}`);
    const canPay = o.status === 'pending_payment';
    const canCancel = ['pending_payment', 'paid'].includes(o.status);
    const invoiceUrl = `/api/orders/${encodeURIComponent(id)}/invoice${qs}`;

    const banner = {
      pending_payment: 'Payment pending. Unpaid orders are held for 30 minutes, then released.',
      paid: 'Payment received. We’re packing your order.',
      packed: 'Packed and ready to ship.',
      shipped: `On its way${o.trackingNumber ? ` · ${o.courier || 'Courier'} ${o.trackingNumber}` : ''}.`,
      delivered: 'Delivered. Enjoy your carry! 🎒',
      cancelled: 'This order was cancelled.',
      refunded: 'This order was refunded.',
    }[o.status];

    return {
      title: `Order ${o.id}`,
      description: 'Your Carry Co. order status and invoice.',
      html: `
      <div class="wrap narrow" style="padding-top:3rem">
        <span class="eyebrow">Order ${esc(o.id)}</span>
        <h1 class="section-title" style="margin:.6rem 0 .4rem">${o.status === 'paid' || o.status === 'delivered' || o.status === 'shipped' || o.status === 'packed' ? 'Thank you, <span class="gradient-text">' + esc(o.name.split(' ')[0]) + '</span>!' : 'Your <span class="gradient-text">order</span>'}</h1>
        <p class="banner ${esc(o.status)}">${esc(banner)}</p>
        ${o.status !== 'cancelled' && o.status !== 'refunded' ? stepsHTML(o.status) : ''}

        <div class="card-panel" style="margin-top:1.6rem">
          ${o.items.map((i) => `<div class="sum-line"><div><b>${esc(i.name)}</b><span class="muted small">${esc(i.color)} × ${i.qty}</span></div><strong>${money(i.lineTotal)}</strong></div>`).join('')}
          ${sumsHTML({ sub: o.subtotal, discount: o.discount, shipping: o.shipping, total: o.total })}
          <p class="small muted">Includes GST of ${money(o.gst)}. Ship to: ${esc(o.address.line1)}${o.address.line2 ? ', ' + esc(o.address.line2) : ''}, ${esc(o.address.city)}, ${esc(o.address.state)} ${esc(o.address.pincode)}</p>
        </div>

        <div class="order-actions">
          ${canPay ? (o.paymentProvider === 'razorpay' && saved.payment
            ? `<button class="btn btn-grad" type="button" data-action="pay-now" data-id="${esc(o.id)}">Pay now →</button>`
            : `<button class="btn btn-grad" type="button" data-action="mock-pay" data-id="${esc(o.id)}" data-token="${esc(token)}">Confirm payment (demo) →</button>`) : ''}
          ${o.invoiceNo ? `<a class="btn btn-ghost" href="${esc(invoiceUrl)}" target="_blank" rel="noopener">Download GST invoice (${esc(o.invoiceNo)})</a>` : ''}
          ${canCancel ? `<button class="btn btn-ghost" type="button" data-action="cancel-order" data-id="${esc(o.id)}" data-token="${esc(token)}">Cancel order</button>` : ''}
        </div>

        ${o.status === 'delivered' ? `
          <form class="form-card" id="returnForm" data-id="${esc(o.id)}" data-token="${esc(token)}" novalidate style="margin-top:1.6rem">
            <h2 style="font-size:1.2rem">Need a return?</h2>
            <label class="lbl" for="rsn" style="margin-top:.8rem">Tell us what went wrong</label>
            <textarea id="rsn" name="reason" class="input" minlength="5" maxlength="500" placeholder="e.g. Wrong colour arrived" required></textarea>
            <div class="form-foot"><span class="muted small">Free pickup within 14 days.</span><button class="btn btn-ink" type="submit">Request return</button></div>
          </form>` : ''}
      </div>`,
    };
  }

  const LEGAL = {
    '/privacy': {
      title: 'Privacy policy',
      body: `
        <h2>What we collect</h2>
        <p>Name, email, phone and delivery address when you place an order or contact us. Order and payment references. Basic device and usage data needed to keep the site secure.</p>
        <h2>Why we use it</h2>
        <p>To fulfil and deliver orders, issue GST invoices, send order updates, answer your messages and, only if you opt in, send drop announcements. Card details are handled by our payment provider; we never store them.</p>
        <h2>Your rights</h2>
        <p>Under India's Digital Personal Data Protection Act, 2023 you can ask what data we hold, correct it, withdraw consent for marketing, or request deletion (subject to legal record-keeping for invoices). Write to hello@carryco.example.</p>
        <h2>Cookies</h2>
        <p>We use essential cookies for login and to keep your bag. We do not run advertising trackers.</p>`,
    },
    '/terms': {
      title: 'Terms of sale',
      body: `
        <h2>Orders & prices</h2>
        <p>Prices are shown in Indian rupees and include GST. An order is confirmed only after payment is received. We may cancel an order if stock or pricing was entered incorrectly, and refund you in full.</p>
        <h2>Payments</h2>
        <p>Payments are processed by our payment partner. Discount codes have their own conditions and cannot be combined unless stated.</p>
        <h2>Product care</h2>
        <p>Natural leather develops a patina and colour variation is part of its character. Titanium and steel may show light surface marks in daily use.</p>
        <h2>Limitation</h2>
        <p>Our liability is limited to the price paid for the order concerned, to the extent permitted by law.</p>`,
    },
    '/shipping-returns': {
      title: 'Shipping & returns',
      body: `
        <h2>Dispatch</h2>
        <p>Orders are dispatched within 48 hours on working days. Delivery across India usually takes 2–4 business days. You'll receive tracking by email once your order ships.</p>
        <h2>Shipping fees</h2>
        <p>Free shipping on orders over ₹999 (after promo discounts). Otherwise a flat ₹99 applies.</p>
        <h2>Returns</h2>
        <p>Request a return from your order page within 14 days of delivery. Items must be unused, in original packaging. Once received and checked, refunds go to your original payment method within 7–10 business days.</p>
        <h2>Exchanges</h2>
        <p>Colour exchanges are free while stock lasts. Contact us with your order ID.</p>`,
    },
  };

  async function legal() {
    const path = location.pathname.replace(/\/+$/, '');
    const key = { '/privacy': 'privacy', '/terms': 'terms', '/shipping-returns': 'shipping' }[path] || 'privacy';
    const remote = S.site.legal?.[key];
    const page = remote ? { title: remote.title, body: remote.body } : (LEGAL[path] || LEGAL['/privacy']);
    return {
      title: page.title,
      robots: 'index,follow',
      description: `${page.title} for Carry Co.`,
      path,
      html: `<div class="wrap narrow prose" style="padding-top:3.6rem">
        <span class="eyebrow">Legal</span>
        <h1 class="section-title" style="margin:.8rem 0 1.6rem">${esc(page.title)}</h1>
        ${page.body}
        <p class="small muted" style="margin-top:2rem">Draft policy text. Have a legal adviser review it before launch.</p>
      </div>`,
    };
  }

  async function notFound() {
    return {
      title: 'Not found',
      html: `<section class="wrap"><div class="empty" style="padding:5rem 0"><span class="eyebrow">404</span><h1 class="section-title" style="margin:1rem 0">Lost in the <span class="gradient-text">carry.</span></h1><p>This page doesn't exist, but great pieces do.</p><div style="margin-top:1.4rem"><a class="btn btn-ink" href="/shop">Shop pieces →</a></div></div></section>`,
    };
  }

  const PAGES = { home, shop, product, about, contact, track, account, checkout, orderPage, legal, wishlist: wishlistPage, reset: resetPage, notFound };

  /* =========================================================
     Payments (Razorpay) helper
     ========================================================= */
  async function openRazorpay(order, payment, token) {
    await loadScript('https://checkout.razorpay.com/v1/checkout.js');
    await new Promise((resolve) => {
      const rzp = new window.Razorpay({
        key: payment.keyId,
        amount: payment.amount,
        currency: payment.currency,
        order_id: payment.orderRef,
        name: 'Carry Co.',
        description: `Order ${order.id}`,
        theme: { color: '#0B0B0F' },
        prefill: { name: order.name, email: order.email, contact: order.phone },
        handler: async (resp) => {
          try {
            await api('/api/payments/razorpay/verify', {
              method: 'POST',
              body: {
                orderId: order.id, token,
                razorpay_order_id: resp.razorpay_order_id,
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
              },
            });
            toast('Payment received 🎉');
          } catch (err) { toast(err.message); }
          resolve();
        },
        modal: { ondismiss: () => { toast('Payment not completed. You can retry from your order page.'); resolve(); } },
      });
      rzp.open();
    });
  }

  /* =========================================================
     Event handling (single delegated listener per event type)
     ========================================================= */
  function bindEvents() {
    document.addEventListener('click', (e) => {
      const t = e.target;
      const btn = t.closest('button, .btn');
      if (btn && !btn.disabled) ripple(btn, e);

      const wishEl = t.closest('[data-action="wish"]');
      if (wishEl) { e.preventDefault(); e.stopPropagation(); toggleWish(wishEl.dataset.id); return; }

      // Client-side navigation for internal links
      const a = t.closest('a[href]');
      if (a && !a.target && !a.hasAttribute('download') && a.origin === location.origin
          && !a.pathname.startsWith('/api/') && !a.pathname.startsWith('/uploads')) {
        e.preventDefault();
        if (a.dataset.action === 'bag-close') closeBag(true);
        go(a.href);
        return;
      }

      const el = t.closest('[data-action]');
      if (!el) return;
      const action = el.dataset.action;

      switch (action) {
        case 'bag-open': return openBag();
        case 'bag-close': return closeBag();
        case 'line': {
          const idx = S.bag.findIndex((l) => l.key === el.dataset.key);
          if (idx < 0) return;
          const line = S.bag[idx];
          if (el.dataset.op === 'inc') line.qty = Math.min(10, Math.min(line.stock, line.qty + 1));
          if (el.dataset.op === 'dec') line.qty -= 1;
          if (el.dataset.op === 'rm' || line.qty < 1) S.bag.splice(idx, 1);
          persistBag();
          return renderBag();
        }
        case 'clear-bag': S.bag = []; persistBag(); renderBag(); return toast('Bag cleared');
        case 'promo-apply': return applyPromo();
        case 'consent': {
          store.set('cc-consent', el.dataset.value);
          $('#consent').hidden = true;
          return;
        }
        case 'cat': {
          S.filter.category = el.dataset.cat;
          $$('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.cat === S.filter.category)));
          if (location.pathname !== '/shop') return go('/shop');
          return refreshShop();
        }
        case 'img': S.gallery = Number(el.dataset.i); return refreshGallery();
        case 'img-step': {
          const n = S.pdp.images.length;
          S.gallery = (S.gallery + Number(el.dataset.step) + n) % n;
          return refreshGallery();
        }
        case 'color': {
          S.color = Number(el.dataset.i);
          $$('.color-pill').forEach((b, i) => b.setAttribute('aria-pressed', String(i === S.color)));
          return refreshPdpPanel();
        }
        case 'qty': {
          const max = Math.min(10, S.pdp.colors[S.color]?.stock || 1);
          S.qty = Math.min(max, Math.max(1, S.qty + Number(el.dataset.op)));
          return refreshPdpPanel();
        }
        case 'add-bag': {
          const r = el.getBoundingClientRect();
          return addToBag(S.pdp, S.color, S.qty, { x: r.left + r.width / 2, y: r.top });
        }
        case 'topic': {
          S.topic = el.dataset.topic;
          $$('[data-action="topic"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
          return;
        }
        case 'forgot-toggle': {
          const showForgot = $('#forgotForm').hidden;
          $('#forgotForm').hidden = !showForgot;
          $('#loginForm').hidden = showForgot;
          return;
        }
        case 'copy-link': {
          navigator.clipboard?.writeText(location.href).then(() => toast('Link copied ✓'), () => toast('Copy not supported here'));
          return;
        }
        case 'wish': return toggleWish(el.dataset.id);
        case 'auth-tab': {
          const tab = el.dataset.tab;
          $$('[data-action="auth-tab"]').forEach((b) => b.setAttribute('aria-selected', String(b === el)));
          $('#loginForm').hidden = tab !== 'login';
          $('#registerForm').hidden = tab !== 'register';
          return;
        }
        case 'logout': {
          return api('/api/auth/logout', { method: 'POST' }).then(() => { S.customer = null; toast('Logged out'); go('/account'); });
        }
        case 'mock-pay': {
          return api(`/api/orders/${el.dataset.id}/mock-pay`, { method: 'POST', body: { token: el.dataset.token } })
            .then(() => { toast('Payment confirmed 🎉'); render(); })
            .catch((err) => toast(err.message));
        }
        case 'pay-now': {
          const saved = S.orders[el.dataset.id];
          if (!saved?.payment) return toast('Payment details are not available on this device.');
          return api(`/api/orders/${el.dataset.id}?token=${encodeURIComponent(saved.token)}`)
            .then(({ order }) => openRazorpay(order, saved.payment, saved.token))
            .then(() => render())
            .catch((err) => toast(err.message));
        }
        case 'cancel-order': {
          if (!confirm('Cancel this order? Stock will be released and any payment refunded.')) return;
          return api(`/api/orders/${el.dataset.id}/cancel`, { method: 'POST', body: { token: el.dataset.token } })
            .then(() => { toast('Order cancelled'); render(); })
            .catch((err) => toast(err.message));
        }
        case 'bag-line-open': return;
        default: return;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#drawer').hidden) closeBag();
      if (e.key === 'Enter' && e.target.id === 'promoIn') { e.preventDefault(); applyPromo(); }
      if (location.pathname.startsWith('/product/') && S.pdp && $('#drawer').hidden) {
        if (e.key === 'ArrowLeft') { S.gallery = (S.gallery - 1 + S.pdp.images.length) % S.pdp.images.length; refreshGallery(); }
        if (e.key === 'ArrowRight') { S.gallery = (S.gallery + 1) % S.pdp.images.length; refreshGallery(); }
      }
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('#stage') && !e.target.closest('.nav-arrow')) $('#stage')?.classList.toggle('zoomed');
    });

    let searchTimer;
    document.addEventListener('input', (e) => {
      if (e.target.id !== 'q') return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { S.filter.search = e.target.value.trim(); refreshShop(); }, 260);
    });
    document.addEventListener('change', (e) => {
      if (e.target.name === 'paymentMethod') { S.opts.cod = e.target.value === 'cod'; refreshCheckoutTotals(); return; }
      if (e.target.name === 'giftWrap') { S.opts.giftWrap = e.target.checked; refreshCheckoutTotals(); return; }
      if (e.target.id !== 'sort') return;
      S.filter.sort = e.target.value;
      refreshShop();
    });

    document.addEventListener('submit', (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      e.preventDefault();
      const handlers = {
        contactForm: submitContact,
        trackForm: submitTrack,
        loginForm: submitLogin,
        registerForm: submitRegister,
        checkoutForm: submitCheckout,
        returnForm: submitReturn,
        newsletterForm: submitNewsletter,
        forgotForm: submitForgot,
        resetForm: submitReset,
        reviewForm: submitReview,
        notifyForm: submitNotify,
      };
      handlers[form.id]?.(form);
    });

    document.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || reduced) return;
      const c = e.target.closest?.('.card');
      if (!c) return;
      const r = c.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      c.style.transform = `perspective(900px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) translateY(-4px)`;
    });
    document.addEventListener('pointerout', (e) => {
      const c = e.target.closest?.('.card');
      if (c && !c.contains(e.relatedTarget)) c.style.transform = '';
    });

    window.addEventListener('popstate', render);
    window.addEventListener('scroll', () => $('#siteHeader').classList.toggle('scrolled', window.scrollY > 8), { passive: true });
  }

  /* ---------- Form handlers ---------- */
  function fieldErrors(form, errors = []) {
    $$('[data-err]', form).forEach((el) => { el.textContent = ''; });
    $$('.input', form).forEach((el) => el.classList.remove('invalid'));
    errors.forEach(({ field, message }) => {
      const input = form.elements[field];
      if (input) input.classList.add('invalid');
      const slot = $(`[data-err="${field}"]`, form);
      if (slot) slot.textContent = message;
    });
  }

  async function submitContact(form) {
    const btn = form.querySelector('button[type="submit"]');
    const body = { ...Object.fromEntries(new FormData(form)), topic: S.topic };
    fieldErrors(form);
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      await api('/api/contact', { method: 'POST', body });
      $('#formCard').innerHTML = `<div class="success"><div class="tick">✓</div><h2>Message received!</h2><p class="muted" style="margin:.6rem 0 1.4rem">Thanks ${esc(body.name)}. We’ll reply to <b>${esc(body.email)}</b> within one business day.</p><a class="btn btn-ink" href="/shop">Keep shopping →</a></div>`;
      burst(window.innerWidth / 2, window.innerHeight / 3, 26);
    } catch (err) {
      if (err.details) fieldErrors(form, err.details);
      toast(err.message);
      btn.disabled = false;
      btn.textContent = 'Send message →';
    }
  }

  async function submitTrack(form) {
    const data = Object.fromEntries(new FormData(form));
    const out = $('#trackResult');
    out.innerHTML = '<p class="muted">Looking that up…</p>';
    try {
      const o = await api(`/api/track?orderId=${encodeURIComponent(data.orderId)}&email=${encodeURIComponent(data.email)}`);
      out.innerHTML = `
        <div class="card-panel">
          <div class="row"><b>${esc(o.id)}</b><span class="pill-status ${esc(o.status)}">${esc(o.status.replace('_', ' '))}</span></div>
          ${o.status !== 'cancelled' && o.status !== 'refunded' ? stepsHTML(o.status) : ''}
          ${o.trackingNumber ? `<p class="small" style="margin-top:.8rem">Courier: <b>${esc(o.courier || '—')}</b> · Tracking: <b>${esc(o.trackingNumber)}</b></p>` : '<p class="small muted" style="margin-top:.8rem">Tracking number appears here once shipped.</p>'}
          <p class="small muted">Ordered ${esc(new Date(o.createdAt + 'Z').toDateString())} · ${money(o.total)}</p>
        </div>`;
    } catch (err) {
      out.innerHTML = `<p class="err">${esc(err.message)}</p>`;
    }
  }

  async function submitLogin(form) {
    const data = Object.fromEntries(new FormData(form));
    try {
      const { customer } = await api('/api/auth/login', { method: 'POST', body: data });
      S.customer = customer;
      toast(`Welcome back, ${customer.name.split(' ')[0]} 👋`);
      render();
    } catch (err) { toast(err.message); }
  }

  async function submitRegister(form) {
    const data = Object.fromEntries(new FormData(form));
    fieldErrors(form);
    try {
      const { customer } = await api('/api/auth/register', { method: 'POST', body: data });
      S.customer = customer;
      toast('Account created 🎉');
      render();
    } catch (err) {
      if (err.details) fieldErrors(form, err.details);
      toast(err.message);
    }
  }

  async function submitCheckout(form) {
    const btn = form.querySelector('button[type="submit"]');
    const f = Object.fromEntries(new FormData(form));
    const err = $('#checkoutErr');
    err.textContent = '';
    if (!S.bag.length) return toast('Your bag is empty.');
    const body = {
      items: S.bag.map((l) => ({ id: l.id, color: l.color, qty: l.qty })),
      promo: S.promo?.code || '',
      paymentMethod: S.opts.cod ? 'cod' : 'online',
      giftWrap: S.opts.giftWrap,
      customer: {
        name: f.name, email: f.email, phone: f.phone, address1: f.address1, address2: f.address2 || '',
        city: f.city, state: f.state, pincode: f.pincode,
      },
    };
    btn.disabled = true;
    btn.textContent = 'Creating your order…';
    try {
      const { order, trackToken, payment } = await api('/api/orders', { method: 'POST', body });
      S.orders[order.id] = { token: trackToken, payment };
      store.set('cc-orders', S.orders);
      S.bag = [];
      S.promo = null;
      S.opts = { giftWrap: false, cod: false };
      persistBag();
      if (payment.provider === 'razorpay') {
        await openRazorpay(order, payment, trackToken);
      } else if (payment.provider === 'mock') {
        await api(`/api/orders/${order.id}/mock-pay`, { method: 'POST', body: { token: trackToken } });
      }
      go(`/order/${encodeURIComponent(order.id)}`);
    } catch (e) {
      err.textContent = e.details?.[0]?.message || e.message;
      toast(e.message);
      btn.disabled = false;
      btn.textContent = 'Try again';
    }
  }

  async function submitReturn(form) {
    const reason = form.elements.reason.value.trim();
    try {
      await api(`/api/orders/${form.dataset.id}/returns`, { method: 'POST', body: { reason, token: form.dataset.token } });
      toast('Return requested. We’ll be in touch soon.');
      render();
    } catch (err) { toast(err.message); }
  }

  async function submitNewsletter(form) {
    try {
      const data = Object.fromEntries(new FormData(form));
      await api('/api/newsletter', { method: 'POST', body: data });
      form.innerHTML = '<p class="success-line">✓ Almost there. Check your inbox to confirm.</p>';
    } catch (err) { toast(err.message); }
  }

  /* =========================================================
     Boot
     ========================================================= */
  async function boot() {
    $('#year').textContent = new Date().getFullYear();
    persistBag();

    try {
      S.site = { ...S.site, ...(await api('/api/site')) };
    } catch { /* defaults are fine */ }

    if ($('#socialLinks') && !$('#socialLinks').children.length) $('#socialLinks').innerHTML = socialHTML();
    const announcements = S.site.announcements?.length ? S.site.announcements : ['Free shipping over ₹999'];
    const row = announcements.map((t) => `<span>${esc(t)}</span>`).join('');
    $('#marquee').innerHTML = row + row;

    // Countdown for the drop
    const end = S.site.drop?.endsAt ? new Date(S.site.drop.endsAt).getTime() : 0;
    const tick = () => {
      const diff = Math.max(0, end - Date.now());
      const vals = { d: Math.floor(diff / 864e5), h: Math.floor(diff / 36e5) % 24, m: Math.floor(diff / 6e4) % 60, s: Math.floor(diff / 1e3) % 60 };
      $$('[data-u]').forEach((el) => { el.textContent = String(vals[el.dataset.u]).padStart(2, '0'); });
    };
    tick();
    setInterval(tick, 1000);

    try {
      const [{ products }, { categories }] = await Promise.all([api('/api/products'), api('/api/categories')]);
      S.products = products;
      S.categories = categories;
    } catch (err) { toast(err.message); }

    $('#bagBtn').addEventListener('click', openBag);
    $('#tabBag').addEventListener('click', openBag);
    $('#drawer').addEventListener('click', (e) => { if (e.target.id === 'drawer') closeBag(); });

    if (!store.get('cc-consent', null)) $('#consent').hidden = false;

    bindEvents();
    render();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  boot();
})();
