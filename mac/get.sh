#!/bin/bash
# Jarvis til Mac – ALT i én kommando (henter, installerer, forbinder og starter):
#
#   curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get.sh | bash -s -- KODE
#
# KODE får du i Jarvis-appen: Styring → Forbind en computer (appen viser hele linjen – kopiér den).
# Kører du den igen, opdateres Jarvis til Mac til nyeste version (dine indstillinger bevares).
set -euo pipefail
CODE="${1:-}"
DIR="${JARVIS_DIR:-$HOME/jarvis}"
REPO="https://github.com/ReneGardos/jarvis.git"
VENV="$HOME/.jarvis-mac/venv"
PLIST="$HOME/Library/LaunchAgents/dk.jarvis.mac.plist"

# Linux (egen computer eller server i skyen) har sit eget script med samme linje
if [ "$(uname)" = "Linux" ]; then
  if [ -f "$(dirname "$0")/get-linux.sh" ]; then exec bash "$(dirname "$0")/get-linux.sh" "$@"; fi
  curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get-linux.sh | bash -s -- "$@"
  exit $?
fi
[ "$(uname)" = "Darwin" ] || { echo "Brug get.ps1 på Windows. Dette script er til Mac og Linux."; exit 1; }
if ! xcode-select -p >/dev/null 2>&1; then
  echo "Din Mac mangler Apples udviklerværktøjer (git og Python)."
  echo "Et vindue åbner nu: tryk 'Installer' og vent (ca. 5 min.). Kør så den samme kommando igen."
  xcode-select --install 2>/dev/null || true
  exit 0
fi

echo "▶ Henter Jarvis…"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only -q 2>/dev/null || echo "  (kunne ikke hente det nyeste – bruger den version, der ligger)"
else
  git clone -q --depth 1 "$REPO" "$DIR"
fi

cd "$DIR/mac"
./install.sh --full

if [ -n "$CODE" ]; then
  echo "▶ Forbinder Mac'en til din Jarvis…"
  "$VENV/bin/jarvis-mac" pair "$CODE" ${JARVIS_SERVER:+--server "$JARVIS_SERVER"}
fi
if grep -q '"token": "jdv_' "$HOME/.jarvis-mac/config.json" 2>/dev/null; then
  launchctl unload "$PLIST" 2>/dev/null || true
  launchctl load "$PLIST"
else
  echo "Mac'en er ikke forbundet endnu: lav en kode i appen (Styring → Forbind en computer) og kør kommandoen igen med koden."
  exit 1
fi

PY_REAL="$(python3 -c 'import os,sys;print(os.path.realpath(sys.argv[1]))' "$VENV/bin/python")"
echo "▶ Sidste trin – tilladelser (kun første gang):"
echo "  macOS viser nu to dialoger. Tryk 'Åbn Systemindstillinger' og slå 'python' til under både"
echo "  'Skærmoptagelse' og 'Tilgængelighed'. Står python ikke på listen: tryk + og vælg  $PY_REAL"
sleep 4
open "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility" 2>/dev/null || true
echo "  Når det er gjort:  launchctl unload $PLIST && launchctl load $PLIST"
echo
echo "✓ Færdig. Jarvis til Mac kører og starter selv, når du logger ind."
echo "  Prøv i appen: \"åbn e-Boks og hent min post\" eller \"åbn Terminal og vis hvad der fylder i Overførsler\"."
