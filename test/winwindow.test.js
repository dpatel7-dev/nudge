'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.NUDGE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nudge-win-'));
const { Session } = require('../src/session');
const Press = require('../src/press');
const Store = require('../src/store');
const WinWindow = require('../src/winwindow');

function newSession() {
  const h = { held: false, on() { h.held = true; }, off() { h.held = false; }, status() { return { on: h.held, how: null, problem: null }; } };
  return new Session({ driver: Press.pretend(), holder: h, power: { prepare: async () => ({ ok: true }), act: async () => ({ ok: true, note: 'x' }) } });
}

test('the Windows window: its buttons work nudge, and it says when it closes', async () => {
  const session = newSession();
  let closed = false;
  const w = WinWindow.open({ session, command: process.execPath, args: [path.join(__dirname, '..', 'tools', 'fake-window.js')], onClosed: () => { closed = true; } });
  assert.strictEqual(await w.ready, true);
  for (let i = 0; i < 100 && !closed; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(closed, 'it said it closed');
  assert.strictEqual(session.settings.every, 7, 'the settings it sent were taken');
  assert.strictEqual(session.settings.key, 'q');
  assert.ok(session.state().tried, 'Try one now pressed a key');
  assert.deepStrictEqual(Store.readJson('window.json', {}), { stats: true }, 'the stats corner stays as it was left');
});

test("the Windows window: quit from the window, and close() when nudge stops", async () => {
  const session = newSession();
  const script = "require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);if(m.t==='init'){process.stdout.write(JSON.stringify({t:'ready'})+'\\n');process.stdout.write(JSON.stringify({action:'quit'})+'\\n')}if(m.t==='close')process.exit(0)})";
  let quit = '';
  const w = WinWindow.open({ session, command: process.execPath, args: ['-e', script], onQuit: (why) => { quit = why; } });
  assert.strictEqual(await w.ready, true);
  for (let i = 0; i < 40 && !quit; i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(quit, /window/);
  assert.strictEqual(w.alive, true);
  await w.close();
  assert.strictEqual(w.alive, false, 'close() waits for it to go');
});

test("the Windows window: if it can't open, nudge hears so (and uses the web page)", async () => {
  const session = newSession();
  const w = WinWindow.open({ session, command: process.execPath, args: ['-e', "process.stderr.write('Add-Type : Cannot add type. Compilation errors occurred.'); process.exit(1)"] });
  assert.strictEqual(await w.ready, false);
  assert.match(fs.readFileSync(Store.file('window.log'), 'utf8'), /Compilation errors/);
  const w2 = WinWindow.open({ session, command: path.join(os.tmpdir(), 'no-such-powershell-here'), args: [] });
  assert.strictEqual(await w2.ready, false);
});

test("the Windows window's Tock is the same bird as the web page's", () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'web', 'sprites.js'), 'utf8');
  const tock = JSON.parse(page.slice(page.indexOf('=') + 1).trim().replace(/;$/, ''));
  assert.deepStrictEqual(WinWindow.BIRD, tock.bird);
});

// On Windows: the real window, compiled and opened, and pictures of it for the log
test('the real Windows window opens (and looks right)', { skip: process.platform !== 'win32' }, async () => {
  const session = newSession();
  const show = (file) => { if (process.env.NUDGE_SHOW_SHOT || process.env.GITHUB_ACTIONS) console.log('WINDOW-PNG ' + fs.readFileSync(file).toString('base64') + ' END'); };
  const shot = path.join(Store.home(), 'window.png');
  const w = WinWindow.open({ session, env: { NUDGE_WINDOW_SHOT: shot }, wait: 120000 });
  const ok = await w.ready;
  if (!ok) console.log(fs.readFileSync(Store.file('window.log'), 'utf8'));
  assert.strictEqual(ok, true, 'the window opened');
  console.log('ready:', JSON.stringify(w.info.ready));
  assert.strictEqual(w.info.ready.visible, true, 'it is on the screen');
  for (let i = 0; i < 200 && !WinWindow.open.shots.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(WinWindow.open.shots.length, 'it took its picture');
  console.log('shot:', JSON.stringify(WinWindow.open.shots[0]));
  assert.strictEqual(WinWindow.open.shots[0].visible, true, 'still on the screen');
  assert.ok(fs.statSync(shot).size > 5000);
  show(shot);
  // what's really on the screen where the window is
  const screen = shot.replace(/\.png$/, '-screen.png');
  assert.ok(fs.existsSync(screen), 'it looked at the screen');
  show(screen);
  await w.close();
  assert.strictEqual(w.alive, false);

  // the second time it opens from the kept copy: running, at night
  assert.ok(fs.existsSync(WinWindow.kept()), 'the compiled window was kept');
  await session.start({ every: 2, forMin: 60, action: 'jump', target: 'roblox', awake: false, after: 'sleep' });
  await session.nudgeNow();
  process.env.DJP7_LOOK = 'dark';
  const shot2 = path.join(Store.home(), 'window-night.png');
  const t = Date.now();
  const w2 = WinWindow.open({ session, env: { NUDGE_WINDOW_SHOT: shot2 }, wait: 120000 });
  assert.strictEqual(await w2.ready, true);
  console.log(`opened again in ${Date.now() - t} ms`);
  for (let i = 0; i < 200 && WinWindow.open.shots.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(fs.existsSync(shot2));
  show(shot2);
  await w2.close();
  session.stop();
  delete process.env.DJP7_LOOK;
});
