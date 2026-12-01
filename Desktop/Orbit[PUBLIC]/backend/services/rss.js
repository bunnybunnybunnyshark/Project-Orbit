'use strict';
const { categorize, FRAMEWORK } = require('./newsFramework');
const UA = 'ORBIT/1.0 (local market research tool; contact: local-user)';
const MIN_REFETCH_MS = 60 * 1000;

const BUILTIN_SOURCES = [
  { name: 'Federal Reserve — All Press Releases', publisher: 'Federal Reserve Board', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
  { name: 'Federal Reserve — Monetary Policy', publisher: 'Federal Reserve Board', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml' },
  { name: 'Federal Reserve — Speeches & Testimony', publisher: 'Federal Reserve Board', url: 'https://www.federalreserve.gov/feeds/speeches_and_testimony.xml' },
  { name: 'BLS — Latest Numbers', publisher: 'U.S. Bureau of Labor Statistics', url: 'https://www.bls.gov/feed/bls_latest.rss' },
];

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
function decode(s) {
  return String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
function clean(s) {
  let t = String(s || '');
  t = t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  t = decode(t).replace(/<[^>]+>/g, ' ');
  return decode(t).replace(/\s+/g, ' ').trim();
}
function tag(block, name) {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? m[1] : null;
}
function parseDate(s) {
  if (!s) return null;
  const d = new Date(clean(s));
  return isNaN(d) ? null : d.toISOString();
}
function parseFeed(xml) {
  const items = [];
  const rssItems = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const b of rssItems) {
    let link = clean(tag(b, 'link') || '');
    if (!link) { const g = clean(tag(b, 'guid') || ''); if (/^https?:/.test(g)) link = g; }
    const title = clean(tag(b, 'title') || '');
    if (!title || !/^https?:\/\//i.test(link)) continue;
    items.push({ title, url: link, summary: clean(tag(b, 'description') || tag(b, 'content:encoded') || '').slice(0, 600) || null, published_at: parseDate(tag(b, 'pubDate') || tag(b, 'dc:date')) });
  }
  if (!items.length) {
    for (const b of xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || []) {
      const lm = /<link[^>]*?href="([^"]+)"/i.exec(b);
      const title = clean(tag(b, 'title') || '');
      if (!title || !lm) continue;
      items.push({ title, url: decode(lm[1]), summary: clean(tag(b, 'summary') || tag(b, 'content') || '').slice(0, 600) || null, published_at: parseDate(tag(b, 'updated') || tag(b, 'published')) });
    }
  }
  return items;
}

async function fetchText(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml, */*' }, signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    return await res.text();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Timed out after 15s');
    throw new Error(e.cause?.code ? `${e.message} (${e.cause.code})` : e.message);
  } finally { clearTimeout(t); }
}

function seedSources(db) {
  const ins = db.prepare('INSERT OR IGNORE INTO news_sources(name, url, publisher, enabled, is_builtin) VALUES (?,?,?,1,1)');
  for (const s of BUILTIN_SOURCES) ins.run(s.name, s.url, s.publisher);
}

async function refreshSource(db, source, { force = false, fetcher = fetchText } = {}) {
  if (!force && source.last_fetched_at && Date.now() - new Date(source.last_fetched_at + 'Z').getTime() < MIN_REFETCH_MS) {
    return { id: source.id, name: source.name, skipped: 'rate-limit: fetched less than 60s ago' };
  }
  const upd = db.prepare('UPDATE news_sources SET last_status=?, last_error=?, last_fetched_at=datetime(\'now\'), last_item_count=? WHERE id=?');
  try {
    const xml = await fetcher(source.url);
    const items = parseFeed(xml);
    if (!items.length) throw new Error('Feed was reachable but contained no readable items');
    const ins = db.prepare(`INSERT OR IGNORE INTO news_articles(url,title,publisher,source_id,published_at,summary,category,nq_relevance,es_relevance)
      VALUES (?,?,?,?,?,?,?,?,?)`);
    let added = 0;
    db.transaction(() => {
      for (const it of items) {
        const cat = categorize(it.title, it.summary || '');
        const fw = FRAMEWORK[cat];
        added += ins.run(it.url, it.title, source.publisher || source.name, source.id, it.published_at, it.summary, cat, fw.nq, fw.es).changes;
      }
    })();
    upd.run('ok', null, items.length, source.id);
    return { id: source.id, name: source.name, status: 'ok', items: items.length, added };
  } catch (e) {
    upd.run('error', e.message, null, source.id);
    return { id: source.id, name: source.name, status: 'error', error: e.message };
  }
}
module.exports = { parseFeed, refreshSource, seedSources, fetchText, BUILTIN_SOURCES, clean };
