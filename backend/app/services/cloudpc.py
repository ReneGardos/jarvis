"""Skycomputer: Jarvis' egen virtuelle computer i skyen (E2B Desktop), så Renés computer ikke skal være tændt.

Sådan virker det:
- En isoleret Linux-desktop (Ubuntu + XFCE + Google Chrome) startes hos E2B. Den har ingen af Renés filer, logins eller nøgler.
- Jarvis styrer Chrome gennem DevTools (Playwright inde i maskinen) ud fra sidens elementer – det er langt mere præcist end
  at gætte koordinater på et skærmbillede, og det virker med de tekstmodeller Jarvis allerede har.
- René kan se skærmen live (og selv tage over, fx for at logge ind – Jarvis ser aldrig adgangskoden).
- Sikkerhed: Jarvis skriver aldrig i adgangskode-/kortfelter, og klik der kan købe, betale, sende, slette eller tilmelde
  stopper og spørger René først. Maskinen slukker af sig selv (højst 1 time på E2B's gratis plan).

Kræver E2B-nøgle (gratis start med $100 kredit) under Konto → Nøgler: `e2b_api_key`.
Rene funktioner (vurdering af handlinger, prompt, parsing) testes uden net.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json
import re
import shlex
import time

MAX_STEPS = 8
TIME_BUDGET = 200          # sekunder pr. kald (Vercel-funktionen må køre 300)
LIFETIME = 3600            # maskinens levetid i sekunder
HELPER = "/home/user/jarvis_pc.py"

RISKY = re.compile(r"\b(køb|kob|betal|bestil|gennemfør|bekræft|tilmeld|opret konto|send|slet|fjern|afmeld|opsig|accepter|godkend|indsend|"
                   r"buy|pay|purchase|order|checkout|place order|confirm|subscribe|sign up|register|submit|delete|remove|unsubscribe|transfer|book)\b", re.I)
SENSITIVE = re.compile(r"password|passwd|kodeord|adgangskode|cc-|card|kort(nummer)?|cvc|cvv|iban|kontonummer|cpr|mitid", re.I)
ACTIONS = {"goto", "click", "type", "press", "scroll", "back", "wait", "done", "ask", "run", "hent"}
ARKIV_DIR = "/home/user/arkiv"


class SetupNeeded(RuntimeError):
    pass


SETUP_TEXT = ("Skycomputeren kræver en E2B-nøgle: opret en gratis konto på e2b.dev (giver $100 i kredit, ca. 0,10 $ pr. time), "
              "kopiér API-nøglen og indsæt den i Jarvis under Konto → Nøgler → E2B.")

# Kører INDE i den virtuelle maskine. Forbinder til Chrome via DevTools, udfører én handling og returnerer sidens elementer.
HELPER_CODE = r'''
import json, sys
from playwright.sync_api import sync_playwright
SNAP = """() => {
  document.querySelectorAll('[data-jarvis]').forEach(e => e.removeAttribute('data-jarvis'));
  const els = [...document.querySelectorAll('a,button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[onclick],[contenteditable=true]')];
  const out = []; let i = 0;
  for (const e of els) {
    const r = e.getBoundingClientRect(), st = getComputedStyle(e);
    if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.display === 'none' || e.disabled) continue;
    if (r.bottom < -100 || r.top > innerHeight * 2.5) continue;
    e.setAttribute('data-jarvis', String(i));
    const t = (e.innerText || e.value || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.getAttribute('title') || e.name || '').trim().replace(/\\s+/g, ' ').slice(0, 80);
    const meta = [e.type, e.name, e.id, e.autocomplete, e.getAttribute('aria-label'), e.placeholder].filter(Boolean).join(' ');
    out.push({ i, tag: e.tagName.toLowerCase(), type: e.type || '', text: t, meta: meta.slice(0, 120), href: e.href ? String(e.href).slice(0, 140) : '', synlig: r.top >= 0 && r.top < innerHeight });
    if (++i >= 90) break;
  }
  return { url: location.href, titel: document.title, tekst: (document.body ? document.body.innerText : '').replace(/\\n\\s*\\n+/g, '\\n').slice(0, 2500), elementer: out };
}"""
cmd = json.loads(sys.argv[1])
out = {"ok": True}
with sync_playwright() as p:
    b = p.chromium.connect_over_cdp("http://127.0.0.1:9222")
    ctx = b.contexts[0] if b.contexts else b.new_context()
    pg = ctx.pages[-1] if ctx.pages else ctx.new_page()
    a = cmd.get("a")
    try:
        loc = lambda: pg.locator('[data-jarvis="%s"]' % int(cmd.get("i", -1))).first
        if a == "goto":
            pg.goto(cmd["url"], timeout=25000, wait_until="domcontentloaded")
        elif a == "click":
            loc().click(timeout=8000)
        elif a == "type":
            loc().fill(cmd.get("tekst", ""), timeout=8000)
        elif a == "press":
            pg.keyboard.press(cmd.get("taste", "Enter"))
        elif a == "scroll":
            pg.mouse.wheel(0, -700 if cmd.get("op") else 700)
        elif a == "back":
            pg.go_back(timeout=15000)
        elif a == "hent":
            # Hent en fil (PDF/billede) med browserens egne cookies og gem den – til byggesagsarkiver o.l.
            import os, time as _t
            os.makedirs("/home/user/arkiv", exist_ok=True)
            r = ctx.request.get(cmd["url"], timeout=90000)
            ct = (r.headers.get("content-type") or "").lower(); body = r.body()
            ext = "pdf" if ("pdf" in ct or body[:4] == b"%PDF") else "jpg" if "jpeg" in ct else "png" if "png" in ct else "tif" if "tif" in ct else "bin"
            path = "/home/user/arkiv/%d.%s" % (int(_t.time() * 1000), ext)
            if r.ok and len(body) > 500 and ext != "bin":
                open(path, "wb").write(body); out["fil"] = path; out["bytes"] = len(body)
            else:
                out = {"ok": False, "fejl": "Filen kunne ikke hentes (%s, %s, %d bytes)" % (r.status, ct[:40], len(body))}
        if a not in ("snapshot", None):
            pg.wait_for_timeout(1500)
    except Exception as e:
        out = {"ok": False, "fejl": str(e).split("\n")[0][:300]}
    pg = ctx.pages[-1] if ctx.pages else pg
    try:
        pg.bring_to_front()
        out["side"] = pg.evaluate(SNAP)
    except Exception as e:
        out["side"] = {"url": "", "titel": "", "tekst": "", "elementer": [], "fejl": str(e)[:200]}
print(json.dumps(out))
'''

SETUP_CMDS = [
    "pip install --quiet --disable-pip-version-check playwright 2>&1 | tail -1 || pip3 install --quiet playwright 2>&1 | tail -1",
]
CHROME_CMD = ("google-chrome --remote-debugging-port=9222 --no-first-run --no-default-browser-check --disable-features=Translate "
              "--user-data-dir=/home/user/.jarvis-chrome --start-maximized --lang=da about:blank")


# ---------------- Rene funktioner ----------------
def element(snap: dict, i) -> dict | None:
    try:
        i = int(i)
    except (TypeError, ValueError):
        return None
    return next((e for e in (snap or {}).get("elementer", []) if e.get("i") == i), None)


def normalize(raw: dict) -> dict:
    """Ryd AI'ens handling op. Ren funktion."""
    a = {k: raw.get(k) for k in ("handling", "i", "url", "tekst", "taste", "svar", "spoergsmaal", "tanke", "kommando", "op")}
    h = str(a.get("handling") or "").lower().strip()
    a["handling"] = h if h in ACTIONS else "ask"
    if a["handling"] == "ask" and not a.get("spoergsmaal"):
        a["spoergsmaal"] = "Jeg er i tvivl om næste skridt – hvad vil du have, jeg gør?"
    if a.get("url") and not re.match(r"^https?://", str(a["url"])):
        a["url"] = "https://" + str(a["url"]).lstrip("/")
    return a


