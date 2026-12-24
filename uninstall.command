#!/bin/sh
# Crewdeck: removes the Claude Code hook and the app, and asks whether to delete the history.
cd "$(dirname "$0")" || exit 1
node scripts/setup.mjs uninstall "$@"
