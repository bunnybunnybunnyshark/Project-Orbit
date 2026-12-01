'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const { uuid } = require('../utils/ids');
const { parseCSVObjects, toCSV } = require('../utils/csv');
const tc = require('../services/tradeCalc');
const stats = require('../services/stats');
const backup = require('../services/backup');
const cfg = require('../../config/default.json');

const COLUMNS = ['id', 'trade_date', 'instrument', 'direction', 'result', 'session', 'strategy', 'entry_price', 'exit_price',
  'stop_price', 'target_price', 'contracts', 'entry_time', 'exit_time', 'duration_min', 'points', 'ticks', 'risk_amount', 'pnl_dollars',
  'why_entered', 'why_exited', 'confirmations', 'market_conditions', 'news_context', 'did_well', 'did_wrong', 'learned',
  'emotional_state', 'mistakes', 'tags'];
const CSV_ALIASES = { date: 'trade_date', stop_loss: 'stop_price', take_profit: 'target_price', pnl: 'pnl_dollars', setup: 'strategy' };
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

module.exports = function journalRoutes(ctx) {
  const { db, settings } = ctx;
  const router = express.Router();
  const getTrade = db.prepare('SELECT * FROM trades WHERE id = ?');
  const shotsFor = db.prepare('SELECT * FROM trade_screenshots WHERE trade_id = ? ORDER BY created_at, id');

  function ensureStrategy(name) {
    if (name) db.prepare('INSERT OR IGNORE INTO strategies(name) VALUES (?)').run(name);
  }
  function insertTrade(rec, id = uuid()) {
    const full = tc.derive(rec);
    const cols = COLUMNS.filter(c => c !== 'id');
    db.prepare(`INSERT INTO trades (id, ${cols.join(',')}, points_source, pnl_source) VALUES (?, ${cols.map(() => '?').join(',')}, ?, ?)`)
      .run(id, ...cols.map(c => (full[c] === undefined ? null : full[c])), full.points_source, full.pnl_source);
    ensureStrategy(full.strategy);
    return id;
  }
  function updateTrade(id, rec) {
    const full = tc.derive(rec);
    const cols = COLUMNS.filter(c => c !== 'id');
    db.prepare(`UPDATE trades SET ${cols.map(c => `${c} = ?`).join(', ')}, points_source = ?, pnl_source = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(...cols.map(c => (full[c] === undefined ? null : full[c])), full.points_source, full.pnl_source, id);
    ensureStrategy(full.strategy);
  }
  function filters(q) {
    const where = [], args = [];
    if (q.from) { where.push('trade_date >= ?'); args.push(q.from); }
    if (q.to) { where.push('trade_date <= ?'); args.push(q.to); }
    for (const k of ['instrument', 'direction', 'session', 'strategy']) if (q[k]) { where.push(`${k} = ? COLLATE NOCASE`); args.push(q[k]); }
    if (q.result) {
      if (q.result === 'Unclassified') where.push('result IS NULL');
      else { where.push('result = ?'); args.push(q.result); }
    }
    if (q.q) {
      const like = `%${String(q.q).replace(/[%_]/g, m => '\\' + m)}%`;
      const fields = ['strategy', 'why_entered', 'why_exited', 'confirmations', 'market_conditions', 'news_context', 'did_well', 'did_wrong', 'learned', 'emotional_state', 'mistakes', 'tags'];
      where.push('(' + fields.map(f => `${f} LIKE ? ESCAPE '\\'`).join(' OR ') + ')');
      fields.forEach(() => args.push(like));
    }
    return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
  }
  function queryTrades(q) {
    const { sql, args } = filters(q);
    const sortMap = { date: 'trade_date', instrument: 'instrument', points: 'points', result: 'result', strategy: 'strategy', session: 'session' };
    const col = sortMap[q.sort] || 'trade_date';
    const dir = String(q.dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    return db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM trade_screenshots s WHERE s.trade_id = t.id) AS screenshot_count
      FROM trades t ${sql} ORDER BY ${col} IS NULL, ${col} ${dir}, entry_time DESC, created_at DESC`).all(...args);
  }

  router.get('/trades', (req, res) => {
    const rows = queryTrades(req.query);
    res.json({ count: rows.length, trades: rows });
  });

  router.get('/trades/:id', (req, res) => {
    const t = getTrade.get(req.params.id);
    if (!t) return res.status(404).json({ error: 'Trade not found' });
    t.screenshots = shotsFor.all(t.id).map(s => ({ ...s, url: `/uploads/screenshots/${s.filename}` }));
    res.json(t);
  });

  router.post('/trades', (req, res) => {
    const { record, errors } = tc.normalize(req.body || {});
    if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });
    if (!record.trade_date) record.trade_date = new Date().toISOString().slice(0, 10);
    const id = insertTrade(record);
    const dup = findDuplicates(record, id);
    res.status(201).json({ id, duplicateWarning: dup.length ? `Possible duplicate of ${dup.length} existing trade(s)` : null, trade: getTrade.get(id) });
  });

  router.put('/trades/:id', (req, res) => {
    if (!getTrade.get(req.params.id)) return res.status(404).json({ error: 'Trade not found' });
    const { record, errors } = tc.normalize(req.body || {});
    if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });
    if (!record.trade_date) record.trade_date = getTrade.get(req.params.id).trade_date;
    updateTrade(req.params.id, record);
    res.json({ trade: getTrade.get(req.params.id) });
  });

  router.delete('/trades/:id', (req, res) => {
    if (req.query.confirm !== 'yes') return res.status(400).json({ error: 'Deletion requires confirm=yes' });
    const t = getTrade.get(req.params.id);
    if (!t) return res.status(404).json({ error: 'Trade not found' });
    const shots = shotsFor.all(t.id);
    db.prepare('DELETE FROM trades WHERE id = ?').run(t.id);
    db.prepare("DELETE FROM bookmarks WHERE entity_type = 'trade' AND entity_id = ?").run(t.id);
    for (const s of shots) fs.rmSync(path.join(backup.SHOT_DIR, s.filename), { force: true });
    res.json({ deleted: t.id, screenshotsRemoved: shots.length });
  });

  // ---- screenshots (raw body upload; filename in x-filename header) ----
  router.post('/trades/:id/screenshots', express.raw({ type: () => true, limit: cfg.maxScreenshotBytes }), (req, res) => {
    if (!getTrade.get(req.params.id)) return res.status(404).json({ error: 'Trade not found' });
    const phase = String(req.query.phase || '');
    if (!['before', 'during', 'after'].includes(phase)) return res.status(400).json({ error: 'phase must be before, during or after' });
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim();
    if (!cfg.allowedImageTypes.includes(mime)) return res.status(415).json({ error: `Unsupported image type "${mime}"` });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Empty upload' });
    const b = req.body;
    const okMagic = (mime === 'image/png' && b.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) ||
      (mime === 'image/jpeg' && b[0] === 0xff && b[1] === 0xd8) ||
      (mime === 'image/gif' && b.slice(0, 3).toString() === 'GIF') ||
      (mime === 'image/webp' && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP');
    if (!okMagic) return res.status(400).json({ error: 'File content does not match its declared image type' });
    const id = uuid();
    const filename = `${id}${EXT[mime]}`;
    fs.mkdirSync(backup.SHOT_DIR, { recursive: true });
    fs.writeFileSync(path.join(backup.SHOT_DIR, filename), b);
    const original = decodeURIComponent(String(req.headers['x-filename'] || 'screenshot')).slice(0, 200);
    db.prepare('INSERT INTO trade_screenshots(id, trade_id, phase, filename, original_name, mime, size_bytes) VALUES (?,?,?,?,?,?,?)')
      .run(id, req.params.id, phase, filename, original, mime, b.length);
    res.status(201).json({ id, url: `/uploads/screenshots/${filename}`, phase });
  });

  router.delete('/screenshots/:id', (req, res) => {
    const s = db.prepare('SELECT * FROM trade_screenshots WHERE id = ?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Screenshot not found' });
    db.prepare('DELETE FROM trade_screenshots WHERE id = ?').run(s.id);
    fs.rmSync(path.join(backup.SHOT_DIR, s.filename), { force: true });
    res.json({ deleted: s.id });
  });

  // ---- strategies ----
  router.get('/strategies', (req, res) => {
    const rows = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM trades t WHERE t.strategy = s.name COLLATE NOCASE) AS trade_count FROM strategies s ORDER BY name`).all();
    res.json(rows);
  });
  router.post('/strategies', (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Strategy name is required' });
    db.prepare('INSERT INTO strategies(name, description) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET description = COALESCE(excluded.description, description)').run(name, req.body.description || null);
    res.status(201).json({ ok: true });
  });
  router.delete('/strategies/:id', (req, res) => {
    db.prepare('DELETE FROM strategies WHERE id = ?').run(req.params.id); // trades keep their strategy text
    res.json({ ok: true });
  });

  // ---- stats / analytics ----
  router.get('/stats', (req, res) => {
    const trades = queryTrades(req.query);
    res.json({ ...stats.summarize(trades), filtersApplied: Object.keys(req.query).length > 0 });
  });
  router.get('/analytics', (req, res) => res.json(stats.analytics(queryTrades(req.query))));

  // ---- duplicates ----
  function findDuplicates(rec, excludeId) {
    if (!rec.trade_date || !rec.instrument || !rec.direction || rec.entry_price === null) return [];
    return db.prepare(`SELECT id FROM trades WHERE trade_date = ? AND instrument = ? AND direction = ? AND entry_price = ?
      AND COALESCE(entry_time,'') = ? AND COALESCE(exit_price,-1) = ? AND id != ?`)
      .all(rec.trade_date, rec.instrument, rec.direction, rec.entry_price, rec.entry_time || '', rec.exit_price ?? -1, excludeId || '');
  }

  // ---- CSV ----
  router.get('/template.csv', (req, res) => {
    const headers = COLUMNS.filter(c => c !== 'id');
    const example = {
      trade_date: '2026-11-02', instrument: 'NQ', direction: 'Long', result: 'Win', session: 'NY AM', strategy: 'Example setup name',
      entry_price: '20000.00', exit_price: '20012.50', stop_price: '19995.00', target_price: '20015.00', contracts: '1',
      entry_time: '2026-11-02T09:45', exit_time: '2026-11-02T10:05',
    };
    res.type('text/csv').attachment('orbit-journal-template.csv').send(toCSV(headers, [example]));
  });
  router.get('/export.csv', (req, res) => {
    const rows = queryTrades(req.query);
    res.type('text/csv').attachment(`orbit-journal-${new Date().toISOString().slice(0, 10)}.csv`).send(toCSV(COLUMNS, rows));
  });
  router.post('/import/csv', express.text({ type: () => true, limit: '20mb' }), (req, res) => {
    const dryRun = req.query.dryRun === '1';
    const policy = req.query.duplicates === 'import' ? 'import' : 'skip';
    let parsed;
    try { parsed = parseCSVObjects(String(req.body || '')); } catch (e) { return res.status(400).json({ error: e.message }); }
    if (!parsed.records.length) return res.status(400).json({ error: 'CSV contains no data rows' });
    const known = new Set([...COLUMNS, ...Object.keys(CSV_ALIASES)]);
    const unknownColumns = parsed.headers.filter(h => h && !known.has(h));
    const report = { total: parsed.records.length, imported: 0, duplicatesSkipped: 0, invalid: [], unknownColumns, dryRun, duplicates: [] };
    const seen = new Set();
    const run = db.transaction(() => {
      for (const raw of parsed.records) {
        const obj = {};
        for (const [k, v] of Object.entries(raw)) obj[CSV_ALIASES[k] || k] = v;
        const { record, errors } = tc.normalize(obj);
        if (!record.trade_date) errors.push('Missing date');
        if (errors.length) { report.invalid.push({ line: raw.__line, errors }); continue; }
        const existingById = obj.id && getTrade.get(String(obj.id).trim());
        const fp = tc.fingerprint(record);
        const dup = existingById || findDuplicates(record).length || seen.has(fp);
        if (dup && policy === 'skip') { report.duplicatesSkipped++; report.duplicates.push({ line: raw.__line, reason: existingById ? 'same id' : 'same date/instrument/direction/entry' }); continue; }
        seen.add(fp);
        if (!dryRun) insertTrade(record, existingById ? uuid() : (String(obj.id || '').trim() || uuid()));
        report.imported++;
      }
    });
    run();
    res.json(report);
  });

  // ---- JSON backup / restore (journal only) ----
  router.get('/backup.json', (req, res) => {
    const data = backup.exportAll(db, { screenshots: req.query.screenshots !== '0', marketData: false });
    for (const t of Object.keys(data.tables)) if (!['trades', 'trade_screenshots', 'strategies'].includes(t)) data.tables[t] = [];
    res.attachment(`orbit-journal-backup-${new Date().toISOString().slice(0, 10)}.json`).type('application/json').send(JSON.stringify(data));
  });
  router.post('/restore', express.json({ limit: '200mb' }), (req, res) => {
    const mode = req.query.mode === 'replace' ? 'replace' : 'merge';
    if (mode === 'replace' && req.query.confirm !== 'yes') return res.status(400).json({ error: 'Replace requires confirm=yes' });
    try {
      const body = req.body;
      if (!body || body.orbit_backup !== true) throw new Error('Not a valid ORBIT backup file');
      const snap = backup.writeBackupFile(db, 'pre-restore'); // safety copy first
      body.tables = { strategies: body.tables?.strategies || [], trades: body.tables?.trades || [], trade_screenshots: body.tables?.trade_screenshots || [] };
      if (mode === 'replace') db.transaction(() => { db.prepare('DELETE FROM trade_screenshots').run(); db.prepare('DELETE FROM trades').run(); })();
      res.json({ mode, preRestoreBackup: snap.name, report: backup.restoreAll(db, body, { mode: 'merge' }) });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.stats = { queryTrades };
  return router;
};
