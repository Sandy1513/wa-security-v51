'use strict';
const fs = require('fs');
const path = require('path');

/** Penyimpanan SQLite (sql.js). Penulisan ditunda (debounce) agar tidak menulis ulang seluruh basis data pada setiap log. */
async function createStore(dataDir, initialState, { delayMs = 1000 } = {}) {
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();
  const file = path.join(dataDir, 'wa-security.sqlite');
  const legacy = path.join(dataDir, 'db.json');
  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
  if (!fs.existsSync(file) && fs.existsSync(legacy)) fs.copyFileSync(legacy, path.join(backupDir, `db-json-before-v5-${stamp()}.bak`));

  const db = fs.existsSync(file) ? new SQL.Database(fs.readFileSync(file)) : new SQL.Database();
  db.run('CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL)');
  const rows = db.exec('SELECT payload FROM app_state WHERE id=1');
  let state = initialState;
  let fresh = true;
  if (rows.length && rows[0].values.length) {
    fresh = false;
    try {
      state = JSON.parse(rows[0].values[0][0]);
    } catch {
      fs.copyFileSync(file, path.join(backupDir, `sqlite-corrupt-${stamp()}.bak`)); // jangan timpa data rusak tanpa cadangan
      fresh = true;
    }
  }

  function persist() {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, Buffer.from(db.export()));
    fs.renameSync(tmp, file);
  }
  let pending = null;
  let timer = null;
  function writeNow() {
    if (!pending) return;
    const next = pending;
    pending = null;
    db.run('INSERT OR REPLACE INTO app_state(id,payload,updated_at) VALUES(1,?,?)', [JSON.stringify(next), new Date().toISOString()]);
    persist();
  }
  if (fresh) {
    pending = state;
    writeNow();
  }
  return {
    state,
    save(next) {
      pending = next;
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          try { writeNow(); } catch (e) { console.error('SQLite save failed:', e.message); }
        }, delayMs);
        timer.unref?.();
      }
    },
    flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      writeNow();
    },
    close() { this.flush(); db.close(); },
  };
}
module.exports = { createStore };
