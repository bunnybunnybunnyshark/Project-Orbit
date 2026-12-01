'use strict';
const { minutesOfDay, nowET, parts } = require('./time');
// Default reference windows (Eastern Time wall clock). Customisable in Settings.
const DEFAULT_SESSIONS = {
  'Asian':  { start: '19:00', end: '04:00' },
  'London': { start: '03:00', end: '12:00' },
  'NY AM':  { start: '09:30', end: '12:00' },
  'NY PM':  { start: '13:00', end: '16:00' },
};
const SESSION_NAMES = Object.keys(DEFAULT_SESSIONS);
function durationMin(w) {
  const s = minutesOfDay(w.start), e = minutesOfDay(w.end);
  return e > s ? e - s : e + 1440 - s;
}
function inWindow(mins, w) {
  const s = minutesOfDay(w.start), e = minutesOfDay(w.end);
  return s < e ? (mins >= s && mins < e) : (mins >= s || mins < e);
}
// Which sessions contain an ET wall-clock minute-of-day
function sessionsAt(mins, windows) {
  return SESSION_NAMES.filter(n => windows[n] && inWindow(mins, windows[n]));
}
// Session "day key": for windows that wrap midnight, bars after midnight belong to the previous date
function sessionDateKey(dateStr, mins, w, addDays) {
  const s = minutesOfDay(w.start), e = minutesOfDay(w.end);
  if (s >= e && mins < e) return addDays(dateStr, -1);
  return dateStr;
}
function describe(windows) {
  const n = nowET();
  const mins = n.h * 60 + n.mi;
  return {
    nowET: { date: n.date, time: n.time, zone: n.abbr },
    sessions: SESSION_NAMES.map(name => ({
      name, ...windows[name], durationMin: durationMin(windows[name]),
      durationLabel: `${Math.floor(durationMin(windows[name]) / 60)}h ${durationMin(windows[name]) % 60 ? (durationMin(windows[name]) % 60) + 'm' : ''}`.trim(),
      active: inWindow(mins, windows[name]),
    })),
  };
}
module.exports = { DEFAULT_SESSIONS, SESSION_NAMES, durationMin, inWindow, sessionsAt, sessionDateKey, describe };
