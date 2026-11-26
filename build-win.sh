#!/usr/bin/env bash
# Сборка установщика под Windows на Linux (без Wine): electron-builder dir + иконка через resedit + свой NSIS
set -e
cd "$(dirname "$0")"
VER=$(node -p "require('./package.json').version")
rm -rf dist
npx electron-builder --win dir --x64 -c.win.signAndEditExecutable=false
node ../tools/seticon.mjs dist/win-unpacked/OneLauncher.exe build/icon.ico
N=$(ls -d ~/.cache/electron-builder/nsis-3.0.4.1/*/ | head -1)
(cd installer && NSISDIR=$N $N/linux/makensis -V1 -INPUTCHARSET UTF8 -DVER=$VER setup.nsi)
echo "dist/OneLauncher-Setup.exe ($VER)"

# файлы обновления: кладутся в папку release репозитория.
# Установщик (98 МБ) заменяем, только если сменилась версия Electron: остальное приходит через app.asar
mkdir -p release
EV=$(node -p "require('./node_modules/electron/package.json').version")
OLD_EV=$(node -p "try{require('./release/update.json').electron}catch(e){''}")
if [ ! -f release/OneLauncher-Setup.exe ] || [ "$EV" != "$OLD_EV" ]; then cp dist/OneLauncher-Setup.exe release/OneLauncher-Setup.exe; fi
cp dist/win-unpacked/resources/app.asar release/app.asar
node -e "
const fs=require('fs'),c=require('crypto');
const sha=f=>c.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
fs.writeFileSync('release/update.json',JSON.stringify({version:'$VER',electron:require('./node_modules/electron/package.json').version,asar:'app.asar',sha256:sha('release/app.asar'),setup:'https://github.com/ilia2013/OneLauncher/raw/main/release/OneLauncher-Setup.exe',setupSha256:sha('release/OneLauncher-Setup.exe'),notes:process.env.NOTES||''},null,2));"
ls -la release
