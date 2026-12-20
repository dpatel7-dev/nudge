// Writes web/sprites.js from src/tock.js:  node tools/sprites.js
const T = require('../src/tock');
// Tock without the tree, for the window's scene (the scene draws its own tree):
// rows 1-16, columns 9-20 of the big picture. The beak's tip is the last column.
const bird = T.BIG.slice(1).map((r) => r.slice(9, 21).split('').map((c, i) => (i < 11 ? c : c === 'B' ? 'B' : '.')).join(''));
const out = "// Tock, nudge's woodpecker, for the window (made from src/tock.js: keep them the same).\n" +
  'window.TOCK = ' + JSON.stringify({ big: T.BIG, mini: T.MINI, bird, ink: T.INK }, null, 1) + ';\n';
require('fs').writeFileSync(require('path').join(__dirname, '..', 'web', 'sprites.js'), out);
console.log(bird.join('\n'));
