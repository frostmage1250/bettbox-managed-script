@echo off
setlocal
chcp 65001 >nul
set "PATH=C:\Program Files\nodejs;%PATH%"
set "NODE_USE_ENV_PROXY=1"

cd /d "%~dp0"
if not exist "node_modules\yaml" (
  echo Installing dependencies...
  call npm.cmd install
  if errorlevel 1 exit /b 1
)

node scripts\generate-mihomo.mjs %*
exit /b %errorlevel%
