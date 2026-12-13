# Mac as the JARVIS server

The existing Docker stack (`docker-compose.yml`) is completed, not replaced: Postgres, Qdrant, Ollama, SearXNG,
backend, **worker** (new), app, optional Caddy. Target: Mac M1, 16 GB RAM.

## Install (exact commands)

```bash
# 1. Tools (free): Docker Desktop (or: brew install colima docker docker-compose && colima start --cpu 4 --memory 8)
brew install --cask docker
brew install ffmpeg git
# Ollama natively for Metal GPU acceleration (Docker on macOS has no GPU):
brew install --cask ollama && open -a Ollama
ollama pull qwen2.5:7b-instruct && ollama pull nomic-embed-text

# 2. JARVIS
git clone https://github.com/ReneGardos/jarvis.git && cd jarvis
git checkout feature/zero-cost-infrastructure-upgrade      # until it is merged
python3 scripts/gen_secrets.py >> .env                     # or copy .env.example → .env and fill in
echo "OLLAMA_URL=http://host.docker.internal:11434" >> .env
echo "ZERO_COST_MODE=true" >> .env

# 3. Start + autostart after login
./mac/server/start-jarvis.sh
./mac/server/install-launchd.sh
./mac/server/status-jarvis.sh
```
App: http://127.0.0.1:3000 (or GitHub Pages pointed at your server). API: http://127.0.0.1:8000.

## Scripts (`mac/server/`)

| Script | Does |
|---|---|
| `start-jarvis.sh` | waits for Docker, `compose up -d`, waits for `/api/health` |
| `stop-jarvis.sh` | graceful stop (worker gets 60 s to finish its task); never deletes volumes |
| `restart-jarvis.sh` | stop + start |
| `status-jarvis.sh` | services + health, workers + queue, power settings, disk, last log events |
| `backup-jarvis.sh` | encrypted DB backup (existing `run_backup`) + `data/infra` files (browser sessions excluded); keeps 14 |
| `restore-jarvis.sh DB.tar.gz.enc [FILES.tar.gz]` | restores DB (existing `scripts/restore.sh`, needs the same `JARVIS_MASTER_KEY`) and files |
| `install-launchd.sh [--remove]` | LaunchAgent `dk.jarvis.server` → `supervisor.sh` |
| `supervisor.sh` | (launchd) start after login, health check every minute, restart exited/unhealthy services, restart backend after 3 failed health checks, `compose stop` on SIGTERM |

Logs: `~/Library/Logs/Jarvis/server.log` (one JSON object per line) + `docker compose logs` (rotated, 3 × 10 MB per service).

## Docker hardening

Health checks (Postgres, Ollama, backend `/api/health`, worker `--health` = reported to the DB within 3 minutes),
`restart: unless-stopped`, persistent volumes (`pgdata`, `qdrant`, `ollama`, `./data/*`), memory limits (Postgres 1 GB,
Qdrant 1 GB, SearXNG 512 MB, backend 2 GB, worker 4 GB / 4 CPUs), internal network, and **every port bound to
127.0.0.1** – databases are never exposed. Public access only through Caddy (HTTPS) with JARVIS' own login.

## Recovery

Tasks, checkpoints and history are in Postgres. When the Mac sleeps, reboots or Docker restarts:
queued tasks wait; a task that was running is re-queued from its checkpoint by the next worker (stale heartbeat
> 120 s) – or failed after `max_attempts`; the worker is shown offline in Infrastruktur; the user gets a
notification "Afbrudte opgaver genoptages". Idempotency keys prevent duplicates; risky steps that may have happened
become *uncertain* instead of being repeated.

## Strøm og dvale

A sleeping Mac is not a server. JARVIS does not assume otherwise – work simply waits.

* **Mac mini / iMac:** System Settings → Energy → *Prevent automatic sleeping*, *Start up automatically after a power failure*,
  *Wake for network access*. Terminal equivalent: `sudo pmset -a sleep 0 disksleep 0 autorestart 1 womp 1`.
* **MacBook:** sleeps when the lid is closed unless it is on power **and** has an external display (clamshell). Keep it
  open on power, or accept that tasks pause: `sudo pmset -c sleep 0 disksleep 0` (on charger only).
* Enable automatic login for your user (Users & Groups) and Docker Desktop's "Start when you log in", since LaunchAgents
  and Docker Desktop start after login. (A LaunchDaemon at boot would need root and does not work with Docker Desktop.)

## Remote access

* **Default:** Caddy profile `https` with your domain (`JARVIS_DOMAIN`), automatic HTTPS, JARVIS login on everything;
  `PUBLIC_API_URL=https://your-domain` enables signed media links for social platforms.
* **Private network (optional):** Tailscale's free Personal plan (verify the current terms before relying on it) or
  WireGuard (open source, self-run). Neither is required.
* Never expose ports 5432 (Postgres), 6333 (Qdrant) or 11434 (Ollama) to the internet.

## Free cloud fallback (what it genuinely does)

* **GitHub Actions:** the existing `cron-tick.yml` calls `/api/cron/tick` every 15 minutes (bounded jobs, also infra
  tasks that do not need the Mac) and runs CI. No GPU, no long jobs.
* **GitHub Pages:** the static app (`lite/`).
* **Vercel + Neon (existing deployment):** two ways to combine it with the Mac –
  * *Mac only*: everything on the Mac with the local Postgres (this document). Simplest; nothing works while the Mac sleeps.
  * *Hybrid*: keep the Vercel API + Neon database always on, and run **only the worker** on the Mac against Neon:
    `docker compose run -d --no-deps --name jarvis-worker -e DATABASE_URL="$NEON_URL" worker`. Tasks queued from the phone while
    the Mac sleeps wait in Neon; Mac-only kinds (browser, FFmpeg, ADB) run when it wakes. Neon's free plan has its own
    limits (check them before relying on it).
* No always-on free compute is assumed.
