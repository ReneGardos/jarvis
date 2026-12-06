"""AI-styret browser på din Mac med browser-use (MIT, https://github.com/browser-use/browser-use).

Jarvis giver en opgave ("find åbningstiderne for genbrugspladsen i Odense"), og browser-use klikker sig frem i en
separat Chromium. Modellen kører lokalt via Ollama (gratis) som standard. Sikkerhed:
- slået FRA som standard (tilføj "browser_task" til "enabled" i config),
- spørger ALTID her på Mac'en før start,
- afviser opgaver om betaling, køb, adgangskoder og bankoplysninger,
- bruger en separat browser uden dine logins, medmindre du selv sætter "browser_profile": "chrome".
Installation: mac/install.sh --browser  (pip install 'browser-use==1.0.8' og Chromium)."""
from __future__ import annotations

import asyncio
import re

PIN = "browser-use==1.0.8"
BLOCK = re.compile(r"\b(betal\w*|køb\w*|bestil\w*|kreditkort\w*|kortnummer|mobilepay|adgangskode\w*|password\w*|kodeord\w*|"
                   r"netbank\w*|overfør\w*|mitid|nemid|cvv|pin-?kode)\b", re.I)


class BrowserTaskError(Exception):
    pass


def check_task(task: str) -> str:
    t = (task or "").strip()
    if len(t) < 5:
        raise BrowserTaskError("Beskriv opgaven")
    if BLOCK.search(t):
        raise BrowserTaskError("Jarvis udfører ikke køb, betalinger eller noget med adgangskoder i browseren – gør det selv")
    return t[:2000]


def llm_settings(cfg: dict) -> dict:
    """Hvilken model browser-use skal bruge. Standard: lokal Ollama (OpenAI-kompatibel adresse). Ren funktion."""
    b = cfg.get("browser_llm") or {}
    return {"model": b.get("model") or cfg.get("browser_model") or cfg.get("ollama_model") or "llama3.2",
            "base_url": b.get("base_url") or "http://localhost:11434/v1", "api_key": b.get("api_key") or "ollama"}


def domains(args: dict) -> list[str]:
    raw = args.get("allowed_domains") or []
    if isinstance(raw, str):
        raw = [x.strip() for x in raw.split(",")]
    return [d for d in raw if re.fullmatch(r"(\*\.)?[a-z0-9.-]+\.[a-z]{2,}", str(d).lower())][:10]


def run(args: dict, cfg: dict, confirm) -> dict:
    task = check_task(args.get("task", ""))
    start = str(args.get("start_url") or "")
    if start and not start.startswith("https://"):
        raise BrowserTaskError("Start-adressen skal starte med https://")
    try:
        from browser_use import Agent, Browser, ChatOpenAI  # type: ignore
    except ImportError as e:
        raise BrowserTaskError(f"browser-use er ikke installeret på denne Mac. Kør: mac/install.sh --browser (installerer {PIN})") from e
    if not confirm(f"Jarvis vil styre en browser for at: {task[:180]}"):
        raise BrowserTaskError("Afvist på Mac'en")
    s = llm_settings(cfg)
    dom = domains(args)
    browser = Browser(cfg.get("browser_profile") or "chromium", **({"allowed_domains": dom} if dom else {}))
    agent = Agent((f"Start på {start}. " if start else "") + task, llm=ChatOpenAI(s["model"], base_url=s["base_url"], api_key=s["api_key"]),
                  browser=browser)
    timeout = int(cfg.get("browser_timeout", 300))
    try:
        result = asyncio.run(asyncio.wait_for(agent.run(), timeout=timeout))
    except asyncio.TimeoutError as e:
        raise BrowserTaskError(f"Opgaven tog mere end {timeout} sekunder") from e
    final = result.final_result() if hasattr(result, "final_result") else str(result)
    return {"result": str(final or "")[:4000], "model": s["model"]}
