"""Obscura: let open source-browser (Rust + V8, Apache-2.0) til at læse og vise sider på serveren – uden E2B og uden Chromium.

Hvorfor: Vercel-serveren har ingen Chromium, så sider, der bygger indholdet med JavaScript (boligsider, kommunernes arkiver,
mange firmasider), kom tomme tilbage, og browser_read/browser_screenshot virkede kun med skycomputeren (E2B) eller lokalt.

Sådan:
* Den faste version (VERSION + SHA256) hentes fra GitHub første gang, den skal bruges, og gemmes i /tmp (genbruges, så længe
  serveren er varm). Filens SHA-256 kontrolleres, før den pakkes ud – ellers bruges den ikke.
* Vercels servere har glibc 2.34, Obscura kræver 2.35 (kun `hypotf`). Kan den ikke starte direkte, startes den gennem Jarvis'
  egen lille glibc i backend/vendor/glibc (se NOTICE.md der).
* Kun læsning: `fetch` (tekst/markdown/links), JavaScript-udtryk (`--eval`) og skærmbillede. Ingen klik, ingen formularer,
  ingen login, og ALDRIG stealth/omgåelse af bot-beskyttelse. robots.txt respekteres (`--obey-robots`).
* SSRF: adressen tjekkes af netsafe før start, og Obscura blokerer selv private adresser (også efter redirects).
* Lokalt/i tests: JARVIS_OBSCURA_PATH peger på en færdig fil; JARVIS_OBSCURA=0 slår den fra.

Rene funktioner (testes uden net): command, clean_text, needs_render, glibc_error.
"""
from __future__ import annotations

import asyncio
import hashlib
import os
import re
import shutil
import tarfile
import tempfile
from pathlib import Path

VERSION = "0.2.9"
ASSET = "obscura-x86_64-linux.tar.gz"
SHA256 = "c96b3997f6a9993b113d3f680d4c0799583dace51bc6329803b34d9ec9c71b25"
URL = f"https://github.com/h4ckf0r0day/obscura/releases/download/v{VERSION}/{ASSET}"
UA = "Mozilla/5.0 (compatible; JarvisAssistant/1.0; +https://renegardos.github.io/jarvis/)"
DUMPS = {"text", "markdown", "html", "links"}
MAX_OUT = 2_000_000
CACHE = Path(os.environ.get("JARVIS_OBSCURA_DIR") or (Path(tempfile.gettempdir()) / f"jarvis-obscura-{VERSION}"))
GLIBC = Path(__file__).resolve().parents[2] / "vendor" / "glibc"

_lock = asyncio.Lock()
_ready: list[str] | None = None          # kommandoens start (evt. via egen glibc), når den er klar
_why = ""                                # sidste grund til, at den ikke kunne startes


class Unavailable(RuntimeError):
    """Obscura kan ikke bruges her (slået fra, ikke Linux x86-64, download fejlede …)."""


# ---------------- Rene funktioner ----------------
def command(base: list[str], url: str, *, dump: str = "text", eval_js: str = "", selector: str = "", wait: float | None = None,
            timeout: int = 25, screenshot: str = "", allow_private: bool = False) -> list[str]:
    """Kommandolinjen til ét kald. Ren funktion."""
    if not re.match(r"^https?://", url or ""):
        raise ValueError("Kun http(s)-adresser")
    cmd = [*base, "--obey-robots", "--user-agent", UA]
    if allow_private:
        cmd.append("--allow-private-network")
    cmd += ["fetch", url, "--timeout", str(max(5, min(int(timeout), 60))), "--wait-until", "load"]
    if screenshot:
        cmd += ["--screenshot", screenshot]
    elif eval_js:
        cmd += ["--eval", eval_js[:4000]]
    else:
        if dump not in DUMPS:
            raise ValueError(f"dump skal være en af {sorted(DUMPS)}")
        cmd += ["--dump", dump]
    if selector:
        cmd += ["--selector", selector[:300]]
    if wait is not None:
        cmd += ["--wait", str(max(0.0, min(float(wait), 10.0)))]
    return cmd


