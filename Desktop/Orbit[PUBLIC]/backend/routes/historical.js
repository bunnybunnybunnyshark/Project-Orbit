'use strict';
const express = require('express');
const { uuid } = require('../utils/ids');
const { parseCSVObjects, toCSV } = require('../utils/csv');
const { isValidDate, normalizeTimestamp } = require('../utils/time');
const ms = require('../services/marketStats');

const CATEGORIES = ['CPI', 'PPI', 'PCE', 'FOMC', 'Interest Rate Decision', 'Nonfarm Payrolls', 'Unemployment', 'Powell Speech', 'Treasury', 'Geopolitical', 'Economic Announcement', 'Other'];
const FIELDS = ['event_name', 'category', 'event_date', 'event_time_et', 'economic_context', 'nq_reaction', 'es_reaction', 'observations', 'source', 'source_url', 'research_notes'];

module.exports = function historicalRoutes(ctx) {
  const { db } = ctx;
  const router = express.Router();
  const clean = (b) => Object.fromEntries(FIELDS.map(f => [f, b[f] === undefined || String(b[f]).trim() === '' ? null : String(b[f]).trim()]));
  const validate = (b) => {
    const e = [];
    if (!b.event_name || !String(b.event_name).trim()) e.push('event_name is required');
    if (!isValidDate(b.event_date)) e.push('event_date must be YYYY-MM-DD');
    if (b.event_time_et && !/^\d{1,2}:\d{2}$/.test(b.event_time_et)) e.push('event_time_et must be HH:MM');
    return e;
  };
  router.get('/categories', (req, res) => res.json(CATEGORIES));

  router.get('/records', (req, res) => {
    const where = [], args = [];
    const q = req.query;
    if (q.category) { where.push('category = ?'); args.push(q.category); }
    if (q.from) { where.push('event_date >= ?'); args.push(q.from); }
    if (q.to) { where.push('event_date <= ?'); args.push(q.to); }
    if (q.q) { where.push('(event_name LIKE ? OR observations LIKE ? OR research_notes LIKE ? OR economic_context LIKE ?)'); const l = `%${q.q}%`; args.push(l, l, l, l); }
    const rows = db.prepare(`SELECT h.*, EXISTS(SELECT 1 FROM bookmarks b WHERE b.entity_type='historical' AND b.entity_id=CAST(h.id AS TEXT)) AS bookmarked
      FROM historical_records h ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY event_date DESC, id DESC`).all(...args);
    res.json({ count: rows.length, records: rows });
  });
  router.post('/records', (req, res) => {
    const errs = validate(req.body || {}); if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });
    const r = clean(req.body);
    const info = db.prepare(`INSERT INTO historical_records(${FIELDS.join(',')}) VALUES (${FIELDS.map(() => '?').join(',')})`).run(...FIELDS.map(f => r[f]));
    res.status(201).json({ id: info.lastInsertRowid });
  });
  router.put('/records/:id', (req, res) => {
    const errs = validate(req.body || {}); if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });
    const r = clean(req.body);
    const info = db.prepare(`UPDATE historical_records SET ${FIELDS.map(f => `${f}=?`).join(',')}, updated_at=datetime('now') WHERE id=?`).run(...FIELDS.map(f => r[f]), req.params.id);
    info.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  });
  router.delete('/records/:id', (req, res) => {
    db.prepare("DELETE FROM bookmarks WHERE entity_type='historical' AND entity_id=?").run(String(req.params.id));
    const info = db.prepare('DELETE FROM historical_records WHERE id=?').run(req.params.id);
    info.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  });
  router.post('/records/:id/bookmark', (req, res) => {
    const id = String(req.params.id);
    const ex = db.prepare("SELECT id FROM bookmarks WHERE entity_type='historical' AND entity_id=?").get(id);
    if (ex) { db.prepare('DELETE FROM bookmarks WHERE id=?').run(ex.id); return res.json({ bookmarked: false }); }
    db.prepare("INSERT INTO bookmarks(entity_type, entity_id) VALUES ('historical', ?)").run(id); res.json({ bookmarked: true });
  });
  router.get('/records-template.csv', (req, res) => res.type('text/csv').attachment('orbit-historical-template.csv').send(toCSV(FIELDS, [{ event_name: 'Example event', category: 'CPI', event_date: '2026-01-14', event_time_et: '08:30', source: 'Your source' }])));
  router.post('/records/import/csv', express.text({ type: () => true, limit: '5mb' }), (req, res) => {
    let parsed; try { parsed = parseCSVObjects(String(req.body || '')); } catch (e) { return res.status(400).json({ error: e.message }); }
    const report = { total: parsed.records.length, imported: 0, invalid: [] };
    db.transaction(() => parsed.records.forEach(raw => {
      const errs = validate(raw); if (errs.length) return report.invalid.push({ line: raw.__line, errors: errs });
      const r = clean(raw); db.prepare(`INSERT INTO historical_records(${FIELDS.join(',')}) VALUES (${FIELDS.map(() => '?').join(',')})`).run(...FIELDS.map(f => r[f])); report.imported++;
    }))();
    res.json(report);
  });

  // ---- reactions computed from imported intraday data ----
  function computeFor(rec, windowMin) {
    return { NQ: ms.reaction(db, 'NQ', rec.event_date, rec.event_time_et, windowMin), ES: ms.reaction(db, 'ES', rec.event_date, rec.event_time_et, windowMin) };
  }
  router.get('/records/:id/reaction', (req, res) => {
    const rec = db.prepare('SELECT * FROM historical_records WHERE id=?').get(req.params.id);
    if (!rec) return res.status(404).json({ error: 'Not found' });
    const windowMin = Math.min(Math.max(Number(req.query.window) || 30, 1), 240);
    res.json({ record: rec.id, windowMin, ...computeFor(rec, windowMin) });
  });
  router.post('/records/:id/apply-reaction', (req, res) => {
    const rec = db.prepare('SELECT * FROM historical_records WHERE id=?').get(req.params.id);
    if (!rec) return res.status(404).json({ error: 'Not found' });
    const windowMin = Math.min(Math.max(Number(req.query.window) || 30, 1), 240);
    const r = computeFor(rec, windowMin);
    const text = (x, sym) => x.available ? `${sym}: ${x.movePoints >= 0 ? '+' : ''}${x.movePoints} pts (${x.movePct}%) over ${windowMin} min from ${x.firstBar} ET; range ${x.rangePoints} pts. Computed from imported data.` : null;
    const nq = text(r.NQ, 'NQ'), es = text(r.ES, 'ES');
    if (!nq && !es) return res.status(422).json({ error: 'No imported intraday data covers this event', details: r });
    db.prepare("UPDATE historical_records SET nq_reaction = COALESCE(?, nq_reaction), es_reaction = COALESCE(?, es_reaction), updated_at=datetime('now') WHERE id=?").run(nq, es, rec.id);
    res.json({ applied: { NQ: nq, ES: es } });
  });
  router.get('/reaction-summary', (req, res) => {
    const windowMin = Math.min(Math.max(Number(req.query.window) || 30, 1), 240);
    const where = [], args = [];
    if (req.query.category) { where.push('category = ?'); args.push(req.query.category); }
    if (req.query.from) { where.push('event_date >= ?'); args.push(req.query.from); }
    if (req.query.to) { where.push('event_date <= ?'); args.push(req.query.to); }
    const recs = db.prepare(`SELECT * FROM historical_records ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY event_date DESC`).all(...args);
    const rows = recs.map(r => ({ id: r.id, event_name: r.event_name, category: r.category, event_date: r.event_date, event_time_et: r.event_time_et, ...computeFor(r, windowMin) }));
    const agg = (sym) => {
      const ok = rows.map(r => r[sym]).filter(x => x.available);
      return { n: ok.length, of: rows.length, avgMovePoints: ms.rnd(ms.mean(ok.map(x => x.movePoints))), avgAbsMovePoints: ms.rnd(ms.mean(ok.map(x => Math.abs(x.movePoints)))), avgRangePoints: ms.rnd(ms.mean(ok.map(x => x.rangePoints))),
        up: ok.filter(x => x.movePoints > 0).length, down: ok.filter(x => x.movePoints < 0).length };
    };
    res.json({ windowMin, rows, NQ: agg('NQ'), ES: agg('ES'), source: 'Computed from your imported intraday data; events without bar coverage are excluded and counted in "of".' });
  });

  // ---- market data (historical numerical data import) ----
  router.get('/market-data/template.csv', (req, res) => res.type('text/csv').attachment('orbit-market-data-template.csv')
    .send(toCSV(['symbol', 'datetime', 'open', 'high', 'low', 'close', 'volume'], [{ symbol: 'NQ', datetime: '2026-01-14 09:30:00', open: '21000.00', high: '21010.25', low: '20998.50', close: '21005.00', volume: '1200' }])));
  router.get('/market-data/summary', (req, res) => {
    const rows = db.prepare(`SELECT symbol, COUNT(*) AS rows, SUM(is_intraday) AS intraday_rows, MIN(trade_date) AS first_date, MAX(trade_date) AS last_date, COUNT(DISTINCT trade_date) AS days FROM market_data GROUP BY symbol`).all();
    res.json({ symbols: rows, batches: db.prepare('SELECT * FROM market_data_batches ORDER BY created_at DESC').all() });
  });
  router.post('/market-data/import', express.text({ type: () => true, limit: '100mb' }), (req, res) => {
    const tz = req.query.tz === 'UTC' ? 'UTC' : 'ET';
    const defSym = ['NQ', 'ES'].includes(String(req.query.symbol).toUpperCase()) ? String(req.query.symbol).toUpperCase() : null;
    let parsed; try { parsed = parseCSVObjects(String(req.body || '')); } catch (e) { return res.status(400).json({ error: e.message }); }
    if (!parsed.records.length) return res.status(400).json({ error: 'CSV contains no data rows' });
    const hl = parsed.headers.map(h => h.toLowerCase().trim());
    const col = (...names) => parsed.headers[hl.findIndex(h => names.includes(h))];
    const cTs = col('datetime', 'timestamp', 'date', 'time', 'date_time'), cSym = col('symbol', 'instrument');
    const cO = col('open', 'o'), cH = col('high', 'h'), cL = col('low', 'l'), cC = col('close', 'c', 'last');
    const cV = col('volume', 'vol', 'v');
    const missing = [];
    if (!cTs) missing.push('datetime/date'); if (!cC) missing.push('close'); if (!cSym && !defSym) missing.push('symbol (or pass ?symbol=NQ|ES)');
    if (missing.length) return res.status(400).json({ error: `Missing required column(s): ${missing.join(', ')}`, headersFound: parsed.headers });
    const batch = uuid();
    const report = { batch, total: parsed.records.length, imported: 0, duplicatesSkipped: 0, invalid: [], timezoneAssumed: tz === 'UTC' ? 'UTC (converted to Eastern Time)' : 'Eastern Time' };
    const ins = db.prepare('INSERT OR IGNORE INTO market_data(symbol,ts,trade_date,is_intraday,open,high,low,close,volume,batch_id) VALUES (?,?,?,?,?,?,?,?,?,?)');
    const n = (v) => { if (v === undefined || String(v).trim() === '') return null; const x = Number(String(v).replace(/,/g, '')); return Number.isFinite(x) ? x : NaN; };
    db.transaction(() => {
      for (const r of parsed.records) {
        const sym = String(cSym ? r[cSym] : defSym).toUpperCase().replace(/[^A-Z]/g, '').replace(/^(NQ|MNQ).*/, 'NQ').replace(/^(ES|MES).*/, 'ES');
        const t = normalizeTimestamp(r[cTs], tz === 'UTC' ? 'UTC' : 'ET');
        const [o, h, l, c, v] = [cO && n(r[cO]), cH && n(r[cH]), cL && n(r[cL]), n(r[cC]), cV && n(r[cV])];
        const errs = [];
        if (!['NQ', 'ES'].includes(sym)) errs.push(`unknown symbol "${cSym ? r[cSym] : ''}"`);
        if (!t) errs.push(`unreadable date/time "${r[cTs]}"`);
        if ([o, h, l, c, v].some(x => Number.isNaN(x))) errs.push('non-numeric price/volume');
        if (c === null) errs.push('close is required');
        if (h !== null && l !== null && h < l) errs.push('high is below low');
        if (errs.length) { if (report.invalid.length < 200) report.invalid.push({ line: r.__line, errors: errs }); continue; }
        const info = ins.run(sym, t.ts, t.date, t.intraday ? 1 : 0, o ?? null, h ?? null, l ?? null, c, v ?? null, batch);
        info.changes ? report.imported++ : report.duplicatesSkipped++;
      }
      if (report.imported) db.prepare('INSERT INTO market_data_batches(id, filename, source, timezone, rows_imported, rows_skipped) VALUES (?,?,?,?,?,?)')
        .run(batch, String(req.query.filename || 'upload.csv').slice(0, 200), String(req.query.source || 'user-supplied CSV').slice(0, 200), tz, report.imported, report.total - report.imported);
    })();
    report.invalidCount = report.total - report.imported - report.duplicatesSkipped;
    res.json(report);
  });
  router.delete('/market-data/batch/:id', (req, res) => {
    const n = db.prepare('DELETE FROM market_data WHERE batch_id = ?').run(req.params.id).changes;
    db.prepare('DELETE FROM market_data_batches WHERE id = ?').run(req.params.id);
    res.json({ rowsDeleted: n });
  });
  return router;
};
module.exports.CATEGORIES = CATEGORIES;
