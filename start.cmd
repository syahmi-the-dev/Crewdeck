@echo off
rem Crewdeck: starts the server on this machine and opens its window. Close the window to stop.
cd /d "%~dp0"
rem A release bundle brings its own Node.js (runtime\); a clone uses the one installed.
set "NODE=node"
if exist "runtime\node.exe" set "NODE=%CD%\runtime\node.exe"
rem Stopped with an error: keep the window open so the reason can be read.
"%NODE%" scripts\desk.mjs %* || pause
