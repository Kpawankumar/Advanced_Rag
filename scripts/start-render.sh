#!/usr/bin/env bash
set -euo pipefail
python -m omnirag.worker &
worker=$!
uvicorn omnirag.main:app --host 0.0.0.0 --port "${PORT:-10000}" &
api=$!
trap 'kill "$worker" "$api" 2>/dev/null || true' EXIT
trap 'exit 0' TERM INT
wait -n "$api" "$worker"
exit 1
