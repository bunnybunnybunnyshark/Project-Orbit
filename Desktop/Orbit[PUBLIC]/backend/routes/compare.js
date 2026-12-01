'use strict';
const express = require('express');
const ms = require('../services/marketStats');
const { isValidDate } = require('../utils/time');

module.exports = function compareRoutes(ctx) {
  const { db, settings } = ctx;
  const router = express.Router();
  router.get('/', (req, res) => {
    const from = isValidDate(req.query.from) ? req.query.from : null, to = isValidDate(req.query.to) ? req.query.to : null;
    const nq = ms.dailyBars(db, 'NQ', from, to), es = ms.dailyBars(db, 'ES', from, to);
    const sourceRows = db.prepare('SELECT symbol, COUNT(*) AS rows FROM market_data GROUP BY symbol').all();
    const batches = db.prepare('SELECT filename, source, timezone, rows_imported, created_at FROM market_data_batches ORDER BY created_at DESC').all();
    const available = nq.length > 0 || es.length > 0;
    const vol = { NQ: ms.volatility(nq), ES: ms.volatility(es) };
    const nqR = ms.dailyReturns(nq), esR = ms.dailyReturns(es);
    const common = [...nqR.keys()].filter(d => esR.has(d)).sort();
    const relative = common.slice(-60).reverse().map(d => ({ date: d, nqPct: ms.rnd(nqR.get(d), 3), esPct: ms.rnd(esR.get(d), 3), diffPct: ms.rnd(nqR.get(d) - esR.get(d), 3) }));
    const nqOver = common.filter(d => nqR.get(d) > esR.get(d)).length;
    const windows = settings.sessions();
    const sessions = { NQ: ms.sessionStats(db, 'NQ', windows, from, to), ES: ms.sessionStats(db, 'ES', windows, from, to) };
    const rank = [];
    if (vol.NQ.days && vol.ES.days) {
      rank.push({ metric: 'Average daily range (% of open)', NQ: vol.NQ.avgRangePct, ES: vol.ES.avgRangePct, higher: vol.NQ.avgRangePct > vol.ES.avgRangePct ? 'NQ' : 'ES' });
      rank.push({ metric: 'Daily return std. deviation (%)', NQ: vol.NQ.returnStdevPct, ES: vol.ES.returnStdevPct, higher: (vol.NQ.returnStdevPct ?? 0) > (vol.ES.returnStdevPct ?? 0) ? 'NQ' : 'ES' });
      rank.push({ metric: 'Average absolute daily move (%)', NQ: vol.NQ.avgAbsReturnPct, ES: vol.ES.avgAbsReturnPct, higher: (vol.NQ.avgAbsReturnPct ?? 0) > (vol.ES.avgAbsReturnPct ?? 0) ? 'NQ' : 'ES' });
    }
    // Event reactions (only from user data)
    const hist = db.prepare('SELECT * FROM historical_records WHERE event_time_et IS NOT NULL ORDER BY event_date DESC LIMIT 200').all();
    const win = Math.min(Math.max(Number(req.query.window) || 30, 1), 240);
    const rows = hist.map(h => ({ event: h.event_name, category: h.category, date: h.event_date, NQ: ms.reaction(db, 'NQ', h.event_date, h.event_time_et, win), ES: ms.reaction(db, 'ES', h.event_date, h.event_time_et, win) })).filter(r => r.NQ.available || r.ES.available);
    const byCat = {};
    for (const r of rows) { const c = r.category || 'Uncategorised'; (byCat[c] ||= []).push(r); }
    const eventReactions = Object.entries(byCat).map(([category, arr]) => {
      const a = (s) => arr.map(r => r[s]).filter(x => x.available).map(x => Math.abs(x.movePoints));
      const both = arr.filter(r => r.NQ.available && r.ES.available);
      return { category, events: arr.length, nqN: a('NQ').length, esN: a('ES').length, nqAvgAbsMove: ms.rnd(ms.mean(a('NQ'))), esAvgAbsMove: ms.rnd(ms.mean(a('ES'))),
        nqAvgRange: ms.rnd(ms.mean(arr.map(r => r.NQ).filter(x => x.available).map(x => x.rangePoints))), esAvgRange: ms.rnd(ms.mean(arr.map(r => r.ES).filter(x => x.available).map(x => x.rangePoints))), bothN: both.length };
    });
    const observations = db.prepare("SELECT id, title, body, category, created_at FROM research_items WHERE category IN ('NQ Research','ES Research') ORDER BY created_at DESC LIMIT 10").all();
    res.json({
      available, range: { from, to },
      dataSource: available ? { description: 'Your imported historical CSV data (market_data table). Nothing is fetched live.', batches, rowsBySymbol: sourceRows } : null,
      sampleSizes: { NQDays: nq.length, ESDays: es.length, overlappingReturnDays: common.length },
      volatility: vol,
      correlation: ms.correlation(nqR, esR),
      periodChange: { NQ: ms.periodChange(nq), ES: ms.periodChange(es) },
      relativeMovement: { daysCompared: common.length, nqOutperformedDays: nqOver, esOutperformedOrEqualDays: common.length - nqOver, recent: relative },
      rankings: rank, sessions, eventReactions: { windowMin: win, eventsWithData: rows.length, byCategory: eventReactions, rows: rows.slice(0, 50) },
      observations,
    });
  });
  return router;
};