def assess(a: dict, snap: dict) -> tuple[str, str]:
    """('ok' | 'approve' | 'deny', begrundelse). Ren funktion – sikkerhedsreglerne for skycomputeren."""
    h = a.get("handling")
    el = element(snap, a.get("i")) if h in ("click", "type") else None
    if h in ("click", "type") and not el:
        return "deny", f"Element {a.get('i')} findes ikke på siden"
    if h == "type":
        if SENSITIVE.search(f"{el.get('type', '')} {el.get('meta', '')} {el.get('text', '')}"):
            return "deny", "Jarvis skriver aldrig adgangskoder, kortnumre, CPR eller MitID – tag over i live-visningen og gør det selv"
        return "ok", ""
    if h == "click":
        label = f"{el.get('text', '')} {el.get('meta', '')}"
        if RISKY.search(label):
            return "approve", f"Jarvis vil trykke på »{el.get('text') or el.get('meta')}« på {(snap or {}).get('titel') or (snap or {}).get('url', '')}"
        return "ok", ""
    if h in ("goto", "hent"):
        if not re.match(r"^https?://[^\s/]+\.[^\s]+", str(a.get("url") or "")):
            return "deny", "Ugyldig adresse"
        return "ok", ""
    if h == "press" and str(a.get("taste", "")).lower() == "enter":
        # Enter i en formular med et risikabelt knap-tekst = samme som at trykke på knappen
        btns = " ".join(e.get("text", "") for e in (snap or {}).get("elementer", []) if e.get("tag") == "button" or e.get("type") == "submit")
        if RISKY.search(btns) and not re.search(r"søg|search", btns, re.I):
            return "approve", "Jarvis vil indsende formularen (Enter) – siden har en knap der kan købe/sende/tilmelde"
    if h == "run":
        cmd = str(a.get("kommando") or "")
        if re.search(r"curl\s.*(-d|--data|-F|-X\s*POST)|wget\s.*--post|\bssh\b|\bscp\b|rm\s+-rf\s+/(\s|$)", cmd):
            return "approve", f"Jarvis vil køre en kommando der sender data ud: {cmd[:120]}"
    return "ok", ""


