@echo off
rem Crewdeck: one-time setup. Installs packages, the Claude Code hook (hooks\install.mjs, keeps a
rem backup of settings.json) and the app build, then adds "Crewdeck" to the Start menu and the desktop.
rem Run again after moving this folder or pulling changes. Uninstall: node hooks\install.mjs --uninstall, then
rem delete the two shortcuts.
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js was not found on PATH. Install Node.js LTS first ^(see README.md, Requirements^). & exit /b 1)
where claude >nul 2>&1 || (echo Claude Code ^(claude^) was not found on PATH. Install and sign in to Claude Code first. & exit /b 1)
call npm install --no-audit --no-fund || exit /b 1
node hooks\install.mjs %* || exit /b 1
call npx nuxt build || exit /b 1
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s = New-Object -ComObject WScript.Shell;" ^
  "foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {" ^
  "  Remove-Item -ErrorAction SilentlyContinue (Join-Path $dir 'Observer Desk.lnk'), (Join-Path $dir 'The Observer Desk.lnk');" ^
  "  $l = $s.CreateShortcut((Join-Path $dir 'Crewdeck.lnk'));" ^
  "  $l.TargetPath = Join-Path '%~dp0' 'start.cmd'; $l.WorkingDirectory = '%~dp0'; $l.WindowStyle = 7;" ^
  "  $l.IconLocation = (Join-Path '%~dp0' 'public\crewdeck.ico'); $l.Description = 'Crewdeck: run and watch Claude Code';" ^
  "  $l.Save(); Write-Host ('Shortcut: ' + $l.FullName) }"