def clean_text(out: str) -> str:
    """Fjern Obscuras statuslinjer ("Fetching …", "Page loaded: …") og samlede tomme linjer. Ren funktion."""
    lines = [ln for ln in (out or "").splitlines() if not re.match(r"^(Fetching \S+\.\.\.|Page loaded: |Screenshot written: )", ln)]
    return re.sub(r"\n\s*\n+", "\n\n", "\n".join(lines)).strip()


def page_title(stderr_or_out: str) -> str:
    m = re.search(r'Page loaded: \S+ - "(.*)"\s*$', stderr_or_out or "", re.M)
    return m.group(1).strip() if m else ""


JS_HINTS = re.compile(r"enable javascript|aktiver javascript|slå javascript til|javascript is (?:required|disabled)|"
                      r"you need to enable javascript|requires javascript|id=\"(?:root|app|__next|__nuxt)\"\s*>\s*<", re.I)


def needs_render(html: str, text: str) -> bool:
    """Skal siden vises med en rigtig browser? Ja, når den næsten ingen tekst har eller selv beder om JavaScript. Ren funktion."""
    t = (text or "").strip()
    if len(t) < 300:
        return True
    return bool(JS_HINTS.search(html or "")) and len(t) < 2500


def _robots(code: int, out: str) -> None:
    if code != 0 and re.search(r"Blocked by robots\.txt", out or "", re.I):
        raise PermissionError("Siden beder robotter om ikke at læse den (robots.txt) – Jarvis respekterer det")


def glibc_error(stderr: str) -> bool:
    return bool(re.search(r"GLIBC_2\.\d+' not found|version `GLIBC", stderr or ""))


# ---------------- Klargøring ----------------
def enabled() -> bool:
    if os.environ.get("JARVIS_OBSCURA", "1") == "0":
        return False
    return bool(os.environ.get("JARVIS_OBSCURA_PATH")) or (os.uname().sysname == "Linux" and os.uname().machine == "x86_64")


def status() -> dict:
    return {"motor": "obscura", "version": VERSION, "slaaet_til": enabled(), "klar": _ready is not None, "fejl": _why or None,
            "egen_glibc": bool(_ready and str(GLIBC) in " ".join(_ready))}


async def _run(cmd: list[str], timeout: float) -> tuple[int, str, str]:
    p = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                                             env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": str(CACHE.parent),
                                                  "OBSCURA_NETWORK_BODY_BUFFER_BYTES": "4194304"})
    try:
        out, err = await asyncio.wait_for(p.communicate(), timeout)
    except asyncio.TimeoutError:
        p.kill()
        await p.wait()
        raise TimeoutError("Siden svarede ikke i tide") from None
    return p.returncode or 0, out[:MAX_OUT].decode(errors="replace"), err[-4000:].decode(errors="replace")


