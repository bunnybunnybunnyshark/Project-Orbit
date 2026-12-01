'use strict';
ORBIT.pages.library = async (view) => {
  const [cats, tags] = await Promise.all([api.get('/api/library/categories'), api.get('/api/library/tags')]);
  const st = { q: '', category: '', tag: '', from: '', to: '', bookmarked: '' };
  mount(view, html`${W.head('Research Library', 'Everything you save in one searchable, chronological place.', html`<button class="btn primary" id="l-add">+ New entry</button>`)}
    <div class="panel" style="margin-bottom:16px"><div class="form-grid">
      <label class="f"><span>Search</span><input id="l-q"></label>
      <label class="f"><span>Category</span><select id="l-cat"><option value="">All</option>${cats.map(c => html`<option>${c}</option>`)}</select></label>
      <label class="f"><span>Tag</span><select id="l-tag"><option value="">All</option>${tags.map(t => html`<option value="${t.tag}">${t.tag} (${t.count})</option>`)}</select></label>
      <label class="f"><span>From</span><input type="date" id="l-from"></label><label class="f"><span>To</span><input type="date" id="l-to"></label>
      <label class="f"><span>Bookmarks</span><select id="l-bm"><option value="">All</option><option value="1">Bookmarked only</option></select></label></div></div><div id="l-list" class="stack"></div>`);
  let items = [];
  async function load() {
    const r = await api.get('/api/library' + api.qs(st)); items = r.items;
    mount($('#l-list'), items.length ? items.map(i => html`<article class="card-item"><div class="row spread"><h4>${i.title}</h4><div class="row">${W.badge(i.category, 'vio')}<span class="hint">${fmt.local(i.created_at)}</span></div></div>
      ${i.body ? html`<div style="white-space:pre-wrap;color:#c4d1f0;margin:6px 0">${i.body}</div>` : ''}
      <div class="meta">${(i.tags || '').split(',').filter(t => t.trim()).map(t => W.badge('#' + t.trim()))}${i.source_url ? W.link(i.source_url, 'Source ↗') : ''}${i.linked_trade_id ? html`<a href="#/journal/trade/${i.linked_trade_id}">Linked trade${i.linked_trade_label ? ': ' + i.linked_trade_label : ''}</a>` : ''}${i.linked_event_label ? html`<a href="#/calendar">Event: ${i.linked_event_label}</a>` : ''}</div>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-bm="${i.id}">${i.bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button><button class="btn sm" data-edit="${i.id}">Edit</button><button class="btn sm" data-obs="${i.id}">Save to Obsidian</button><button class="btn sm danger" data-del="${i.id}">Delete</button></div></article>`)
      : W.empty('Nothing here yet. Save news articles from News Intelligence, or create entries for research, strategies and observations.'));
  }
  async function form(i = {}) {
    const [trades, events] = await Promise.all([api.get('/api/journal/trades'), api.get('/api/calendar/events')]);
    return html`<div class="form-grid">${F.field('Title', 'title', { value: i.title, attrs: 'required', wide: true })}${F.field('Category', 'category', { type: 'select', value: i.category || 'General Market', options: cats })}${F.field('Tags (comma-separated)', 'tags', { value: i.tags })}${F.field('Source URL', 'source_url', { value: i.source_url, wide: true })}
      ${F.field('Link to journal trade', 'linked_trade_id', { type: 'select', value: i.linked_trade_id || '', options: [['', '— none —'], ...trades.trades.slice(0, 200).map(t => [t.id, `${t.trade_date || 'undated'} ${t.instrument || ''} ${t.direction || ''} ${t.strategy || ''}`])] })}
      ${F.field('Link to economic event', 'linked_event_id', { type: 'select', value: i.linked_event_id || '', options: [['', '— none —'], ...events.events.slice(0, 300).map(e => [e.id, `${e.event_date} ${e.name}`])] })}${F.field('Notes', 'body', { type: 'textarea', value: i.body, rows: 8 })}</div>`;
  }
  $('#l-add').onclick = async () => { if (await F.modal({ title: 'New research entry', wide: true, body: await form(), onSubmit: (d) => api.post('/api/library', d) })) { toast('Saved'); ORBIT.refresh(); } };
  let tm; $('#l-q').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { st.q = e.target.value; load(); }, 250); };
  for (const [id, k] of [['l-cat', 'category'], ['l-tag', 'tag'], ['l-from', 'from'], ['l-to', 'to'], ['l-bm', 'bookmarked']]) $('#' + id).onchange = (e) => { st[k] = e.target.value; load(); };
  delegate(view, 'click', '[data-bm]', async (e, b) => { await guard(() => api.post(`/api/library/${b.dataset.bm}/bookmark`)); load(); });
  delegate(view, 'click', '[data-edit]', async (e, b) => { const i = items.find(x => x.id === b.dataset.edit); if (await F.modal({ title: 'Edit entry', wide: true, body: await form(i), onSubmit: (d) => api.put('/api/library/' + i.id, d) })) { toast('Updated'); load(); } });
  delegate(view, 'click', '[data-del]', async (e, b) => { if (await F.confirm('Delete this library entry?\n(A copy already synced to Obsidian is left in your vault.)', { danger: true, yes: 'Delete' })) { await guard(() => api.del('/api/library/' + b.dataset.del)); load(); } });
  delegate(view, 'click', '[data-obs]', async (e, b) => { try { const r = await api.post('/api/obsidian/save-item', { id: b.dataset.obs }); toast(r.conflicts.length ? 'Not written — a conflicting file exists. See Obsidian Integration.' : (r.created || r.updated) ? 'Saved to your Obsidian vault' : 'Already up to date in Obsidian', r.conflicts.length ? 'err' : 'ok'); } catch (er) { fail(er.status === 400 ? Object.assign(er, { message: er.message + ' — connect a vault in Obsidian Integration first.' }) : er); } });
  await load();
};
