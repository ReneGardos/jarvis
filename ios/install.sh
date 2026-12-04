#!/bin/bash
# Bygger Jarvis, lægger Siri-data i appen og installerer den på din iPhone.
#   ./install.sh            – byg og installér (iPhone tilsluttet med kabel og låst op)
#   ./install.sh --build    – byg kun (bruges af CI)
#
# Hvorfor ikke bare "xtool dev"? xtool laver ikke de Siri-data (App Intents-metadata) som Xcode normalt laver,
# så "Hey Siri, spørg Jarvis" ville ikke virke. Her bygger Xcode dem, og de lægges ind i appen før installation.
set -euo pipefail
cd "$(dirname "$0")"
APP=xtool/Jarvis.app

echo "1/3  Bygger appen med xtool…"
xtool dev build

echo "2/3  Laver Siri-data med Xcode…"
if xcodebuild -scheme Jarvis-Package -destination 'generic/platform=iOS' -derivedDataPath .build/dd \
     CODE_SIGNING_ALLOWED=NO build -quiet; then
  META=$(find .build/dd/Build/Products -type d -name Metadata.appintents -path "*Jarvis.appintents*" | head -1)
  if [ -n "$META" ]; then
    rm -rf "$APP/Metadata.appintents"
    cp -R "$META" "$APP/Metadata.appintents"
    echo "     Siri-data lagt i appen."
  else
    echo "     Advarsel: Siri-data blev ikke lavet. Appen virker, men Siri-fraserne mangler."
  fi
else
  echo "     Advarsel: Xcode-byggeriet fejlede. Appen virker, men Siri-fraserne mangler."
fi

if [ "${1:-}" = "--build" ]; then echo "Bygget: $APP"; exit 0; fi

echo "3/3  Installerer på iPhonen (tilslut med kabel og lås op)…"
xtool install "$APP"
echo "Færdig. Åbn Jarvis på iPhonen."
