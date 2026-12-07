@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set "PORT_NUM=%PORT%"
if "%PORT_NUM%"=="" set "PORT_NUM=3210"
set "LIVE_URL="

if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 goto open_default

for /f "usebackq delims=" %%U in (`node -e "const fs=require('fs');(async()=>{const p='%PORT_NUM%'||'3210';const cands=[];try{const j=JSON.parse(fs.readFileSync('data/running.json','utf8'));if(j.url)cands.push(j.url);}catch{}cands.push('http://127.0.0.1:'+p);for(const u of cands){try{const r=await fetch(u+'/api/health',{signal:AbortSignal.timeout(900)});const d=await r.json().catch(()=>null);if(r.ok&&d&&d.ok&&d.mode==='local'){console.log(u);return;}}catch{}}})()"`) do set "LIVE_URL=%%U"
if not "%LIVE_URL%"=="" (
  echo Dang mo KBOT Local Dashboard tai %LIVE_URL% ...
  start "" "%LIVE_URL%"
  exit /b 0
)

echo KBOT Local chua chay. Dang tu dong khoi dong Chay-KBOT-Local.bat ...
start "" "%~dp0Chay-KBOT-Local.bat"
exit /b 0

:open_default
echo Dang mo KBOT Local Dashboard tai http://127.0.0.1:%PORT_NUM% ...
start "" "http://127.0.0.1:%PORT_NUM%"
