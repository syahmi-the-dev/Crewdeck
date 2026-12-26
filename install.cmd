@echo off
rem Crewdeck: one-time setup (scripts\setup.mjs does the work). Run it again after moving this folder.
rem Here: Node.js itself, which everything else needs.
cd /d "%~dp0"
set "NODE=node"
call :main %*
set "RC=%errorlevel%"
echo.
if not "%RC%"=="0" echo The setup stopped: see the message above.
pause
exit /b %RC%

:main
rem A release bundle brings its own Node.js.
if exist "runtime\node.exe" set "NODE=%CD%\runtime\node.exe"
if exist "runtime\node.exe" goto run
call :node && goto run
echo.
echo Crewdeck needs Node.js 24.15 or newer.
where winget >nul 2>&1 || goto manual
set "ANSWER="
set /p "ANSWER=Install the current Node.js LTS now, with winget? [y/N] "
if /i not "%ANSWER:~0,1%"=="y" goto manual
call winget install --id OpenJS.NodeJS.LTS -e --source winget
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call :node && goto run
:manual
echo Install Node.js LTS from https://nodejs.org, then run install.cmd again.
exit /b 1
:run
"%NODE%" scripts\setup.mjs install %*
exit /b %errorlevel%

:node
where node >nul 2>&1 || (echo Node.js was not found. & exit /b 1)
node scripts\setup.mjs check-node
exit /b %errorlevel%
