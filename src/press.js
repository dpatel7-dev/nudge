'use strict';
// Doing one nudge on this computer: find Roblox, bring it to the front, press
// the key (or move the mouse a hair), then put back whatever you were using.
//
//   Mac      macOS's own tools: open, lsappinfo, ioreg, and osascript for the
//            key press. macOS has to let your terminal app press keys first
//            (System Settings → Privacy & Security → Accessibility).
//   Windows  PowerShell, with a few lines of C# for the key press. Nothing to
//            allow.
//   Linux    xdotool (on X11). Wayland doesn't let apps press keys for you.
//
// Every driver has: check() → { ok, problem?, fix? }, press(settings, { polite })
// → { ok, missed?, note }, and idle() → seconds since you last touched the
// keyboard or mouse (or null if it can't tell).

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const Keys = require('./keys');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run a program and collect what it prints. Never throws. */
function run(cmd, args, { timeout = 15000, input = null, env } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false;
    let child;
    try {
      child = spawn(cmd, args, { stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true, env: env || process.env });
    } catch (e) {
      resolve({ code: -1, out: '', err: e.message }); return;
    }
    const finish = (code) => { if (done) return; done = true; clearTimeout(t); resolve({ code, out, err }); };
    const t = setTimeout(() => { try { child.kill(); } catch { /* gone */ } finish(-2); }, timeout);
    child.stdout.on('data', (d) => { if (out.length < 65536) out += d; });
    child.stderr.on('data', (d) => { if (err.length < 65536) err += d; });
    child.on('error', (e) => { err += e.message; finish(-1); });
    child.on('exit', (code) => finish(code === null ? -3 : code));
    if (input != null) child.stdin.end(input);
  });
}

/** The polite part: if you're typing or moving the mouse, wait for a short pause first (at most 30 s). */
async function waitForPause(idle, { quiet = 3, most = 30000, onWait = () => {} } = {}) {
  const until = Date.now() + most;
  let told = false;
  for (;;) {
    const s = await idle();
    if (s == null || s >= quiet || Date.now() >= until) return;
    if (!told) { told = true; onWait(); }
    await sleep(700);
  }
}

// ── Mac ───────────────────────────────────────────────────────────────────────

const ROBLOX_MAC = 'com.roblox.RobloxPlayer';

/** The app you're typing into on a Mac, e.g. "Terminal" (the one macOS asks you to allow). */
function macHost() {
  const t = process.env.TERM_PROGRAM || '';
  return ({ Apple_Terminal: 'Terminal', 'iTerm.app': 'iTerm', vscode: 'Visual Studio Code', WarpTerminal: 'Warp', ghostty: 'Ghostty', WezTerm: 'WezTerm', Hyper: 'Hyper', Tabby: 'Tabby' })[t] || 'Terminal';
}

// The key press itself, in JavaScript for macOS (JXA). It posts the same kind
// of events a real keyboard and mouse make.
const JXA = `
ObjC.import('CoreGraphics');
ObjC.import('ApplicationServices');
ObjC.import('AppKit');
function run(argv) {
  var job = JSON.parse(argv[0]);
  if (job.ask) { try { $.AXIsProcessTrustedWithOptions($({ AXTrustedCheckOptionPrompt: true })); } catch (e) {} }
  if (!$.AXIsProcessTrusted()) return 'denied';
  if (job.check) return 'ok';
  var TAP = 0; // kCGHIDEventTap
  function wait(ms) { if (ms > 0) delay(ms / 1000); }
  function where() {
    try { var p = $.CGEventGetLocation($.CGEventCreate(null)); if (p && typeof p.x === 'number') return p; } catch (e) {}
    var m = $.NSEvent.mouseLocation, h = $.NSScreen.screens.objectAtIndex(0).frame.size.height;
    return { x: m.x, y: h - m.y };
  }
  for (var i = 0; i < job.steps.length; i++) {
    var s = job.steps[i];
    if (s.k !== undefined) {
      $.CGEventPost(TAP, $.CGEventCreateKeyboardEvent(null, s.k, s.d));
    } else if (s.m) {
      var p = where(), to;
      try { to = $.CGPointMake(p.x + s.m, p.y); } catch (e) { to = { x: p.x + s.m, y: p.y }; }
      var e = $.CGEventCreateMouseEvent(null, 5 /* moved */, to, 0);
      $.CGEventSetIntegerValueField(e, 4 /* delta x */, s.m);
      $.CGEventPost(TAP, e);
    }
    wait(s.w);
  }
  return 'ok';
}`;

