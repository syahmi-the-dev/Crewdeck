#!/bin/sh
# Crewdeck: starts the server on this Mac (or Linux PC) and opens its window. Cmd+Q in that window (Linux: closing it), or Ctrl+C here, stops it.
cd "$(dirname "$0")" || exit 1
# A release bundle brings its own Node.js (runtime/); a clone uses the one installed.
NODE=node
[ -x runtime/bin/node ] && NODE="$PWD/runtime/bin/node"
"$NODE" scripts/desk.mjs "$@"
