'use strict';
// FRED (St. Louis Fed) series observations — requires a free API key supplied by the user in Settings.
const SERIES = [
  { id: 'CPIAUCSL', label: 'CPI (all items, index)', group: 'Inflation' },
  { id: 'CPILFESL', label: 'Core CPI (index)', group: 'Inflation' },
  { id: 'PCEPI', label: 'PCE price index', group: 'Inflation' },
  { id: 'PCEPILFE', label: 'Core PCE price index', group: 'Inflation' },
  { id: 'FEDFUNDS', label: 'Effective federal funds rate (%)', group: 'Interest Rates' },
  { id: 'DGS2', label: '2-year Treasury yield (%)', group: 'Treasury' },
  { id: 'DGS10', label: '10-year Treasury yield (%)', group: 'Treasury' },
  { id: 'UNRATE', label: 'Unemployment rate (%)', group: 'Employment' },
  { id: 'PAYEMS', label: 'Total nonfarm payrolls (thousands)', group: 'Employment' },
  { id: 'ICSA', label: 'Initial jobless claims', group: 'Employment' },
];
async function fetchSeries(id, key, fetchImpl = fetch) {
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(id)}&api_key=${encodeURIComponent(key)}&file_type=json&sort_order=desc&limit=14`;
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}${r.status === 400 || r.status === 403 ? ' (check your FRED API key)' : ''}`);
    const j = await r.json();
    return (j.observations || []).filter(o => o.value !== '.').map(o => ({ date: o.date, value: Number(o.value) })).filter(o => Number.isFinite(o.value));
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'Timed out' : e.message); } finally { clearTimeout(t); }
}
async function refresh(db, key, fetchImpl) {
  const ins = db.prepare(`INSERT INTO indicator_observations(series_id, obs_date, value, fetched_at) VALUES (?,?,?,datetime('now'))
    ON CONFLICT(series_id, obs_date) DO UPDATE SET value=excluded.value, fetched_at=excluded.fetched_at`);
  const results = [];
  for (const s of SERIES) {
    try { const obs = await fetchSeries(s.id, key, fetchImpl); db.transaction(() => obs.forEach(o => ins.run(s.id, o.date, o.value)))(); results.push({ id: s.id, ok: true, n: obs.length }); }
    catch (e) { results.push({ id: s.id, ok: false, error: e.message }); }
  }
  return results;
}
function latest(db) {
  return SERIES.map(s => {
    const rows = db.prepare('SELECT obs_date, value, fetched_at FROM indicator_observations WHERE series_id = ? ORDER BY obs_date DESC LIMIT 2').all(s.id);
    return { ...s, latest: rows[0] || null, previous: rows[1] || null,
      change: rows[0] && rows[1] ? Math.round((rows[0].value - rows[1].value) * 10000) / 10000 : null };
  });
}
module.exports = { SERIES, refresh, latest, fetchSeries };
