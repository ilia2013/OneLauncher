@echo off
title OneLauncher
cd /d "%~dp0"

rem Find the launcher folder even if this file sits next to it (e.g. in Downloads)
if not exist "package.json" if exist "onelauncher\package.json" cd /d "onelauncher"
if not exist "package.json" if exist "OneLauncher\onelauncher\package.json" cd /d "OneLauncher\onelauncher"
if not exist "package.json" (
  echo Launcher folder not found. Put this file into the "onelauncher" folder and run it again.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 set "PATH=%PATH%;%ProgramFiles%\nodejs"
where node >nul 2>nul
if errorlevel 1 (
  echo [1/3] Installing Node.js via winget...
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  set "PATH=%PATH%;%ProgramFiles%\nodejs"
)
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install LTS from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules\minecraft-launcher-core" (
  echo [2/3] Downloading launcher dependencies...
  set "ELECTRON_SKIP_BINARY_DOWNLOAD=1"
  call npm install
)

set "EDIR=node_modules\electron\dist"
if exist "%EDIR%\electron.exe" goto run

rem ---- Download Electron directly, with visible progress ----
set "EV=37.10.3"
set "EZIP=%TEMP%\onelauncher-electron.zip"
if exist "%EZIP%" del /q "%EZIP%"
if exist "%LOCALAPPDATA%\electron\Cache" rmdir /s /q "%LOCALAPPDATA%\electron\Cache"

echo [2/3] Downloading Electron %EV% (about 110 MB) from GitHub...
curl.exe -L --fail --retry 3 -o "%EZIP%" "https://github.com/electron/electron/releases/download/v%EV%/electron-v%EV%-win32-x64.zip"
if errorlevel 1 (
  echo GitHub failed, trying mirror npmmirror.com ...
  curl.exe -L --fail --retry 3 -o "%EZIP%" "https://npmmirror.com/mirrors/electron/%EV%/electron-v%EV%-win32-x64.zip"
)
if not exist "%EZIP%" (
  echo.
  echo Download failed. Check internet or VPN and run this file again.
  pause
  exit /b 1
)

echo [2/3] Unpacking Electron...
if exist "%EDIR%" rmdir /s /q "%EDIR%"
mkdir "%EDIR%"
powershell -NoProfile -Command "Expand-Archive -LiteralPath '%EZIP%' -DestinationPath '%EDIR%' -Force"
if errorlevel 1 (
  echo Unpacking failed. The download may be broken - run this file again.
  del /q "%EZIP%"
  pause
  exit /b 1
)
del /q "%EZIP%"
<nul set /p ="electron.exe" > "node_modules\electron\path.txt"

if not exist "%EDIR%\electron.exe" (
  echo.
  echo electron.exe disappeared after unpacking. Your antivirus probably removed it.
  echo Open Windows Security - Protection history, restore the file, then run this again.
  pause
  exit /b 1
)

:run
echo [3/3] Starting OneLauncher...
start "" "%EDIR%\electron.exe" .
timeout /t 3 >nul
exit /b 0
