"""Isoleret browser (Playwright/Chromium) til Browser-agenten.

Sikkerhed:
* Ny, tom browserkontekst pr. opgave: ingen cookies, logins, cache eller service workers deles mellem opgaver.
* Kun https (http kun for eksplicit tilladte værter, fx lokale tests). ALLE forespørgsler siden laver – også
  redirects, billeder, scripts og fetch – stoppes hvis de peger på interne adresser (SSRF) eller andre skemaer.
* Downloads og browsertilladelser (kamera, mikrofon, position, notifikationer) er slået fra.
* Agenten udfylder aldrig adgangskodefelter eller betalingskortfelter.
* Hårde grænser: tid pr. handling, antal handlinger, tekstmængde, skærmbilleder kun af det synlige vindue.
* Policy: at læse og tage skærmbilleder er READ (men resultatet er ubetroet → taint); handlinger på en side
  (klik, udfyld, indsend) er EXTERNAL og kræver derfor altid brugerens godkendelse via policy-motoren.

Playwright importeres først når browseren bruges, så resten af backenden kan køre uden.
"""
from __future__ import annotations

import base64
import json
import os
import re
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from app.core.netsafe import assert_public_url

READ_JS = ("JSON.stringify({u: location.href, t: document.title, x: document.body ? document.body.innerText : '', "
           "l: [...document.querySelectorAll('a[href]')].map(a => ({text: (a.innerText || a.title || '').trim().slice(0, 120), href: a.href}))"
           ".filter(l => /^https?:/.test(l.href)).slice(0, __N__)})")


def _allowed(url: str, hosts: frozenset[str]) -> bool:
    """Eksplicit tilladt intern vært (kun tests/lokalt)?"""
    from urllib.parse import urlparse
    return bool(hosts) and (urlparse(url).hostname or "") in hosts


UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 JarvisBrowser/1.0"
ACTIONS = {"goto", "click", "fill", "select", "check", "uncheck", "press", "wait"}
SENSITIVE_FIELD = re.compile(r"password|passwd|kodeord|adgangskode|cc-number|cardnumber|card-number|cvc|cvv|kortnummer", re.I)


@dataclass
class BrowserLimits:
    nav_timeout_ms: int = 20_000
    action_timeout_ms: int = 8_000
    max_steps: int = 20
    max_text: int = 20_000
    max_links: int = 60
    max_value_len: int = 2_000


