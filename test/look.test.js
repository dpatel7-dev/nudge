'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Tock = require('../src/tock');
const Sprite = require('../src/sprite');

test("Tock's pictures are whole, with ink for every colour", () => {
  assert.strictEqual(Tock.BIG.length, 17);
  for (const r of Tock.BIG) assert.strictEqual(r.length, 26);
  for (const r of Tock.MINI) assert.strictEqual(r.length, Tock.MINI[0].length);
  for (const r of [...Tock.BIG, ...Tock.MINI]) for (const ch of r) assert.ok(ch === '.' || Tock.INK[ch], `ink for ${ch}`);
  assert.ok(Sprite.draw(Tock.BIG, Tock.INK).length === 9);
});

test("the window's Tock is the same Tock", () => {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'sprites.js'), 'utf8'), box);
  const t = JSON.parse(JSON.stringify(box.window.TOCK));
  assert.deepStrictEqual(t.big, Tock.BIG);
  assert.deepStrictEqual(t.mini, Tock.MINI);
  assert.deepStrictEqual(t.ink, Tock.INK);
  assert.strictEqual(t.bird.length, 16);
  for (const r of t.bird) for (const ch of r) assert.ok(ch === '.' || t.ink[ch]);
});

test('the page scripts are valid', () => {
  for (const f of ['nudge.js', 'scene.js']) assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(__dirname, '..', 'web', f), 'utf8')), f);
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'nudge.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'web', 'nudge.js'), 'utf8');
  for (const [, id] of js.matchAll(/\$\('([a-zA-Z]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), `the page has #${id}`);
});
