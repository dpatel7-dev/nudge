'use strict';
// The timer: every few minutes, one nudge, for as long as you asked. Then, if
// you picked it, sleep or shut down after a minute you can cancel.
//
//   idle → running ⇄ paused → (finishing: the minute before sleep/shut down) → done
//
// Times are kept as clock times (not countdowns), so if the computer naps
// anyway, nudge catches up the moment it wakes instead of drifting.

const Store = require('./store');
const Keys = require('./keys');

const MIN = 60000;
const FIRST = 5000;        // the first nudge comes 5 seconds after Start, so you can see it work
const AFTER_WAIT = 60000;  // a minute to cancel before sleeping or shutting down
const LOG = 30;

class Session {
  constructor({ driver, holder, power, store = Store, now = () => Date.now(), afterWait = AFTER_WAIT, first = FIRST } = {}) {
    this.driver = driver;
    this.holder = holder;
    this.power = power;
    this.store = store;
    this.now = now;
    this.afterWait = afterWait;
    this.first = first;
    this.settings = store.loadSettings();
    this.phase = 'idle';
    this.problem = null;
    this.checkedAt = 0;
    this.warn = null;
    this.tryResult = null;
    this.busy = false;
    this.waiting = false;
    this.listeners = [];
    this.reset();
  }

  reset() {
    this.startedAt = null; this.endsAt = null; this.nextAt = null; this.pausedAt = null;
    this.afterAt = null; this.endedAt = null; this.endNote = null;
    this.count = 0; this.missed = 0; this.last = null; this.log = [];
  }

  onChange(fn) { this.listeners.push(fn); }
  changed() { for (const fn of this.listeners) { try { fn(this); } catch { /* a listener's problem */ } } }

  // ── can nudge press keys here? ──
  async check({ force = false } = {}) {
    if (!force && this.problem === null && this.checkedAt) return this.problem;
    if (!force && Date.now() - this.checkedAt < 3000) return this.problem;
    this.checkedAt = Date.now();
    let c;
    try { c = await this.driver.check(); } catch (e) { c = { ok: false, kind: 'error', problem: e.message }; }
    const had = this.problem;
    this.problem = c.ok ? null : { kind: c.kind || 'error', text: c.problem, fix: c.fix || '' };
    if (!!had !== !!this.problem) this.changed();
    return this.problem;
  }

  // ── what you can do ──
  async set(partial = {}) {
    const live = this.phase === 'running' || this.phase === 'paused' || this.phase === 'finishing';
    const next = { ...this.settings };
    for (const k of ['awake', 'after']) if (k in partial) next[k] = partial[k];
    if (!live) for (const k of ['every', 'forMin', 'action', 'key', 'target']) if (k in partial) next[k] = partial[k];
    const before = this.settings;
    this.settings = this.store.clean(next);
    this.store.saveSettings(this.settings);
    if (live && this.settings.awake !== before.awake) this.settings.awake ? this.holder.on() : this.holder.off();
    if (this.settings.after !== before.after) await this.prepareAfter();
    if (this.phase === 'finishing' && this.settings.after === 'nothing') this.end('Time\'s up.');
    this.changed();
    return this.settings;
  }

  async prepareAfter() {
    this.warn = null;
    if (this.settings.after === 'shutdown') {
      const p = await this.power.prepare('shutdown');
      if (!p.ok) this.warn = p.note;
    }
  }

  async start(settings) {
    if (this.phase === 'running' || this.phase === 'paused' || this.starting) throw new Error('nudge is already going. Stop it first.');
    this.starting = true;
    try { await this.begin(settings); } finally { this.starting = false; }
  }

  async begin(settings) {
    if (this.phase === 'finishing') this.end(this.cancelNote());
    if (settings) {
      this.settings = this.store.clean({ ...this.settings, ...settings });
      this.store.saveSettings(this.settings);
    }
    const p = await this.check({ force: true });
    if (p && p.kind !== 'error') throw new Error(p.text + (p.fix ? ' ' + p.fix : ''));
    await this.prepareAfter();
    this.reset();
    const t = this.now();
    this.phase = 'running';
    this.startedAt = t;
    this.endsAt = this.settings.forMin ? t + this.settings.forMin * MIN : null;
    this.nextAt = t + this.first;
    if (this.settings.awake) this.holder.on();
    this.changed();
  }

  pause() {
    if (this.phase !== 'running') return;
    this.phase = 'paused';
    this.pausedAt = this.now();
    this.changed();
  }

