"""Benchmark: faste, gentagelige opgaver med maskinel kontrol – så "er Jarvis god nok?" kan måles, ikke påstås.

Hver opgave køres gennem den RIGTIGE opgavemotor (samme agenter, modelvalg, skift ved fejl, QA og forsøg som i brug),
og svaret kontrolleres af en ren funktion her. Målt pr. opgave: bestået, tid, forsøg (gendannelse), modelkald, tokens,
pris (kr.). Samme opgaver kan stilles til Grok eller andre assistenter med hånden og sammenlignes i docs/JARVIS_BENCHMARK.md.
Kategorier følger master-prompten §15: ræsonnement, research, kode, værktøjsbrug, hukommelse, samarbejde, lange opgaver.
"""
from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field

from app.orchestration.learn import BENCH_PREFIX as PREFIX  # samme mærke som løsningshukommelsen bruger

MEMORY_CODE = "ZEBRA-4417"


def _num(text: str) -> list[float]:
    return [float(x.replace(",", ".")) for x in re.findall(r"-?\d+(?:[.,]\d+)?", text or "")]


def has_number(value: float, tol: float = 0.01) -> Callable[[str, list], tuple[bool, str]]:
    def check(text: str, steps: list) -> tuple[bool, str]:
        ok = any(abs(n - value) <= tol for n in _num(text))
        return ok, "" if ok else f"forventede {value:g} i svaret"
    return check


def has_word(*words: str, all_of: bool = False) -> Callable[[str, list], tuple[bool, str]]:
    def check(text: str, steps: list) -> tuple[bool, str]:
        low = (text or "").lower()
        hits = [w for w in words if w.lower() in low]
        ok = len(hits) == len(words) if all_of else bool(hits)
        return ok, "" if ok else f"forventede {' og '.join(words) if all_of else ' eller '.join(words)}"
    return check


def used_tool(*names: str) -> Callable[[str, list], tuple[bool, str]]:
    def check(text: str, steps: list) -> tuple[bool, str]:
        used = {s.get("tool") or s.get("name") for s in steps or [] if isinstance(s, dict)}
        ok = any(n in used for n in names)
        return ok, "" if ok else f"brugte ikke {'/'.join(names)} (brugte: {', '.join(sorted(x for x in used if x)) or 'intet'})"
    return check


def both(*checks):
    def check(text: str, steps: list) -> tuple[bool, str]:
        notes = [n for ok, n in (c(text, steps) for c in checks) if not ok]
        return not notes, "; ".join(notes)
    return check


def has_url(text: str, steps: list) -> tuple[bool, str]:
    ok = bool(re.search(r"https?://\S+", text or ""))
    return ok, "" if ok else "ingen kilde (URL) i svaret"


@dataclass
class BenchTask:
    id: str
    category: str
    agent: str
    goal: str
    check: Callable[[str, list], tuple[bool, str]]
    needs: str = ""                 # "memory" = lægger et testminde ind før og fjerner det efter
    quick: bool = True              # med i den hurtige runde (< ca. 4 min. i alt på Vercel)
    tags: list[str] = field(default_factory=list)


TASKS: list[BenchTask] = [
    BenchTask("reason-speed", "ræsonnement", "personal",
              "Et tog kører 150 km på 1 time og 15 minutter. Hvad er gennemsnitsfarten i km/t? Svar med tallet og én sætning.",
              has_number(120)),
    BenchTask("reason-order", "ræsonnement", "personal",
              "Anna er ældre end Bo. Carl er yngre end Bo. Dorte er ældre end Anna. Hvem er yngst? Svar med navnet.",
              both(has_word("Carl"))),
    BenchTask("reason-trap", "ræsonnement", "personal",
              "Et bat og en bold koster tilsammen 110 kr. Battet koster 100 kr. mere end bolden. Hvad koster bolden i kr.?",
              has_number(5)),
    BenchTask("code-read", "kode", "personal",
              "Hvad giver Python-udtrykket sum(i * i for i in range(10))? Svar kun med tallet.",
              has_number(285)),
    BenchTask("code-bug", "kode", "personal",
              "Find fejlen: def gennemsnit(xs): return sum(xs) / len(xs) + 1 – funktionen skal returnere gennemsnittet. "
              "Skriv den rettede linje.",
              has_word("sum(xs) / len(xs)", "sum(xs)/len(xs)")),
    BenchTask("tool-time", "værktøjsbrug", "personal",
              "Hvad er dato og klokkeslæt lige nu i Danmark? Brug dit værktøj til at finde det.",
              used_tool("current_time")),
    BenchTask("memory-recall", "hukommelse", "personal",
              "Hvad er min benchmark-kode? Slå op i det, du husker om mig, og svar med koden.",
              has_word(MEMORY_CODE), needs="memory"),
    BenchTask("research-fact", "research", "research",
              "Hvad er hovedstaden i Australien? Find det med en web-søgning og angiv kilden som URL.",
              both(has_word("Canberra"), has_url), quick=False),
    BenchTask("research-compare", "research", "research",
              "Sammenlign kort Danmarks og Sveriges indbyggertal (seneste tal) med kilder som URL.",
              both(has_word("Danmark"), has_word("Sverige"), has_url), quick=False),
    BenchTask("team-plan", "samarbejde", "planning",
              "Lav en plan i 3 trin for at holde en lille firmafest for 20 personer om 4 uger. Nummerér trinene.",
              both(has_word("1"), has_word("2"), has_word("3")), quick=False),
]
BY_ID = {t.id: t for t in TASKS}


def select_tasks(ids: list[str] | None = None, *, full: bool = False) -> list[BenchTask]:
    if ids:
        return [BY_ID[i] for i in ids if i in BY_ID]
    return [t for t in TASKS if full or t.quick]


def evaluate(task: BenchTask, status: str, result: str, steps: list) -> tuple[bool, str]:
    if status != "succeeded":
        return False, f"opgaven endte som {status}"
    return task.check(result or "", steps or [])


def summarize(rows: list[dict]) -> dict:
    """Samlede tal for en kørsel. Ren funktion."""
    n = len(rows)
    if not n:
        return {"tasks": 0}
    ok = [r for r in rows if r.get("ok")]
    errors = [r for r in rows if r.get("status") not in ("succeeded",)]
    retried = [r for r in rows if (r.get("attempts") or 0) > 1]
    recovered = [r for r in retried if r.get("status") == "succeeded"]
    by_cat: dict[str, list[int]] = {}
    for r in rows:
        c = by_cat.setdefault(r.get("category", "?"), [0, 0])
        c[0] += 1 if r.get("ok") else 0
        c[1] += 1
    return {
        "tasks": n,
        "passed": len(ok),
        "success_rate": round(len(ok) / n, 3),
        "error_rate": round(len(errors) / n, 3),
        "recovery_rate": round(len(recovered) / len(retried), 3) if retried else None,
        "avg_seconds": round(sum(r.get("seconds", 0) for r in rows) / n, 1),
        "tokens": sum(r.get("tokens", 0) for r in rows),
        "model_calls": sum(r.get("calls", 0) for r in rows),
        "cost_dkk": round(sum(r.get("cost_dkk", 0.0) for r in rows), 4),
        "by_category": {k: f"{a}/{b}" for k, (a, b) in by_cat.items()},
    }
