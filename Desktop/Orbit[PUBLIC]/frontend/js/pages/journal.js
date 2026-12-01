'use strict';
const J_SESSIONS = ['Asian', 'London', 'NY AM', 'NY PM', 'Other'];
const J_TABS = [['dashboard', 'Dashboard', '#/journal'], ['analytics', 'Analytics', '#/journal/analytics'], ['history', 'Trade history', '#/journal/history'], ['insights', 'Performance insights', '#/journal/insights'], ['data', 'Import / export', '#/journal/data']];

ORBIT.pages.journal = async (view, route, isCurrent) => {
  const sub = route.sub[0] || 'dashboard';
  if (sub === 'new') return tradeForm(view, null);
  if (sub === 'edit') return tradeForm(view, route.sub[1]);
  if (sub === 'trade') return tradeView(view, route.sub[1]);
  const head = W.head('Trading Journal', 'Statistics come only from your recorded trades. Unclassified entries are never counted as wins or losses and missing values are never treated as zero.', html`<a class="btn primary" href="#/journal/new">+ New trade</a>`);
  const body = { dashboard: jDashboard, analytics: jAnalytics, history: jHistory, insights: jInsights, data: jData }[sub] || jDashboard;
  mount(view, html`${head}${W.tabs(J_TABS, sub)}<div id="j-body"></div>`);
  await body($('#j-body'));
};

const sampleNote = (s) => W.note(`Sample: ${s.total} trade(s) recorded · ${s.classified} classified (win rate basis) · ${s.unclassified} unclassified · ${s.pointsN} with points · ${s.pnlN} with dollar P/L.`);

async function jDashboard(el) {
  const [s, a, recent] = await Promise.all([api.get('/api/journal/stats'), api.get('/api/journal/analytics'), api.get('/api/journal/trades?sort=date&dir=desc')]);
  if (!s.total) { mount(el, W.empty('Your journal is empty. Record your first trade — nothing here is sample data.', html`<a class="btn primary" href="#/journal/new">+ New trade</a> <a class="btn" href="#/journal/data">Import CSV</a>`)); return; }
  const perf = (label, x) => W.kpi(label, x.winRate === null ? '—' : fmt.pct(x.winRate), `n = ${x.classified} classified · ${x.totalPoints === null ? 'no points' : fmt.signed(x.totalPoints) + ' pts'}`, '', true);
  mount(el, html`${sampleNote(s)}
    <div class="grid g4" style="margin-top:16px">
      ${W.kpi('Total trades', s.total, `${s.classified} classified`)}${W.kpi('Winning', s.wins, 'trades', 'pos')}${W.kpi('Losing', s.losses, 'trades', 'neg')}${W.kpi('Breakeven', s.breakeven, 'trades')}
      ${W.kpi('Win rate', s.winRate === null ? '—' : fmt.pct(s.winRate), `of ${s.winRateBasis} classified`)}${W.kpi('Total points', s.totalPoints === null ? '—' : fmt.signed(s.totalPoints), `n = ${s.pointsN}`, fmt.cls(s.totalPoints))}${W.kpi('Avg points / trade', fmt.signed(s.avgPoints), `n = ${s.pointsN}`, fmt.cls(s.avgPoints))}${W.kpi('Avg duration', fmt.dur(s.avgDurationMin), `n = ${s.durationN} with times`)}
      ${W.kpi('Avg winning trade', fmt.signed(s.avgWin), `n = ${s.avgWinN}`, 'pos')}${W.kpi('Avg losing trade', fmt.signed(s.avgLoss), `n = ${s.avgLossN}`, 'neg')}${W.kpi('Biggest winner', fmt.signed(s.biggestWin), 'points', 'pos')}${W.kpi('Biggest loser', fmt.signed(s.biggestLoss), 'points', 'neg')}
    </div>
    <div class="grid g3" style="margin-top:16px">${W.kpi('Total dollar P/L', s.totalPnl === null ? 'Unavailable' : fmt.money(s.totalPnl), s.totalPnl === null ? 'needs instrument, contracts and points' : `n = ${s.pnlN} trades · ${s.pnlMissing} without P/L excluded`, fmt.cls(s.totalPnl))}${W.kpi('Profit factor', s.profitFactor === null ? '—' : fmt.num(s.profitFactor), 'sum of winning points ÷ sum of losing points')}${W.kpi('Unclassified entries', s.unclassified, 'excluded from win/loss counts')}</div>
    <div class="sec-title">Long vs short · NQ vs ES</div>
    <div class="grid g4">${perf('Long win rate', a.long)}${perf('Short win rate', a.short)}${perf('NQ win rate', a.nq)}${perf('ES win rate', a.es)}</div>
    <div class="sec-title">Recent trades</div>${tradeTable(recent.trades.slice(0, 8))}`);
  bindRows(el);
}

