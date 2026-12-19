@echo off
cd /d "%~dp0"
if not exist dist\index.html (
  if not exist node_modules\vite (
    call npm ci || exit /b 1
  )
  call npm run build || exit /b 1
)
node server\trial.mjs
pause