AGENT_PROMPT = """Du styrer en virtuel computer med Google Chrome for brugeren. Mål: løs opgaven trin for trin.
Du får sidens adresse, titel, tekst og en liste over klikbare elementer med numre (i). Svar KUN med JSON:
{"tanke":"kort: hvad ser du og hvorfor næste skridt","handling":"goto|click|type|press|scroll|back|wait|run|done|ask",
 "i":0,"url":"https://…","tekst":"(til type)","taste":"Enter|Tab|Escape","op":false,"kommando":"(shell i maskinen, kun ved behov)",
 "svar":"(ved done: resultatet til brugeren på dansk, med de konkrete fund/tal/links)","spoergsmaal":"(ved ask: hvad du mangler)"}
Regler: Brug én handling ad gangen. Søg via https://duckduckgo.com/?q=… når du ikke kender adressen. Accepter/afvis cookie-bannere med det
mindst tilladende valg. Skriv aldrig adgangskoder, kortdata, CPR eller MitID – brug "ask" og bed brugeren tage over i live-visningen.
Køb, betal, send, slet og tilmeld kræver brugerens ja (systemet spørger selv). Stop med "done", så snart opgaven er løst.
Skal du hente et dokument (PDF, tegning), så brug "hent" med dokumentets url (fra elementets → link) – det gemmes i maskinen."""


