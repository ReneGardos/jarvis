#!/usr/bin/env bash
# Jarvis AI-server – din egen sprogmodel til Jarvis. Kør:   ./install.sh
#
#   ./install.sh                      vælg selv: Tailscale hvis installeret, ellers midlertidig Cloudflare-adresse
#   ./install.sh --tailscale          fast, gratis HTTPS-adresse via Tailscale Funnel (anbefalet hjemme)
#   ./install.sh --tunnel             gratis Cloudflare-adresse (skifter ved genstart – godt til at prøve)
#   ./install.sh --domain ai.firma.dk lejet server med eget domæne (DNS peger på serveren, port 80+443 åbne)
#   ./install.sh --model gemma4:26b   vælg model selv (ellers efter maskinens hukommelse)
#   ./install.sh --voice              også naturlig stemme + kloning af din egen stemme (VoiceStudio, ca. 2,4 GB)
#   ./install.sh --no-voice           uden stemme (standard: med, hvis maskinen har mindst 16 GB eller et grafikkort)
#   ./install.sh --show               vis forbindelseskoden igen
#   ./install.sh --stop               stop serveren
#   ./install.sh --dry-run            vis kun hvad der ville ske
#
# Flytning til en ny maskine: kopier denne mappe derhen (eller hent den fra GitHub), kør ./install.sh,
# og indsæt den nye forbindelseskode i Jarvis → Indstillinger → Egen AI-server. Det er det hele.
set -euo pipefail
cd "$(dirname "$0")"

MODE=""; MODEL=""; VISION=""; DOMAIN=""; DRY=0; ACTION="install"; VOICE="${JARVIS_VOICE:-auto}"
while [ $# -gt 0 ]; do
  case "$1" in
    --tailscale) MODE="tailscale" ;;
    --tunnel) MODE="tunnel" ;;
    --domain) MODE="domain"; DOMAIN="${2:-}"; shift ;;
    --model) MODEL="${2:-}"; shift ;;
    --vision) VISION="${2:-}"; shift ;;
    --no-vision) VISION="-" ;;
    --voice) VOICE=1 ;;
    --no-voice) VOICE=0 ;;
    --show) ACTION="show" ;;
    --stop) ACTION="stop" ;;
    --dry-run) DRY=1 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "Ukendt valg: $1 (se ./install.sh --help)"; exit 1 ;;
  esac
  shift
done

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
info() { printf '  %s\n' "$*"; }
die()  { printf '\n\033[31mFejl:\033[0m %s\n' "$*" >&2; exit 1; }
run()  { if [ "$DRY" = 1 ]; then echo "  [prøvekørsel] $*"; else "$@"; fi; }

OS="$(uname -s)"; ARCH="$(uname -m)"
GATE_PORT="${GATE_PORT:-8080}"

# ---------- Hvilken model passer til maskinen? ----------
ram_gb() {
  if [ -n "${RAM_GB:-}" ]; then echo "$RAM_GB"; return; fi
  if [ "$OS" = "Darwin" ]; then echo $(( $(sysctl -n hw.memsize) / 1073741824 ));
  else awk '/MemTotal/ {printf "%d", $2/1048576}' /proc/meminfo; fi
}
gpu_gb() {   # NVIDIA-grafikkortets hukommelse (0 = intet)
  if [ -n "${GPU_GB:-}" ]; then echo "$GPU_GB"; return; fi
  if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1; then
    nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | sort -n | tail -1 | awk '{printf "%d", $1/1024}'
  else echo 0; fi
}
# Gemma 4: dansk, billeder, værktøjer og tænkning i én model. Størrelse efter den hukommelse, modellen kan bruge.
pick_model() {
  local ram gpu usable
  ram="$(ram_gb)"; gpu="$(gpu_gb)"
  if [ "$gpu" -gt 0 ]; then usable="$gpu"                                  # NVIDIA: grafikkortets hukommelse
  elif [ "$OS" = "Darwin" ] && [ "$ARCH" = "arm64" ]; then usable=$(( ram * 70 / 100 ))   # Apple-chip deler hukommelsen
  else usable=$(( ram * 40 / 100 )); fi                                     # kun processor: langsommere – vælg mindre
  if   [ "$usable" -ge 30 ]; then echo "gemma4:31b"
  elif [ "$usable" -ge 18 ]; then echo "gemma4:26b"
  elif [ "$usable" -ge 6 ];  then echo "gemma4:e4b"
  else echo "gemma4:e2b"; fi
}
FALLBACKS="gemma3:12b gemma3:4b qwen3.5:4b"
# Compose-filer (NVIDIA-grafikkort får sin egen tilføjelse). Arrays skrives så de også virker i Macs gamle bash 3.2.
FILES=(-f docker-compose.yml)
if [ "$OS" != "Darwin" ] && [ "$(gpu_gb)" -gt 0 ]; then FILES+=(-f gpu-nvidia.yml); fi

