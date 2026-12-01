'use strict';
ORBIT.pages.historical = async (view, route) => {
  const tab = route.sub[0] || 'records';
  const cats = await api.get('/api/historical/categories');
  const tabs = W.tabs([['records', 'Research records', '#/historical'], ['reactions', 'Reaction summary', '#/historical/reactions'], ['data', 'Market data (CSV)', '#/historical/data']], tab);
  mount(view, html`${W.head('Historical Intelligence', 'Research records and numerical history for NQ and ES. Tables and written summaries only; reactions are computed solely from data you import.')}${tabs}<div id="h-body"></div>`);
  const body = $('#h-body');
  if (tab === 'records') await records(body, cats);
  else if (tab === 'reactions') await reactions(body, cats);
  else await marketData(body);
};

async function records(body, cats) {
  const st = { category: '', q: '', from: '', to: '' };
  mount(body, html`<div class="panel" style="margin-bottom:16px"><div class="form-grid">
      <label class="f"><span>Search</span><input id="h-q"></label><label class="f"><span>Category</span><select id="h-cat"><option value="">All</option>${cats.map(c => html`<option>${c}</option>`)}</select></label>
      <label class="f"><span>From</span><input type="date" id="h-from"></label><label class="f"><span>To</span><input type="date" id="h-to"></label>
      <div class="row" style="align-items:flex-end"><button class="btn primary" id="h-add">+ Add record</button><button class="btn" id="h-imp">Import CSV</button><a class="btn" href="/api/historical/records-template.csv">Template</a></div></div></div><div id="h-list" class="stack"></div>`);
  async function load() {
    const r = await api.get('/api/historical/records' + api.qs(st));
    mount($('#h-list'), r.records.length ? r.records.map(h => html`<article class="card-item"><div class="row spread"><h4>${h.event_name}</h4><div class="row">${h.category ? W.badge(h.category, 'vio') : ''}<span class="hint">${fmt.date(h.event_date)} ${h.event_time_et ? h.event_time_et + ' ET' : ''}</span></div></div>
      <div class="grid g2" style="margin-top:6px"><div><b>NQ reaction</b><div>${h.nq_reaction || html`<span class="mut">Not recorded</span>`}</div></div><div><b>ES reaction</b><div>${h.es_reaction || html`<span class="mut">Not recorded</span>`}</div></div></div>
      ${h.economic_context ? html`<div style="margin-top:8px"><b>Economic context:</b> ${h.economic_context}</div>` : ''}${h.observations ? html`<div style="margin-top:6px"><b>Observations:</b> ${h.observations}</div>` : ''}${h.research_notes ? html`<div style="margin-top:6px"><b>Research notes:</b> ${h.research_notes}</div>` : ''}
      <div class="hint" style="margin-top:6px">Source: ${h.source_url ? W.link(h.source_url, h.source || h.source_url) : (h.source || 'not specified')}</div>
      <div class="row" style="margin-top:10px"><select data-win="${h.id}" style="width:auto"><option value="15">15 min</option><option value="30" selected>30 min</option><option value="60">60 min</option></select><button class="btn sm" data-calc="${h.id}">Compute reaction from imported data</button><button class="btn sm" data-edit="${h.id}">Edit</button><button class="btn sm" data-bm="${h.id}">${h.bookmarked ? '★' : '☆'} Bookmark</button><button class="btn sm danger" data-del="${h.id}">Delete</button></div></article>`)
      : W.empty('No historical records yet. Add research manually or import a CSV. ORBIT never invents historical reactions.'));
    window._hist = r.records;
  }
  const form = (h = {}) => html`<div class="form-grid">${F.field('Event name', 'event_name', { value: h.event_name, attrs: 'required', wide: true })}${F.field('Category', 'category', { type: 'select', value: h.category || '', options: [['', '—'], ...cats] })}${F.field('Date', 'event_date', { type: 'date', value: h.event_date || today(), attrs: 'required' })}${F.field('Time (ET, HH:MM)', 'event_time_et', { value: h.event_time_et, placeholder: '08:30' })}${F.field('Economic context', 'economic_context', { type: 'textarea', value: h.economic_context })}${F.field('NQ reaction (as observed)', 'nq_reaction', { type: 'textarea', value: h.nq_reaction, rows: 2 })}${F.field('ES reaction (as observed)', 'es_reaction', { type: 'textarea', value: h.es_reaction, rows: 2 })}${F.field('Observations', 'observations', { type: 'textarea', value: h.observations })}${F.field('Source', 'source', { value: h.source })}${F.field('Source URL', 'source_url', { value: h.source_url })}${F.field('Research notes', 'research_notes', { type: 'textarea', value: h.research_notes })}</div>`;
  $('#h-add').onclick = async () => { if (await F.modal({ title: 'Add historical record', wide: true, body: form(), onSubmit: (d) => api.post('/api/historical/records', d) })) { toast('Record added'); load(); } };
  $('#h-imp').onclick = async () => { const f = await pickFile('.csv'); if (!f) return; await guard(async () => { const r = await api.text('/api/historical/records/import/csv', await readText(f)); toast(`${r.imported} imported, ${r.invalid.length} invalid`, r.invalid.length ? 'err' : 'ok'); load(); }); };
  let tm; $('#h-q').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { st.q = e.target.value; load(); }, 250); };
  $('#h-cat').onchange = (e) => { st.category = e.target.value; load(); }; $('#h-from').onchange = (e) => { st.from = e.target.value; load(); }; $('#h-to').onchange = (e) => { st.to = e.target.value; load(); };
  delegate(body, 'click', '[data-edit]', async (e, b) => { const h = window._hist.find(x => String(x.id) === b.dataset.edit); if (await F.modal({ title: 'Edit record', wide: true, body: form(h), onSubmit: (d) => api.put('/api/historical/records/' + h.id, d) })) load(); });
  delegate(body, 'click', '[data-del]', async (e, b) => { if (await F.confirm('Delete this historical record?', { danger: true, yes: 'Delete' })) { await guard(() => api.del('/api/historical/records/' + b.dataset.del)); load(); } });
  delegate(body, 'click', '[data-bm]', async (e, b) => { await guard(() => api.post(`/api/historical/records/${b.dataset.bm}/bookmark`)); load(); });
  delegate(body, 'click', '[data-calc]', async (e, b) => {
    const id = b.dataset.calc, w = $(`[data-win="${id}"]`).value;
    try {
      const r = await api.get(`/api/historical/records/${id}/reaction?window=${w}`);
      const line = (s, x) => x.available ? html`<tr><td>${s}</td><td class="num">${fmt.num(x.startPrice)}</td><td class="num">${fmt.num(x.endPrice)}</td><td class="num ${fmt.cls(x.movePoints)}">${fmt.signed(x.movePoints)}</td><td class="num">${fmt.signed(x.movePct, 3)}%</td><td class="num">${fmt.num(x.rangePoints)}</td><td class="num">${x.barCount}</td></tr>` : html`<tr><td>${s}</td><td colspan="6" class="mut">Unavailable — ${x.reason}</td></tr>`;
      const ok = r.NQ.available || r.ES.available;
      await F.modal({ title: `Reaction over ${w} minutes from event time (ET)`, wide: true, submit: 'Save to record', cancel: 'Close', body: html`<table><thead><tr><th>Symbol</th><th class="num">Start</th><th class="num">End</th><th class="num">Move (pts)</th><th class="num">Move %</th><th class="num">Range (pts)</th><th class="num">Bars</th></tr></thead><tbody>${line('NQ', r.NQ)}${line('ES', r.ES)}</tbody></table><div class="hint" style="margin-top:10px">Computed from your imported intraday data only. Past reactions do not predict future ones.</div>${!ok ? W.note('Nothing to save: no imported bars cover this event.', 'warn') : ''}`,
        onSubmit: async () => { if (!ok) return false; await api.post(`/api/historical/records/${id}/apply-reaction?window=${w}`); toast('Reaction text saved to the record'); load(); } });
    } catch (er) { fail(er); }
  });
  await load();
}

