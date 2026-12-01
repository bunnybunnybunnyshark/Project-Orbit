'use strict';
const CAL_RANGES = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'This week'], ['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']];
ORBIT.pages.calendar = async (view) => {
  const st = { range: 'upcoming', importance: '', q: '' };
  mount(view, html`
    ${W.head('Economic Calendar', 'All times are Eastern Time. Actual, forecast and previous values are labelled; missing values are shown as unavailable.', html`<button class="btn" id="c-fomc">Load official FOMC 2026 schedule</button><button class="btn" id="c-import">Import CSV</button><a class="btn" href="/api/calendar/template.csv">CSV template</a><button class="btn primary" id="c-add">+ Add event</button>`)}
    <div class="panel" style="margin-bottom:16px"><div class="row spread"><div id="c-range"></div><div class="row">${['', 'High', 'Medium', 'Low'].map(i => html`<button class="chip ${i === '' ? 'on' : ''}" data-imp="${i}">${i || 'All importance'}</button>`)}<input id="c-q" placeholder="Search events" style="width:180px"></div></div></div>
    <div id="c-body"></div>
    <div class="sec-title">Latest published indicators (FRED)</div><div id="c-ind"></div>`);
  const drawRange = () => mount($('#c-range'), W.chips(CAL_RANGES, st.range, 'range'));
  drawRange();
  const cell = (v, kind) => (v ? html`<span class="mono">${v}</span>` : html`<span class="mut" title="${kind} not available">unavailable</span>`);

  async function load() {
    const r = await api.get('/api/calendar/events' + api.qs({ range: st.range === 'all' ? '' : st.range, importance: st.importance, q: st.q }));
    mount($('#c-body'), r.events.length ? W.panel(`${r.count} event(s)`, html`<div class="tbl-wrap"><table><thead><tr><th>Event</th><th>Date</th><th>ET</th><th>Previous</th><th>Forecast</th><th>Actual</th><th>Importance</th><th></th></tr></thead><tbody>
      ${r.events.map(e => html`<tr class="click" data-ex="${e.id}"><td><b>${e.name}</b></td><td>${fmt.date(e.event_date)}${e.event_date === r.today ? html` ${W.badge('today', 'acc')}` : ''}</td><td class="mono">${e.event_time_et || '—'}</td><td>${cell(e.previous_value, 'previous')}</td><td>${cell(e.forecast_value, 'forecast')}</td><td>${cell(e.actual_value, 'actual')}</td><td>${W.impBadge(e.importance)}</td><td><button class="btn sm" data-edit="${e.id}">Edit</button></td></tr>
      <tr id="ex-${e.id}" style="display:none"><td colspan="8"><div class="grid g3"><div><b>Why it matters</b><p>${e.explanation || html`<span class="mut">No explanation recorded.</span>`}</p>${e.explanation_is_generic ? html`<div class="hint">General description of this release type.</div>` : ''}</div><div><b>Potential NQ implications</b><p>${e.nq_note || html`<span class="mut">None recorded.</span>`}</p></div><div><b>Potential ES implications</b><p>${e.es_note || html`<span class="mut">None recorded.</span>`}</p></div></div>
      <div class="hint">Source: ${e.source ? (e.source_url ? W.link(e.source_url, e.source) : e.source) : 'manual entry'} · notes describe general relationships, not predictions.</div></td></tr>`)}</tbody></table></div>`)
      : W.empty('No events for this filter. Add events manually, import a CSV, or load the official FOMC schedule. ORBIT does not invent calendar data.'));
  }
  async function loadInd() {
    const r = await api.get('/api/calendar/indicators');
    mount($('#c-ind'), W.panel('Macro indicators', html`${!r.keyConfigured ? W.note('Add a free FRED API key in Settings → Economic data sources to load CPI, PCE, Fed funds, Treasury yields and employment series from the St. Louis Fed.', 'warn') : ''}
      ${W.table(['Indicator', 'Group', { label: 'Latest', num: true }, { label: 'Change', num: true }, 'As of'], r.indicators.map(i => [i.label, i.group, i.latest ? fmt.num(i.latest.value, 3) : W.unavailable(), i.change === null ? '—' : html`<span class="${fmt.cls(i.change)}">${fmt.signed(i.change, 3)}</span>`, i.latest ? i.latest.obs_date : '—']))}${W.src(r.source)}`, html`<button class="btn sm" id="ind-refresh">Refresh indicators</button>`));
    $('#ind-refresh').onclick = async (e) => { e.target.disabled = true; await guard(async () => { const x = await api.post('/api/calendar/indicators/refresh'); toast(x.failed ? `${x.failed} series failed: ${x.results.filter(y => !y.ok)[0].error}` : 'Indicators updated', x.failed ? 'err' : 'ok'); }); loadInd(); };
  }
  const form = (e = {}) => html`<div class="form-grid">${F.field('Event name', 'name', { value: e.name, required: true, wide: true, attrs: 'required' })}${F.field('Date', 'event_date', { type: 'date', value: e.event_date || today(), attrs: 'required' })}${F.field('Time (ET, HH:MM)', 'event_time_et', { value: e.event_time_et, placeholder: '08:30', attrs: 'pattern="\\d{1,2}:\\d{2}"' })}${F.field('Importance', 'importance', { type: 'select', value: e.importance || '', options: [['', 'Auto / none'], 'High', 'Medium', 'Low'] })}${F.field('Previous', 'previous_value', { value: e.previous_value })}${F.field('Forecast', 'forecast_value', { value: e.forecast_value })}${F.field('Actual', 'actual_value', { value: e.actual_value })}${F.field('Source', 'source', { value: e.source })}${F.field('Source URL', 'source_url', { value: e.source_url })}${F.field('Explanation (optional)', 'explanation', { type: 'textarea', value: e.explanation })}${F.field('NQ note', 'nq_note', { type: 'textarea', value: e.nq_note, rows: 2 })}${F.field('ES note', 'es_note', { type: 'textarea', value: e.es_note, rows: 2 })}</div>`;
  $('#c-add').onclick = async () => { if (await F.modal({ title: 'Add event', wide: true, body: form(), onSubmit: (d) => api.post('/api/calendar/events', d) })) { toast('Event added'); load(); } };
  $('#c-fomc').onclick = () => guard(async () => { const r = await api.post('/api/calendar/seed-fomc-2026'); toast(`${r.added} added, ${r.skipped} already present. ${r.note}`); load(); });
  $('#c-import').onclick = async () => { const f = await pickFile('.csv,text/csv'); if (!f) return; await guard(async () => { const r = await api.text('/api/calendar/import/csv', await readText(f)); toast(`${r.imported} imported, ${r.updated} updated, ${r.invalid.length} invalid${r.invalid.length ? ' — first: line ' + r.invalid[0].line + ': ' + r.invalid[0].errors.join(', ') : ''}`, r.invalid.length ? 'err' : 'ok'); load(); }); };
  delegate(view, 'click', '[data-range]', (e, b) => { st.range = b.dataset.range; drawRange(); load(); });
  delegate(view, 'click', '[data-imp]', (e, b) => { st.importance = b.dataset.imp; $$('[data-imp]').forEach(x => x.classList.toggle('on', x === b)); load(); });
  let tm; $('#c-q').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { st.q = e.target.value; load(); }, 250); };
  delegate(view, 'click', '[data-ex]', (e, tr) => { if (e.target.closest('button')) return; const x = $('#ex-' + tr.dataset.ex); x.style.display = x.style.display === 'none' ? 'table-row' : 'none'; });
  delegate(view, 'click', '[data-edit]', async (e, b) => {
    const r = await api.get('/api/calendar/events'); const ev = r.events.find(x => String(x.id) === b.dataset.edit);
    const res = await F.modal({ title: 'Edit event', wide: true, submit: 'Save', body: html`${form(ev)}<div class="row" style="margin-top:14px"><button type="button" class="btn danger sm" id="ev-del">Delete event</button></div>`,
      onSubmit: (d) => api.put('/api/calendar/events/' + ev.id, d),
      onOpen: (el, f, close) => { $('#ev-del', el).onclick = async () => { if (await F.confirm(`Delete “${ev.name}” on ${ev.event_date}?`, { danger: true, yes: 'Delete' })) { await guard(() => api.del('/api/calendar/events/' + ev.id)); close(true); } }; } });
    if (res) { load(); }
  });
  await Promise.all([load(), loadInd()]);
};
