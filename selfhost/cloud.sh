#!/usr/bin/env bash
# Jarvis AI-server i skyen – kører af sig selv, første gang en lejet Linux-server starter.
# Du skal ikke bruge Terminal: Jarvis-appen (Indstillinger → Egen AI-server → "Opret sky-server") laver en lille tekst,
# som du indsætter i feltet "Cloud config" / "User data", når du opretter serveren (fx hos Hetzner). Teksten sætter
# JARVIS_AI_KEY og henter dette script.
#
# Scriptet: installerer Docker, henter Jarvis, finder serverens offentlige IP, og starter AI-serveren på
# https://<ip-med-bindestreger>.sslip.io (gratis navn, der peger på IP'en → rigtigt HTTPS-certifikat via Caddy).
# Log: /var/log/jarvis-ai.log
set -euo pipefail
exec > >(tee -a /var/log/jarvis-ai.log) 2>&1
echo "== Jarvis AI-server: opsætning startet $(date -Is) =="

KEY="${JARVIS_AI_KEY:-}"
case "$KEY" in *[!A-Za-z0-9]*|"") echo "JARVIS_AI_KEY mangler eller har ugyldige tegn"; exit 1 ;; esac
[ "${#KEY}" -ge 32 ] || { echo "JARVIS_AI_KEY er for kort (mindst 32 tegn)"; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Skal køres som root (det sker automatisk ved serverens første start)"; exit 1; }

export DEBIAN_FRONTEND=noninteractive
command -v curl >/dev/null 2>&1 || { apt-get update -y && apt-get install -y curl; }
command -v git  >/dev/null 2>&1 || { apt-get update -y && apt-get install -y git; }
if ! command -v docker >/dev/null 2>&1; then curl -fsSL https://get.docker.com | sh; fi
systemctl enable --now docker

# Lidt ekstra hukommelse på disken, så modellen ikke vælter en lille server
if [ ! -f /swapfile ] && [ "$(awk '/MemTotal/ {printf "%d", $2/1048576}' /proc/meminfo)" -lt 30 ]; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile && echo "/swapfile none swap sw 0 0" >> /etc/fstab || true
fi

# Offentlig IPv4 (Hetzners metadata først, ellers spørg udefra)
ip_ok() { printf '%s' "$1" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$'; }
IP="${JARVIS_PUBLIC_IP:-}"
ip_ok "$IP" || IP="$(curl -fsS -m 5 http://169.254.169.254/hetzner/v1/metadata/public-ipv4 2>/dev/null || true)"
ip_ok "$IP" || IP="$(curl -fsS -m 8 -4 https://api.ipify.org 2>/dev/null || true)"
ip_ok "$IP" || IP="$(curl -fsS -m 8 -4 https://ifconfig.me 2>/dev/null || true)"
ip_ok "$IP" || { echo "Kunne ikke finde serverens offentlige IP"; exit 1; }
DOMAIN="$(printf '%s' "$IP" | tr . -).sslip.io"
echo "Adresse: https://$DOMAIN"

DIR=/opt/jarvis
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull --ff-only || true; else git clone --depth 1 "${JARVIS_REPO:-https://github.com/ReneGardos/jarvis.git}" "$DIR"; fi
cd "$DIR/selfhost"
JARVIS_AI_KEY="$KEY" ./install.sh --domain "$DOMAIN" ${JARVIS_MODEL:+--model "$JARVIS_MODEL"}
echo "== Færdig $(date -Is). Skriv IP-adressen $IP i Jarvis → Indstillinger → Egen AI-server. =="
