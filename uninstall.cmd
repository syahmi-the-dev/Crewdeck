@echo off
rem Crewdeck: removes the Claude Code hook and the shortcuts, and asks whether to delete the history.
cd /d "%~dp0"
node scripts\setup.mjs uninstall %*
echo.
pause
