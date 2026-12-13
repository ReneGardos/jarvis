#!/usr/bin/env bash
# Starter hele Jarvis-stakken på Mac'en (Postgres, Qdrant, Ollama, SearXNG, backend, worker, app).
# Afbrudte opgaver genoptages automatisk af arbejderen (checkpoints i Postgres).
source "$(dirname "$0")/common.sh"
[ -f "$JARVIS_ROOT/.env" ] || { echo "Mangler $JARVIS_ROOT/.env – kør først: python3 scripts/gen_secrets.py > .env (se docs/MAC_SERVER.md)"; exit 1; }
wait_for_docker "${1:-180}"
jlog info start "Starter Jarvis"
compose up -d --remove-orphans
for _ in $(seq 1 60); do api_healthy && { jlog info healthy "Jarvis kører: http://127.0.0.1:3000 (API :8000)"; exit 0; }; sleep 3; done
jlog warn slow_start "Backend svarer ikke endnu – se: docker compose logs backend"
exit 1
