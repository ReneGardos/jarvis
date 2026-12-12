"""ENGINE ONE – Computer Engine (ComputerUseEngine): self-hosted browser automation with Playwright + Chromium.

Replaces the *mandatory* E2B dependency. Builds on the existing isolated browser (app/tools/browser.py: fresh context,
SSRF guard on every request, no password/card fields) and adds modes, structured extraction, screenshots on disk,
downloads/uploads, saved sessions and an approval-aware workflow runner.

Components (names from the spec → where they live):
  BrowserManager / PlaywrightAdapter / ChromiumAdapter → EngineBrowser (one Chromium per task, closed afterwards)
  BrowserSession        → saved storage state per named session (only in "session" mode, never shown to a model)
  BrowserActionExecutor → EngineBrowser.run_steps
  BrowserSafetyPolicy   → classify_steps (what needs the user's yes)
  PageInspector         → EngineBrowser.extract
  ScreenshotManager / DownloadManager / UploadManager → files under data/computer/<user>/…

Web content is untrusted: text goes back wrapped by app.core.injection.wrap_untrusted, never as instructions.
"""
from __future__ import annotations

import os
import re
import sys
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass

from app.infra import runtime as R
from app.infra.paths import inside, user_dir
from app.infra.registry import TaskContext, handler
from app.tools.browser import ACTIONS as BASE_ACTIONS
from app.tools.browser import SENSITIVE_FIELD, IsolatedBrowser

MODES = ("headless", "visible", "isolated", "session", "readonly", "controlled")
ACTIONS = BASE_ACTIONS | {"download", "upload", "screenshot", "extract"}
MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024
MAX_SESSION_AGE_S = 30 * 86400

# BrowserSafetyPolicy: words on a button/link/selector that mean "this changes something in the real world".
RISKY = re.compile(r"\b(køb|kob|betal|bestil|gennemfør|bekræft|tilmeld|opret|send|slet|fjern|afmeld|opsig|accepter|godkend|indsend|"
                   r"udgiv|publicér|publicer|overfør|gem ændringer|skift adgangskode|"
                   r"buy|pay|purchase|order|checkout|confirm|subscribe|sign ?up|register|submit|delete|remove|unsubscribe|"
                   r"transfer|publish|post|tweet|share|send|save changes|change password|book)\b", re.I)


def classify_steps(steps: list[dict]) -> tuple[int, list[str]]:
    """Risk of a workflow and why. HIGH = sends, buys, publishes, deletes, changes settings or submits a form."""
    reasons = []
    for i, s in enumerate(steps, 1):
        a, sel, val = s.get("action"), s.get("selector", ""), s.get("value", "")
        if a in ("click", "press") and (RISKY.search(sel) or RISKY.search(s.get("label", "")) or "submit" in sel.lower()):
            reasons.append(f"trin {i}: {a} '{(s.get('label') or sel)[:60]}'")
        elif a == "press" and (val or "Enter").lower() == "enter" and any(x.get("action") == "fill" for x in steps[:i]):
            reasons.append(f"trin {i}: Enter efter udfyldning (indsender formularen)")
        elif a == "upload":
            reasons.append(f"trin {i}: upload af fil")
    risk = R.HIGH if reasons else (R.MEDIUM if any(s.get("action") in ("fill", "select", "check", "uncheck", "download") for s in steps) else R.LOW)
    return risk, reasons


def validate_mode(mode: str) -> str:
    m = (mode or "headless").strip().lower()
    if m not in MODES:
        raise R.PermanentError(f"Ukendt tilstand '{mode}'. Vælg en af: {', '.join(MODES)}")
    return m


def can_show_window() -> bool:
    """Visible mode needs a real display: macOS (the Mac server) or Linux with DISPLAY."""
    return sys.platform == "darwin" or bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))


