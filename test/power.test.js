'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Power = require('../src/power');
const Awake = require('../src/awake');
const { EventEmitter } = require('events');

test('sleep and shut down use each computer\'s own way, with no administrator', () => {
  assert.deepStrictEqual(Power.commands('sleep', 'darwin'), ['pmset', ['sleepnow']]);
  assert.match(Power.commands('shutdown', 'darwin')[1][1], /System Events" to shut down/);
  assert.deepStrictEqual(Power.commands('shutdown', 'win32').slice(0, 1), ['shutdown.exe']);
  assert.match(Power.commands('sleep', 'win32')[1].join(' '), /SetSuspendState/);
  assert.deepStrictEqual(Power.commands('sleep', 'linux'), ['systemctl', ['suspend']]);
  assert.deepStrictEqual(Power.commands('shutdown', 'linux'), ['systemctl', ['poweroff']]);
  for (const p of ['darwin', 'win32', 'linux']) for (const w of ['sleep', 'shutdown']) assert.ok(!Power.commands(w, p).flat().includes('sudo'));
  assert.strictEqual(Power.commands('nothing', 'linux'), null);
});

test('says plainly when it could not sleep or shut down', async () => {
  const r = await Power.act('sleep', { platform: 'linux', runner: async () => ({ code: 1, out: '', err: 'Access denied' }) });
  assert.deepStrictEqual(r, { ok: false, note: "nudge couldn't put the computer to sleep (Access denied)." });
  const m = await Power.act('shutdown', { platform: 'darwin', runner: async () => ({ code: 1, out: '', err: 'execution error: Not authorized to send Apple events to System Events. (-1743)' }) });
  assert.match(m.note, /Automation/);
  const ok = await Power.act('shutdown', { platform: 'win32', runner: async () => ({ code: 0, out: '', err: '' }) });
  assert.deepStrictEqual(ok, { ok: true, note: 'nudge shut the computer down.' });
});

test('a Mac asks about shutting down while you are still there', async () => {
  const calls = [];
  const runner = async (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { code: 0 }; };
  assert.deepStrictEqual(await Power.prepare('shutdown', { platform: 'darwin', runner }), { ok: true });
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(await Power.prepare('sleep', { platform: 'darwin', runner }), { ok: true });
  assert.deepStrictEqual(await Power.prepare('shutdown', { platform: 'win32', runner }), { ok: true });
  assert.strictEqual(calls.length, 1, 'only the Mac needs to ask');
});

test('keeping awake never changes settings: it holds, and lets go', () => {
  const mac = Awake.plan('darwin', 4242);
  assert.deepStrictEqual(mac.slice(0, 2), ['caffeinate', ['-d', '-i', '-m', '-w', '4242']]);
  const win = Awake.plan('win32', 4242);
  const script = Buffer.from(win[1][win[1].length - 1], 'base64').toString('utf16le');
  assert.match(script, /SetThreadExecutionState\(\[uint32\]2147483651\)/);
  assert.match(script, /Get-Process -Id 4242/);
  for (const p of [mac, win]) assert.ok(!p[1].join(' ').match(/powercfg|pmset (-a|-b|-c)|disablesleep/), 'no settings are changed');
  assert.ok(!Awake.WIN_HOLD(1).includes('powercfg'));

  const kids = [];
  const spawner = () => { const c = new EventEmitter(); c.kill = () => { c.killed = true; c.emit('exit', null); }; kids.push(c); return c; };
  const h = Awake.Holder({ makePlan: () => ['x', [], 'test'], spawner });
  assert.deepStrictEqual(h.on(), { on: true, how: 'test', problem: null });
  h.on();
  assert.strictEqual(kids.length, 1, 'one helper at a time');
  assert.deepStrictEqual(h.off(), { on: false, how: null, problem: null });
  assert.ok(kids[0].killed);

  h.on();
  kids[1].emit('exit', 1);
  assert.match(h.status().problem, /wouldn't stay awake/);
  assert.strictEqual(Awake.Holder({ makePlan: () => null }).on().problem, "This computer doesn't have a way for nudge to keep it awake.");
});
