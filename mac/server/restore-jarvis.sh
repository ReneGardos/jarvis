#!/usr/bin/env bash
# Gendan: ./mac/server/restore-jarvis.sh data/backups/jarvis-YYYYMMDD-HHMMSS.tar.gz.enc [data/backups/jarvis-files-….tar.gz]
# Databasen gendannes med scripts/restore.sh (kræver samme JARVIS_MASTER_KEY). Filer lægges tilbage i data/infra.
source "$(dirname "$0")/common.sh"
cd "$JARVIS_ROOT"
DB="${1:?Angiv database-backuppen (.tar.gz.enc)}"
FILES="${2:-}"
jlog warn restore_start "Gendanner $DB ${FILES}"
./scripts/restore.sh "$DB"
if [ -n "$FILES" ]; then
  [ -f "$FILES" ] || { echo "Findes ikke: $FILES"; exit 1; }
  mkdir -p data
  tar -xzf "$FILES" -C data
fi
compose restart worker
jlog info restore_done "Gendannet"
