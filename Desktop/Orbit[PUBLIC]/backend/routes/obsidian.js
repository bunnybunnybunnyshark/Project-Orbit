'use strict';
const express = require('express');
const fs = require('fs');
const obs = require('../services/obsidian');

module.exports = function obsidianRoutes(ctx) {
  const { db, settings } = ctx;
  const router = express.Router();
  const svc = obs.make(db, settings);
  router.svc = svc;

  router.get('/status', (req, res) => res.json({ ...svc.status(), suggestedStructure: obs.FOLDERS }));
  router.get('/browse', (req, res) => { try { res.json(obs.browse(req.query.path)); } catch (e) { res.status(400).json({ error: e.message }); } });
  router.post('/test', (req, res) => res.json(obs.testConnection(req.body?.path || settings.get('obsidian_path'))));
  router.post('/connect', (req, res) => {
    const p = String(req.body?.path || '').trim();
    const t = obs.testConnection(p);
    if (!t.ok) return res.status(400).json({ error: 'Cannot connect to that folder', test: t });
    settings.set('obsidian_path', p.replace(/[\\/]+$/, '') || p);
    if (req.body?.rootFolder !== undefined) settings.set('obsidian_root_folder', String(req.body.rootFolder).trim());
    svc.log('info', `Connected vault: ${p} (ORBIT folder: "${settings.get('obsidian_root_folder')}")`);
    res.json({ ok: true, test: t });
  });
  router.post('/disconnect', (req, res) => {
    svc.log('info', `Disconnected vault: ${settings.get('obsidian_path')} (files in the vault were left untouched)`);
    settings.set('obsidian_path', '');
    res.json({ ok: true, note: 'ORBIT no longer syncs. Existing vault files were not deleted. Sync history is kept so reconnecting the same vault resumes safely.' });
  });
  router.post('/sync', (req, res) => { try { const s = svc.sync(); if (s.conflicts.length) ctx.notify?.('warn', `Obsidian sync: ${s.conflicts.length} conflict(s) need your decision`); res.json(s); } catch (e) { svc.log('error', e.message); res.status(400).json({ error: e.message }); } });
  router.post('/resolve', (req, res) => {
    const { type, id, action, confirm } = req.body || {};
    if (action === 'use-orbit' && confirm !== true) return res.status(400).json({ error: 'Overwriting a vault file requires confirm: true (the existing file is copied to ORBIT Backups first).' });
    try { res.json(svc.resolve(type, id, action)); } catch (e) { res.status(400).json({ error: e.message }); }
  });
  router.get('/duplicates', (req, res) => res.json(svc.scanDuplicates()));
  router.get('/log', (req, res) => res.json(db.prepare('SELECT * FROM obsidian_log ORDER BY id DESC LIMIT ?').all(Math.min(Number(req.query.limit) || 100, 1000))));
  router.post('/backup-to-vault', (req, res) => { try { res.json(svc.writeBackupToVault()); } catch (e) { res.status(400).json({ error: e.message }); } });
  router.post('/save-item', (req, res) => { // "Save to Obsidian" for one research item
    const id = req.body?.id; const r = db.prepare('SELECT 1 FROM research_items WHERE id=?').get(id);
    if (!r) return res.status(404).json({ error: 'Item not found' });
    try { res.json(svc.sync({ onlyResearchId: id })); } catch (e) { res.status(400).json({ error: e.message }); }
  });
  return router;
};
