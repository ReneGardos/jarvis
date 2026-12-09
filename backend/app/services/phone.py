"""Telefon: Jarvis ringer op for dig via Bland (bland.ai) – med din klonede stemme og dit eget nummer.

Nøglen er den Bland-forbindelse, brugeren har lavet under Forbindelser (kind "bland", API-nøgle). Den forlader aldrig serveren.
Faste rammer (kan ikke slås fra):
  * Hvert opkald kræver brugerens ja (confirmed=True fra appen efter en dialog).
  * Første sætning siger altid, at det er en AI-assistent, der ringer på vegne af brugeren (EU's AI-forordning art. 50:
    folk skal vide, at de taler med en AI). Stemmen må gerne være brugerens egen.
  * Ét opkald ad gangen, højst MAX_PER_DAY om dagen, højst MAX_MINUTES minutter. Ingen masseopkald.
"""
from __future__ import annotations

import re
import time

BLAND = "https://api.bland.ai"
MAX_PER_DAY = 20
MAX_MINUTES = 10
NUMBER = re.compile(r"^\+[1-9]\d{6,14}$")


# ---------------------------------------------------------------- rene hjælpere (tests/test_phone.py)
def e164(raw: str, country: str = "45") -> str:
    """'22 33 44 55' → '+4522334455'. Kaster ValueError ved et ugyldigt nummer. Ren funktion."""
    s = re.sub(r"[\s\-().]", "", str(raw or ""))
    if s.startswith("00"):
        s = "+" + s[2:]
    if not s.startswith("+"):
        if re.fullmatch(r"\d{8}", s) and country == "45":
            s = "+45" + s
        else:
            s = "+" + country + s.lstrip("0")
    if not NUMBER.match(s):
        raise ValueError("Ugyldigt telefonnummer – skriv fx 22 33 44 55 eller +45 22 33 44 55")
    return s


def disclosure(owner: str) -> str:
    """Første sætning i hvert opkald. Ren funktion."""
    who = (owner or "").strip().split(" ")[0] or "min bruger"
    gen = who + ("'" if who.lower().endswith(("s", "x", "z")) else "s")
    return f"Hej, det er {gen} AI-assistent, der ringer på vegne af {who}."


def build_call(to: str, task: str, *, owner: str, voice: str = "", from_number: str = "", lang: str = "da") -> dict:
    """Kroppen til POST /v1/calls. Ren funktion."""
    task = re.sub(r"\s+", " ", str(task or "")).strip()
    if len(task) < 8:
        raise ValueError("Skriv hvad opkaldet går ud på (fx 'bestil bord til 4 fredag kl. 19 i navnet René')")
    who = (owner or "").strip() or "brugeren"
    prompt = (
        f"Du er {who}s personlige AI-assistent og ringer på vegne af {who}. Tal {'dansk' if lang == 'da' else 'engelsk'}, "
        "kort, venligt og naturligt. Hvis nogen spørger, så bekræft altid ærligt, at du er en AI-assistent. "
        "Giv aldrig CPR-nummer, kortnumre, adgangskoder eller MitID-koder, og indgå ingen aftaler, der koster penge, "
        f"ud over det opgaven beskriver. Afslut høfligt, når opgaven er løst eller ikke kan løses.\n\nOpgave: {task[:1500]}"
    )
    body = {"phone_number": e164(to), "task": prompt, "first_sentence": disclosure(who), "language": "da" if lang == "da" else "en",
            "max_duration": MAX_MINUTES, "record": False, "wait_for_greeting": True}
    if voice:
        body["voice"] = str(voice)
    if from_number:
        body["from"] = e164(from_number)
    return body


def call_view(d: dict) -> dict:
    """Det appen skal vise om et opkald. Ren funktion."""
    tr = d.get("concatenated_transcript") or ""
    if not tr and isinstance(d.get("transcripts"), list):
        tr = "\n".join(f"{'Jarvis' if t.get('user') == 'assistant' else 'Modtager'}: {t.get('text', '')}" for t in d["transcripts"])
    mins = d.get("call_length")
    return {"id": d.get("call_id") or d.get("c_id") or "", "status": d.get("queue_status") or d.get("status") or "",
            "done": bool(d.get("completed")), "to": d.get("to") or "", "minutes": round(float(mins), 1) if mins else None,
            "summary": d.get("summary") or "", "transcript": str(tr)[:6000], "ended_by": d.get("call_ended_by") or "",
            "error": d.get("error_message") or ""}


def voice_list(raw) -> list[dict]:
    """Bland's stemmeliste → [{id, name, own}]. Egne (klonede) stemmer først. Ren funktion."""
    vs = raw.get("voices") if isinstance(raw, dict) else raw
    out = []
    for v in vs or []:
        vid = v.get("id") or v.get("voice_id")
        if not vid:
            continue
        out.append({"id": str(vid), "name": str(v.get("name") or vid), "own": not v.get("public", False)})
    out.sort(key=lambda v: (not v["own"], v["name"].lower()))
    return out[:60]


def count_today(log: list, now: float | None = None) -> int:
    now = now or time.time()
    return sum(1 for t in log or [] if now - float(t) < 86400)


# ---------------------------------------------------------------- lager + Bland
def _key(user_id: int) -> str:
    return f"phone:{user_id}"


async def settings(db, user_id: int) -> dict:
    from app.services import connect as C
    return (await C._read(db, _key(user_id))) or {}


async def save_settings(db, user_id: int, data: dict) -> dict:
    from app.services import connect as C
    cur = await settings(db, user_id)
    cur.update({k: v for k, v in data.items() if k in ("from_number", "call_voice", "call_voice_name", "calls")})
    await C._write(db, _key(user_id), cur)
    return cur


async def bland_token(db, user_id: int) -> str:
    from app.services import connect as C
    for c in await C.load(db, user_id):
        if c.get("kind") == "bland":
            return await C.fresh_token(db, user_id, c)
    return ""


async def bland(token: str, method: str, path: str, **kw) -> dict:
    import httpx
    async with httpx.AsyncClient(timeout=httpx.Timeout(40.0, connect=8.0)) as cl:
        r = await cl.request(method, BLAND + path, headers={"authorization": token}, **kw)
    try:
        j = r.json()
    except ValueError:
        j = {"message": r.text[:300]}
    if r.status_code >= 400 or (isinstance(j, dict) and j.get("status") == "error"):
        msg = (j.get("message") or j.get("error") or "") if isinstance(j, dict) else ""
        raise RuntimeError(f"Bland svarede {r.status_code}: {str(msg)[:200]}")
    return j
