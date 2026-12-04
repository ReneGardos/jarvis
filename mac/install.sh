#!/bin/bash
# Installerer Jarvis til Mac i ~/.jarvis-mac og starter den automatisk ved login.
#   ./install.sh            – kernen (computerstyring) + læsning af skærmens tekst
#   ./install.sh --voice    – også håndfri "Hey Jarvis" (henter ~1 GB modeller første gang)
#   ./install.sh --uninstall
set -euo pipefail
cd "$(dirname "$0")"
HOME_DIR="$HOME/.jarvis-mac"
VENV="$HOME_DIR/venv"
PLIST="$HOME/Library/LaunchAgents/dk.jarvis.mac.plist"
PLIST_VOICE="$HOME/Library/LaunchAgents/dk.jarvis.mac.voice.plist"

if [ "${1:-}" = "--uninstall" ]; then
  launchctl unload "$PLIST" 2>/dev/null || true
  launchctl unload "$PLIST_VOICE" 2>/dev/null || true
  rm -f "$PLIST" "$PLIST_VOICE"
  echo "Jarvis til Mac er stoppet og starter ikke længere ved login. Dine indstillinger ligger i $HOME_DIR."
  exit 0
fi

command -v python3 >/dev/null || { echo "Python 3 mangler. Kør: xcode-select --install"; exit 1; }
mkdir -p "$HOME_DIR"; chmod 700 "$HOME_DIR"
echo "1/3  Laver et isoleret Python-miljø…"
python3 -m venv "$VENV"
"$VENV/bin/pip" install --quiet --upgrade pip
EXTRAS="screen"
[ "${1:-}" = "--voice" ] && EXTRAS="screen,voice"
echo "2/3  Installerer Jarvis til Mac ($EXTRAS)…"
"$VENV/bin/pip" install --quiet ".[$EXTRAS]"
ln -sf "$VENV/bin/jarvis-mac" /usr/local/bin/jarvis-mac 2>/dev/null || true

write_plist() {  # $1 = fil, $2 = label, $3 = kommando
  cat > "$1" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$2</string>
  <key>ProgramArguments</key><array><string>$VENV/bin/jarvis-mac</string><string>$3</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>$HOME_DIR/$3.log</string>
  <key>StandardErrorPath</key><string>$HOME_DIR/$3.log</string>
</dict></plist>
PL
}
echo "3/3  Sætter automatisk start op…"
mkdir -p "$HOME/Library/LaunchAgents"
write_plist "$PLIST" dk.jarvis.mac run
if [ "${1:-}" = "--voice" ]; then write_plist "$PLIST_VOICE" dk.jarvis.mac.voice listen; fi

if grep -q '"token": "jdv_' "$HOME_DIR/config.json" 2>/dev/null; then
  launchctl unload "$PLIST" 2>/dev/null || true; launchctl load "$PLIST"
  [ -f "$PLIST_VOICE" ] && { launchctl unload "$PLIST_VOICE" 2>/dev/null || true; launchctl load "$PLIST_VOICE"; }
  echo "✓ Jarvis til Mac kører."
else
  echo
  echo "Næste skridt: åbn Jarvis-appen → Mere → Computer → 'Forbind en Mac', og kør så:"
  echo "    $VENV/bin/jarvis-mac pair KODE && launchctl load $PLIST"
fi
