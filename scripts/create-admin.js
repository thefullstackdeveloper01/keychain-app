'use strict';
/** Usage: npm run create-admin -- you@example.com "a-strong-password" "Your Name" */
const bcrypt = require('bcryptjs');
const db = require('../src/db');

const [, , email, password, ...nameParts] = process.argv;
if (!email || !password || password.length < 8) {
  console.error('Usage: npm run create-admin -- <email> <password (8+ chars)> [name]');
  process.exit(1);
}
try {
  db.prepare('INSERT INTO admins (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(nameParts.join(' ') || 'Staff', email.toLowerCase(), bcrypt.hashSync(password, 12), 'staff');
  console.log(`Admin created: ${email.toLowerCase()}`);
} catch (err) {
  console.error(err.message.includes('UNIQUE') ? 'That admin email already exists.' : err);
  process.exitCode = 1;
} finally {
  db.close();
}
