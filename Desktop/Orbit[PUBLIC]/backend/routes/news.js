'use strict';
const express = require('express');
const rss = require('../services/rss');
const { CATEGORIES, FRAMEWORK } = require('../services/newsFramework');

module.exports = function newsRoutes(ctx) {
  const { db } = ctx;
  const router = express.Router();
  rss.seedSources(db);

  const withFramework = (a) => {
    const fw = FRAMEWORK[a.category] || FRAMEWORK['General Markets'];
    return { ...a, bookmarked: !!a.bookmarked, framework: {
      label: 'General framework note for this category — not derived from the article text',
      whyItMatters: fw.why, implications: fw.implications },
    historical_context: historyFor(a) };
  };
  // Historical context = existing manual/imported research records in the same category family (real records only)
  const CAT_MAP = { 'Inflation': ['CPI', 'PPI', 'PCE', 'Inflation'], 'Federal Reserve': ['FOMC', 'Federal Reserve', 'Powell'], 'Interest Rates': ['FOMC', 'Interest Rate', 'Federal Reserve'], 'Employment': ['Nonfarm', 'Employment', 'Unemployment'], 'Treasury': ['Treasury'], 'Geopolitics': ['Geopolitical'] };
  function historyFor(a) {
    const keys = CAT_MAP[a.category];
    if (!keys) return { available: false, note: 'No historical-context mapping for this category.' };
    const rows = db.prepare(`SELECT id, event_name, event_date, nq_reaction, es_reaction FROM historical_records WHERE ${keys.map(() => 'category LIKE ?').join(' OR ')} ORDER BY event_date DESC LIMIT 3`).all(...keys.map(k => `%${k}%`));
    return rows.length ? { available: true, records: rows } : { available: false, note: 'No matching records in your Historical Intelligence database yet.' };
  }

  router.get('/categories', (req, res) => res.json(CATEGORIES));

  router.get('/articles', (req, res) => {
    const where = [], args = [];
    const q = req.query;
    if (q.category) { where.push('a.category = ?'); args.push(q.category); }
    if (q.from) { where.push("date(a.published_at) >= ?"); args.push(q.from); }
    if (q.to) { where.push("date(a.published_at) <= ?"); args.push(q.to); }
    if (q.q) { where.push("(a.title LIKE ? OR a.summary LIKE ? OR a.publisher LIKE ?)"); const l = `%${q.q}%`; args.push(l, l, l); }
    if (q.bookmarked === '1') where.push("EXISTS (SELECT 1 FROM bookmarks b WHERE b.entity_type='news' AND b.entity_id = CAST(a.id AS TEXT))");
    const limit = Math.min(Number(q.limit) || 100, 500);
    const rows = db.prepare(`SELECT a.*, EXISTS (SELECT 1 FROM bookmarks b WHERE b.entity_type='news' AND b.entity_id = CAST(a.id AS TEXT)) AS bookmarked
      FROM news_articles a ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY a.published_at IS NULL, a.published_at DESC, a.fetched_at DESC LIMIT ${limit}`).all(...args);
    res.json({ count: rows.length, articles: rows.map(withFramework) });
  });

  router.post('/articles/:id/bookmark', (req, res) => {
    const id = String(req.params.id);
    if (!db.prepare('SELECT 1 FROM news_articles WHERE id = ?').get(id)) return res.status(404).json({ error: 'Article not found' });
    const ex = db.prepare("SELECT id FROM bookmarks WHERE entity_type='news' AND entity_id=?").get(id);
    if (ex) { db.prepare('DELETE FROM bookmarks WHERE id=?').run(ex.id); return res.json({ bookmarked: false }); }
    db.prepare("INSERT INTO bookmarks(entity_type, entity_id) VALUES ('news', ?)").run(id);
    res.json({ bookmarked: true });
  });

  router.post('/articles/:id/save-to-library', (req, res) => {
    const a = db.prepare('SELECT * FROM news_articles WHERE id = ?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Article not found' });
    const dup = db.prepare('SELECT id FROM research_items WHERE linked_news_id = ?').get(a.id);
    if (dup) return res.status(409).json({ error: 'Already saved to the Research Library', id: dup.id });
    const { uuid } = require('../utils/ids');
    const id = uuid();
    const fw = FRAMEWORK[a.category] || FRAMEWORK['General Markets'];
    const body = [`Source: ${a.publisher || 'unknown'} — ${a.published_at || 'date unavailable'}`, a.summary || '', '', `Category: ${a.category}`, `Framework note (general, not article-specific): ${fw.why}`].join('\n');
    db.prepare('INSERT INTO research_items(id,title,body,category,tags,source_url,linked_news_id) VALUES (?,?,?,?,?,?,?)')
      .run(id, a.title, body, 'News Article', a.category, a.url, a.id);
    res.status(201).json({ id });
  });

  // ---- sources ----
  router.get('/sources', (req, res) => res.json(db.prepare('SELECT * FROM news_sources ORDER BY is_builtin DESC, name').all()));
  router.post('/sources', async (req, res) => {
    const { name, url, publisher } = req.body || {};
    if (!name || !/^https?:\/\//i.test(url || '')) return res.status(400).json({ error: 'name and an http(s) url are required' });
    try { db.prepare('INSERT INTO news_sources(name,url,publisher,enabled) VALUES (?,?,?,1)').run(String(name).trim(), String(url).trim(), publisher || name); }
    catch (e) { return res.status(409).json({ error: 'A source with that URL already exists' }); }
    const src = db.prepare('SELECT * FROM news_sources WHERE url = ?').get(String(url).trim());
    res.status(201).json({ source: src, test: await rss.refreshSource(db, src, { force: true, fetcher: ctx.fetchText || rss.fetchText }) });
  });
  router.patch('/sources/:id', (req, res) => {
    db.prepare('UPDATE news_sources SET enabled = ? WHERE id = ?').run(req.body?.enabled ? 1 : 0, req.params.id);
    res.json({ ok: true });
  });
  router.delete('/sources/:id', (req, res) => {
    const s = db.prepare('SELECT * FROM news_sources WHERE id=?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Not found' });
    if (s.is_builtin) return res.status(400).json({ error: 'Built-in sources can be disabled but not deleted' });
    db.prepare('DELETE FROM news_sources WHERE id=?').run(s.id);
    res.json({ ok: true });
  });

  let refreshing = false;
  async function refreshAll(force) {
    if (refreshing) return { busy: true, results: [] };
    refreshing = true;
    try {
      const sources = db.prepare('SELECT * FROM news_sources WHERE enabled = 1').all();
      const results = await Promise.all(sources.map(s => rss.refreshSource(db, s, { force, fetcher: ctx.fetchText || rss.fetchText })));
      return { busy: false, results, errors: results.filter(r => r.status === 'error').length };
    } finally { refreshing = false; }
  }
  router.post('/refresh', async (req, res) => {
    const out = await refreshAll(req.query.force === '1');
    if (out.errors) ctx.notify?.('warn', `${out.errors} news source(s) could not be reached`);
    res.json(out);
  });
  router.refreshAll = refreshAll;
  return router;
};
