@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Node.js 24 of hoger is vereist. Installeer dit zelf via nodejs.org.
 pause
 exit /b 1
)
if not exist node_modules\archiver (
 call npm.cmd ci --ignore-scripts
 if errorlevel 1 exit /b 1
)
node scripts\launcher.js --open
if errorlevel 1 pause