@dataclass
class IsolatedBrowser:
    executable_path: str | None = None          # None → Playwrights egen Chromium
    allow_hosts: frozenset[str] = frozenset()   # eksplicitte undtagelser fra SSRF-reglen (kun tests/lokalt)
    limits: BrowserLimits = field(default_factory=BrowserLimits)
    blocked: list[str] = field(default_factory=list)  # forespørgsler der blev stoppet (til audit/test)

    async def _guard(self, url: str) -> None:
        if url.startswith(("data:", "blob:", "about:")):
            return
        await assert_public_url(url, schemes=("https",), allow_hosts=self.allow_hosts)

    @asynccontextmanager
    async def _page(self):
        from playwright.async_api import async_playwright  # lazy: kun når browseren faktisk bruges
        async with async_playwright() as p:
            browser = await p.chromium.launch(
                headless=True, executable_path=self.executable_path or os.environ.get("JARVIS_CHROME_PATH") or None,
                args=["--disable-dev-shm-usage", "--disable-extensions", "--disable-background-networking"])
            ctx = await browser.new_context(accept_downloads=False, permissions=[], service_workers="block",
                                            user_agent=UA, viewport={"width": 1280, "height": 900}, locale="da-DK")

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
            page.on("popup", lambda pop: pop.close())  # ingen nye vinduer
            try:
                yield page
            finally:
                await ctx.close()
                await browser.close()

    async def _goto(self, page, url: str) -> None:
        await self._guard(url)  # tjek før vi overhovedet starter navigationen
        await page.goto(url, wait_until="domcontentloaded")

    async def _snapshot(self, page, *, text_chars: int | None = None) -> dict:
        title = await page.title()
        text = await page.evaluate("() => document.body ? document.body.innerText : ''")
        text = re.sub(r"\n\s*\n+", "\n\n", re.sub(r"[ \t]+", " ", text or "")).strip()
        links = await page.evaluate("""(n) => [...document.querySelectorAll('a[href]')]
            .map(a => ({text: (a.innerText || a.title || '').trim().slice(0, 120), href: a.href}))
            .filter(l => /^https?:/.test(l.href)).slice(0, n)""", self.limits.max_links)
        return {"url": page.url, "title": title, "text": text[: text_chars or self.limits.max_text], "links": links}

    def chromium_available(self) -> bool:
        """Findes Playwright + Chromium her? (Ikke på Vercel – dér bruges serverbrowseren Obscura.)"""
        import importlib.util
        if self.executable_path or os.environ.get("JARVIS_CHROME_PATH"):
            return True
        if importlib.util.find_spec("playwright") is None:
            return False
        return not os.environ.get("VERCEL")

    async def _obscura_read(self, url: str) -> dict:
        from app.tools import obscura as O
        raw = await O.evaluate(url, READ_JS.replace("__N__", str(self.limits.max_links)), allow_private=_allowed(url, self.allow_hosts))
        try:
            j = json.loads(raw)
        except json.JSONDecodeError:
            j = {"t": "", "x": raw, "l": []}
        text = re.sub(r"\n\s*\n+", "\n\n", re.sub(r"[ \t]+", " ", j.get("x") or "")).strip()
        links = [{"text": str(x.get("text", ""))[:120], "href": x.get("href", "")} for x in (j.get("l") or [])
                 if re.match(r"^https?:", str(x.get("href", "")))][: self.limits.max_links]
        return {"url": j.get("u") or url, "title": j.get("t", ""), "text": text[: self.limits.max_text], "links": links, "engine": "obscura"}

    async def read(self, url: str) -> dict:
        """Åbner en side og returnerer titel, tekst og links."""
        await self._guard(url)  # afvis før browseren overhovedet startes
        if not self.chromium_available():
            return await self._obscura_read(url)
        async with self._page() as page:
            await self._goto(page, url)
            return await self._snapshot(page)

    async def screenshot(self, url: str) -> dict:
        """Skærmbillede (PNG, kun det synlige vindue) til visuel inspektion med en vision-model."""
        await self._guard(url)  # afvis før browseren overhovedet startes
        if not self.chromium_available():
            from app.tools import obscura as O
            r = await O.screenshot(url, allow_private=_allowed(url, self.allow_hosts))
            return {"url": r["url"], "title": r["title"], "png_base64": base64.b64encode(r["png"]).decode(), "bytes": len(r["png"]),
                    "engine": "obscura"}
        async with self._page() as page:
            await self._goto(page, url)
            png = await page.screenshot(full_page=False, type="png")
            return {"url": page.url, "title": await page.title(), "png_base64": base64.b64encode(png).decode(), "bytes": len(png)}

    def validate_steps(self, steps) -> list[dict]:
        if not isinstance(steps, list) or not steps:
            raise ValueError("steps skal være en ikke-tom liste")
        if len(steps) > self.limits.max_steps:
            raise ValueError(f"for mange handlinger (maks {self.limits.max_steps})")
        out = []
        for i, s in enumerate(steps, 1):
            if not isinstance(s, dict) or s.get("action") not in ACTIONS:
                raise ValueError(f"handling {i}: action skal være en af {sorted(ACTIONS)}")
            a = s["action"]
            sel = str(s.get("selector") or "")[:300]
            val = s.get("value")
            val = "" if val is None else str(val)
            if len(val) > self.limits.max_value_len:
                raise ValueError(f"handling {i}: value er for lang")
            if a in {"click", "fill", "select", "check", "uncheck"} and not sel:
                raise ValueError(f"handling {i}: selector mangler")
            if a in {"goto"} and not val:
                raise ValueError(f"handling {i}: goto kræver en url i value")
            if a == "fill" and SENSITIVE_FIELD.search(sel):
                raise PermissionError("Jarvis udfylder aldrig adgangskoder eller betalingskort – det skal du selv gøre")
            out.append({"action": a, "selector": sel, "value": val})
        return out

    async def act(self, url: str, steps) -> dict:
        """Udfører handlinger på en side. Stopper ved første fejl og rapporterer præcis hvad der skete."""
        plan = self.validate_steps(steps)
        await self._guard(url)
        if not self.chromium_available():
            raise RuntimeError("Serverbrowseren kan kun læse sider og tage skærmbilleder. Klik og udfyldning kører på "
                               "skycomputeren eller på din Mac (Jarvis til Mac).")
        log: list[dict] = []
        async with self._page() as page:
            await self._goto(page, url)
            for i, s in enumerate(plan, 1):
                a, sel, val = s["action"], s["selector"], s["value"]
                try:
                    if a == "goto":
                        await self._goto(page, val)
                    elif a == "click":
                        await page.click(sel)
                    elif a == "fill":
                        loc = page.locator(sel).first
                        kind = ((await loc.get_attribute("type")) or "") + " " + ((await loc.get_attribute("autocomplete")) or "") + " " + ((await loc.get_attribute("name")) or "")
                        if SENSITIVE_FIELD.search(kind):
                            raise PermissionError("feltet er et adgangskode- eller betalingsfelt – udfyld det selv")
                        await loc.fill(val)
                    elif a == "select":
                        await page.select_option(sel, val)
                    elif a == "check":
                        await page.check(sel)
                    elif a == "uncheck":
                        await page.uncheck(sel)
                    elif a == "press":
                        await page.keyboard.press(val or "Enter")
                    elif a == "wait":
                        if sel:
                            await page.wait_for_selector(sel)
                        else:
                            await page.wait_for_timeout(min(int(float(val or 1) * 1000), 5000))
                    await page.wait_for_load_state("domcontentloaded")
                    log.append({"step": i, "action": a, "selector": sel, "ok": True})
                except Exception as e:  # rapportér og stop – fortsæt aldrig blindt efter en fejl
                    log.append({"step": i, "action": a, "selector": sel, "ok": False, "error": f"{type(e).__name__}: {e}"[:300]})
                    break
            snap = await self._snapshot(page, text_chars=4000)
        return {**snap, "log": log, "completed": all(x["ok"] for x in log) and len(log) == len(plan)}


