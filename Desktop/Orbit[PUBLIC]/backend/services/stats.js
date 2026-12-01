'use strict';
// Journal statistics. Rules: only classified trades (Win/Loss/Breakeven) count toward win rate;
// missing values are skipped (never treated as 0); every figure carries its sample size.
const CLASSIFIED = new Set(['Win', 'Loss', 'Breakeven']);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const sum = (a) => a.reduce((x, y) => x + y, 0);
const avg = (a) => (a.length ? sum(a) / a.length : null);
const rnd = (x, d = 2) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);

function summarize(trades) {
  const cls = trades.filter(t => CLASSIFIED.has(t.result));
  const wins = cls.filter(t => t.result === 'Win');
  const losses = cls.filter(t => t.result === 'Loss');
  const be = cls.filter(t => t.result === 'Breakeven');
  const pts = (arr) => arr.map(t => t.points).filter(num);
  const allPts = pts(trades);
  const dur = trades.map(t => t.duration_min).filter(num);
  const pnl = trades.map(t => t.pnl_dollars).filter(num);
  const winPts = pts(wins), lossPts = pts(losses);
  return {
    total: trades.length,
    classified: cls.length,
    unclassified: trades.length - cls.length,
    wins: wins.length, losses: losses.length, breakeven: be.length,
    winRate: cls.length ? rnd(wins.length / cls.length * 100, 1) : null,
    winRateBasis: cls.length,
    avgWin: rnd(avg(winPts)), avgWinN: winPts.length,
    avgLoss: rnd(avg(lossPts)), avgLossN: lossPts.length,
    biggestWin: winPts.length ? Math.max(...winPts) : null,
    biggestLoss: lossPts.length ? Math.min(...lossPts) : null,
    totalPoints: allPts.length ? rnd(sum(allPts)) : null,
    pointsN: allPts.length,
    avgPoints: rnd(avg(allPts)),
    avgDurationMin: rnd(avg(dur), 1), durationN: dur.length,
    totalPnl: pnl.length ? rnd(sum(pnl)) : null, pnlN: pnl.length,
    pnlMissing: trades.length - pnl.length,
    profitFactor: (winPts.length && lossPts.length && sum(lossPts) !== 0) ? rnd(sum(winPts) / Math.abs(sum(lossPts))) : null,
  };
}

function groupBy(trades, keyFn, label = 'key') {
  const m = new Map();
  for (const t of trades) {
    const keys = [].concat(keyFn(t)).filter(k => k !== null && k !== undefined && k !== '');
    for (const k of keys) { if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
  }
  return [...m.entries()].map(([k, arr]) => ({ [label]: k, ...summarize(arr) }));
}

// Split a free-text list field into normalised items.
function items(text) {
  if (!text) return [];
  return [...new Set(String(text).split(/[\n;,•]+/).map(s => s.replace(/^[\s\-*\d.)]+/, '').trim().toLowerCase()).filter(s => s.length > 1 && s.length < 120))];
}
function frequency(trades, field) {
  const m = new Map();
  for (const t of trades) for (const it of items(t[field])) m.set(it, (m.get(it) || 0) + 1);
  return [...m.entries()].map(([item, count]) => ({ item, count })).sort((a, b) => b.count - a.count || a.item.localeCompare(b.item));
}
function itemPerformance(trades, field) {
  const m = new Map();
  for (const t of trades) for (const it of items(t[field])) { if (!m.has(it)) m.set(it, []); m.get(it).push(t); }
  return [...m.entries()].map(([item, arr]) => ({ item, ...summarize(arr) })).sort((a, b) => b.total - a.total || a.item.localeCompare(b.item));
}

function cumulative(trades) {
  const ordered = trades.filter(t => num(t.points)).slice().sort((a, b) => (a.trade_date || '').localeCompare(b.trade_date || '') || (a.entry_time || '').localeCompare(b.entry_time || ''));
  let c = 0, cp = 0, hasPnl = true;
  return ordered.map((t, i) => {
    c += t.points;
    if (num(t.pnl_dollars)) cp += t.pnl_dollars; else hasPnl = false;
    return { n: i + 1, date: t.trade_date, instrument: t.instrument, points: t.points, cumulativePoints: rnd(c), cumulativePnl: hasPnl ? rnd(cp) : null };
  });
}

function distribution(trades) {
  const cls = trades.filter(t => CLASSIFIED.has(t.result));
  const total = cls.length;
  const rows = ['Win', 'Loss', 'Breakeven'].map(r => {
    const n = cls.filter(t => t.result === r).length;
    return { result: r, count: n, pct: total ? rnd(n / total * 100, 1) : null };
  });
  const p = trades.map(t => t.points).filter(num);
  const buckets = [['≤ -20', -Infinity, -20], ['-20 to -10', -20, -10], ['-10 to -5', -10, -5], ['-5 to 0', -5, 0], ['0', 0, 0], ['0 to 5', 0, 5], ['5 to 10', 5, 10], ['10 to 20', 10, 20], ['> 20', 20, Infinity]];
  const pointBuckets = buckets.map(([label, lo, hi]) => {
    const count = p.filter(v => label === '0' ? v === 0 : (v > lo && v <= hi && v !== 0)).length;
    return { label, count, pct: p.length ? rnd(count / p.length * 100, 1) : null };
  });
  return { rows, total, pointBuckets, pointsN: p.length };
}

