@echo off
chcp 65001 >nul
title CHAY SERVER LIVESTREAM - PICKLEBALL MANAGER
cd /d "%~dp0"

if not exist "node_modules" (
    echo Dang cai dat thu vien lan dau...
    call npm install
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
    if not exist "ffmpeg.exe" (
        echo [LOI] Chua tim thay FFmpeg! Hay chay file CAI_DAT_LAN_DAU.bat truoc.
        pause
        exit /b 1
    )
)

where cloudflared >nul 2>nul
if errorlevel 1 (
    if not exist "cloudflared.exe" (
        echo [LOI] Chua tim thay cloudflared! Hay chay file CAI_DAT_LAN_DAU.bat truoc.
        pause
        exit /b 1
    )
)

echo ============================================================
echo   DANG KHOI DONG SERVER PHAT LIVE (PORT 8080)...
echo ============================================================
start "Live Relay Server (Port 8080)" cmd /k "cd /d "%~dp0" && node server.js"

timeout /t 2 /nobreak >nul

echo.
echo ============================================================
echo   DANG MO DUONG HAM CLOUDFLARE (KHONG CAN MO PORT MODEM)
echo.
echo   HUONG DAN:
echo   1. Nhin dong link dang:  https://xxxx-xxxx.trycloudflare.com
echo   2. Doi "https://" thanh "wss://"
echo      Vi du:  wss://xxxx-xxxx.trycloudflare.com
echo   3. Dan vao o "Relay Server" tren trang Livestream dien thoai!
echo   4. GIU NGUYEN 2 CUA SO DEN NAY TRONG SUOT LUC PHAT LIVE.
echo ============================================================
echo.

if exist "cloudflared.exe" (
    cloudflared.exe tunnel --url http://127.0.0.1:8080
) else (
    cloudflared tunnel --url http://127.0.0.1:8080
)
pause
