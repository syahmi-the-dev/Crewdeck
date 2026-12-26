# 0042. Updates may install by themselves, when quiet, and a release must be signed

- **Status:** Accepted; supersedes "installs them on a click" in [0033](0033-update-button-checks-by-itself-installs-on-a-click.md) for those who turn the setting on. Release key not yet made
- **Date:** 2026-12-26
- **Sources:** owner's request, conversation of 2026-12-26; `server/utils/update.ts`, `scripts/release.mjs`, `scripts/sign-release.mjs`, `.github/workflows/release.yml`

## Context

[0033](0033-update-button-checks-by-itself-installs-on-a-click.md) installs an update only on a click, because it runs
new code on this computer. The owner wants Crewdeck to be able to keep itself up to date. A release bundle
([0041](0041-release-bundles-with-their-own-node.md)) checks its download against a SHA-256 file from the same release,
which catches a broken download but not a release someone else put there.

## Options considered

1. Keep the click.
2. Install by itself whenever a newer version is found, in a clone too (built first, then taken back the same day:
   nothing signs what reaches a branch).
3. A setting, off by default, that installs only when no session is working or waiting for an approval; and a signature
   on every release, checked against public keys written in Crewdeck's code.

## Decision

Option 3. Settings → Data → **Install updates automatically** (`autoUpdate`, needs **Check for updates**). Every minute
the server looks: a newer version known from the last check, no session in Thinking, Running tool, Waiting on subagent
or Needs approval (a New Chat's turn shows the same way), nothing building. It then runs the same update as the button.
A busy day ends in an update at the next quiet minute, or at the next start. Each version is tried once by itself; one
that failed waits for a click.

Releases are signed with Ed25519: the release workflow signs each archive with the private key in the
`CREWDECK_RELEASE_KEY` secret (`<archive>.sig`), and `scripts/release.mjs` lists the public keys. Node.js checks it with its
own `crypto`, so no package and no tool to install. As soon as the list has a key, a bundle refuses an unsigned or
wrongly signed release, by a click too, and leaves such releases out of its list. Only a bundle installs by itself, and
only when its list has a key. A clone never does: its update is whatever reached the branch it follows (`git pull`,
`npm ci`, a build), signed by nobody, so a stolen maintainer account would run code on every copy with the setting on
within a day. In a clone the setting is shown, but switched off and says why; the Update button still works there.

The key belongs to whoever publishes the releases (the repository's owner): they make it and keep it; the code holds
only the public key.

## Consequences

- Until the owner makes the key and its public half is in `scripts/release.mjs`, releases are unsigned, bundles check
  the SHA-256 alone, and no bundle updates by itself.
- A lost key cannot be replaced from outside: the list can take a new key only through a release signed with an old
  one. Copies that missed that release must be updated by hand once.
- The first start of a new version shows "Updated to x.y.z" once (the data folder keeps the last version that ran in
  `version`).
- The New Chats keep running through the restart, as with the button; a changed launcher or chat host still needs
  Crewdeck to be closed and opened again.
