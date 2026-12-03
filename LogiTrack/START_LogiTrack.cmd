@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 goto neednode
node -e "require('node:sqlite').DatabaseSync" >nul 2>&1
if errorlevel 1 goto neednode
set "PORT=3100"
set "LOGITRACK_DB=%~dp0logitrack.db"
node server.js --open
if errorlevel 1 pause
exit /b
:neednode
echo Install Node.js 22.13 or newer, then double-click START_LogiTrack.cmd again.
pause
