'use strict';
// Where nudge keeps its things (~/.nudge), and the settings you picked last time.

const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = require('../package.json').version;
const home = () => process.env.NUDGE_HOME || path.join(os.homedir(), '.nudge');
const file = (name) => path.join(home(), name);
const APP = path.join(__dirname, '..');

const ACTIONS = ['jump', 'step', 'turn', 'wiggle', 'key'];
const TARGETS = ['roblox', 'front'];
const AFTER = ['nothing', 'sleep', 'shutdown'];

// What nudge does if you haven't picked anything yet: jump in Roblox every
// 5 minutes for 2 hours, keep the computer awake, do nothing when it's done.
const DEFAULTS = Object.freeze({ every: 5, forMin: 120, action: 'jump', key: 'e', target: 'roblox', awake: true, after: 'nothing' });

// Keys you can pick for "press a key". Escape, the Windows key and so on are
// left out on purpose: they open menus or leave the game.
const KEYS = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('').concat(['space', 'enter', 'tab', 'left', 'right', 'up', 'down']);

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}
function writeJson(name, data) {
  fs.mkdirSync(home(), { recursive: true });
  const tmp = file(name + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, file(name));
}

const num = (v, lo, hi, dflt) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
};

/** Settings from anywhere (the page, the saved file) made safe and complete. */
function clean(s = {}) {
  const key = String(s.key || '').toLowerCase().trim();
  return {
    every: Math.round(num(s.every, 1, 60, DEFAULTS.every)),            // minutes between nudges
    forMin: Math.round(num(s.forMin, 0, 24 * 60, DEFAULTS.forMin)),    // how long in all; 0 = until you stop it
    action: ACTIONS.includes(s.action) ? s.action : DEFAULTS.action,
    key: KEYS.includes(key) ? key : DEFAULTS.key,
    target: TARGETS.includes(s.target) ? s.target : DEFAULTS.target,
    awake: s.awake === undefined ? DEFAULTS.awake : !!s.awake,
    after: AFTER.includes(s.after) ? s.after : DEFAULTS.after,
  };
}

function loadSettings() { return clean(readJson('settings.json', {}).settings || {}); }
function saveSettings(settings) {
  const cur = readJson('settings.json', {});
  writeJson('settings.json', { ...cur, settings: clean(settings) });
}

/** How many nudges, ever (shown in the stats corner). */
function allTime() { return Number(readJson('settings.json', {}).allTime) || 0; }
function addAllTime(n = 1) {
  const cur = readJson('settings.json', {});
  writeJson('settings.json', { ...cur, allTime: (Number(cur.allTime) || 0) + n });
}

module.exports = { VERSION, home, file, APP, ACTIONS, TARGETS, AFTER, KEYS, DEFAULTS, clean, loadSettings, saveSettings, allTime, addAllTime, readJson, writeJson };
