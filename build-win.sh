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

# файлы для релиза: установщик + лёгкое обновление (app.asar)
mkdir -p dist/release
cp dist/OneLauncher-Setup.exe dist/release/
cp dist/win-unpacked/resources/app.asar dist/release/app.asar
node -e "
const fs=require('fs'),c=require('crypto');
const h=c.createHash('sha256').update(fs.readFileSync('dist/release/app.asar')).digest('hex');
fs.writeFileSync('dist/release/update.json',JSON.stringify({version:'$VER',electron:require('./node_modules/electron/package.json').version,asar:'app.asar',sha256:h},null,2));"
ls -la dist/release
