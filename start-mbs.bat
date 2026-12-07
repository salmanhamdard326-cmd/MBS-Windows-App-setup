@echo off
title MBS
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org  ^(LTS version^), then run this file again.
  pause
  exit /b
)
start "" http://localhost:8787
node --no-warnings server.js
pause
