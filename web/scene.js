/* scene.js: Tock's tree, at the edge of a meadow, drawn in big pixels.
 *
 *   day (light mode): a soft blue sky warming toward the hills, the sun,
 *   clouds drifting by, a leaf falling now and then.
 *   night (dark mode): deep blue sky, the moon, stars that twinkle, fireflies.
 *   always: Tock holds on to the big tree on the right. Every nudge, he taps
 *   it (tok tok tok) and wood chips fly. While nudge is paused, he naps.
 *
 * Everything is drawn small and scaled up, so it's crisp pixel art and cheap
 * to draw. It pauses when the window is hidden, and holds still for people
 * who ask for less motion.
 *
 *   const s = Scene.start(canvas, { night: () => true });
 *   s.peck()        Tock taps the tree
 *   s.mood('nap')   'nap' while paused, 'awake' otherwise
 *   s.redraw()      after a light/dark change
 */
(function (root) {
  'use strict';

  var DAY = {
    sky: ['#c9e2f4', '#e4f0f2', '#f8efd9'],
    hills: ['#d3e6c9', '#b3d3a3', '#8fbe7c'], far: '#9fc795',
    grass: '#6aa955', grassDark: '#55934a', tip: '#8fcf6c', flower: ['#ff7a7a', '#ffd34d', '#b18cff', '#ffffff', '#ff9ad5'],
    bark: '#8a6a4f', barkDark: '#5e4634', barkLight: '#a8855f', hole: '#2c2019',
    leaf: ['#3f8a45', '#57a452', '#76be5f', '#9bd178'],
    sun: '#ffd34d', sunRim: '#ffb12e', cloud: '#ffffff', cloudShade: '#e3ebf1',
    fall: ['#7fb35a', '#a6c94b', '#e3b341', '#d9822b'], chip: ['#c7a47a', '#a8855f', '#e2c9a0'],
  };
  var NIGHT = {
    sky: ['#070b18', '#101a36', '#1b3146'],
    hills: ['#16213b', '#111a30', '#0c1324'], far: '#1c2a47',
    grass: '#0b1220', grassDark: '#080d18', tip: '#15223b', flower: null,
    bark: '#2e2a38', barkDark: '#1d1a26', barkLight: '#454056', hole: '#07080d',
    leaf: ['#0e1b2c', '#14283c', '#1c364d', '#27475f'],
    moon: '#f1f0ea', moonShade: '#cfd3d8', star: ['#ffffff', '#dfe6ff', '#ffe8c2', '#cfd8ff'],
    firefly: '#ffd36b', chip: ['#5a4f63', '#463d50', '#77697f'],
  };

  // a small seeded random, so the hills and trees stay put between redraws
  function seeded(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  function start(canvas, opts) {
    opts = opts || {};
    var g = canvas.getContext('2d');
    var night = opts.night || function () { return false; };
    var still = matchMedia('(prefers-reduced-motion: reduce)');
    var T = root.TOCK;
    var P, W, H, ground, trunkX, trunkW, birdX, birdY, canopy, skyC, bg, stars = [], clouds = [], flies = [], leaves = [], chips = [], zs = [];
    var peckAt = -1e9, blinkAt = 0, mood = 'awake', lastZ = 0, raf = 0, last = 0;
    var SCALE = 4;

    function px(c, x, y, w, h) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w || 1, h || 1); }

    function layout() {
      SCALE = innerWidth < 700 ? 3 : 4;
      W = Math.ceil(innerWidth / SCALE); H = Math.ceil(innerHeight / SCALE);
      canvas.width = W; canvas.height = H;
      ground = Math.round(H * 0.88);
      trunkW = Math.max(12, Math.round(W * 0.05));
      trunkX = Math.min(W - trunkW - 6, Math.round(W * 0.87 - trunkW / 2));
      birdX = trunkX - 11;
      birdY = Math.min(ground - 26, Math.round(H * 0.56));
      canopy = { x: trunkX + trunkW / 2, y: Math.round(H * 0.13), r: Math.max(26, Math.min(70, Math.round(W * 0.15))) };
    }

    function build() {
      P = night() ? NIGHT : DAY;
      var rnd = seeded(7);
      skyC = document.createElement('canvas'); skyC.width = W; skyC.height = H;
      var k = skyC.getContext('2d');
      // the sky: three colours, banded the way pixel skies are
      var bands = 14;
      for (var i = 0; i < bands; i++) {
        var t = i / (bands - 1), c = t < 0.5 ? mix(P.sky[0], P.sky[1], t * 2) : mix(P.sky[1], P.sky[2], (t - 0.5) * 2);
        k.fillStyle = c; k.fillRect(0, Math.floor(i * ground / bands), W, Math.ceil(ground / bands) + 1);
      }
      bg = document.createElement('canvas'); bg.width = W; bg.height = H;
      var b = bg.getContext('2d');
      var dot = function (c, x, y, w, h) { b.fillStyle = c; b.fillRect(x, y, w || 1, h || 1); };

      // hills, far to near
      var base = [0.64, 0.71, 0.79];
      for (var l = 0; l < 3; l++) {
        var ph1 = rnd() * 6, ph2 = rnd() * 6, amp = 5 - l;
        for (var x = 0; x < W; x++) {
          var y = Math.round(H * base[l] + Math.sin(x / (40 + l * 9) + ph1) * amp + Math.sin(x / (17 + l * 5) + ph2) * (amp / 2));
          dot(P.hills[l], x, y, 1, H - y);
        }
        // a few small trees on the farthest two hills, away from the big one
        if (l < 2) {
          for (var k = 0; k < 9; k++) {
            var tx = Math.floor(rnd() * W * 0.72), ty = Math.round(H * base[l] + Math.sin(tx / (40 + l * 9) + ph1) * amp + Math.sin(tx / (17 + l * 5) + ph2) * (amp / 2));
            var th = 5 + Math.floor(rnd() * 5) - l, tc = l === 0 ? P.far : P.hills[2];
            for (var r = 0; r < th; r++) { var half = Math.floor((r / th) * (th / 2.6)); dot(tc, tx - half, ty - th + r, half * 2 + 1, 1); }
          }
        }
      }

      // the grass
      dot(P.grass, 0, ground, W, H - ground);
      for (var gx = 0; gx < W; gx++) {
        var hgt = 1 + Math.floor(rnd() * 3);
        if (rnd() < 0.55) dot(P.tip, gx, ground - hgt, 1, hgt);
        if (rnd() < 0.22) dot(P.grassDark, gx, ground + 1 + Math.floor(rnd() * (H - ground - 2)), 1, 1);
        if (P.flower && rnd() < 0.035) { dot(P.flower[Math.floor(rnd() * P.flower.length)], gx, ground - hgt - 1, 1, 1); }
      }

      // the big tree: a branch, the leaves, then the trunk over them
      var cx = canopy.x, cy = canopy.y, R = canopy.r;
      for (var bx = 0; bx < R * 0.9; bx++) dot(P.barkDark, Math.round(cx - bx), Math.round(cy + R * 0.55 - bx * 0.35), 2, 2);
      var blobs = [];
      for (var n = 0; n < 34; n++) {
        var a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R;
        blobs.push([cx + Math.cos(a) * d * 1.2, cy + Math.sin(a) * d * 0.75, 7 + rnd() * (R * 0.32)]);
      }
      blobs.sort(function (p, q) { return p[1] - q[1]; });
      [[0, 0, 0, 0], [1, -1, -1, 2], [2, -2, -3, 5]].forEach(function (pass) {
        blobs.forEach(function (bl) {
          var rr = bl[2] - pass[3];
          if (rr < 2) return;
          for (var yy = -rr; yy <= rr; yy++) for (var xx = -rr; xx <= rr; xx++) {
            if (xx * xx + yy * yy > rr * rr) continue;
            dot(P.leaf[pass[0] + (pass[0] === 2 && yy < -rr * 0.4 ? 1 : 0)], Math.round(bl[0] + xx + pass[1]), Math.round(bl[1] + yy + pass[2]));
          }
        });
      });
      for (var sp = 0; sp < R * R * 0.12; sp++) {
        var a2 = rnd() * Math.PI * 2, d2 = Math.sqrt(rnd()) * R;
        dot(P.leaf[rnd() < 0.5 ? 0 : 3], Math.round(cx + Math.cos(a2) * d2 * 1.1), Math.round(cy + Math.sin(a2) * d2 * 0.7));
      }
      // the trunk, with bark, a hole and roots
      var top = Math.round(cy + R * 0.2);
      for (var yy2 = top; yy2 < ground + 3; yy2++) {
        var flare = Math.max(0, yy2 - (ground - 5));
        var x0 = trunkX - flare, w = trunkW + flare * 2;
        dot(P.bark, x0, yy2, w, 1);
        dot(P.barkDark, x0 + w - 2, yy2, 2, 1);
        dot(P.barkLight, x0 + 1, yy2, 1, 1);
      }
      for (var s2 = 0; s2 < (ground - top) * 0.9; s2++) {
        var sx = trunkX + 2 + Math.floor(rnd() * (trunkW - 4)), sy = top + Math.floor(rnd() * (ground - top)), len = 2 + Math.floor(rnd() * 4);
        dot(rnd() < 0.7 ? P.barkDark : P.barkLight, sx, sy, 1, len);
      }
      var hx = trunkX + Math.round(trunkW / 2) - 2, hy = birdY - 16;
      if (hy > top + 4) { dot(P.barkDark, hx - 1, hy - 1, 5, 6); dot(P.hole, hx, hy, 3, 5); dot(P.hole, hx - 1, hy + 1, 5, 3); }

      // stars or clouds
      var r2 = seeded(11);
      stars = []; clouds = []; flies = [];
      if (night()) {
        var count = Math.round(W * H / 700);
        for (var st = 0; st < count; st++) stars.push({ x: Math.floor(r2() * W), y: Math.floor(r2() * H * 0.58), c: P.star[Math.floor(r2() * 4)], p: r2() * 6, big: r2() < 0.08 });
        for (var f = 0; f < 10; f++) flies.push({ x: r2() * W, y: ground - 4 - r2() * H * 0.25, p: r2() * 6, s: 0.4 + r2() * 0.6 });
      } else {
        for (var cl = 0; cl < 4; cl++) clouds.push({ x: W * (0.25 + cl * 0.2) + r2() * W * 0.1, y: 10 + r2() * H * 0.28, w: 20 + r2() * 24, v: 0.6 + r2() * 0.9 });
      }
    }

    function mix(a, b2, t) {
      var p = parseInt(a.slice(1), 16), q = parseInt(b2.slice(1), 16);
      var r = Math.round(((p >> 16) & 255) + ((((q >> 16) & 255) - ((p >> 16) & 255)) * t));
      var gg = Math.round(((p >> 8) & 255) + ((((q >> 8) & 255) - ((p >> 8) & 255)) * t));
      var bb = Math.round((p & 255) + (((q & 255) - (p & 255)) * t));
      return '#' + ((1 << 24) | (r << 16) | (gg << 8) | bb).toString(16).slice(1);
    }

    function cloud(c) {
      // three round puffs on a flat bottom
      var x = Math.round(c.x), y = Math.round(c.y), w = Math.round(c.w), r1 = Math.max(3, Math.round(w * 0.16)), r2 = Math.max(4, Math.round(w * 0.22));
      var puffs = [[x + r1, y + r2 - r1, r1], [x + Math.round(w * 0.45), y, r2], [x + w - r1, y + r2 - r1 + 1, r1]];
      for (var i = 0; i < puffs.length; i++) {
        var p = puffs[i];
        for (var yy = -p[2]; yy <= 0; yy++) for (var xx = -p[2]; xx <= p[2]; xx++) if (xx * xx + yy * yy <= p[2] * p[2]) px(P.cloud, p[0] + xx, p[1] + yy);
      }
      px(P.cloud, x, y + r2 - 1, w + 1, 2);
      px(P.cloudShade, x + 1, y + r2 + 1, w - 1, 1);
    }

    function sky(t) {
      if (night()) {
        var mx = Math.round(W * 0.13), my = Math.round(H * 0.13);
        for (var yy = -6; yy <= 6; yy++) for (var xx = -6; xx <= 6; xx++) {
          if (xx * xx + yy * yy > 36) continue;
          px((xx - 2) * (xx - 2) + (yy + 1) * (yy + 1) < 30 && xx > 1 ? P.moonShade : P.moon, mx + xx, my + yy);
        }
        stars.forEach(function (s) {
          var tw = still.matches ? 1 : 0.5 + 0.5 * Math.sin(t / 700 + s.p);
          if (tw < 0.25) return;
          g.globalAlpha = 0.45 + tw * 0.55;
          px(s.c, s.x, s.y);
          if (s.big && tw > 0.8) { px(s.c, s.x - 1, s.y); px(s.c, s.x + 1, s.y); px(s.c, s.x, s.y - 1); px(s.c, s.x, s.y + 1); }
          g.globalAlpha = 1;
        });
      } else {
        var sx = Math.round(W * 0.12), sy = Math.round(H * 0.12);
        for (var y2 = -7; y2 <= 7; y2++) for (var x2 = -7; x2 <= 7; x2++) {
          var d = x2 * x2 + y2 * y2;
          if (d <= 49) px(d > 36 ? P.sunRim : P.sun, sx + x2, sy + y2);
        }
        clouds.forEach(function (c) {
          if (!still.matches) { c.x += c.v * 0.05; if (c.x > W + 10) c.x = -c.w - 10; }
          cloud(c);
        });
      }
    }

    function life(t, dt) {
      if (still.matches) return;
      if (night()) {
        flies.forEach(function (f) {
          f.x += Math.sin(t / 1900 + f.p) * 0.08 * f.s; f.y += Math.cos(t / 1500 + f.p) * 0.05 * f.s;
          var glow = 0.5 + 0.5 * Math.sin(t / 500 + f.p * 3);
          if (glow < 0.2) return;
          g.globalAlpha = glow * 0.35; px(P.firefly, f.x - 1, f.y - 1, 3, 3);
          g.globalAlpha = glow; px(P.firefly, f.x, f.y);
          g.globalAlpha = 1;
        });
      } else {
        if (leaves.length < 3 && Math.random() < dt / 9000) {
          leaves.push({ x: canopy.x - canopy.r + Math.random() * canopy.r * 2, y: canopy.y + canopy.r * 0.5, c: P.fall[Math.floor(Math.random() * P.fall.length)], p: Math.random() * 6 });
        }
        leaves = leaves.filter(function (l) {
          l.y += dt * 0.006; l.x += Math.sin(t / 600 + l.p) * 0.12 - 0.03;
          px(l.c, l.x, l.y, 2, 1);
          return l.y < ground;
        });
      }
    }

    function bird(t) {
      var since = t - peckAt;
      var pecking = since >= 0 && since < 660;
      var lean = pecking && Math.floor(since / 110) % 2 === 0 ? 1 : 0;
      var shut = mood === 'nap' || (t > blinkAt && t < blinkAt + 130);
      if (t > blinkAt + 130) blinkAt = t + 2600 + Math.random() * 3800;
      var rows = T.bird;
      for (var y = 0; y < rows.length; y++) {
        var dx = y <= 8 ? lean : 0;
        for (var x = 0; x < rows[y].length; x++) {
          var c = rows[y][x];
          if (c === '.') continue;
          if (shut && (c === 'E' || (y === 4 && x === 5))) c = 'K';
          px(T.ink[c], birdX + x + dx, birdY + y);
        }
      }
      // wood chips
      chips = chips.filter(function (ch) {
        ch.x += ch.vx; ch.y += ch.vy; ch.vy += 0.09;
        px(ch.c, ch.x, ch.y, ch.w, 1);
        return ch.y < ground;
      });
      // naps
      if (mood === 'nap' && !still.matches && t - lastZ > 1500) { zs.push({ x: birdX + 3, y: birdY - 2, born: t }); lastZ = t; }
      zs = zs.filter(function (z) {
        var age = (t - z.born) / 2400;
        if (age > 1) return false;
        var zx = Math.round(z.x - age * 8), zy = Math.round(z.y - age * 10);
        g.globalAlpha = 1 - age;
        var col = night() ? '#cfd8ff' : '#5a6b80';
        px(col, zx, zy, 3, 1); px(col, zx + 1, zy + 1); px(col, zx, zy + 2, 3, 1);
        g.globalAlpha = 1;
        return true;
      });
    }

    function peck() {
      var t = performance.now();
      peckAt = t;
      [0, 220, 440].forEach(function (delay) {
        setTimeout(function () {
          for (var i = 0; i < 3; i++) {
            chips.push({ x: trunkX - 1, y: birdY + 4, vx: -0.4 - Math.random() * 0.8, vy: -0.8 - Math.random() * 0.7, w: Math.random() < 0.5 ? 2 : 1, c: P.chip[Math.floor(Math.random() * P.chip.length)] });
          }
        }, still.matches ? 0 : delay);
      });
      if (!raf) loop(t);
    }

    function draw(t, dt) {
      g.clearRect(0, 0, W, H);
      g.drawImage(skyC, 0, 0);
      sky(t);
      g.drawImage(bg, 0, 0);
      life(t, dt);
      bird(t);
    }

    function loop(now) {
      raf = 0;
      if (document.hidden) return;
      var dt = Math.min(200, now - (last || now));
      if (now - last >= 48 || !last) { last = now; draw(now, dt || 48); }
      raf = requestAnimationFrame(loop);
    }

    function redraw() { layout(); build(); last = 0; draw(performance.now(), 0); if (!raf) raf = requestAnimationFrame(loop); }

    addEventListener('resize', redraw);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && !raf) { last = 0; raf = requestAnimationFrame(loop); } });
    redraw();

    return { peck: peck, redraw: redraw, mood: function (m) { mood = m; } };
  }

  root.Scene = { start: start };
})(window);
