@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title KBOT Local Edition v12.2 - Unlimited Bots

echo ============================================================
echo   KBOT LOCAL EDITION v12.2 - KHOI CHAY 1 CHAM (UNLIMITED)
echo ============================================================
echo.

if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if not errorlevel 1 goto has_node

echo [CHU Y] May chua co Node.js (can de chay KBOT Local).
where winget >nul 2>nul
if errorlevel 1 goto manual_node_install

set /p installNode="Tu dong tai va cai dat Node.js LTS ngay bay gio? (Y/N): "
if /I not "%installNode%"=="Y" goto manual_node_install

echo Dang cai dat Node.js LTS qua Windows Package Manager (winget)...
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if not errorlevel 1 goto has_node

echo.
echo [THONG BAO] Da cai Node.js xong. Vui long dong cua so nay va bam chay lai Chay-KBOT-Local.bat!
pause
exit /b 0

:manual_node_install
echo Vui long tai Node.js LTS (tu v20+) tai: https://nodejs.org (bam Next lien tuc la xong).
start "" "https://nodejs.org"
pause
exit /b 1

:has_node
if not exist "node_modules" (
  echo [1/2] Lan dau khoi chay: Dang cai dat thu vien (mineflayer, socks, express)...
  set CI=true
  call npm.cmd install --no-audit --no-fund
  if errorlevel 1 (
    echo [LOI] Cai dat thu vien that bai. Vui long kiem tra mang Internet va thu lai.
    pause
    exit /b 1
  )
)

echo [2/2] Dang khoi dong KBOT Local Server...
echo Dashboard se tu dong mo tren trinh duyet cua ban!
echo Nhan Ctrl+C trong cua so nay de tat toan bo Bot an toan.
echo.
node --expose-gc --max-old-space-size=4096 src\index.js
if errorlevel 1 (
  echo.
  echo [THONG BAO] Chuong trinh da dung voi ma loi %errorlevel%.
  pause
)
