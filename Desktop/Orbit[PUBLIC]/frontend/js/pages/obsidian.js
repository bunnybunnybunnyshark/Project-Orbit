'use strict';
ORBIT.pages.obsidian = async (view) => {
  const [s, dup] = await Promise.all([api.get('/api/obsidian/status'), api.get('/api/obsidian/duplicates').catch(() => ({ duplicates: [], scanned: 0 }))]);
  const log = await api.get('/api/obsidian/log?limit=60');
  const stBadge = (x) => W.badge(x, { synced: 'good', conflict: 'bad', 'vault-modified': 'warn', missing: 'warn' }[x] || '');
  mount(view, html`${W.head('Obsidian Integration', 'Optional. SQLite stays the source of truth; Obsidian is your readable notes layer. ORBIT never overwrites or deletes your vault files without explicit confirmation.', s.connected ? html`<button class="btn primary" id="o-sync">Sync now</button>` : '')}
    <div class="grid g2">
    ${W.panel('Vault connection', html`${s.connected ? html`<div class="stack"><div>${W.badge('connected', 'good')} <span class="mono">${s.vault}</span></div><div class="hint">ORBIT writes inside <b>${s.rootFolder ? s.rootFolder + '/' : '(vault root)'}</b> so your existing notes stay untouched.</div>
        ${W.table(['Check', 'Result'], s.connection.checks.map(c => [c.name, html`${c.pass ? W.badge('ok', 'good') : W.badge('no', 'bad')} <span class="hint">${c.detail || ''}</span>`]))}
        <div class="row"><button class="btn" id="o-test">Test connection</button><button class="btn" id="o-change">Change vault</button><button class="btn danger" id="o-disc">Disconnect</button></div></div>`
      : html`<div class="stack">${W.note('No vault connected. ORBIT works fully without one.')}<button class="btn primary" id="o-change">Select vault folder</button></div>`}`)}
    ${W.panel('Suggested structure', html`<div class="mono" style="line-height:1.7">${s.rootFolder || 'ORBIT VAULT'}/<br>${s.suggestedStructure.map(f => html`&nbsp;&nbsp;${f}/${f === 'Trade Journal' ? html` <span class="hint">YYYY/MM Month/…</span>` : ''}<br>`)}</div><div class="hint" style="margin-top:8px">Created on first sync. Trades become Markdown notes with YAML frontmatter (id, date, instrument, direction, session, result, entry, exit, strategy, points, tags).</div>`)}
    </div>
    ${s.connected ? html`<div class="sec-title">Sync status</div><div class="grid g4">${W.kpi('Tracked notes', s.items.length, s.lastSync ? 'last sync ' + fmt.local(s.lastSync) : 'never synced', '', true)}${W.kpi('In sync', s.counts.synced || 0, '', 'pos', true)}${W.kpi('Edited in vault', s.counts['vault-modified'] || 0, 'left untouched', 'warn', true)}${W.kpi('Conflicts', s.counts.conflict || 0, 'need a decision', s.counts.conflict ? 'neg' : '', true)}</div>
      <div style="margin-top:16px">${W.panel('Synced items', W.table(['Type', 'File', 'Status', 'Last sync', ''], s.items.map(i => [i.entity_type, html`<span class="mono" style="font-size:12px">${i.file_path}</span>`, stBadge(i.status), fmt.local(i.last_synced_at), ['conflict', 'vault-modified', 'missing'].includes(i.status) ? html`<button class="btn sm" data-keep="${i.entity_type}|${i.entity_id}">Keep vault version</button> <button class="btn sm danger" data-use="${i.entity_type}|${i.entity_id}">Use ORBIT version…</button>` : '']), { empty: 'Nothing synced yet — click “Sync now”.' }))}</div>
      <div class="grid g2" style="margin-top:16px">${W.panel('Duplicate detection', dup.duplicates.length ? html`${W.note(`${dup.duplicates.length} ORBIT id(s) appear in more than one file. ORBIT will not delete anything — review these manually.`, 'warn')}${dup.duplicates.map(d => html`<div class="card-item" style="margin-top:8px"><span class="mono hint">${d.id}</span>${W.list(d.files)}</div>`)}` : html`${W.note(`No duplicate ORBIT notes found (${dup.scanned} Markdown file(s) scanned).`, 'ok')}`, html`<button class="btn sm" id="o-dup">Re-scan</button>`)}
        ${W.panel('Backups in vault', html`<p style="margin-top:0" class="hint">Writes a JSON data backup (no screenshots) to <b>ORBIT Backups/</b> in your vault. Files replaced after a conflict decision are also copied there first.</p><button class="btn" id="o-bk">Write JSON backup to vault</button>`)}</div>` : ''}
    <div class="sec-title">Sync log</div>${W.panel('', W.table(['Time', 'Level', 'Message'], log.map(l => [fmt.local(l.ts), W.badge(l.level, { error: 'bad', conflict: 'bad', warn: 'warn' }[l.level] || ''), l.message]), { empty: 'No sync activity yet.' }))}`);

  const act = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
  act('o-sync', async (e) => { e.target.disabled = true; try { const r = await api.post('/api/obsidian/sync'); toast(`Sync done: ${r.created} created, ${r.updated} updated, ${r.conflicts.length} conflict(s), ${r.vaultModified.length} edited in vault${r.errors.length ? ', ' + r.errors.length + ' error(s)' : ''}`, r.conflicts.length || r.errors.length ? 'err' : 'ok'); } catch (er) { fail(er); } ORBIT.refresh(); });
  act('o-test', async () => { const r = await api.post('/api/obsidian/test', {}); toast(r.ok ? 'Connection OK' : 'Connection problem — see checks', r.ok ? 'ok' : 'err'); ORBIT.refresh(); });
  act('o-disc', async () => { if (await F.confirm('Disconnect the vault? ORBIT stops syncing. Files already in the vault are NOT deleted.', { yes: 'Disconnect' })) { await guard(() => api.post('/api/obsidian/disconnect'), 'Disconnected'); ORBIT.refresh(); } });
  act('o-dup', () => ORBIT.refresh());
  act('o-bk', () => guard(async () => { const r = await api.post('/api/obsidian/backup-to-vault'); toast('Backup written'); }));
  act('o-change', () => pickVault(s));
  delegate(view, 'click', '[data-keep]', async (e, b) => { const [type, id] = b.dataset.keep.split('|'); await guard(() => api.post('/api/obsidian/resolve', { type, id, action: 'keep-vault' }), 'Vault version kept'); ORBIT.refresh(); });
  delegate(view, 'click', '[data-use]', async (e, b) => { const [type, id] = b.dataset.use.split('|'); if (await F.confirm('Overwrite the vault note with ORBIT’s version?\n\nThe current vault file is copied to “ORBIT Backups” first, so nothing is lost.', { danger: true, yes: 'Overwrite vault note' })) { await guard(() => api.post('/api/obsidian/resolve', { type, id, action: 'use-orbit', confirm: true }), 'Vault note replaced (previous copy backed up)'); ORBIT.refresh(); } });
};

