"""GitHub-spejder: finder populære, aktive open source-projekter der kan gøre Jarvis bedre.

Søger i GitHubs offentlige API efter emner der passer til Jarvis (agenter, MCP, tale, automatisering …),
scorer dem på stjerner, aktivitet og relevans og forklarer på dansk hvad hvert projekt kunne bruges til.
Intet installeres automatisk – det er forslag, som René selv vælger mellem."""
from __future__ import annotations

import math
import time
from datetime import datetime, timedelta, timezone

API = "https://api.github.com/search/repositories"

# Emne → hvad det kan give Jarvis. Rækkefølgen er prioritet når et projekt matcher flere.
AREAS: list[tuple[tuple[str, ...], str]] = [
    (("mcp", "model-context-protocol"), "Flere værktøjer: forbind Jarvis til apps og tjenester via MCP"),
    (("agent", "agents", "autonomous", "multi-agent"), "Mere selvstændige agenter: planlægning, værktøjer og hukommelse"),
    (("memory", "rag", "retrieval", "vector"), "Bedre hukommelse og søgning i egne dokumenter"),
    (("speech", "voice", "tts", "stt", "whisper", "wake-word"), "Bedre tale: genkendelse, oplæsning og vækkeord"),
    (("automation", "workflow", "scheduler", "n8n"), "Flere automatiseringer og faste rutiner"),
    (("browser", "playwright", "web-agent", "scraping"), "Styring af hjemmesider og indsamling af data"),
    (("email", "gmail", "inbox", "calendar"), "Hjælp med mails, svar og kalender"),
    (("ios", "swiftui", "pwa", "mobile"), "Bedre mobil-app"),
    (("cad", "bim", "ifc", "construction"), "Byggeri: tegninger, BIM og beregninger"),
    (("ocr", "pdf", "document"), "Læsning af PDF'er, tilbud og fakturaer"),
    (("llm", "inference", "local-llm", "ollama"), "Hurtigere eller billigere AI-modeller"),
]

DEFAULT_TOPICS = ["mcp", "ai-agents", "personal-assistant", "speech-recognition", "workflow-automation", "rag"]

_cache: dict[str, tuple[float, list[dict]]] = {}
CACHE_S = 6 * 3600


def area_for(repo: dict) -> str | None:
    hay = " ".join([repo.get("name", ""), repo.get("description") or "", " ".join(repo.get("topics") or [])]).lower()
    for keys, text in AREAS:
        if any(k in hay for k in keys):
            return text
    return None


def score(repo: dict, now: datetime | None = None) -> float:
    """Stjerner (logaritmisk) + aktivitet (nyligt opdateret) + relevans for Jarvis. Højere er bedre."""
    now = now or datetime.now(timezone.utc)
    stars = max(0, int(repo.get("stargazers_count") or 0))
    s = math.log10(stars + 1) * 10
    pushed = repo.get("pushed_at")
    if pushed:
        days = (now - datetime.fromisoformat(pushed.replace("Z", "+00:00"))).days
        s += max(0.0, 10 - days / 9)          # aktiv inden for ~3 mdr. giver op til 10 point
    if area_for(repo):
        s += 8
    if repo.get("archived"):
        s -= 50
    return round(s, 2)


def simplify(repo: dict, now: datetime | None = None) -> dict:
    return {
        "name": repo.get("full_name", ""),
        "url": repo.get("html_url", ""),
        "description": (repo.get("description") or "")[:300],
        "stars": int(repo.get("stargazers_count") or 0),
        "language": repo.get("language") or "",
        "license": ((repo.get("license") or {}).get("spdx_id") or ""),
        "pushed_at": repo.get("pushed_at"),
        "area": area_for(repo) or "Generelt nyttigt",
        "score": score(repo, now),
    }


def rank(repos: list[dict], *, min_stars: int = 200, limit: int = 15, seen: set[str] | None = None,
         now: datetime | None = None) -> list[dict]:
    """Dubletter fjernes, arkiverede og små projekter sorteres fra, og de bedste først."""
    out: dict[str, dict] = {}
    for r in repos:
        name = r.get("full_name")
        if not name or name in out or (seen and name in seen):
            continue
        if r.get("archived") or r.get("fork") or int(r.get("stargazers_count") or 0) < min_stars:
            continue
        out[name] = simplify(r, now)
    return sorted(out.values(), key=lambda x: x["score"], reverse=True)[:limit]


def query_for(topic: str, since_days: int = 120, now: datetime | None = None) -> str:
    since = ((now or datetime.now(timezone.utc)) - timedelta(days=since_days)).date().isoformat()
    return f"topic:{topic} pushed:>{since} stars:>50"


async def search(topics: list[str] | None = None, *, token: str = "", min_stars: int = 200, limit: int = 15,
                 seen: set[str] | None = None) -> list[dict]:
    """Henter fra GitHub (med 6 timers cache). Fejl for ét emne stopper ikke de andre."""
    import httpx
    topics = [t.strip().lower() for t in (topics or DEFAULT_TOPICS) if t and t.strip()][:8]
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "Jarvis-Scout"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    found: list[dict] = []
    async with httpx.AsyncClient(timeout=15, headers=headers) as c:
        for t in topics:
            hit = _cache.get(t)
            if hit and time.time() - hit[0] < CACHE_S:
                found += hit[1]
                continue
            try:
                r = await c.get(API, params={"q": query_for(t), "sort": "stars", "order": "desc", "per_page": 20})
                if r.status_code != 200:
                    continue
                items = r.json().get("items", [])
                _cache[t] = (time.time(), items)
                found += items
            except Exception:  # noqa: BLE001 – netværksfejl for ét emne springes over
                continue
    return rank(found, min_stars=min_stars, limit=limit, seen=seen)


def digest(items: list[dict]) -> str:
    if not items:
        return "Ingen nye interessante projekter denne gang."
    lines = ["Nye projekter der kan gøre Jarvis bedre:", ""]
    for it in items[:8]:
        lines.append(f"• {it['name']} (★ {it['stars']:,}".replace(",", ".") + f") – {it['area']}")
        if it["description"]:
            lines.append(f"  {it['description'][:160]}")
        lines.append(f"  {it['url']}")
    return "\n".join(lines)
