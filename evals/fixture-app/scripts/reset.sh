#!/usr/bin/env bash
# Wipe the stack's data and reseed it from seed.json.
set -euo pipefail
app=$(cd "$(dirname "$0")/.." && pwd)
data=${DATA_DIR:-$app/data}
mkdir -p "$data"
cp "$app/seed.json" "$data/db.json"
echo "reseeded $data/db.json"