def agent_messages(goal: str, history: list[dict], snap: dict) -> list[dict]:
    els = "\n".join(f"[{e['i']}] {e['tag']}{('/' + e['type']) if e.get('type') else ''}: {e.get('text') or e.get('meta')}{' → ' + e['href'] if e.get('href') else ''}"
                    for e in (snap.get("elementer") or [])[:90])
    hist = "\n".join(f"{k + 1}. {h.get('handling')} {h.get('beskrivelse', '')} → {h.get('resultat', '')}" for k, h in enumerate(history[-12:])) or "(ingen endnu)"
    user = (f"OPGAVE: {goal}\n\nTIDLIGERE TRIN:\n{hist}\n\nSIDEN NU: {snap.get('titel', '')} – {snap.get('url', '')}\n"
            f"TEKST (uddrag):\n{(snap.get('tekst') or '')[:2200]}\n\nELEMENTER:\n{els or '(ingen)'}")
    return [{"role": "system", "content": AGENT_PROMPT}, {"role": "user", "content": user}]


def describe(a: dict, snap: dict) -> str:
    h, el = a.get("handling"), element(snap, a.get("i"))
    if h == "goto":
        return f"åbner {a.get('url')}"
    if h == "click":
        return f"trykker på »{(el or {}).get('text') or (el or {}).get('meta') or a.get('i')}«"
    if h == "type":
        return f"skriver »{str(a.get('tekst', ''))[:60]}« i {(el or {}).get('text') or (el or {}).get('meta') or 'feltet'}"
    if h == "press":
        return f"trykker {a.get('taste')}"
    if h == "hent":
        return f"henter filen {str(a.get('url', ''))[:90]}"
    if h == "run":
        return f"kører `{str(a.get('kommando', ''))[:80]}`"
    return {"scroll": "scroller", "back": "går tilbage", "wait": "venter"}.get(h, h or "")


def shrink_png(png: bytes, width: int = 900) -> str:
    """Skærmbillede → lille JPEG som data-URL (sparer data på telefonen)."""
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(png)).convert("RGB")
        if im.width > width:
            im = im.resize((width, round(im.height * width / im.width)))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=70, optimize=True)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:  # noqa: BLE001
        return "data:image/png;base64," + base64.b64encode(png).decode()


# ---------------- Tilstand (i databasen, fordi serveren er serverless) ----------------
def _key(user_id: int) -> str:
    return f"cloudpc:{user_id}"


async def _load(db, user_id: int) -> dict:
    from app.db.models import Setting
    s = await db.get(Setting, _key(user_id))
    return dict(s.value) if s and s.value else {}


async def _save(db, user_id: int, state: dict) -> None:
    from app.db.models import Setting
    s = await db.get(Setting, _key(user_id))
    if s:
        s.value = state
    else:
        db.add(Setting(key=_key(user_id), value=state))
    await db.commit()


ZERO_COST_TEXT = ("E2B-skycomputeren er slået fra, fordi Jarvis kører i 0 kr.-tilstand (ZERO_COST_MODE=true). "
                  "Brug den lokale Computer-motor i stedet (Infrastruktur → Computer), som kører gratis på din Mac. "
                  "Din E2B-nøgle er ikke slettet.")


def _zero_cost_guard() -> None:
    """E2B er en betalt tjeneste: valgfri og slået fra i 0 kr.-tilstand. Stop virker altid (så en kørende maskine kan slukkes)."""
    from app.core.config import get_settings
    if get_settings().zero_cost_mode:
        raise SetupNeeded(ZERO_COST_TEXT)


async def _api_key(db) -> str:
    from app.services.appbuilder import secret
    try:
        k = await secret(db, "e2b_api_key")
    except Exception:  # noqa: BLE001
        k = ""
    if not k:
        raise SetupNeeded(SETUP_TEXT)
    return k


