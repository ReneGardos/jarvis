"""Overvågning af websider: giv besked når indholdet ændrer sig (som Atticus' "watch a page").

Rene funktioner, så de kan testes uden netværk. Hentningen sker via app.tools.web.fetch (SSRF-sikret)."""
from __future__ import annotations

import difflib
import hashlib
import re

MAX_KEEP = 20000   # tegn af sidens tekst vi gemmer til sammenligning


def normalize(text: str) -> str:
    """Fjerner støj der ændrer sig ved hvert besøg (klokkeslæt, datoer, tællere), så kun rigtige ændringer tæller."""
    t = re.sub(r"\b\d{1,2}[:.]\d{2}(:\d{2})?\b", "", text)                       # klokkeslæt
    t = re.sub(r"\b\d{1,4}[-./]\d{1,2}[-./]\d{1,4}\b", "", t)                    # datoer
    t = re.sub(r"[ \t]+", " ", t)
    lines = [ln.strip() for ln in t.splitlines()]
    return "\n".join(ln for ln in lines if ln)[:MAX_KEEP]


def fingerprint(text: str) -> str:
    return hashlib.sha256(normalize(text).encode()).hexdigest()


def focus(text: str, contains: str = "") -> str:
    """Hvis brugeren kun vil følge en del af siden: behold linjer omkring søgeordet."""
    if not contains:
        return text
    lines = text.splitlines()
    keep: set[int] = set()
    for i, ln in enumerate(lines):
        if contains.lower() in ln.lower():
            keep.update(range(max(0, i - 3), min(len(lines), i + 4)))
    return "\n".join(lines[i] for i in sorted(keep))


def changes(old: str, new: str, limit: int = 8) -> tuple[list[str], list[str]]:
    """Tilføjede og fjernede linjer (højst `limit` af hver)."""
    a, b = normalize(old).splitlines(), normalize(new).splitlines()
    added, removed = [], []
    for ln in difflib.unified_diff(a, b, lineterm="", n=0):
        if ln.startswith("+") and not ln.startswith("+++"):
            added.append(ln[1:].strip())
        elif ln.startswith("-") and not ln.startswith("---"):
            removed.append(ln[1:].strip())
    return [x for x in added if x][:limit], [x for x in removed if x][:limit]


def check(cfg: dict, page_text: str) -> tuple[dict, str | None]:
    """Sammenligner med sidste besøg. Returnerer (ny config, besked eller None hvis intet nyt).
    Første besøg gemmer kun udgangspunktet."""
    text = focus(page_text, cfg.get("contains", ""))
    fp = fingerprint(text)
    new_cfg = {**cfg, "last_hash": fp, "last_text": normalize(text)}
    if not cfg.get("last_hash"):
        return new_cfg, None
    if cfg["last_hash"] == fp:
        return new_cfg, None
    added, removed = changes(cfg.get("last_text", ""), text)
    parts = [f"Siden er ændret: {cfg.get('url', '')}"]
    if added:
        parts += ["", "Nyt:"] + [f"+ {x[:200]}" for x in added]
    if removed:
        parts += ["", "Fjernet:"] + [f"- {x[:200]}" for x in removed]
    return new_cfg, "\n".join(parts)