  resume() {
    if (this.phase !== 'paused') return;
    const gap = this.now() - this.pausedAt;
    this.nextAt += gap;
    if (this.endsAt) this.endsAt += gap;
    this.pausedAt = null;
    this.phase = 'running';
    this.changed();
  }

  stop() {
    if (this.phase === 'idle' || this.phase === 'done') return;
    if (this.phase === 'finishing') return this.end(this.cancelNote());
    this.end('Stopped.');
  }

  /** In the minute before sleep or shut down: don't. */
  cancelAfter() { if (this.phase === 'finishing') this.end(this.cancelNote()); }
  cancelNote() { return `Time's up. You cancelled the ${this.settings.after === 'shutdown' ? 'shut down' : 'sleep'}.`; }
  /** In the minute before sleep or shut down: do it now. */
  afterNow() { if (this.phase === 'finishing') { this.afterAt = this.now(); this.tick(); } }

  end(note) {
    this.phase = 'done';
    this.endedAt = this.now();
    this.endNote = note;
    this.nextAt = null;
    this.pausedAt = null;
    this.afterAt = null;
    this.holder.off();
    this.changed();
  }

  /** One nudge right now (the "Nudge now" and "Try one now" buttons). */
  async nudgeNow() {
    if (this.busy) return this.last || this.tryResult;
    return this.nudge({ manual: true });
  }

  async nudge({ manual = false } = {}) {
    this.busy = true;
    this.waiting = false;
    this.changed();
    const settings = { ...this.settings };
    const run = this.phase === 'running' || this.phase === 'paused' ? this.startedAt : null; // which session this nudge belongs to
    const onWait = () => { this.waiting = true; this.changed(); };
    let r;
    try { r = await this.driver.press(settings, { polite: !manual, onWait }); } catch (e) { r = { ok: false, note: e.message }; }
    this.busy = false;
    this.waiting = false;
    const entry = { at: this.now(), ok: !!r.ok, missed: !!r.missed, what: Keys.described(settings), note: r.note || '' };
    if (r.ok) { try { this.store.addAllTime(1); } catch { /* not saved: fine */ } }
    if (r.denied) await this.check({ force: true });
    else if (r.ok && this.problem) await this.check({ force: true });
    const live = run !== null && run === this.startedAt; // (still counts if you pressed Stop while Tock was tapping)
    if (live) {
      if (r.ok) this.count++; else this.missed++;
      this.last = entry;
      this.log.unshift(entry);
      this.log.length = Math.min(this.log.length, LOG);
      if (this.phase === 'running') this.nextAt = this.now() + settings.every * MIN;
    } else {
      this.tryResult = entry;
    }
    this.changed();
    return entry;
  }

  /** Called every second. */
  async tick() {
    const t = this.now();
    if (this.phase === 'running' && !this.busy) {
      if (this.endsAt && t >= this.endsAt) return this.timeUp();
      if (this.nextAt && t >= this.nextAt) {
        await this.nudge();
        if (this.phase === 'running' && this.endsAt && this.now() >= this.endsAt) this.timeUp();
      }
      return undefined;
    }
    if (this.phase === 'finishing' && t >= this.afterAt) {
      const what = this.settings.after;
      this.end('Time\'s up.');
      const r = await this.power.act(what);
      this.endNote = `Time's up. ${r.note}`;
      this.changed();
    }
    return undefined;
  }

  timeUp() {
    if (this.settings.after === 'nothing') return this.end('Time\'s up.');
    this.phase = 'finishing';
    this.nextAt = null;
    this.afterAt = this.now() + this.afterWait;
    this.changed();
    return undefined;
  }

  /** Everything the window and the stats corner show. */
  state() {
    return {
      phase: this.phase, settings: this.settings, now: this.now(),
      startedAt: this.startedAt, endsAt: this.endsAt, nextAt: this.nextAt, pausedAt: this.pausedAt,
      afterAt: this.afterAt, endedAt: this.endedAt, endNote: this.endNote,
      count: this.count, missed: this.missed, last: this.last, log: this.log.slice(0, 8), tried: this.tryResult,
      busy: this.busy, waiting: this.waiting, allTime: this.store.allTime(), awake: this.holder.status(),
      problem: this.problem, warn: this.warn, host: this.driver.host(), platform: process.platform, version: this.store.VERSION,
    };
  }
}

/** "3:05", "1:02:09" */
function clock(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
/** "1 h 20 min", "45 min", "under a minute" */
function span(ms) {
  if (ms < MIN) return 'under a minute';
  const m = Math.round(ms / MIN);
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}

module.exports = { Session, clock, span, MIN, FIRST, AFTER_WAIT };