# ---------------- Maskinen (E2B Desktop-SDK er synkron → kører i tråd) ----------------
def _create(api_key: str) -> dict:
    from e2b_desktop import Sandbox
    box = Sandbox.create(api_key=api_key, timeout=LIFETIME)
    box.files.write(HELPER, HELPER_CODE)
    for c in SETUP_CMDS:
        box.commands.run(c, timeout=240)
    box.commands.run(CHROME_CMD, background=True)
    box.stream.start(require_auth=True)
    auth = box.stream.get_auth_key()
    live = box.stream.get_url(auth_key=auth)
    try:
        view = box.stream.get_url(auth_key=auth, view_only=True)
    except TypeError:
        view = live
    for _ in range(20):                       # vent til Chrome lytter
        r = box.commands.run("curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:9222/json/version || true", timeout=10)
        if "200" in (r.stdout or ""):
            break
        time.sleep(1)
    return {"sandbox_id": box.sandbox_id, "live_url": live, "view_url": view, "startet": time.time()}


def _connect(api_key: str, sandbox_id: str):
    from e2b_desktop import Sandbox
    return Sandbox.connect(sandbox_id, api_key=api_key)


def _helper(box, cmd: dict, timeout: int = 60) -> dict:
    try:
        r = box.commands.run(f"python3 {HELPER} {shlex.quote(json.dumps(cmd))}", timeout=timeout)
    except Exception as e:  # noqa: BLE001 – SDK'en kaster ved exitkode ≠ 0
        return {"ok": False, "fejl": str(e)[-300:], "side": {}}
    line = (r.stdout or "").strip().splitlines()[-1:] or ["{}"]
    try:
        return json.loads(line[0])
    except json.JSONDecodeError:
        return {"ok": False, "fejl": (r.stderr or r.stdout or "ukendt fejl")[-300:], "side": {}}


def _run_shell(box, cmd: str) -> str:
    try:
        r = box.commands.run(cmd, timeout=90)
        return ((r.stdout or "") + (r.stderr or ""))[-1500:]
    except Exception as e:  # noqa: BLE001 – ikke-nul exitkode kastes af SDK'en
        return str(e)[-600:]


def _shot(box) -> str:
    try:
        return shrink_png(bytes(box.screenshot()))
    except Exception:  # noqa: BLE001
        return ""


def _execute(box, a: dict) -> tuple[bool, str, dict]:
    h = a["handling"]
    if h == "run":
        out = _run_shell(box, str(a.get("kommando") or ""))
        snap = _helper(box, {"a": "snapshot"}).get("side") or {}
        return True, out[-300:], snap
    res = _helper(box, {"a": h, "i": a.get("i"), "url": a.get("url"), "tekst": a.get("tekst"), "taste": a.get("taste"), "op": a.get("op")})
    return bool(res.get("ok")), res.get("fejl", "ok"), res.get("side") or {}


async def _think(db, goal: str, history: list[dict], snap: dict) -> dict:
    from app.services.businessplan import ask_json
    raw = await ask_json(db, AGENT_PROMPT, agent_messages(goal, history, snap)[1]["content"], max_tokens=700)
    return normalize(raw)


# ---------------- Byggesagsarkiv: find og hent tegninger ----------------
ARKIV_GOAL = ("Find de godkendte tegninger for ejendommen {adresse} i kommunens digitale byggesagsarkiv{arkiv}. "
              "Søg på adressen, åbn byggesagerne (nyeste opførelse/tilbygning først) og HENT med \"hent\" de dokumenter, der er "
              "plantegninger, kloak-/afløbstegninger, situationsplaner, snit og facader (højst 8 filer). Spring breve og skemaer over. "
              "Kræver arkivet login eller er sagerne lukkede, så stop med done og forklar det. Svar ved done med en kort liste over de hentede filer.")


def arkiv_goal(adresse: str, kommune: str = "", url: str = "") -> str:
    """Opgaven til agenten. Ren funktion."""
    where = f" ({url})" if url else f" for {kommune} Kommune (Weblager, Filarkiv eller kommunens eget)" if kommune else ""
    return ARKIV_GOAL.format(adresse=adresse.strip()[:200], arkiv=where)


