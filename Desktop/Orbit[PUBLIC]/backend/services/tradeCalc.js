'use strict';
const { isValidDate, minutesBetween } = require('../utils/time');
const { SESSION_NAMES } = require('../utils/sessions');

const MULT = { NQ: 20, ES: 50 };
const TICK = 0.25;
const NUM_FIELDS = ['entry_price','exit_price','stop_price','target_price','contracts','risk_amount','points','ticks','pnl_dollars','duration_min'];
const TEXT_FIELDS = ['strategy','why_entered','why_exited','confirmations','market_conditions','news_context','did_well','did_wrong','learned','emotional_state','mistakes','tags','entry_time','exit_time'];
const ENUMS = {
  instrument: ['NQ','ES'], direction: ['Long','Short'], result: ['Win','Loss','Breakeven'],
  session: [...SESSION_NAMES, 'Other'],
};
const r4 = (x) => Math.round(x * 10000) / 10000;

// Validate and normalise user input. Blank => null (never 0). Returns {record, errors}.
function normalize(input) {
  const errors = [];
  const rec = {};
  const blank = (v) => v === undefined || v === null || String(v).trim() === '';
  rec.trade_date = blank(input.trade_date ?? input.date) ? null : String(input.trade_date ?? input.date).trim();
  if (rec.trade_date && !isValidDate(rec.trade_date)) errors.push(`Invalid date "${rec.trade_date}" (use YYYY-MM-DD)`);
  for (const [k, allowed] of Object.entries(ENUMS)) {
    if (blank(input[k])) { rec[k] = null; continue; }
    const v = String(input[k]).trim();
    const hit = allowed.find(a => a.toLowerCase() === v.toLowerCase());
    if (!hit) errors.push(`Invalid ${k} "${v}" (allowed: ${allowed.join(', ')})`); else rec[k] = hit;
  }
  for (const k of NUM_FIELDS) {
    if (blank(input[k])) { rec[k] = null; continue; }
    const n = Number(String(input[k]).replace(/[$,]/g, ''));
    if (!Number.isFinite(n)) errors.push(`Invalid number for ${k}: "${input[k]}"`); else rec[k] = n;
  }
  if (rec.contracts !== null && rec.contracts <= 0) errors.push('contracts must be greater than 0');
  for (const k of TEXT_FIELDS) rec[k] = blank(input[k]) ? null : String(input[k]).trim();
  for (const k of ['entry_time','exit_time']) {
    if (rec[k] && !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(rec[k])) errors.push(`${k} must look like YYYY-MM-DDTHH:MM`);
    else if (rec[k]) rec[k] = rec[k].replace(' ', 'T').slice(0, 16);
  }
  return { record: rec, errors };
}

// Derive points/ticks/duration/pnl only when the required inputs exist.
function derive(rec) {
  const out = { ...rec };
  const userPoints = rec.points;
  out.points_source = null;
  if (userPoints !== null && userPoints !== undefined) out.points_source = 'entered';
  else if (rec.entry_price !== null && rec.exit_price !== null && rec.direction) {
    out.points = r4((rec.direction === 'Long' ? 1 : -1) * (rec.exit_price - rec.entry_price));
    out.points_source = 'calculated';
  } else out.points = null;
  if (out.points !== null && (rec.ticks === null || rec.ticks === undefined)) out.ticks = r4(out.points / TICK);
  if ((rec.duration_min === null || rec.duration_min === undefined) && rec.entry_time && rec.exit_time) {
    const m = minutesBetween(rec.entry_time, rec.exit_time);
    out.duration_min = m === null ? null : m;
  }
  out.pnl_source = null;
  if (rec.pnl_dollars !== null && rec.pnl_dollars !== undefined) out.pnl_source = 'entered';
  else if (out.points !== null && rec.instrument && rec.contracts) {
    out.pnl_dollars = r4(out.points * MULT[rec.instrument] * rec.contracts);
    out.pnl_source = 'calculated';
  } else out.pnl_dollars = null;
  return out;
}
// Result is never auto-assigned: unclassified stays unclassified. This only offers a hint to the UI.
function suggestResult(points) {
  if (points === null || points === undefined) return null;
  return points > 0 ? 'Win' : points < 0 ? 'Loss' : 'Breakeven';
}
function fingerprint(r) {
  return [r.trade_date, r.instrument, r.direction, r.entry_time || '', r.entry_price ?? '', r.exit_price ?? '', r.contracts ?? ''].join('|');
}
module.exports = { normalize, derive, suggestResult, fingerprint, MULT, TICK, NUM_FIELDS, TEXT_FIELDS, ENUMS };
