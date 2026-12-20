'use strict';
// Tock, nudge's woodpecker, holding on to a tree. Every letter is one pixel and
// '.' is see-through. Tock taps the tree every few minutes, so you don't get
// kicked for being away.

const BIG = [
  '....................TTtTTT',
  '.............rRRr...TtTTtT',
  '............rRRRRRr.TTTtTT',
  '...........GRRRRRRR.TtTTTt',
  '..........GGGRRRRRR.TTtTTT',
  '..........GGCCCECCBBBtTTtT',
  '..........GGGCCCKKbbTTTtTT',
  '..........GGGGgGCCC.TtTTTt',
  '.........GGgGGgGCCCCTTtTTT',
  '.........GgGGgGGCCCFTtTTtT',
  '.........GGgGGgGCCCCTTTtTT',
  '.........YGGgGGGCCCFTtTTTt',
  '..........YYGGGGCCCCTTtTTT',
  '...........YYgGGCCC.TtTTtT',
  '.............ggGgCg.TTTtTT',
  '...............gggg.TtTTTt',
  '.................gg.TTtTTT',
];

// the small picture, made of whole cells (macOS Terminal)
const MINI = [
  '.....rRr..Tt',
  '....rRRRRrTT',
  '...GGCECCBBt',
  '...GGGCCKbtT',
  '..GgGGgCCFTT',
  '..GgGgGCCCTt',
  '..YYGGCCCFTT',
  '....YgggC.tT',
  '......ggg.TT',
];

const INK = { R: '#e5484d', r: '#b8323a', G: '#6fbf62', g: '#3f8a45', Y: '#d9e35a', C: '#eef0d0', K: '#1d2420', E: '#1d2420', B: '#6b717c', b: '#454a53', F: '#8a9099', T: '#8a6a4f', t: '#5e4634' };

module.exports = { BIG, MINI, INK, NAME: 'Tock', COLOR: '#5ccf98' };