function byMonth(trades) {
  return groupBy(trades, t => (t.trade_date ? t.trade_date.slice(0, 7) : null), 'month').sort((a, b) => a.month.localeCompare(b.month));
}
function byEntryHour(trades) {
  return groupBy(trades, t => (t.entry_time && t.entry_time.length >= 13 ? t.entry_time.slice(11, 13) + ':00' : null), 'hour').sort((a, b) => a.hour.localeCompare(b.hour));
}

function insights(trades) {
  const out = [];
  const small = (n) => (n < 10 ? ' Small sample — treat as a descriptive observation only.' : '');
  const add = (title, text, n) => out.push({ title, text: text + small(n), sampleSize: n, type: 'historical observation' });
  const best = (rows, minN = 2) => rows.filter(r => r.classified >= minN && r.winRate !== null).sort((a, b) => b.winRate - a.winRate || b.classified - a.classified)[0];
  const bestPts = (rows, minN = 2) => rows.filter(r => r.pointsN >= minN).sort((a, b) => b.totalPoints - a.totalPoints)[0];

  const s = best(groupBy(trades, t => t.session, 'session'));
  if (s) add('Best session by win rate', `${s.session} has the highest win rate: ${s.winRate}% across ${s.classified} classified trades (${s.wins}W/${s.losses}L/${s.breakeven}BE).`, s.classified);
  const sp = bestPts(groupBy(trades, t => t.session, 'session'));
  if (sp) add('Best session by total points', `${sp.session} has the highest total points: ${sp.totalPoints} over ${sp.pointsN} trades with recorded points.`, sp.pointsN);
  const st = best(groupBy(trades, t => t.strategy, 'strategy'));
  if (st) add('Best strategy by win rate', `"${st.strategy}" has the highest win rate: ${st.winRate}% across ${st.classified} classified trades.`, st.classified);
  const inst = groupBy(trades, t => t.instrument, 'instrument').filter(r => r.classified > 0);
  if (inst.length >= 2) {
    const [a, b] = inst.sort((x, y) => (y.winRate ?? -1) - (x.winRate ?? -1));
    add('NQ vs ES', `${a.instrument} win rate ${a.winRate}% (n=${a.classified}) vs ${b.instrument} ${b.winRate}% (n=${b.classified}).`, Math.min(a.classified, b.classified));
  }
  const dir = groupBy(trades, t => t.direction, 'direction').filter(r => r.classified > 0);
  if (dir.length >= 2) {
    const [a, b] = dir.sort((x, y) => (y.winRate ?? -1) - (x.winRate ?? -1));
    add('Long vs Short', `${a.direction} win rate ${a.winRate}% (n=${a.classified}) vs ${b.direction} ${b.winRate}% (n=${b.classified}).`, Math.min(a.classified, b.classified));
  }
  const mk = frequency(trades, 'mistakes')[0];
  if (mk) add('Most frequent mistake', `"${mk.item}" appears in ${mk.count} of ${trades.filter(t => items(t.mistakes).length).length} trades with recorded mistakes.`, mk.count);
  const hr = byEntryHour(trades).filter(r => r.classified >= 2 && r.winRate !== null).sort((a, b) => b.winRate - a.winRate)[0];
  if (hr) add('Strongest entry hour', `Entries during the ${hr.hour} hour (entry-time clock as recorded) have a ${hr.winRate}% win rate across ${hr.classified} classified trades.`, hr.classified);
  const ex = frequency(trades, 'why_exited')[0];
  if (ex) add('Most common exit reason', `"${ex.item}" was recorded ${ex.count} time(s).`, ex.count);
  return out;
}

function analytics(trades) {
  const dir = (d) => summarize(trades.filter(t => t.direction === d));
  return {
    overall: summarize(trades),
    long: dir('Long'), short: dir('Short'),
    nq: summarize(trades.filter(t => t.instrument === 'NQ')),
    es: summarize(trades.filter(t => t.instrument === 'ES')),
    bySession: groupBy(trades, t => t.session, 'session'),
    byInstrument: groupBy(trades, t => t.instrument, 'instrument'),
    byStrategy: groupBy(trades, t => t.strategy, 'strategy'),
    byDirection: groupBy(trades, t => t.direction, 'direction'),
    byMonth: byMonth(trades),
    byEntryHour: byEntryHour(trades),
    distribution: distribution(trades),
    cumulative: cumulative(trades),
    mistakes: frequency(trades, 'mistakes'),
    entryReasons: frequency(trades, 'why_entered'),
    exitReasons: frequency(trades, 'why_exited'),
    confirmations: itemPerformance(trades, 'confirmations'),
    insights: insights(trades),
  };
}
module.exports = { summarize, groupBy, analytics, cumulative, frequency, items, CLASSIFIED };
