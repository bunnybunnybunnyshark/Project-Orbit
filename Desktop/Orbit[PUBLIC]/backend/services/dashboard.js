'use strict';
const { nowET, addDays } = require('../utils/time');
const stats = require('./stats');
const fred = require('./fred');
const cal = require('./calendarKnowledge');
const sess = require('../utils/sessions');

function parseNum(s) {
  if (s === null || s === undefined) return null;
  const m = /^\s*([-+]?\$?\s*[\d,]*\.?\d+)\s*([%KMBT]?)/i.exec(String(s).replace(/\s/g, ''));
  if (!m) return null;
  const v = Number(m[1].replace(/[$,]/g, '')); return Number.isFinite(v) ? v : null;
}
const KIND = { Inflation: 'inflation', Growth: 'growth', Manufacturing: 'growth', Employment: 'context', 'Federal Reserve': 'skip' };

function sentiment(db) {
  const today = nowET().date;
  const events = db.prepare(`SELECT * FROM economic_events WHERE event_date BETWEEN ? AND ? AND actual_value IS NOT NULL AND forecast_value IS NOT NULL ORDER BY event_date DESC`).all(addDays(today, -14), today);
  const supportive = [], pressure = [], context = [], ignored = [];
  for (const e of events) {
    const k = cal.describe(e.name) || cal.describe(e.event_type);
    const kind = k ? KIND[k.cat] : null;
    const a = parseNum(e.actual_value), f = parseNum(e.forecast_value);
    const line = `${e.name} (${e.event_date}): actual ${e.actual_value} vs forecast ${e.forecast_value}`;
    if (!kind || kind === 'skip' || a === null || f === null) { ignored.push(`${line} — not evaluated (unrecognised type or non-numeric values)`); continue; }
    if (a === f) { context.push(`${line} — in line with forecast`); continue; }
    if (kind === 'context') { context.push(`${line} — labour-market data can be read as growth-positive or rate-negative; not scored`); continue; }
    const above = a > f;
    const pressureSide = kind === 'inflation' ? above : !above;
    (pressureSide ? pressure : supportive).push(`${line} — ${kind === 'inflation' ? (above ? 'hotter than forecast' : 'cooler than forecast') : (above ? 'stronger than forecast' : 'weaker than forecast')}`);
  }
  const evaluable = supportive.length + pressure.length;
  let label, reason;
  if (evaluable < 2) { label = 'Unavailable'; reason = `Only ${evaluable} scoreable release(s) with both actual and forecast values in the last 14 days (minimum 2). Add actual/forecast values in the Economic Calendar to enable this assessment.`; }
  else if (supportive.length && pressure.length) { label = 'Mixed'; reason = `${supportive.length} release(s) leaned supportive and ${pressure.length} leaned toward pressure.`; }
  else if (supportive.length) { label = 'Bullish'; reason = `All ${evaluable} scoreable releases leaned supportive for equities.`; }
  else { label = 'Bearish'; reason = `All ${evaluable} scoreable releases leaned toward pressure on equities.`; }
  return { label, reason, evidenceFor: supportive, evidenceAgainst: pressure, context, notEvaluated: ignored, sampleSize: evaluable,
    method: 'Rules-based tally of U.S. releases from the last 14 days versus their forecasts (inflation above forecast = pressure; growth above forecast = supportive; labour data shown as context only). Single-factor, backward-looking and not a prediction.' };
}

