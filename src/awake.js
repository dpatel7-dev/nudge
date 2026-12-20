'use strict';
// Keeping the computer awake while nudge works, without touching its settings.
//
// nudge never changes your sleep settings. It runs a small helper that tells
// the computer "stay awake for now", the way a video player does while a film
// is on. When the helper stops, the computer goes back to its own settings by
// itself. The helper watches nudge, so even if nudge crashes or the terminal is
// closed, the hold ends and nothing is left changed.
//
//   Mac      caffeinate (built into macOS): keeps the screen and the Mac awake
//   Windows  a tiny PowerShell helper that asks Windows to keep the display on
//   Linux    gnome-session-inhibit or systemd-inhibit, whichever this desktop has

const { spawn, spawnSync } = require('child_process');

const WIN_HOLD = (pid) => `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace NudgeAwake -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
# ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED: stay awake, screen on, until this helper ends
[void][NudgeAwake.Power]::SetThreadExecutionState([uint32]2147483651)
while (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 5 }
`;

const has = (bin) => spawnSync('sh', ['-c', `command -v ${bin}`], { stdio: 'ignore' }).status === 0;
const watch = (pid) => `while kill -0 ${pid} 2>/dev/null; do sleep 5; done`;

/** How this computer is kept awake: [command, args, plain name] or null. */
function plan(platform = process.platform, pid = process.pid) {
  if (platform === 'darwin') return ['caffeinate', ['-d', '-i', '-m', '-w', String(pid)], 'caffeinate'];
  if (platform === 'win32') {
    return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WIN_HOLD(pid), 'utf16le').toString('base64')], 'Windows'];
  }
  if (has('gnome-session-inhibit')) return ['gnome-session-inhibit', ['--inhibit', 'idle:suspend', '--reason', 'nudge is keeping you from being kicked for being away', 'sh', '-c', watch(pid)], 'gnome-session-inhibit'];
  if (has('systemd-inhibit')) return ['systemd-inhibit', ['--what=idle:sleep', '--who=nudge', '--why=Keeping you from being kicked for being away', '--mode=block', 'sh', '-c', watch(pid)], 'systemd-inhibit'];
  return null;
}

/**
 * The awake hold. on() starts it (if it isn't already), off() ends it.
 * status() → { on, how, problem }
 */
function Holder({ makePlan = plan, spawner = spawn } = {}) {
  let child = null, how = null, problem = null, wanted = false;

  function on() {
    wanted = true;
    if (child) return status();
    const p = makePlan();
    if (!p) { problem = "This computer doesn't have a way for nudge to keep it awake."; return status(); }
    const [cmd, args, name] = p;
    try {
      const c = spawner(cmd, args, { stdio: 'ignore', windowsHide: true });
      child = c; how = name; problem = null;
      c.on('error', (e) => { if (child === c) { child = null; problem = `Couldn't keep the computer awake (${e.message}).`; } });
      c.on('exit', (code) => {
        if (child !== c) return;
        child = null;
        if (wanted) problem = code ? "The computer wouldn't stay awake (its helper stopped)." : null;
      });
    } catch (e) {
      child = null; problem = `Couldn't keep the computer awake (${e.message}).`;
    }
    return status();
  }

  function off() {
    wanted = false;
    const c = child;
    child = null; problem = null;
    if (c) { try { c.kill(); } catch { /* already gone */ } }
    return status();
  }

  function status() { return { on: !!child, how: child ? how : null, problem }; }

  return { on, off, status };
}

module.exports = { Holder, plan, WIN_HOLD };
