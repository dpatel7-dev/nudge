'use strict';
// What each action presses, and what each key is called on a Mac, on Windows
// and on Linux.
//
// An action is a short list of steps: a key going down or up, the mouse moving
// a little, or a short wait. Every key that goes down comes back up.

// macOS virtual key codes (the same on every Mac keyboard layout's physical keys)
const MAC = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, 9: 25, 7: 26, 8: 28, 0: 29, o: 31, u: 32, i: 34, p: 35, l: 37, j: 38, k: 40, n: 45, m: 46,
  space: 49, enter: 36, tab: 48, left: 123, right: 124, down: 125, up: 126,
};

// Windows virtual-key codes
const WIN = { space: 0x20, enter: 0x0d, tab: 0x09, left: 0x25, up: 0x26, right: 0x27, down: 0x28 };
for (const ch of 'abcdefghijklmnopqrstuvwxyz') WIN[ch] = ch.toUpperCase().charCodeAt(0);
for (const ch of '0123456789') WIN[ch] = ch.charCodeAt(0);

// names xdotool understands
const X11 = { space: 'space', enter: 'Return', tab: 'Tab', left: 'Left', right: 'Right', up: 'Up', down: 'Down' };
for (const ch of 'abcdefghijklmnopqrstuvwxyz0123456789') X11[ch] = ch;

/** The steps for one nudge, with plain key names. */
function steps(settings) {
  const tap = (k, hold = 120) => [{ key: k, down: true, wait: hold }, { key: k, down: false }];
  switch (settings.action) {
    case 'step': // a little step forward, then back to the same spot
      return [...tap('w', 220), { wait: 140 }, ...tap('s', 220)];
    case 'turn': // turn the camera a little, then back
      return [...tap('left', 160), { wait: 140 }, ...tap('right', 160)];
    case 'wiggle': // the mouse moves a few pixels and back: nothing you'd notice
      return [{ mouse: 12, wait: 60 }, { mouse: -12 }];
    case 'key':
      return tap(settings.key || 'e');
    case 'jump':
    default:
      return tap('space');
  }
}

/** The same steps with each platform's own key codes. */
function forMac(list) { return list.map((s) => (s.key ? { k: MAC[s.key], d: s.down, w: s.wait || 0 } : { m: s.mouse || 0, w: s.wait || 0 })); }
function forWin(list) { return list.map((s) => (s.key ? { vk: WIN[s.key], down: s.down, wait: s.wait || 0 } : { mouse: s.mouse || 0, wait: s.wait || 0 })); }
function forX11(list) {
  // one xdotool command line: keydown space sleep 0.12 keyup space ...
  const args = [];
  for (const s of list) {
    if (s.key) args.push(s.down ? 'keydown' : 'keyup', X11[s.key]);
    else if (s.mouse) args.push('mousemove_relative', '--', String(s.mouse), '0');
    if (s.wait) args.push('sleep', (s.wait / 1000).toFixed(2));
  }
  return args;
}

/** In plain words, for the stats: "jumped", "pressed E", ... */
function described(settings) {
  switch (settings.action) {
    case 'step': return 'stepped';
    case 'turn': return 'turned';
    case 'wiggle': return 'wiggled the mouse';
    case 'key': return `pressed ${label(settings.key)}`;
    default: return 'jumped';
  }
}
const label = (k) => ({ space: 'Space', enter: 'Enter', tab: 'Tab', left: '←', right: '→', up: '↑', down: '↓' }[k] || String(k).toUpperCase());

module.exports = { MAC, WIN, X11, steps, forMac, forWin, forX11, described, label };