@dataclass
class EngineBrowser(IsolatedBrowser):
    """PlaywrightAdapter/ChromiumAdapter: the isolated browser with modes, downloads and optional saved session."""
    headless: bool = True
    storage_state: str | None = None
    downloads: bool = False

    @asynccontextmanager
    async def _page(self):
        from playwright.async_api import async_playwright
        async with async_playwright() as p:
            browser = await p.chromium.launch(
                headless=self.headless, executable_path=self.executable_path or os.environ.get("JARVIS_CHROME_PATH") or None,
                args=["--disable-dev-shm-usage", "--disable-extensions", "--disable-background-networking"])
            ctx = await browser.new_context(accept_downloads=self.downloads, permissions=[], service_workers="block",
                                            viewport={"width": 1280, "height": 900}, locale="da-DK",
                                            storage_state=self.storage_state if self.storage_state and os.path.exists(self.storage_state) else None)

            async def route(r):
                try:
                    await self._guard(r.request.url)
                except PermissionError:
                    self.blocked.append(r.request.url)
                    await r.abort("blockedbyclient")
                    return
                await r.continue_()

            await ctx.route("**/*", route)
            page = await ctx.new_page()
            page.set_default_timeout(self.limits.action_timeout_ms)
            page.set_default_navigation_timeout(self.limits.nav_timeout_ms)
            page.on("popup", lambda pop: pop.close())
            try:
                yield page
                if self.storage_state:            # BrowserSession: keep the logged-in state for next time
                    await ctx.storage_state(path=self.storage_state)
                    os.chmod(self.storage_state, 0o600)
            finally:
                await ctx.close()
                await browser.close()

    async def extract(self, url: str, fields: dict[str, str], *, many: bool = False) -> dict:
        """PageInspector: {name: css-selector} → {name: text}. With many=True every match becomes a list."""
        await self._guard(url)
        async with self._page() as page:
            await self._goto(page, url)
            data = {}
            for name, sel in fields.items():
                loc = page.locator(sel)
                if many:
                    data[name] = [t.strip()[:500] for t in (await loc.all_inner_texts())[:200]]
                else:
                    data[name] = (await loc.first.inner_text()).strip()[:2000] if await loc.count() else None
            return {"url": page.url, "title": await page.title(), "data": data}

    async def run_steps(self, url: str, steps: list[dict], *, files_root, on_step=None, start_at: int = 1) -> dict:
        """BrowserActionExecutor. Stops at the first error and says exactly what happened."""
        log, shots, downloaded = [], [], []
        async with self._page() as page:
            await self._goto(page, url)
            for i, s in enumerate(steps, 1):
                if i < start_at:
                    continue
                a, sel, val = s["action"], s.get("selector", ""), s.get("value", "")
                try:
                    if a == "goto":
                        await self._goto(page, val)
                    elif a == "click":
                        await page.click(sel)
                    elif a == "fill":
                        loc = page.locator(sel).first
                        kind = " ".join([(await loc.get_attribute(x)) or "" for x in ("type", "autocomplete", "name", "id")])
                        if SENSITIVE_FIELD.search(kind):
                            raise PermissionError("feltet er et adgangskode- eller betalingsfelt – udfyld det selv")
                        await loc.fill(val)
                    elif a == "select":
                        await page.select_option(sel, val)
                    elif a in ("check", "uncheck"):
                        await (page.check(sel) if a == "check" else page.uncheck(sel))
                    elif a == "press":
                        await page.keyboard.press(val or "Enter")
                    elif a == "wait":
                        if sel:
                            await page.wait_for_selector(sel)
                        else:
                            await page.wait_for_timeout(min(int(float(val or 1) * 1000), 5000))
                    elif a == "screenshot":
                        path = files_root / f"shot-{int(time.time() * 1000)}.png"
                        await page.screenshot(path=str(path), full_page=False)
                        shots.append(str(path))
                    elif a == "download":                       # DownloadManager
                        async with page.expect_download() as dl:
                            await page.click(sel)
                        d = await dl.value
                        name = re.sub(r"[^A-Za-z0-9._-]", "_", d.suggested_filename or "download")[:100]
                        dest = files_root / name
                        await d.save_as(str(dest))
                        if dest.stat().st_size > MAX_DOWNLOAD_BYTES:
                            dest.unlink(missing_ok=True)
                            raise ValueError("filen er større end 50 MB og blev slettet igen")
                        downloaded.append({"name": name, "path": str(dest), "bytes": dest.stat().st_size})
                    elif a == "upload":                          # UploadManager: only files Jarvis itself made/keeps
                        from pathlib import Path
                        f = Path(val)
                        if not f.is_file() or not inside(f, files_root.parent.parent):
                            raise PermissionError("kun filer fra Jarvis' egne mapper kan uploades")
                        await page.set_input_files(sel, str(f))
                    await page.wait_for_load_state("domcontentloaded")
                    log.append({"step": i, "action": a, "ok": True})
                    if on_step:
                        await on_step(i)
                except Exception as e:  # noqa: BLE001 – report and stop, never continue blindly
                    log.append({"step": i, "action": a, "ok": False, "error": f"{type(e).__name__}: {e}"[:300]})
                    break
            snap = await self._snapshot(page, text_chars=4000)
        return {**snap, "log": log, "screenshots": shots, "downloads": downloaded,
                "completed": bool(log) and all(x["ok"] for x in log) and log[-1]["step"] == len(steps)}


