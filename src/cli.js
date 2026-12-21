'use strict';
// The `nudge` command.

const fs = require('fs');
const http = require('http');
const { spawnSync } = require('child_process');
const A = require('./ansi');
const Sprite = require('./sprite');
const Tock = require('./tock');
const Store = require('./store');
const Keys = require('./keys');
const { Session, clock, span } = require('./session');

const out = (s = '') => process.stdout.write(s + '\n');
const green = (s) => A.paint(s, { fg: Tock.COLOR, bold: true });
const red = (s) => A.paint(s, { fg: '#ff8a8a' });
const dim = (s) => A.paint(s, { fg: '#8f968f' });
const ok = (s) => A.paint(s, { fg: '#8fd4a0' });
const bold = (s) => A.paint(s, { bold: true });
const WIN = process.platform === 'win32';

const HELP = `
  nudge: keeps you from getting kicked for being away (AFK) in Roblox.
  Every few minutes Tock presses a key in Roblox for you, for as long as you
  like. It can keep the computer awake meanwhile, and sleep or shut it down
  when the time is up.

  nudge              open nudge's window (keep this terminal open while it works)
  nudge try          press the key once now, to see that it works
  nudge update       get the newest version
  nudge uninstall    remove nudge
  nudge help         this

  In the window: pick how often, for how long and what to press, then Start.
  Your computer's sleep settings are never changed: while nudge works it just
  holds the computer awake, and when it stops your settings are back in charge.
`;

function intro() {
  const art = Sprite.picture(Tock.BIG, Tock.MINI, Tock.INK);
  const text = [
    '', `${green('nudge')} ${dim('v' + Store.VERSION)}`, '',
    'Every few minutes, Tock taps a key in', "Roblox for you, so you don't get kicked", 'for being away.', '',
    dim('Tock taps so you don\'t have to.'),
  ];
  out('');
  const w = A.vwidth(art[0] || '');
  for (let i = 0; i < Math.max(art.length, text.length); i++) out('  ' + (art[i] || ' '.repeat(w)) + '   ' + (text[i] || ''));
  out('');
}

function get(port, p, timeout = 1200) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout, headers: { host: `127.0.0.1:${port}` } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { if (body.length < 4096) body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

/** Ask the nudge in another terminal to bring its Windows window to the front. → true if it did */
function front(port, token) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/front', method: 'POST', timeout: 60000, headers: { 'x-nudge': token, 'content-type': 'application/json', 'content-length': 2 } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { if (body.length < 4096) body += d; });
      res.on('end', () => { try { resolve(res.statusCode === 200 && JSON.parse(body).ok === true); } catch { resolve(false); } });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end('{}');
  });
}

/** Windows gets a real app window (src/winwindow.js); NUDGE_WEB=1 (or anywhere else) the web page. */
function nativeWindow() { return process.platform === 'win32' && process.env.NUDGE_WEB !== '1'; }

/** Is nudge already open (in another terminal)? → its port, or null. */
async function running() {
  const r = Store.readJson('running.json', null);
  if (!r || !r.port) return null;
  const v = await get(r.port, '/version');
  return v && v.status === 200 && /^nudge /.test(v.body) ? r.port : null;
}

function makeSession() {
  const Press = require('./press');
  const { Holder } = require('./awake');
  // NUDGE_PRETEND=1: try the window without pressing keys, sleeping or shutting down
  const pretend = process.env.NUDGE_PRETEND === '1';
  const Power = pretend
    ? { prepare: async () => ({ ok: true }), act: async (what) => ({ ok: true, note: `Pretended to ${what === 'sleep' ? 'sleep' : 'shut down'}` }) }
    : require('./power');
  return new Session({ driver: Press.driver(), holder: Holder(), power: Power });
}

// ── the live line at the bottom of the terminal ──
function statusLine(st) {
  const t = st.now;
  switch (st.phase) {
    case 'running': {
      const next = st.waiting ? 'waiting for a pause in your typing…' : st.busy ? 'nudging now…' : `next nudge in ${clock(st.nextAt - t)}`;
      const left = st.endsAt ? ` · ${span(st.endsAt - t)} left` : '';
      return `${green('●')} ${next} ${dim(`· ${st.count} done${left}`)}`;
    }
    case 'paused': return `${dim('❚❚')} paused ${dim(`· ${st.count} done`)}`;
    case 'finishing': return `${A.paint('◐', { fg: '#ffc861' })} time's up · ${st.settings.after === 'sleep' ? 'sleeping' : 'shutting down'} in ${clock(st.afterAt - t)} ${dim('(press q to cancel and quit)')}`;
    case 'done': return `${ok('✓')} ${st.endNote || 'Done.'} ${dim(`${st.count} nudge${st.count === 1 ? '' : 's'}.`)}`;
    default: return `${dim('○')} ready ${dim("· pick your settings in nudge's window and press Start")}`;
  }
}

