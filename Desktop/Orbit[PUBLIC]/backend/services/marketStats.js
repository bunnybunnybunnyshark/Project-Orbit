'use strict';
// Statistics computed ONLY from user-imported historical data in market_data. No data => explicit "unavailable".
const { minutesOfDay, addDays } = require('../utils/time');
const sess = require('../utils/sessions');
const rnd = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const stdev = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };

function dailyBars(db, symbol, from, to) {
  const rows = db.prepare(`SELECT ts, trade_date, is_intraday, open, high, low, close FROM market_data
    WHERE symbol = ? AND trade_date BETWEEN ? AND ? ORDER BY ts`).all(symbol, from || '0000-01-01', to || '9999-12-31');
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.trade_date)) byDate.set(r.trade_date, { daily: null, bars: [] });
    const e = byDate.get(r.trade_date);
    r.is_intraday ? e.bars.push(r) : (e.daily = r);
  }
  const out = [];
  for (const [date, e] of [...byDate.entries()].sort()) {
    if (e.daily && e.daily.open !== null && e.daily.close !== null) out.push({ date, open: e.daily.open, high: e.daily.high, low: e.daily.low, close: e.daily.close, source: 'daily' });
    else if (e.bars.length) {
      const b = e.bars.filter(x => x.high !== null && x.low !== null);
      if (!b.length) continue;
      out.push({ date, open: e.bars[0].open, high: Math.max(...b.map(x => x.high)), low: Math.min(...b.map(x => x.low)), close: e.bars[e.bars.length - 1].close, source: 'aggregated-intraday' });
    }
  }
  return out;
}

function volatility(bars) {
  const ranges = bars.filter(b => b.high !== null && b.low !== null).map(b => b.high - b.low);
  const rangePct = bars.filter(b => b.open).map(b => (b.high - b.low) / b.open * 100);
  const rets = [];
  for (let i = 1; i < bars.length; i++) if (bars[i - 1].close && bars[i].close !== null) rets.push((bars[i].close / bars[i - 1].close - 1) * 100);
  return { days: bars.length, avgRangePoints: rnd(mean(ranges)), avgRangePct: rnd(mean(rangePct), 3), returnStdevPct: rnd(stdev(rets), 3), returnObservations: rets.length,
    avgAbsReturnPct: rnd(mean(rets.map(Math.abs)), 3), upDays: bars.filter(b => b.close > b.open).length, downDays: bars.filter(b => b.close < b.open).length };
}
function dailyReturns(bars) {
  const m = new Map();
  for (let i = 1; i < bars.length; i++) if (bars[i - 1].close && bars[i].close !== null) m.set(bars[i].date, (bars[i].close / bars[i - 1].close - 1) * 100);
  return m;
}
function correlation(a, b) {
  const common = [...a.keys()].filter(d => b.has(d));
  const n = common.length;
  if (n < 5) return { n, value: null, note: n ? 'Fewer than 5 overlapping days — correlation not reported.' : 'No overlapping dates between NQ and ES data.' };
  const x = common.map(d => a.get(d)), y = common.map(d => b.get(d));
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  const value = sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  return { n, value: rnd(value, 3), note: null };
}
function periodChange(bars) {
  if (bars.length < 1 || !bars[0].open) return null;
  const first = bars[0], last = bars[bars.length - 1];
  return { from: first.date, to: last.date, startPrice: first.open, endPrice: last.close, changePoints: rnd(last.close - first.open), changePct: rnd((last.close / first.open - 1) * 100, 2), days: bars.length };
}

// Intraday session range stats per symbol
function sessionStats(db, symbol, windows, from, to) {
  const bars = db.prepare(`SELECT ts, trade_date, open, high, low, close FROM market_data WHERE symbol=? AND is_intraday=1 AND trade_date BETWEEN ? AND ? ORDER BY ts`)
    .all(symbol, from || '0000-01-01', to || '9999-12-31');
  if (!bars.length) return { available: false, reason: `${symbol} intraday data has not been imported for this range.`, sessions: [] };
  const groups = {};
  for (const b of bars) {
    const mins = minutesOfDay(b.ts.slice(11, 16));
    for (const name of sess.sessionsAt(mins, windows)) {
      const key = `${name}|${sess.sessionDateKey(b.trade_date, mins, windows[name], addDays)}`;
      (groups[key] ||= { name, date: key.split('|')[1], bars: [] }).bars.push(b);
    }
  }
  const per = {};
  for (const g of Object.values(groups)) {
    const hi = Math.max(...g.bars.map(b => b.high ?? -Infinity)), lo = Math.min(...g.bars.map(b => b.low ?? Infinity));
    if (!Number.isFinite(hi) || !Number.isFinite(lo)) continue;
    const open = g.bars[0].open, close = g.bars[g.bars.length - 1].close;
    (per[g.name] ||= []).push({ date: g.date, range: hi - lo, pct: open ? (hi - lo) / open * 100 : null, move: close - open, bars: g.bars.length });
  }
  const sessions = sess.SESSION_NAMES.map(name => {
    const a = per[name] || [];
    // Only count sessions with reasonable bar coverage to avoid partial-day distortion
    const maxBars = a.length ? Math.max(...a.map(x => x.bars)) : 0;
    const full = a.filter(x => x.bars >= maxBars * 0.5);
    return { name, window: windows[name], sessionsObserved: full.length, partialExcluded: a.length - full.length,
      avgRangePoints: rnd(mean(full.map(x => x.range))), avgRangePct: rnd(mean(full.filter(x => x.pct !== null).map(x => x.pct)), 3),
      avgAbsMovePoints: rnd(mean(full.map(x => Math.abs(x.move)))), avgNetMovePoints: rnd(mean(full.map(x => x.move))),
      upSessions: full.filter(x => x.move > 0).length, downSessions: full.filter(x => x.move < 0).length };
  });
  return { available: true, sessions };
}

// Reaction around a timestamp (ET wall clock) using intraday bars.
function reaction(db, symbol, date, timeHHMM, windowMin) {
  if (!timeHHMM) return { available: false, reason: 'Event time not recorded' };
  const start = `${date} ${timeHHMM.padStart(5, '0')}:00`;
  const endMin = Math.min(minutesOfDay(timeHHMM) + windowMin, 24 * 60 - 1);
  const end = `${date} ${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}:59`;
  const bars = db.prepare('SELECT ts, open, high, low, close FROM market_data WHERE symbol=? AND is_intraday=1 AND ts >= ? AND ts <= ? ORDER BY ts').all(symbol, start, end);
  if (!bars.length) return { available: false, reason: `${symbol} data for ${date} ${timeHHMM} ET has not been imported` };
  if (bars[0].ts.slice(0, 16) !== start.slice(0, 16) && minutesOfDay(bars[0].ts.slice(11, 16)) - minutesOfDay(timeHHMM) > 5)
    return { available: false, reason: `First available bar is ${bars[0].ts.slice(11, 16)} ET, more than 5 minutes after the event` };
  const hi = Math.max(...bars.map(b => b.high)), lo = Math.min(...bars.map(b => b.low));
  const open = bars[0].open, close = bars[bars.length - 1].close;
  return { available: true, startPrice: open, endPrice: close, movePoints: rnd(close - open), movePct: rnd((close / open - 1) * 100, 3), rangePoints: rnd(hi - lo), barCount: bars.length, windowMin, firstBar: bars[0].ts.slice(11, 16), lastBar: bars[bars.length - 1].ts.slice(11, 16) };
}
module.exports = { dailyBars, volatility, dailyReturns, correlation, periodChange, sessionStats, reaction, rnd, mean };