def _download_to(dest: Path) -> None:
    import urllib.request
    tmp = dest.with_suffix(".part")
    h = hashlib.sha256()
    req = urllib.request.Request(URL, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:   # følger GitHubs redirect til filen
        while chunk := r.read(1 << 20):
            h.update(chunk)
            f.write(chunk)
    if h.hexdigest() != SHA256:
        tmp.unlink(missing_ok=True)
        raise Unavailable("Den hentede Obscura-fil havde ikke den forventede kontrolsum – den bruges ikke")
    with tarfile.open(tmp) as t:
        m = t.getmember("obscura")
        if not m.isfile():
            raise Unavailable("Uventet indhold i Obscura-pakken")
        with t.extractfile(m) as src, open(dest, "wb") as out:
            shutil.copyfileobj(src, out)
    tmp.unlink(missing_ok=True)
    dest.chmod(0o755)


async def _ensure() -> list[str]:
    global _ready, _why
    if _ready is not None:
        return _ready
    if not enabled():
        raise Unavailable("Serverbrowseren (Obscura) er slået fra eller findes ikke til denne maskine")
    async with _lock:
        if _ready is not None:
            return _ready
        try:
            path = os.environ.get("JARVIS_OBSCURA_PATH") or ""
            if not path:
                CACHE.mkdir(parents=True, exist_ok=True)
                binp = CACHE / "obscura"
                if not binp.exists():
                    await asyncio.to_thread(_download_to, binp)
                path = str(binp)
            for base in ([path], [str(GLIBC / "ld-linux-x86-64.so.2"), "--library-path", str(GLIBC), path]):
                if base[0] != path and not (GLIBC / "ld-linux-x86-64.so.2").exists():
                    continue
                code, out, err = await _run([*base, "--version"], 20)
                if code == 0 and "obscura" in (out + err).lower():
                    _ready, _why = base, ""
                    return base
                _why = (err or out).strip()[-200:]
                if not glibc_error(err):
                    break
            raise Unavailable(f"Obscura kunne ikke starte: {_why or 'ukendt fejl'}")
        except Unavailable as e:
            _why = str(e)
            raise
        except Exception as e:  # noqa: BLE001 – netværk/disk
            _why = f"{type(e).__name__}: {e}"[:200]
            raise Unavailable(f"Obscura kunne ikke hentes: {_why}") from None


# ---------------- Offentlige funktioner ----------------
async def _guard(url: str, allow_private: bool) -> None:
    if allow_private:
        return
    from app.core.netsafe import assert_public_url
    await assert_public_url(url)


async def fetch(url: str, *, dump: str = "text", selector: str = "", wait: float | None = None, timeout: int = 25,
                max_chars: int = 20000, allow_private: bool = False) -> dict:
    """Vis siden i Obscura (med JavaScript) og returnér {url, title, text}."""
    await _guard(url, allow_private)
    base = await _ensure()
    code, out, err = await _run(command(base, url, dump=dump, selector=selector, wait=wait, timeout=timeout, allow_private=allow_private),
                                timeout + 15)
    text = clean_text(out)
    _robots(code, out + err)
    if code != 0 and not text:
        raise RuntimeError(f"Siden kunne ikke vises: {clean_text(err)[-240:] or f'fejlkode {code}'}")
    return {"url": url, "title": page_title(err) or page_title(out), "text": text[:max_chars], "engine": "obscura"}


async def evaluate(url: str, js: str, *, timeout: int = 25, allow_private: bool = False) -> str:
    """Kør ét JavaScript-udtryk på siden (kun læsning – fx at samle annoncekort) og returnér resultatet som tekst."""
    await _guard(url, allow_private)
    base = await _ensure()
    code, out, err = await _run(command(base, url, eval_js=js, timeout=timeout, allow_private=allow_private), timeout + 15)
    _robots(code, out + err)
    if code != 0:
        raise RuntimeError(f"Siden kunne ikke vises: {clean_text(err)[-240:] or f'fejlkode {code}'}")
    return clean_text(out)


async def screenshot(url: str, *, timeout: int = 25, allow_private: bool = False) -> dict:
    """Skærmbillede (PNG) af siden."""
    await _guard(url, allow_private)
    base = await _ensure()
    d = Path(tempfile.mkdtemp(prefix="jv-shot-"))
    try:
        f = d / "side.png"
        code, out, err = await _run(command(base, url, screenshot=str(f), timeout=timeout, allow_private=allow_private), timeout + 20)
        _robots(code, out + err)
        if not f.exists() or f.stat().st_size == 0:
            raise RuntimeError(f"Intet skærmbillede: {clean_text(err)[-240:] or f'fejlkode {code}'}")
        png = f.read_bytes()
        return {"url": url, "title": page_title(err) or page_title(out), "png": png, "engine": "obscura"}
    finally:
        shutil.rmtree(d, ignore_errors=True)
