# Integration status – zero-cost infrastructure

Statuses: **IMPLEMENTED AND TESTED** (automated test evidence in CI or a real local run) · **IMPLEMENTED, HARDWARE TEST
PENDING** · **IMPLEMENTED, ACCOUNT APPROVAL PENDING** · **PARTIALLY IMPLEMENTED** · **NOT IMPLEMENTED** · **BLOCKED**.
"Tested" never means tested against a real third-party account: no Google/Meta/LinkedIn/TikTok/Pinterest credentials
were used. Those adapters are tested with API-shaped mocked responses.

## Shared runtime

| Feature | Status | Evidence |
|---|---|---|
| Durable task queue on existing Postgres (9 states, idempotency, checkpoints, history) | IMPLEMENTED AND TESTED | `test_infra_runtime.py`, `test_infra_api.py::test_runtime_over_http` |
| Retries with exponential backoff + jitter, no retry of auth/permanent/uncertain errors | IMPLEMENTED AND TESTED | same |
| Crash/restart recovery (stale heartbeat → re-queue from checkpoint, user notified) | IMPLEMENTED AND TESTED | `recover_stale` in the HTTP test |
| Approvals through the existing inbox (approve/reject/cancel) | IMPLEMENTED AND TESTED | HTTP test |
| Tenant isolation of tasks | IMPLEMENTED AND TESTED | HTTP test |
| Standalone worker (`python -m app.infra.worker`, graceful SIGTERM, `--health`) | IMPLEMENTED, HARDWARE TEST PENDING | runs in docker-compose `worker`; not started in CI |
| Agents can queue engine tasks, never approve | IMPLEMENTED AND TESTED | `test_agents_can_queue_engine_tasks_but_never_approve` |
| `ZERO_COST_MODE` (paid AI, E2B, per-use connectors blocked; nothing deleted) | IMPLEMENTED AND TESTED | `test_zero_cost_blocks_paid_connectors_and_e2b`, `test_cost_policy_respects_zero_cost_mode` |
| Redis | NOT IMPLEMENTED (by design) | none existed; Postgres row locking is used instead |

## Engine 1 – Computer

| Feature | Status | Evidence |
|---|---|---|
| Headless Chromium: read, extract, screenshot, multi-step workflow, download | IMPLEMENTED AND TESTED | real Chromium in `test_infra_engines.py` |
| Session isolation / saved named session (600 file mode) | IMPLEMENTED AND TESTED | `test_sessions_are_isolated_unless_a_named_session_is_used` |
| Safety policy: approval before risky steps, no repeat after crash | IMPLEMENTED AND TESTED | `test_browser_safety_policy`, `test_workflow_handler_stops_for_approval…` |
| Visible browser mode on the Mac | IMPLEMENTED, HARDWARE TEST PENDING | needs a display |
| Upload from Jarvis' own folder | IMPLEMENTED, HARDWARE TEST PENDING | code path not exercised by a test |
| E2B optional and disabled by default | IMPLEMENTED AND TESTED | `/api/cloudpc/run` → 409 in zero-cost mode |

## Engine 2 – Phone bridge

| Feature | Status | Evidence |
|---|---|---|
| iPhone: per-phone key, `/ask`, `/share`, `/inbox`, `/workflow`, approvals, permissions | IMPLEMENTED AND TESTED | `test_phone_bridge_ios_and_revocation` (HTTP) |
| iPhone: Mac builds + signs the two Shortcuts, QR links in the app, links expire/wipe | IMPLEMENTED, HARDWARE TEST PENDING | plist structure + signing call tested with a fake `shortcuts`; HTTP flow tested; not yet imported on a real iPhone |
| Jarvis til Mac updates itself (1.6+), one-tap update for 1.4/1.5 | IMPLEMENTED, HARDWARE TEST PENDING | fake `git`/`pip` tests; HTTP test of the update action |
| Android over ADB via the Mac (info, screenshot, launch, input, files, notifications) | IMPLEMENTED, HARDWARE TEST PENDING | `mac/tests/test_android.py` with a fake `adb`; no real phone available |
| Android found automatically (mDNS + USB), QR pairing, auto-reconnect by serial, ADB fetched automatically, periodic search | IMPLEMENTED, HARDWARE TEST PENDING | fake-`adb` tests on the Mac side, `test_android_phones_are_found_and_connected_without_typing_anything` (HTTP), QR decoded with OpenCV from the rendered page |
| Revocation (immediate) | IMPLEMENTED AND TESTED | HTTP test; Android `android_forget` tested on the Mac side |
| Unified device dashboard | IMPLEMENTED AND TESTED | `lite/tests/infra_ui.py` |
| Android companion app / AccessibilityService | NOT IMPLEMENTED | would need a separate Android app; ADB covers the approved actions |
| Push notifications | IMPLEMENTED AND TESTED (existing ntfy/Web Push) | reused, `phone.notify` kind |