new_key() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex 32; else head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; fi
}
envget() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -1 || true; }
compose() { docker compose --env-file .env "${FILES[@]}" "$@"; }
has_docker() { command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; }

show_code() {
  local url key code
  url="$(envget PUBLIC_URL)"; key="$(envget JARVIS_AI_KEY)"
  [ -n "$url" ] && [ -n "$key" ] || die "Ingen forbindelse endnu – kør ./install.sh først."
  code="jarvis-ai:$(printf '%s\n%s' "$url" "$key" | base64 | tr -d '\n')"
  say "Forbindelseskode til Jarvis"
  info "Åbn Jarvis → Indstillinger → Egen AI-server → indsæt koden:"
  printf '\n%s\n\n' "$code"
  info "Adresse: $url   (nøglen står i koden – del den ikke med andre)"
  umask 077; printf '%s\n' "$code" > forbindelseskode.txt
  info "Koden er også gemt i $(pwd)/forbindelseskode.txt"
}

if [ -n "${JARVIS_PICK_ONLY:-}" ]; then pick_model; exit 0; fi   # til tests
if [ "$ACTION" = "show" ]; then show_code; exit 0; fi
if [ "$ACTION" = "stop" ]; then
  has_docker && compose --profile gate --profile ollama --profile tunnel --profile domain --profile voice down || true
  command -v tailscale >/dev/null 2>&1 && tailscale funnel --https=443 off >/dev/null 2>&1 || true
  say "Jarvis AI-server er stoppet."; exit 0
fi

# ---------- 1. Forudsætninger ----------
say "Jarvis AI-server – opsætning"
[ -z "$MODEL" ] && MODEL="$(pick_model)"
info "Maskine: $OS/$ARCH, $(ram_gb) GB RAM$( [ "$(gpu_gb)" -gt 0 ] && echo ", NVIDIA $(gpu_gb) GB" )"
info "Model: $MODEL"
if [ -z "$MODE" ]; then
  if command -v tailscale >/dev/null 2>&1; then MODE="tailscale"; else MODE="tunnel"; fi
fi
[ "$MODE" = "domain" ] && [ -z "$DOMAIN" ] && die "--domain kræver et navn, fx --domain ai.mitfirma.dk"
info "Adgang udefra: $MODE${DOMAIN:+ ($DOMAIN)}"
# Stemme (VoiceStudio): kører i Docker på Linux. På Mac bruges VoiceStudio-appen i stedet (Docker kan ikke bruge Apple-chippen).
if [ "$VOICE" = "auto" ]; then
  if [ "$OS" != "Darwin" ] && { [ "$(gpu_gb)" -gt 0 ] || [ "$(ram_gb)" -ge 15 ]; }; then VOICE=1; else VOICE=0; fi
fi
[ "$OS" = "Darwin" ] && [ "$VOICE" = 1 ] && { info "Stemmen: på Mac – hent VoiceStudio-appen (https://github.com/debpalash/VoiceStudio). Springer over her."; VOICE=0; }
info "Naturlig stemme (VoiceStudio): $( [ "$VOICE" = 1 ] && echo ja || echo nej )"

if ! has_docker; then
  if [ "$OS" = "Darwin" ]; then die "Docker Desktop mangler eller kører ikke. Hent det på https://www.docker.com/products/docker-desktop/, start det, og kør igen."
  else die "Docker mangler. Installér med: curl -fsSL https://get.docker.com | sh   – og kør igen."; fi
