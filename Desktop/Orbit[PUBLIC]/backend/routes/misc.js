'use strict';
const express = require('express');
const dashboard = require('../services/dashboard');
const { nowET } = require('../utils/time');
const cal = require('../services/calendarKnowledge');

module.exports = function miscRoutes(ctx) {
  const { db } = ctx;
  const router = express.Router();
  router.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  router.get('/dashboard', (req, res) => res.json(dashboard.build(ctx)));

  router.get('/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ q, groups: [] });
    const l = `%${q.replace(/[%_]/g, m => '\\' + m)}%`;
    const groups = [
      { name: 'Trades', route: '#/journal', rows: db.prepare(`SELECT id, COALESCE(trade_date,'undated') || ' ' || COALESCE(instrument,'') || ' ' || COALESCE(direction,'') AS title, strategy AS sub FROM trades
        WHERE strategy LIKE ? ESCAPE '\\' OR why_entered LIKE ? ESCAPE '\\' OR why_exited LIKE ? ESCAPE '\\' OR mistakes LIKE ? ESCAPE '\\' OR learned LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' LIMIT 8`).all(l, l, l, l, l, l) },
      { name: 'News', route: '#/news', rows: db.prepare("SELECT id, title, publisher AS sub FROM news_articles WHERE title LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\' ORDER BY published_at DESC LIMIT 8").all(l, l) },
      { name: 'Economic Calendar', route: '#/calendar', rows: db.prepare("SELECT id, name AS title, event_date AS sub FROM economic_events WHERE name LIKE ? ESCAPE '\\' ORDER BY event_date DESC LIMIT 8").all(l) },
      { name: 'Historical', route: '#/historical', rows: db.prepare("SELECT id, event_name AS title, event_date AS sub FROM historical_records WHERE event_name LIKE ? ESCAPE '\\' OR observations LIKE ? ESCAPE '\\' OR research_notes LIKE ? ESCAPE '\\' LIMIT 8").all(l, l, l) },
      { name: 'Research Library', route: '#/library', rows: db.prepare("SELECT id, title, category AS sub FROM research_items WHERE title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' LIMIT 8").all(l, l, l) },
    ].filter(g => g.rows.length);
    res.json({ q, groups });
  });

  router.get('/notifications', (req, res) => {
    const today = nowET().date;
    const stored = db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 30').all();
    const todays = db.prepare("SELECT name, event_time_et FROM economic_events WHERE event_date = ? AND importance = 'High' ORDER BY event_time_et").all(today)
      .map(e => ({ id: `evt-${e.name}`, level: 'event', message: `High-importance today: ${e.name}${e.event_time_et ? ' at ' + e.event_time_et + ' ET' : ''}`, is_read: 0, computed: true }));
    res.json({ unread: stored.filter(n => !n.is_read).length + todays.length, items: [...todays, ...stored] });
  });
  router.post('/notifications/read-all', (req, res) => { db.prepare('UPDATE notifications SET is_read = 1').run(); res.json({ ok: true }); });
  router.delete('/notifications', (req, res) => { db.prepare('DELETE FROM notifications').run(); res.json({ ok: true }); });

  router.get('/bookmarks', (req, res) => {
    const rows = db.prepare('SELECT * FROM bookmarks ORDER BY created_at DESC').all();
    const out = rows.map(b => {
      let item = null;
      if (b.entity_type === 'news') item = db.prepare('SELECT title, publisher AS sub, url FROM news_articles WHERE id=?').get(b.entity_id);
      if (b.entity_type === 'research') item = db.prepare('SELECT title, category AS sub FROM research_items WHERE id=?').get(b.entity_id);
      if (b.entity_type === 'historical') item = db.prepare('SELECT event_name AS title, event_date AS sub FROM historical_records WHERE id=?').get(b.entity_id);
      return item ? { ...b, ...item } : null;
    }).filter(Boolean);
    res.json(out);
  });
  return router;
};
