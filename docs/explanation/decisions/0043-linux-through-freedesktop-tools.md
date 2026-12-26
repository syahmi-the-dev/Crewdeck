# 0043. Linux through the freedesktop tools, without a tray icon

- **Status:** Accepted; not yet run on a real Linux desktop
- **Date:** 2026-12-26
- **Sources:** owner's request, conversation of 2026-12-26; `server/utils/linux.ts`, `scripts/paths.mjs`, `scripts/setup.mjs`

## Context

Crewdeck runs on Windows and macOS. The owner wants release bundles for Linux too
([0041](0041-release-bundles-with-their-own-node.md)). The server and the hook are plain Node.js and already ran there;
what was missing is everything that touches the desktop: the app window, notifications, opening files, folders,
terminals and IDEs, the folder dialog and a shortcut.

## Options considered

1. Leave those features off on Linux (the dashboard still works in any browser).
2. One module per desktop (GNOME, KDE, …) with its own APIs.
3. The freedesktop programs every desktop has or can install: `xdg-open`, `notify-send`, `zenity` or `kdialog`, a
   `.desktop` file; and the first Chromium browser, terminal and IDE found on the `PATH`.

## Decision

Option 3, in `server/utils/linux.ts`, with the same rule as `mac.ts`: no shell, every value one argument. The window uses
Chrome, Chromium, Edge or Brave on the `PATH` (`--app`, own profile, as on Windows), else the default browser. The setup
writes `~/.local/share/applications/crewdeck.desktop` with the terminal's `PATH`, as `Crewdeck.app` does on macOS.

## Consequences

- No tray icon: Linux desktops disagree on one (GNOME has none without an extension).
- "Show in folder" opens the folder; there is no common way to select the file in it.
- A missing program gives a message that names the package (xdg-utils, libnotify, zenity), not a silent failure.
- Not yet run on a Linux desktop: the terminals' arguments, the `.desktop` file, and whether closing the Chromium window
  ends Crewdeck under every packaging (a Snap or Flatpak browser may hand the window to another process).
