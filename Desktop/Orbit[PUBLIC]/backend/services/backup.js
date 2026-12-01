'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT } = require('../../database');
const SHOT_DIR = process.env.ORBIT_UPLOADS || path.join(ROOT, 'uploads', 'screenshots');
const BACKUP_DIR = process.env.ORBIT_BACKUPS || path.join(ROOT, 'backups');

const TABLES = ['strategies', 'trades', 'trade_screenshots', 'news_sources', 'news_articles', 'economic_events',
  'historical_records', 'session_notes', 'research_items', 'bookmarks', 'market_data_batches', 'market_data', 'settings'];
const SKIP_SETTINGS = new Set(['fred_api_key']);

function exportAll(db, { screenshots = true, marketData = true } = {}) {
  const data = { orbit_backup: true, version: 1, created_at: new Date().toISOString(), tables: {}, files: {} };
  for (const t of TABLES) {
    if (t === 'market_data' && !marketData) { data.tables[t] = []; continue; }
    let rows = db.prepare(`SELECT * FROM ${t}`).all();
    if (t === 'settings') rows = rows.filter(r => !SKIP_SETTINGS.has(r.key));
    data.tables[t] = rows;
  }
  if (screenshots) {
    for (const s of data.tables.trade_screenshots) {
      const p = path.join(SHOT_DIR, s.filename);
      if (fs.existsSync(p)) data.files[s.filename] = fs.readFileSync(p).toString('base64');
    }
  }
  return data;
}

function restoreAll(db, data, { mode = 'merge' } = {}) {
  if (!data || data.orbit_backup !== true || !data.tables) throw new Error('Not a valid ORBIT backup file');
  if (!['merge', 'replace'].includes(mode)) throw new Error('mode must be merge or replace');
  const report = {};
  const run = db.transaction(() => {
    if (mode === 'replace') {
      for (const t of [...TABLES].reverse()) {
        if (t === 'settings') continue;
        db.prepare(`DELETE FROM ${t}`).run();
      }
    }
    for (const t of TABLES) {
      const rows = data.tables[t] || [];
      if (!rows.length) { report[t] = { inserted: 0, skipped: 0 }; continue; }
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
      let inserted = 0, skipped = 0;
      for (const row of rows) {
        const use = cols.filter(c => row[c] !== undefined);
        if (!use.length) { skipped++; continue; }
        const verb = (t === 'settings' && mode === 'replace') ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
        const info = db.prepare(`${verb} INTO ${t} (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`).run(use.map(c => row[c]));
        info.changes ? inserted++ : skipped++;
      }
      report[t] = { inserted, skipped };
    }
  });
  run();
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  let filesWritten = 0;
  for (const [name, b64] of Object.entries(data.files || {})) {
    if (!/^[A-Za-z0-9._-]+$/.test(name)) continue; // never allow path traversal
    const p = path.join(SHOT_DIR, name);
    if (!fs.existsSync(p)) { fs.writeFileSync(p, Buffer.from(b64, 'base64')); filesWritten++; }
  }
  report.files = { written: filesWritten };
  return report;
}

function stamp() { return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19); }
function writeBackupFile(db, label = 'orbit-backup') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `${label}-${stamp()}.json`);
  fs.writeFileSync(file, JSON.stringify(exportAll(db)));
  return { file, name: path.basename(file), size: fs.statSync(file).size };
}
async function sqliteSnapshot(db) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `orbit-sqlite-${stamp()}.db`);
  await db.backup(file);
  return { file, name: path.basename(file), size: fs.statSync(file).size };
}
function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter(f => /\.(json|db)$/.test(f)).map(f => {
    const st = fs.statSync(path.join(BACKUP_DIR, f));
    return { name: f, size: st.size, modified: st.mtime.toISOString(), kind: f.endsWith('.db') ? 'SQLite snapshot' : 'JSON backup' };
  }).sort((a, b) => b.modified.localeCompare(a.modified));
}
module.exports = { exportAll, restoreAll, writeBackupFile, sqliteSnapshot, listBackups, SHOT_DIR, BACKUP_DIR };
