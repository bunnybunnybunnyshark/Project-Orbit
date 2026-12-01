'use strict';
// Eastern Time helpers built on Intl so daylight saving is handled by the platform tz database.
const TZ = 'America/New_York';
const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
    }));
  }
  return fmtCache.get(tz);
}
function parts(date, tz = TZ) {
  const o = {};
  for (const p of fmt(tz).formatToParts(date)) o[p.type] = p.value;
  return {
    y: +o.year, mo: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second,
    abbr: o.timeZoneName,
    date: `${o.year}-${o.month}-${o.day}`,
    time: `${o.hour}:${o.minute}`,
  };
}
const nowET = () => parts(new Date());
function minutesOfDay(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  if (!m) return null;
  return (+m[1]) * 60 + (+m[2]);
}
// UTC instant -> ET wall-clock string "YYYY-MM-DD HH:MM:SS"
function utcToETString(d) {
  const p = parts(d);
  return `${p.date} ${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}:${String(p.s).padStart(2, '0')}`;
}
// Parse a timestamp from a CSV. Returns {ts: 'YYYY-MM-DD HH:MM:SS' (ET wall clock), intraday}
function normalizeTimestamp(raw, fileTz) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return { ts: `${s} 00:00:00`, date: s, intraday: false };
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) { const d = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; return { ts: `${d} 00:00:00`, date: d, intraday: false }; }
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (!m) {
    const m2 = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (!m2) return null;
    m = [null, m2[3], m2[1].padStart(2, '0'), m2[2].padStart(2, '0'), m2[4].padStart(2, '0'), m2[5], m2[6] || '00', undefined];
  }
  const [, Y, Mo, D, H, Mi, S = '00', zone] = m;
  const wall = `${Y}-${Mo}-${D} ${H}:${Mi}:${S}`;
  if (zone) { // explicit offset in value -> convert to ET
    const iso = `${Y}-${Mo}-${D}T${H}:${Mi}:${S}${zone === 'Z' ? 'Z' : zone.length === 5 ? zone.slice(0, 3) + ':' + zone.slice(3) : zone}`;
    const dt = new Date(iso);
    if (isNaN(dt)) return null;
    const et = utcToETString(dt);
    return { ts: et, date: et.slice(0, 10), intraday: true };
  }
  if (fileTz === 'UTC') {
    const dt = new Date(`${Y}-${Mo}-${D}T${H}:${Mi}:${S}Z`);
    if (isNaN(dt)) return null;
    const et = utcToETString(dt);
    return { ts: et, date: et.slice(0, 10), intraday: true };
  }
  return { ts: wall, date: `${Y}-${Mo}-${D}`, intraday: true };
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function isValidDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T12:00:00Z')); }
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
// Minutes between two "YYYY-MM-DDTHH:MM" strings (same-timezone wall clock; DST edge days are approximate).
function minutesBetween(a, b) {
  if (!a || !b) return null;
  const da = new Date(a.length === 16 ? a + ':00Z' : a.replace(' ', 'T') + 'Z');
  const db = new Date(b.length === 16 ? b + ':00Z' : b.replace(' ', 'T') + 'Z');
  if (isNaN(da) || isNaN(db)) return null;
  const diff = (db - da) / 60000;
  return diff >= 0 ? diff : null;
}
module.exports = { TZ, parts, nowET, minutesOfDay, utcToETString, normalizeTimestamp, addDays, isValidDate, MONTHS, minutesBetween };
