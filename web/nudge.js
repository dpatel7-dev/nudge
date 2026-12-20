'use strict';
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var config = JSON.parse($('config').textContent);
  var st = null;            // the newest state from nudge
  var skew = 0;             // nudge's clock minus this page's clock
  var draft = null;         // the settings shown in the form
  var seen = -1;            // nudges seen so far (to make Tock tap when there's a new one)
  var triedAt = 0;
  var lastTried = null;     // when the last "Try one now" happened
  var closed = false;
  var logKey = '';
  var saveTimer = 0;
  var KEYS = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('').concat(['space', 'enter', 'tab', 'left', 'right', 'up', 'down']);
  var KEYNAME = { space: 'Space', enter: 'Enter', tab: 'Tab', left: '← (left arrow)', right: '→ (right arrow)', up: '↑ (up arrow)', down: '↓ (down arrow)' };

  // ── Tock, in the header and on his tree ──
  (function () {
    var t = window.TOCK, g = $('tock').getContext('2d');
    t.mini.forEach(function (row, y) { for (var x = 0; x < row.length; x++) { var c = row[x]; if (t.ink[c]) { g.fillStyle = t.ink[c]; g.fillRect(x, y, 1, 1); } } });
  })();
  var media = matchMedia('(prefers-color-scheme: dark)');
  var scene = Scene.start($('scene'), { night: function () { return media.matches; } });
  media.addEventListener('change', function () { scene.redraw(); });
  addEventListener('lookchange', function () { scene.redraw(); });

  KEYS.forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = KEYNAME[k] || k.toUpperCase(); $('keyIn').appendChild(o); });

  function api(path, body) {
    return fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'x-nudge': config.token, 'content-type': 'application/json' } : { 'x-nudge': config.token },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().then(function (j) {
        if (j && j.state) take(j.state);
        if (!r.ok) throw new Error(j.error || 'Something went wrong.');
        return j;
      });
    });
  }
  function act(action, extra) {
    $('error').hidden = true;
    var body = Object.assign({ action: action }, extra || {});
    return api('/api/do', body).catch(function (e) { $('error').textContent = e.message; $('error').hidden = false; });
  }

  // ── words and numbers ──
  var now = function () { return Date.now() + skew; };
  function clock(ms) {
    var s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0') : m + ':' + String(r).padStart(2, '0');
  }
  function span(ms) {
    if (ms < 60000) return 'under a minute';
    var m = Math.round(ms / 60000);
    var h = Math.floor(m / 60), r = m % 60;
    return h ? (r ? h + ' h ' + r + ' min' : h + ' h') : r + ' min';
  }
  function at(ms) { return new Date(ms - skew).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  function forWords(min) { return min ? span(min * 60000) : 'until you stop it'; }
  function pressWords(s) {
    return { jump: 'jump', step: 'take a tiny step', turn: 'turn the camera a little', wiggle: 'wiggle the mouse', key: 'press ' + (KEYNAME[s.key] || String(s.key).toUpperCase()).replace(/ \(.*\)$/, '') }[s.action];
  }
  function inWords(s) { return s.target === 'roblox' ? 'in Roblox' : 'in whatever window is in front'; }
  function afterWords(a) { return { nothing: '', sleep: 'sleep', shutdown: 'shut down' }[a]; }

  // ── the form ──
  function setChips(group, value) {
    var box = document.querySelector('[data-group="' + group + '"]');
    var hit = false;
    box.querySelectorAll('button[data-v]').forEach(function (b) {
      var on = String(b.dataset.v) === String(value);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      hit = hit || on;
    });
    var other = box.querySelector('[data-other]');
    if (other) other.classList.toggle('on', !hit);
  }

  function showForm() {
    var s = draft;
    setChips('every', s.every);
    if (document.activeElement !== $('everyIn')) $('everyIn').value = [2, 5, 10, 15].indexOf(s.every) < 0 ? s.every : '';
    setChips('forMin', s.forMin);
    var preset = [30, 60, 120, 240, 0].indexOf(s.forMin) >= 0;
    if (document.activeElement !== $('forH') && document.activeElement !== $('forM')) {
      $('forH').value = preset ? '' : Math.floor(s.forMin / 60);
      $('forM').value = preset ? '' : s.forMin % 60;
    }
    setChips('action', s.action);
    $('keyPick').hidden = s.action !== 'key';
    $('keyIn').value = s.key;
    setChips('target', s.target);
    $('awake').checked = !!s.awake;
    setChips('after', s.after);
    document.querySelectorAll('[data-group="after"] button').forEach(function (b) { b.disabled = !s.forMin && b.dataset.v !== 'nothing'; });

    // the hint under the settings
    var hint = $('hint');
    hint.classList.remove('bad');
    if (s.every >= 20 && s.target === 'roblox') {
      hint.textContent = 'Roblox kicks you after 20 minutes without a key press, so that\'s too long. Pick less than 20.';
      hint.classList.add('bad');
    } else if (s.forMin && s.every * 60 > s.forMin * 60) {
      hint.textContent = 'That\'s longer than the whole time, so there\'d only be the first nudge.';
    } else {
      var times = s.forMin ? Math.floor(s.forMin / s.every) + 1 : 0;
      hint.textContent = 'Tock will ' + pressWords(s) + ' ' + inWords(s) + ' every ' + s.every + ' min ' + (s.forMin ? 'for ' + span(s.forMin * 60000) + ' (about ' + times + ' times)' : 'until you stop him') + '.'
        + (s.target === 'roblox' ? ' If you\'re in another app, he brings Roblox to the front for a moment, then puts you back.' : ' Leave Roblox in front while you\'re away.');
    }
    $('afterHint').hidden = s.after === 'nothing' && !!s.forMin;
    $('afterHint').textContent = !s.forMin ? 'Sleep and shut down are for when there\'s an end time.'
      : s.after === 'sleep' ? 'When the time\'s up, you get a minute to cancel, then the computer sleeps.'
        : s.after === 'shutdown' ? 'When the time\'s up, you get a minute to cancel, then the computer shuts down. Save your work first: apps may ask to save, and that stops it.'
          : '';
  }

  function save(now2) {
    clearTimeout(saveTimer);
    var go = function () { act('set', { settings: draft }); };
    if (now2) go(); else saveTimer = setTimeout(go, 350);
  }

  document.querySelectorAll('.chips').forEach(function (box) {
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-v]');
      if (!b || b.disabled) return;
      var group = box.dataset.group, v = b.dataset.v;
      draft[group] = /^\d+$/.test(v) ? Number(v) : v;
      showForm();
      save(group === 'after');
      if (group === 'action' && v === 'key') $('keyIn').focus();
    });
  });
  $('everyIn').addEventListener('input', function () {
    var n = Math.round(Number(this.value));
    if (n >= 1 && n <= 60) { draft.every = n; showForm(); save(); }
  });
  function forInput() {
    var h = Number($('forH').value) || 0, m = Number($('forM').value) || 0;
    var total = Math.min(24 * 60, Math.max(0, Math.round(h * 60 + m)));
    if (total >= 1) { draft.forMin = total; showForm(); save(); }
  }
  $('forH').addEventListener('input', forInput);
  $('forM').addEventListener('input', forInput);
  document.querySelectorAll('.other[data-other]').forEach(function (o) {
    o.addEventListener('click', function () {
      o.classList.add('editing');
      var i = o.querySelector('input');
      if (i && !o.contains(document.activeElement)) i.focus();
    });
    o.addEventListener('focusout', function () { setTimeout(function () { if (!o.contains(document.activeElement)) o.classList.remove('editing'); }, 0); });
  });
  $('keyIn').addEventListener('change', function () { draft.key = this.value; draft.action = 'key'; showForm(); save(); });
  $('awake').addEventListener('change', function () { draft.awake = this.checked; showForm(); save(true); });

  // ── buttons ──
  // A clicked button lets go of the keyboard straight away, so Tock's Space can never press it by accident.
  document.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && e.detail > 0) setTimeout(function () { b.blur(); }, 0); });
  $('startBtn').addEventListener('click', function () { clearTimeout(saveTimer); act('start', { settings: draft }); });
  $('tryBtn').addEventListener('click', function () {
    $('tryNote').className = 'tryNote'; $('tryNote').textContent = 'Trying…';
    triedAt = Date.now();
    clearTimeout(saveTimer);
    act('set', { settings: draft }).then(function () { return act('now'); });
  });
  $('pauseBtn').addEventListener('click', function () { act(st && st.phase === 'paused' ? 'resume' : 'pause'); });
  $('nowBtn').addEventListener('click', function () { act('now'); });
  $('stopBtn').addEventListener('click', function () { act('stop'); });
  $('cancelBtn').addEventListener('click', function () { act('cancel'); });
  $('afterNowBtn').addEventListener('click', function () { act('after-now'); });
  $('problemBtn').addEventListener('click', function () { act('permission'); });
  $('recheckBtn').addEventListener('click', function () { act('recheck'); });
  $('quitBtn').addEventListener('click', function () {
    if (st && (st.phase === 'running' || st.phase === 'paused') && !confirm('Quit nudge? It stops nudging, and the computer can sleep again.')) return;
    closed = true;
    act('quit').then(function () { $('stats').hidden = true; $('panel').innerHTML = '<p class="lede">nudge is closed. You can close this window.</p>'; });
  });

  // the stats corner: open or closed, remembered
  var openStats = false;
  try { openStats = localStorage.getItem('nudge.stats') === 'open'; } catch (e) { /* not kept */ }
  function corner() {
    $('stats').classList.toggle('open', openStats);
    $('statsBody').hidden = !openStats;
    $('statsTab').setAttribute('aria-expanded', openStats ? 'true' : 'false');
  }
  $('statsTab').addEventListener('click', function () {
    openStats = !openStats;
    try { localStorage.setItem('nudge.stats', openStats ? 'open' : 'closed'); } catch (e) { /* fine */ }
    corner();
  });
  corner();

  // ── showing the state ──
  function take(s) {
    var first = !st;
    st = s;
    skew = s.now - Date.now();
    if (first || !draft) draft = Object.assign({}, s.settings);
    else { draft.awake = s.settings.awake; draft.after = s.settings.after; }
    if (s.phase === 'running' || s.phase === 'paused' || s.phase === 'finishing') draft = Object.assign({}, s.settings);
    var total = s.count + s.missed;
    if (seen >= 0 && total > seen && s.last && s.last.ok) scene.peck();
    seen = total;
    var tried = s.tried ? s.tried.at : 0;
    if (lastTried !== null && tried && tried !== lastTried) {
      if (s.tried.ok) scene.peck();
      if (Date.now() - triedAt < 120000) {
        $('tryNote').className = 'tryNote ' + (s.tried.ok ? 'ok' : 'bad');
        $('tryNote').textContent = s.tried.ok ? '✓ Tock ' + s.tried.what + ' ' + s.tried.note + '.' : '✗ ' + s.tried.note + '.';
      }
    }
    lastTried = tried;
    paint();
  }

  function paint() {
    var s = st, ph = s.phase;
    var live = ph === 'running' || ph === 'paused';
    $('state').dataset.phase = ph;
    $('stateText').textContent = { idle: 'Ready', running: s.busy ? 'Nudging' : 'Running', paused: 'Paused', finishing: 'Time\'s up', done: 'Done' }[ph];
    $('lede').hidden = live || ph === 'finishing';
    scene.mood(ph === 'paused' ? 'nap' : 'awake');

    // problems
    var p = s.problem;
    $('problem').hidden = !p;
    if (p) {
      $('problemText').textContent = p.text;
      $('problemFix').textContent = p.fix;
      $('problemBtn').hidden = p.kind !== 'permission';
    }
    $('warn').hidden = !s.warn;
    $('warn').textContent = s.warn || '';
    var awakeProblem = s.awake && s.awake.problem;
    if (awakeProblem && !s.warn) { $('warn').hidden = false; $('warn').textContent = awakeProblem; }

    // running
    $('run').hidden = !live;
    $('run').classList.toggle('paused', ph === 'paused');
    $('pauseBtn').textContent = ph === 'paused' ? 'Keep going' : 'Pause';
    $('nowBtn').disabled = !!s.busy;

    // the minute before sleep or shut down
    $('ending').hidden = ph !== 'finishing';
    if (ph === 'finishing') {
      var word = s.settings.after === 'sleep' ? 'sleep' : 'shut down';
      $('cancelBtn').textContent = 'Don\'t ' + word;
      $('afterNowBtn').textContent = word === 'sleep' ? 'Sleep now' : 'Shut down now';
    }

    // finished
    $('done').hidden = ph !== 'done';
    if (ph === 'done') {
      var lasted = s.endedAt && s.startedAt ? span(s.endedAt - s.startedAt) : '';
      $('done').textContent = (s.endNote || 'Done.') + ' ' + s.count + ' nudge' + (s.count === 1 ? '' : 's') + (lasted ? ' over ' + lasted : '') + (s.missed ? ', ' + s.missed + ' missed' : '') + '.';
    }

    // the settings: while it runs, only "awake" and "when the time's up" can change
    var locked = live || ph === 'finishing';
    $('fields').hidden = locked;
    $('summary').hidden = !locked;
    if (locked) {
      var x = s.settings;
      $('summary').innerHTML = '';
      var b1 = document.createElement('b'); b1.textContent = pressWords(x).replace(/^./, function (c) { return c.toUpperCase(); }) + ' ' + inWords(x);
      $('summary').appendChild(b1);
      $('summary').appendChild(document.createTextNode(', every ' + x.every + ' min ' + (x.forMin ? 'for ' + span(x.forMin * 60000) : 'until you stop it') + '. Stop to change these.'));
    }
    $('actions').hidden = locked;
    $('startBtn').textContent = ph === 'done' ? 'Start again' : 'Start';
    $('startBtn').disabled = !!(p && p.kind !== 'error');
    $('tryBtn').disabled = !!s.busy;
    $('ver').textContent = 'nudge ' + s.version;
    showForm();
    tick();
    stats();
  }

  function stats() {
    var s = st, t = now(), live = s.phase === 'running' || s.phase === 'paused';
    $('stats').dataset.phase = s.phase;
    var lastWords = s.last ? (s.last.ok ? '✓ ' : '✗ ') + at(s.last.at) : '';
    $('tabText').textContent = live || s.count || s.missed
      ? s.count + ' nudge' + (s.count === 1 ? '' : 's') + (lastWords ? ' · last ' + lastWords : '')
      : 'No nudges yet';
    $('sCount').textContent = s.count;
    $('sMissed').textContent = s.missed;
    $('sLast').textContent = s.last ? at(s.last.at) + ' · ' + (s.last.ok ? s.last.what : 'missed') : '–';
    $('sNext').textContent = s.phase === 'running' && s.nextAt ? (s.busy ? 'now' : at(s.nextAt)) : s.phase === 'paused' ? 'paused' : '–';
    $('sFor').textContent = s.startedAt && (live || s.phase === 'finishing') ? span((s.pausedAt || t) - s.startedAt) : s.startedAt && s.endedAt ? span(s.endedAt - s.startedAt) : '–';
    $('sEnds').textContent = live ? (s.endsAt ? at(s.endsAt) : 'when you stop it') : '–';
    $('sAwake').textContent = s.awake && s.awake.on ? 'On' : s.awake && s.awake.problem ? 'Didn\'t work' : 'Off';
    $('sAll').textContent = Number(s.allTime || 0).toLocaleString();
    var log = $('log');
    var key = (s.log || []).map(function (e) { return e.at; }).join(',');
    if (key === logKey) return;
    logKey = key;
    log.innerHTML = '';
    (s.log || []).forEach(function (e) {
      var li = document.createElement('li');
      li.className = e.ok ? 'yes' : 'no';
      [['t', at(e.at)], ['m', e.ok ? '✓' : '✗'], ['w', e.ok ? e.what + ' ' + e.note : e.note]].forEach(function (p) {
        var sp = document.createElement('span'); sp.className = p[0]; sp.textContent = p[1]; li.appendChild(sp);
      });
      log.appendChild(li);
    });
    log.hidden = !(s.log && s.log.length);
  }

  // the countdown, smooth between updates
  function tick() {
    if (!st) return;
    var s = st, t = now();
    if (s.phase === 'running' || s.phase === 'paused') {
      var ref = s.phase === 'paused' ? s.pausedAt : t;
      var every = s.settings.every * 60000;
      var leftNext = s.nextAt ? s.nextAt - ref : 0;
      var lastOne = s.endsAt && s.nextAt && s.nextAt >= s.endsAt;   // the time's up before another nudge
      if (lastOne) leftNext = s.endsAt - ref;
      $('bigLabel').textContent = s.waiting ? 'Waiting for a pause in your typing…' : s.busy ? 'Tock is tapping…' : lastOne ? (s.phase === 'paused' ? 'Paused. That was the last one. Ends in' : 'That was the last one. Ends in') : s.phase === 'paused' ? 'Paused. Next nudge in' : 'Next nudge in';
      $('bigCount').textContent = s.waiting ? '…' : s.busy ? 'now' : clock(leftNext);
      var cycle = s.count + s.missed === 0 ? Math.max(5000, s.nextAt - s.startedAt) : every;
      $('fill').style.width = Math.max(0, Math.min(100, 100 * (1 - leftNext / cycle))) + '%';
      var bits = [s.count + ' done'];
      if (s.missed) bits.push(s.missed + ' missed');
      if (s.endsAt) bits.push(span(s.endsAt - ref) + ' left', 'ends ' + at(s.endsAt));
      else bits.push('until you stop it');
      $('sub').textContent = bits.join(' · ');
    } else if (s.phase === 'finishing') {
      var word = s.settings.after === 'sleep' ? 'Sleeping' : 'Shutting down';
      $('endCount').textContent = word + ' in ' + clock(s.afterAt - t) + '.';
    }
  }

  var OFFLINE = 'nudge isn\'t answering. Is its terminal window still open? Type nudge there to open it again.';
  function poll() {
    if (closed) return;
    fetch('/api/state', { headers: { 'x-nudge': config.token } })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(function (j) {
        if ($('error').textContent === OFFLINE) $('error').hidden = true;
        take(j);
      }, function () {
        $('error').textContent = OFFLINE;
        $('error').hidden = false;
      })
      .then(function () { if (!closed) setTimeout(poll, st && (st.busy || st.phase === 'finishing') ? 500 : 1000); });
  }
  setInterval(function () { tick(); if (st) stats(); }, 250);
  poll();
})();
