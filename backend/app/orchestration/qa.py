"""Uafhængig QA-gennemgang. Anmelderen ser kun målet, slutresultatet og en kort log over værktøjskald –
ikke den udførende agents ræsonnement – så den ikke bare godkender sit eget arbejde."""
from __future__ import annotations

import json
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

QA_PROMPT = """Du er en uafhængig kvalitetskontrollant. Du har IKKE lavet arbejdet. Vurder kun ud fra det der står her.

Mål:
{goal}

Værktøjslog (navn, ok, fejl):
{steps}

Resultat der skal vurderes:
{result}

Tjek: Besvarer resultatet målet? Påstår det at noget er udført/testet, som værktøjsloggen ikke viser? Er der tydelige
fejl, huller eller opdigtede fakta? Svar KUN med JSON:
{{"ok": true|false, "issues": ["konkret problem", ...], "summary": "én sætning"}}"""


@dataclass
class Verdict:
    ok: bool
    issues: list[str] = field(default_factory=list)
    summary: str = ""

    def as_dict(self) -> dict:
        return {"ok": self.ok, "issues": self.issues, "summary": self.summary}


def steps_digest(steps: list[dict], limit: int = 30) -> str:
    steps = [s for s in steps if s.get("kind") != "llm"]
    if not steps:
        return "(ingen værktøjer brugt)"
    lines = []
    for s in steps[-limit:]:
        err = f" – fejl: {str(s.get('error'))[:200]}" if s.get("error") else ""
        lines.append(f"- {s.get('tool')}: {'ok' if s.get('ok') else 'IKKE ok'}{err}")
    return "\n".join(lines)


def parse_verdict(raw: str) -> Verdict:
    """Robust: alt der ikke klart er en godkendelse, behandles som en afvisning (fail-closed)."""
    m = re.search(r"\{.*\}", raw or "", re.S)
    try:
        data = json.loads(m.group(0)) if m else None
    except json.JSONDecodeError:
        data = None
    if not isinstance(data, dict) or not isinstance(data.get("ok"), bool):
        return Verdict(False, ["QA-svaret kunne ikke læses"], "Ukendt vurdering")
    issues = [str(i)[:500] for i in data.get("issues", []) if str(i).strip()][:10]
    ok = data["ok"] and not issues
    return Verdict(ok, issues, str(data.get("summary", ""))[:500])


LLMCall = Callable[[list[dict], str | None, bool], Awaitable[str]]


async def review(llm: LLMCall, goal: str, result: str, steps: list[dict]) -> Verdict:
    prompt = QA_PROMPT.format(goal=goal[:4000], steps=steps_digest(steps), result=result[:8000])
    raw = await llm([{"role": "user", "content": prompt}], "local_large", True)
    return parse_verdict(raw)
