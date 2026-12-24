@echo off
rem Crewdeck: gets the newest version and installs it. Your history and settings stay.
cd /d "%~dp0"
rem One block, read as a whole: the update may replace this file while it runs.
(
  node scripts\setup.mjs update %*
  echo.
  pause
  exit /b
)
