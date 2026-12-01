'use strict';
const fs = require('fs'); const path = require('path');
const pidFile = path.join(__dirname, '..', '.orbit.pid');
if (!fs.existsSync(pidFile)) { console.log('ORBIT does not appear to be running (no PID file).'); process.exit(0); }
const pid = Number(fs.readFileSync(pidFile, 'utf8'));
try { process.kill(pid, 'SIGTERM'); console.log(`Sent shutdown signal to ORBIT (pid ${pid}).`); }
catch (e) { console.log(`Process ${pid} is not running; removing stale PID file.`); fs.rmSync(pidFile, { force: true }); }
