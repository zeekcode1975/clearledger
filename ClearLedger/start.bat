@echo off
cd /d "%~dp0"
set "PATH=%~dp0node-v26.14.0-win-x64;%PATH%"

echo Starting ClearLedger server...
node src/server.js

pause