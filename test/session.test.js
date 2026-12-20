'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.NUDGE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nudge-test-'));
const Store = require('../src/store');
const { Session, clock, span, MIN } = require('../src/session');
const Press = require('../src/press');

function rig(opts = {}) {
  let t = 1_800_000_000_000;
  const h = { held: false, on() { h.held = true; return h.status(); }, off() { h.held = false; return h.status(); }, status() { return { on: h.held, how: h.held ? 'test' : null, problem: null }; } };
  const acts = [];
  const power = { prepare: async () => (opts.prepare || { ok: true }), act: async (what) => { acts.push(what); return { ok: true, note: `did ${what}.` }; } };
  const driver = opts.driver || Press.pretend(opts.pretend);
  const s = new Session({ driver, holder: h, power, now: () => t, afterWait: 60000, first: 5000 });
  const run = async (ms) => { const until = t + ms; while (t < until) { t += 1000; await s.tick(); } };
  return { s, h, acts, driver, run, advance: (ms) => { t += ms; }, now: () => t };
}

test('settings are cleaned up and remembered', () => {
  const c = Store.clean({ every: 900, forMin: -5, action: 'dance', key: 'Escape', target: 'moon', awake: 0, after: 'explode' });
  assert.deepStrictEqual(c, { every: 60, forMin: 0, action: 'jump', key: 'e', target: 'roblox', awake: false, after: 'nothing' });
  Store.saveSettings({ every: 7, forMin: 90, action: 'key', key: 'Q', target: 'front', awake: true, after: 'sleep' });
  assert.deepStrictEqual(Store.loadSettings(), { every: 7, forMin: 90, action: 'key', key: 'q', target: 'front', awake: true, after: 'sleep' });
});

test('nudges every few minutes for as long as you asked, then stops and lets the computer sleep again', async () => {
  const { s, h, run, driver } = rig();
  await s.start({ every: 5, forMin: 30, action: 'jump', target: 'roblox', awake: true, after: 'nothing' });
  assert.strictEqual(s.phase, 'running');
  assert.strictEqual(h.held, true, 'kept awake while it runs');
  await run(6000);
  assert.strictEqual(s.count, 1, 'the first one comes right after Start');
  assert.strictEqual(driver.log[0].opts.polite, true, 'waits for a pause in your typing');
  await run(30 * MIN);
  assert.strictEqual(s.phase, 'done');
  assert.strictEqual(s.endNote, "Time's up.");
  assert.strictEqual(s.count, 6, '5 s, then every 5 min until 30 min: 6 nudges');
  assert.strictEqual(h.held, false, 'the awake hold ends with it');
});

test('"until I stop it" keeps going until Stop', async () => {
  const { s, h, run } = rig();
  await s.start({ every: 2, forMin: 0, awake: true, after: 'sleep' });
  assert.strictEqual(s.endsAt, null);
  await run(61 * MIN);
  assert.strictEqual(s.phase, 'running');
  assert.strictEqual(s.count, 31);
  s.stop();
  assert.strictEqual(s.phase, 'done');
  assert.strictEqual(s.endNote, 'Stopped.');
  assert.strictEqual(h.held, false);
});

test('sleep or shut down waits a minute you can cancel', async () => {
  const a = rig();
  await a.s.start({ every: 5, forMin: 10, after: 'sleep' });
  await a.run(10 * MIN);
  assert.strictEqual(a.s.phase, 'finishing');
  await a.run(30000);
  assert.deepStrictEqual(a.acts, [], 'nothing yet');
  a.s.cancelAfter();
  assert.strictEqual(a.s.phase, 'done');
  assert.match(a.s.endNote, /cancelled the sleep/);
  await a.run(2 * MIN);
  assert.deepStrictEqual(a.acts, [], 'cancelled means cancelled');

  const b = rig();
  await b.s.start({ every: 5, forMin: 10, after: 'shutdown' });
  await b.run(10 * MIN + 61000);
  assert.deepStrictEqual(b.acts, ['shutdown']);
  assert.strictEqual(b.s.endNote, "Time's up. did shutdown.");

  const c = rig();
  await c.s.start({ every: 5, forMin: 10, after: 'sleep' });
  await c.run(10 * MIN + 2000);
  c.s.afterNow();
  await c.run(1000);
  assert.deepStrictEqual(c.acts, ['sleep'], '"Sleep now" does it now');
});

