# Computer Engine

Self-hosted browser automation (Playwright + Chromium, Apache-2.0) that replaces the *mandatory* E2B dependency.
Code: `backend/app/infra/engines/computer.py` (built on `app/tools/browser.py`). E2B (`app/services/cloudpc.py`) is
still in the repo as an optional adapter and is **disabled while `ZERO_COST_MODE=true`**; "stop" keeps working so a
running paid sandbox can always be shut down.

## Task kinds

| Kind | Risk | What |
|---|---|---|
| `computer.read` | LOW | Open a page, return text + links (wrapped as untrusted data) |
| `computer.screenshot` | LOW | Visible viewport PNG saved under `data/infra/computer/<user>/screenshots` |
| `computer.extract` | LOW | `{"fields": {"name": "css selector"}, "many": true}` → structured data |
| `computer.workflow` | MEDIUM → HIGH by content | Steps: `goto, click, fill, select, check, uncheck, press, wait, screenshot, download, upload` |

All are `local_only`: they run on the Mac/self-hosted worker, never inside Vercel.

## Modes

`headless` (default) · `visible` (only where a display exists – the Mac; elsewhere an honest *unsupported*) ·
`isolated` (fresh context, nothing shared) · `session` (a named, saved login state, file mode 600, auto-deleted after
30 days, never shown to a model) · `readonly` (no workflows) · `controlled` (workflow with the safety policy).

## Safety (BrowserSafetyPolicy)

* Every request the page makes goes through the SSRF guard (public https only; private IPs, metadata endpoints and
  other schemes are blocked).
* Password and card fields are never filled.
* Clicking anything that sends, buys, publishes, deletes, subscribes, confirms or changes settings, pressing Enter
  after typing, and uploading → **HIGH → the task stops and asks** (`Approval`) before the browser even starts.
* If a worker dies after a risky step, the task is marked **uncertain** and never repeated automatically.
* No shell commands ever come from a page; page text is wrapped with `wrap_untrusted` (prompt-injection guard).
* CAPTCHA, MFA and access restrictions are never bypassed.
* Downloads only in workflows that ask for them, max 50 MB, into the task's own folder; uploads only from Jarvis'
  own data folder.

## Use

```bash
curl -X POST $API/api/infra/computer/read -H "Authorization: Bearer $JWT" -d '{"url":"https://example.com"}'
```
Or in the app: Infrastruktur → Computer.

## Optional: browser-use

The Mac helper already ships an optional `browser_task` action with browser-use (MIT, pinned 1.0.8) and a local
Ollama model (`./install.sh --browser`). It is off by default and asks on the Mac before each run.
