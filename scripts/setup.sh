#!/usr/bin/env bash
# One-time setup: installs playwright-core + xterm.js next to the scripts and checks Chrome + ffmpeg.
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "node is required (>= 18)"; exit 1; }
{ [ -d node_modules/playwright-core ] && [ -d node_modules/@xterm/xterm ] && [ -d node_modules/@xterm/addon-fit ]; } || npm install --silent --no-audit --no-fund
command -v python3 >/dev/null || echo "WARNING: python3 not found; s.tty() (real terminal) will not work"
for b in ffmpeg ffprobe; do command -v $b >/dev/null || { echo "MISSING: $b (sudo apt install ffmpeg)"; exit 1; }; done
node -e "import('./common.mjs').then(m=>console.log('chrome: '+m.findChrome())).catch(e=>{console.error(e.message);process.exit(1)})"
echo "demo-videos ready"
