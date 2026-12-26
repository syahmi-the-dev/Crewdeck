@echo off
rem Crewdeck: removes the Claude Code hook and the shortcuts, and asks whether to delete the history.
cd /d "%~dp0"
set "NODE=node"
if exist "runtime\node.exe" set "NODE=%CD%\runtime\node.exe"
"%NODE%" scripts\setup.mjs uninstall %*
echo.
pause
