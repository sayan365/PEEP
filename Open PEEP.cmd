@echo off
cd /d "%~dp0"
if not exist "out\main.js" call npm.cmd run build
if errorlevel 1 exit /b 1
start "" "node_modules\electron\dist\electron.exe" . --open
