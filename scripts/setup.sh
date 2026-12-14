#!/usr/bin/env bash
# One-time setup: installs playwright-core next to the scripts and checks Chrome + ffmpeg.
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "node is required (>= 18)"; exit 1; }
[ -d node_modules/playwright-core ] || npm install --silent --no-audit --no-fund
for b in ffmpeg ffprobe; do command -v $b >/dev/null || { echo "MISSING: $b (sudo apt install ffmpeg)"; exit 1; }; done
node -e "import('./common.mjs').then(m=>console.log('chrome: '+m.findChrome())).catch(e=>{console.error(e.message);process.exit(1)})"
echo "demo-videos ready"
