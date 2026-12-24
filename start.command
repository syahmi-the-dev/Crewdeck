#!/bin/sh
# Crewdeck: starts the server on this Mac and opens its window. Cmd+Q in that window (or Ctrl+C here) stops it.
cd "$(dirname "$0")" || exit 1
node scripts/desk.mjs "$@"
