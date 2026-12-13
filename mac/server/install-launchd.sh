#!/usr/bin/env bash
# Gør Mac'en til Jarvis-server: launchd starter stakken efter login og holder den kørende.
#   ./mac/server/install-launchd.sh            installér og start
#   ./mac/server/install-launchd.sh --remove   fjern (stopper ikke Docker-data)
source "$(dirname "$0")/common.sh"
LABEL=dk.jarvis.server
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"; echo "Fjernet. Stakken kører videre, til du kører ./mac/server/stop-jarvis.sh"; exit 0
fi
chmod +x "$JARVIS_ROOT"/mac/server/*.sh
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$JARVIS_ROOT/mac/server/supervisor.sh</string></array>
  <key>EnvironmentVariables</key><dict><key>JARVIS_ROOT</key><string>$JARVIS_ROOT</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ExitTimeOut</key><integer>90</integer>
  <key>StandardOutPath</key><string>$LOG_DIR/launchd.out.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/launchd.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl load "$PLIST"
echo "✓ Jarvis starter nu automatisk efter login og genstartes, hvis noget går ned."
echo "  Status: ./mac/server/status-jarvis.sh   Log: $LOG"
echo "  Strøm og dvale (vigtigt på en MacBook): se docs/MAC_SERVER.md#strøm-og-dvale"
