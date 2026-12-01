'use strict';
// Reusable presentational components. All return html`` values (already escaped).
const W = window.W = {
  head: (title, sub, actions) => html`<div class="page-head"><div><h1>${title}</h1>${sub ? html`<p>${sub}</p>` : ''}</div><div class="row">${actions || ''}</div></div>`,
  panel: (title, body, actions, cls = '') => html`<section class="panel ${cls}">${title || actions ? html`<div class="ph"><h3>${title}</h3><div class="row">${actions || ''}</div></div>` : ''}${body}</section>`,
  kpi: (label, value, sub, cls = '', small = false) => html`<div class="panel kpi ${small ? 'sm' : ''}"><div class="l">${label}</div><div class="v ${cls}">${value}</div>${sub ? html`<div class="s">${sub}</div>` : ''}</div>`,
  badge: (text, kind = '') => html`<span class="badge ${kind ? 'b-' + kind : ''}">${text}</span>`,
  relBadge: (lvl, label) => html`<span class="badge ${lvl === 'High' ? 'b-acc' : lvl === 'Medium' ? 'b-vio' : ''}">${label} ${lvl || 'n/a'}</span>`,
  impBadge: (i) => (i ? html`<span class="badge ${i === 'High' ? 'b-bad' : i === 'Medium' ? 'b-warn' : ''}">${i}</span>` : html`<span class="mut">—</span>`),
  resultBadge: (r) => (r ? html`<span class="badge ${r === 'Win' ? 'b-good' : r === 'Loss' ? 'b-bad' : 'b-warn'}">${r}</span>` : html`<span class="badge">Unclassified</span>`),
  bar: (pct) => html`<div class="bar"><i style="width:${Math.max(0, Math.min(100, Number(pct) || 0))}%"></i></div>`,
  empty: (msg, action) => html`<div class="empty">${msg}${action ? html`<div style="margin-top:12px">${action}</div>` : ''}</div>`,
  note: (msg, kind = '') => html`<div class="note ${kind}">${msg}</div>`,
  unavailable: (reason) => html`<span class="mut">Unavailable</span>${reason ? html` <span class="hint">— ${reason}</span>` : ''}`,
  table(headers, rows, opts = {}) {
    if (!rows.length) return W.empty(opts.empty || 'No data.');
    return html`<div class="tbl-wrap"><table><thead><tr>${headers.map(h => typeof h === 'string' ? html`<th>${h}</th>` : html`<th class="${h.num ? 'num' : ''} ${h.sort ? 'sortable' : ''}" ${raw(h.sort ? `data-sort="${esc(h.sort)}"` : '')}>${h.label}${h.mark || ''}</th>`)}</tr></thead>
      <tbody>${rows.map(r => html`<tr ${raw(r.attrs || '')} class="${r.cls || ''}">${(r.cells || r).map((c, i) => { const n = typeof headers[i] === 'object' && headers[i].num; return html`<td class="${n ? 'num' : ''}">${c}</td>`; })}</tr>`)}</tbody></table></div>`;
  },
  tabs: (items, active) => html`<div class="tabs">${items.map(([id, label, href]) => html`<a href="${href}" class="${id === active ? 'on' : ''}">${label}</a>`)}</div>`,
  chips: (items, active, attr) => html`<div class="chips">${items.map(([id, label]) => html`<button class="chip ${id === active ? 'on' : ''}" ${raw(`data-${attr}="${esc(id)}"`)}>${label}</button>`)}</div>`,
  link: (url, text) => (/^https?:\/\//i.test(url || '') ? html`<a href="${url}" target="_blank" rel="noopener noreferrer">${text || url}</a>` : html`${text || ''}`),
  list: (items, emptyText) => (items && items.length ? html`<ul class="plain">${items.map(i => html`<li>${i}</li>`)}</ul>` : html`<div class="mut">${emptyText || 'None'}</div>`),
  src: (text) => html`<div class="hint" style="margin-top:8px">Source: ${text}</div>`,
};
