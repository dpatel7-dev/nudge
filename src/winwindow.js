'use strict';
// nudge's window on Windows: a real app window (src/win/Window.cs, opened by Windows PowerShell), not a
// web page. nudge sends it the state, a line of JSON whenever something changes, and reads a line of JSON
// back for each button you press. It all goes through the window's own pipes, so there's no web page,
// no browser and no network involved, not even this computer's.
//
//   const w = WinWindow.open({ session, onQuit, onClosed });
//   await w.ready     → true once it's on screen (false if it couldn't open: then use the web window)
//   w.front()         bring it to the front
//   w.close()

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { act } = require('./serve');
const Store = require('./store');
const Look = require('./look');
const T = require('./tock');

const crypto = require('crypto');

const HERE = path.join(__dirname, 'win');
// Tock without the tree, for the window's scene (as in tools/sprites.js)
const BIRD = T.BIG.slice(1).map((r) => r.slice(9, 21).split('').map((c, i) => (i < 11 ? c : c === 'B' ? 'B' : '.')).join(''));

// the compiled window, kept so it opens quickly next time (named after the code: a new nudge, a new one)
function kept() {
  try {
    const code = fs.readFileSync(path.join(HERE, 'Window.cs'));
    return Store.file(`window-${crypto.createHash('sha1').update(code).digest('hex').slice(0, 12)}.dll`);
  } catch { return ''; }
}

function prefs() { return Store.readJson('window.json', {}) || {}; }

const BOOT = "$ErrorActionPreference='Stop'; & ([ScriptBlock]::Create([IO.File]::ReadAllText($env:NUDGE_WINDOW_PS1)))";
const PS_ARGS = ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(BOOT, 'utf16le').toString('base64')];

// (command and args: the tests put a pretend window there)
function open({ session, onQuit = () => {}, onClosed = () => {}, command = 'powershell.exe', args = PS_ARGS, env = {}, wait = 45000 }) {
  const child = spawn(command, args, {
    env: { ...process.env, NUDGE_WINDOW_PS1: path.join(HERE, 'window.ps1'), NUDGE_WINDOW_CS: path.join(HERE, 'Window.cs'), NUDGE_WINDOW_DLL: kept(), ...env },
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let alive = true, shown = false, said = '';
  const info = {};
  let readyDone;
  const ready = new Promise((r) => { readyDone = r; });
  const finish = (ok) => { if (readyDone) { readyDone(ok); readyDone = null; } };

  const send = (msg) => {
    if (!alive || !child.stdin.writable) return;
    try { child.stdin.write(JSON.stringify(msg) + '\n'); } catch { /* it has gone */ }
  };
  const push = () => send({ t: 'state', s: session.state() });

  // one button at a time, in the order they were pressed
  let queue = Promise.resolve();
  const press = (msg) => {
    queue = queue.then(async () => {
      try { await act(session, msg); } catch (e) { send({ t: 'error', text: e.message }); }
      push();
    });
  };

  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.t === 'ready') {
        info.ready = m;
        if (m.visible === false) {
          // (it's there, but Windows won't show it: no use to anyone)
          said += '\nThe window opened, but Windows kept it hidden.';
          note();
          finish(false);
          try { child.kill(); } catch { /* gone */ }
          continue;
        }
        shown = true;
        finish(true);
        push();
      }
      else if (m.t === 'closed') onClosed();
      else if (m.pref) Store.writeJson('window.json', { ...prefs(), ...m.pref });
      else if (m.action === 'quit') onQuit('Closed from the window.');
      else if (m.action) press(m);
      else if (m.shot) open.shots.push(m);
    }
  });
  child.stderr.on('data', (d) => { said = (said + d).slice(-6000); });
  child.stdin.on('error', () => {});
  child.on('error', (e) => { alive = false; said += e.message; note(); finish(false); });
  let exited;
  const gone = new Promise((r) => { exited = r; });
  child.on('exit', () => {
    alive = false;
    clearInterval(timer);
    if (!shown) { note(); finish(false); }
    exited();
  });
  // what went wrong, for anyone who looks (nudge doctor, or ~/.nudge/window.log)
  function note() { try { fs.writeFileSync(Store.file('window.log'), said.replace(/_x000D__x000A_/g, '\n').replace(/<[^>]+>/g, '').trim() + '\n'); } catch { /* fine */ } }

  send({ t: 'init', tock: { bird: BIRD, mini: T.MINI, ink: T.INK }, look: Look.read(), stats: !!prefs().stats });
  session.onChange(() => push());
  // once a second: the time, a problem fixed, light or dark changed in another app
  let lastLook = Look.read();
  const timer = setInterval(async () => {
    if (!alive || !shown) return;
    if (session.problem) await session.check().catch(() => {});
    const lk = Look.read();
    if (lk !== lastLook) { lastLook = lk; send({ t: 'look', look: lk }); }
    push();
  }, 1000);
  timer.unref();
  // (compiling it takes Windows a moment the first time; this long, and it isn't coming)
  setTimeout(() => { if (!shown) { said += '\nThe window took too long to open.'; note(); finish(false); try { child.kill(); } catch { /* gone */ } } }, wait).unref();

  return {
    ready,
    info,
    get alive() { return alive; },
    front: () => send({ t: 'front' }),
    /** Close the window → a promise for when it has gone */
    close: () => {
      send({ t: 'close' });
      const late = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, 1500);
      return Promise.race([gone, new Promise((r) => setTimeout(r, 2000))]).then(() => clearTimeout(late));
    },
    child,
  };
}
open.shots = [];

module.exports = { open, BIRD, kept };
