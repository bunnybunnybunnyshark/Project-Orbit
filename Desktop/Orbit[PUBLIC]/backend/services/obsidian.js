'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { sha256 } = require('../utils/ids');
const { MONTHS } = require('../utils/time');
const backup = require('./backup');

const FOLDERS = ['Trade Journal', 'Strategies', 'Market Research', 'Economic Events', 'NQ', 'ES', 'Screenshots', 'Daily Notes', 'ORBIT Backups'];
const CAT_FOLDER = { 'NQ Research': 'NQ', 'ES Research': 'ES', 'Strategy': 'Strategies', 'Economic Event Research': 'Economic Events', 'Trading Note': 'Daily Notes' };

const safeName = (s, max = 80) => String(s || 'untitled').replace(/[\\/:*?"<>|#^\[\]\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) || 'untitled';
const yq = (v) => (v === null || v === undefined || v === '' ? 'null' : typeof v === 'number' ? String(v) : JSON.stringify(String(v)));
const yList = (csv) => { const a = String(csv || '').split(',').map(s => s.trim()).filter(Boolean); return a.length ? '[' + a.map(x => JSON.stringify(x)).join(', ') + ']' : '[]'; };
const block = (title, text) => `## ${title}\n\n${text && String(text).trim() ? String(text).trim() : '_Not recorded._'}\n`;

function rootDir(settings) {
  const vault = settings.get('obsidian_path');
  if (!vault) return null;
  const folder = String(settings.get('obsidian_root_folder') || '').split(/[\\/]+/).filter(s => s && s !== '.' && s !== '..').map(s => safeName(s)).join(path.sep);
  return { vault, root: folder ? path.join(vault, folder) : vault };
}
function inside(parent, child) { const r = path.relative(parent, child); return r && !r.startsWith('..') && !path.isAbsolute(r); }

function testConnection(p) {
  const out = { path: p, ok: false, checks: [] };
  const chk = (name, pass, detail) => out.checks.push({ name, pass, detail });
  if (!p || !path.isAbsolute(p)) { chk('Absolute path', false, 'Provide a full folder path such as /Users/you/Documents/MyVault'); return out; }
  let st; try { st = fs.statSync(p); } catch { chk('Folder exists', false, 'Folder not found'); return out; }
  chk('Folder exists', st.isDirectory(), st.isDirectory() ? p : 'Path is not a folder');
  if (!st.isDirectory()) return out;
  try { fs.accessSync(p, fs.constants.R_OK); chk('Readable', true); } catch { chk('Readable', false, 'No read permission'); }
  try { fs.accessSync(p, fs.constants.W_OK); chk('Writable', true); } catch { chk('Writable', false, 'No write permission'); }
  const isVault = fs.existsSync(path.join(p, '.obsidian'));
  chk('Looks like an Obsidian vault (.obsidian folder)', isVault, isVault ? 'Found' : 'Not found — ORBIT will still work with any folder, but Obsidian will not index it until it is opened as a vault');
  out.ok = out.checks.filter(c => c.name !== 'Looks like an Obsidian vault (.obsidian folder)').every(c => c.pass);
  return out;
}

function browse(dir) {
  const target = dir && path.isAbsolute(dir) ? dir : os.homedir();
  const entries = fs.readdirSync(target, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.') && !['node_modules', 'Library'].includes(e.name))
    .map(e => ({ name: e.name, path: path.join(target, e.name), isVault: fs.existsSync(path.join(target, e.name, '.obsidian')) })).sort((a, b) => a.name.localeCompare(b.name));
  return { path: target, parent: path.dirname(target) !== target ? path.dirname(target) : null, isVault: fs.existsSync(path.join(target, '.obsidian')), entries };
}

function tradePath(root, t) {
  const d = t.trade_date;
  const [y, m] = d ? d.split('-') : ['Undated', null];
  const month = m ? `${m} ${MONTHS[+m - 1]}` : '';
  const name = `${d || 'Undated'} ${t.instrument || 'NA'} ${t.direction || ''} - ${t.id.slice(0, 8)}.md`.replace(/\s+/g, ' ');
  return path.join(root, 'Trade Journal', y, ...(month ? [month] : []), safeName(name, 120).replace(/ - /, ' - '));
}
function renderTrade(t, shots) {
  const fm = ['---', `orbit_id: ${yq(t.id)}`, 'orbit_type: "trade"', `date: ${yq(t.trade_date)}`, `instrument: ${yq(t.instrument)}`, `direction: ${yq(t.direction)}`,
    `session: ${yq(t.session)}`, `result: ${yq(t.result)}`, `entry: ${yq(t.entry_price)}`, `exit: ${yq(t.exit_price)}`, `stop: ${yq(t.stop_price)}`, `target: ${yq(t.target_price)}`,
    `contracts: ${yq(t.contracts)}`, `strategy: ${yq(t.strategy)}`, `points: ${yq(t.points)}`, `tags: ${yList(t.tags)}`, '---', ''].join('\n');
  const title = `# ${t.trade_date || 'Undated'} — ${[t.instrument, t.direction, t.strategy].filter(Boolean).join(' · ') || 'Trade'}\n`;
  const shotLines = shots.length ? shots.map(s => `- ${s.phase}: ![[Screenshots/${s.filename}]]`).join('\n') : '';
  const body = [title,
    block('Trade thesis', [t.market_conditions && `Market conditions: ${t.market_conditions}`, t.news_context && `News: ${t.news_context}`].filter(Boolean).join('\n\n')),
    block('Entry reasoning', [t.why_entered, t.confirmations && `Confirmations: ${t.confirmations}`].filter(Boolean).join('\n\n')),
    block('Exit reasoning', t.why_exited), block('What went well', t.did_well),
    block('Mistakes', [t.mistakes, t.did_wrong].filter(Boolean).join('\n\n')), block('Lessons learned', [t.learned, t.emotional_state && `Emotional state: ${t.emotional_state}`].filter(Boolean).join('\n\n')),
    block('Screenshots', shotLines)].join('\n');
  return fm + body;
}
function researchPath(root, r) {
  const f = CAT_FOLDER[r.category] || 'Market Research';
  return path.join(root, f, `${safeName(r.title, 90)} - ${r.id.slice(0, 8)}.md`);
}
function renderResearch(r) {
  return ['---', `orbit_id: ${yq(r.id)}`, 'orbit_type: "research"', `title: ${yq(r.title)}`, `category: ${yq(r.category)}`, `created: ${yq(r.created_at)}`, `source: ${yq(r.source_url)}`, `tags: ${yList(r.tags)}`, '---', '',
    `# ${r.title}`, '', r.body || '_No notes._', '', r.source_url ? `Source: ${r.source_url}` : ''].join('\n');
}

function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.orbit-tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, file);
}
function readHash(file) { return sha256(fs.readFileSync(file, 'utf8')); }

function make(db, settings) {
  const log = (level, message) => db.prepare('INSERT INTO obsidian_log(level, message) VALUES (?,?)').run(level, message);
  const getRec = db.prepare('SELECT * FROM obsidian_sync WHERE entity_type=? AND entity_id=?');
  const upsert = db.prepare(`INSERT INTO obsidian_sync(entity_type, entity_id, file_path, content_hash, source_hash, status, last_synced_at) VALUES (?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(entity_type, entity_id) DO UPDATE SET file_path=excluded.file_path, content_hash=excluded.content_hash, source_hash=excluded.source_hash, status=excluded.status, last_synced_at=excluded.last_synced_at`);
  const setStatus = db.prepare('UPDATE obsidian_sync SET status=?, last_synced_at=datetime(\'now\') WHERE entity_type=? AND entity_id=?');

  function copyShots(root, shots) {
    const dir = path.join(root, 'Screenshots'); let copied = 0;
    for (const s of shots) {
      const src = path.join(backup.SHOT_DIR, s.filename); if (!fs.existsSync(src)) continue;
      const dst = path.join(dir, s.filename);
      if (fs.existsSync(dst)) continue; // never overwrite
      fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL); copied++;
    }
    return copied;
  }

  function syncEntity(type, id, file, render, summary) {
    const rec = getRec.get(type, id);
    const renderHash = sha256(render);
    const exists = fs.existsSync(file);
    const fresh = () => { atomicWrite(file, render); upsert.run(type, id, file, renderHash, renderHash, 'synced'); };
    if (!exists && !rec) { fresh(); summary.created++; log('info', `Created ${path.relative(summary.root, file)}`); return; }
    if (!exists && rec) { fresh(); summary.created++; log('warn', `File was missing from the vault (moved or deleted); re-created ${path.relative(summary.root, file)}`); return; }
    const fileHash = readHash(file);
    if (!rec) {
      if (fileHash === renderHash) { upsert.run(type, id, file, fileHash, renderHash, 'synced'); summary.unchanged++; log('info', `Adopted existing identical file ${path.relative(summary.root, file)}`); return; }
      const head = fs.readFileSync(file, 'utf8').slice(0, 2000);
      const owned = head.includes(`orbit_id: ${JSON.stringify(id)}`);
      upsert.run(type, id, file, fileHash, '', 'conflict');
      summary.conflicts.push({ type, id, file, reason: owned ? 'File with this ORBIT id exists but ORBIT has no sync history for it' : 'A different file already exists at this path' });
      log('conflict', `Not overwritten: ${path.relative(summary.root, file)} (${owned ? 'unrecorded copy of this item' : 'unrelated file at path'})`); return;
    }
    const vaultChanged = fileHash !== rec.content_hash;
    const orbitChanged = renderHash !== rec.source_hash;
    if (!vaultChanged && !orbitChanged) { summary.unchanged++; return; }
    if (!vaultChanged && orbitChanged) { atomicWrite(file, render); upsert.run(type, id, file, renderHash, renderHash, 'synced'); summary.updated++; log('info', `Updated ${path.relative(summary.root, file)}`); return; }
    if (vaultChanged && !orbitChanged) { setStatus.run('vault-modified', type, id); summary.vaultModified.push({ type, id, file }); log('warn', `Edited in Obsidian, left untouched: ${path.relative(summary.root, file)}`); return; }
    setStatus.run('conflict', type, id);
    summary.conflicts.push({ type, id, file, reason: 'Edited in both ORBIT and the vault since the last sync' });
    log('conflict', `Conflict (edited in both places), nothing overwritten: ${path.relative(summary.root, file)}`);
  }

  function sync(opts = {}) {
    const cfg = rootDir(settings);
    if (!cfg) throw new Error('No Obsidian vault is connected');
    const test = testConnection(cfg.vault);
    if (!test.ok) throw new Error('Vault is not accessible: ' + test.checks.filter(c => !c.pass).map(c => c.detail || c.name).join('; '));
    const summary = { root: cfg.root, created: 0, updated: 0, unchanged: 0, conflicts: [], vaultModified: [], screenshotsCopied: 0, orphans: 0, errors: [] };
    log('info', `Sync started → ${cfg.root}`);
    fs.mkdirSync(cfg.root, { recursive: true });
    for (const f of FOLDERS) fs.mkdirSync(path.join(cfg.root, f), { recursive: true });
    const only = opts.onlyResearchId || null;
    for (const t of only ? [] : db.prepare('SELECT * FROM trades').all()) {
      try {
        const shots = db.prepare('SELECT * FROM trade_screenshots WHERE trade_id=? ORDER BY created_at').all(t.id);
        summary.screenshotsCopied += copyShots(cfg.root, shots);
        const rec = getRec.get('trade', t.id);
        const file = rec && fs.existsSync(rec.file_path) ? rec.file_path : tradePath(cfg.root, t);
        syncEntity('trade', t.id, file, renderTrade(t, shots), summary);
      } catch (e) { summary.errors.push(`trade ${t.id}: ${e.message}`); log('error', `trade ${t.id}: ${e.message}`); }
    }
    for (const r of only ? db.prepare('SELECT * FROM research_items WHERE id=?').all(only) : db.prepare('SELECT * FROM research_items').all()) {
      try {
        const rec = getRec.get('research', r.id);
        const file = rec && fs.existsSync(rec.file_path) ? rec.file_path : researchPath(cfg.root, r);
        syncEntity('research', r.id, file, renderResearch(r), summary);
      } catch (e) { summary.errors.push(`research ${r.id}: ${e.message}`); log('error', `research ${r.id}: ${e.message}`); }
    }
    for (const rec of only ? [] : db.prepare('SELECT * FROM obsidian_sync').all()) {
      const table = rec.entity_type === 'trade' ? 'trades' : 'research_items';
      if (!db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(rec.entity_id)) {
        db.prepare('DELETE FROM obsidian_sync WHERE id=?').run(rec.id); summary.orphans++;
        log('info', `Item deleted in ORBIT; vault file kept: ${path.relative(cfg.root, rec.file_path)}`);
      }
    }
    summary.duplicates = scanDuplicates().duplicates;
    log(summary.conflicts.length || summary.errors.length ? 'warn' : 'info', `Sync finished: ${summary.created} created, ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.conflicts.length} conflicts, ${summary.vaultModified.length} vault-edited, ${summary.errors.length} errors`);
    return summary;
  }

  function scanDuplicates() {
    const cfg = rootDir(settings);
    if (!cfg || !fs.existsSync(cfg.root)) return { scanned: 0, duplicates: [] };
    const found = new Map(); let scanned = 0;
    const walk = (dir, depth = 0) => {
      if (depth > 8 || scanned > 20000) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.')) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, depth + 1);
        else if (e.name.endsWith('.md')) {
          scanned++;
          const head = fs.readFileSync(p, 'utf8').slice(0, 1500);
          const m = /^orbit_id:\s*"([^"]+)"/m.exec(head);
          if (m) { if (!found.has(m[1])) found.set(m[1], []); found.get(m[1]).push(p); }
        }
      }
    };
    walk(cfg.root);
    return { scanned, duplicates: [...found.entries()].filter(([, v]) => v.length > 1).map(([id, files]) => ({ id, files })) };
  }

  function status() {
    const cfg = rootDir(settings);
    const rows = db.prepare('SELECT * FROM obsidian_sync ORDER BY last_synced_at DESC').all();
    // live check of vault edits
    const items = rows.map(r => {
      let live = r.status;
      try { if (!fs.existsSync(r.file_path)) live = 'missing'; else if (readHash(r.file_path) !== r.content_hash && r.status === 'synced') live = 'vault-modified'; } catch { live = 'unreadable'; }
      return { ...r, status: live, file_path: cfg ? path.relative(cfg.vault, r.file_path) : r.file_path };
    });
    const counts = items.reduce((m, i) => (m[i.status] = (m[i.status] || 0) + 1, m), {});
    return { connected: !!cfg, vault: cfg?.vault || null, root: cfg?.root || null, rootFolder: settings.get('obsidian_root_folder'), connection: cfg ? testConnection(cfg.vault) : null, counts, items, lastSync: rows[0]?.last_synced_at || null };
  }

  function resolve(type, id, action) {
    const rec = getRec.get(type, id); const cfg = rootDir(settings);
    if (!rec || !cfg) throw new Error('No sync record for this item');
    let render;
    if (type === 'trade') { const t = db.prepare('SELECT * FROM trades WHERE id=?').get(id); if (!t) throw new Error('Item no longer exists in ORBIT'); render = renderTrade(t, db.prepare('SELECT * FROM trade_screenshots WHERE trade_id=?').all(id)); }
    else { const r = db.prepare('SELECT * FROM research_items WHERE id=?').get(id); if (!r) throw new Error('Item no longer exists in ORBIT'); render = renderResearch(r); }
    const rh = sha256(render);
    if (action === 'keep-vault') {
      if (!fs.existsSync(rec.file_path)) throw new Error('Vault file is missing');
      upsert.run(type, id, rec.file_path, readHash(rec.file_path), rh, 'vault-modified');
      log('info', `Kept vault version of ${path.basename(rec.file_path)}`); return { action, file: rec.file_path };
    }
    if (action === 'use-orbit') {
      let backupPath = null;
      if (fs.existsSync(rec.file_path)) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        backupPath = path.join(cfg.root, 'ORBIT Backups', `${stamp} ${path.basename(rec.file_path)}`);
        fs.mkdirSync(path.dirname(backupPath), { recursive: true }); fs.copyFileSync(rec.file_path, backupPath, fs.constants.COPYFILE_EXCL);
      }
      atomicWrite(rec.file_path, render); upsert.run(type, id, rec.file_path, rh, rh, 'synced');
      log('info', `Overwrote vault file with ORBIT version after confirmation (previous copy: ${backupPath ? path.relative(cfg.root, backupPath) : 'none'})`);
      return { action, backup: backupPath };
    }
    throw new Error('action must be keep-vault or use-orbit');
  }

  function writeBackupToVault() {
    const cfg = rootDir(settings); if (!cfg) throw new Error('No Obsidian vault is connected');
    const data = JSON.stringify(backup.exportAll(db, { screenshots: false, marketData: false }));
    const file = path.join(cfg.root, 'ORBIT Backups', `orbit-backup-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`);
    atomicWrite(file, data); log('info', `Wrote JSON backup to ${path.relative(cfg.root, file)}`);
    return { file };
  }
  return { sync, status, resolve, scanDuplicates, log, writeBackupToVault };
}
module.exports = { make, testConnection, browse, rootDir, renderTrade, renderResearch, tradePath, FOLDERS, inside };
