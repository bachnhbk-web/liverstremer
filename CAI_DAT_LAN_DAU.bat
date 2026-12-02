@echo off
chcp 65001 >nul
title Cai dat lan dau - Pickleball Live Relay Server
cd /d "%~dp0"

echo ============================================================
echo   CAI DAT LAN DAU - SERVER LIVESTREAM TREN MAY TINH WINDOWS
echo ============================================================
echo.

echo [1/4] Kiem tra Node.js...
where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] Chua co Node.js! Hay tai tai: https://nodejs.org
    pause
    exit /b 1
)
node -v

echo.
echo [2/4] Cai dat thu vien Node.js (npm install)...
call npm install
if errorlevel 1 (
    echo [LOI] npm install that bai. Kiem tra ket noi mang va thu lai.
    pause
    exit /b 1
)

echo.
echo [3/4] Kiem tra FFmpeg...
where ffmpeg >nul 2>nul
if errorlevel 1 (
    echo Chua co FFmpeg. Dang tu dong cai qua winget...
    winget install --id Gyan.FFmpeg -e --accept-package-agreements --accept-source-agreements
    if errorlevel 1 (
        echo [CHU Y] Khong tu cai duoc FFmpeg qua winget.
        echo Hay tai FFmpeg cho Windows tai: https://www.gyan.dev/ffmpeg/builds/
        echo Giai nen va copy file ffmpeg.exe vao chung thu muc nay!
    )
) else (
    echo [OK] Da co FFmpeg!
)

echo.
echo [4/4] Kiem tra Cloudflare Tunnel (cloudflared)...
where cloudflared >nul 2>nul
if errorlevel 1 (
    echo Chua co cloudflared. Dang tu dong cai qua winget...
    winget install --id Cloudflare.cloudflared -e --accept-package-agreements --accept-source-agreements
    if errorlevel 1 (
        echo [CHU Y] Khong tu cai duoc cloudflared qua winget.
        echo Hay tai cloudflared cho Windows tai: https://developers.cloudflare.com/tunnel/downloads/
        echo Doi ten thanh cloudflared.exe va copy vao chung thu muc nay!
    )
) else (
    echo [OK] Da co cloudflared!
)

echo.
echo ============================================================
echo   HOAN TAT CAI DAT!
echo   Lan sau chi can bam dup file: CHAY_SERVER_LIVE.bat
echo   (Neu vua cai FFmpeg/cloudflared lan dau, hay dong cua so
echo    nay lai roi bam dup CHAY_SERVER_LIVE.bat de nhan PATH moi)
echo ============================================================
pause
