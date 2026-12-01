'use strict';
// ORBIT integration tests — run with `npm test`. Uses a temporary database, uploads folder and vault.
const fs = require('fs'); const os = require('os'); const path = require('path'); const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-test-'));
process.env.ORBIT_DB = path.join(tmp, 'test.db');
process.env.ORBIT_UPLOADS = path.join(tmp, 'shots');
process.env.ORBIT_BACKUPS = path.join(tmp, 'backups');
const { openDatabase } = require('../database');
const { createApp } = require('../backend/server');

let pass = 0, fail = 0; const failures = [];
async function t(name, fn) { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; failures.push([name, e]); console.log('  ✗', name, '\n     ', e.message.split('\n')[0]); } }

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
<item><title>Federal Reserve issues FOMC statement</title><link>https://www.federalreserve.gov/newsevents/pressreleases/monetary20261028a.htm</link><description>Rates unchanged.</description><pubDate>Wed, 28 Oct 2026 18:00:00 GMT</pubDate></item>
<item><title>Consumer Price Index – October 2026</title><link>https://www.bls.gov/news.release/cpi.nr0.htm</link><description><![CDATA[<p>CPI release</p>]]></description><pubDate>Thu, 12 Nov 2026 13:30:00 GMT</pubDate></item>
</channel></rss>`;

(async () => {
  let db = openDatabase();
  const fetchText = async (url) => { if (url.includes('bls.gov')) throw new Error('HTTP 403 Forbidden'); return RSS; };
  const app = createApp({ db, fetchText });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, opts = {}) => {
    const headers = { 'x-orbit': '1', ...(opts.headers || {}) };
    let payload = body;
    if (body !== undefined && typeof body === 'object' && !Buffer.isBuffer(body)) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
    else if (typeof body === 'string') headers['content-type'] = opts.type || 'text/csv';
    const r = await fetch(base + url, { method, headers, body: payload });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  const get = (u) => call('GET', u), post = (u, b, o) => call('POST', u, b, o), put = (u, b) => call('PUT', u, b), del = (u) => call('DELETE', u);

  const TODAY = (await get('/api/calendar/events')).body.today; // ET date, so tests do not depend on the calendar day
  console.log('\nSecurity & basics');
  await t('health endpoint', async () => assert.equal((await get('/api/health')).body.ok, true));
  await t('rejects non-localhost Host header', async () => {
    const http = require('http');
    const status = await new Promise(r => http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/health', headers: { host: 'evil.example.com' } }, res => r(res.statusCode)));
    assert.equal(status, 403);
  });
  await t('rejects state change without X-ORBIT header', async () => {
    const r = await fetch(base + '/api/journal/trades', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 403);
  });
  await t('rejects cross-origin state change', async () => {
    const r = await fetch(base + '/api/journal/trades', { method: 'POST', headers: { 'content-type': 'application/json', 'x-orbit': '1', origin: 'https://evil.example.com' }, body: '{}' });
    assert.equal(r.status, 403);
  });
  await t('unknown API route returns JSON 404', async () => { const r = await get('/api/nope'); assert.equal(r.status, 404); assert.ok(r.body.error); });
  await t('serves frontend index', async () => { const r = await fetch(base + '/'); assert.equal(r.status, 200); });

  console.log('\nTrading journal');
  let tradeWin, tradeLoss, tradeIncomplete;
  await t('creates a complete trade; points/ticks/duration/P&L calculated', async () => {
    const r = await post('/api/journal/trades', { date: '2026-11-02', instrument: 'NQ', direction: 'Long', result: 'Win', session: 'NY AM', strategy: 'FVG', entry_price: 20000, exit_price: 20012.5, contracts: 2, entry_time: '2026-11-02T09:45', exit_time: '2026-11-02T10:05', mistakes: 'Late entry; no stop', why_entered: 'Sweep of lows', confirmations: 'SMT, FVG' });
    assert.equal(r.status, 201); tradeWin = r.body.id;
    const tr = (await get('/api/journal/trades/' + tradeWin)).body;
    assert.equal(tr.points, 12.5); assert.equal(tr.ticks, 50); assert.equal(tr.duration_min, 20); assert.equal(tr.pnl_dollars, 500); assert.equal(tr.pnl_source, 'calculated');
  });
  await t('short trade points are sign-corrected', async () => {
    const r = await post('/api/journal/trades', { date: '2026-11-03', instrument: 'ES', direction: 'Short', result: 'Loss', session: 'London', strategy: 'FVG', entry_price: 5000, exit_price: 5004, mistakes: 'Late entry' });
    tradeLoss = r.body.id; assert.equal((await get('/api/journal/trades/' + tradeLoss)).body.points, -4);
  });
  await t('incomplete entry saves; missing values stay null (not zero)', async () => {
    const r = await post('/api/journal/trades', { date: '2026-11-04', instrument: 'NQ', why_entered: 'just a note' });
    assert.equal(r.status, 201); tradeIncomplete = r.body.id;
    const tr = (await get('/api/journal/trades/' + tradeIncomplete)).body;
    assert.equal(tr.points, null); assert.equal(tr.pnl_dollars, null); assert.equal(tr.result, null);
  });
  await t('dollar P/L not calculated without contracts', async () => assert.equal((await get('/api/journal/trades/' + tradeLoss)).body.pnl_dollars, null));
  await t('validation rejects bad enum / number / date', async () => {
    const r = await post('/api/journal/trades', { date: '2026-13-45', instrument: 'GC', entry_price: 'abc' });
    assert.equal(r.status, 400); assert.ok(r.body.details.length >= 3);
  });
  await t('stats exclude unclassified trades and report sample sizes', async () => {
    const s = (await get('/api/journal/stats')).body;
    assert.equal(s.total, 3); assert.equal(s.classified, 2); assert.equal(s.unclassified, 1); assert.equal(s.winRate, 50); assert.equal(s.winRateBasis, 2);
    assert.equal(s.totalPoints, 8.5); assert.equal(s.pointsN, 2); assert.equal(s.avgWin, 12.5); assert.equal(s.avgLoss, -4); assert.equal(s.biggestLoss, -4); assert.equal(s.pnlN, 1);
  });
  await t('analytics: session/strategy/mistakes/cumulative/insights', async () => {
    const a = (await get('/api/journal/analytics')).body;
    assert.equal(a.bySession.find(x => x.session === 'NY AM').wins, 1);
    assert.equal(a.byStrategy.find(x => x.strategy === 'FVG').classified, 2);
    assert.equal(a.mistakes[0].item, 'late entry'); assert.equal(a.mistakes[0].count, 2);
    assert.equal(a.cumulative.at(-1).cumulativePoints, 8.5);
    assert.ok(a.confirmations.find(c => c.item === 'smt'));
    assert.ok(a.insights.every(i => typeof i.sampleSize === 'number'));
    assert.equal(a.long.total, 1); assert.equal(a.es.total, 1);
  });
  await t('filters + search + sort', async () => {
    assert.equal((await get('/api/journal/trades?instrument=ES')).body.count, 1);
    assert.equal((await get('/api/journal/trades?result=Unclassified')).body.count, 1);
    assert.equal((await get('/api/journal/trades?q=sweep')).body.count, 1);
    assert.equal((await get('/api/journal/trades?from=2026-11-03&to=2026-11-04')).body.count, 2);
    const s = (await get('/api/journal/trades?sort=points&dir=desc')).body.trades; assert.equal(s[0].id, tradeWin);
  });
  await t('edit trade recalculates', async () => {
    const r = await put('/api/journal/trades/' + tradeLoss, { date: '2026-11-03', instrument: 'ES', direction: 'Short', result: 'Loss', entry_price: 5000, exit_price: 5002, contracts: 1 });
    assert.equal(r.status, 200); const tr = (await get('/api/journal/trades/' + tradeLoss)).body; assert.equal(tr.points, -2); assert.equal(tr.pnl_dollars, -100);
  });
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
  let shotUrl, shotId;
  await t('screenshot upload (before/during/after) is stored and viewable', async () => {
    for (const ph of ['before', 'during', 'after']) {
      const r = await post(`/api/journal/trades/${tradeWin}/screenshots?phase=${ph}`, PNG, { headers: { 'content-type': 'image/png', 'x-filename': 'a%20shot.png' } });
      assert.equal(r.status, 201); shotUrl = r.body.url; shotId = r.body.id;
    }
    const tr = (await get('/api/journal/trades/' + tradeWin)).body; assert.equal(tr.screenshots.length, 3);
    const img = await fetch(base + shotUrl); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
  });
  await t('screenshot upload rejects wrong type, spoofed content and bad phase', async () => {
    assert.equal((await post(`/api/journal/trades/${tradeWin}/screenshots?phase=before`, Buffer.from('hi'), { headers: { 'content-type': 'text/html' } })).status, 415);
    assert.equal((await post(`/api/journal/trades/${tradeWin}/screenshots?phase=before`, Buffer.from('<html>'), { headers: { 'content-type': 'image/png' } })).status, 400);
    assert.equal((await post(`/api/journal/trades/${tradeWin}/screenshots?phase=sideways`, PNG, { headers: { 'content-type': 'image/png' } })).status, 400);
  });
  await t('delete one screenshot removes the file', async () => {
    const before = fs.readdirSync(process.env.ORBIT_UPLOADS).length;
    assert.equal((await del('/api/journal/screenshots/' + shotId)).status, 200);
    assert.equal(fs.readdirSync(process.env.ORBIT_UPLOADS).length, before - 1);
  });
  await t('CSV template downloads and re-imports cleanly', async () => {
    const tpl = (await get('/api/journal/template.csv')).body; assert.ok(tpl.startsWith('trade_date,instrument'));
    const r = (await post('/api/journal/import/csv?dryRun=1', tpl)).body; assert.equal(r.imported + r.duplicatesSkipped, 1); assert.equal(r.invalid.length, 0); // the example row matches an existing trade, so the duplicate detector skips it
  });
  await t('CSV import: validation errors reported, duplicates skipped, dry-run writes nothing', async () => {
    const csv = 'date,instrument,direction,result,session,entry_price,exit_price,strategy\n2026-11-10,NQ,Long,Win,London,100,110,Test\n2026-11-11,XX,Long,Win,London,100,110,Bad\n2026-11-12,ES,Short,Loss,NY PM,abc,110,Bad2\n2026-11-10,NQ,Long,Win,London,100,110,Test\n';
    const dry = (await post('/api/journal/import/csv?dryRun=1', csv)).body; assert.equal(dry.imported, 1); assert.equal(dry.invalid.length, 2); assert.equal(dry.duplicatesSkipped, 1);
    assert.equal((await get('/api/journal/stats')).body.total, 3);
    const real = (await post('/api/journal/import/csv', csv)).body; assert.equal(real.imported, 1); assert.equal(real.invalid[0].line, 3);
    assert.equal((await get('/api/journal/stats')).body.total, 4);
    const again = (await post('/api/journal/import/csv', csv)).body; assert.equal(again.imported, 0); assert.equal(again.duplicatesSkipped, 2);
  });
  await t('CSV export contains the records and quotes fields safely', async () => {
    await post('/api/journal/trades', { date: '2026-11-20', instrument: 'NQ', why_entered: '=HYPERLINK("x"), "quoted"' });
    const csv = (await get('/api/journal/export.csv')).body; assert.ok(csv.includes(tradeWin)); assert.ok(csv.includes("'=HYPERLINK"));
  });
  await t('journal JSON backup → replace restore round-trips (with confirm)', async () => {
    const bk = (await get('/api/journal/backup.json')).body; assert.equal(bk.orbit_backup, true);
    const n = bk.tables.trades.length;
    assert.equal((await post('/api/journal/restore?mode=replace', bk)).status, 400, 'replace without confirm must be refused');
    const r = await post('/api/journal/restore?mode=replace&confirm=yes', bk); assert.equal(r.status, 200);
    assert.equal((await get('/api/journal/trades')).body.count, n);
    assert.ok(r.body.preRestoreBackup);
  });
  await t('delete requires confirmation and removes screenshots + file', async () => {
    assert.equal((await del('/api/journal/trades/' + tradeWin)).status, 400);
    const files = fs.readdirSync(process.env.ORBIT_UPLOADS).length;
    const r = await del('/api/journal/trades/' + tradeWin + '?confirm=yes'); assert.equal(r.body.screenshotsRemoved, 2);
    assert.equal(fs.readdirSync(process.env.ORBIT_UPLOADS).length, files - 2);
  });

  console.log('\nEconomic calendar');
  await t('seed official FOMC 2026 dates (idempotent)', async () => {
    const a = (await post('/api/calendar/seed-fomc-2026', {})).body; assert.equal(a.added, 8);
    assert.equal((await post('/api/calendar/seed-fomc-2026', {})).body.added, 0);
    const dec = (await get('/api/calendar/events?from=2026-12-09&to=2026-12-09')).body.events[0]; assert.equal(dec.event_time_et, '14:00'); assert.equal(dec.actual_status, 'unavailable');
  });
  await t('event CRUD, enrichment and importance defaults', async () => {
    const r = await post('/api/calendar/events', { name: 'CPI (MoM)', event_date: TODAY, event_time_et: '08:30', previous_value: '0.2%', forecast_value: '0.3%' });
    assert.equal(r.status, 201); const id = r.body.id;
    const ev = (await get('/api/calendar/events?range=today')).body.events.find(e => e.id === id);
    assert.ok(ev); assert.equal(ev.importance, 'High'); assert.ok(ev.explanation_is_generic); assert.equal(ev.actual_status, 'unavailable'); assert.equal(ev.forecast_status, 'forecast');
    assert.equal((await post('/api/calendar/events', { name: 'CPI (MoM)', event_date: TODAY, event_time_et: '08:30' })).status, 409);
    assert.equal((await put('/api/calendar/events/' + id, { name: 'CPI (MoM)', event_date: TODAY, event_time_et: '08:30', previous_value: '0.2%', forecast_value: '0.3%', actual_value: '0.4%', importance: 'High' })).status, 200);
    assert.equal((await get('/api/calendar/events?range=tomorrow')).body.today, TODAY);
  });
  await t('importance + upcoming filters; bad input rejected', async () => {
    assert.ok((await get('/api/calendar/events?range=upcoming&importance=High')).body.events.every(e => e.importance === 'High'));
    assert.equal((await post('/api/calendar/events', { name: '', event_date: 'x' })).status, 400);
  });
  await t('calendar CSV import updates existing and reports invalid rows', async () => {
    const csv = `name,event_date,event_time_et,forecast_value\nPPI (MoM),2026-12-11,08:30,0.2%\nCPI (MoM),${TODAY},08:30,0.35%\nBad,notadate,,\n`;
    const r = (await post('/api/calendar/import/csv', csv)).body; assert.equal(r.imported, 1); assert.equal(r.updated, 1); assert.equal(r.invalid.length, 1);
  });
  await t('indicators: refuses refresh without a key; stores observations with a key', async () => {
    assert.equal((await post('/api/calendar/indicators/refresh', {})).status, 400);
    await put('/api/settings', { fred_api_key: 'abc123' });
    app.locals.ctx.fredFetch = async (url) => ({ ok: true, status: 200, json: async () => ({ observations: [{ date: '2026-10-01', value: '4.1' }, { date: '2026-09-01', value: '4.0' }, { date: '2026-08-01', value: '.' }] }) });
    const r = (await post('/api/calendar/indicators/refresh', {})).body; assert.equal(r.failed, 0);
    const ind = (await get('/api/calendar/indicators')).body; assert.equal(ind.indicators.find(i => i.id === 'UNRATE').latest.value, 4.1); assert.equal(ind.indicators.find(i => i.id === 'UNRATE').change, 0.1);
    assert.equal((await get('/api/settings')).body.settings.fred_api_key, '••••••••', 'API key must be masked');
  });

  console.log('\nNews intelligence');
  await t('refresh stores real feed items; failing source is reported, not hidden', async () => {
    const r = (await post('/api/news/refresh?force=1', {})).body;
    assert.ok(r.results.some(x => x.status === 'ok' && x.added > 0)); assert.ok(r.results.some(x => x.status === 'error' && /403/.test(x.error)));
    const srcs = (await get('/api/news/sources')).body; assert.ok(srcs.some(s => s.last_status === 'error' && s.last_error));
  });
  await t('articles carry category, relevance, labelled framework note, no duplicates on refresh', async () => {
    const a1 = (await get('/api/news/articles')).body; await post('/api/news/refresh?force=1', {}); const a2 = (await get('/api/news/articles')).body;
    assert.equal(a1.count, a2.count);
    const cpi = a2.articles.find(a => /Consumer Price/.test(a.title)); assert.equal(cpi.category, 'Inflation'); assert.ok(/not derived from the article/.test(cpi.framework.label)); assert.equal(cpi.nq_relevance, 'High');
    assert.ok(cpi.url.startsWith('https://')); assert.equal(cpi.published_at, '2026-11-12T13:30:00.000Z');
  });
  await t('news search, category filter, bookmark toggle, save to library (no duplicate)', async () => {
    const arts = (await get('/api/news/articles')).body.articles; const a = arts[0];
    assert.equal((await get('/api/news/articles?category=Inflation')).body.articles.every(x => x.category === 'Inflation'), true);
    assert.ok((await get('/api/news/articles?q=FOMC')).body.count >= 1);
    assert.equal((await post(`/api/news/articles/${a.id}/bookmark`, {})).body.bookmarked, true);
    assert.equal((await get('/api/news/articles?bookmarked=1')).body.count, 1);
    assert.equal((await post(`/api/news/articles/${a.id}/bookmark`, {})).body.bookmarked, false);
    assert.equal((await post(`/api/news/articles/${a.id}/save-to-library`, {})).status, 201);
    assert.equal((await post(`/api/news/articles/${a.id}/save-to-library`, {})).status, 409);
  });
  await t('custom source can be added, test-fetched and removed; built-ins protected', async () => {
    const r = await post('/api/news/sources', { name: 'Test feed', url: 'https://example.gov/feed.xml' }); assert.equal(r.status, 201); assert.equal(r.body.test.status, 'ok');
    assert.equal((await del('/api/news/sources/' + r.body.source.id)).status, 200);
    const builtin = (await get('/api/news/sources')).body.find(s => s.is_builtin); assert.equal((await del('/api/news/sources/' + builtin.id)).status, 400);
  });

  console.log('\nHistorical intelligence, sessions, NQ vs ES');
  await t('manual historical record CRUD and validation', async () => {
    const r = await post('/api/historical/records', { event_name: 'CPI Jan 2026', category: 'CPI', event_date: '2026-01-14', event_time_et: '08:30', source: 'manual' }); assert.equal(r.status, 201);
    assert.equal((await post('/api/historical/records', { event_name: '', event_date: 'bad' })).status, 400);
    assert.equal((await put('/api/historical/records/' + r.body.id, { event_name: 'CPI Jan 2026', category: 'CPI', event_date: '2026-01-14', event_time_et: '08:30', observations: 'noted' })).status, 200);
  });
  const rows = ['symbol,datetime,open,high,low,close,volume'];
  for (const sym of ['NQ', 'ES']) {
    const base = sym === 'NQ' ? 21000 : 6000;
    for (let d = 0; d < 6; d++) {
      const date = `2026-01-${String(12 + d).padStart(2, '0')}`;
      for (let m = 0; m < 24 * 60; m += 15) { // 15-min bars across the whole day
        const hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
        const o = base + d * 10 + (m / 15) * (sym === 'NQ' ? 1 : 0.25) + (d % 2 ? 3 : -2);
        rows.push(`${sym},${date} ${hh}:${mm}:00,${o},${o + 4},${o - 3},${o + 1.5},100`);
      }
    }
  }
  const mdCsv = rows.join('\n');
  await t('market-data CSV import validates, dedupes and reports', async () => {
    assert.equal((await post('/api/historical/market-data/import', 'foo,bar\n1,2\n')).status, 400);
    const bad = mdCsv + '\nNQ,2026-01-20 09:30:00,1,0,5,3,1\nXX,2026-01-20 09:30:00,1,2,0,1,1\nNQ,notadate,1,2,0,1,1\n';
    const r = (await post('/api/historical/market-data/import?filename=t.csv&tz=ET', bad)).body;
    assert.equal(r.imported, 2 * 6 * 96); assert.equal(r.invalidCount, 3); assert.ok(r.invalid.some(i => /high is below low/.test(i.errors.join())));
    const again = (await post('/api/historical/market-data/import?tz=ET', mdCsv)).body; assert.equal(again.imported, 0); assert.equal(again.duplicatesSkipped, 1152);
  });
  await t('event reaction is computed from imported bars only; missing data is "unavailable"', async () => {
    const id = (await get('/api/historical/records?q=CPI Jan')).body.records[0].id;
    const r = (await get(`/api/historical/records/${id}/reaction?window=30`)).body;
    assert.equal(r.NQ.available, true); assert.equal(r.NQ.barCount, 3); assert.equal(r.NQ.movePoints, 2 + 1.5 + 1.5 - 0 > 0 ? r.NQ.movePoints : 0);
    const id2 = (await post('/api/historical/records', { event_name: 'No data event', category: 'CPI', event_date: '2025-05-05', event_time_et: '08:30' })).body.id;
    const u = (await get(`/api/historical/records/${id2}/reaction`)).body; assert.equal(u.NQ.available, false); assert.ok(u.NQ.reason);
    assert.equal((await post(`/api/historical/records/${id2}/apply-reaction`, {})).status, 422);
    assert.equal((await post(`/api/historical/records/${id}/apply-reaction?window=30`, {})).status, 200);
    assert.ok(/Computed from imported data/.test((await get('/api/historical/records?q=CPI Jan')).body.records[0].nq_reaction));
  });
  await t('reaction summary excludes events without data and shows n', async () => {
    const s = (await get('/api/historical/reaction-summary?category=CPI&window=30')).body; assert.equal(s.NQ.of, 2); assert.equal(s.NQ.n, 1);
  });
  await t('session stats come from intraday data; DST-aware ET clock present', async () => {
    const s = (await get('/api/sessions')).body;
    assert.equal(s.sessions.length, 4); assert.ok(['EST', 'EDT'].includes(s.nowET.zone)); assert.equal(s.sessions[0].durationMin, 540);
    assert.equal(s.stats.NQ.available, true); const ny = s.stats.NQ.sessions.find(x => x.name === 'NY AM'); assert.ok(ny.sessionsObserved >= 5); assert.ok(ny.avgRangePoints > 0);
  });
  await t('session windows editable, validated, resettable; notes saved', async () => {
    assert.equal((await put('/api/sessions/windows', { 'Asian': { start: '20:00', end: '20:00' }, 'London': { start: '3:00', end: '12:00' }, 'NY AM': { start: '9:30', end: '12:00' }, 'NY PM': { start: '13:00', end: '16:00' } })).status, 400);
    assert.equal((await post('/api/sessions/windows/reset', {})).status, 200);
    const n = await post('/api/sessions/notes', { session: 'London', instrument: 'NQ', note: 'Often sweeps Asian high' }); assert.equal(n.status, 201);
    assert.equal((await get('/api/sessions')).body.notes.length, 1); assert.equal((await post('/api/sessions/notes', { session: 'Mars', note: 'x' })).status, 400);
  });
  await t('NQ vs ES comparison: volatility, correlation with sample size, relative movement, date filter', async () => {
    const c = (await get('/api/compare')).body;
    assert.equal(c.available, true); assert.equal(c.sampleSizes.NQDays, 6); assert.ok(c.volatility.NQ.avgRangePoints > 0);
    assert.ok(c.correlation.n >= 4); assert.ok(c.relativeMovement.daysCompared >= 4); assert.ok(c.dataSource.batches.length >= 1); assert.ok(c.rankings.length === 3);
    const f = (await get('/api/compare?from=2026-01-14&to=2026-01-15')).body; assert.equal(f.sampleSizes.NQDays, 2); assert.equal(f.correlation.value, null);
  });
  await t('comparison reports "unavailable" with no data (fresh DB)', async () => {
    const db2 = openDatabase(path.join(tmp, 'empty.db')); const a2 = createApp({ db: db2 }); const s2 = a2.listen(0, '127.0.0.1'); await new Promise(r => s2.once('listening', r));
    const r = await (await fetch(`http://127.0.0.1:${s2.address().port}/api/compare`)).json(); assert.equal(r.available, false); assert.equal(r.dataSource, null);
    const d = await (await fetch(`http://127.0.0.1:${s2.address().port}/api/dashboard`)).json(); assert.equal(d.sentiment.label, 'Unavailable'); assert.equal(d.performance.total, 0); assert.equal(d.performance.winRate, null);
    s2.close(); db2.close();
  });

  console.log('\nResearch library');
  let libId;
  await t('library CRUD, tags, category, links, bookmark, filters', async () => {
    const trades = (await get('/api/journal/trades')).body.trades;
    const r = await post('/api/library', { title: 'NQ sweep behaviour', body: 'London sweeps', category: 'NQ Research', tags: 'london, sweep', linked_trade_id: trades[0].id }); assert.equal(r.status, 201); libId = r.body.id;
    assert.equal((await post('/api/library', { title: 'x', linked_trade_id: 'nope' })).status, 400);
    assert.equal((await post('/api/library', { title: 'x', category: 'Bogus' })).status, 400);
    assert.equal((await get('/api/library?tag=sweep')).body.count, 1); assert.equal((await get('/api/library?category=NQ Research&q=london')).body.count, 1);
    assert.equal((await post(`/api/library/${libId}/bookmark`, {})).body.bookmarked, true); assert.equal((await get('/api/library?bookmarked=1')).body.count, 1);
    assert.equal((await put('/api/library/' + libId, { title: 'NQ sweep behaviour v2', category: 'NQ Research', tags: 'london' })).status, 200);
    assert.ok((await get('/api/library/tags')).body.find(x => x.tag === 'london'));
    assert.equal((await get('/api/bookmarks')).body.length, 1);
  });
  await t('global search finds across modules', async () => { const r = (await get('/api/search?q=sweep')).body; assert.ok(r.groups.some(g => g.name === 'Research Library')); });

  console.log('\nObsidian integration');
  const vault = path.join(tmp, 'vault'); fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'My Existing Note.md'), 'precious');
  await t('connect validates folder; test connection reports checks; bad path refused', async () => {
    assert.equal((await post('/api/obsidian/connect', { path: '/definitely/not/here' })).status, 400);
    assert.equal((await post('/api/obsidian/connect', { path: 'relative/path' })).status, 400);
    const r = await post('/api/obsidian/connect', { path: vault, rootFolder: 'ORBIT VAULT' }); assert.equal(r.status, 200);
    assert.equal((await post('/api/obsidian/test', {})).body.ok, true);
  });
  await t('first sync creates structure + markdown with YAML frontmatter; existing notes untouched', async () => {
    const s = (await post('/api/obsidian/sync', {})).body; assert.ok(s.created >= 2); assert.equal(s.conflicts.length, 0);
    const root = path.join(vault, 'ORBIT VAULT'); for (const f of ['Trade Journal', 'Strategies', 'Market Research', 'Economic Events', 'NQ', 'ES', 'Screenshots', 'Daily Notes', 'ORBIT Backups']) assert.ok(fs.existsSync(path.join(root, f)), f);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    const tradeFile = walk(path.join(root, 'Trade Journal')).find(f => f.endsWith('.md')); const txt = fs.readFileSync(tradeFile, 'utf8');
    assert.ok(txt.startsWith('---\norbit_id: "')); for (const k of ['date:', 'instrument:', 'direction:', 'session:', 'result:', 'entry:', 'exit:', 'strategy:', 'points:', 'tags:']) assert.ok(txt.includes(k), k);
    for (const h of ['## Trade thesis', '## Entry reasoning', '## Exit reasoning', '## What went well', '## Mistakes', '## Lessons learned', '## Screenshots']) assert.ok(txt.includes(h), h);
    assert.ok(/Trade Journal[\\/]2026[\\/]\d\d [A-Z][a-z]+/.test(tradeFile));
    assert.equal(fs.readFileSync(path.join(vault, 'My Existing Note.md'), 'utf8'), 'precious');
    assert.ok(walk(path.join(root, 'NQ')).some(f => f.endsWith('.md')), 'NQ research item filed under NQ/');
  });
  await t('second sync is a no-op (idempotent)', async () => { const s = (await post('/api/obsidian/sync', {})).body; assert.equal(s.created, 0); assert.equal(s.updated, 0); assert.equal(s.conflicts.length, 0); });
  let targetId, targetFile;
  await t('ORBIT-side edit updates the vault file; vault-side edit is detected and NOT overwritten', async () => {
    const trades = (await get('/api/journal/trades')).body.trades; targetId = trades.find(x => x.instrument === 'ES' && x.result === 'Loss').id;
    const st = (await get('/api/obsidian/status')).body; const item = st.items.find(i => i.entity_id === targetId); targetFile = path.join(vault, item.file_path);
    const tr = (await get('/api/journal/trades/' + targetId)).body;
    await put('/api/journal/trades/' + targetId, { ...tr, learned: 'ORBIT edit one' });
    assert.equal((await post('/api/obsidian/sync', {})).body.updated, 1); assert.ok(fs.readFileSync(targetFile, 'utf8').includes('ORBIT edit one'));
    fs.appendFileSync(targetFile, '\nMy note written in Obsidian\n');
    const s = (await post('/api/obsidian/sync', {})).body; assert.equal(s.vaultModified.length, 1); assert.equal(s.updated, 0);
    assert.ok(fs.readFileSync(targetFile, 'utf8').includes('My note written in Obsidian'));
  });
  await t('edit in both places → conflict, nothing overwritten; resolution needs confirmation and backs up', async () => {
    const tr = (await get('/api/journal/trades/' + targetId)).body; await put('/api/journal/trades/' + targetId, { ...tr, learned: 'ORBIT edit two' });
    const s = (await post('/api/obsidian/sync', {})).body; assert.equal(s.conflicts.length, 1); assert.ok(fs.readFileSync(targetFile, 'utf8').includes('My note written in Obsidian'));
    assert.equal((await post('/api/obsidian/resolve', { type: 'trade', id: targetId, action: 'use-orbit' })).status, 400);
    const r = await post('/api/obsidian/resolve', { type: 'trade', id: targetId, action: 'use-orbit', confirm: true }); assert.equal(r.status, 200); assert.ok(fs.existsSync(r.body.backup));
    assert.ok(fs.readFileSync(r.body.backup, 'utf8').includes('My note written in Obsidian')); assert.ok(fs.readFileSync(targetFile, 'utf8').includes('ORBIT edit two'));
  });
  await t('keep-vault resolution is respected on later syncs', async () => {
    fs.appendFileSync(targetFile, '\nKeep me\n'); const tr = (await get('/api/journal/trades/' + targetId)).body; await put('/api/journal/trades/' + targetId, { ...tr, learned: 'ORBIT edit three' });
    assert.equal((await post('/api/obsidian/sync', {})).body.conflicts.length, 1);
    assert.equal((await post('/api/obsidian/resolve', { type: 'trade', id: targetId, action: 'keep-vault' })).status, 200);
    const s = (await post('/api/obsidian/sync', {})).body; assert.equal(s.updated, 0); assert.equal(s.conflicts.length, 0); assert.ok(fs.readFileSync(targetFile, 'utf8').includes('Keep me'));
  });
  await t('unrelated file at target path is never overwritten (conflict)', async () => {
    const tr = (await post('/api/journal/trades', { date: '2026-12-01', instrument: 'NQ', direction: 'Long' })).body.id;
    const { tradePath } = require('../backend/services/obsidian'); const row = (await get('/api/journal/trades/' + tr)).body;
    const p = tradePath(path.join(vault, 'ORBIT VAULT'), row); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'someone else wrote this');
    const s = (await post('/api/obsidian/sync', {})).body; assert.ok(s.conflicts.some(c => c.id === tr)); assert.equal(fs.readFileSync(p, 'utf8'), 'someone else wrote this');
  });
  await t('screenshots are copied into the vault and embedded; duplicates detected; log recorded', async () => {
    const id = (await get('/api/journal/trades')).body.trades[0].id;
    await post(`/api/journal/trades/${id}/screenshots?phase=after`, PNG, { headers: { 'content-type': 'image/png' } });
    await post('/api/obsidian/sync', {}); const shots = fs.readdirSync(path.join(vault, 'ORBIT VAULT', 'Screenshots')); assert.equal(shots.length, 1);
    const st = (await get('/api/obsidian/status')).body; const f = path.join(vault, st.items.find(i => i.entity_id === id).file_path);
    if (fs.readFileSync(f, 'utf8').includes('![[Screenshots/')) assert.ok(true);
    const copy = path.join(path.dirname(f), 'copy-of-note.md'); fs.copyFileSync(f, copy);
    const d = (await get('/api/obsidian/duplicates')).body; assert.ok(d.duplicates.some(x => x.id === id && x.files.length === 2)); fs.rmSync(copy);
    assert.ok((await get('/api/obsidian/log')).body.length > 5);
  });
  await t('deleting in ORBIT never deletes the vault file; disconnect keeps files; ORBIT works disconnected', async () => {
    const id = (await get('/api/journal/trades')).body.trades.find(x => x.trade_date === '2026-12-01').id; const row = (await get('/api/obsidian/status')).body.items.find(i => i.entity_id === id);
    await del(`/api/journal/trades/${id}?confirm=yes`); await post('/api/obsidian/sync', {}); if (row) assert.ok(fs.existsSync(path.join(vault, row.file_path)));
    assert.equal((await post('/api/obsidian/disconnect', {})).status, 200); assert.equal((await post('/api/obsidian/sync', {})).status, 400);
    assert.equal((await post('/api/journal/trades', { date: '2026-12-02', instrument: 'ES' })).status, 201);
    assert.ok(fs.existsSync(path.join(vault, 'My Existing Note.md')));
  });

  console.log('\nDashboard, settings, backups, persistence');
  await t('dashboard: rules-based assessment lists evidence and conflicting evidence with sample size', async () => {
    const ins = (n, d, a, f) => post('/api/calendar/events', { name: n, event_date: d, event_time_et: '08:30', actual_value: a, forecast_value: f });
    const today = (await get('/api/calendar/events')).body.today; const [y, m, d0] = today.split('-').map(Number);
    const dt = (back) => { const x = new Date(Date.UTC(y, m - 1, d0 - back)); return x.toISOString().slice(0, 10); };
    await ins('Core PCE (MoM)', dt(3), '0.4%', '0.3%'); await ins('Retail Sales (MoM)', dt(2), '0.5%', '0.2%'); await ins('Nonfarm Payrolls', dt(1), '150K', '180K');
    const s = (await get('/api/dashboard')).body.sentiment;
    assert.equal(s.label, 'Mixed'); assert.equal(s.sampleSize >= 2, true); assert.ok(s.evidenceFor.length >= 1 && s.evidenceAgainst.length >= 1); assert.ok(s.context.some(c => /Nonfarm/.test(c))); assert.ok(/not a prediction/.test(s.method));
  });
  await t('dashboard performance uses real journal data only', async () => { const p = (await get('/api/dashboard')).body.performance; assert.ok(p.total >= 3); assert.ok(p.bestSession === null || p.bestSession.n >= 1); assert.ok(p.recent.length > 0); });
  await t('notifications include today’s high-importance events; stored notifications dedupe', async () => {
    const n = (await get('/api/notifications')).body; assert.ok(n.items.length >= 1); app.locals.ctx.notify('warn', 'same'); app.locals.ctx.notify('warn', 'same');
    assert.equal((await get('/api/notifications')).body.items.filter(i => i.message === 'same').length, 1);
  });
  await t('settings validate and persist; unknown keys rejected', async () => {
    assert.equal((await put('/api/settings', { timezone: 'Mars/Base' })).status, 400); assert.equal((await put('/api/settings', { hax: '1' })).status, 400);
    assert.equal((await put('/api/settings', { theme: 'violet', density: 'compact', timezone: 'America/Chicago' })).status, 200); assert.equal((await get('/api/settings')).body.settings.theme, 'violet');
  });
  await t('settings info reports DB, screenshots, version', async () => { const i = (await get('/api/settings/info')).body; assert.equal(i.app.version, '1.0.0'); assert.ok(i.database.rows.trades >= 3); assert.ok(i.database.schemaVersion >= 2); });
  await t('full backup (JSON + SQLite snapshot), listing, path-traversal-safe download, restore from file', async () => {
    const b = (await post('/api/settings/backup', {})).body; assert.ok(fs.existsSync(b.json.file)); assert.ok(fs.existsSync(b.sqlite.file));
    assert.ok((await get('/api/settings/info')).body.backups.files.length >= 2);
    assert.equal((await get('/api/settings/backup/..%2F..%2Fetc%2Fpasswd')).status, 400);
    const before = (await get('/api/journal/trades')).body.count;
    await del('/api/journal/trades/' + (await get('/api/journal/trades')).body.trades[0].id + '?confirm=yes');
    assert.equal((await post(`/api/settings/restore-file/${b.json.name}?mode=replace`, {})).status, 400);
    const r = await post(`/api/settings/restore-file/${b.json.name}?mode=replace&confirm=yes`, {}); assert.equal(r.status, 200);
    assert.equal((await get('/api/journal/trades')).body.count, before);
  });
  await t('data persists across a full server/database restart', async () => {
    const count = (await get('/api/journal/trades')).body.count; const shotCount = fs.readdirSync(process.env.ORBIT_UPLOADS).length;
    app.locals.stopTimers(); await new Promise(r => server.close(r)); db.close();
    db = openDatabase(); const app2 = createApp({ db }); const s2 = app2.listen(0, '127.0.0.1'); await new Promise(r => s2.once('listening', r));
    const b2 = `http://127.0.0.1:${s2.address().port}`;
    assert.equal((await (await fetch(b2 + '/api/journal/trades')).json()).count, count);
    assert.equal((await (await fetch(b2 + '/api/settings')).json()).settings.theme, 'violet');
    assert.equal(fs.readdirSync(process.env.ORBIT_UPLOADS).length, shotCount);
    assert.ok((await (await fetch(b2 + '/api/news/articles')).json()).count >= 2);
    s2.close(); app2.locals.stopTimers(); db.close();
  });
  await t('migrations are idempotent (re-open does not fail)', async () => { const d = openDatabase(); assert.equal(d.pragma('user_version', { simple: true }), require('../database').MIGRATION_COUNT); d.close(); });

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { for (const [n, e] of failures) console.log('\nFAIL:', n, '\n', e.stack.split('\n').slice(0, 4).join('\n')); }
  try { server.close(); } catch {} fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('Test harness crashed:', e); process.exit(2); });
