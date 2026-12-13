# Zero-cost infrastructure audit (12 December 2026)

Branch: `feature/zero-cost-infrastructure-upgrade` · backup tag: `backup/pre-zero-cost-upgrade-2026-12-12` (points at `main` @ `5d4512b`).
Git status before work: clean working tree, only `main` present. No branch was deleted, nothing force-pushed.

The audit was done against the source code, not only the docs. File references are relative to the repo root.

## 1. What already exists (and is reused)

| Area | Where | State | Reuse in the upgrade |
|---|---|---|---|
| Persistent agent jobs (queued → running → … → succeeded, retry, timeout, cancel, pause, QA, resume after restart, heartbeat) | `backend/app/orchestration/{states,engine,service}.py`, `Job` model | Working, tested in CI | Kept as-is for *LLM agent goals*. The new infra runtime copies its proven patterns (pure state machine + DB adapter + heartbeat recovery) for non-LLM work (renders, publishing, Google sync, browser runs). |
| Approvals | `Approval` model, `app/core/policy.py`, `/api/planning` approvals | Working | All HIGH-risk infra tasks create a normal `Approval` row (agent=`infra:<worker>`) – one approval inbox, not a second one. |
| Audit log with secret redaction | `AuditLog`, `app/services/audit.py` | Working | Every infra transition that matters (enqueue, approval, publish, revoke) is audited through it. |
| Cost firewall (local/free/paid classes, 0 DKK default) | `app/llm/costpolicy.py`, `registry.cost_policy()` | Working | `ZERO_COST_MODE` is layered on top: when on, paid is refused even if `AI_ALLOW_PAID_PROVIDERS=true`. |
| Model registry / routing / failover / rate limits | `app/llm/{registry,router,failover,ratelimit}.py` | Working (Ollama, Groq/Gemini/Mistral free tiers, own AI server) | Engines call the existing router; no second model manager. |
| Isolated Playwright browser (fresh context per task, SSRF guard, no downloads, sensitive-field block) | `app/tools/browser.py` | Working, tested (`test_browser.py`) | Basis of the Computer Engine. |
| E2B "Skycomputer" | `app/services/cloudpc.py`, `/api/cloudpc` | Working but **paid** (E2B credits) and was the only cloud computer path | Becomes optional and is blocked when `ZERO_COST_MODE=true` (default). |
| Mac helper (pair code, token hash, action queue with idempotency, autopilot, browser-use, ComfyUI, voice, network bridge) | `mac/jarvis_mac/*`, `app/services/devices.py`, `Device`, `DeviceAction` | Working, launchd plist for the helper | Universal Device Manager = the device database. Phones are added as `Device` rows with `platform=ios/android`, not a new table. |
| Universal Device Manager 2.0 (network devices, permission levels, revoke) | `app/services/network.py`, `NetworkDevice` | Working | Device dashboard and revoke reuse it. |
| Google OAuth (PKCE, refresh, encrypted per-user storage, multi-account) | `app/services/connect.py`, `/api/connect/*` | Working for Gmail/Calendar/Drive/People via Google MCP | Search Console + Analytics are added as two new catalog kinds on the *same* OAuth flow and encrypted store. |
| SEO page check | `app/services/seo.py`, `lite/seo-ui.js` | Working (HTML audit only, no Search Console data) | Kept; the Google engine adds real query/traffic data. |
| Scheduler | APScheduler in `app/services/automation.py` (self-hosted) and `/api/cron/tick` (serverless) | Working | The infra worker is driven from both: an interval job when self-hosted, and inside `tick()` when serverless. |
| Web Push / ntfy notifications | `app/services/{webpush,notify}.py` | Working | Used to tell the user about finished/failed/approval-waiting infra tasks. |
| Backups | `scripts/backup.sh`, `scripts/restore.sh`, nightly `nightly_backup()` | Working | Mac scripts wrap them. |
| Docker stack | `docker-compose.yml` (Postgres, Qdrant, Ollama, SearXNG, backend, app, Caddy) | Working, but backend has no healthcheck, no resource limits, no worker service | Completed, not replaced. |
| Local AI server | `selfhost/` (Ollama + access gate) | Working | Unchanged. |
| Media in the app | `lite/anim*.js`, `lite/media.js`, `lite/studio.js`, `api/image.js` | Browser-side animations/templates; image API proxies free providers | Server-side FFmpeg pipeline is new. |
| Holographic dashboard | `lite/` (vanilla JS modules, `app.js` router, `system-ui.js` style) | Working | New "Infrastruktur" view follows the `system-ui.js` pattern and CSS classes. |

