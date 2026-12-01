'use strict';
const { DEFAULT_SESSIONS } = require('../utils/sessions');

const DEFAULTS = {
  timezone: 'America/New_York',
  theme: 'cyan',
  density: 'comfortable',
  sessions: JSON.stringify(DEFAULT_SESSIONS),
  obsidian_path: '',
  obsidian_root_folder: 'ORBIT',
  obsidian_auto_sync: 'false',
  fred_api_key: '',
  news_auto_refresh: 'false',
  news_refresh_minutes: '30',
  calendar_auto_refresh: 'false',
  csv_default_timezone: 'America/New_York',
  csv_duplicate_policy: 'skip',
};
const SECRET = new Set(['fred_api_key']);

function make(db) {
  const getStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
  const setStmt = db.prepare(`INSERT INTO settings(key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`);
  const get = (k) => { const r = getStmt.get(k); return r ? r.value : (DEFAULTS[k] ?? null); };
  const set = (k, v) => { setStmt.run(k, v === null || v === undefined ? '' : String(v)); };
  const sessions = () => { try { return { ...DEFAULT_SESSIONS, ...JSON.parse(get('sessions')) }; } catch { return { ...DEFAULT_SESSIONS }; } };
  const all = ({ reveal = false } = {}) => {
    const o = { ...DEFAULTS };
    for (const r of db.prepare('SELECT key, value FROM settings').all()) o[r.key] = r.value;
    if (!reveal) for (const k of SECRET) { o[`${k}_set`] = !!o[k]; o[k] = o[k] ? '••••••••' : ''; }
    return o;
  };
  return { get, set, all, sessions, DEFAULTS };
}
module.exports = { make, DEFAULTS };
