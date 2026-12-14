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
node -e "fetch('http://127.0.0.1:3212/api/state').then(r=>r.json()).then(d=>process.exit(Array.isArray(d.monitors)?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
 start "" http://127.0.0.1:3212
 exit /b 0
)
call npm.cmd run setup
if errorlevel 1 (
 pause
 exit /b 1
)
start "" http://127.0.0.1:3212
node server.js
pause



