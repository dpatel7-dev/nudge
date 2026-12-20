# nudge on Windows: one nudge. Finds Roblox, brings it to the front, presses
# the key (or moves the mouse a hair), then puts back the window you were in.
# nudge puts the job in below and runs this with -EncodedCommand. It prints one line
# of JSON at the end: { ok, note, missed }.

$ErrorActionPreference = 'Stop'
$job = '__JOB__' | ConvertFrom-Json

if (-not ('NudgeWin' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class NudgeWin {
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO info);

  public static double IdleSeconds() {
    LASTINPUTINFO i = new LASTINPUTINFO();
    i.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    if (!GetLastInputInfo(ref i)) return 999;
    return unchecked((uint)Environment.TickCount - i.dwTime) / 1000.0;
  }

  public static bool Focus(IntPtr h) {
    if (h == IntPtr.Zero || !IsWindow(h)) return false;
    if (GetForegroundWindow() == h) return true;
    if (IsIconic(h)) ShowWindow(h, 9); // restore it if it's minimised
    IntPtr fg = GetForegroundWindow();
    uint pid;
    uint fgThread = GetWindowThreadProcessId(fg, out pid);
    uint me = GetCurrentThreadId();
    bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
    BringWindowToTop(h);
    SetForegroundWindow(h);
    if (attached) AttachThreadInput(me, fgThread, false);
    if (GetForegroundWindow() != h) {
      // Windows only lets the app you used last change the front window; a tap of Alt counts.
      keybd_event(0x12, 0, 0, UIntPtr.Zero);
      keybd_event(0x12, 0, 2, UIntPtr.Zero);
      SetForegroundWindow(h);
    }
    for (int i = 0; i < 20 && GetForegroundWindow() != h; i++) Thread.Sleep(50);
    return GetForegroundWindow() == h;
  }

  // Keys go in as scan codes, the way a real keyboard sends them: games listen for those.
  public static bool Key(int vk, bool down) {
    INPUT inp = new INPUT();
    inp.type = 1;
    uint flags = 0x0008;                                // KEYEVENTF_SCANCODE
    if (vk >= 0x21 && vk <= 0x2E) flags |= 0x0001;      // arrows and friends are "extended" keys
    if (!down) flags |= 0x0002;                         // KEYEVENTF_KEYUP
    inp.u.ki.wVk = 0;
    inp.u.ki.wScan = (ushort)MapVirtualKey((uint)vk, 0);
    inp.u.ki.dwFlags = flags;
    INPUT[] all = new INPUT[] { inp };
    return SendInput(1, all, Marshal.SizeOf(typeof(INPUT))) == 1;
  }

  public static bool Move(int dx) {
    INPUT inp = new INPUT();
    inp.type = 0;
    inp.u.mi.dx = dx;
    inp.u.mi.dy = 0;
    inp.u.mi.dwFlags = 0x0001;                          // MOUSEEVENTF_MOVE (relative)
    INPUT[] all = new INPUT[] { inp };
    return SendInput(1, all, Marshal.SizeOf(typeof(INPUT))) == 1;
  }
}
'@
}

function Say($ok, $note, $missed) {
  [pscustomobject]@{ ok = [bool]$ok; note = [string]$note; missed = [bool]$missed } | ConvertTo-Json -Compress
}

if ($job.idle) { [pscustomobject]@{ idle = [NudgeWin]::IdleSeconds() } | ConvertTo-Json -Compress; return }

$down = New-Object System.Collections.Generic.List[int]
try {
  # If you're typing or moving the mouse, wait for a little pause first (at most 30 seconds).
  if ($job.polite) {
    $waited = 0
    while ([NudgeWin]::IdleSeconds() -lt 3 -and $waited -lt 30000) { Start-Sleep -Milliseconds 500; $waited += 500 }
  }

  $before = [NudgeWin]::GetForegroundWindow()
  $target = [IntPtr]::Zero
  if ($job.target -eq 'roblox') {
    $p = Get-Process -ErrorAction SilentlyContinue | Where-Object {
      $_.MainWindowHandle -ne [IntPtr]::Zero -and ($_.ProcessName -like 'RobloxPlayer*' -or $_.MainWindowTitle -eq 'Roblox')
    } | Select-Object -First 1
    if (-not $p) { Say $false "Roblox isn't open" $true; return }
    $target = $p.MainWindowHandle
    if (-not [NudgeWin]::Focus($target)) { Say $false "Windows wouldn't bring Roblox to the front" $false; return }
    if ($before -ne $target) { Start-Sleep -Milliseconds 250 }
  }

  foreach ($s in $job.steps) {
    if ($null -ne $s.vk) {
      if (-not [NudgeWin]::Key([int]$s.vk, [bool]$s.down)) { throw 'Windows blocked the key press (is the screen locked?)' }
      if ($s.down) { $down.Add([int]$s.vk) } else { [void]$down.Remove([int]$s.vk) }
    } elseif ($s.mouse) {
      [void][NudgeWin]::Move([int]$s.mouse)
    }
    if ($s.wait) { Start-Sleep -Milliseconds ([int]$s.wait) }
  }

  $note = 'in the front window'
  if ($target -ne [IntPtr]::Zero) {
    $note = 'in Roblox'
    if ($before -ne $target -and $before -ne [IntPtr]::Zero) {
      Start-Sleep -Milliseconds 150
      [void][NudgeWin]::Focus($before)
      $note = 'in Roblox, then back'
    }
  }
  Say $true $note $false
} catch {
  foreach ($k in $down) { [void][NudgeWin]::Key($k, $false) }   # never leave a key held down
  Say $false ($_.Exception.Message) $false
}