test('stopping early never sleeps or shuts down', async () => {
  const { s, acts, run } = rig();
  await s.start({ every: 5, forMin: 10, after: 'shutdown' });
  await run(3 * MIN);
  s.stop();
  await run(20 * MIN);
  assert.deepStrictEqual(acts, []);
});

test('pressing Start twice quickly starts once', async () => {
  const { s } = rig();
  const results = await Promise.allSettled([s.start({ every: 5 }), s.start({ every: 5 })]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.strictEqual(s.phase, 'running');
});

test('pause holds the clock still', async () => {
  const { s, run } = rig();
  await s.start({ every: 5, forMin: 20, after: 'nothing' });
  await run(6000);
  const next = s.nextAt, ends = s.endsAt;
  s.pause();
  await run(15 * MIN);
  assert.strictEqual(s.count, 1, 'no nudges while paused');
  s.resume();
  assert.strictEqual(s.nextAt, next + 15 * MIN);
  assert.strictEqual(s.endsAt, ends + 15 * MIN);
  assert.strictEqual(s.phase, 'running');
});

test('a missed nudge (Roblox not open) is counted, and it keeps trying', async () => {
  const { s, run } = rig({ pretend: { roblox: false } });
  await s.start({ every: 5, forMin: 15, target: 'roblox' });
  await run(11 * MIN);
  assert.strictEqual(s.count, 0);
  assert.strictEqual(s.missed, 3);
  assert.match(s.last.note, /Roblox isn't open/);
  assert.strictEqual(s.state().log.length, 3);
});

test("won't start when it can't press keys, and says why", async () => {
  const { s } = rig({ pretend: { fail: 'permission' } });
  await assert.rejects(() => s.start({}), /Pretend permission problem/);
  assert.strictEqual(s.phase, 'idle');
  assert.strictEqual(s.state().problem.kind, 'permission');
});

test('"Try one now" works before Start, and "Nudge now" restarts the wait', async () => {
  const { s, run, now, driver } = rig();
  const e = await s.nudgeNow();
  assert.strictEqual(e.ok, true);
  assert.strictEqual(s.state().tried.ok, true);
  assert.strictEqual(s.count, 0, 'a try before Start is not part of a session');
  assert.strictEqual(driver.log[0].opts.polite, false, 'a button press goes right away');
  await s.start({ every: 10, forMin: 60 });
  await run(3 * MIN);
  await s.nudgeNow();
  assert.strictEqual(s.count, 2);
  assert.strictEqual(s.nextAt, now() + 10 * MIN);
});

test('only "keep awake" and "when the time\'s up" change while it runs', async () => {
  const { s, h } = rig();
  await s.start({ every: 5, forMin: 60, awake: true, after: 'nothing' });
  await s.set({ every: 1, action: 'step', awake: false, after: 'sleep' });
  assert.strictEqual(s.settings.every, 5);
  assert.strictEqual(s.settings.action, 'jump');
  assert.strictEqual(s.settings.after, 'sleep');
  assert.strictEqual(h.held, false, 'turning "keep awake" off lets go right away');
  await s.set({ awake: true });
  assert.strictEqual(h.held, true);
});

test('a Mac that says no to shutting down shows a warning', async () => {
  const { s } = rig({ prepare: { ok: false, note: 'macOS said no' } });
  await s.set({ after: 'shutdown', forMin: 30 });
  assert.strictEqual(s.state().warn, 'macOS said no');
  await s.set({ after: 'sleep' });
  assert.strictEqual(s.state().warn, null);
});

test('clock and span words', () => {
  assert.strictEqual(clock(65000), '1:05');
  assert.strictEqual(clock(3723000), '1:02:03');
  assert.strictEqual(span(30000), 'under a minute');
  assert.strictEqual(span(80 * MIN), '1 h 20 min');
  assert.strictEqual(span(120 * MIN), '2 h');
});
