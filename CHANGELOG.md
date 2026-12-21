# Changelog

## 1.1.1
- Windows: the window really shows now. nudge starts it without a console window, and Windows took that to mean "keep its window hidden" too, so in 1.1.0 it opened where nobody could see it. Now it shows itself and comes to the front.
- Windows: sharp text on high-DPI screens.
- If the window can't open, the terminal says why, not just where to look.

## 1.1.0
- Windows: nudge's window is a real app window now, not a web page, so it opens even where the browser one wouldn't load. Same look: Tock's tree, the settings on glass, the countdown, and the stats tab in the corner (it stays open or closed the way you left it). Light or dark follows pca's setting, else Windows' own. It has its own button on the taskbar, with Tock on it.
- Windows: typing `nudge` again in another terminal brings the open window back to the front.
- If the Windows window can't open, nudge opens the web one instead and says so (what Windows said goes in `~/.nudge/window.log`). `NUDGE_WEB=1` picks the web one on purpose.

## 1.0.1
- Windows: uninstalling finishes even when it has its own copy of Node (Windows won't delete a program while it runs, so the last of it goes a moment after).

## 1.0.0
- First version. Every few minutes, Tock the woodpecker presses a key in Roblox for you, so you don't get kicked for being away: Jump, a tiny Step, Turn the camera, Wiggle the mouse, or a key you choose. He brings Roblox to the front for a moment if you're in another app, then puts you back, and waits for a pause if you're typing.
- Pick how often (every 2, 5, 10, 15 minutes or your own) and for how long (30 min to 4 h, your own, or until you stop it). Pause, Nudge now and Stop while it runs.
- Keeps the computer awake while it runs, without changing your sleep settings: when nudge stops (or crashes), your settings are in charge again by themselves.
- When the time's up: do nothing, sleep, or shut down, with a minute to cancel.
- A stats tab in the corner: nudges, missed, last and next, running for, ends, the awake hold, all-time total, and the last few nudges.
- Mac, Windows and Linux. Light or dark follows pca's setting (press L in pca).
