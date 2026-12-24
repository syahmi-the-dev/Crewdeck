@echo off
rem Crewdeck: starts the server on this machine and opens its window. Close the window to stop.
cd /d "%~dp0"
node scripts\desk.mjs %*
