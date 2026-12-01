'use strict';
const NAV = [
  ['dashboard', 'Dashboard', 'M3 12l9-8 9 8v8a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'],
  ['news', 'News Intelligence', 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5'],
  ['calendar', 'Economic Calendar', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'],
  ['historical', 'Historical Intelligence', 'M12 8v5l3 2M3 12a9 9 0 1 0 3-6.7M3 4v4h4'],
  ['sessions', 'Session Intelligence', 'M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3L5 5M19 5l-1.3 1.3M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10'],
  ['compare', 'NQ vs ES Research', 'M5 4v16M19 4v16M5 8h14M5 16h14'],
  ['journal', 'Trading Journal', 'M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6zM9 8h6M9 12h6M9 16h3'],
  ['library', 'Research Library', 'M4 4h5v16H4zM11 4h5v16h-5zM18 6l3 .8-3 12.7-3-.8'],
  ['obsidian', 'Obsidian Integration', 'M12 2l7 5v10l-7 5-7-5V7zM12 2v20M5 7l14 10M19 7L5 17'],
  ['settings', 'Settings', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 12a7 7 0 0 0-.1-1.3l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2.2-1.3L14 3h-4l-.4 2.4a7 7 0 0 0-2.2 1.3l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.6l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2.2 1.3L10 21h4l.4-2.4a7 7 0 0 0 2.2-1.3l2.3.9 2-3.4-2-1.5c.1-.4.1-.9.1-1.3'],
];

function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [path, query] = h.split('?'); const parts = path.split('/').filter(Boolean);
  return { page: parts[0] || 'dashboard', sub: parts.slice(1), query: Object.fromEntries(new URLSearchParams(query || '')) };
}
let renderToken = 0;
async function route() {
  const r = parseRoute(); const fn = ORBIT.pages[r.page];
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.page === r.page));
  $('#sidebar').classList.remove('open');
  const view = $('#view'); const token = ++renderToken;
  if (!fn) { mount(view, W.empty(`Unknown page "${r.page}".`, html`<a class="btn" href="#/dashboard">Go to Dashboard</a>`)); return; }
  mount(view, html`<div class="empty">Loading…</div>`);
  try { await fn(view, r, () => token === renderToken); window.scrollTo(0, 0); }
  catch (e) { if (token === renderToken) mount(view, html`${W.head('Something went wrong')}${W.note(e.message + (e.network ? '' : ' — the rest of ORBIT is unaffected.'), 'err')}<div style="margin-top:14px"><button class="btn" onclick="location.reload()">Reload</button></div>`); console.error(e); }
}
ORBIT.refresh = route;

function tickClock() {
  const now = new Date();
  const et = now.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour12: false });
  const abbr = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }).formatToParts(now).find(p => p.type === 'timeZoneName').value;
  $('#clock-et').textContent = et;
  let sub = `Eastern (${abbr})`;
  if (ORBIT.state.tz !== 'America/New_York') sub += ` · ${now.toLocaleTimeString('en-US', { timeZone: ORBIT.state.tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}`;
  $('#clock-sub').textContent = sub;
}
function applySettings(s) {
  ORBIT.state.settings = s; ORBIT.state.tz = s.timezone || 'America/New_York';
  document.documentElement.dataset.theme = s.theme || 'cyan';
  document.body.classList.toggle('compact', s.density === 'compact');
}
ORBIT.applySettings = applySettings;
ORBIT.loadSettings = async () => { const r = await api.get('/api/settings'); applySettings(r.settings); return r; };

async function loadNotifications() {
  try {
    const n = await api.get('/api/notifications'); const dot = $('#notif-dot');
    dot.style.display = n.unread ? 'grid' : 'none'; dot.textContent = n.unread;
    mount($('#notif-panel'), html`<div class="n row spread"><b>Notifications</b><span class="row"><button class="btn sm" id="n-read">Mark read</button><button class="btn sm" id="n-clear">Clear</button></span></div>
      ${n.items.length ? n.items.map(i => html`<div class="n">${i.message}<small>${i.computed ? 'from your calendar' : fmt.local(i.created_at)}</small></div>`) : html`<div class="n mut">Nothing to report.</div>`}`);
    $('#n-read').onclick = async () => { await api.post('/api/notifications/read-all'); loadNotifications(); };
    $('#n-clear').onclick = async () => { await api.del('/api/notifications'); loadNotifications(); };
  } catch { /* server unreachable; leave as-is */ }
}

function setupSearch() {
  const input = $('#search'), box = $('#search-results'); let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer); const q = input.value.trim();
    if (q.length < 2) { box.style.display = 'none'; return; }
    timer = setTimeout(async () => {
      try {
        const r = await api.get('/api/search?q=' + encodeURIComponent(q));
        mount(box, r.groups.length ? r.groups.map(g => html`<div class="grp">${g.name}</div>${g.rows.map(x => html`<a href="${g.route}">${x.title}${x.sub ? html`<small>${x.sub}</small>` : ''}</a>`)}`) : html`<div class="grp">No matches for “${q}”</div>`);
        box.style.display = 'block';
      } catch (e) { fail(e); }
    }, 220);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#search-wrap')) box.style.display = 'none'; if (!e.target.closest('#notif-panel') && !e.target.closest('#notif-btn')) $('#notif-panel').style.display = 'none'; });
  box.addEventListener('click', () => { box.style.display = 'none'; input.value = ''; });
}

async function boot() {
  mount($('#nav'), NAV.map(([id, label, d]) => html`<a href="#/${id}" data-page="${id}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg><span>${label}</span></a>`));
  $('#menu-btn').onclick = () => $('#sidebar').classList.toggle('open');
  $('#notif-btn').onclick = () => { const p = $('#notif-panel'); p.style.display = p.style.display === 'block' ? 'none' : 'block'; };
  setupSearch(); tickClock(); setInterval(tickClock, 1000);
  try { await ORBIT.loadSettings(); } catch (e) { console.warn(e); }
  try { const i = await api.get('/api/settings/info'); $('#ver').textContent = 'v' + i.app.version; } catch { /* ignore */ }
  window.addEventListener('hashchange', route);
  await route(); loadNotifications(); setInterval(loadNotifications, 120000);
  setTimeout(() => $('#loader').classList.add('done'), 650);
}
boot();
