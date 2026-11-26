#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || sudo dnf install -y nodejs npm
[ -d node_modules/electron ] || npm install
npm start
