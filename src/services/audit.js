'use strict';
const db = require('../db');

function log(actor, action, entity, entityId, meta = {}) {
  db.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, meta) VALUES (?, ?, ?, ?, ?)')
    .run(String(actor), action, entity, entityId == null ? null : String(entityId), JSON.stringify(meta));
}

function recent(limit = 100) {
  return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?')
    .all(Math.min(Number(limit) || 100, 500))
    .map((r) => ({ ...r, meta: JSON.parse(r.meta || '{}') }));
}

module.exports = { log, recent };
