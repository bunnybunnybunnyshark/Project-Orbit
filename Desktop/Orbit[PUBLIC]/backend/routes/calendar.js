'use strict';
const express = require('express');
const { isValidDate, nowET, addDays } = require('../utils/time');
const cal = require('../services/calendarKnowledge');
const fred = require('../services/fred');
const { parseCSVObjects, toCSV } = require('../utils/csv');

// Official FOMC 2026 schedule from federalreserve.gov/monetarypolicy/fomccalendars.htm (decision day = second day, 2:00 PM ET).
const FOMC_2026 = [['2026-01-28', false], ['2026-03-18', true], ['2026-04-29', false], ['2026-06-17', true], ['2026-07-29', false], ['2026-09-16', true], ['2026-10-28', false], ['2026-12-09', true]];

module.exports = function calendarRoutes(ctx) {
  const { db, settings } = ctx;
  const router = express.Router();

  const withEnrichment = (e) => {
    const k = cal.describe(e.name) || cal.describe(e.event_type);
    return { ...e,
      explanation: e.explanation || k?.ex || null,
      nq_note: e.nq_note || k?.nq || null,
      es_note: e.es_note || k?.es || null,
      explanation_is_generic: !e.explanation && !!k,
      actual_status: e.actual_value ? 'actual' : 'unavailable',
      forecast_status: e.forecast_value ? 'forecast' : 'unavailable',
      previous_status: e.previous_value ? 'previous' : 'unavailable' };
  };
  const BASE = `SELECT * FROM economic_events`;

  router.get('/events', (req, res) => {
    const today = nowET().date;
    const where = [], args = [];
    const range = req.query.range;
    if (range === 'today') { where.push('event_date = ?'); args.push(today); }
    else if (range === 'tomorrow') { where.push('event_date = ?'); args.push(addDays(today, 1)); }
    else if (range === 'week') {
      const d = new Date(today + 'T12:00:00Z'); const dow = d.getUTCDay(); // Mon-Sun week
      const mon = addDays(today, -((dow + 6) % 7)); where.push('event_date BETWEEN ? AND ?'); args.push(mon, addDays(mon, 6));
    } else if (range === 'upcoming') { where.push('event_date >= ?'); args.push(today); }
    else if (range === 'past') { where.push('event_date < ?'); args.push(today); }
    if (req.query.from) { where.push('event_date >= ?'); args.push(req.query.from); }
    if (req.query.to) { where.push('event_date <= ?'); args.push(req.query.to); }
    if (req.query.importance) { where.push('importance = ?'); args.push(req.query.importance); }
    if (req.query.q) { where.push('(name LIKE ? OR event_type LIKE ?)'); args.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    const order = range === 'past' ? 'DESC' : 'ASC';
    const rows = db.prepare(`${BASE} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY event_date ${order}, COALESCE(event_time_et,'99:99') ${order}`).all(...args);
    res.json({ today, count: rows.length, events: rows.map(withEnrichment) });
  });

  function validate(b) {
    const errs = [];
    if (!b.name || !String(b.name).trim()) errs.push('Event name is required');
    if (!isValidDate(b.event_date)) errs.push('event_date must be YYYY-MM-DD');
    if (b.event_time_et && !/^\d{1,2}:\d{2}$/.test(b.event_time_et)) errs.push('event_time_et must be HH:MM (Eastern Time)');
    if (b.importance && !['High', 'Medium', 'Low'].includes(b.importance)) errs.push('importance must be High, Medium or Low');
    return errs;
  }
  const FIELDS = ['name', 'event_type', 'event_date', 'event_time_et', 'previous_value', 'forecast_value', 'actual_value', 'importance', 'explanation', 'nq_note', 'es_note', 'source', 'source_url'];
  const clean = (b) => Object.fromEntries(FIELDS.map(f => [f, b[f] === undefined || String(b[f]).trim() === '' ? null : String(b[f]).trim()]));

  router.post('/events', (req, res) => {
    const errs = validate(req.body || {});
    if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });
    const r = clean(req.body);
    const k = cal.describe(r.name);
    if (!r.importance && k) r.importance = k.imp;
    if (!r.event_type && k) r.event_type = k.type;
    try {
      const info = db.prepare(`INSERT INTO economic_events(${FIELDS.join(',')}) VALUES (${FIELDS.map(() => '?').join(',')})`).run(...FIELDS.map(f => r[f]));
      res.status(201).json({ id: info.lastInsertRowid });
    } catch (e) { res.status(409).json({ error: 'An event with the same name, date and time already exists' }); }
  });
  router.put('/events/:id', (req, res) => {
    const errs = validate(req.body || {});
    if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });
    const r = clean(req.body);
    const info = db.prepare(`UPDATE economic_events SET ${FIELDS.map(f => `${f}=?`).join(',')}, updated_at=datetime('now') WHERE id=?`).run(...FIELDS.map(f => r[f]), req.params.id);
    info.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  });
  router.delete('/events/:id', (req, res) => {
    const info = db.prepare('DELETE FROM economic_events WHERE id=?').run(req.params.id);
    info.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  });

  router.post('/seed-fomc-2026', (req, res) => {
    const k = cal.describe('FOMC');
    const ins = db.prepare(`INSERT OR IGNORE INTO economic_events(name,event_type,event_date,event_time_et,importance,source,source_url,explanation) VALUES (?,?,?,?,?,?,?,?)`);
    let added = 0;
    db.transaction(() => FOMC_2026.forEach(([d, sep]) => {
      added += ins.run('FOMC Rate Decision', 'FOMC', d, '14:00', 'High', 'Federal Reserve (official FOMC calendar)', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
        k.ex + (sep ? ' This meeting is associated with a Summary of Economic Projections.' : '')).changes;
    }))();
    res.json({ added, skipped: FOMC_2026.length - added, note: 'Dates per the Federal Reserve’s published calendar; each date remains tentative until confirmed at the preceding meeting.' });
  });

  router.get('/template.csv', (req, res) => {
    res.type('text/csv').attachment('orbit-calendar-template.csv').send(toCSV(FIELDS, [{ name: 'CPI (MoM)', event_date: '2026-12-10', event_time_et: '08:30', importance: 'High', source: 'BLS release schedule' }]));
  });
  router.post('/import/csv', express.text({ type: () => true, limit: '5mb' }), (req, res) => {
    let parsed; try { parsed = parseCSVObjects(String(req.body || '')); } catch (e) { return res.status(400).json({ error: e.message }); }
    const report = { total: parsed.records.length, imported: 0, updated: 0, invalid: [] };
    db.transaction(() => {
      for (const raw of parsed.records) {
        const errs = validate(raw);
        if (errs.length) { report.invalid.push({ line: raw.__line, errors: errs }); continue; }
        const r = clean(raw); const k = cal.describe(r.name);
        if (!r.importance && k) r.importance = k.imp;
        const ex = db.prepare('SELECT id FROM economic_events WHERE name=? AND event_date=? AND COALESCE(event_time_et,\'\')=?').get(r.name, r.event_date, r.event_time_et || '');
        if (ex) {
          db.prepare(`UPDATE economic_events SET ${FIELDS.map(f => `${f}=COALESCE(?,${f})`).join(',')}, updated_at=datetime('now') WHERE id=?`).run(...FIELDS.map(f => r[f]), ex.id); report.updated++;
        } else { db.prepare(`INSERT INTO economic_events(${FIELDS.join(',')}) VALUES (${FIELDS.map(() => '?').join(',')})`).run(...FIELDS.map(f => r[f])); report.imported++; }
      }
    })();
    res.json(report);
  });

  // ---- FRED indicators (optional API key) ----
  router.get('/indicators', (req, res) => res.json({ keyConfigured: !!settings.get('fred_api_key'), indicators: fred.latest(db), source: 'FRED, Federal Reserve Bank of St. Louis' }));
  router.post('/indicators/refresh', async (req, res) => {
    const key = settings.get('fred_api_key');
    if (!key) return res.status(400).json({ error: 'No FRED API key configured. Add a free key in Settings → Economic data sources.' });
    const results = await fred.refresh(db, key, ctx.fredFetch);
    res.json({ results, failed: results.filter(r => !r.ok).length });
  });
  return router;
};
module.exports.FOMC_2026 = FOMC_2026;
