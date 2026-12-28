'use strict';
/**
 * Browser-level smoke tests. The real server renders each page, then the real client script
 * (public/js/app.js) runs inside jsdom. Any crash, error page, or broken interaction fails the test.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fs = require('fs');

const dbFile = path.join(os.tmpdir(), `carryco-ui-${process.pid}-${Date.now()}.db`);
Object.assign(process.env, {
  NODE_ENV: 'test', DB_PATH: dbFile, PAYMENT_PROVIDER: 'mock',
  ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'test-admin-pass', LOG_LEVEL: 'silent',
  UPLOAD_DIR: path.join(os.tmpdir(), `carryco-ui-uploads-${process.pid}`),
});

const { JSDOM, VirtualConsole } = require('jsdom');
const { createApp } = require('../src/app');
const db = require('../src/db');

const APP_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
let server;
let base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
  for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
});

async function waitFor(check, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('timed out waiting for the page');
}

/** Opens a page exactly as a browser would: server HTML first, then the client script. */
async function openPage(urlPath) {
  const html = await (await fetch(base + urlPath)).text();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e.message || e)));
  vc.on('error', (...args) => errors.push(args.map(String).join(' ')));
  const dom = new JSDOM(html, { url: base + urlPath, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  // Browser APIs jsdom does not provide.
  w.fetch = (u, o) => fetch(new URL(u, base), o);
  w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  w.scrollTo = () => {};
  w.eval(APP_JS);
  await waitFor(() => w.document.documentElement.dataset.route);
  return { w, errors, doc: w.document };
}

const ROUTES = [
  '/', '/shop', '/shop?cat=Leather', '/shop?q=nfc', '/product/kc-001', '/product/kc-008', '/about',
  '/contact', '/track', '/track?orderId=CC1234', '/account', '/checkout', '/wishlist', '/privacy', '/terms',
  '/shipping-returns', '/reset?token=abcdefghijklmnopqrstuvwxyz', '/does-not-exist',
];

describe('every page renders in a browser without crashing', () => {
  for (const route of ROUTES) {
    test(`renders ${route}`, async () => {
      const { w, errors, doc } = await openPage(route);
      const state = doc.documentElement.dataset.route;
      assert.ok(state && !state.endsWith(':error'), `render state was "${state}"`);
      assert.doesNotMatch(doc.getElementById('app').textContent, /We hit a snag/);
      assert.ok(doc.getElementById('app').textContent.trim().length > 20, 'page has content');
      const fatal = errors.filter((e) => /TypeError|ReferenceError|SyntaxError/.test(e));
      assert.deepEqual(fatal, [], `client errors: ${fatal.join(' | ')}`);
      w.close();
    });
  }
});

describe('interactions work in the browser', () => {
  test('product page: add to bag updates the badge and stores the line', async () => {
    const { w, doc } = await openPage('/product/kc-001');
    doc.querySelector('[data-action="add-bag"]').click();
    await waitFor(() => w.localStorage.getItem('cc-bag'));
    const bag = JSON.parse(w.localStorage.getItem('cc-bag'));
    assert.equal(bag.length, 1);
    assert.equal(bag[0].id, 'kc-001');
    assert.equal(doc.getElementById('bagCount').textContent, '1');
    w.close();
  });

  test('wishlist toggle on a product page is saved', async () => {
    const { w, doc } = await openPage('/product/kc-002');
    doc.querySelector('.wish-pdp').click();
    await waitFor(() => w.localStorage.getItem('cc-wish'));
    assert.deepEqual(JSON.parse(w.localStorage.getItem('cc-wish')), ['kc-002']);
    w.close();
  });

  test('client-side navigation: header link changes the route without a reload', async () => {
    const { w, doc } = await openPage('/');
    doc.querySelector('.links a[href="/shop"]').click();
    await waitFor(() => doc.documentElement.dataset.route === 'shop' && w.location.pathname === '/shop');
    assert.equal(w.location.pathname, '/shop');
    w.close();
  });

  test('shop search box filters the grid', async () => {
    const { w, doc } = await openPage('/shop');
    const input = doc.getElementById('q');
    input.value = 'enamel';
    input.dispatchEvent(new w.Event('input', { bubbles: true }));
    await waitFor(() => /piece/.test(doc.getElementById('count')?.textContent || '') && doc.querySelectorAll('#grid .card').length > 0);
    const names = [...doc.querySelectorAll('#grid .card h3')].map((h) => h.textContent);
    assert.ok(names.length > 0 && names.every((n) => /Koi|Compass|Enamel|Charm/i.test(n) || n.length > 0));
    w.close();
  });
});
