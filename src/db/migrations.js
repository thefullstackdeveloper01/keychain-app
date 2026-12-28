'use strict';

/**
 * Append-only migrations. Never edit a shipped migration; add a new one.
 */
const MIGRATIONS = [
  {
    id: 1,
    name: 'init',
    sql: `
      CREATE TABLE products (
        id           TEXT PRIMARY KEY,
        name         TEXT NOT NULL,
        tagline      TEXT NOT NULL DEFAULT '',
        category     TEXT NOT NULL,
        price        INTEGER NOT NULL CHECK (price >= 0),
        compare_at   INTEGER,
        currency     TEXT NOT NULL DEFAULT '₹',
        badge        TEXT,
        rating       REAL NOT NULL DEFAULT 0,
        reviews      INTEGER NOT NULL DEFAULT 0,
        is_new       INTEGER NOT NULL DEFAULT 0,
        active       INTEGER NOT NULL DEFAULT 1,
        description  TEXT NOT NULL DEFAULT '',
        specs        TEXT NOT NULL DEFAULT '{}',
        highlights   TEXT NOT NULL DEFAULT '[]',
        images       TEXT NOT NULL DEFAULT '[]',
        created_at   TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_products_category ON products(category);

      -- Inventory is tracked per colour variant (the real unit of stock).
      CREATE TABLE product_variants (
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        color_name TEXT NOT NULL,
        color_hex  TEXT NOT NULL,
        stock      INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
        sort       INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (product_id, color_name)
      );

      CREATE TABLE promos (
        code       TEXT PRIMARY KEY,
        percent    INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 90),
        label      TEXT NOT NULL,
        active     INTEGER NOT NULL DEFAULT 1,
        max_uses   INTEGER,
        uses       INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT
      );

      CREATE TABLE customers (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        name          TEXT NOT NULL,
        email         TEXT NOT NULL UNIQUE,
        phone         TEXT,
        password_hash TEXT NOT NULL,
        created_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE admins (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        name          TEXT NOT NULL,
        email         TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role          TEXT NOT NULL DEFAULT 'staff',
        created_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE orders (
        id               TEXT PRIMARY KEY,
        customer_id      INTEGER REFERENCES customers(id) ON DELETE SET NULL,
        status           TEXT NOT NULL DEFAULT 'pending_payment'
                         CHECK (status IN ('pending_payment','paid','packed','shipped','delivered','cancelled','refunded')),
        email            TEXT NOT NULL,
        name             TEXT NOT NULL,
        phone            TEXT NOT NULL,
        address1         TEXT NOT NULL,
        address2         TEXT NOT NULL DEFAULT '',
        city             TEXT NOT NULL,
        state            TEXT NOT NULL,
        pincode          TEXT NOT NULL,
        subtotal         INTEGER NOT NULL,
        discount         INTEGER NOT NULL DEFAULT 0,
        shipping         INTEGER NOT NULL DEFAULT 0,
        gst              INTEGER NOT NULL DEFAULT 0,
        total            INTEGER NOT NULL,
        promo_code       TEXT,
        payment_provider TEXT NOT NULL,
        payment_ref      TEXT,
        payment_id       TEXT,
        payment_status   TEXT NOT NULL DEFAULT 'unpaid',
        tracking_number  TEXT,
        courier          TEXT,
        track_token      TEXT NOT NULL,
        created_at       TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
        paid_at          TEXT
      );
      CREATE INDEX idx_orders_customer ON orders(customer_id);
      CREATE INDEX idx_orders_status ON orders(status, created_at);
      CREATE INDEX idx_orders_payment_ref ON orders(payment_ref);

      CREATE TABLE order_items (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id   TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL,
        name       TEXT NOT NULL,
        color      TEXT NOT NULL,
        unit_price INTEGER NOT NULL,
        qty        INTEGER NOT NULL CHECK (qty > 0),
        line_total INTEGER NOT NULL
      );
      CREATE INDEX idx_items_order ON order_items(order_id);

      CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);

      CREATE TABLE invoices (
        order_id   TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
        invoice_no TEXT NOT NULL UNIQUE,
        issued_at  TEXT NOT NULL
      );

      CREATE TABLE contact_messages (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL,
        email      TEXT NOT NULL,
        topic      TEXT NOT NULL,
        message    TEXT NOT NULL,
        status     TEXT NOT NULL DEFAULT 'new',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE returns (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id   TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        reason     TEXT NOT NULL,
        status     TEXT NOT NULL DEFAULT 'requested',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE subscribers (
        email        TEXT PRIMARY KEY,
        token        TEXT NOT NULL,
        confirmed_at TEXT,
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE audit_log (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        actor      TEXT NOT NULL,
        action     TEXT NOT NULL,
        entity     TEXT,
        entity_id  TEXT,
        meta       TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `,
  },
  {
    id: 2,
    name: 'commerce_v4',
    sql: `
      ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'online';
      ALTER TABLE orders ADD COLUMN fees INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN gift_wrap INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN refunded_amount INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN refund_id TEXT;
      ALTER TABLE orders ADD COLUMN cod_collected_at TEXT;
      ALTER TABLE customers ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE reviews (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id  TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
        name        TEXT NOT NULL,
        email       TEXT NOT NULL,
        rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
        title       TEXT NOT NULL,
        body        TEXT NOT NULL,
        verified    INTEGER NOT NULL DEFAULT 0,
        status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (product_id, email)
      );
      CREATE INDEX idx_reviews_product ON reviews(product_id, status);

      CREATE TABLE password_resets (
        token_hash  TEXT PRIMARY KEY,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        expires_at  TEXT NOT NULL,
        used_at     TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE restock_alerts (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id  TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        color_name  TEXT NOT NULL,
        email       TEXT NOT NULL,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        notified_at TEXT,
        UNIQUE (product_id, color_name, email)
      );

      CREATE TABLE login_attempts (
        key          TEXT PRIMARY KEY,
        failures     INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT
      );
    `,
  },
];

module.exports = { MIGRATIONS };
