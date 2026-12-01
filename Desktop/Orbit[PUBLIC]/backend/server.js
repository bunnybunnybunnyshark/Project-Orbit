'use strict';
const express = require('express');
const path = require('path');
const fs = require('fs');
const { openDatabase, ROOT } = require('../database');
const cfg = require('../config/default.json');
const settingsSvc = require('./services/settings');
const backup = require('./services/backup');

const PID_FILE = path.join(ROOT, '.orbit.pid');

function createApp({ db, fetchText, fredFetch } = {}) {
  db = db || openDatabase();
  const app = express();
  const settings = settingsSvc.make(db);
  const ctx = { db, settings, fetchText, fredFetch, port: () => app.get('port'), reschedule: () => schedule() };
  ctx.notify = (level, message) => {
    const dup = db.prepare("SELECT 1 FROM notifications WHERE message = ? AND created_at > datetime('now','-1 hour')").get(message);
    if (!dup) db.prepare('INSERT INTO notifications(level, message) VALUES (?,?)').run(level, message);
  };
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  // Local-only hardening: only accept loopback Host headers (blocks DNS-rebinding) and same-origin state changes.
  app.use((req, res, next) => {
    const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return res.status(403).json({ error: 'ORBIT only answers on localhost' });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin) { try { if (new URL(origin).host.toLowerCase() !== String(req.headers.host).toLowerCase()) return res.status(403).json({ error: 'Cross-origin request refused' }); } catch { return res.status(403).json({ error: 'Bad origin' }); } }
      if (req.headers['x-orbit'] !== '1') return res.status(403).json({ error: 'Missing X-ORBIT header' });
    }
    next();
  });
  app.use(express.json({ limit: '5mb' }));

  const api = express.Router();
  api.use('/', require('./routes/misc')(ctx));
  api.use('/journal', require('./routes/journal')(ctx));
  const news = require('./routes/news')(ctx); ctx.news = news; api.use('/news', news);
  api.use('/calendar', require('./routes/calendar')(ctx));
  api.use('/historical', require('./routes/historical')(ctx));
  api.use('/sessions', require('./routes/sessions')(ctx));
  api.use('/compare', require('./routes/compare')(ctx));
  api.use('/library', require('./routes/library')(ctx));
  const obsRouter = require('./routes/obsidian')(ctx); ctx.obsidian = obsRouter.svc; api.use('/obsidian', obsRouter);
  api.use('/settings', require('./routes/settings')(ctx));
  api.use((req, res) => res.status(404).json({ error: `No such API route: ${req.method} ${req.originalUrl}` }));
  app.use('/api', api);

  fs.mkdirSync(backup.SHOT_DIR, { recursive: true });
  app.use('/uploads/screenshots', express.static(backup.SHOT_DIR, { index: false, dotfiles: 'deny', maxAge: '1h', setHeaders: (r) => r.setHeader('X-Content-Type-Options', 'nosniff') }));
  app.use(express.static(path.join(ROOT, 'frontend'), { etag: true, setHeaders: (r, p) => { if (/\.(html|js|css)$/.test(p)) r.setHeader('Cache-Control', 'no-cache'); } }));
  app.get('*', (req, res) => res.sendFile(path.join(ROOT, 'frontend', 'index.html')));

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (res.headersSent) return next(err);
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
    if (status >= 500) console.error('[ORBIT] Unhandled error:', err);
    res.status(status).json({ error: status === 413 ? 'Upload is too large' : status >= 500 ? 'Internal error — see the ORBIT server console' : err.message });
  });

  // Optional auto-refresh timers (controlled from Settings)
  let timers = [];
  function schedule() {
    timers.forEach(clearInterval); timers = [];
    if (settings.get('news_auto_refresh') === 'true') {
      const mins = Math.max(5, Number(settings.get('news_refresh_minutes')) || 30);
      timers.push(setInterval(() => news.refreshAll(false).catch(() => {}), mins * 60000));
    }
    if (settings.get('obsidian_auto_sync') === 'true') timers.push(setInterval(() => { try { if (settings.get('obsidian_path')) ctx.obsidian.sync(); } catch { /* logged by service */ } }, 5 * 60000));
    timers.forEach(t => t.unref());
  }
  schedule();
  app.locals.ctx = ctx; app.locals.stopTimers = () => timers.forEach(clearInterval);
  return app;
}

function listen(app, port, attempts, resolve, reject, host = '127.0.0.1') {
  const server = app.listen(port, host);
  server.once('listening', () => { app.set('port', port); resolve({ server, port }); });
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && attempts > 0) { console.log(`[ORBIT] Port ${port} is in use, trying ${port + 1}…`); listen(app, port + 1, attempts - 1, resolve, reject, host); }
    else reject(e);
  });
}

async function start() {
  const db = openDatabase();
  const app = createApp({ db });
  const wanted = Number(process.env.PORT) || cfg.defaultPort;
  const { server, port } = await new Promise((res, rej) => listen(app, wanted, cfg.maxPortAttempts, res, rej));
  fs.writeFileSync(PID_FILE, String(process.pid));
  console.log(`\n  ◉ ORBIT — Market Intelligence & Research Terminal v${cfg.version}\n  ${cfg.tagline}\n\n  Running at  http://localhost:${port}\n  Stop with   Ctrl+C   (or: npm run stop)\n`);
  const shutdown = () => {
    console.log('\n[ORBIT] Shutting down…');
    app.locals.stopTimers();
    server.close(() => { try { db.close(); } catch { /* ignore */ } fs.rmSync(PID_FILE, { force: true }); process.exit(0); });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
if (require.main === module) start().catch(e => { console.error('[ORBIT] Failed to start:', e.message); process.exit(1); });
module.exports = { createApp, PID_FILE };
