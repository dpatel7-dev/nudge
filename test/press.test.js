'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Keys = require('../src/keys');
const Store = require('../src/store');
const Press = require('../src/press');

test('every key you can pick has a code on Mac, Windows and Linux', () => {
  for (const k of Store.KEYS) {
    assert.ok(Number.isInteger(Keys.MAC[k]), `Mac code for ${k}`);
    assert.ok(Number.isInteger(Keys.WIN[k]), `Windows code for ${k}`);
    assert.ok(typeof Keys.X11[k] === 'string', `Linux name for ${k}`);
  }
  assert.strictEqual(Keys.MAC.space, 49);
  assert.strictEqual(Keys.WIN.w, 0x57);
  assert.strictEqual(Keys.WIN.left, 0x25);
});

test('every key that goes down comes back up', () => {
  for (const action of Store.ACTIONS) {
    const steps = Keys.steps({ action, key: 'q' });
    const held = new Set();
    for (const s of steps) if (s.key) (s.down ? held.add(s.key) : held.delete(s.key));
    assert.strictEqual(held.size, 0, action);
  }
  assert.deepStrictEqual(Keys.steps({ action: 'wiggle' }).filter((s) => s.mouse).map((s) => s.mouse).reduce((a, b) => a + b, 0), 0, 'the mouse ends where it started');
});

test('the same steps in each platform\'s words', () => {
  const jump = Keys.steps({ action: 'jump' });
  assert.deepStrictEqual(Keys.forMac(jump), [{ k: 49, d: true, w: 120 }, { k: 49, d: false, w: 0 }]);
  assert.deepStrictEqual(Keys.forWin(jump), [{ vk: 0x20, down: true, wait: 120 }, { vk: 0x20, down: false, wait: 0 }]);
  assert.deepStrictEqual(Keys.forX11(jump), ['keydown', 'space', 'sleep', '0.12', 'keyup', 'space']);
  assert.deepStrictEqual(Keys.forX11(Keys.steps({ action: 'wiggle' })).slice(0, 4), ['mousemove_relative', '--', '12', '0']);
  assert.strictEqual(Keys.described({ action: 'key', key: 'left' }), 'pressed ←');
});

test("the Mac's key-press script is valid JavaScript", () => {
  assert.doesNotThrow(() => new Function(Press.JXA)); // eslint-disable-line no-new-func
  assert.match(Press.JXA, /AXIsProcessTrusted/);
});

test("the Windows script gets the job safely, even with quotes in it", () => {
  const job = { target: 'roblox', steps: Keys.forWin(Keys.steps({ action: 'jump' })), note: "it's" };
  const script = Press.WIN_PS.replace("'__JOB__'", () => `'${Press.psQuote(JSON.stringify(job))}'`);
  assert.strictEqual(Press.WIN_PS.split('__JOB__').length, 2, 'the job goes in exactly one place');
  const m = /\$job = '((?:[^']|'')*)' \| ConvertFrom-Json/.exec(script);
  assert.ok(m, 'the job sits in one single-quoted string');
  assert.deepStrictEqual(JSON.parse(m[1].replace(/''/g, "'")), job);
  const back = Buffer.from(Press.encoded(script), 'base64').toString('utf16le');
  assert.strictEqual(back, script);
  assert.ok(!/\$\{|\?\.|=>/.test(Press.WIN_PS.slice(Press.WIN_PS.indexOf("@'"), Press.WIN_PS.indexOf("'@"))), 'the C# is plain enough for Windows PowerShell 5');
});

test('the polite wait waits for a pause, but not forever', async () => {
  let n = 0;
  const t0 = Date.now();
  await Press.waitForPause(async () => (n++ < 2 ? 0.5 : 10), { quiet: 3, most: 10000 });
  assert.strictEqual(n, 3);
  assert.ok(Date.now() - t0 >= 1300);
  await Press.waitForPause(async () => null);
});

test('Linux explains what it needs', async () => {
  const save = { ...process.env };
  process.env.XDG_SESSION_TYPE = 'wayland'; delete process.env.DISPLAY;
  assert.strictEqual((await Press.linux.check()).kind, 'wayland');
  process.env.XDG_SESSION_TYPE = 'x11';
  assert.strictEqual((await Press.linux.check()).kind, 'display');
  process.env.DISPLAY = ':0'; process.env.PATH = '/nonexistent';
  assert.strictEqual((await Press.linux.check()).kind, 'xdotool');
  Object.assign(process.env, save);
  if (!save.DISPLAY) delete process.env.DISPLAY;
});