function timeOf(ms) { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }

async function open() {
  intro();
  const already = await running();
  if (already) {
    const r = Store.readJson('running.json', {}) || {};
    if (!(r.native && r.token && await front(already, r.token))) require('./open').openWindow(`http://127.0.0.1:${already}/`, { width: 1040, height: 820 });
    out(`  nudge is already open in another terminal window, so its window just came back.\n`);
    return;
  }

  const session = makeSession();
  const live = process.stdout.isTTY;
  let srv = null, timer = null, win = null;
  let leaving = false;
  const quit = async (why) => {
    if (leaving) return;
    leaving = true;
    clearInterval(timer);
    const closing = win && win.alive ? win.close() : null;
    if (session.phase === 'finishing') session.cancelAfter();
    session.holder.off();
    try { fs.rmSync(Store.file('running.json'), { force: true }); } catch { /* fine */ }
    if (live) process.stdout.write('\r\x1b[2K');
    try { if (process.stdin.isTTY && process.stdin.setRawMode) process.stdin.setRawMode(false); } catch { /* fine */ }
    if (why) out(`  ${why}`);
    if (session.count) out(`  ${session.count} nudge${session.count === 1 ? '' : 's'} this time.`);
    out(`  ${dim('Your computer\'s normal sleep settings are in charge again.')}\n`);
    if (closing) await closing;
    if (srv) await srv.close().catch(() => {});
    process.exit(0);
  };

  // a line in the terminal while the live line is showing
  let draw = () => {};
  const say = (msg) => { if (live) process.stdout.write('\r\x1b[2K'); out(msg); draw(); };

  // nudge's window: on Windows a real app window, anywhere else (or if that can't open) a web page
  const native = nativeWindow();
  let url = '';
  let webOnly = false;
  const showWindow = async () => {
    if (native && !webOnly) {
      if (win && win.alive) { win.front(); return 'native'; }
      win = require('./winwindow').open({
        session,
        onQuit: () => quit('Closed from the window.'),
        onClosed: () => { if (!leaving) say(`  ${dim("nudge's window is closed, but nudge keeps going. Press o to open it again, q to quit.")}`); },
      });
      if (await win.ready) return 'native';
      win = null;
      webOnly = true; // (it couldn't open on this computer: the web page from now on)
    }
    return require('./open').openWindow(url, { width: 1040, height: 820 }) ? 'web' : '';
  };

  srv = await require('./serve').serve({ session, onQuit: () => quit('Closed from the window.'), onFront: native ? async () => (await showWindow()) === 'native' : null });
  Store.writeJson('running.json', { port: srv.port, pid: process.pid, ...(native ? { native: true, token: srv.token } : {}) });
  url = `http://127.0.0.1:${srv.port}/`;

  const problem = await session.check({ force: true });
  if (native) out(`  ${dim("Opening nudge's window…")}`);
  const opened = await showWindow();
  if (native && opened !== 'native') {
    // what Windows said, in short (all of it is in window.log)
    let why = '';
    try {
      why = fs.readFileSync(Store.file('window.log'), 'utf8').split(/\r?\n/).map((l) => l.trim())
        .filter((l) => l && !/^(At line|\+ |CategoryInfo|FullyQualifiedErrorId|~|Preparing modules)/.test(l)).slice(-3).join('\n    ');
    } catch { /* none */ }
    out(`  ${red('!')} nudge's own window couldn't open on this computer, so it's trying your browser instead.`);
    if (why) out(`    ${dim(why)}`);
    out(`    ${dim(`(all of what Windows said is in ${Store.file('window.log')})`)}`);
  }
  out(opened === 'native' ? `  ${ok('✓')} nudge's window is open. (It's on your taskbar too, with Tock on it.)` : opened ? `  ${ok('✓')} nudge's window is open in your browser.` : `  Open this in your browser: ${bold(url)}`);
  if (problem) out(`  ${red('!')} ${problem.text}\n    ${dim(problem.fix)}`);
  out(`  ${dim('Keep this terminal open while nudge works: closing it stops nudge.')}`);
  out(`  ${dim('Press o to open the window again, q to quit.')}\n`);

  // a line for each nudge, and a live line under them
  let seen = 0;
  draw = () => {
    const st = session.state();
    const total = st.count + st.missed;
    if (total < seen) seen = 0;
    if (total > seen && st.last) {
      if (live) process.stdout.write('\r\x1b[2K');
      const e = st.last;
      out(`  ${dim(timeOf(e.at))}  ${e.ok ? ok('✓') : red('✗')} ${e.ok ? `${e.what} ${e.note}` : e.note}`);
      seen = total;
    }
    if (live) process.stdout.write('\r\x1b[2K  ' + A.clip(statusLine(st), Math.max(20, (process.stdout.columns || 80) - 3)));
  };
  session.onChange(() => draw());

  timer = setInterval(() => { session.tick().catch(() => {}); draw(); }, 1000);
  draw();

  const byeWords = () => (session.phase === 'running' || session.phase === 'paused' ? 'Stopped.' : session.phase === 'finishing' ? 'Cancelled: not sleeping or shutting down.' : '');
  process.on('SIGINT', () => quit(byeWords()));
  // keys in this terminal: o opens the window again, q (or Ctrl+C) quits
  if (process.stdin.isTTY && process.stdin.setRawMode) {
    try {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on('data', (d) => {
        const k = String(d);
        if (k === '\u0003' || k === 'q' || k === 'Q') quit(byeWords());
        else if (k === 'o' || k === 'O') showWindow().catch(() => {});
      });
    } catch { /* fine: Ctrl+C still works */ }
  }
  process.on('SIGTERM', () => quit(''));
  process.on('SIGHUP', () => quit(''));
  process.on('exit', () => { try { session.holder.off(); } catch { /* fine */ } });
}

