@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title KBOT Local Edition - Reset Du Lieu Sach

echo ============================================================
echo   CANH BAO: XOA TOAN BO DU LIEU BOT, NICK MC, PROXY & BACKUP
echo ============================================================
echo Thu muc sap xoa: "%~dp0data"
echo.
set /p confirm="Nhap CHINH XAC chu 'XOA' roi nhan Enter de tiep tuc: "
if /I not "%confirm%"=="XOA" (
  echo Da huy thao tac. Du lieu cua ban van an toan.
  pause
  exit /b 0
)

if exist "data" (
  rmdir /s /q "data"
  echo [OK] Da xoa sach thu muc data\. Lan chay tiep theo se khoi tao moi 100%%!
) else (
  echo [OK] Thu muc data\ khong ton tai, khong co gi can xoa.
)
pause
