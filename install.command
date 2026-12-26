#!/bin/sh
# Crewdeck: one-time setup on macOS and Linux (scripts/setup.mjs does the work). Run it again after moving this folder.
# Here: Node.js itself, which everything else needs.
cd "$(dirname "$0")" || exit 1
# A release bundle brings its own Node.js (runtime/); a clone uses the one installed.
NODE=node
[ -x runtime/bin/node ] && NODE="$PWD/runtime/bin/node"
node_ok() {
  command -v node >/dev/null 2>&1 || { echo "Node.js was not found."; return 1; }
  node scripts/setup.mjs check-node
}
if [ "$NODE" = node ] && ! node_ok; then
  echo
  echo "Crewdeck needs Node.js 24.15 or newer."
  ANSWER=
  if command -v brew >/dev/null 2>&1; then
    printf 'Install the current Node.js now, with Homebrew? [y/N] '
    read -r ANSWER
  fi
  case "$ANSWER" in
    [yY]*) brew install node; hash -r ;;
  esac
  if [ -z "$ANSWER" ] || ! node_ok; then
    echo "Install Node.js LTS from https://nodejs.org, then run install.command again."
    exit 1
  fi
fi
"$NODE" scripts/setup.mjs install "$@"