## Engine 3 – Google

| Feature | Status | Evidence |
|---|---|---|
| OAuth (existing PKCE flow + refresh + encrypted store) with `gsc` / `ga4` kinds | IMPLEMENTED, ACCOUNT APPROVAL PENDING | needs your Google Cloud OAuth client |
| Search Console + GA4 adapters, quota/auth error handling | IMPLEMENTED, ACCOUNT APPROVAL PENDING | mocked official-API responses in `test_google_engine_with_mocked_official_api` |
| Analysis: declining queries, low CTR, potential, comparison, trend, weekly report, recommendation tracking + results | IMPLEMENTED AND TESTED | `test_infra_engines.py` + HTTP test |
| Multiple websites/profiles | IMPLEMENTED AND TESTED | `google_properties` table, CRUD in HTTP test |

## Engine 4 – Social

| Feature | Status | Evidence |
|---|---|---|
| Drafts, calendar, approval, trusted platforms, failed publish keeps draft, uncertain outcome, no duplicates | IMPLEMENTED AND TESTED | `test_social_publishing_approval_failures_and_no_duplicates` |
| AI drafts (`social.generate`) | IMPLEMENTED, HARDWARE TEST PENDING | parser tested; needs a running local/free model |
| Facebook, Instagram, LinkedIn (text), YouTube, TikTok, Pinterest, Google Business Profile adapters | IMPLEMENTED, ACCOUNT APPROVAL PENDING | written against the official endpoints; not run against live accounts |
| LinkedIn images/video, Instagram carousels | NOT IMPLEMENTED | |
| Engagement metrics | PARTIALLY IMPLEMENTED | YouTube, Facebook, Instagram only; others report "not available" |

## Engine 5 – Media

| Feature | Status | Evidence |
|---|---|---|
| FFmpeg video pipeline (title cards, Ken Burns, crossfades, narration track, subtitles burned/soft, licensed music only) | IMPLEMENTED AND TESTED | real FFmpeg in `test_infra_media.py`; render through the queue in `test_media_render_through_the_queue` |
| Export 16:9 / 9:16 / 1:1 / 4:5, image ops | IMPLEMENTED AND TESTED | same |
| Hardware-aware limits and render profiles | IMPLEMENTED AND TESTED | `test_hardware_aware_decisions_for_m1_16gb` |
| Piper narration, Whisper subtitles | IMPLEMENTED, HARDWARE TEST PENDING | voice models not present in CI; pipeline renders silent scenes then |
| ComfyUI AI images through the Mac helper | IMPLEMENTED, HARDWARE TEST PENDING | needs ComfyUI on the Mac |
| ComfyUI AI *video* clips | NOT IMPLEMENTED | falls back to slideshow with motion (documented) |
| Free remote GPU fallback | BLOCKED | no verified free GPU service exists; GitHub Actions has no free GPU |

## Engine 6 – Mac server / cloud

| Feature | Status | Evidence |
|---|---|---|
| docker-compose: worker, healthchecks, log rotation, memory limits, localhost-only ports | IMPLEMENTED AND TESTED | `docker compose config` validated in CI (js job) |
| launchd supervisor + start/stop/restart/status/backup/restore scripts | IMPLEMENTED, HARDWARE TEST PENDING | `bash -n` in CI; needs a Mac |
| Health/resources endpoint, model-fit table | IMPLEMENTED AND TESTED | `/api/infra/status` in HTTP test; monitor unit tests |
| Hardware-aware *routing* inside the model router | PARTIALLY IMPLEMENTED | fit is computed and shown; the router does not yet skip models that do not fit |
| Remote access via Caddy HTTPS (existing) | IMPLEMENTED (existing) | |
| Tailscale / WireGuard | NOT IMPLEMENTED | documented as optional |

## Dashboard

| Feature | Status | Evidence |
|---|---|---|
| Infrastructure Center: global view + six panels, phone/desktop, no horizontal scroll | IMPLEMENTED AND TESTED | `lite/tests/infra.test.js`, `lite/tests/infra_ui.py` (mocked API) |

## SUCCESS MARKETING

See `docs/SUCCESS_MARKETING.md`. Meta, LinkedIn, WordPress and the ad platforms are implemented; LIVE TEST PENDING until account keys exist.
