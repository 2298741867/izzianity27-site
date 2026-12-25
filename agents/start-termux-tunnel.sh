#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOKEN_FILE="$ROOT/.cloudflared-tunnel-token"

if [ ! -s "$TOKEN_FILE" ]; then
  echo "Missing $TOKEN_FILE (chmod 600). Save your eyJ... tunnel token there first." >&2
  exit 1
fi

command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true

export TUNNEL_TOKEN="$(tr -d '\r\n' < "$TOKEN_FILE")"
export CLOUDFLARE_TUNNEL_TOKEN="$TUNNEL_TOKEN"
cd "$ROOT"

# Start the multi-agent gateway on port 8000 (serving /health, /agents/soil, /agents/covenant)
node agents/agent-gateway.mjs &
GATEWAY_PID=$!

cleanup() {
  kill "$GATEWAY_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

exec cloudflared tunnel --no-autoupdate run