async function reactions(body, cats) {
  const st = { category: 'CPI', window: 30 };
  mount(body, html`<div class="panel" style="margin-bottom:16px"><div class="form-grid"><label class="f"><span>Category</span><select id="r-cat"><option value="">All</option>${cats.map(c => html`<option ${raw(c === st.category ? 'selected' : '')}>${c}</option>`)}</select></label><label class="f"><span>Window after event</span><select id="r-win"><option value="15">15 min</option><option value="30" selected>30 min</option><option value="60">60 min</option></select></label></div></div><div id="r-out"></div>`);
  async function load() {
    const r = await api.get('/api/historical/reaction-summary' + api.qs(st));
    const agg = (s, a) => html`<tr><td><b>${s}</b></td><td class="num">${a.n} of ${a.of}</td><td class="num">${fmt.signed(a.avgMovePoints)}</td><td class="num">${fmt.num(a.avgAbsMovePoints)}</td><td class="num">${fmt.num(a.avgRangePoints)}</td><td class="num">${a.up} / ${a.down}</td></tr>`;
    mount($('#r-out'), html`${W.panel('Aggregate reaction', html`<table><thead><tr><th>Symbol</th><th class="num">Events with data (n)</th><th class="num">Avg move (pts)</th><th class="num">Avg |move|</th><th class="num">Avg range</th><th class="num">Up / Down</th></tr></thead><tbody>${agg('NQ', r.NQ)}${agg('ES', r.ES)}</tbody></table><div class="hint" style="margin-top:8px">${r.source}</div>${r.NQ.n < 10 && r.ES.n < 10 ? W.note('Small sample — treat these as descriptive observations, not reliable tendencies.', 'warn') : ''}`)}
      <div style="margin-top:16px">${W.panel('Per-event detail', W.table(['Event', 'Date', 'ET', { label: 'NQ move', num: true }, { label: 'NQ range', num: true }, { label: 'ES move', num: true }, { label: 'ES range', num: true }], r.rows.map(x => [x.event_name, x.event_date, x.event_time_et || '—', x.NQ.available ? html`<span class="${fmt.cls(x.NQ.movePoints)}">${fmt.signed(x.NQ.movePoints)}</span>` : W.unavailable(), x.NQ.available ? fmt.num(x.NQ.rangePoints) : '—', x.ES.available ? html`<span class="${fmt.cls(x.ES.movePoints)}">${fmt.signed(x.ES.movePoints)}</span>` : W.unavailable(), x.ES.available ? fmt.num(x.ES.rangePoints) : '—']), { empty: 'No records in this category. Add research records with an event time first.' }))}</div>`);
  }
  $('#r-cat').onchange = (e) => { st.category = e.target.value; load(); }; $('#r-win').onchange = (e) => { st.window = e.target.value; load(); };
  await load();
}