def register_browser_tools(registry, browser: IsolatedBrowser | None = None) -> IsolatedBrowser:
    """Registrerer browserværktøjerne i værktøjsregistret med policy-risikoniveauer."""
    from app.core.injection import wrap_untrusted
    from app.core.policy import Risk
    from app.tools.framework import Tool

    b = browser or IsolatedBrowser()

    def _wrap(r):
        text, scan = wrap_untrusted(r["text"], f"web:{r['url']}")
        out = {**r, "text": text}
        if getattr(scan, "suspicious", False) or getattr(scan, "matches", None):
            out["injection_warning"] = "Siden indeholder tekst der ligner instruktioner til AI'en – den er behandlet som data."
        return out

    async def _read(ctx, a):
        r = await b.read(str(a.get("url", "")))
        ctx.sources.append({"title": r["title"], "url": r["url"]})
        return _wrap(r)

    async def _shot(ctx, a):
        return await b.screenshot(str(a.get("url", "")))

    async def _act(ctx, a):
        r = await b.act(str(a.get("url", "")), a.get("steps"))
        return _wrap(r)

    registry.register(Tool("browser_read", "Åbn en hjemmeside i en isoleret browser og læs tekst og links (også sider der kræver JavaScript).",
                           {"url": "https-adresse"}, Risk.READ, _read, taints=True))
    registry.register(Tool("browser_screenshot", "Tag et skærmbillede af en hjemmeside til visuel inspektion.",
                           {"url": "https-adresse"}, Risk.READ, _shot, taints=True))
    registry.register(Tool("browser_act", "Udfør handlinger på en hjemmeside i en isoleret browser (klik, udfyld, vælg, tryk). "
                           "Kræver altid brugerens godkendelse. Udfylder aldrig adgangskoder eller kortoplysninger.",
                           {"url": "https-adresse", "steps": '[{"action":"click|fill|select|check|press|wait|goto","selector":"CSS","value":"…"}]'},
                           Risk.EXTERNAL, _act, taints=True))
    return b
