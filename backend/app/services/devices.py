"""Computerstyring: parring af computere, kø af handlinger og deres risikoniveau.

Sikkerhed i lag (som OpenDex/OpenClaw):
  1. Serveren: hver handling har et risikoniveau. Agenter skal have godkendelse over niveau 1 (policy-motoren).
  2. Computeren: hjælperen har sin egen liste over tilladte handlinger og mapper, og beder om lokal bekræftelse
     på farlige handlinger (shell), uanset hvad serveren siger.
  3. Alt logges som DeviceAction med resultat, så du kan se præcis hvad der er sket.
"""
from __future__ import annotations

import hashlib
import secrets
import string
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

PAIR_TTL = timedelta(minutes=10)
ONLINE_WINDOW = timedelta(seconds=90)
EXPIRE_AFTER = timedelta(minutes=3)        # handlinger som computeren ikke har hentet → udløbet
KEEP_DAYS = 7
MAX_RESULT_BYTES = 1_500_000


@dataclass(frozen=True)
class ActionSpec:
    risk: int            # 0 læs · 1 harmløs · 2 ændrer · 3 udadrettet/indtastning · 4 shell
    label: str
    args: tuple[str, ...]
    required: tuple[str, ...] = ()


ACTIONS: dict[str, ActionSpec] = {
    "look": ActionSpec(0, "Se skærmen (app, vinduer, tekst og skærmbillede)", ("ocr",)),
    "frontmost": ActionSpec(0, "Hvilken app er i front", ()),
    "list_apps": ActionSpec(0, "Liste over åbne apps", ()),
    "battery": ActionSpec(0, "Batteri og strøm", ()),
    "notify": ActionSpec(1, "Vis en notifikation", ("title", "text"), ("text",)),
    "say": ActionSpec(1, "Læs tekst højt", ("text",), ("text",)),
    "open_url": ActionSpec(1, "Åbn en hjemmeside", ("url",), ("url",)),
    "open_app": ActionSpec(1, "Åbn en app", ("name",), ("name",)),
    "volume": ActionSpec(1, "Skru op/ned for lyden (0–100)", ("level",), ("level",)),
    "media": ActionSpec(1, "Afspil/pause musik", ("command",), ("command",)),
    "clipboard_read": ActionSpec(2, "Læs udklipsholderen", ()),
    "clipboard_write": ActionSpec(2, "Læg tekst i udklipsholderen", ("text",), ("text",)),
    "list_dir": ActionSpec(2, "Vis filer i en tilladt mappe", ("path",)),
    "read_file": ActionSpec(2, "Læs en tekstfil i en tilladt mappe", ("path",), ("path",)),
    "type_text": ActionSpec(3, "Skriv tekst i den aktive app", ("text",), ("text",)),
    "hotkey": ActionSpec(3, "Tryk en tastekombination (fx cmd+s)", ("keys",), ("keys",)),
    "run_shortcut": ActionSpec(3, "Kør en genvej fra Genveje-appen", ("name", "input"), ("name",)),
    "generate_image": ActionSpec(2, "Lav et billede lokalt (ComfyUI)", ("prompt", "width", "height"), ("prompt",)),
    "ha_states": ActionSpec(0, "Se status i Home Assistant (lys, temperatur …)", ("filter",)),
    "ha_overview": ActionSpec(0, "Overblik over hjemmet: kameraer, alarm, låse, døre, TV, højttalere, lys … (alle mærker via Home Assistant)", ()),
    "ha_camera": ActionSpec(0, "Se et øjebliksbillede fra et kamera i Home Assistant", ("entity_id", "name")),
    "ha_service": ActionSpec(3, "Styr Home Assistant (fx tænd lyset i stuen)", ("domain", "service", "entity_id", "data"),
                             ("domain", "service")),
    "browser_task": ActionSpec(3, "Lad AI'en udføre en opgave i en browser på Mac'en (browser-use, bekræftes på Mac'en)",
                               ("task", "start_url", "allowed_domains"), ("task",)),
    "sms_read": ActionSpec(2, "Læs de seneste SMS/iMessages fra Beskeder", ("limit", "contact", "unread")),
    "sms_send": ActionSpec(3, "Send en SMS/iMessage via Beskeder (bekræftes på Mac'en, medmindre kontakten er godkendt)", ("to", "text"),
                           ("to", "text")),
    "eboks_list": ActionSpec(2, "Se nye e-Boks-breve fra e-Boks-mappen (Postboks/Net-Eboks)", ("days", "query")),
    "shell": ActionSpec(4, "Kør en terminalkommando (bekræftes også på computeren)", ("command",), ("command",)),
}

STATUSES = ("queued", "running", "done", "failed", "expired", "cancelled")


