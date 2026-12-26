# 0041. Release bundles with their own Node.js, beside the git clone

- **Status:** Accepted; supersedes the "no installer program" part of [0032](0032-one-setup-script-windows-and-macos.md). Not yet run on a real Mac or on Linux
- **Date:** 2026-12-26
- **Sources:** owner's request, conversation of 2026-12-26; `scripts/bundle.mjs`, `scripts/setup.mjs`, `hooks/install.mjs`

## Context

Installing from a clone needs Git, the right Node.js version, `npm ci` and a build of about a minute, on every
computer. The owner wants Crewdeck to be released for Windows, macOS and Linux as something people download and run.
[0032](0032-one-setup-script-windows-and-macos.md) turned an installer program down: signing costs money on two
systems, and an unsigned one is blocked or warned about.

## Options considered

1. Keep the clone only.
2. Wrap the app in Electron: its own window and tray, one tool for every installer, but about 100 MB a download,
   `better-sqlite3` rebuilt for Electron, and a second way of running the server to keep working.
3. A bundle per system and processor: the build (`.output`), the few scripts that run beside it, and the official
   Node.js binary, in one archive. The install files and the launcher use that Node.js when it is there.

## Decision

Option 3. `scripts/bundle.mjs` makes `crewdeck-<version>-<os>-<arch>` on the system it is for (Node.js is a binary per system
and processor; of the database module, which comes for every system, only that system's is kept), checks the Node.js download against nodejs.org's SHA-256 list, and writes
`crewdeck-bundle.json` into it. That file is how the setup knows it runs in a bundle: no packages, no build, and the hook
is written with the bundle's own Node.js, so a Node.js the user installs, upgrades or removes cannot break it.

No signing for now. On macOS the bundle is meant to be fetched with `curl` or Homebrew, which do not quarantine a file,
so Gatekeeper does not ask; the `.node` files get an ad-hoc signature, which Apple silicon requires and which needs no
account. On Windows an unsigned installer shows a SmartScreen warning once.

The clone stays as it is, for contributors and for anyone who changes the code.

## Consequences

- A bundle cannot update itself with Git, and has no source for Settings → Rebuild and restart (hidden there, refused
  by the server). It updates from GitHub releases instead (added the same day): the check asks the releases API of the
  repository in `crewdeck-bundle.json`, and Update runs `setup.mjs update --release=<version>`, which downloads the
  archive, checks its SHA-256, swaps the files in (the build as `.output-next`, a running Node.js renamed to `node.old`)
  and puts the old ones back when a later step fails. The checksum comes from the same release as the archive: it
  catches a broken download, not a forged release; a signature closes that: [0042](0042-updates-install-by-themselves-when-asked-signed.md).
- On Windows a hook command must start with a path PowerShell and Git Bash both run: when the bundle's folder has a
  space, its short (8.3) name is written instead (not yet verified on a machine with short names turned off).
- Every release is built four times (Windows x64, macOS arm64 and x64, Linux x64), each on its own system.
