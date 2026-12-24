#!/bin/sh
# Crewdeck: gets the newest version and installs it. Your history and settings stay.
# In braces, so it is read as a whole: the update may replace this file while it runs.
{
  cd "$(dirname "$0")" || exit 1
  node scripts/setup.mjs update "$@"
  exit
}
