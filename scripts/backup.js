'use strict';
/** Hot backup of the SQLite database (safe while the server is running). Keeps the newest 14. */
const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const db = require('../src/db');

(async () => {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(config.backupDir, `carryco-${stamp}.db`);
  await db.backup(file);

  const old = fs.readdirSync(config.backupDir).filter((f) => f.endsWith('.db')).sort();
  for (const f of old.slice(0, Math.max(0, old.length - 14))) fs.unlinkSync(path.join(config.backupDir, f));

  console.log(`Backup written: ${file}`);
  db.close();
})().catch((err) => {
  console.error('Backup failed:', err);
  process.exit(1);
});
