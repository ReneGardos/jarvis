#!/usr/bin/env bash
# Kører under launchd (dk.jarvis.server): starter stakken efter login/boot, tjekker sundhed hvert minut,
# genstarter en tjeneste der er nede/usund, og lukker pænt ned ved SIGTERM (logout/genstart).
QUIET=1 source "$(dirname "$0")/common.sh"
set +e                                  # en enkelt fejlet kommando må ikke stoppe overvågningen
trap 'jlog info shutdown "launchd stopper Jarvis"; compose stop -t 60; exit 0' TERM INT
wait_for_docker 600 || exit 1          # launchd prøver igen (KeepAlive)
"$(dirname "$0")/start-jarvis.sh" 300 || true
fails=0
while true; do
  sleep 60 & wait $!
  if ! docker info >/dev/null 2>&1; then jlog warn docker_down "Docker er væk – venter"; wait_for_docker 600 || exit 1; compose up -d; continue; fi
  for svc in $(compose ps --services --status exited 2>/dev/null); do jlog warn restart "$svc var stoppet – starter igen"; compose up -d "$svc"; done
  for svc in $(compose ps --format '{{.Service}} {{.Health}}' 2>/dev/null | awk '$2=="unhealthy"{print $1}'); do
    jlog warn restart "$svc er usund – genstarter"; compose restart "$svc"
  done
  if api_healthy; then fails=0; else fails=$((fails + 1)); jlog warn api_down "API svarer ikke ($fails)"; fi
  if [ "$fails" -ge 3 ]; then jlog error restart_backend "Genstarter backend"; compose restart backend; fails=0; fi
done
