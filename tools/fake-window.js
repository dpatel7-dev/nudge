'use strict';
// A pretend Windows window for the tests: it talks to nudge the way src/win/Window.cs does.
const rl = require('readline').createInterface({ input: process.stdin });
const say = (m) => process.stdout.write(JSON.stringify(m) + '\n');
let states = 0, step = 0;
const seen = [];
rl.on('line', (line) => {
  const m = JSON.parse(line);
  seen.push(m.t);
  if (m.t === 'init') {
    if (!m.tock || !m.tock.bird.length || !m.tock.ink.R) { process.stderr.write('no Tock in init'); process.exit(3); }
    say({ t: 'ready' });
  } else if (m.t === 'state') {
    states++;
    if (step === 0) { step = 1; say({ action: 'set', settings: { every: 7, forMin: 30, action: 'key', key: 'q', target: 'front', awake: false, after: 'nothing' } }); say({ action: 'now' }); }
    else if (step === 1 && m.s.tried) { step = 2; say({ action: 'nonsense' }); }
  } else if (m.t === 'error' && step === 2) {
    step = 3;
    say({ pref: { stats: true } });
    say({ t: 'closed' });
    setTimeout(() => process.exit(0), 50);
  } else if (m.t === 'front') say({ t: 'fronted' });
  else if (m.t === 'close') process.exit(0);
});
