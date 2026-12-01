'use strict';
ORBIT.pages.news = async (view) => {
  const st = { q: '', category: '', from: '', to: '', bookmarked: false };
  const cats = await api.get('/api/news/categories');
  mount(view, html`
    ${W.head('News Intelligence', 'Official and reputable sources. Nothing is fabricated; unreachable sources are shown as such.', html`<button class="btn" id="n-sources">Sources</button><button class="btn primary" id="n-refresh">Refresh news</button>`)}
    <div class="panel" style="margin-bottom:16px"><div class="form-grid">
      <label class="f"><span>Search</span><input id="n-q" placeholder="Headline, summary, publisher"></label>
      <label class="f"><span>Category</span><select id="n-cat"><option value="">All categories</option>${cats.map(c => html`<option>${c}</option>`)}</select></label>
      <label class="f"><span>From</span><input type="date" id="n-from"></label><label class="f"><span>To</span><input type="date" id="n-to"></label>
      <label class="f"><span>Bookmarks</span><select id="n-bm"><option value="">All articles</option><option value="1">Bookmarked only</option></select></label>
    </div></div>
    <div id="n-status" class="row" style="margin-bottom:14px"></div><div id="n-list" class="stack"></div>`);

  async function loadStatus() {
    const src = await api.get('/api/news/sources');
    mount($('#n-status'), src.map(s => html`<span class="src-pill ${s.last_status || ''}" title="${s.last_error || ''}">${s.enabled ? '' : '⏸ '}${s.name}: ${s.last_status === 'ok' ? `ok · ${s.last_item_count} items · ${fmt.local(s.last_fetched_at)}` : s.last_status === 'error' ? `unavailable — ${s.last_error}` : 'not fetched yet'}</span>`));
  }
  async function load() {
    const r = await api.get('/api/news/articles' + api.qs({ q: st.q, category: st.category, from: st.from, to: st.to, bookmarked: st.bookmarked ? 1 : '' }));
    mount($('#n-list'), r.articles.length ? r.articles.map(a => html`<article class="card-item" data-id="${a.id}">
      <h4>${W.link(a.url, a.title)}</h4>
      <div class="meta"><span>${a.publisher || 'Unknown publisher'}</span><span>${fmt.dt(a.published_at)}</span>${W.badge(a.category, 'vio')}${W.relBadge(a.nq_relevance, 'NQ')}${W.relBadge(a.es_relevance, 'ES')}</div>
      <p style="margin:8px 0 0;color:#c4d1f0">${a.summary || 'No summary provided by the source.'}</p>
      <details class="more"><summary>Why it matters · implications · historical context</summary>
        <div class="tag legend-tag">${a.framework.label}</div>
        <div><b>Why it matters:</b> ${a.framework.whyItMatters}</div><div style="margin-top:6px"><b>Potential implications:</b> ${a.framework.implications}</div>
        <div style="margin-top:6px"><b>Historical context:</b> ${a.historical_context.available ? html`<ul class="plain">${a.historical_context.records.map(h => html`<li>${h.event_name} (${h.event_date}) — NQ: ${h.nq_reaction || 'n/r'}; ES: ${h.es_reaction || 'n/r'}</li>`)}</ul>` : html`<span class="mut">${a.historical_context.note}</span>`}</div>
        <div class="hint" style="margin-top:8px">Relevance ratings are general category heuristics, not predictions.</div></details>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-bm="${a.id}">${a.bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button><button class="btn sm" data-save="${a.id}">Save to Research Library</button>${W.link(a.url, html`<span class="btn sm">Read original ↗</span>`)}</div>
    </article>`) : W.empty(r.count === 0 ? 'No articles match. If you have not fetched news yet, click “Refresh news”. If sources show as unavailable above, check your internet connection or the source URL in Sources.' : ''));
  }
  const reload = () => Promise.all([load(), loadStatus()]);
  let t; $('#n-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value; load(); }, 250); };
  $('#n-cat').onchange = (e) => { st.category = e.target.value; load(); }; $('#n-from').onchange = (e) => { st.from = e.target.value; load(); };
  $('#n-to').onchange = (e) => { st.to = e.target.value; load(); }; $('#n-bm').onchange = (e) => { st.bookmarked = !!e.target.value; load(); };
  $('#n-refresh').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Refreshing…';
    await guard(async () => { const r = await api.post('/api/news/refresh?force=1'); const added = r.results.reduce((n, x) => n + (x.added || 0), 0); toast(r.errors ? `${added} new item(s). ${r.errors} source(s) failed — see status below.` : `${added} new item(s) from ${r.results.length} source(s).`, r.errors ? 'err' : 'ok'); });
    e.target.disabled = false; e.target.textContent = 'Refresh news'; reload();
  };
  $('#n-sources').onclick = () => manageSources(reload);
  delegate($('#n-list'), 'click', '[data-bm]', async (e, b) => { await guard(() => api.post(`/api/news/articles/${b.dataset.bm}/bookmark`)); load(); });
  delegate($('#n-list'), 'click', '[data-save]', async (e, b) => { try { await api.post(`/api/news/articles/${b.dataset.save}/save-to-library`); toast('Saved to Research Library'); } catch (er) { er.status === 409 ? toast('Already in your Research Library') : fail(er); } });
  await reload();
};