async function marketData(body) {
  const sm = await api.get('/api/historical/market-data/summary');
  const def = (ORBIT.state.settings.csv_default_timezone === 'UTC') ? 'UTC' : 'ET';
  const have = Object.fromEntries(sm.symbols.map(s => [s.symbol, s]));
  const status = (sym) => have[sym] ? W.badge(`${sym}: imported · ${fmt.num(have[sym].rows, 0)} rows · ${have[sym].first_date} → ${have[sym].last_date}`, 'good') : W.badge(`${sym}: not imported`, 'warn');
  mount(body, html`
    <div class="row" style="margin-bottom:12px">${status('NQ')}${status('ES')}</div>
    ${W.note('ORBIT does not buy, download or connect to any market-data service. Historical NQ/ES numbers exist in ORBIT only if you import your own CSV files (daily or intraday bars). Until you do, every statistic that needs them is shown as “not imported”. Imported data stays on this Mac and is never charted or sent anywhere.')}
    <div class="grid g2" style="margin-top:16px">
      ${W.panel('Import CSV', html`<form id="md-form" class="form-grid">
        <label class="f"><span>Symbol (if no symbol column)</span><select name="symbol"><option value="">From file</option><option>NQ</option><option>ES</option></select></label>
        <label class="f"><span>Timestamps are in</span><select name="tz"><option value="ET" ${raw(def === 'ET' ? 'selected' : '')}>Eastern Time</option><option value="UTC" ${raw(def === 'UTC' ? 'selected' : '')}>UTC (converted to ET)</option></select></label>
        <label class="f wide"><span>Note about this file (optional)</span><input name="source" placeholder="e.g. my own export, Jan–Mar 2026"></label>
        <label class="f wide"><span>CSV file</span><input type="file" name="file" accept=".csv,text/csv" required></label>
        <div class="row wide"><button class="btn primary" type="submit">Import</button><a class="btn" href="/api/historical/market-data/template.csv">Download template</a></div></form>
        <div class="hint" style="margin-top:8px">Columns: symbol, datetime (or date), open, high, low, close, volume. Dates only = daily bars; date+time = intraday bars. Duplicates are skipped; invalid rows are reported.</div><div id="md-result" style="margin-top:12px"></div>`)}
      ${W.panel('Imported data', html`${W.table(['Symbol', { label: 'Rows', num: true }, { label: 'Intraday', num: true }, { label: 'Days', num: true }, 'From', 'To'], sm.symbols.map(s => [s.symbol, fmt.num(s.rows, 0), fmt.num(s.intraday_rows, 0), s.days, s.first_date, s.last_date]), { empty: 'No market data imported.' })}
        <div class="sec-title">Import batches</div>${W.table(['File', 'Source', 'TZ', { label: 'Rows', num: true }, 'Imported', ''], sm.batches.map(b => [b.filename, b.source, b.timezone, fmt.num(b.rows_imported, 0), fmt.local(b.created_at), html`<button class="btn sm danger" data-delb="${b.id}">Remove</button>`]), { empty: 'No batches.' })}`)}
    </div>`);
  $('#md-form').onsubmit = async (e) => {
    e.preventDefault(); const fd = new FormData(e.target); const file = fd.get('file'); if (!file || !file.name) return;
    const btn = $('button[type=submit]', e.target); btn.disabled = true; btn.textContent = 'Importing…';
    try {
      const r = await api.text('/api/historical/market-data/import' + api.qs({ symbol: fd.get('symbol'), tz: fd.get('tz'), source: fd.get('source'), filename: file.name }), await readText(file));
      mount($('#md-result'), html`${W.note(`${fmt.num(r.imported, 0)} rows imported · ${fmt.num(r.duplicatesSkipped, 0)} duplicates skipped · ${fmt.num(r.invalidCount, 0)} invalid · timestamps treated as ${r.timezoneAssumed}`, r.invalidCount ? 'warn' : 'ok')}${r.invalid.length ? html`<ul class="plain">${r.invalid.slice(0, 8).map(i => html`<li>Line ${i.line}: ${i.errors.join(', ')}</li>`)}</ul>` : ''}`);
      toast('Import finished'); setTimeout(() => ORBIT.refresh(), 1800);
    } catch (er) { fail(er); mount($('#md-result'), W.note(er.message + (er.data?.headersFound ? ' — headers found: ' + er.data.headersFound.join(', ') : ''), 'err')); }
    btn.disabled = false; btn.textContent = 'Import';
  };
  delegate(body, 'click', '[data-delb]', async (e, b) => { if (await F.confirm('Remove all rows from this import batch?', { danger: true, yes: 'Remove' })) { await guard(() => api.del('/api/historical/market-data/batch/' + b.dataset.delb)); ORBIT.refresh(); } });
}