def validate(action: str, args: dict) -> dict:
    """Kun kendte handlinger og argumenter; strenge afkortes. Kaster ValueError med dansk besked."""
    spec = ACTIONS.get(action)
    if not spec:
        raise ValueError(f"Ukendt handling: {action}")
    if not isinstance(args, dict):
        raise ValueError("args skal være et objekt")
    clean = {}
    for k in spec.args:
        if k in args and args[k] is not None:
            v = args[k]
            clean[k] = v if isinstance(v, (int, float, bool)) else str(v)[:4000]
    missing = [k for k in spec.required if not str(clean.get(k, "")).strip()]
    if missing:
        raise ValueError(f"Mangler: {', '.join(missing)}")
    if action == "open_url" and not str(clean["url"]).lower().startswith(("http://", "https://")):
        raise ValueError("Kun http(s)-adresser kan åbnes")
    if action == "ha_service":
        import re as _re
        for k in ("domain", "service"):
            if not _re.fullmatch(r"[a-z_][a-z0-9_]{0,40}", str(clean[k])):
                raise ValueError(f"Ugyldig {k}")
        if clean["domain"] in ("shell_command", "hassio", "homeassistant", "recorder", "backup"):
            raise ValueError("Den slags handlinger i Home Assistant må Jarvis ikke køre")
        if (clean["domain"], clean["service"]) in (("alarm_control_panel", "alarm_disarm"), ("lock", "unlock"), ("lock", "open")):
            raise ValueError("Jarvis slår aldrig alarmen fra og låser aldrig op – gør det selv i alarmens eller låsens app")
    if action == "sms_send":
        import re as _re
        to = str(clean["to"]).replace(" ", "")
        if not (_re.fullmatch(r"\+?\d{8,15}", to) or _re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", to, _re.I)):
            raise ValueError("SMS: modtageren skal være et telefonnummer (eller en iMessage-mail)")
        clean["to"], clean["text"] = to, str(clean["text"])[:1000]
    if action == "volume":
        clean["level"] = max(0, min(100, int(float(clean["level"]))))
    if action == "media" and clean["command"] not in ("play", "pause", "playpause", "next", "previous"):
        raise ValueError("media: play, pause, playpause, next eller previous")
    return clean


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def new_pair_code() -> str:
    """8 tegn uden forvekslelige tegn (0/O, 1/I/L)."""
    alphabet = "".join(c for c in string.ascii_uppercase + string.digits if c not in "0O1IL")
    return "".join(secrets.choice(alphabet) for _ in range(8))


def normalize_code(code: str) -> str:
    return "".join(c for c in str(code).upper() if c.isalnum())


def new_token() -> str:
    return "jdv_" + secrets.token_urlsafe(32)


def is_online(last_seen: datetime | None, now: datetime | None = None) -> bool:
    if not last_seen:
        return False
    now = now or datetime.now(timezone.utc)
    return now - last_seen <= ONLINE_WINDOW


def summarize(action: str, args: dict) -> str:
    spec = ACTIONS.get(action)
    detail = args.get("text") or args.get("url") or args.get("name") or args.get("command") or args.get("keys") \
        or args.get("path") or args.get("prompt") or ""
    return f"{spec.label if spec else action}{': ' + str(detail)[:120] if detail else ''}"


def trim_result(result: dict | None) -> dict:
    """Store resultater (skærmbilleder) beskæres, så databasen ikke vokser ukontrolleret."""
    import json
    r = dict(result or {})
    if len(json.dumps(r, default=str)) > MAX_RESULT_BYTES:
        r.pop("image", None)
        r["note"] = "Billedet var for stort til at gemme"
    return r


# ---------------------------------------------------------------- database
async def online_device(db):
    """Brugerens senest sete aktive computer (eller None)."""
    from sqlalchemy import select

    from app.db.models import Device
    d = await db.scalar(select(Device).where(Device.status == "active").order_by(Device.last_seen_at.desc().nulls_last()).limit(1))
    return d


async def enqueue(db, device, action: str, args: dict, requested_by: str = "user"):
    from app.db.models import DeviceAction
    clean = validate(action, args)
    a = DeviceAction(device_id=device.id, action=action, args=clean, risk=ACTIONS[action].risk, status="queued",
                     requested_by=requested_by[:40])
    db.add(a)
    await db.commit()
    return a


async def wait_for(user_id: int, action_id: int, timeout_s: float = 20.0):
    """Venter på at computeren melder resultat. Hver runde ny session, så vi ser andre processers ændringer."""
    import asyncio
    import time

    from app.db.models import DeviceAction
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    end = time.monotonic() + timeout_s
    while True:
        async with user_session(SessionLocal, user_id) as s:
            a = await s.get(DeviceAction, action_id)
            if a is None or a.status in ("done", "failed", "expired", "cancelled"):
                return a
        if time.monotonic() >= end:
            return a
        await asyncio.sleep(0.8)


def action_dict(a, with_image: bool = True) -> dict:
    res = dict(a.result or {})
    if not with_image and "image" in res:
        res["image"] = None
        res["has_image"] = True
    return {"id": a.id, "device_id": a.device_id, "action": a.action, "args": a.args, "risk": a.risk,
            "status": a.status, "requested_by": a.requested_by, "result": res, "error": a.error,
            "summary": summarize(a.action, a.args or {}), "created_at": a.created_at, "finished_at": a.finished_at}