function build(ctx) {
  const { db, settings } = ctx;
  const n = nowET(); const today = n.date;
  const windows = settings.sessions();
  const ind = Object.fromEntries(fred.latest(db).map(i => [i.id, i]));
  const hasInd = Object.values(ind).some(i => i.latest);
  const latestEvent = (re) => { const r = db.prepare(`SELECT * FROM economic_events WHERE actual_value IS NOT NULL AND event_date <= ? ORDER BY event_date DESC`).all(today).find(e => re.test(e.name)); return r || null; };
  const fmtEvt = (e) => e ? { name: e.name, date: e.event_date, actual: e.actual_value, forecast: e.forecast_value, previous: e.previous_value, source: e.source || 'manual entry' } : null;
  const fredLine = (i) => i?.latest ? { label: i.label, value: i.latest.value, asOf: i.latest.obs_date, change: i.change, source: 'FRED' } : null;

  const upcoming = db.prepare(`SELECT * FROM economic_events WHERE event_date >= ? ORDER BY event_date, COALESCE(event_time_et,'99:99') LIMIT 40`).all(today);
  const next7 = upcoming.filter(e => e.event_date <= addDays(today, 7));
  const todayEvents = upcoming.filter(e => e.event_date === today);
  const news = db.prepare(`SELECT id, title, publisher, published_at, category, url FROM news_articles ORDER BY published_at IS NULL, published_at DESC LIMIT 60`).all();
  const priority = ['Federal Reserve', 'Inflation', 'Interest Rates', 'Employment', 'Treasury'];
  const headlines = [...news.filter(a => priority.includes(a.category)), ...news.filter(a => !priority.includes(a.category))].slice(0, 8);
  const fedNews = news.filter(a => ['Federal Reserve', 'Interest Rates'].includes(a.category)).slice(0, 4);

  const keys = [...new Set(todayEvents.concat(next7).map(e => (cal.describe(e.name) || {}).type).filter(Boolean))];
  const history = keys.length ? db.prepare(`SELECT id, event_name, category, event_date, nq_reaction, es_reaction FROM historical_records WHERE ${keys.map(() => 'event_name LIKE ? OR category LIKE ?').join(' OR ')} ORDER BY event_date DESC LIMIT 6`).all(...keys.flatMap(k => [`%${k}%`, `%${k}%`])) : [];
  const obsFor = (cat) => db.prepare('SELECT id, title, body, created_at FROM research_items WHERE category = ? ORDER BY created_at DESC LIMIT 3').all(cat);

  const trades = db.prepare('SELECT * FROM trades').all();
  const sum = stats.summarize(trades);
  const bySession = stats.groupBy(trades, t => t.session, 'session').filter(r => r.classified >= 1 && r.winRate !== null).sort((a, b) => b.winRate - a.winRate || b.classified - a.classified);
  const strat = stats.groupBy(trades, t => t.strategy, 'strategy').sort((a, b) => b.total - a.total)[0] || null;
  const recent = db.prepare('SELECT id, trade_date, instrument, direction, result, session, strategy, points FROM trades ORDER BY trade_date IS NULL, trade_date DESC, created_at DESC LIMIT 5').all();

  const md = db.prepare('SELECT symbol, COUNT(*) c, MAX(trade_date) last FROM market_data GROUP BY symbol').all();
  const lastNews = db.prepare("SELECT MAX(last_fetched_at) t FROM news_sources WHERE last_status='ok'").get().t;
  const srcErr = db.prepare("SELECT name, last_error FROM news_sources WHERE enabled=1 AND last_status='error'").all();

  return {
    nowET: sess.describe(windows).nowET, sessions: sess.describe(windows).sessions,
    sentiment: sentiment(db),
    environment: {
      inflation: { latestReleases: [/^(?!.*core).*\bcpi\b/i, /core cpi/i, /^(?!.*core).*\bpce\b/i, /core pce/i, /^(?!.*core).*\bppi\b/i].map(re => fmtEvt(latestEvent(re))).filter(Boolean), fred: [ind.CPIAUCSL, ind.CPILFESL, ind.PCEPI, ind.PCEPILFE].map(fredLine).filter(Boolean) },
      rates: { fred: [ind.FEDFUNDS].map(fredLine).filter(Boolean), lastFomc: fmtEvt(latestEvent(/fomc|rate decision/i)), nextFomc: upcoming.find(e => /fomc/i.test(e.name) || /fomc/i.test(e.event_type || '')) || null },
      treasury: { fred: [ind.DGS2, ind.DGS10].map(fredLine).filter(Boolean) },
      fed: { headlines: fedNews },
      catalysts: next7.filter(e => e.importance === 'High').slice(0, 6),
      fredConfigured: !!settings.get('fred_api_key'), fredHasData: hasInd,
    },
    today: { events: todayEvents, upcoming: upcoming.slice(0, 6), headlines, history, nqObservations: obsFor('NQ Research'), esObservations: obsFor('ES Research') },
    performance: { total: sum.total, classified: sum.classified, winRate: sum.winRate, winRateBasis: sum.winRateBasis, totalPoints: sum.totalPoints, pointsN: sum.pointsN,
      bestSession: bySession[0] ? { session: bySession[0].session, winRate: bySession[0].winRate, n: bySession[0].classified } : null,
      mostUsedStrategy: strat ? { strategy: strat.strategy, trades: strat.total } : null, recent },
    dataStatus: { marketData: md, newsLastRefresh: lastNews, newsSourceErrors: srcErr, newsCount: news.length, eventCount: db.prepare('SELECT COUNT(*) c FROM economic_events').get().c },
  };
}
module.exports = { build, sentiment, parseNum };