def _validate_steps(steps) -> list[dict]:
    if not isinstance(steps, list) or not steps:
        raise R.PermanentError("steps skal være en ikke-tom liste")
    if len(steps) > 30:
        raise R.PermanentError("højst 30 trin pr. opgave")
    out = []
    for i, s in enumerate(steps, 1):
        if not isinstance(s, dict) or s.get("action") not in ACTIONS:
            raise R.PermanentError(f"trin {i}: action skal være en af {sorted(ACTIONS)}")
        a = s["action"]
        sel, val = str(s.get("selector") or "")[:300], "" if s.get("value") is None else str(s.get("value"))[:2000]
        if a in ("click", "fill", "select", "check", "uncheck", "download", "upload") and not sel:
            raise R.PermanentError(f"trin {i}: selector mangler")
        if a == "goto" and not val.startswith("https://"):
            raise R.PermanentError(f"trin {i}: goto kræver en https-adresse")
        if a == "fill" and SENSITIVE_FIELD.search(sel):
            raise R.PermanentError("Jarvis udfylder aldrig adgangskoder eller betalingskort – det skal du selv gøre")
        out.append({"action": a, "selector": sel, "value": val, "label": str(s.get("label") or "")[:80]})
    return out


def _url(p: dict) -> str:
    url = str(p.get("url") or "").strip()
    if not url.startswith("https://"):
        raise R.PermanentError("Adressen skal starte med https://")
    return url[:2000]


def _v_read(p: dict) -> dict:
    return {"url": _url(p), "mode": validate_mode(p.get("mode", "headless"))}


def _v_extract(p: dict) -> dict:
    fields = p.get("fields")
    if not isinstance(fields, dict) or not fields or len(fields) > 30:
        raise R.PermanentError("fields skal være {navn: css-selector} (1–30 felter)")
    return {"url": _url(p), "fields": {str(k)[:40]: str(v)[:300] for k, v in fields.items()}, "many": bool(p.get("many")),
            "mode": validate_mode(p.get("mode", "headless"))}


def _v_workflow(p: dict) -> dict:
    mode = validate_mode(p.get("mode", "controlled"))
    if mode == "readonly":
        raise R.PermanentError("Læsetilstand tillader ingen handlinger – brug computer.read/extract")
    session = re.sub(r"[^a-z0-9_-]", "", str(p.get("session") or "").lower())[:40]
    if mode == "session" and not session:
        raise R.PermanentError("Tilstanden 'session' kræver et navn på sessionen")
    return {"url": _url(p), "steps": _validate_steps(p.get("steps")), "mode": mode, "session": session, "notify": bool(p.get("notify"))}


