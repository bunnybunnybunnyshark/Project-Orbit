'use strict';
// Form fields, modal dialogs and confirm dialogs.
const F = window.F = {
  field(label, name, o = {}) {
    const { type = 'text', value = '', options, optional = true, wide = false, placeholder = '', attrs = '', rows = 3 } = o;
    const lab = html`<span>${label}${optional && !o.required ? '' : ''}${o.required ? html` <em>(required)</em>` : ''}</span>`;
    let input;
    if (type === 'select') input = html`<select name="${name}" ${raw(attrs)}>${options.map(op => { const [v, t] = Array.isArray(op) ? op : [op, op]; return html`<option value="${v}" ${raw(String(value) === String(v) ? 'selected' : '')}>${t || '—'}</option>`; })}</select>`;
    else if (type === 'textarea') input = html`<textarea name="${name}" rows="${rows}" placeholder="${placeholder}" ${raw(attrs)}>${value ?? ''}</textarea>`;
    else input = html`<input type="${type}" name="${name}" value="${value ?? ''}" placeholder="${placeholder}" ${raw(attrs)}>`;
    return html`<label class="f ${wide || type === 'textarea' ? 'wide' : ''}">${lab}${input}</label>`;
  },
  read(form) {
    const o = {}; new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v : ''; });
    $$('input[type=checkbox]', form).forEach(c => { o[c.name] = c.checked; });
    return o;
  },
  modal({ title, body, wide = false, submit = 'Save', cancel = 'Cancel', onSubmit, onOpen, hideFooter = false }) {
    return new Promise(resolve => {
      const root = $('#modal-root'); root.style.display = 'flex';
      const el = document.createElement('div'); el.className = 'modal' + (wide ? ' wide' : '');
      el.innerHTML = render(html`<header><h3>${title}</h3><button class="btn sm" data-close>✕</button></header><form class="body">${body}</form>${hideFooter ? '' : html`<footer><button class="btn" data-close type="button">${cancel}</button><button class="btn primary" data-submit type="button">${submit}</button></footer>`}`);
      root.innerHTML = ''; root.appendChild(el);
      const close = (v) => { root.style.display = 'none'; root.innerHTML = ''; document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') close(null); };
      document.addEventListener('keydown', onKey);
      $$('[data-close]', el).forEach(b => b.addEventListener('click', () => close(null)));
      root.onmousedown = (e) => { if (e.target === root) close(null); };
      const form = $('form', el); form.addEventListener('submit', e => e.preventDefault());
      const sub = $('[data-submit]', el);
      if (sub) sub.addEventListener('click', async () => {
        if (!form.reportValidity()) return;
        sub.disabled = true;
        try { const r = onSubmit ? await onSubmit(F.read(form), form) : F.read(form); if (r !== false) close(r === undefined ? true : r); } catch (e) { fail(e); }
        sub.disabled = false;
      });
      if (onOpen) onOpen(el, form, close);
    });
  },
  close() { const r = $('#modal-root'); r.style.display = 'none'; r.innerHTML = ''; },
  confirm(message, { title = 'Please confirm', danger = false, yes = 'Confirm' } = {}) {
    return new Promise(resolve => {
      const root = $('#modal-root'); root.style.display = 'flex';
      root.innerHTML = render(html`<div class="modal"><header><h3>${title}</h3></header><div class="body"><p style="margin:0;white-space:pre-line">${message}</p></div><footer><button class="btn" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${yes}</button></footer></div>`);
      const done = (v) => { root.style.display = 'none'; root.innerHTML = ''; resolve(v); };
      $('[data-no]', root).onclick = () => done(false); $('[data-yes]', root).onclick = () => done(true);
      root.onmousedown = (e) => { if (e.target === root) done(false); };
    });
  },
  image(url) { F.modal({ title: 'Screenshot', wide: true, hideFooter: true, body: html`<img class="lightbox" src="${url}" alt="Trade screenshot">` }); },
};
