'use strict';
ORBIT.pages.compare = async (view) => {
  const st = { from: '', to: '', window: 30 };
  mount(view, html`${W.head('NQ vs ES Research', 'Numerical, table-based comparison built only from data you import. Sample sizes and sources are always shown.', html`<button class="btn" id="o-add">+ Add research observation</button>`)}
    <div class="panel" style="margin-bottom:16px"><div class="form-grid"><label class="f"><span>From</span><input type="date" id="c-from"></label><label class="f"><span>To</span><input type="date" id="c-to"></label><label class="f"><span>Event reaction window</span><select id="c-win"><option value="15">15 min</option><option value="30" selected>30 min</option><option value="60">60 min</option></select></label></div></div><div id="c-body"></div>`);
  async function load() {
    const c = await api.get('/api/compare' + api.qs(st));
    if (!c.available) { mount($('#c-body'), html`${W.empty('NQ and ES historical data has not been imported (or none falls in this date range). Import your own daily or intraday CSV files to unlock volatility, correlation, session and event-reaction comparisons.', html`<a class="btn primary" href="#/historical/data">Import market data</a>`)}${observations(c)}`); return; }
    const v = c.volatility, k = c.correlation, pc = c.periodChange;
    const vcard = (sym) => !v[sym].days ? W.panel(`${sym} volatility`, W.note(`${sym} historical data has not been imported${st.from || st.to ? ' for this date range' : ''}, so no ${sym} statistics are shown. Import your own CSV in Historical Intelligence → Market data.`, 'warn')) : W.panel(`${sym} volatility`, html`<div class="grid g2"><div class="kpi sm"><div class="l">Days (n)</div><div class="v">${v[sym].days}</div></div><div class="kpi sm"><div class="l">Avg daily range</div><div class="v">${fmt.num(v[sym].avgRangePoints)}</div><div class="s">${fmt.pct(v[sym].avgRangePct, 3)} of open</div></div><div class="kpi sm"><div class="l">Return σ (daily)</div><div class="v">${fmt.pct(v[sym].returnStdevPct, 3)}</div><div class="s">n = ${v[sym].returnObservations}</div></div><div class="kpi sm"><div class="l">Up / Down days</div><div class="v">${v[sym].upDays} / ${v[sym].downDays}</div></div></div>`);
    mount($('#c-body'), html`
      ${W.note(html`<b>Data source:</b> ${c.dataSource.description} Imported batches: ${c.dataSource.batches.map(b => `${b.filename} (${b.source}, ${b.rows_imported} rows)`).join('; ') || 'n/a'}. <b>Sample sizes:</b> NQ ${c.sampleSizes.NQDays} days · ES ${c.sampleSizes.ESDays} days · ${c.sampleSizes.overlappingReturnDays} overlapping return days.`)}
      <div class="grid g2" style="margin-top:16px">${vcard('NQ')}${vcard('ES')}</div>
      <div class="grid g3" style="margin-top:16px">
        ${W.kpi('Correlation (daily returns)', k.value === null ? 'Unavailable' : fmt.num(k.value, 3), k.note || `Pearson, n = ${k.n} overlapping days`)}
        ${W.kpi('Period change — NQ', pc.NQ ? fmt.signed(pc.NQ.changePct) + '%' : '—', pc.NQ ? `${fmt.num(pc.NQ.changePoints)} pts, ${pc.NQ.from} → ${pc.NQ.to}` : 'no data', fmt.cls(pc.NQ?.changePct))}
        ${W.kpi('Period change — ES', pc.ES ? fmt.signed(pc.ES.changePct) + '%' : '—', pc.ES ? `${fmt.num(pc.ES.changePoints)} pts, ${pc.ES.from} → ${pc.ES.to}` : 'no data', fmt.cls(pc.ES?.changePct))}
      </div>
      <div class="grid g2" style="margin-top:16px">
        ${W.panel('Rankings (who moved more)', W.table(['Metric', { label: 'NQ', num: true }, { label: 'ES', num: true }, 'Higher'], c.rankings.map(r => [r.metric, fmt.num(r.NQ, 3), fmt.num(r.ES, 3), W.badge(r.higher, r.higher === 'NQ' ? 'acc' : 'vio')]), { empty: 'Needs data for both instruments.' }))}
        ${W.panel('Relative movement', html`<p style="margin:0 0 10px">Over ${c.relativeMovement.daysCompared} comparable days, NQ’s daily return exceeded ES’s on <b>${c.relativeMovement.nqOutperformedDays}</b> and ES’s was equal or higher on <b>${c.relativeMovement.esOutperformedOrEqualDays}</b>. ${c.relativeMovement.daysCompared < 20 ? html`<span class="warn">Small sample.</span>` : ''}</p>${W.progress(c.relativeMovement.nqOutperformedDays, c.relativeMovement.daysCompared)}`)}
      </div>
      <div style="margin-top:16px">${W.panel('Recent daily returns (latest 60 overlapping days)', W.table(['Date', { label: 'NQ %', num: true }, { label: 'ES %', num: true }, { label: 'NQ − ES (pp)', num: true }], c.relativeMovement.recent.map(r => [r.date, html`<span class="${fmt.cls(r.nqPct)}">${fmt.signed(r.nqPct, 3)}</span>`, html`<span class="${fmt.cls(r.esPct)}">${fmt.signed(r.esPct, 3)}</span>`, fmt.signed(r.diffPct, 3)]), { empty: 'No overlapping days.' }))}</div>
      <div class="sec-title">Session comparison (average range, points)</div>
      ${sessionTable(c)}
      <div class="sec-title">Economic-event reactions (${c.eventReactions.windowMin}-minute window)</div>
      ${W.panel('By event category — from your historical records with event times', W.table(['Category', { label: 'Events', num: true }, { label: 'NQ n', num: true }, { label: 'NQ avg |move|', num: true }, { label: 'NQ avg range', num: true }, { label: 'ES n', num: true }, { label: 'ES avg |move|', num: true }, { label: 'ES avg range', num: true }], c.eventReactions.byCategory.map(x => [x.category, x.events, x.nqN, fmt.num(x.nqAvgAbsMove), fmt.num(x.nqAvgRange), x.esN, fmt.num(x.esAvgAbsMove), fmt.num(x.esAvgRange)]), { empty: 'No historical records with an event time overlap your imported intraday data.' }))}
      <div class="sec-title">Differences in historical behaviour (written summary)</div>
      ${W.panel('Auto-generated text summary of the tables above', summary(c))}
      ${observations(c)}`);
  }
  function sessionTable(c) {
    const a = c.sessions.NQ, b = c.sessions.ES;
    if (!a.available && !b.available) return W.note('No intraday data in range — session comparison unavailable.', 'warn');
    const names = ['Asian', 'London', 'NY AM', 'NY PM'];
    return W.panel('Average session range', W.table(['Session', { label: 'NQ range (pts)', num: true }, { label: 'NQ range %', num: true }, { label: 'NQ n', num: true }, { label: 'ES range (pts)', num: true }, { label: 'ES range %', num: true }, { label: 'ES n', num: true }], names.map(n => { const x = a.sessions?.find(s => s.name === n), y = b.sessions?.find(s => s.name === n); return [n, fmt.num(x?.avgRangePoints), fmt.pct(x?.avgRangePct, 3), x?.sessionsObserved ?? '—', fmt.num(y?.avgRangePoints), fmt.pct(y?.avgRangePct, 3), y?.sessionsObserved ?? '—']; })));
  }
  function summary(c) {
    const out = []; const v = c.volatility;
    if (v.NQ.days && v.ES.days) out.push(`Across ${v.NQ.days} NQ days and ${v.ES.days} ES days, NQ’s average daily range was ${fmt.pct(v.NQ.avgRangePct, 3)} of the open versus ${fmt.pct(v.ES.avgRangePct, 3)} for ES (${v.NQ.avgRangePct > v.ES.avgRangePct ? 'NQ more volatile' : 'ES more volatile'} by this measure).`);
    if (c.correlation.value !== null) out.push(`Daily-return correlation was ${fmt.num(c.correlation.value, 3)} over ${c.correlation.n} overlapping days.`);
    if (c.relativeMovement.daysCompared) out.push(`NQ had the higher daily return on ${c.relativeMovement.nqOutperformedDays} of ${c.relativeMovement.daysCompared} days.`);
    if (!out.length) return W.note('Not enough data to summarise.');
    return html`${W.list(out)}<div class="hint" style="margin-top:10px">Historical description of your imported sample only; not a forecast. Different date ranges can give different results.</div>`;
  }
  function observations(c) {
    return html`<div class="sec-title">Research observations</div>${W.panel('NQ / ES research notes from your library', c.observations.length ? html`<div class="stack">${c.observations.map(o => html`<div class="card-item"><b>${o.title}</b> ${W.badge(o.category, 'vio')}<div class="hint">${fmt.local(o.created_at)}</div><div>${o.body || ''}</div></div>`)}</div>` : W.empty('None yet — use “Add research observation”.'))}`;
  }
  W.progress = W.progress || ((a, b) => html`<div class="row"><div class="grow">${W.bar(b ? a / b * 100 : 0)}</div><span class="mono">${b ? fmt.pct(a / b * 100, 1) : '—'} NQ</span></div>`);
  $('#c-from').onchange = (e) => { st.from = e.target.value; load(); }; $('#c-to').onchange = (e) => { st.to = e.target.value; load(); }; $('#c-win').onchange = (e) => { st.window = e.target.value; load(); };
  $('#o-add').onclick = async () => { if (await F.modal({ title: 'Add research observation', wide: true, body: html`<div class="form-grid">${F.field('Title', 'title', { attrs: 'required', wide: true })}${F.field('Instrument', 'category', { type: 'select', options: [['NQ Research', 'NQ'], ['ES Research', 'ES']] })}${F.field('Tags', 'tags', { placeholder: 'comma, separated' })}${F.field('Observation', 'body', { type: 'textarea', rows: 5 })}</div>`, onSubmit: (d) => api.post('/api/library', d) })) { toast('Saved to Research Library'); load(); } };
  await load();
};
