'use strict';
const express = require('express');
const sess = require('../utils/sessions');
const { isValidDate } = require('../utils/time');
const ms = require('../services/marketStats');

module.exports = function sessionRoutes(ctx) {
  const { db, settings } = ctx;
  const router = express.Router();

  router.get('/', (req, res) => {
    const windows = settings.sessions();
    const desc = sess.describe(windows);
    const from = isValidDate(req.query.from) ? req.query.from : null, to = isValidDate(req.query.to) ? req.query.to : null;
    const stats = { NQ: ms.sessionStats(db, 'NQ', windows, from, to), ES: ms.sessionStats(db, 'ES', windows, from, to) };
    // Journal results by session (real journal records only)
    const journal = require('../services/stats').groupBy(db.prepare('SELECT * FROM trades').all(), t => t.session, 'session');
    const notes = db.prepare('SELECT * FROM session_notes ORDER BY created_at DESC, id DESC').all();
    res.json({ ...desc, timezoneNote: 'Eastern Time (America/New_York); daylight saving is applied automatically by the system time-zone database. Windows are reference definitions you can edit in Settings.',
      stats, journal, notes });
  });
  router.put('/windows', (req, res) => {
    const w = req.body || {}; const out = {};
    for (const name of sess.SESSION_NAMES) {
      const v = w[name]; if (!v || !/^\d{1,2}:\d{2}$/.test(v.start || '') || !/^\d{1,2}:\d{2}$/.test(v.end || '')) return res.status(400).json({ error: `Invalid window for ${name} (use HH:MM)` });
      const pad = (t) => t.split(':').map((x, i) => i ? x : x.padStart(2, '0')).join(':');
      if (pad(v.start) === pad(v.end)) return res.status(400).json({ error: `${name}: start and end cannot be identical` });
      out[name] = { start: pad(v.start), end: pad(v.end) };
    }
    settings.set('sessions', JSON.stringify(out));
    res.json({ ok: true, sessions: out });
  });
  router.post('/windows/reset', (req, res) => { settings.set('sessions', JSON.stringify(sess.DEFAULT_SESSIONS)); res.json({ ok: true, sessions: sess.DEFAULT_SESSIONS }); });

  router.post('/notes', (req, res) => {
    const { session, instrument, note } = req.body || {};
    if (![...sess.SESSION_NAMES].includes(session)) return res.status(400).json({ error: 'Unknown session' });
    if (!note || !String(note).trim()) return res.status(400).json({ error: 'Note text is required' });
    if (instrument && !['NQ', 'ES'].includes(instrument)) return res.status(400).json({ error: 'instrument must be NQ or ES' });
    const info = db.prepare('INSERT INTO session_notes(session, instrument, note) VALUES (?,?,?)').run(session, instrument || null, String(note).trim());
    res.status(201).json({ id: info.lastInsertRowid });
  });
  router.delete('/notes/:id', (req, res) => { db.prepare('DELETE FROM session_notes WHERE id=?').run(req.params.id); res.json({ ok: true }); });
  return router;
};
