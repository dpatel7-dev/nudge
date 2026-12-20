'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.NUDGE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nudge-serve-'));
const { Session } = require('../src/session');
const Press = require('../src/press');
const { serve } = require('../src/serve');

test("the window's page and buttons, and nobody else's", async () => {
  const h = { held: false, on() { h.held = true; }, off() { h.held = false; }, status() { return { on: h.held, how: null, problem: null }; } };
  const session = new Session({ driver: Press.pretend(), holder: h, power: { prepare: async () => ({ ok: true }), act: async () => ({ ok: true, note: 'x' }) } });
  let quit = false;
  const srv = await serve({ session, port: 0, onQuit: () => { quit = true; } });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const page = await (await fetch(base + '/')).text();
    assert.match(page, /<title>nudge<\/title>/);
    const token = JSON.parse(/<script id="config" type="application\/json">(.*?)<\/script>/.exec(page)[1]).token;
    assert.ok(token.length > 10);
    for (const f of ['nudge.css', 'nudge.js', 'scene.js', 'sprites.js', 'favicon.svg', 'look.js']) assert.strictEqual((await fetch(`${base}/${f}`)).status, 200, f);
    assert.strictEqual((await fetch(base + '/../package.json')).status, 404);

    assert.strictEqual((await fetch(base + '/api/state')).status, 403, 'no token, no answer');
    assert.strictEqual((await fetch(base + '/api/state', { headers: { 'x-nudge': token, origin: 'https://evil.example' } })).status, 403, 'other websites are turned away');

    const call = (action, extra = {}) => fetch(base + '/api/do', { method: 'POST', headers: { 'x-nudge': token, 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) }).then((r) => r.json());
    let r = await call('start', { settings: { every: 3, forMin: 60, awake: true } });
    assert.strictEqual(r.state.phase, 'running');
    assert.strictEqual(h.held, true);
    r = await call('now');
    assert.strictEqual(r.state.count, 1);
    r = await call('pause');
    assert.strictEqual(r.state.phase, 'paused');
    r = await call('start');
    assert.match(r.error, /already going/);
    r = await call('stop');
    assert.strictEqual(r.state.phase, 'done');
    assert.strictEqual(h.held, false);
    r = await call('dance');
    assert.match(r.error, /doesn't know/);
    const st = await (await fetch(base + '/api/state', { headers: { 'x-nudge': token } })).json();
    assert.strictEqual(st.count, 1);
    await call('quit');
    await new Promise((res) => setTimeout(res, 250));
    assert.strictEqual(quit, true);
  } finally {
    await srv.close();
  }
});
