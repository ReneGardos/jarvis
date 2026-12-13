#!/usr/bin/env bash
# Krypteret backup af databasen (samme som knappen i appen) + arkiv af Jarvis' filer (medier, telefon, skærmbilleder).
# Browser-sessioner (cookies) tages IKKE med. Gemmer de seneste 14. Kopiér data/backups til en ekstern disk/cloud.
source "$(dirname "$0")/common.sh"
cd "$JARVIS_ROOT"
mkdir -p data/backups
jlog info backup_start "Backup starter"
compose exec -T backend python -c "import asyncio; from app.services.backup import run_backup; print(asyncio.run(run_backup()))"
STAMP=$(date +%Y%m%d-%H%M%S)
if [ -d data/infra ]; then
  tar --exclude='*/sessions/*' -czf "data/backups/jarvis-files-$STAMP.tar.gz" -C data infra
  chmod 600 "data/backups/jarvis-files-$STAMP.tar.gz"
fi
ls -1t data/backups/jarvis-files-*.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
jlog info backup_done "Backup færdig ($STAMP)"
