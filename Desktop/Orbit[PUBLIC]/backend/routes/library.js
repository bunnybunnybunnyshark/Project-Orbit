'use strict';
const express = require('express');
const { uuid } = require('../utils/ids');

const CATEGORIES = ['News Article', 'Economic Event Research', 'Historical Observation', 'Trading Note', 'Strategy', 'Screenshot', 'NQ Research', 'ES Research', 'General Market'];
module.exports = function libraryRoutes(ctx) {
  const { db } = ctx;
  const router = express.Router();
  router.get('/categories', (req, res) => res.json(CATEGORIES));
  router.get('/', (req, res) => {
    const where = [], args = [];
    const q = req.query;
    if (q.category) { where.push('r.category = ?'); args.push(q.category); }
    if (q.tag) { where.push("(',' || REPLACE(COALESCE(r.tags,''), ', ', ',') || ',') LIKE ?"); args.push(`%,${q.tag},%`); }
    if (q.from) { where.push('date(r.created_at) >= ?'); args.push(q.from); }
    if (q.to) { where.push('date(r.created_at) <= ?'); args.push(q.to); }
    if (q.q) { where.push('(r.title LIKE ? OR r.body LIKE ? OR r.tags LIKE ?)'); const l = `%${q.q}%`; args.push(l, l, l); }
    if (q.bookmarked === '1') where.push("EXISTS (SELECT 1 FROM bookmarks b WHERE b.entity_type='research' AND b.entity_id=r.id)");
    const rows = db.prepare(`SELECT r.*, EXISTS (SELECT 1 FROM bookmarks b WHERE b.entity_type='research' AND b.entity_id=r.id) AS bookmarked,
      (SELECT strategy FROM trades t WHERE t.id = r.linked_trade_id) AS linked_trade_label,
      (SELECT name || ' (' || event_date || ')' FROM economic_events e WHERE e.id = r.linked_event_id) AS linked_event_label
      FROM research_items r ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.created_at DESC, r.rowid DESC`).all(...args);
    res.json({ count: rows.length, items: rows });
  });
  router.get('/tags', (req, res) => {
    const m = new Map();
    for (const r of db.prepare("SELECT tags FROM research_items WHERE tags IS NOT NULL AND tags != ''").all()) for (const t of r.tags.split(',').map(s => s.trim()).filter(Boolean)) m.set(t, (m.get(t) || 0) + 1);
    res.json([...m.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count));
  });
  function check(b) {
    const e = [];
    if (!b.title || !String(b.title).trim()) e.push('title is required');
    if (b.category && !CATEGORIES.includes(b.category)) e.push(`category must be one of: ${CATEGORIES.join(', ')}`);
    if (b.linked_trade_id && !db.prepare('SELECT 1 FROM trades WHERE id=?').get(b.linked_trade_id)) e.push('linked_trade_id does not exist');
    if (b.linked_event_id && !db.prepare('SELECT 1 FROM economic_events WHERE id=?').get(b.linked_event_id)) e.push('linked_event_id does not exist');
    return e;
  }
  const val = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
  router.post('/', (req, res) => {
    const b = req.body || {}; const errs = check(b);
    if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });
    const id = uuid();
    db.prepare('INSERT INTO research_items(id,title,body,category,tags,source_url,linked_trade_id,linked_event_id) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, b.title.trim(), val(b.body), b.category || 'General Market', val(b.tags), val(b.source_url), val(b.linked_trade_id), val(b.linked_event_id));
    res.status(201).json({ id });
  });
  router.put('/:id', (req, res) => {
    const b = req.body || {}; const errs = check(b);
    if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });
    const info = db.prepare("UPDATE research_items SET title=?,body=?,category=?,tags=?,source_url=?,linked_trade_id=?,linked_event_id=?,updated_at=datetime('now') WHERE id=?")
      .run(b.title.trim(), val(b.body), b.category || 'General Market', val(b.tags), val(b.source_url), val(b.linked_trade_id), val(b.linked_event_id), req.params.id);
    info.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  });
  router.delete('/:id', (req, res) => {
    db.prepare("DELETE FROM bookmarks WHERE entity_type='research' AND entity_id=?").run(req.params.id);
    const info = db.prepare('DELETE FROM research_items WHERE id=?').run(req.params.id);
    info.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  });
  router.post('/:id/bookmark', (req, res) => {
    const id = req.params.id;
    if (!db.prepare('SELECT 1 FROM research_items WHERE id=?').get(id)) return res.status(404).json({ error: 'Not found' });
    const ex = db.prepare("SELECT id FROM bookmarks WHERE entity_type='research' AND entity_id=?").get(id);
    if (ex) { db.prepare('DELETE FROM bookmarks WHERE id=?').run(ex.id); return res.json({ bookmarked: false }); }
    db.prepare("INSERT INTO bookmarks(entity_type, entity_id) VALUES ('research', ?)").run(id); res.json({ bookmarked: true });
  });
  return router;
};
module.exports.CATEGORIES = CATEGORIES;