function tradeTable(trades, sortable = false, sort = {}) {
  const th = (label, key, num) => ({ label, num, sort: sortable ? key : null, mark: sort.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '' });
  return W.table([th('Date', 'date'), th('Instrument', 'instrument'), 'Dir', 'Session', 'Strategy', th('Result', 'result'), th('Points', 'points', true), { label: 'P/L', num: true }, 'Shots'],
    trades.map(t => ({ cls: 'click', attrs: `data-href="#/journal/trade/${esc(t.id)}"`, cells: [t.trade_date || '—', t.instrument || '—', t.direction || '—', t.session || '—', t.strategy || '—', W.resultBadge(t.result), html`<span class="${fmt.cls(t.points)}">${fmt.signed(t.points)}</span>`, t.pnl_dollars === null ? '—' : fmt.money(t.pnl_dollars), t.screenshot_count || '—'] })), { empty: 'No trades match.' });
}
function bindRows(el) { delegate(el, 'click', '[data-href]', (e, t) => { location.hash = t.dataset.href; }); }

async function jAnalytics(el) {
  const a = await api.get('/api/journal/analytics'); const s = a.overall;
  if (!s.total) { mount(el, W.empty('No journal data yet — analytics appear once you record trades.', html`<a class="btn primary" href="#/journal/new">+ New trade</a>`)); return; }
  const grp = (rows, key, label) => W.table([label, { label: 'Trades', num: true }, { label: 'Classified (n)', num: true }, { label: 'W / L / BE', num: true }, { label: 'Win rate', num: true }, 'Win rate bar', { label: 'Total pts', num: true }, { label: 'Avg pts', num: true }, { label: 'Pts (n)', num: true }, { label: 'Dollar P/L', num: true }],
    rows.map(r => [r[key], r.total, r.classified, `${r.wins} / ${r.losses} / ${r.breakeven}`, r.winRate === null ? '—' : fmt.pct(r.winRate), r.winRate === null ? '' : W.bar(r.winRate), r.totalPoints === null ? '—' : html`<span class="${fmt.cls(r.totalPoints)}">${fmt.signed(r.totalPoints)}</span>`, fmt.signed(r.avgPoints), r.pointsN, r.totalPnl === null ? 'n/a' : fmt.money(r.totalPnl)]), { empty: `No trades with ${label.toLowerCase()} recorded.` });
  const freq = (rows, emptyText) => W.table(['Item', { label: 'Count', num: true }], rows.slice(0, 12).map(r => [r.item, r.count]), { empty: emptyText });
  const d = a.distribution;
  mount(el, html`${sampleNote(s)}
    <div class="grid g2" style="margin-top:16px">${W.panel('Performance by session', grp(a.bySession, 'session', 'Session'))}${W.panel('Performance by instrument', grp(a.byInstrument, 'instrument', 'Instrument'))}</div>
    <div class="grid g2" style="margin-top:16px">${W.panel('Performance by strategy', grp(a.byStrategy, 'strategy', 'Strategy'))}${W.panel('Long vs short', grp(a.byDirection, 'direction', 'Direction'))}</div>
    <div class="grid g2" style="margin-top:16px">
      ${W.panel('Win / loss distribution', html`${W.table(['Result', { label: 'Count', num: true }, { label: '%', num: true }, ''], d.rows.map(r => [r.result, r.count, r.pct === null ? '—' : fmt.pct(r.pct), r.pct === null ? '' : W.bar(r.pct)]))}<div class="sec-title">Points distribution (n = ${d.pointsN})</div>${W.table(['Range (pts)', { label: 'Trades', num: true }, { label: '%', num: true }, ''], d.pointBuckets.filter(b => b.count).map(b => [b.label, b.count, fmt.pct(b.pct), W.bar(b.pct)]), { empty: 'No trades with points.' })}`)}
      ${W.panel('Performance over time (by month)', W.table(['Month', { label: 'Trades', num: true }, { label: 'Classified', num: true }, { label: 'Win rate', num: true }, { label: 'Total pts', num: true }, { label: 'Dollar P/L', num: true }], a.byMonth.map(r => [r.month, r.total, r.classified, r.winRate === null ? '—' : fmt.pct(r.winRate), r.totalPoints === null ? '—' : html`<span class="${fmt.cls(r.totalPoints)}">${fmt.signed(r.totalPoints)}</span>`, r.totalPnl === null ? 'n/a' : fmt.money(r.totalPnl)]), { empty: 'No dated trades.' }))}
    </div>
    <div style="margin-top:16px">${W.panel('Cumulative points' + (a.cumulative.length && a.cumulative.at(-1).cumulativePnl !== null ? ' and dollar P/L' : ' (dollar P/L unavailable — some trades lack it)'), W.table(['#', 'Date', 'Instrument', { label: 'Trade pts', num: true }, { label: 'Cumulative pts', num: true }, { label: 'Cumulative P/L', num: true }], a.cumulative.slice().reverse().slice(0, 100).map(c => [c.n, c.date || '—', c.instrument || '—', fmt.signed(c.points), html`<span class="${fmt.cls(c.cumulativePoints)}">${fmt.signed(c.cumulativePoints)}</span>`, c.cumulativePnl === null ? 'n/a' : fmt.money(c.cumulativePnl)]), { empty: 'No trades with points.' }), html`<span class="hint">newest first (max 100)</span>`)}</div>
    <div class="grid g3" style="margin-top:16px">${W.panel('Most common mistakes', freq(a.mistakes, 'No mistakes recorded.'))}${W.panel('Most common entry reasons', freq(a.entryReasons, 'No entry reasons recorded.'))}${W.panel('Most common exit reasons', freq(a.exitReasons, 'No exit reasons recorded.'))}</div>
    <div class="grid g2" style="margin-top:16px">${W.panel('Confirmation-signal performance', W.table(['Signal', { label: 'Trades', num: true }, { label: 'Classified (n)', num: true }, { label: 'Win rate', num: true }, { label: 'Avg pts', num: true }], a.confirmations.map(c => [c.item, c.total, c.classified, c.winRate === null ? '—' : fmt.pct(c.winRate), fmt.signed(c.avgPoints)]), { empty: 'No confirmation signals recorded (separate with commas).' }))}${W.panel('Entry hour (as recorded)', grp(a.byEntryHour, 'hour', 'Hour'))}</div>`);
}

