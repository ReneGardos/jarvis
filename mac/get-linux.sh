#!/bin/bash
# Jarvis på Linux – henter, installerer, forbinder og starter hjælperen:
#
#   curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get.sh | bash -s -- KODE
#   … | bash -s -- KODE --virtuel-skaerm      en server uden skærm (VPS) får sin egen virtuelle skærm med en browser
#
# KODE får du i appen: Styring → Forbind en computer. Kør linjen igen for at opdatere. Fjern igen:  … | bash -s -- --fjern
set -euo pipefail
CODE="" VIRTUAL=0
HOME_DIR="$HOME/.jarvis-mac"; VENV="$HOME_DIR/venv"; START="$HOME_DIR/start.sh"
AUTO="$HOME/.config/autostart/jarvis.desktop"; UNIT="$HOME/.config/systemd/user/jarvis-styring.service"
PACKAGE="${JARVIS_PACKAGE:-jarvis-mac @ https://github.com/ReneGardos/jarvis/archive/refs/heads/main.zip#subdirectory=mac}"
stop() { systemctl --user disable --now jarvis-styring.service >/dev/null 2>&1 || true; [ -f "$HOME_DIR/pid" ] && kill -- "-$(cat "$HOME_DIR/pid")" 2>/dev/null || true; rm -f "$HOME_DIR/pid"; }
for a in "$@"; do case "$a" in
  --virtuel-skaerm) VIRTUAL=1 ;;
  --fjern) stop; rm -f "$AUTO" "$UNIT" "$START"; echo "Jarvis er stoppet og starter ikke længere. Fjern også computeren i appen, så dens nøgle bliver ugyldig."; exit 0 ;;
  *) CODE="$a" ;; esac; done

SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"
need=""
python3 -c 'import venv, ensurepip' 2>/dev/null || need="$need python3-venv"
command -v tesseract >/dev/null || need="$need tesseract-ocr tesseract-ocr-dan"
command -v xclip >/dev/null || need="$need xclip"
ldconfig -p 2>/dev/null | grep -q libXtst.so.6 || need="$need libxtst6"
command -v notify-send >/dev/null || need="$need libnotify-bin"
[ $VIRTUAL = 1 ] && { command -v Xvfb >/dev/null || need="$need xvfb"; command -v openbox >/dev/null || need="$need openbox"; } || { command -v zenity >/dev/null || need="$need zenity"; }
if [ -n "$need" ]; then
  if command -v apt-get >/dev/null; then
    echo "▶ Installerer:$need (din adgangskode til computeren kan blive bedt om)"
    $SUDO apt-get update -qq || true
    # shellcheck disable=SC2086
    $SUDO apt-get install -y -qq $need </dev/null >/dev/null || echo "  Noget kunne ikke installeres – jarvis-mac status viser, hvad der mangler."
  else
    echo "Installér selv disse pakker med din pakkehåndtering (navnene kan hedde noget lidt andet):$need"
  fi
fi
if [ $VIRTUAL = 1 ] && ! command -v firefox >/dev/null && ! command -v firefox-esr >/dev/null && ! command -v chromium >/dev/null && ! command -v google-chrome >/dev/null; then
  echo "▶ Installerer en browser…"
  $SUDO apt-get install -y -qq firefox-esr </dev/null >/dev/null 2>&1 || $SUDO apt-get install -y -qq chromium </dev/null >/dev/null 2>&1 || $SUDO apt-get install -y -qq firefox </dev/null >/dev/null 2>&1 || echo "  Ingen browser kunne installeres – installér selv en."
fi

echo "▶ Installerer hjælperen…"
mkdir -p "$HOME_DIR"; chmod 700 "$HOME_DIR"
[ -x "$VENV/bin/python" ] || python3 -m venv "$VENV"
"$VENV/bin/pip" install --quiet --upgrade "$PACKAGE"
"$VENV/bin/jarvis-mac" full

[ $VIRTUAL = 1 ] && V='export DISPLAY=:90
unset WAYLAND_DISPLAY
rm -f /tmp/.X90-lock
Xvfb :90 -screen 0 1440x900x24 -nolisten tcp >/dev/null 2>&1 &
sleep 2
openbox >/dev/null 2>&1 &' || V=''
cat > "$START" <<S
#!/bin/bash
$V
while true; do "$VENV/bin/jarvis-mac" run >>"$HOME_DIR/run.log" 2>&1; sleep 10; done
S
chmod 700 "$START"

if [ -n "$CODE" ]; then
  echo "▶ Forbinder til din Jarvis…"
  if [ $VIRTUAL = 1 ]; then rm -f /tmp/.X90-lock; Xvfb :90 -screen 0 1440x900x24 -nolisten tcp >/dev/null 2>&1 & X=$!; sleep 2; export DISPLAY=:90; unset WAYLAND_DISPLAY; fi
  "$VENV/bin/jarvis-mac" pair "$CODE" ${JARVIS_SERVER:+--server "$JARVIS_SERVER"}
  [ $VIRTUAL = 1 ] && { kill "$X" 2>/dev/null; wait "$X" 2>/dev/null || true; }
fi
grep -q '"token": "jdv_' "$HOME_DIR/config.json" 2>/dev/null || { echo "Ikke forbundet endnu: lav en kode i appen (Styring → Forbind en computer), og kør linjen igen med koden."; exit 1; }

stop
if [ $VIRTUAL = 1 ] && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$(dirname "$UNIT")"
  printf '[Unit]\nDescription=Jarvis styring\n[Service]\nExecStart=/bin/bash %s\nRestart=always\n[Install]\nWantedBy=default.target\n' "$START" > "$UNIT"
  systemctl --user daemon-reload; systemctl --user enable --now jarvis-styring.service >/dev/null 2>&1
  loginctl enable-linger "$(id -un)" >/dev/null 2>&1 || echo "  Kør  sudo loginctl enable-linger $(id -un)  så den også kører, når du er logget ud."
else
  mkdir -p "$(dirname "$AUTO")"      # skærmen findes først, når du er logget ind – derfor autostart sammen med skrivebordet
  printf '[Desktop Entry]\nType=Application\nName=Jarvis\nExec=/bin/bash "%s"\nX-GNOME-Autostart-enabled=true\n' "$START" > "$AUTO"
  setsid bash "$START" </dev/null >/dev/null 2>&1 &
  echo $! > "$HOME_DIR/pid"
  [ $VIRTUAL = 1 ] && echo "  Serveren har ikke systemd for din bruger: tilføj selv  @reboot bash $START  i crontab -e for at starte efter genstart."
fi
echo "✓ Færdig. Åbn Styring i appen."
[ $VIRTUAL = 1 ] || [ "${XDG_SESSION_TYPE:-}" != wayland ] || echo "  Bemærk: Du bruger Wayland. Skærm og mus kræver X11 – vælg “… på Xorg”, næste gang du logger ind. Filer og terminal virker allerede."