async function manageSources(done) {
  const src = await api.get('/api/news/sources');
  F.modal({ title: 'News sources', wide: true, hideFooter: true, body: html`
    ${W.note('Defaults are official Federal Reserve and BLS RSS feeds. BEA and Treasury both publish RSS feeds — find the feed link on their news pages and add it below. Reuters does not offer a public RSS feed; add a licensed/permitted feed URL if you have one. ORBIT never bypasses paywalls.')}
    <div style="margin:12px 0">${W.table(['Source', 'Status', 'Enabled', ''], src.map(s => [html`<b>${s.name}</b><div class="hint">${s.url}</div>`, s.last_status === 'ok' ? W.badge('ok · ' + s.last_item_count + ' items', 'good') : s.last_status === 'error' ? html`${W.badge('error', 'bad')}<div class="hint">${s.last_error}</div>` : W.badge('not fetched'), html`<input type="checkbox" data-en="${s.id}" ${raw(s.enabled ? 'checked' : '')}>`, s.is_builtin ? html`<span class="hint">built-in</span>` : html`<button class="btn sm danger" data-del="${s.id}">Remove</button>`]))}</div>
    <div class="sec-title">Add a feed</div>
    <form id="add-src" class="form-grid"><label class="f"><span>Name</span><input name="name" required></label><label class="f wide"><span>RSS/Atom URL (https)</span><input name="url" type="url" required></label><label class="f"><span>Publisher label</span><input name="publisher"></label><div class="row" style="align-items:flex-end"><button class="btn primary" type="submit">Add &amp; test</button></div></form>` ,
    onOpen: (el, form, close) => {
      delegate(el, 'change', '[data-en]', async (e, c) => { await guard(() => api.req('PATCH', `/api/news/sources/${c.dataset.en}`, { enabled: c.checked })); });
      delegate(el, 'click', '[data-del]', async (e, b) => { if (await F.confirm('Remove this feed? Articles already fetched stay in ORBIT.', { danger: true, yes: 'Remove' })) { await guard(() => api.del('/api/news/sources/' + b.dataset.del)); close(); done(); } });
      $('#add-src', el).onsubmit = async (e) => { e.preventDefault(); const d = F.read(e.target); try { const r = await api.post('/api/news/sources', d); toast(r.test.status === 'ok' ? `Added — ${r.test.items} items found` : `Added, but the test fetch failed: ${r.test.error}`, r.test.status === 'ok' ? 'ok' : 'err'); close(); done(); } catch (er) { fail(er); } };
    } });
}