const J_FILTERS = { from: '', to: '', instrument: '', direction: '', result: '', session: '', strategy: '', q: '' };
async function jHistory(el) {
  const st = { ...J_FILTERS, sort: 'date', dir: 'desc', ...(window._jf || {}) }; const strategies = await api.get('/api/journal/strategies');
  mount(el, html`<div class="panel" style="margin-bottom:16px"><div class="form-grid">
    ${F.field('From', 'from', { type: 'date', value: st.from })}${F.field('To', 'to', { type: 'date', value: st.to })}${F.field('Instrument', 'instrument', { type: 'select', value: st.instrument, options: [['', 'All'], 'NQ', 'ES'] })}${F.field('Direction', 'direction', { type: 'select', value: st.direction, options: [['', 'All'], 'Long', 'Short'] })}
    ${F.field('Result', 'result', { type: 'select', value: st.result, options: [['', 'All'], 'Win', 'Loss', 'Breakeven', 'Unclassified'] })}${F.field('Session', 'session', { type: 'select', value: st.session, options: [['', 'All'], ...J_SESSIONS] })}${F.field('Strategy', 'strategy', { type: 'select', value: st.strategy, options: [['', 'All'], ...strategies.map(s => s.name)] })}${F.field('Search notes & strategies', 'q', { value: st.q })}
  </div><div class="row" style="margin-top:12px"><button class="btn sm" id="jh-clear">Clear filters</button><a class="btn sm" id="jh-export" href="#">Export these as CSV</a></div></div><div id="jh-out"></div>`);
  async function load() {
    window._jf = st; const r = await api.get('/api/journal/trades' + api.qs(st));
    $('#jh-export').href = '/api/journal/export.csv' + api.qs(st);
    mount($('#jh-out'), html`<div class="hint" style="margin-bottom:8px">${r.count} trade(s)</div>${W.panel('', tradeTable(r.trades, true, { key: st.sort, dir: st.dir }))}`);
  }
  const form = $('.panel', el);
  form.addEventListener('input', (e) => { if (!e.target.name) return; st[e.target.name] = e.target.value; clearTimeout(form._t); form._t = setTimeout(load, e.target.type === 'text' ? 250 : 0); });
  $('#jh-clear').onclick = () => { window._jf = null; ORBIT.refresh(); };
  delegate($('#jh-out'), 'click', '[data-sort]', (e, th) => { const k = th.dataset.sort; st.dir = st.sort === k && st.dir === 'desc' ? 'asc' : 'desc'; st.sort = k; load(); });
  bindRows(el); await load();
}