async function pickVault(s) {
  let current = s.vault || '';
  const res = await F.modal({ title: s.connected ? 'Change vault' : 'Select Obsidian vault', wide: true, submit: 'Connect', body: html`<div class="stack">
      ${F.field('Vault folder (absolute path)', 'path', { value: current, placeholder: '/Users/you/Documents/MyVault', attrs: 'required id="v-path"' })}
      ${F.field('Folder inside the vault for ORBIT notes (leave blank to use the vault root)', 'rootFolder', { value: s.rootFolder ?? 'ORBIT' })}
      <div class="row"><button type="button" class="btn sm" id="v-browse">Browse folders…</button><button type="button" class="btn sm" id="v-test">Test this path</button></div><div id="v-out"></div><div id="v-list"></div></div>`,
    onSubmit: (d) => api.post('/api/obsidian/connect', d),
    onOpen: (el) => {
      const input = $('#v-path', el);
      async function browse(p) { try { const r = await api.get('/api/obsidian/browse' + api.qs({ path: p })); input.value = r.path; mount($('#v-list', el), html`<div class="card-item" style="max-height:260px;overflow:auto"><div class="row spread"><b class="mono" style="font-size:12px">${r.path}</b>${r.isVault ? W.badge('Obsidian vault', 'good') : ''}</div>${r.parent ? html`<div><a href="#" data-p="${r.parent}">⬆ ..</a></div>` : ''}${r.entries.map(x => html`<div><a href="#" data-p="${x.path}">📁 ${x.name}</a> ${x.isVault ? W.badge('vault', 'good') : ''}</div>`)}</div>`); } catch (er) { fail(er); } }
      $('#v-browse', el).onclick = () => browse(input.value || '');
      delegate(el, 'click', '[data-p]', (e, a) => { e.preventDefault(); browse(a.dataset.p); });
      $('#v-test', el).onclick = async () => { try { const r = await api.post('/api/obsidian/test', { path: input.value }); mount($('#v-out', el), W.table(['Check', 'Result'], r.checks.map(c => [c.name, html`${c.pass ? W.badge('ok', 'good') : W.badge('no', 'bad')} <span class="hint">${c.detail || ''}</span>`]))); } catch (er) { fail(er); } };
    } });
  if (res) { toast('Vault connected'); ORBIT.refresh(); }
}
