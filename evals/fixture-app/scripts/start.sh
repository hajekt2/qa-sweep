#!/usr/bin/env bash
# Start Jotter in the foreground. Seeds the data folder first when it is empty.
# Env: PORT (4173), HOST (127.0.0.1), DATA_DIR (./data), DEMO_MODE (1).
set -euo pipefail
app=$(cd "$(dirname "$0")/.." && pwd)
export DATA_DIR=${DATA_DIR:-$app/data}
[ -f "$DATA_DIR/db.json" ] || "$app/scripts/reset.sh"
exec node "$app/server.mjs"
