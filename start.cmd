@echo off
rem Crewdeck: starts the server on this machine and opens its window. Close the window to stop.
cd /d "%~dp0"
rem Stopped with an error: keep the window open so the reason can be read.
node scripts\desk.mjs %* || pause