const mac = {
  name: 'mac',
  host: macHost,
  async robloxOpen() { return (await run('pgrep', ['-x', 'RobloxPlayer'], { timeout: 4000 })).code === 0; },
  async front() {
    const r = await run('sh', ['-c', 'lsappinfo info -only bundleid "$(lsappinfo front)"'], { timeout: 4000 });
    const m = /"CFBundleIdentifier"\s*=\s*"([^"]+)"/.exec(r.out);
    return m ? m[1] : null;
  },
  async activate(id) { return (await run('open', ['-b', id], { timeout: 8000 })).code === 0; },
  async keys(job) {
    const r = await run('osascript', ['-l', 'JavaScript', '-e', JXA, JSON.stringify(job)], { timeout: 20000 });
    return r.out.trim() || (r.err.trim() ? 'error:' + r.err.trim().split('\n').pop() : 'error');
  },
  async idle() {
    const r = await run('ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { timeout: 4000 });
    const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(r.out);
    return m ? Number(m[1]) / 1e9 : null;
  },
  async check({ ask = false } = {}) {
    const r = await this.keys({ check: true, ask, steps: [] });
    if (r === 'ok') return { ok: true };
    if (r === 'denied') {
      return {
        ok: false, kind: 'permission',
        problem: `Your Mac needs to let ${macHost()} press keys for nudge.`,
        fix: `Click "Open the setting", turn on ${macHost()} under Accessibility, then click "Check again". (Still no? Quit ${macHost()} completely and open nudge again.) If macOS asks for an administrator's password and you don't have one, nudge can't press keys on this Mac.`,
      };
    }
    return { ok: false, kind: 'error', problem: "macOS wouldn't run nudge's key press.", fix: r.replace(/^error:?/, '').trim() };
  },
  async openSetting() {
    await this.keys({ check: true, ask: true, steps: [] }); // adds the terminal to the list (and macOS shows its own note)
    await run('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'], { timeout: 8000 });
  },
  async press(settings, { polite = true, onWait } = {}) {
    if (polite) await waitForPause(() => this.idle(), { onWait });
    let before = null;
    let switched = false;
    if (settings.target === 'roblox') {
      if (!(await this.robloxOpen())) return { ok: false, missed: true, note: "Roblox isn't open" };
      before = await this.front();
      if (before !== ROBLOX_MAC) {
        await this.activate(ROBLOX_MAC);
        let tries = 0;
        while ((await this.front()) !== ROBLOX_MAC && tries++ < 20) await sleep(150); // (a full-screen Roblox slides in from its own Space)
        if ((await this.front()) !== ROBLOX_MAC) return { ok: false, note: "macOS wouldn't bring Roblox to the front" };
        switched = true;
        await sleep(250);
      }
    }
    const r = await this.keys({ steps: Keys.forMac(Keys.steps(settings)) });
    if (switched && before) { await sleep(150); await this.activate(before); }
    if (r === 'denied') return { ok: false, denied: true, note: `${macHost()} isn't allowed to press keys yet` };
    if (r !== 'ok') return { ok: false, note: "macOS didn't press the key" };
    return { ok: true, note: settings.target === 'front' ? 'in the front window' : switched ? 'in Roblox, then back' : 'in Roblox' };
  },
};

// ── Windows ───────────────────────────────────────────────────────────────────

const WIN_PS = fs.readFileSync(path.join(__dirname, 'win', 'press.ps1'), 'utf8');
const psQuote = (s) => s.replace(/'/g, "''");
const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');

const win = {
  name: 'win',
  host: () => 'Windows',
  async ps(job, timeout = 60000) {
    const script = WIN_PS.replace("'__JOB__'", () => `'${psQuote(JSON.stringify(job))}'`);
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(script)], { timeout });
    const line = r.out.trim().split(/\r?\n/).filter((l) => l.trim().startsWith('{')).pop();
    try { return JSON.parse(line); } catch { return { ok: false, note: 'PowerShell said: ' + ((r.err || r.out).trim().split(/\r?\n/).pop() || 'nothing') }; }
  },
  async idle() { const r = await this.ps({ idle: true }, 15000); return typeof r.idle === 'number' ? r.idle : null; },
  async check() { return { ok: true }; },
  async openSetting() {},
  async press(settings, { polite = true } = {}) { // (Windows waits for a pause inside its own script)
    return this.ps({ polite, target: settings.target, steps: Keys.forWin(Keys.steps(settings)) });
  },
};

