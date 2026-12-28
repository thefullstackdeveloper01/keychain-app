<<<<<<< HEAD
# Carry Co. — Everyday Carry Store (v4)

Full-stack keychain store: **Node.js + Express 5 + SQLite**, server-rendered SEO pages,
Razorpay + cash on delivery, refunds, reviews, wishlist, back-in-stock alerts, GST invoices,
admin panel, PWA, and an automated test suite (57 tests).

## Requirements

- **Node.js 22.13 or newer** (Node 24 or 26 recommended). The database uses Node's built-in
  SQLite, so there is no native build step and no Visual Studio or Python needed on Windows.

## Run it

```bash
npm install
cp .env.example .env     # defaults work for development
npm test                 # 57 tests
npm start                # http://localhost:3000
```

- Store: http://localhost:3000 · Admin: http://localhost:3000/admin (dev login `admin@carryco.local` / `admin1234`)
- Dev payments use the mock provider. Production refuses to start without `PAYMENT_PROVIDER=razorpay`.

## SEO (what the server does)

- Every public page is server-rendered HTML with a unique `<title>`, meta description, canonical,
  Open Graph, Twitter card, and real body content, so crawlers don't have to run JavaScript.
- Structured data (schema.org JSON-LD): Organization (with `sameAs` social profiles), WebSite with
  SearchAction, Product + Offer (price, availability, shipping details, 14-day return policy),
  AggregateRating **only from approved reviews** (never invented), Review, BreadcrumbList,
  ItemList, FAQPage (contact) and AboutPage.
- Real HTTP status codes: unknown URLs return 404 with `noindex`, not a soft-404.
- Private pages (account, checkout, orders, track, wishlist, reset) are `noindex`; search result pages
  are `noindex,follow`; category pages canonicalise to themselves.
- `sitemap.xml` with product image entries, `robots.txt`, `llms.txt` for AI assistants,
  `security.txt`, a web manifest and a service worker for fast repeat visits.
- Social links come from `data/site.json` (`social`) and appear in the footer and structured data.

## Security

- Helmet with a strict CSP, HSTS, COOP, Permissions-Policy, and `X-Powered-By` removed.
- Origin and `Sec-Fetch-Site` check on every state-changing API request (CSRF defence in depth).
- bcrypt password hashing; account lockout after 5 failed logins (15 minutes).
- Password reset with single-use, hashed, 1-hour tokens; a reset logs out every existing session.
- Customer sessions are revocable (`session_version`); admin and customer cookies are separate,
  HttpOnly, SameSite=Lax, and Secure in production.
- Razorpay checkout and webhook are verified with HMAC signatures; confirmations are idempotent.
- Prices and totals are recalculated on the server. Stock is reserved atomically.
- Upload checks use file signatures (magic bytes), not just the declared MIME type.
- Rate limits on auth, forms, reviews and orders. Honeypot and optional Cloudflare Turnstile.
- Every admin action is written to the audit log.

## Payments

- **Razorpay** online payments (UPI, cards, netbanking, wallets): order creation, checkout
  signature verification, webhook for `payment.captured`, and full refunds from the admin panel
  or on cancellation of a paid order.
- **Cash on delivery** with a handling fee and a maximum order value; cash is recorded on delivery.
- **Gift wrap** add-on with a fee.

## Production checklist

1. `NODE_ENV=production`, a 32+ character `JWT_SECRET`, `SITE_URL=https://yourdomain`, `PAYMENT_PROVIDER=razorpay`.
2. Razorpay keys. In the dashboard, add the webhook `https://yourdomain/api/payments/webhook` for `payment.captured`
   and `refund.processed`, and copy the webhook secret into `RAZORPAY_WEBHOOK_SECRET`.
3. SMTP settings so order, review, restock and password-reset emails are delivered.
4. Cloudflare Turnstile keys (free) for bot protection on forms.
5. `BUSINESS_GSTIN`, `BUSINESS_PHONE`, so invoices show your registration details.
6. Create the first admin: `npm run create-admin -- you@domain.com "strong-password" "Your Name"`.
7. Replace the social URLs (`data/site.json` → `social`), the placeholder WhatsApp number, and the
   dummy reviews, prices, descriptions and team. Upload real photos in the admin panel.
8. Replace `public/icons/icon-512.png` and `public/og-image.png` with your final brand artwork.
9. Put it behind HTTPS (`deploy/nginx.conf`) and run it with Docker (`docker compose up -d`) or a process manager.
10. Schedule `npm run backup` daily, and copy `backups/` off the server.
11. Have the legal pages reviewed by a lawyer.
12. Submit `https://yourdomain/sitemap.xml` in Google Search Console and Bing Webmaster Tools, and
    verify the domain. Create Google Business Profile and Pinterest/Instagram profiles that link to the site.

## Layout

```
server.js                entry point (sweeper for unpaid orders, graceful shutdown)
src/app.js               Express app: headers, API, SEO rendering, static files
src/seo/index.js         server-side SEO renderer (meta, JSON-LD, SSR content, 404 handling)
src/services/            products, orders & stock, payments (Razorpay/COD/refunds), auth, reviews, restock, site, mail, invoices
src/routes/              public, auth, orders & payments, admin, media, SEO files
src/middleware/          session, origin guard, validation (zod), rate limits, uploads, errors
src/db/                  SQLite connection, migrations 1–2, seed data
public/                  storefront (index.html + js/app.js), admin (public/admin), sw.js, manifest, icons
data/                    seed catalogue (products.json), site content incl. social and legal (site.json)
tests/                   api, payments and v4 (SEO, security, COD, refunds, reviews, alerts, accounts) suites
```

## Not included (needs your accounts or decisions)

- Courier API integration (Shiprocket / Delhivery) for labels and live tracking.
- Full server-side rendering of the storefront UI. Crawlers get complete content, but the
  interactive app is still client-rendered. Moving to Next.js later is the next step if needed.
- Google Analytics 4 / Meta Pixel (add after consent wiring is reviewed), WhatsApp Business API automation.
- Admin 2FA and multi-user permissions (the admin role column is ready).
=======
# keychain-app
>>>>>>> 3b6350f534d43f5b486fb4d8def757ffcd20b6e0
