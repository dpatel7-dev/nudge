# nudge

Keeps you from getting kicked for being away (AFK) in Roblox. Every few minutes, Tock the woodpecker
presses a key in Roblox for you, for as long as you like. It can keep your computer awake meanwhile,
and sleep or shut it down when the time is up.

Mac, Windows and Linux. Part of [Project CLI Access](https://github.com/dpatel7-dev/Project-CLI-Access):
open `pca` and pick nudge, or type `nudge`.

## Install

**Mac or Linux**, paste into Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/dpatel7-dev/nudge/main/install.sh | sh
```

**Windows**, paste into PowerShell:

```powershell
irm https://raw.githubusercontent.com/dpatel7-dev/nudge/main/install.ps1 | iex
```

No administrator needed, and nothing goes outside your home folder. If Node.js isn't on your computer,
the installer gets a private copy that only nudge uses.

## Use it

1. Type `nudge` (or pick it in `pca`). Its window opens. Keep the terminal window open while nudge works:
   closing it stops nudge. In the terminal, **o** opens the window again and **q** quits.
   On Windows it's a real app window (with Tock on the taskbar). On a Mac and Linux it opens as a small
   app-style browser window.
2. Pick:
   - **Every**: how often Tock presses (Roblox kicks you after 20 minutes, so anything under 20 works; 5 is a good pick).
   - **For**: how long in all (30 min, 1 h, 2 h, 4 h, your own, or until you stop it).
   - **Press**: Jump (Space), Step (a tiny step forward and back), Turn (the camera, a little), Wiggle mouse, or a key you choose.
   - **In**: Roblox, or whatever window is in front. With Roblox, if you're using another app, Tock brings
     Roblox to the front for a moment, presses, then puts you back where you were. If you're typing, he
     waits for a little pause first.
3. Turn **Keep the computer awake while it runs** on or off.
4. Pick what happens **when the time's up**: nothing, sleep, or shut down. You get a minute to cancel first.
5. Press **Start**. The first nudge comes 5 seconds later, so you can see it work.

The little tab in the top-right corner shows the stats: how many nudges, any missed (for example, Roblox
wasn't open), the last and next one, how long it's been running, when it ends, whether the awake hold is
on, and a list of the last few nudges.

**Try one now** presses once, right away, to check that it works on your computer.

## Your sleep settings are never changed

When **Keep the computer awake** is on, nudge doesn't touch your settings. It runs a small helper that
tells the computer "stay awake for now", the way a video player does during a film:

| | How |
| --- | --- |
| Mac | `caffeinate`, built into macOS |
| Windows | Windows' own "keep the display on" request |
| Linux | `gnome-session-inhibit` or `systemd-inhibit` |

When nudge stops (time's up, Stop, Quit, or even if it crashes or the terminal is closed), the helper ends
and your normal sleep settings are back in charge by themselves. There's nothing to undo.

Keeping the screen awake also matters for Roblox: if the screen locks, key presses can't reach the game.

## The first time on a Mac

macOS has to let your terminal app press keys. nudge shows a note with an **Open the setting** button:
turn on **Terminal** (or iTerm, or whichever you use) under **System Settings → Privacy & Security →
Accessibility**, then click **Check again** (if it still says no, quit Terminal completely and open nudge
again). On a Mac that a school or company manages, this may need an
administrator; if it does and you can't get one, nudge can't press keys on that Mac.

If you pick **Shut down** for when the time's up, macOS asks once whether nudge may tell System Events to
shut down. Click OK. **Sleep** needs nothing.

## Linux

nudge presses keys with `xdotool` on X11. Install it once (`sudo apt install xdotool`, or `sudo dnf install
xdotool`). Wayland desktops don't let apps press keys for you: pick an "X11" or "Xorg" session on the login
screen instead. Roblox on Linux (Sober, or Vinegar) is found by its window.

## Commands

```sh
nudge              # open nudge's window
nudge try          # press once now, to check it works
nudge update       # get the newest version
nudge uninstall    # remove nudge (your settings were never changed, so there's nothing to put back)
nudge help
```

## Develop

```sh
git clone https://github.com/dpatel7-dev/nudge
cd nudge
NUDGE_PRETEND=1 node bin/nudge.js   # the window, without pressing keys, sleeping or shutting down
npm test
```

No dependencies. Node.js 18 or newer.

On Windows the window is `src/win/Window.cs` (Windows Forms), compiled by Windows PowerShell the first time
it opens and kept in `~/.nudge` after that, so it needs nothing installed. It talks to nudge through its
own pipes: nudge sends it the state as lines of JSON, and it sends back a line for each button. If it can't
open, nudge uses the web window instead and writes what went wrong to `~/.nudge/window.log`.
`NUDGE_WEB=1 nudge` uses the web window on Windows anyway.

## License

MIT
