#!/bin/bash
# Jarvis hjemmebase – til en computer, der ALTID er tændt derhjemme (Raspberry Pi, Linux-boks, gammel bærbar).
# Den finder og styrer enhederne på dit netværk (TV, radio, højttalere …), også når du selv er ude.
#
#   curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/hub.sh | bash -s -- KODE
#
# KODE får du i Jarvis-appen: Mere → Enheder → Broer → Lav kode. Har du en Mac, så brug get.sh i stedet (den kan det samme og mere).
# Kører du den igen, opdateres hjemmebasen (dine indstillinger og godkendelser bevares).
set -euo pipefail
CODE="${1:-}"
DIR="${JARVIS_DIR:-$HOME/jarvis}"
REPO="https://github.com/ReneGardos/jarvis.git"
HOME_DIR="$HOME/.jarvis-mac"
VENV="$HOME_DIR/venv"
UNIT="$HOME/.config/systemd/user/jarvis-hub.service"

if [ "$(uname)" = "Darwin" ]; then
  echo "Det her er en Mac – brug kommandoen under Mere → Computer i appen (get.sh). Den kan også styre enheder."
  exit 1
fi
for tool in git python3; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Mangler $tool. På Raspberry Pi/Ubuntu:  sudo apt install -y git python3 python3-venv"; exit 1; }
done

echo "▶ Henter Jarvis…"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only -q 2>/dev/null || echo "  (kunne ikke hente det nyeste – bruger den version, der ligger)"
else
  git clone -q --depth 1 "$REPO" "$DIR"
fi

echo "▶ Installerer…"
mkdir -p "$HOME_DIR" && chmod 700 "$HOME_DIR"
if [ ! -x "$VENV/bin/python" ]; then
  python3 -m venv "$VENV" || { echo "Kunne ikke lave et Python-miljø. Prøv:  sudo apt install -y python3-venv"; exit 1; }
fi
"$VENV/bin/pip" install -q --upgrade "$DIR/mac"

if [ -n "$CODE" ]; then
  echo "▶ Forbinder hjemmebasen til din Jarvis…"
  "$VENV/bin/jarvis-mac" pair "$CODE"
fi
if ! grep -q '"token": "jdv_' "$HOME_DIR/config.json" 2>/dev/null; then
  echo "Hjemmebasen er ikke forbundet endnu: lav en kode i appen (Mere → Enheder → Broer → Lav kode) og kør kommandoen igen med koden."
  exit 1
fi

if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$(dirname "$UNIT")"
  cat > "$UNIT" <<UNITEOF
[Unit]
Description=Jarvis hjemmebase
After=network-online.target

[Service]
ExecStart=$VENV/bin/jarvis-mac run
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
UNITEOF
  systemctl --user daemon-reload
  systemctl --user enable -q jarvis-hub.service
  systemctl --user restart jarvis-hub.service
  loginctl enable-linger "$USER" 2>/dev/null || echo "  (kør  sudo loginctl enable-linger $USER  så hjemmebasen også starter efter strømafbrydelse)"
  echo "✓ Færdig. Hjemmebasen kører og starter selv.  Status:  systemctl --user status jarvis-hub"
else
  echo "✓ Installeret. Start hjemmebasen med:  $VENV/bin/jarvis-mac run   (lad vinduet stå åbent)"
fi
echo "  Prøv i appen: Mere → Enheder → Overblik → Søg på alle netværk."