async function jInsights(el) {
  const a = await api.get('/api/journal/analytics');
  mount(el, html`${W.note('Insights are generated directly from your recorded trades. Each shows its sample size. They describe the past; they are not predictions or trading advice.')}
    <div class="stack" style="margin-top:16px">${a.insights.length ? a.insights.map(i => html`<div class="panel"><div class="row spread"><h3 style="font-size:15px">${i.title}</h3><div class="row">${W.badge('n = ' + i.sampleSize, i.sampleSize < 10 ? 'warn' : 'good')}${W.badge(i.type)}</div></div><p style="margin:8px 0 0">${i.text}</p></div>`) : W.empty('Not enough classified trades to generate insights yet. Record trades with result, session, strategy and notes to see observations here.')}</div>`);
}

async function jData(el) {
  const policy = ORBIT.state.settings.csv_duplicate_policy === 'import' ? 'import' : 'skip';
  mount(el, html`<div class="grid g2">
    ${W.panel('CSV import', html`<p class="hint" style="margin-top:0">Download the template, fill it in, then import. Blank cells stay blank. Invalid rows are skipped and reported with line numbers. Duplicate policy (from Settings): <b>${policy === 'skip' ? 'skip duplicates' : 'import duplicates'}</b>.</p><div class="row"><a class="btn" href="/api/journal/template.csv">Download template</a><button class="btn" id="ji-dry">Validate only (dry run)</button><button class="btn primary" id="ji-go">Import CSV</button></div><div id="ji-out" style="margin-top:14px"></div>`)}
    ${W.panel('Export & backup', html`<div class="stack"><div class="row"><a class="btn" href="/api/journal/export.csv">Export all trades (CSV)</a></div><div class="row"><a class="btn" href="/api/journal/backup.json">Download JSON backup (with screenshots)</a><a class="btn" href="/api/journal/backup.json?screenshots=0">Without screenshots</a></div><div class="row"><button class="btn" id="jr-merge">Restore JSON (merge)</button><button class="btn danger" id="jr-replace">Restore JSON (replace journal)</button></div><div class="hint">Restore always takes a safety backup first. Replace deletes the current journal trades before restoring and requires confirmation.</div></div><div id="jr-out" style="margin-top:12px"></div>`)}
  </div>`);
  async function imp(dry) {
    const f = await pickFile('.csv,text/csv'); if (!f) return;
    try {
      const r = await api.text('/api/journal/import/csv' + api.qs({ dryRun: dry ? 1 : '', duplicates: policy }), await readText(f));
      mount($('#ji-out'), html`${W.note(`${dry ? 'DRY RUN — nothing saved. ' : ''}${r.total} row(s): ${r.imported} ${dry ? 'would import' : 'imported'}, ${r.duplicatesSkipped} duplicate(s) skipped, ${r.invalid.length} invalid.`, r.invalid.length ? 'warn' : 'ok')}${r.unknownColumns.length ? W.note('Ignored unknown columns: ' + r.unknownColumns.join(', ')) : ''}${r.invalid.length ? W.table(['Line', 'Problems'], r.invalid.slice(0, 50).map(i => [i.line, i.errors.join('; ')])) : ''}`);
      if (!dry) toast(`${r.imported} trade(s) imported`);
    } catch (e) { fail(e); mount($('#ji-out'), W.note(e.message, 'err')); }
  }
  $('#ji-dry').onclick = () => imp(true); $('#ji-go').onclick = () => imp(false);
  async function restore(mode) {
    const f = await pickFile('.json,application/json'); if (!f) return;
    if (mode === 'replace' && !(await F.confirm('This DELETES every trade currently in your journal and replaces them with the backup file’s trades. A safety backup is saved first.\n\nContinue?', { danger: true, yes: 'Replace journal' }))) return;
    try { const data = JSON.parse(await readText(f)); const r = await api.post(`/api/journal/restore?mode=${mode}${mode === 'replace' ? '&confirm=yes' : ''}`, data); mount($('#jr-out'), W.note(`Restored. Trades: ${r.report.trades.inserted} added, ${r.report.trades.skipped} already present. Safety backup: ${r.preRestoreBackup}`, 'ok')); toast('Restore complete'); } catch (e) { fail(e); }
  }
  $('#jr-merge').onclick = () => restore('merge'); $('#jr-replace').onclick = () => restore('replace');
}

