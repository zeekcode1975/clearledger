@echo off
title ClearLedger Financial Suite
set "PATH=C:\Users\ren-flypldt\Documents\node-v26.14.0-win-x64;%PATH%"
echo Starting ClearLedger on http://localhost:3850 ...
start "" http://localhost:3850
node "%~dp0src\server.js"
pause