fi

# ---------- 2. Nøgle og indstillinger (.env) ----------
KEY="${JARVIS_AI_KEY:-}"                      # sky-opsætning (cloud.sh) giver nøglen med, så appen kender den på forhånd
[ -n "$KEY" ] || KEY="$(envget JARVIS_AI_KEY)"
[ -n "$KEY" ] || KEY="$(new_key)"
if [ "$OS" = "Darwin" ]; then OLLAMA_URL="http://host.docker.internal:11434"; else OLLAMA_URL="http://ollama:11434"; fi
[ "$VISION" = "-" ] && VISION="" || VISION="${VISION:-$MODEL}"     # Gemma 4 forstår også billeder
write_env() {
  umask 077
  cat > .env <<EOF
# Jarvis AI-server – lavet af install.sh $(date +%Y-%m-%d). HEMMELIG: del ikke denne fil.
JARVIS_AI_KEY=$KEY
JARVIS_MODEL=$MODEL
JARVIS_VISION_MODEL=$VISION
OLLAMA_URL=$OLLAMA_URL
GATE_PORT=$GATE_PORT
DOMAIN=$DOMAIN
PUBLIC_URL=${PUBLIC_URL:-}
VOICE_URL=$( [ "$VOICE" = 1 ] && echo http://voice:3900 || true )
EOF
}
PUBLIC_URL="$(envget PUBLIC_URL)"
[ "$DRY" = 1 ] || write_env

# ---------- 3. Modellen ----------
say "Henter modellen (første gang kan det tage 5-30 minutter)…"
pull() {
  if [ "$OS" = "Darwin" ]; then ollama pull "$1"; else compose --profile ollama exec -T ollama ollama pull "$1"; fi
}
if [ "$OS" = "Darwin" ]; then
  # Docker på Mac kan ikke bruge Apple-chippens grafik → Ollama kører som almindelig Mac-app (meget hurtigere)
  if ! command -v ollama >/dev/null 2>&1; then
    if command -v brew >/dev/null 2>&1; then run brew install ollama
    else die "Ollama mangler. Hent appen på https://ollama.com/download, start den, og kør igen."; fi
  fi
  if ! curl -fsS http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
    if [ -d /Applications/Ollama.app ]; then run open -a Ollama
    elif command -v brew >/dev/null 2>&1; then run brew services start ollama
    else run sh -c 'nohup ollama serve >/tmp/ollama.log 2>&1 &'; fi
    for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:11434/api/version >/dev/null 2>&1 && break; sleep 1; done
  fi
  [ "$DRY" = 1 ] || curl -fsS http://127.0.0.1:11434/api/version >/dev/null || die "Ollama starter ikke. Åbn Ollama-appen og kør igen."
else
  if [ "$(gpu_gb)" -gt 0 ]; then info "Bruger NVIDIA-grafikkortet."; fi
  run docker compose --env-file .env "${FILES[@]}" --profile ollama up -d ollama
  for _ in $(seq 1 30); do [ "$DRY" = 1 ] && break; compose --profile ollama exec -T ollama ollama --version >/dev/null 2>&1 && break; sleep 1; done
fi
if [ "$DRY" = 0 ] && ! pull "$MODEL"; then
  info "Kunne ikke hente $MODEL – prøver en ældre, velkendt model."
  for m in $FALLBACKS; do if pull "$m"; then MODEL="$m"; VISION="$m"; write_env; break; fi; done
fi
[ "$DRY" = 1 ] && run "pull $MODEL"

# ---------- 4. Adgangsvagt + adgang udefra ----------
say "Starter adgangsvagten…"
PROFILES=(--profile gate)
[ "$OS" = "Darwin" ] || PROFILES+=(--profile ollama)
[ "$MODE" = "tunnel" ] && PROFILES+=(--profile tunnel)
[ "$MODE" = "domain" ] && PROFILES+=(--profile domain)
[ "$VOICE" = 1 ] && PROFILES+=(--profile voice)
run docker compose --env-file .env "${FILES[@]}" "${PROFILES[@]}" up -d --build

if [ "$DRY" = 0 ]; then
  for _ in $(seq 1 30); do curl -fsS "http://127.0.0.1:$GATE_PORT/health" >/dev/null 2>&1 && break; sleep 1; done
  curl -fsS "http://127.0.0.1:$GATE_PORT/health" >/dev/null || die "Adgangsvagten svarer ikke – se: docker compose logs gate"
fi

case "$MODE" in
  tailscale)
    command -v tailscale >/dev/null 2>&1 || die "Tailscale mangler. Hent på https://tailscale.com/download, log ind, og kør igen."
    run tailscale funnel --bg "$GATE_PORT"
    [ "$DRY" = 1 ] || PUBLIC_URL="$(tailscale funnel status 2>/dev/null | grep -o 'https://[^ ]*\.ts\.net' | head -1)"
    [ "$DRY" = 1 ] || [ -n "$PUBLIC_URL" ] || die "Tailscale Funnel er ikke slået til for din konto. Slå 'Funnel' til på https://login.tailscale.com/admin/acls og kør igen."
    ;;
  tunnel)
    info "Venter på Cloudflare-adressen…"
    for _ in $(seq 1 40); do
      [ "$DRY" = 1 ] && break
      PUBLIC_URL="$(compose --profile tunnel logs tunnel 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1 || true)"
      [ -n "$PUBLIC_URL" ] && break; sleep 2
    done
    [ "$DRY" = 1 ] || [ -n "$PUBLIC_URL" ] || die "Fik ingen Cloudflare-adresse – se: docker compose logs tunnel"
    info "OBS: Cloudflare-adressen skifter, hvis maskinen genstarter. Kør så ./install.sh igen og indsæt den nye kode."
    info "     Fast adresse: installér Tailscale og kør ./install.sh --tailscale"
    ;;
  domain) PUBLIC_URL="https://$DOMAIN" ;;