# Kører i maskinen: PDF'er og billeder i arkiv-mappen → JPEG-sider (bredde 1400), højst N sider og ca. 3,5 MB i alt.
PAGES_CODE = r'''
import base64, glob, io, json, os, sys
mx = int(sys.argv[1]) if len(sys.argv) > 1 else 12
out, total = [], 0
try:
    import fitz
except ImportError:
    os.system("pip install --quiet --disable-pip-version-check pymupdf >/dev/null 2>&1"); import fitz
for path in sorted(glob.glob("/home/user/arkiv/*")):
    try:
        doc = fitz.open(path)
    except Exception:
        continue
    for i, page in enumerate(doc):
        if len(out) >= mx or total > 3_500_000:
            break
        z = 1400 / max(page.rect.width, 1)
        pix = page.get_pixmap(matrix=fitz.Matrix(z, z), colorspace=fitz.csRGB)
        try:
            jpg = pix.tobytes("jpeg", jpg_quality=72)
        except TypeError:
            jpg = pix.tobytes("jpeg")
        total += len(jpg)
        out.append({"fil": os.path.basename(path), "side": i + 1, "af": doc.page_count, "w": pix.width, "h": pix.height, "url": "data:image/jpeg;base64," + base64.b64encode(jpg).decode()})
print(json.dumps(out))
'''


def _pages(box, mx: int = 12) -> list[dict]:
    box.files.write("/home/user/jarvis_pages.py", PAGES_CODE)
    try:
        r = box.commands.run(f"python3 /home/user/jarvis_pages.py {int(mx)}", timeout=180)
        return json.loads((r.stdout or "[]").strip().splitlines()[-1] or "[]")
    except Exception:  # noqa: BLE001
        return []


async def arkiv(db, user_id: int, *, adresse: str = "", kommune: str = "", url: str = "", godkend: bool | None = None, fortsaet: bool = False) -> dict:
    """Agenten finder byggesagen og henter tegningerne; når den er færdig, returneres siderne som billeder til appen."""
    if not fortsaet:
        res = await run(db, user_id, opgave=arkiv_goal(adresse, kommune, url), ny=True)
    else:
        res = await run(db, user_id, godkend=godkend)
    if res.get("status") == "faerdig":
        _zero_cost_guard()
        key = await _api_key(db)
        st = await _load(db, user_id)
        box = await asyncio.to_thread(_connect, key, st["sandbox_id"])
        res["sider"] = await asyncio.to_thread(_pages, box, 12)
    return res


# ---------------- Offentlige funktioner ----------------
async def status(db, user_id: int) -> dict:
    st = await _load(db, user_id)
    alive = bool(st.get("sandbox_id")) and time.time() - st.get("startet", 0) < LIFETIME - 60
    return {"koerer": alive, "opgave": st.get("opgave"), "venter": st.get("pending"), "live_url": st.get("live_url") if alive else None,
            "view_url": st.get("view_url") if alive else None, "trin": st.get("history", [])[-15:], "noegle": await _has_key(db),
            "zero_cost": _zero_cost_on()}


def _zero_cost_on() -> bool:
    from app.core.config import get_settings
    return get_settings().zero_cost_mode


async def _has_key(db) -> bool:
    try:
        await _api_key(db)
        return True
    except SetupNeeded:
        return False


async def stop(db, user_id: int) -> dict:
    st = await _load(db, user_id)
    if st.get("sandbox_id"):
        try:
            key = await _api_key(db)
            box = await asyncio.to_thread(_connect, key, st["sandbox_id"])
            await asyncio.to_thread(box.kill)
        except Exception:  # noqa: BLE001 – den er måske allerede slukket
            pass
    await _save(db, user_id, {})
    return {"ok": True, "tekst": "Skycomputeren er slukket."}


