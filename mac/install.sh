#!/bin/bash
# Installerer Jarvis til Mac i ~/.jarvis-mac og starter den automatisk ved login.
#   ./install.sh            – kernen (computerstyring) + læsning af skærmens tekst
#   ./install.sh --voice    – også håndfri "Hey Jarvis" (henter ~1 GB modeller første gang)
#   ./install.sh --browser  – også AI-styret browser (browser-use 1.0.8 + Chromium; kræver Python 3.11+)
#   ./install.sh --messages – også SMS/iMessage via Beskeder (læs og svar). Kræver "Fuld diskadgang".
#   ./install.sh --android  – også Android-telefoner via ADB (Trådløs fejlretning). Installerer platform-tools med Homebrew.
#   ./install.sh --roest    – Røst: naturlig dansk menneskestemme på Mac'en (gratis, ~2–3 GB; kræver Python 3.10–3.12)
#   ./install.sh --full     – ALT til fuld styring: skærm, mus/tastatur, autopilot, Terminal, SMS (bruges af get.sh)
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
PY=python3
if [ "${1:-}" = "--roest" ]; then          # Røst (Chatterbox/PyTorch) kræver en nyere Python end den, macOS har med
  PY=""
  for c in python3.12 python3.11 python3.10 /opt/homebrew/bin/python3.12 /opt/homebrew/bin/python3.11; do
    command -v "$c" >/dev/null 2>&1 && { PY="$c"; break; }
  done
  [ -n "$PY" ] || { echo "Røst kræver Python 3.10–3.12. Installér den med:  brew install python@3.12   og kør igen."; exit 1; }
  if [ -x "$VENV/bin/python" ] && ! "$VENV/bin/python" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'; then
    echo "     Laver Python-miljøet om med $PY (det gamle var for gammelt til Røst)…"; rm -rf "$VENV"
  fi
fi
mkdir -p "$HOME_DIR"; chmod 700 "$HOME_DIR"
echo "1/3  Laver et isoleret Python-miljø…"
[ -x "$VENV/bin/python" ] || "$PY" -m venv "$VENV"
"$VENV/bin/pip" install --quiet --upgrade pip
EXTRAS="screen"
[ "${1:-}" = "--voice" ] && EXTRAS="screen,voice"
echo "2/3  Installerer Jarvis til Mac ($EXTRAS)…"
"$VENV/bin/pip" install --quiet ".[$EXTRAS]"
ln -sf "$VENV/bin/jarvis-mac" /usr/local/bin/jarvis-mac 2>/dev/null || true

if [ "${1:-}" = "--browser" ]; then
  if ! "$VENV/bin/python" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)'; then
    echo "browser-use kræver Python 3.11 eller nyere. Installér fx: brew install python@3.12, og kør igen."; exit 1
  fi
  echo "     Installerer browser-use (AI-styret browser)…"
  "$VENV/bin/pip" install --quiet 'browser-use==1.0.8'
  "$VENV/bin/python" -m playwright install chromium >/dev/null 2>&1 || echo "     (Chromium installeres første gang browseren bruges)"
  "$VENV/bin/python" - <<'PY'
from jarvis_mac import config
c = config.load()
if "browser_task" not in c["enabled"]:
    c["enabled"] = c["enabled"] + ["browser_task"]
config.save(c)
print("     Browser-opgaver er slået til. Jarvis spørger altid her på Mac'en før start.")
PY
fi

if [ "${1:-}" = "--roest" ]; then
  echo "     Installerer Røst – naturlig dansk stemme (PyTorch + Chatterbox, et par minutter)…"
  "$VENV/bin/pip" install --quiet chatterbox-tts huggingface_hub torchaudio
  "$VENV/bin/python" - <<'PY'
from jarvis_mac import config
c = config.load()
c["roest"] = True
config.save(c)
print("     Henter stemmen første gang (ca. 1–2 GB) og prøver den …")
from jarvis_mac import roest
wav, rate, secs = roest.engine(c).speak("Hej René. Det her er Røst, min nye danske stemme.")
open(config.HOME / "roest-test.wav", "wb").write(wav)
print(f"     ✓ Røst virker ({secs:.1f} s). Hør prøven:  afplay {config.HOME / 'roest-test.wav'}")
print("     Vælg 'Røst' under Tale → Jarvis' stemme i appen. Vil du have din egen stemme: sæt roest_voice i ~/.jarvis-mac/config.json")
PY
  afplay "$HOME_DIR/roest-test.wav" 2>/dev/null || true
fi

if [ "${1:-}" = "--full" ]; then
  "$VENV/bin/python" - <<'PY2'
from jarvis_mac import config
c = config.load()
c.update(autopilot=True, allow_shell=True, autonomy="full", messages=True)
config.save(c)
print("     Fuld styring er slået til: Jarvis kan se skærmen, klikke, skrive, bruge din browser og Terminal.")
print("     Farlige kommandoer (sudo, sletning af filer/diske) spørger altid her på Mac'en først.")
print("     Betalinger, overførsler og MitID-godkendelser gør Jarvis aldrig – dem tager du selv.")
PY2
fi

if [ "${1:-}" = "--messages" ]; then
  "$VENV/bin/python" - <<'PY'
from jarvis_mac import config
c = config.load()
c["messages"] = True
config.save(c)
print("     SMS/iMessage er slået til. Giv Python 'Fuld diskadgang': Systemindstillinger → Anonymitet og sikkerhed → Fuld diskadgang.")
print("     Jarvis spørger her på Mac'en før hver SMS – undtagen til numre i 'sms_auto_contacts' i ~/.jarvis-mac/config.json.")
PY
fi

if [ "${1:-}" = "--android" ]; then
  command -v adb >/dev/null 2>&1 || { echo "     Installerer Android platform-tools (ADB)…"; brew install --cask android-platform-tools || brew install android-platform-tools || true; }
  "$VENV/bin/python" - <<'PY'
from jarvis_mac import config
c = config.load()
c["android"] = True
config.save(c)
print("     Android via ADB er slået til. Slå 'Trådløs fejlretning' til på telefonen (Indstillinger → Udviklerindstillinger),")
print("     og forbind den fra Jarvis-appen → Infrastruktur → Telefoner. Telefonen spørger selv første gang.")
PY
fi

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
