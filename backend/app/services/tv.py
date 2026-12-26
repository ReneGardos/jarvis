"""Fjernsyn som skærm: fjernsynet (eller en computer ved fjernsynet) viser hele appen, og telefonen er mus, tastatur og stemme.

Vejen:  fjernsyn ──kode──▶ serveren ◀──kode── telefon (logget ind).  Telefonen siger ja, og fjernsynet får sit eget login (30 dage),
som kan trækkes tilbage. Derefter taler de to direkte sammen (WebRTC). Serveren er kun postkasse: den bærer opkaldet til den direkte
forbindelse og er reservevej, hvis netværket ikke tillader den. Postkassen er UNLOGGED og tømmes, når beskederne er hentet.

Sikkerhed: koden gælder i 10 minutter og kun én gang, fjernsynets hemmelighed forlader aldrig fjernsynet, og kun samme konto kan
sende til og læse fra en forbindelse. Rene funktioner her; databasen ligger i ruterne.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import secrets
import string
from datetime import datetime, timedelta, timezone

CODE_TTL = timedelta(minutes=10)
TV_LOGIN = timedelta(days=30)        # så længe husker et fjernsyn sit login (som en tv-app, man er logget ind i)
ONLINE = timedelta(seconds=25)
MSG_TTL = timedelta(seconds=90)
MAX_LINKS = 6                      # fjernsyn pr. konto
MAX_MSG = 24_000                   # tegn pr. besked (et WebRTC-opkald fylder 3–8.000)
ROLES = ("tv", "ctl")              # fjernsynet og den, der styrer
# Det, de to må sende hinanden. Alt andet smides væk.
KINDS = {"rtc", "hello", "bye", "ping", "state", "move", "at", "tap", "down", "up", "scroll", "text", "key", "go", "zoom", "cam", "snap", "mic", "show", "part"}
ALPHABET = "".join(c for c in string.ascii_uppercase + string.digits if c not in "0O1ILS5B8")


def now() -> datetime:
    return datetime.now(timezone.utc)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def new_code() -> str:
    """6 tegn, lette at læse på afstand og taste på en telefon (ingen 0/O, 1/I/L, 5/S, 8/B)."""
    return "".join(secrets.choice(ALPHABET) for _ in range(6))


def normalize_code(code: str) -> str:
    return "".join(c for c in str(code or "").upper() if c.isalnum())[:12]


def new_secret() -> str:
    return "jtv_" + secrets.token_urlsafe(32)


def tv_name(user_agent: str = "", given: str = "") -> str:
    """Et navn, René kan genkende på telefonen: "Samsung-fjernsyn", "Chrome på Windows" …"""
    g = " ".join(str(given or "").split())[:60]
    if g:
        return g
    ua = user_agent or ""
    for mark, name in (("Tizen", "Samsung-fjernsyn"), ("Web0S", "LG-fjernsyn"), ("webOS", "LG-fjernsyn"), ("BRAVIA", "Sony-fjernsyn"), ("AFT", "Fire TV"),
                       ("CrKey", "Chromecast"), ("Android TV", "Android TV"), ("GoogleTV", "Google TV"), ("SMART-TV", "Smart-TV"), ("SmartTV", "Smart-TV")):
        if mark in ua:
            return name
    browser = "Edge" if "Edg/" in ua else "Chrome" if "Chrome/" in ua else "Firefox" if "Firefox/" in ua else "Safari" if "Safari/" in ua else "Browser"
    system = "Windows" if "Windows" in ua else "Mac" if "Macintosh" in ua else "Android" if "Android" in ua else "Linux" if "Linux" in ua or "CrOS" in ua else ""
    return f"{browser} på {system}" if system else browser


def clean_msgs(raw) -> list[dict]:
    """Kun kendte beskeder med flade felter (tekst, tal, sand/falsk) og en øvre størrelse. Ren funktion."""
    out = []
    for m in (raw if isinstance(raw, list) else [])[:80]:
        if not isinstance(m, dict) or m.get("k") not in KINDS:
            continue
        o: dict = {}
        for key, v in list(m.items())[:24]:
            if not isinstance(key, str) or len(key) > 20:
                continue
            if isinstance(v, bool) or v is None:
                o[key] = v
            elif isinstance(v, (int, float)):
                if v == v and abs(v) < 1e9:                    # ikke NaN/uendelig
                    o[key] = v
            elif isinstance(v, str):
                o[key] = v[:MAX_MSG]
        if len(json.dumps(o, separators=(",", ":"), ensure_ascii=False)) <= MAX_MSG + 2000:
            out.append(o)
    return out


def is_online(seen: datetime | None, at: datetime | None = None) -> bool:
    return bool(seen) and (at or now()) - seen < ONLINE


def link_dict(link, at: datetime | None = None) -> dict:
    return {"id": link.id, "name": link.name, "phone": link.phone, "status": link.status, "online": is_online(link.seen_at, at),
            "linked_at": link.linked_at, "seen_at": link.seen_at}


class Hub:
    """Vækker den, der venter på post, når afsenderen rammer samme server-instans. Ellers finder den posten i databasen ved næste kig."""

    def __init__(self):
        self.wake: dict[tuple[int, str], asyncio.Event] = {}

    def event(self, link: int, to: str) -> asyncio.Event:
        if len(self.wake) > 2000:
            self.wake.clear()
        return self.wake.setdefault((link, to), asyncio.Event())

    def ring(self, link: int, to: str) -> None:
        self.event(link, to).set()

    async def wait(self, link: int, to: str, seconds: float) -> bool:
        ev = self.event(link, to)
        try:
            await asyncio.wait_for(ev.wait(), seconds)
        except (asyncio.TimeoutError, TimeoutError):
            return False
        ev.clear()
        return True


hub = Hub()


# ---------------------------------------------------------------------- cast: fjernsynet starter selv Jarvis
PAGE_PROTOCOLS = {"cast": "Chromecast", "lg": "LG", "samsung": "Samsung"}       # det, hjemmebasen kan åbne en hjemmeside på
CAST_HELPER = "1.7.2"                                                         # ældre hjælpere kan kun åbne sider på LG


def page_way(protocols) -> str:
    """Hvordan kan en side åbnes på enheden? "" = det kan den ikke."""
    return next((label for p, label in PAGE_PROTOCOLS.items() if p in (protocols or [])), "")


def base_ok(base: str, origins: list[str]) -> bool:
    """Adressen til appen skal være vores egen (ellers kunne fjernsynets engangsnøgle sendes et fremmed sted hen). Ren funktion."""
    b = str(base or "")
    if not b.endswith("/") or any(c in b for c in "#?@\\ ") or not b.startswith(("https://", "http://localhost", "http://127.0.0.1")):
        return False
    return any(b == o.rstrip("/") + "/" or b.startswith(o.rstrip("/") + "/") for o in origins if o)


def tv_page(base: str, link_id: int, secret: str) -> str:
    return f"{base}tv.html#s={link_id}.{secret}"