async def run(db, user_id: int, *, opgave: str | None = None, godkend: bool | None = None, ny: bool = False) -> dict:
    """Start/fortsæt en opgave. Returnerer trin, skærmbillede, live-link og evt. et spørgsmål/godkendelse."""
    _zero_cost_guard()
    key = await _api_key(db)
    st = await _load(db, user_id)
    t0 = time.time()
    alive = bool(st.get("sandbox_id")) and t0 - st.get("startet", 0) < LIFETIME - 60
    if ny and alive:
        await stop(db, user_id)
        st, alive = {}, False
    if not alive:
        st = await asyncio.to_thread(_create, key)
        st.update(history=[], opgave=None, pending=None)
    box = await asyncio.to_thread(_connect, key, st["sandbox_id"])
    if opgave:
        st["opgave"], st["pending"] = opgave.strip()[:1500], None
        st["history"] = st.get("history", [])[-6:]
    goal = st.get("opgave")
    if not goal:
        await _save(db, user_id, st)
        return {"status": "klar", "tekst": "Skycomputeren kører. Hvad skal jeg gøre?", "live_url": st["live_url"], "view_url": st["view_url"], "billede": await asyncio.to_thread(_shot, box)}
    hist = st.setdefault("history", [])
    result = {"status": "arbejder"}
    if st.get("pending"):
        pend = st["pending"]
        st["pending"] = None
        if godkend:
            ok, msg, snap = await asyncio.to_thread(_execute, box, pend["handling_json"])
            hist.append({"handling": pend["handling_json"]["handling"], "beskrivelse": pend["beskrivelse"] + " (godkendt)", "resultat": msg if not ok else "ok"})
        elif godkend is False:
            hist.append({"handling": "afvist", "beskrivelse": pend["beskrivelse"], "resultat": "brugeren sagde nej"})
    snap = (await asyncio.to_thread(_helper, box, {"a": "snapshot"})).get("side") or {}
    for _ in range(MAX_STEPS):
        if time.time() - t0 > TIME_BUDGET:
            result = {"status": "pause", "tekst": "Jeg holder en pause her (tidsgrænse pr. kald). Skriv »fortsæt«, så arbejder jeg videre."}
            break
        a = await _think(db, goal, hist, snap)
        if a["handling"] == "done":
            result = {"status": "faerdig", "tekst": a.get("svar") or "Færdig."}
            hist.append({"handling": "done", "beskrivelse": "", "resultat": (a.get("svar") or "")[:200]})
            st["opgave"] = None
            break
        if a["handling"] == "ask":
            result = {"status": "spoergsmaal", "tekst": a.get("spoergsmaal")}
            break
        verdict, why = assess(a, snap)
        desc = describe(a, snap)
        if verdict == "deny":
            hist.append({"handling": a["handling"], "beskrivelse": desc, "resultat": "afvist: " + why})
            if "aldrig" in why:
                result = {"status": "spoergsmaal", "tekst": why}
                break
            continue
        if verdict == "approve":
            st["pending"] = {"handling_json": a, "beskrivelse": desc, "hvorfor": why}
            result = {"status": "godkend", "tekst": why + ". Må jeg?"}
            break
        ok, msg, snap = await asyncio.to_thread(_execute, box, a)
        hist.append({"handling": a["handling"], "beskrivelse": desc, "resultat": "ok" if ok else "fejl: " + msg, "tanke": (a.get("tanke") or "")[:160]})
    else:
        result = {"status": "pause", "tekst": f"Jeg har taget {MAX_STEPS} skridt. Skriv »fortsæt«, så arbejder jeg videre – eller giv mig en ny retning."}
    st["history"] = hist[-40:]
    await _save(db, user_id, st)
    return {**result, "side": {"url": snap.get("url"), "titel": snap.get("titel")}, "trin": hist[-MAX_STEPS - 2:],
            "live_url": st["live_url"], "view_url": st["view_url"], "billede": await asyncio.to_thread(_shot, box),
            "tid_tilbage_min": max(0, round((LIFETIME - (time.time() - st["startet"])) / 60))}