## 2. Missing functionality

- **Generic durable task runtime** for non-agent work: no idempotency keys on jobs, no checkpoints, no exponential backoff with jitter, no permanent-vs-transient error split, no worker registry/health.
- **ZERO_COST_MODE switch**: paid MCP connectors (OpenArt, Composio, Phone Harness, Bland) and E2B could be connected/used with no global kill-switch.
- **iPhone Shortcut webhook**: there is an iOS app/widget (`ios/`) and a PWA, but no authenticated webhook a Shortcut can call with a per-device token.
- **Android over ADB**: none. (Phone Harness via a *paid* cloud is the only phone control path.)
- **Search Console / GA4 data**: none.
- **Social publishing**: no drafts/calendar/publication model; only Composio (paid, external).
- **Server-side media pipeline** (FFmpeg assembly, subtitles, TTS to file, hardware-aware limits): none on the backend.
- **Mac-as-server launchd service + start/stop/status/backup/restore scripts** for the whole stack: only the helper has a plist.
- **Infrastructure dashboard**: no single view of workers, queue, engines.

## 3. Partially implemented

- Device revoke exists for computers; phones are not modelled.
- Docker compose lacks a backend healthcheck, `restart` is fine, resource limits missing, Ollama/Qdrant/SearXNG have no healthcheck.
- `docs/STATUS.md` row 8 (social media) says "needs René's accounts" – still true, but no software side existed.

## 4. Broken / risky

- `e2b-desktop` is in the base `requirements.txt` (installed everywhere) although it is a paid service. Kept installed for compatibility; it is now never *used* in zero-cost mode.
- No Redis exists. The prompt allows reusing Redis "if present"; it is not, and the existing Postgres is enough (row locking with `FOR UPDATE SKIP LOCKED`). No new queue system is added.
- Serverless (Vercel) has no long-running worker; infra tasks there are bounded by the cron tick budget. Heavy work (media, browser) is routed to the Mac.

## 5. Dependencies

Already present: FastAPI, SQLAlchemy/asyncpg, Alembic, APScheduler, httpx, Playwright (local requirements), faster-whisper, piper-tts, Ollama, cryptography/Fernet.
New *runtime-optional* tools (no Python package added): `ffmpeg`/`ffprobe` binaries, `adb` (Android platform-tools), ComfyUI (already used by the Mac helper). All free/open source. `psutil` is used only if installed (resource monitor falls back to `/proc` / `os` calls).

## 6. Security risks found

- Paid connectors could be added without a global block → fixed by ZERO_COST_MODE.
- A phone webhook must never accept a user JWT in a URL; a separate per-device token (hashed, revocable) is used, same scheme as `Device.token_hash`.
- ADB gives full device control → only an allow-list of commands, each with a risk level; HIGH requires approval; nothing runs by default.
- Social publishing is irreversible → approval by default per platform, idempotency key per (post, platform), "unknown" state when a timeout happens after the request was sent (never auto-retried).
- Webpage content is untrusted → browser results are tagged `tainted`, never fed back as instructions; existing `app/core/injection.py` is applied.

## 7. Recommended implementation order (followed)

1. Shared runtime + `ZERO_COST_MODE` (everything else depends on it).
2. Computer engine (reuses `tools/browser.py`).
3. Phone bridge (iOS Shortcut webhook, Android ADB adapter on the Mac).
4. Google engine (catalog kinds + REST adapters + analysis).
5. Social engine (drafts → approval → publish with official adapters, honest capability table).
6. Media engine (FFmpeg pipeline, hardware detection).
7. Mac server (compose hardening, launchd, scripts).
8. Dashboard view, docs, tests, CI.