async function tryOnce() {
  intro();
  const session = makeSession();
  const s = session.settings;
  const p = await session.check({ force: true });
  if (p && p.kind === 'permission') {
    out(`  ${red('!')} ${p.text}`);
    out(`    ${dim(p.fix)}`);
    await session.driver.openSetting();
    out(`\n  Then run ${bold('nudge try')} again.\n`);
    return;
  }
  if (p) { out(`  ${red('!')} ${p.text}\n    ${dim(p.fix)}\n`); return; }
  out(`  Trying it once${s.target === 'roblox' ? ' in Roblox' : ' in the front window'}…`);
  const r = await session.driver.press(s, { polite: false });
  out(r.ok ? `  ${ok('✓')} Tock ${Keys.described(s)} ${r.note}.\n` : `  ${red('✗')} ${r.note}.\n`);
}

function installUrl(kind) {
  let site = '';
  try { site = fs.readFileSync(Store.file('hub'), 'utf8').trim(); } catch { /* from GitHub */ }
  if (/^https?:\/\//.test(site)) return `${site.replace(/\/+$/, '')}/nudge/install.${kind}`;
  return `https://raw.githubusercontent.com/dpatel7-dev/nudge/main/install.${kind}`;
}

function update() {
  const url = installUrl(WIN ? 'ps1' : 'sh');
  out(`  Updating from ${url}`);
  const r = WIN
    ? spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `irm ${url} | iex`], { stdio: 'inherit' })
    : spawnSync('sh', ['-c', `curl -fsSL "${url}" | sh`], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('The update did not finish. The version you have still works.');
}

function uninstall() {
  let launcher = '';
  try { launcher = fs.readFileSync(Store.file('launcher'), 'utf8').trim(); } catch { /* not from the installer */ }
  if (launcher && /nudge(\.cmd)?$/.test(launcher)) fs.rmSync(launcher, { force: true });
  if (WIN) {
    // take nudge's folder back out of your PATH
    const bin = require('path').join(Store.home(), 'bin');
    spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `$p=[Environment]::GetEnvironmentVariable('Path','User'); if($p){[Environment]::SetEnvironmentVariable('Path',(($p.Split(';')|Where-Object{$_ -and $_ -ne '${bin.replace(/'/g, "''")}'}) -join ';'),'User')}`], { stdio: 'ignore' });
  }
  gone(Store.home());
  out('  nudge is uninstalled. Nothing of it is left, and your sleep settings were never changed.');
}

async function main(argv) {
  const [cmd] = argv;
  switch (cmd) {
    case 'help': case '--help': case '-h': return out(HELP);
    case 'version': case '--version': case '-v': return out(`nudge ${Store.VERSION}`);
    case 'try': case 'test': return tryOnce();
    case 'update': case 'upgrade': return update();
    case 'uninstall': return uninstall();
    case undefined: case 'open': return open();
    default: throw new Error(`nudge doesn't know "${cmd}". Type: nudge help`);
  }
}


/** Delete a folder. Windows won't delete a program while it runs (this app's own node.exe, when it has
 *  one): whatever is left goes a moment after it has finished. */
function gone(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch (e) { if (process.platform !== 'win32') throw e; }
  require('child_process').spawn('cmd', ['/d', '/c', `ping -n 3 127.0.0.1 >nul & rmdir /s /q "${dir}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
}
module.exports = { main, HELP, statusLine };
