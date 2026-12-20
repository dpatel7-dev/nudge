'use strict';
// Sleep or shut down when the time is up. None of these need an administrator.
//
//   Mac      sleep: pmset sleepnow · shut down: asks macOS (System Events) to
//            shut down, the same as  > Shut Down (apps can still ask to save)
//   Windows  sleep: Windows' own suspend · shut down: shutdown /s
//   Linux    systemctl suspend · systemctl poweroff

const { run } = require('./press');

const OSA = (line) => ['osascript', ['-e', line]];

function commands(what, platform = process.platform) {
  if (platform === 'darwin') {
    if (what === 'sleep') return ['pmset', ['sleepnow']];
    if (what === 'shutdown') return OSA('tell application "System Events" to shut down');
  } else if (platform === 'win32') {
    if (what === 'sleep') {
      return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        'Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, $false, $false)']];
    }
    if (what === 'shutdown') return ['shutdown.exe', ['/s', '/t', '0', '/c', 'nudge: your time was up, so the computer is shutting down.']];
  } else {
    if (what === 'sleep') return ['systemctl', ['suspend']];
    if (what === 'shutdown') return ['systemctl', ['poweroff']];
  }
  return null;
}

/** Sleep or shut down now. → { ok, note } */
async function act(what, { runner = run, platform = process.platform } = {}) {
  const c = commands(what, platform);
  if (!c) return { ok: true, note: 'Nothing to do.' };
  const r = await runner(c[0], c[1], { timeout: 30000 });
  if (r.code === 0) return { ok: true, note: what === 'sleep' ? 'nudge put the computer to sleep.' : 'nudge shut the computer down.' };
  const why = String(r.err || r.out || '').trim().split(/\r?\n/).pop();
  if (platform === 'darwin' && what === 'shutdown' && /-1743|not allowed|not authori[sz]ed/i.test(why)) {
    return { ok: false, note: "macOS didn't let nudge shut down. Allow it in System Settings → Privacy & Security → Automation (your terminal app → System Events)." };
  }
  return { ok: false, note: `nudge couldn't ${what === 'sleep' ? 'put the computer to sleep' : 'shut the computer down'}${why ? ` (${why})` : ''}.` };
}

/**
 * On a Mac, shutting down goes through System Events, and macOS asks you once
 * whether that's okay. This asks now (while you're here to click OK), instead
 * of at the end when nobody is there. → { ok, note }
 */
async function prepare(what, { runner = run, platform = process.platform } = {}) {
  if (platform !== 'darwin' || what !== 'shutdown') return { ok: true };
  const r = await runner('osascript', ['-e', 'tell application "System Events" to get name of current user'], { timeout: 90000 });
  if (r.code === 0) return { ok: true };
  return { ok: false, note: "macOS said no to nudge shutting the Mac down. To allow it: System Settings → Privacy & Security → Automation → your terminal app → turn on System Events. Sleep works without it." };
}

module.exports = { act, prepare, commands };