// ---------------- trade form ----------------
async function tradeForm(view, id) {
  const [strategies, sessions] = await Promise.all([api.get('/api/journal/strategies'), api.get('/api/sessions')]);
  const t = id ? await api.get('/api/journal/trades/' + id) : {};
  const v = (k, d = '') => (t[k] ?? d);
  const queued = { before: [], during: [], after: [] };
  mount(view, html`${W.head(id ? 'Edit trade' : 'New trade', 'Only the fields you know are needed — everything is optional. Incomplete entries are saved as unclassified and can be completed later.', html`<a class="btn" href="${id ? '#/journal/trade/' + id : '#/journal'}">Cancel</a>`)}
    <form id="t-form" class="stack">
      ${W.panel('Basic information', html`<div class="form-grid">
        ${F.field('Date', 'date', { type: 'date', value: v('trade_date', today()) })}${F.field('Instrument', 'instrument', { type: 'select', value: v('instrument'), options: [['', '—'], 'NQ', 'ES'] })}${F.field('Direction', 'direction', { type: 'select', value: v('direction'), options: [['', '—'], 'Long', 'Short'] })}
        ${F.field('Result', 'result', { type: 'select', value: v('result'), options: [['', 'Unclassified'], 'Win', 'Loss', 'Breakeven'] })}${F.field('Session', 'session', { type: 'select', value: v('session'), options: [['', '—'], ...J_SESSIONS] })}
        <label class="f"><span>Strategy / setup</span><input name="strategy" list="strat-list" value="${v('strategy')}" placeholder="Type or pick"><datalist id="strat-list">${strategies.map(s => html`<option value="${s.name}">`)}</datalist></label></div>
        <div class="hint" style="margin-top:8px">Session windows (ET): ${sessions.sessions.map(s => `${s.name} ${s.start}–${s.end}`).join(' · ')}</div>`)}
      ${W.panel('Trade details', html`<div class="form-grid">
        ${F.field('Entry price', 'entry_price', { type: 'number', value: v('entry_price'), attrs: 'step="any"' })}${F.field('Exit price', 'exit_price', { type: 'number', value: v('exit_price'), attrs: 'step="any"' })}${F.field('Stop-loss price', 'stop_price', { type: 'number', value: v('stop_price'), attrs: 'step="any"' })}${F.field('Take-profit price', 'target_price', { type: 'number', value: v('target_price'), attrs: 'step="any"' })}
        ${F.field('Contracts', 'contracts', { type: 'number', value: v('contracts'), attrs: 'step="any" min="0"' })}${F.field('Entry time (ET)', 'entry_time', { type: 'datetime-local', value: v('entry_time') })}${F.field('Exit time (ET)', 'exit_time', { type: 'datetime-local', value: v('exit_time') })}
        ${F.field('Points override (optional)', 'points', { type: 'number', value: t.points_source === 'entered' ? t.points : '', attrs: 'step="any"', placeholder: 'auto from prices' })}${F.field('Risk amount $ (optional)', 'risk_amount', { type: 'number', value: v('risk_amount'), attrs: 'step="any"' })}${F.field('Dollar P/L override (optional)', 'pnl_dollars', { type: 'number', value: t.pnl_source === 'entered' ? t.pnl_dollars : '', attrs: 'step="any"', placeholder: 'auto if contracts known' })}</div>
        <div id="t-calc" class="note" style="margin-top:12px"></div>`)}
      ${W.panel('Trade analysis', html`<div class="form-grid">
        ${F.field('Why I entered', 'why_entered', { type: 'textarea', value: v('why_entered') })}${F.field('Why I exited', 'why_exited', { type: 'textarea', value: v('why_exited') })}
        ${F.field('Confirmation signals (comma-separated)', 'confirmations', { type: 'textarea', value: v('confirmations'), rows: 2 })}${F.field('Market conditions', 'market_conditions', { type: 'textarea', value: v('market_conditions'), rows: 2 })}${F.field('Economic news affecting the trade', 'news_context', { type: 'textarea', value: v('news_context'), rows: 2 })}
        ${F.field('What I did well', 'did_well', { type: 'textarea', value: v('did_well'), rows: 2 })}${F.field('What I did wrong', 'did_wrong', { type: 'textarea', value: v('did_wrong'), rows: 2 })}${F.field('What I learned', 'learned', { type: 'textarea', value: v('learned'), rows: 2 })}
        ${F.field('Emotional state', 'emotional_state', { value: v('emotional_state') })}${F.field('Mistakes made (comma-separated)', 'mistakes', { type: 'textarea', value: v('mistakes'), rows: 2 })}${F.field('Tags (comma-separated)', 'tags', { value: v('tags') })}</div>`)}
      ${W.panel('Screenshots', html`${['before', 'during', 'after'].map(ph => html`<div style="margin-bottom:14px"><b style="text-transform:capitalize">${ph} trade</b>
        <div class="shots" id="shots-${ph}" style="margin:8px 0">${(t.screenshots || []).filter(s => s.phase === ph).map(s => html`<figure><img src="${s.url}" alt="${ph}" data-zoom="${s.url}"><figcaption><span>${s.original_name || ''}</span><button type="button" class="btn sm danger" data-rmshot="${s.id}">✕</button></figcaption></figure>`)}</div>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple data-q="${ph}"><div class="hint" id="q-${ph}"></div></div>`)}<div class="hint">Multiple images per phase. PNG, JPEG, WebP or GIF up to 15 MB each. Files are stored locally in ORBIT’s uploads folder.</div>`)}
      <div class="row"><button class="btn primary" type="submit" id="t-save">${id ? 'Save changes' : 'Save trade'}</button><a class="btn" href="${id ? '#/journal/trade/' + id : '#/journal'}">Cancel</a></div>
    </form>`);
  const form = $('#t-form');
  const calc = () => {
    const d = F.read(form), n = (k) => (d[k] === '' ? null : Number(d[k])); const ep = n('entry_price'), xp = n('exit_price'); const mult = { NQ: 20, ES: 50 }[d.instrument];
    let pts = n('points'), src = 'entered'; if (pts === null && ep !== null && xp !== null && d.direction) { pts = (d.direction === 'Long' ? 1 : -1) * (xp - ep); src = 'calculated'; }
    const lines = [];
    lines.push(pts === null ? 'Points: unavailable (needs direction, entry and exit price).' : `Points: ${fmt.signed(pts, 2)} (${src}) · Ticks: ${fmt.signed(pts / 0.25, 1)}`);
    if (d.entry_time && d.exit_time) { const m = (new Date(d.exit_time) - new Date(d.entry_time)) / 60000; lines.push(m >= 0 ? `Duration: ${fmt.dur(m)}` : 'Exit time is before entry time.'); } else lines.push('Duration: unavailable (needs both times).');
    const pnl = n('pnl_dollars'); lines.push(pnl !== null ? `Dollar P/L: ${fmt.money(pnl)} (entered)` : (pts !== null && mult && n('contracts') ? `Dollar P/L: ${fmt.money(pts * mult * n('contracts'))} (calculated: points × $${mult} × contracts)` : 'Dollar P/L: unavailable (needs instrument, contracts and points).'));
    if (!d.result && pts !== null) lines.push(`Result is unclassified. Based on points this looks like a ${pts > 0 ? 'Win' : pts < 0 ? 'Loss' : 'Breakeven'} — choose it above if you agree; ORBIT will not guess.`);
    mount($('#t-calc'), html`<b>Live preview (calculated on save)</b><br>${lines.map(l => html`${l}<br>`)}`);
  };
  form.addEventListener('input', calc); calc();
  $$('[data-q]', form).forEach(inp => inp.addEventListener('change', () => { queued[inp.dataset.q] = [...inp.files]; mount($('#q-' + inp.dataset.q), html`${inp.files.length} file(s) will upload on save: ${[...inp.files].map(f => f.name).join(', ')}`); }));
  delegate(form, 'click', '[data-zoom]', (e, img) => F.image(img.dataset.zoom));
  delegate(form, 'click', '[data-rmshot]', async (e, b) => { if (await F.confirm('Delete this screenshot permanently?', { danger: true, yes: 'Delete' })) { await guard(() => api.del('/api/journal/screenshots/' + b.dataset.rmshot)); b.closest('figure').remove(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = $('#t-save'); btn.disabled = true;
    try {
      const body = F.read(form); let tid = id, warn = null;
      if (id) await api.put('/api/journal/trades/' + id, body); else { const r = await api.post('/api/journal/trades', body); tid = r.id; warn = r.duplicateWarning; }
      let failed = 0;
      for (const ph of ['before', 'during', 'after']) for (const f of queued[ph]) { try { await api.upload(`/api/journal/trades/${tid}/screenshots?phase=${ph}`, f); } catch (er) { failed++; toast(`${f.name}: ${er.message}`, 'err'); } }
      toast(failed ? 'Trade saved, but some screenshots failed' : (warn ? 'Trade saved. ' + warn : 'Trade saved'), failed || warn ? 'err' : 'ok'); location.hash = '#/journal/trade/' + tid;
    } catch (er) { fail(er); btn.disabled = false; }
  });
}

async function tradeView(view, id) {
  const t = await api.get('/api/journal/trades/' + id);
  const row = (l, v) => html`<tr><td class="mut" style="width:200px">${l}</td><td>${v === null || v === undefined || v === '' ? html`<span class="mut">not recorded</span>` : v}</td></tr>`;
  const txt = (l, v) => v ? html`<div style="margin-bottom:12px"><div class="mut" style="font-size:12px;text-transform:uppercase;letter-spacing:.1em">${l}</div><div style="white-space:pre-wrap">${v}</div></div>` : '';
  mount(view, html`${W.head(`${t.trade_date || 'Undated'} · ${[t.instrument, t.direction].filter(Boolean).join(' ') || 'Trade'}`, t.strategy || 'No strategy recorded', html`${W.resultBadge(t.result)}<a class="btn" href="#/journal">← Journal</a><a class="btn primary" href="#/journal/edit/${t.id}">Edit</a><button class="btn danger" id="t-del">Delete</button>`)}
    <div class="grid g4">${W.kpi('Points', fmt.signed(t.points), t.points_source ? t.points_source : 'unavailable', fmt.cls(t.points), true)}${W.kpi('Ticks', fmt.signed(t.ticks, 1), '', fmt.cls(t.ticks), true)}${W.kpi('Dollar P/L', t.pnl_dollars === null ? 'Unavailable' : fmt.money(t.pnl_dollars), t.pnl_source || '', fmt.cls(t.pnl_dollars), true)}${W.kpi('Duration', fmt.dur(t.duration_min), '', '', true)}</div>
    <div class="grid g2" style="margin-top:16px">${W.panel('Trade details', html`<table><tbody>${row('Session', t.session)}${row('Entry price', t.entry_price)}${row('Exit price', t.exit_price)}${row('Stop-loss', t.stop_price)}${row('Take-profit', t.target_price)}${row('Contracts', t.contracts)}${row('Entry time', t.entry_time && t.entry_time.replace('T', ' '))}${row('Exit time', t.exit_time && t.exit_time.replace('T', ' '))}${row('Risk amount', t.risk_amount === null ? null : fmt.money(t.risk_amount))}${row('Tags', t.tags)}</tbody></table>`)}
      ${W.panel('Analysis', html`${txt('Why I entered', t.why_entered)}${txt('Why I exited', t.why_exited)}${txt('Confirmation signals', t.confirmations)}${txt('Market conditions', t.market_conditions)}${txt('Economic news', t.news_context)}${txt('What I did well', t.did_well)}${txt('What I did wrong', t.did_wrong)}${txt('What I learned', t.learned)}${txt('Emotional state', t.emotional_state)}${txt('Mistakes', t.mistakes)}${!(t.why_entered || t.why_exited || t.learned || t.mistakes || t.did_well || t.did_wrong) ? html`<div class="mut">No analysis written yet. <a href="#/journal/edit/${t.id}">Add notes</a></div>` : ''}`)}</div>
    <div class="sec-title">Screenshots</div>${t.screenshots.length ? ['before', 'during', 'after'].map(ph => { const s = t.screenshots.filter(x => x.phase === ph); return s.length ? html`<div style="margin-bottom:14px"><b style="text-transform:capitalize">${ph}</b><div class="shots" style="margin-top:8px">${s.map(x => html`<figure><img src="${x.url}" alt="${ph} screenshot" data-zoom="${x.url}"><figcaption><span>${x.original_name || ''}</span></figcaption></figure>`)}</div></div>` : ''; }) : W.empty('No screenshots attached.')}
    <div class="hint" style="margin-top:14px">Created ${fmt.local(t.created_at)} · updated ${fmt.local(t.updated_at)} · id ${t.id}</div>`);
  delegate(view, 'click', '[data-zoom]', (e, img) => F.image(img.dataset.zoom));
  $('#t-del').onclick = async () => { if (await F.confirm(`Delete this trade${t.screenshots.length ? ' and its ' + t.screenshots.length + ' screenshot(s)' : ''}? This cannot be undone.\n(If synced to Obsidian, the vault note is left in place.)`, { danger: true, yes: 'Delete trade' })) { await guard(() => api.del(`/api/journal/trades/${t.id}?confirm=yes`), 'Trade deleted'); location.hash = '#/journal/history'; } };
}