esac
[ "$DRY" = 1 ] && { say "Prøvekørsel færdig – intet er ændret."; exit 0; }
write_env

# ---------- 5. Prøv modellen (varmer den også op) ----------
say "Prøver modellen…"
ANSWER="$(curl -fsS -m 300 "http://127.0.0.1:$GATE_PORT/v1/chat/completions" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"Svar kun med ordet: klar"}],"max_tokens":20,"stream":false}' 2>/dev/null || true)"
if printf '%s' "$ANSWER" | grep -qi 'klar'; then info "Modellen svarer ✓"; else info "Modellen svarede ikke som ventet (den kan stadig være ved at starte). Svar: ${ANSWER:0:200}"; fi
if curl -fsS -m 20 "$PUBLIC_URL/health" >/dev/null 2>&1; then info "Adressen udefra virker ✓ ($PUBLIC_URL)"; else info "Kunne ikke nå $PUBLIC_URL udefra endnu – vent et minut og prøv 'Test forbindelsen' i Jarvis."; fi

if [ "$VOICE" = 1 ]; then
  say "Starter stemmen (første gang hentes ca. 2,4 GB – op til 15 minutter)…"
  VOK=0
  for _ in $(seq 1 90); do
    curl -fsS -m 10 "http://127.0.0.1:$GATE_PORT/v1/voice/info" -H "Authorization: Bearer $KEY" 2>/dev/null | grep -q '"ok":true' && { VOK=1; break; }
    sleep 10
  done
  if [ "$VOK" = 1 ]; then
    curl -fsS -m 300 "http://127.0.0.1:$GATE_PORT/v1/voice/speech" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
      -d '{"input":"Hej. Jeg er klar."}' -o /tmp/jarvis-voice-test.mp3 2>/dev/null && info "Stemmen svarer ✓" || info "Stemmen kører, men prøven fejlede – se: docker compose logs voice"
  else info "Stemmen er ikke klar endnu (den henter stadig). Prøv 'Hør stemmen' i Jarvis om lidt."; fi
fi

show_code
say "Færdig. Maskinen skal være tændt (og ikke gå i dvale), når Jarvis skal bruge den."
info "Er den slukket, bruger Jarvis automatisk gratis-AI'en som reserve."