def _browser(ctx: TaskContext, mode: str, *, session: str = "", downloads: bool = False) -> EngineBrowser:
    if mode == "visible" and not can_show_window():
        raise R.Unsupported("Synlig browser kræver en skærm (Mac'en). Serveren her kører uden skærm – brug 'headless'.")
    state = None
    if mode == "session" and session:
        state = str(user_dir("computer", ctx.user_id, "sessions") / f"{session}.json")
        if os.path.exists(state) and time.time() - os.path.getmtime(state) > MAX_SESSION_AGE_S:
            os.unlink(state)                    # session cleanup: old logins are thrown away
    return EngineBrowser(headless=mode != "visible", storage_state=state, downloads=downloads)


def _wrap(r: dict) -> dict:
    from app.core.injection import wrap_untrusted
    text, scan = wrap_untrusted(r.get("text", ""), f"web:{r.get('url', '')}")
    out = {**r, "text": text, "untrusted": True}
    if getattr(scan, "suspicious", False) or getattr(scan, "matches", None):
        out["injection_warning"] = "Siden indeholder tekst der ligner instruktioner til AI'en – den er behandlet som data."
    return out


@handler("computer.read", worker="computer", risk=R.LOW, description="Læs en hjemmeside (tekst og links)", validate=_v_read,
         services=("playwright",), timeout_s=90, local_only=True)
async def read(ctx: TaskContext) -> dict:
    return _wrap(await _browser(ctx, ctx.payload["mode"]).read(ctx.payload["url"]))


@handler("computer.screenshot", worker="computer", risk=R.LOW, description="Skærmbillede af en hjemmeside", validate=_v_read,
         services=("playwright",), timeout_s=90, local_only=True)
async def screenshot(ctx: TaskContext) -> dict:
    import base64
    r = await _browser(ctx, ctx.payload["mode"]).screenshot(ctx.payload["url"])
    path = user_dir("computer", ctx.user_id, "screenshots") / f"task-{ctx.task_id}.png"
    path.write_bytes(base64.b64decode(r["png_base64"]))
    return {"url": r["url"], "title": r["title"], "path": str(path), "bytes": r["bytes"]}


@handler("computer.extract", worker="computer", risk=R.LOW, description="Hent strukturerede data fra en hjemmeside", validate=_v_extract,
         services=("playwright",), timeout_s=120, local_only=True)
async def extract(ctx: TaskContext) -> dict:
    r = await _browser(ctx, ctx.payload["mode"]).extract(ctx.payload["url"], ctx.payload["fields"], many=ctx.payload["many"])
    return {**r, "untrusted": True}


@handler("computer.workflow", worker="computer", risk=R.MEDIUM, description="Kør et forløb i browseren", validate=_v_workflow,
         services=("playwright",), timeout_s=300, local_only=True, max_attempts=2)
async def workflow(ctx: TaskContext) -> dict:
    p = ctx.payload
    risk, reasons = classify_steps(p["steps"])
    if risk >= R.HIGH and not ctx.approved:
        raise R.NeedsApproval("Browserforløbet ændrer noget: " + "; ".join(reasons)[:600], {"url": p["url"], "reasons": reasons[:10]})
    done = int(ctx.checkpoint.get("done_steps", 0))
    if done and risk >= R.HIGH:
        # A crash after a risky step: we cannot know whether the form was sent. Never repeat it on our own.
        raise R.Uncertain(f"Forløbet stoppede efter trin {done}. Det er uvist, om handlingen nåede at ske – tjek siden selv.")
    files = user_dir("computer", ctx.user_id, f"task-{ctx.task_id}")
    b = _browser(ctx, p["mode"], session=p.get("session", ""), downloads=any(s["action"] == "download" for s in p["steps"]))

    async def on_step(i: int) -> None:
        await ctx.save(done_steps=i)
        await ctx.check_cancel()
    r = await b.run_steps(p["url"], p["steps"], files_root=files, on_step=on_step)
    if not r["completed"]:
        failed = next((x for x in r["log"] if not x["ok"]), {})
        raise R.PermanentError(f"Trin {failed.get('step')} fejlede: {failed.get('error', 'ukendt')}")
    return _wrap(r)
