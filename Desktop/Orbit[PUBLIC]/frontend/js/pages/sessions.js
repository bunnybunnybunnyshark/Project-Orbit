'use strict';
ORBIT.pages.sessions = async (view) => {
  const st = { from: '', to: '' };
  const SESS = ['Asian', 'London', 'NY AM', 'NY PM'];
  mount(view, html`${W.head('Session Intelligence', 'Eastern Time reference windows with daylight saving applied automatically. Statistics appear only when you have imported intraday data.', html`<button class="btn" id="s-edit">Edit session windows</button>`)}
    <div class="panel" style="margin-bottom:16px"><div class="form-grid"><label class="f"><span>Stats from</span><input type="date" id="s-from"></label><label class="f"><span>Stats to</span><input type="date" id="s-to"></label></div></div><div id="s-body"></div>`);
  let data;
  async function load() {
    data = await api.get('/api/sessions' + api.qs(st));
    const statRows = (sym) => { const s = data.stats[sym]; return s.available ? s.sessions.map(x => [x.name, fmt.num(x.sessionsObserved, 0), fmt.num(x.avgRangePoints), fmt.pct(x.avgRangePct, 3), fmt.num(x.avgAbsMovePoints), html`<span class="${fmt.cls(x.avgNetMovePoints)}">${fmt.signed(x.avgNetMovePoints)}</span>`, `${x.upSessions} / ${x.downSessions}`]) : null; };
    const hdr = ['Session', { label: 'Sessions (n)', num: true }, { label: 'Avg range (pts)', num: true }, { label: 'Avg range %', num: true }, { label: 'Avg |move|', num: true }, { label: 'Avg net move', num: true }, { label: 'Up / Down', num: true }];
    const statPanel = (sym) => W.panel(`${sym} historical session statistics`, statRows(sym) ? html`${W.table(hdr, statRows(sym))}${W.src('your imported intraday data; sessions with under half the usual bar coverage are excluded')}` : html`${W.note(data.stats[sym].reason + ' Import intraday data in Historical Intelligence → Market data.', 'warn')}`);
    mount($('#s-body'), html`
      <div class="grid g4">${data.sessions.map(s => W.panel(s.name, html`<div class="kpi"><div class="v" style="font-size:20px">${s.start} → ${s.end}</div><div class="s">ET · duration ${s.durationLabel}</div></div><div style="margin-top:8px">${s.active ? W.badge('active now', 'acc') : W.badge('closed')}</div>`))}</div>
      <div class="hint" style="margin:10px 0">Now: ${data.nowET.date} ${data.nowET.time} ${data.nowET.zone}. ${data.timezoneNote}</div>
      <div class="grid g2">${statPanel('NQ')}${statPanel('ES')}</div>
      <div class="sec-title">Your journal by session</div>
      ${W.panel('Journal results (actual trades)', W.table(['Session', { label: 'Trades', num: true }, { label: 'Classified (n)', num: true }, { label: 'Win rate', num: true }, { label: 'Total pts', num: true }, { label: 'Avg pts', num: true }], data.journal.map(j => [j.session, j.total, j.classified, j.winRate === null ? '—' : fmt.pct(j.winRate), j.totalPoints === null ? '—' : html`<span class="${fmt.cls(j.totalPoints)}">${fmt.signed(j.totalPoints)}</span>`, fmt.signed(j.avgPoints)]), { empty: 'No journal trades with a session recorded yet.' }))}
      <div class="sec-title">Session research notes</div>
      <div class="grid g12"><div>${W.panel('Add observation', html`<form id="sn-form" class="stack">${F.field('Session', 'session', { type: 'select', options: SESS })}${F.field('Instrument', 'instrument', { type: 'select', options: [['', 'Both / general'], 'NQ', 'ES'] })}${F.field('Observation', 'note', { type: 'textarea', attrs: 'required' })}<button class="btn primary" type="submit">Save observation</button></form>`)}</div>
      <div>${W.panel('Saved observations', data.notes.length ? html`<div class="stack">${data.notes.map(n => html`<div class="card-item"><div class="row spread"><span>${W.badge(n.session, 'vio')} ${n.instrument ? W.badge(n.instrument, 'acc') : ''} <span class="hint">${fmt.local(n.created_at)}</span></span><button class="btn sm danger" data-dn="${n.id}">Delete</button></div><div style="margin-top:6px">${n.note}</div></div>`)}</div>` : W.empty('No observations saved yet.'))}</div></div>`);
    $('#sn-form').onsubmit = async (e) => { e.preventDefault(); await guard(() => api.post('/api/sessions/notes', F.read(e.target)), 'Observation saved'); load(); };
  }
  $('#s-from').onchange = (e) => { st.from = e.target.value; load(); }; $('#s-to').onchange = (e) => { st.to = e.target.value; load(); };
  delegate(view, 'click', '[data-dn]', async (e, b) => { if (await F.confirm('Delete this observation?', { danger: true, yes: 'Delete' })) { await guard(() => api.del('/api/sessions/notes/' + b.dataset.dn)); load(); } });
  $('#s-edit').onclick = async () => {
    const w = Object.fromEntries(data.sessions.map(s => [s.name, { start: s.start, end: s.end }]));
    const res = await F.modal({ title: 'Session windows (Eastern Time)', submit: 'Save windows', body: html`<div class="note" style="margin-bottom:12px">Times are Eastern wall-clock; sessions that cross midnight (e.g. Asian) are supported. These windows drive statistics and journal session options.</div><div class="form-grid">${SESS.map(n => html`${F.field(n + ' start', n + '|start', { type: 'time', value: w[n].start })}${F.field(n + ' end', n + '|end', { type: 'time', value: w[n].end })}`)}</div><div class="row" style="margin-top:12px"><button type="button" class="btn sm" id="s-reset">Reset to defaults</button></div>`,
      onSubmit: (d) => api.put('/api/sessions/windows', Object.fromEntries(SESS.map(n => [n, { start: d[n + '|start'], end: d[n + '|end'] }]))),
      onOpen: (el, f, close) => { $('#s-reset', el).onclick = async () => { await guard(() => api.post('/api/sessions/windows/reset'), 'Defaults restored'); close(true); }; } });
    if (res) load();
  };
  await load();
};
