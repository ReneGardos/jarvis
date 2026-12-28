"""Tekster til mennesker: godkendelser og resultater, som de står i en notifikation og i appen.

Rene funktioner uden database. Koder, værktøjsnavne og markdown må aldrig nå frem til brugeren."""
from __future__ import annotations

import re

PUSH_MAX = 220          # det, der er plads til på en låst telefon

_GREETING = re.compile(r"^\s*(hej|kære|goddag|godmorgen)\s+[\wæøåéÆØÅ]+(\s+[A-ZÆØÅ][\wæøåé]+)?\s*[,!.:]\s*", re.I)
_INTRO = re.compile(r"^\s*(jeg har|her er)\b[^.:!\n]{0,60}\btjek-?ind\b[^.:!\n]{0,60}[:.!]\s*", re.I)

# Værktøj → (hvad agenten vil, felterne der siger hvad det handler om)
ACTIONS: dict[str, tuple[str, tuple[str, ...]]] = {
    "board_post": ("Skriv på tavlen", ("tekst", "text")),
    "notify_user": ("Send dig en besked", ("title", "body")),
    "team_delegate": ("Giv opgaven videre", ("agent", "opgave")),
    "task_update": ("Ret en opgave", ("title", "status")),
    "fs_write": ("Gem en fil", ("path",)),
}
_MAIN_FIELDS = ("title", "titel", "navn", "name", "tekst", "text", "beskrivelse", "opgave", "emne", "subject", "to", "url")


def plain(text: str) -> str:
    """Markdown → almindelig tekst på én linje pr. afsnit."""
    t = str(text or "")
    t = re.sub(r"```\w*\n?|`", "", t)
    t = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"^\s{0,3}(#{1,6}|>)\s*", "", t, flags=re.M)
    t = re.sub(r"^\s*([-*_])(\s*\1){2,}\s*$", "", t, flags=re.M)
    t = re.sub(r"\*\*(.+?)\*\*|__(.+?)__", lambda m: m.group(1) or m.group(2), t, flags=re.S)
    t = re.sub(r"(?<![\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])", r"\1", t)
    t = re.sub(r"^\s*[-*+]\s+", "• ", t, flags=re.M)
    t = re.sub(r"[ \t]+", " ", t)
    return re.sub(r"\n\s*\n+", "\n", t).strip()


def clip(text: str, n: int = PUSH_MAX) -> str:
    """Forkort ved en hel sætning, ellers ved et helt ord."""
    t = str(text or "").strip()
    if len(t) <= n:
        return t
    cut = t[:n - 1]
    end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "), cut.rfind("\n"))
    if end >= n // 2:
        return cut[:end + 1].strip()
    return (cut.rsplit(" ", 1)[0] if " " in cut else cut).rstrip(" ,;:–-") + "…"


def result_text(text: str) -> str:
    """En agents svar som notifikation: uden hilsen, indledning og markdown."""
    t = plain(text)
    short = _INTRO.sub("", _GREETING.sub("", t, count=1), count=1).strip()
    short = short or t
    return clip(short[:1].upper() + short[1:])


def action_text(tool: str, args: dict | None) -> str:
    """Hvad agenten vil gøre, når værktøjet ikke selv har en tekst."""
    a = args if isinstance(args, dict) else {}
    label, fields = ACTIONS.get(tool, (str(tool or "handling").replace("_", " ").capitalize(), _MAIN_FIELDS))
    vals = [plain(a[f]).replace("\n", " ") for f in fields if isinstance(a.get(f), (str, int, float)) and str(a[f]).strip()]
    if tool not in ACTIONS:
        vals = vals[:1]
    return f"{label}: {' – '.join(vals)}" if vals else label


# Status → (overskrift efter agentens navn, tekst). Venter på ja har sin egen besked fra selve godkendelsen.
_STATUS = {
    "failed": "Opgaven lykkedes ikke.",
    "review_failed": "Svaret bestod ikke kvalitetstjekket.",
    "timed_out": "Tiden løb ud, før opgaven var færdig.",
    "cancelled": "Opgaven blev stoppet.",
    "paused": "Opgaven er sat på pause.",
}


def job_text(status: str, result: str = "", error: str = "") -> str:
    if status == "succeeded":
        return result_text(result) or "Færdig. Der er intet nyt."
    lead = _STATUS.get(status, "Opgaven er ikke færdig endnu.")
    more = result_text(error or result)
    return clip(f"{lead} {more}".strip())


def app_url(link: str) -> str:
    """Intern henvisning → den side i appen, notifikationen skal åbne."""
    if "#" in (link or ""):
        return "/jarvis/#" + link.split("#", 1)[1]
    page = {"/approvals": "tasks", "/tasks": "tasks", "/automations": "routines", "/marketing": "marketing"}.get(link or "")
    return f"/jarvis/#{page}" if page else "/jarvis/"
