# Zero-cost infrastructure – implementation

Branch `feature/zero-cost-infrastructure-upgrade`. Audit: [ZERO_COST_INFRASTRUCTURE_AUDIT.md](ZERO_COST_INFRASTRUCTURE_AUDIT.md).
Status per feature: [INTEGRATION_STATUS.md](INTEGRATION_STATUS.md).

## Architecture

```
            app (lite/infra-ui.js)      iPhone Shortcut          Mac helper (mac/jarvis_mac)
                     │ JWT                    │ jph_ token               │ jdv_ token (existing)
                     ▼                        ▼                          ▼
   /api/infra/*  ─────────────►  /api/phone-bridge/*            /api/device/*  (DeviceAction queue)
         │                                                          ▲
         ▼                                                          │ adb, ComfyUI
   app/infra/service.py  (TaskManager · TaskQueue · RetryManager · RecoveryManager · ApprovalManager)
         │  rows in infra_tasks (Postgres, FOR UPDATE SKIP LOCKED)
         ▼
   app/infra/registry.py (IntegrationRegistry: kind → worker, risk, handler, services)
         │
   ┌─────┴──────┬──────────┬──────────┬──────────┬──────────┐
 computer      phone      google     social     media      cloud      ← app/infra/engines/*.py
 (Playwright)  (ADB/iOS)  (GSC/GA4)  (7 APIs)   (FFmpeg…)  (health, backup, periodic jobs)
```

* **One runtime, six engines.** Engines only register handlers (`@handler(kind, worker=…, risk=…)`) and raise the
  error types in `app/infra/runtime.py`. They never touch task state.
* **Existing infrastructure reused:** Postgres (no Redis was present; none added), the `Approval` inbox, `AuditLog`
  with secret redaction, notifications (dashboard/ntfy/Web Push), the `Device`/`DeviceAction` device manager, the
  Google OAuth store in `app/services/connect.py`, the isolated browser in `app/tools/browser.py`, Piper/Whisper in
  `app/services/voice.py`, the ComfyUI action on the Mac helper, the cost firewall in `app/llm/costpolicy.py`.
* **Agent jobs (`app/orchestration`) are unchanged.** They carry an LLM *goal*; infra tasks carry a *kind + payload*.

### Component map (spec names → code)

| Spec component | Where |
|---|---|
| TaskManager / TaskQueue | `service.enqueue`, `service.claim`, table `infra_tasks` |
| WorkerManager | `service.drain`, `service.workers_status`, `app/infra/worker.py` (standalone, SIGTERM-graceful) |
| Scheduler | APScheduler job `infra` (self-hosted) · `/api/cron/tick` (serverless) · `engines/cloud.periodic` |
| JobCheckpointManager | `TaskContext.save()` → `infra_tasks.checkpoint` |
| RetryManager | `runtime.backoff_seconds` (exponential, equal jitter, capped) + `classify_exception` |
| ExecutionMonitor | `infra_tasks.history` (one entry per attempt = TaskExecution) + heartbeat |
| ModelRouter | existing `app/llm/router.py` + `registry.py`; hardware fit in `monitor.model_fits` |
| IntegrationRegistry | `app/infra/registry.py` + `zerocost.SERVICES` |
| PermissionManager | existing roles/features (`require_feature`) + per-phone permissions |
| ApprovalManager | existing `Approval` rows with `agent="infra:<worker>"`; hooked into `/api/approvals/*` |
| EventBus | task transitions → audit + notifications (`service._audit/_notify`) |
| AuditLogger | existing `app/services/audit.py` |
| HealthMonitor / ResourceMonitor | `app/infra/monitor.py`, `engines/cloud.service_checks`, `/api/infra/health` |
| RecoveryManager | `service.recover_stale` (stale heartbeat → re-queue with checkpoint, notify user) |

### Task lifecycle

`created → queued → running → completed`, plus `waiting_approval`, `paused`, `retrying`, `failed`, `cancelled`
(transition table in `runtime.TRANSITIONS`). Tasks survive browser refreshes, API/Mac restarts and worker crashes
because all state is in Postgres; a crashed `running` task is re-queued by the next worker once its heartbeat is
older than 120 s.

* **Idempotency:** `UNIQUE(user_id, idempotency_key)`. Same kind + payload (or same explicit key) → the existing task.
* **Retries:** bounded by `max_attempts`; transient errors wait `backoff(attempt)`; permanent ones (bad input, `401/403`,
  unsupported, zero-cost block) fail at once. `Uncertain` (the request may have taken effect) is never retried and
  cannot be retried by the button either.
* **Approvals:** HIGH risk → `Approval` row → user approves (app, or iPhone with the `approvals` permission) → queued.
  Narrow trusted policies: per social platform (`social_trusted` in the user's preferences).

### Zero-cost mode

`ZERO_COST_MODE=true` (default). See [ZERO_COST_SETUP.md](ZERO_COST_SETUP.md). Enforced in four places:
`registry.cost_policy()` (paid AI), `cloudpc._zero_cost_guard()` (E2B), `connect.call()` + `/api/connect/start`
(per-use connectors), and `zerocost.require()` for every service an engine declares.

### Database (migration `0019`, additive and idempotent)

`infra_tasks`, `google_properties`, `social_posts`, `social_publications` (unique per post+platform), `media_projects`.
Phones reuse `devices` (platform `ios`/`android`). Integration credentials reuse the encrypted connection store.

### API

All under `/api/infra` (JWT, tenant-scoped): `status`, `health`, `zero-cost`, `kinds`, `tasks` (list/get/create,
`/{id}/cancel|pause|resume|retry`, `/{id}/file`), `drain` (owner), `computer/{read|screenshot|extract|workflow}`,
`phones` (+ `ios`, `android/pair`, `PATCH/DELETE {id}`, `{id}/android/{op}`), `google/*`, `social/*`, `media/*`.
Phone side: `/api/phone-bridge/{ask,share,inbox,workflow,approvals/{id}/{approve|reject}}` with `Authorization: Bearer jph_…`.

## Tests

| File | What | Runs where |
|---|---|---|
| `backend/tests/test_infra_runtime.py` | states, backoff, error classes, idempotency, redaction, zero-cost, hardware decisions, registry | local + CI |
| `backend/tests/test_infra_engines.py` | Google analysis on API-shaped data, social rules, phone permissions, browser safety, **real Chromium** extraction/steps/download/session isolation | local + CI |
| `backend/tests/test_infra_media.py` | timing/subtitles/signatures + **real FFmpeg** render, resume, export, image ops | local + CI |
| `backend/tests/test_infra_api.py` | full HTTP flows against Postgres: runtime, approvals, recovery, isolation, zero-cost, phone bridge, Google, social, media render | CI (Postgres) |
| `mac/tests/test_android.py` | ADB actions with a fake `adb`: allow-list, no shell strings, revoke | local + CI |
| `lite/tests/infra.test.js`, `lite/tests/infra_ui.py` | dashboard model + browser test on phone and desktop | local + CI |
