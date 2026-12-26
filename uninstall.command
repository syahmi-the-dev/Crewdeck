#!/bin/sh
# Crewdeck: removes the Claude Code hook and the app, and asks whether to delete the history.
cd "$(dirname "$0")" || exit 1
# A release bundle brings its own Node.js (runtime/); a clone uses the one installed.
NODE=node
[ -x runtime/bin/node ] && NODE="$PWD/runtime/bin/node"
"$NODE" scripts/setup.mjs uninstall "$@"
