'use strict';
/**
 * SQLite driver adapter.
 *
 * Primary: the built-in `node:sqlite` module (Node.js 22.13+ / 24 / 26). It ships with Node,
 * so there is NO native compilation step. That means `npm install` works on Windows, macOS and
 * Linux without Visual Studio, Python or node-gyp.
 *
 * Fallback: `better-sqlite3`, only if it is installed manually and node:sqlite is unavailable.
 *
 * Both are wrapped behind one small interface used by the app:
 *   exec(sql) · pragma(text) · prepare(sql).run|get|all(...) · transaction(fn) · backup(file) · close()
 */

function normalizeParams(args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) && !ArrayBuffer.isView(args[0])) {
    const out = {};
    for (const [key, value] of Object.entries(args[0])) {
      out[key.replace(/^[@:$]/, '')] = value === undefined ? null : toSqlValue(value);
    }
    return [out];
  }
  return args.map((v) => (v === undefined ? null : toSqlValue(v)));
}

const toSqlValue = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v);

function wrapNative(raw) {
  let depth = 0;
  return {
    raw,
    exec: (sql) => raw.exec(sql),
    pragma: (text) => raw.exec(`PRAGMA ${text}`),
    prepare(sql) {
      const st = raw.prepare(sql);
      return {
        run: (...args) => {
          const r = st.run(...normalizeParams(args));
          return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
        },
        get: (...args) => st.get(...normalizeParams(args)),
        all: (...args) => st.all(...normalizeParams(args)),
      };
    },
    transaction(fn) {
      return (...args) => {
        const top = depth === 0;
        const sp = `cc_sp_${depth}`;
        depth += 1;
        raw.exec(top ? 'BEGIN' : `SAVEPOINT ${sp}`);
        try {
          const result = fn(...args);
          raw.exec(top ? 'COMMIT' : `RELEASE ${sp}`);
          return result;
        } catch (err) {
          raw.exec(top ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
          throw err;
        } finally {
          depth -= 1;
        }
      };
    },
    /** Consistent hot copy of the database (safe while the server is running). */
    backup: (file) => {
      raw.exec(`VACUUM INTO '${String(file).replace(/'/g, "''")}'`);
      return Promise.resolve();
    },
    close: () => raw.close(),
  };
}

function wrapBetter(raw) {
  return {
    raw,
    exec: (sql) => raw.exec(sql),
    pragma: (text) => raw.pragma(text),
    prepare: (sql) => raw.prepare(sql),
    transaction: (fn) => raw.transaction(fn),
    backup: (file) => {
      raw.exec(`VACUUM INTO '${String(file).replace(/'/g, "''")}'`);
      return Promise.resolve();
    },
    close: () => raw.close(),
  };
}

function openDatabase(file) {
  let native = null;
  try {
    native = require('node:sqlite');
  } catch {
    native = null;
  }
  if (native && native.DatabaseSync) return wrapNative(new native.DatabaseSync(file));

  let Better;
  try {
    Better = require('better-sqlite3');
  } catch {
    throw new Error(
      `No SQLite driver available. Use Node.js 22.13 or newer (built-in node:sqlite), ` +
      `or install better-sqlite3 manually. Current Node: ${process.version}`
    );
  }
  return wrapBetter(new Better(file));
}

module.exports = { openDatabase };