// ── Linux ─────────────────────────────────────────────────────────────────────

const has = async (bin) => (await run('sh', ['-c', `command -v ${bin}`], { timeout: 3000 })).code === 0;

const linux = {
  name: 'linux',
  host: () => 'Linux',
  wayland() { return process.env.XDG_SESSION_TYPE === 'wayland' && !process.env.DISPLAY; },
  async check() {
    if (this.wayland()) return { ok: false, kind: 'wayland', problem: "This Linux desktop (Wayland) doesn't let apps press keys for you.", fix: 'Log out, pick an "X11" or "Xorg" session on the login screen, and open nudge again.' };
    if (!process.env.DISPLAY) return { ok: false, kind: 'display', problem: "nudge can't see a desktop here.", fix: 'Open nudge from a terminal on your desktop.' };
    if (!(await has('xdotool'))) return { ok: false, kind: 'xdotool', problem: 'nudge needs a small tool called xdotool to press keys on Linux.', fix: 'Install it once (Ubuntu, Mint or Debian: sudo apt install xdotool; Fedora: sudo dnf install xdotool), then click "Check again".' };
    return { ok: true };
  },
  async openSetting() {},
  async idle() {
    if (!(await has('xprintidle'))) return null;
    const r = await run('xprintidle', [], { timeout: 3000 });
    return r.code === 0 ? Number(r.out.trim()) / 1000 : null;
  },
  async robloxWindow() {
    // Roblox on Linux runs through Sober or Vinegar; their windows are called "Sober" and "Roblox".
    const r = await run('xdotool', ['search', '--onlyvisible', '--name', '^(Roblox|Sober)$'], { timeout: 5000 });
    return r.code === 0 ? r.out.trim().split(/\s+/)[0] || null : null;
  },
  async front() { const r = await run('xdotool', ['getactivewindow'], { timeout: 3000 }); return r.code === 0 ? r.out.trim() : null; },
  async press(settings, { polite = true, onWait } = {}) {
    const c = await this.check();
    if (!c.ok) return { ok: false, note: c.problem };
    if (polite) await waitForPause(() => this.idle(), { onWait });
    let before = null, target = null;
    if (settings.target === 'roblox') {
      target = await this.robloxWindow();
      if (!target) return { ok: false, missed: true, note: "Roblox isn't open" };
      before = await this.front();
      if (before !== target) {
        const a = await run('xdotool', ['windowactivate', '--sync', target], { timeout: 4000 });
        if (a.code !== 0) return { ok: false, note: "Couldn't bring Roblox to the front" };
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    const r = await run('xdotool', Keys.forX11(Keys.steps(settings)), { timeout: 15000 });
    if (target && before && before !== target) await run('xdotool', ['windowactivate', before], { timeout: 4000 });
    if (r.code !== 0) return { ok: false, note: 'xdotool didn\'t press the key' };
    return { ok: true, note: settings.target === 'front' ? 'in the front window' : before && before !== target ? 'in Roblox, then back' : 'in Roblox' };
  },
};

// ── pretend (for tests, and NUDGE_PRETEND=1 to try the window without pressing anything) ──

function pretend({ roblox = true, fail = null } = {}) {
  const log = [];
  return {
    name: 'pretend',
    host: () => 'this computer',
    log,
    async check() { return fail === 'permission' ? { ok: false, kind: 'permission', problem: 'Pretend permission problem.', fix: 'Pretend fix.' } : { ok: true }; },
    async openSetting() { log.push('setting'); },
    async idle() { return 999; },
    async press(settings, opts = {}) {
      log.push({ settings, opts });
      if (fail === 'permission') return { ok: false, denied: true, note: 'not allowed yet' };
      if (settings.target === 'roblox' && !roblox) return { ok: false, missed: true, note: "Roblox isn't open" };
      return { ok: true, note: settings.target === 'front' ? 'in the front window' : 'in Roblox' };
    },
  };
}

function driver() {
  if (process.env.NUDGE_PRETEND === '1') return pretend();
  if (process.platform === 'darwin') return mac;
  if (process.platform === 'win32') return win;
  return linux;
}

module.exports = { driver, mac, win, linux, pretend, run, waitForPause, JXA, WIN_PS, psQuote, encoded, macHost };
