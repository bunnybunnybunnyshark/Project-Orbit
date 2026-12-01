'use strict';
// Minimal RFC-4180 CSV parser/serializer (quotes, escaped quotes, CRLF, BOM).
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [], field = '', inQ = false, i = 0;
  while (i < text.length) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQ = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (inQ) throw new Error('Malformed CSV: unterminated quoted field');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}

function parseCSVObjects(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map(h => h.trim());
  const records = rows.slice(1).map((r, idx) => {
    const o = { __line: idx + 2 };
    headers.forEach((h, k) => { o[h] = r[k] === undefined ? '' : r[k]; });
    return o;
  });
  return { headers, records };
}

function esc(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Neutralise spreadsheet formula injection for text cells starting with = + @ (leave negative numbers alone).
  if (/^[=+@]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCSV(headers, rows) {
  const out = [headers.map(esc).join(',')];
  for (const r of rows) out.push(headers.map(h => esc(r[h])).join(','));
  return out.join('\r\n') + '\r\n';
}
module.exports = { parseCSV, parseCSVObjects, toCSV };
