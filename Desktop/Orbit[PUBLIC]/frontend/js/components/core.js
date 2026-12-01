'use strict';
// Core helpers: safe HTML templating (auto-escaping), API client, formatting.
const ORBIT = window.ORBIT = { pages: {}, state: { tz: 'America/New_York', settings: {} } };

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(String(s ?? ''));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function render(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}
// Tagged template: every interpolated value is escaped unless wrapped with raw() or produced by html``.
function html(strings, ...vals) { let out = strings[0]; vals.forEach((v, i) => { out += render(v) + strings[i + 1]; }); return new Raw(out); }
function mount(el, content) { el.innerHTML = render(content); }
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function delegate(root, type, selector, fn) {
  root.addEventListener(type, (e) => { const t = e.target.closest(selector); if (t && root.contains(t)) fn(e, t); });
}

const api = {
  async req(method, url, body, opts = {}) {
    const headers = { 'X-ORBIT': '1', ...(opts.headers || {}) };
    let payload;
    if (body !== undefined) {
      if (opts.raw) payload = body;
      else if (typeof body === 'string') { payload = body; headers['Content-Type'] = opts.type || 'text/csv'; }
      else { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    }
    let res;
    try { res = await fetch(url, { method, headers, body: payload }); }
    catch (e) { throw Object.assign(new Error('Cannot reach the ORBIT server. Is it still running?'), { network: true }); }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json().catch(() => ({})) : await res.text();
    if (!res.ok) { const err = new Error((data && data.error) || `Request failed (${res.status})`); err.details = data && data.details; err.status = res.status; err.data = data; throw err; }
    return data;
  },
  get: (u) => api.req('GET', u), post: (u, b) => api.req('POST', u, b ?? {}), put: (u, b) => api.req('PUT', u, b),
  del: (u) => api.req('DELETE', u), text: (u, t) => api.req('POST', u, t, { type: 'text/csv' }),
  upload: (u, file) => api.req('POST', u, file, { raw: true, headers: { 'Content-Type': file.type, 'X-Filename': encodeURIComponent(file.name) } }),
  qs: (o) => { const p = new URLSearchParams(); Object.entries(o || {}).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) p.set(k, v); }); const s = p.toString(); return s ? '?' + s : ''; },
};

// ---- formatting ----
const fmt = {
  num: (v, dp = 2) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dp })),
  signed: (v, dp = 2) => (v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + fmt.num(v, dp)),
  pct: (v, dp = 1) => (v === null || v === undefined ? '—' : fmt.num(v, dp) + '%'),
  money: (v) => (v === null || v === undefined ? '—' : (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 })),
  cls: (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : ''),
  dur: (m) => { if (m === null || m === undefined) return '—'; m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; },
  dt: (iso, opts = {}) => {
    if (!iso) return 'date unavailable';
    const d = new Date(iso); if (isNaN(d)) return 'date unavailable';
    return d.toLocaleString('en-US', { timeZone: ORBIT.state.tz, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', ...opts });
  },
  date: (s) => { if (!s) return '—'; const d = new Date(s + 'T12:00:00'); return isNaN(d) ? s : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); },
  bytes: (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'),
  local: (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-US', { timeZone: ORBIT.state.tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'),
};

function toast(msg, kind = 'ok') {
  const el = document.createElement('div'); el.className = `toast ${kind}`; el.textContent = msg;
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), kind === 'err' ? 7000 : 3500);
}
function fail(e) { toast(e.message + (e.details ? ' — ' + e.details.join('; ') : ''), 'err'); }
async function guard(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { fail(e); return undefined; } }
function download(url) { const a = document.createElement('a'); a.href = url; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }
function pickFile(accept) { return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept || ''; i.onchange = () => res(i.files[0] || null); i.click(); }); }
const readText = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read file')); r.readAsText(file); });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
