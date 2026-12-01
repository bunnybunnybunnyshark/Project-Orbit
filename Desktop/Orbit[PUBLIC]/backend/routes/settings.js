'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const { DB_PATH, schemaVersion } = require('../../database');
const backup = require('../services/backup');
const cfg = require('../../config/default.json');

const EDITABLE = new Set(['timezone', 'theme', 'density', 'news_auto_refresh', 'news_refresh_minutes', 'calendar_auto_refresh', 'fred_api_key', 'obsidian_auto_sync', 'csv_default_timezone', 'csv_duplicate_policy', 'obsidian_root_folder']);
const THEMES = ['cyan', 'violet', 'blue'];
const TZS = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'UTC', 'Europe/London', 'Europe/Berlin', 'Asia/Tokyo', 'Asia/Hong_Kong', 'Australia/Sydney'];

module.exports = function settingsRoutes(ctx) {
  const { db, settings } = ctx;
  const router = express.Router();

  router.get('/', (req, res) => res.json({ settings: settings.all(), timezones: TZS, themes: THEMES }));
  router.put('/', (req, res) => {
    const b = req.body || {}; const errs = [];
    for (const [k, v] of Object.entries(b)) {
      if (!EDITABLE.has(k)) { errs.push(`"${k}" is not an editable setting`); continue; }
      if (k === 'timezone' || k === 'csv_default_timezone') { try { new Intl.DateTimeFormat('en-US', { timeZone: v }); } catch { errs.push(`Unknown time zone "${v}"`); } }
      if (k === 'theme' && !THEMES.includes(v)) errs.push('Unknown theme');
      if (k === 'density' && !['comfortable', 'compact'].includes(v)) errs.push('density must be comfortable or compact');
      if (k === 'news_refresh_minutes' && !(Number(v) >= 5 && Number(v) <= 1440)) errs.push('news_refresh_minutes must be between 5 and 1440');
      if (k === 'csv_duplicate_policy' && !['skip', 'import'].includes(v)) errs.push('csv_duplicate_policy must be skip or import');
      if (['news_auto_refresh', 'calendar_auto_refresh', 'obsidian_auto_sync'].includes(k) && !['true', 'false', true, false].includes(v)) errs.push(`${k} must be true or false`);
    }
    if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });
    for (const [k, v] of Object.entries(b)) { if (k === 'fred_api_key' && /^•+$/.test(String(v))) continue; settings.set(k, typeof v === 'string' ? v.trim() : v); }
    ctx.reschedule?.();
    res.json({ settings: settings.all() });
  });

  router.get('/info', (req, res) => {
    const count = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
    const shots = fs.existsSync(backup.SHOT_DIR) ? fs.readdirSync(backup.SHOT_DIR) : [];
    const shotBytes = shots.reduce((s, f) => { try { return s + fs.statSync(path.join(backup.SHOT_DIR, f)).size; } catch { return s; } }, 0);
    res.json({
      app: { name: cfg.appName, version: cfg.version, node: process.version, port: ctx.port?.(), uptimeSec: Math.round(process.uptime()) },
      database: { path: DB_PATH, sizeBytes: fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0, schemaVersion: schemaVersion(db),
        rows: Object.fromEntries(['trades', 'trade_screenshots', 'news_articles', 'economic_events', 'historical_records', 'market_data', 'research_items', 'session_notes', 'bookmarks'].map(t => [t, count(t)])) },
      screenshots: { directory: backup.SHOT_DIR, files: shots.length, sizeBytes: shotBytes, maxUploadBytes: cfg.maxScreenshotBytes },
      backups: { directory: backup.BACKUP_DIR, files: backup.listBackups() },
    });
  });

  router.post('/backup', async (req, res) => {
    try { const json = backup.writeBackupFile(db); const snap = await backup.sqliteSnapshot(db); res.json({ json, sqlite: snap }); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });
  router.get('/backup/:name', (req, res) => {
    if (!/^[A-Za-z0-9._-]+\.(json|db)$/.test(req.params.name)) return res.status(400).json({ error: 'Invalid file name' });
    const p = path.join(backup.BACKUP_DIR, req.params.name);
    fs.existsSync(p) ? res.download(p) : res.status(404).json({ error: 'Backup not found' });
  });
  router.delete('/backup/:name', (req, res) => {
    if (req.query.confirm !== 'yes') return res.status(400).json({ error: 'Deletion requires confirm=yes' });
    if (!/^[A-Za-z0-9._-]+\.(json|db)$/.test(req.params.name)) return res.status(400).json({ error: 'Invalid file name' });
    fs.rmSync(path.join(backup.BACKUP_DIR, req.params.name), { force: true }); res.json({ ok: true });
  });
  const restoreHandler = (data, req, res) => {
    const mode = req.query.mode === 'replace' ? 'replace' : 'merge';
    if (mode === 'replace' && req.query.confirm !== 'yes') return res.status(400).json({ error: 'Replace requires confirm=yes' });
    try {
      if (!data || data.orbit_backup !== true) throw new Error('Not a valid ORBIT backup file');
      const snap = backup.writeBackupFile(db, 'pre-restore');
      res.json({ mode, preRestoreBackup: snap.name, report: backup.restoreAll(db, data, { mode }) });
    } catch (e) { res.status(400).json({ error: e.message }); }
  };
  router.post('/restore', express.json({ limit: '300mb' }), (req, res) => restoreHandler(req.body, req, res));
  router.post('/restore-file/:name', (req, res) => {
    if (!/^[A-Za-z0-9._-]+\.json$/.test(req.params.name)) return res.status(400).json({ error: 'Only JSON backups can be restored' });
    const p = path.join(backup.BACKUP_DIR, req.params.name);
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'Backup not found' });
    let data; try { data = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return res.status(400).json({ error: 'Backup file is not valid JSON' }); }
    restoreHandler(data, req, res);
  });
  return router;
};
