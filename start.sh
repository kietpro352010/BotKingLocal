#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "============================================================"
echo "  KBOT LOCAL EDITION v12.2 - UNLIMITED LOCAL LAUNCHER"
echo "============================================================"

if ! command -v node >/dev/null 2>&1; then
  echo "[LOI] Khong tim thay Node.js. Vui long cai Node.js v20+ tai https://nodejs.org"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[1/2] Cai dat thu vien lan dau..."
  CI=true npm install --no-audit --no-fund
fi

echo "[2/2] Khoi dong KBOT Local Server..."
exec node --expose-gc --max-old-space-size=4096 src/index.js
