#!/usr/bin/env bash
# Fælles for Mac-server-scripts: find repoet, Docker Compose og loggen. Sources af de andre scripts.
set -euo pipefail
JARVIS_ROOT="${JARVIS_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
LOG_DIR="${JARVIS_LOG_DIR:-$HOME/Library/Logs/Jarvis}"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/server.log"
export PATH="/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH"

# Strukturerede logs: én JSON-linje pr. hændelse (læses af status-jarvis.sh og kan sendes videre til et logværktøj).
jlog() {  # $1 = level, $2 = event, $3 = besked
  local ts; ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  local msg=${3//\"/\'}
  printf '{"ts":"%s","level":"%s","event":"%s","msg":"%s"}\n' "$ts" "$1" "$2" "$msg" >> "$LOG"
  [ "${QUIET:-0}" = 1 ] || echo "[$1] $2: $3"
}

compose() { (cd "$JARVIS_ROOT" && docker compose "$@"); }

wait_for_docker() {  # Docker Desktop/Colima starter efter login – vent op til $1 sekunder
  local n=0 max="${1:-180}"
  until docker info >/dev/null 2>&1; do
    n=$((n + 5))
    if [ "$n" -ge "$max" ]; then jlog error docker_unavailable "Docker svarer ikke efter ${max}s – start Docker Desktop (eller colima start)"; return 1; fi
    sleep 5
  done
}

api_healthy() { curl -fsS -m 5 http://127.0.0.1:8000/api/health >/dev/null 2>&1; }
