"""ENGINE TWO – Universal Phone Bridge (iPhone + Android), no paid phone services.

PhoneBridge          → this module + routes /api/infra/phones (app) and /api/phone-bridge/* (the phone itself)
DeviceStatusMonitor / Universal Device Manager → phones are `Device` rows (platform "ios" / "android"); no second device table
DevicePairingManager → iOS: one-time token for the Shortcut · Android: ADB wireless-debugging pair + connect via the Mac
PhonePermissionManager → per-phone permission list in Device.settings["permissions"]; revocable at once
DeviceCommandRouter  → iOS: the Shortcut calls us (HTTPS webhook) · Android: DeviceAction to the Mac, which runs adb
PhoneEventManager    → notifications via the existing ntfy/Web Push + an inbox the Shortcut can poll

What iOS honestly can and cannot do: an app on iOS cannot be remote-controlled by another app (sandbox). JARVIS never
claims otherwise – iPhone actions are things the *Shortcut* does on the phone after the user ran it (or an iOS
Personal Automation the user created runs it). Unsupported requests return an honest `unsupported` error.
"""
from __future__ import annotations

import hashlib
import re
import secrets

from app.infra import runtime as R
from app.infra.registry import TaskContext, handler

PHONE_PLATFORMS = ("ios", "android")
TOKEN_PREFIX = "jph_"

PERMISSIONS = {
    "ios": {
        "ask": ("Spørg Jarvis fra genvejen", R.LOW, True),
        "share": ("Del tekst, links og filer til Jarvis", R.LOW, True),
        "notify": ("Modtag notifikationer", R.LOW, True),
        "workflows": ("Start godkendte rutiner", R.MEDIUM, False),
        "approvals": ("Se og godkende ventende handlinger", R.HIGH, False),
    },
    "android": {
        "info": ("Model, Android-version og batteri", R.LOW, True),
        "screenshot": ("Skærmbilleder", R.MEDIUM, False),
        "launch": ("Åbne apps", R.MEDIUM, False),
        "input": ("Trykke, stryge og skrive (fuld styring)", R.HIGH, False),
        "files": ("Hente og sende filer", R.MEDIUM, False),
        "notifications": ("Se titler på notifikationer", R.MEDIUM, False),
    },
}

# What each platform can do – shown in the dashboard so nobody expects magic.
CAPABILITIES = {
    "ios": {
        "supported": ["Spørg Jarvis og få svar (genvej, Siri: \"Hey Siri, Spørg Jarvis\")", "Del tekst/links/filer via Del-arket",
                      "Start godkendte rutiner", "Notifikationer (ntfy-appen eller Web Push til den installerede app)",
                      "Automatisering via iOS' egne Personlige automatiseringer"],
        "unsupported": ["Fjernstyring af andre apps eller skærmen (iOS' sandkasse tillader det ikke)",
                        "Læse SMS/notifikationer fra andre apps", "Starte uden at brugeren eller en iOS-automatisering kører genvejen"],
    },
    "android": {
        "supported": ["Find og par telefonen (Trådløs fejlretning)", "Status (model, batteri)", "Skærmbillede", "Åbn apps",
                      "Tryk/stryg/skriv (kræver dit ja hver gang)", "Hent/send filer (afgrænsede mapper)", "Notifikationstitler (valgfrit)"],
        "unsupported": ["Omgå skærmlås, PIN eller telefonens egen ADB-godkendelse", "Virke når Mac'en er slukket"],
    },
}

ANDROID_READ_OPS = {"info": "android_info", "screenshot": "android_screenshot", "notifications": "android_notifications", "pull": "android_pull"}
ANDROID_CONTROL_OPS = {"launch": "android_launch", "input": "android_input", "push": "android_push"}
OP_PERMISSION = {"info": "info", "screenshot": "screenshot", "notifications": "notifications", "pull": "files", "launch": "launch",
                 "input": "input", "push": "files"}


# ------------------------------------------------------------------ pure helpers
def new_token() -> str:
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def default_permissions(platform: str) -> list[str]:
    return sorted(k for k, (_, _, on) in PERMISSIONS[platform].items() if on)


def clean_permissions(platform: str, perms) -> list[str]:
    if platform not in PERMISSIONS:
        raise ValueError("Ukendt platform")
    if not isinstance(perms, list) or any(p not in PERMISSIONS[platform] for p in perms):
        raise ValueError("Ukendt tilladelse")
    return sorted(set(perms))


def has_permission(device_settings: dict | None, perm: str) -> bool:
    return perm in ((device_settings or {}).get("permissions") or [])


def host_port(raw: str) -> str:
    s = str(raw or "").strip()
    if not re.fullmatch(r"(\d{1,3}(?:\.\d{1,3}){3}|[A-Za-z0-9.\-]{1,63}):\d{2,5}", s):
        raise ValueError("Skriv adresse:port, fx 192.168.1.20:37099")
    return s


def phone_public(d, online: bool, pending: int = 0) -> dict:
    st = d.settings or {}
    return {"id": d.id, "name": d.name, "platform": d.platform, "status": d.status, "online": online,
            "last_seen_at": d.last_seen_at.isoformat() if d.last_seen_at else None, "permissions": st.get("permissions", []),
            "available_permissions": {k: {"label": v[0], "risk": R.RISK_NAME[v[1]]} for k, v in PERMISSIONS.get(d.platform, {}).items()},
            "capabilities": CAPABILITIES.get(d.platform, {}), "serial": st.get("serial", "") if d.platform == "android" else "",
            "bridge_id": st.get("bridge_id"), "pending_approvals": pending, "workflows": st.get("workflows", [])}


# ------------------------------------------------------------------ Android through the Mac (DeviceCommandRouter)
async def _phone_and_bridge(user_id: int, phone_id: int):
    from app.db.models import Device
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.services import devices as dv
    async with user_session(SessionLocal, user_id) as db:
        phone = await db.get(Device, int(phone_id))
        if not phone or phone.platform != "android" or phone.status != "active":
            raise R.PermanentError("Telefonen findes ikke eller er fjernet")
        bridge = await db.get(Device, int((phone.settings or {}).get("bridge_id") or 0))
        if not bridge or bridge.status != "active":
            raise R.PermanentError("Mac'en, som telefonen er forbundet til, er fjernet – forbind telefonen igen")
        if not dv.is_online(bridge.last_seen_at):
            raise R.TaskError("Mac'en er ikke online lige nu (Jarvis prøver igen)")       # transient → retry with backoff
        return phone, bridge


async def run_on_bridge(user_id: int, bridge, action: str, args: dict, timeout_s: float = 60.0) -> dict:
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.services import devices as dv
    if action not in (bridge.capabilities or []):
        raise R.Unsupported(f"'{bridge.name}' kan ikke Android endnu – opdatér Jarvis til Mac (version 1.5 eller nyere), så finder den telefoner af sig selv.")
    async with user_session(SessionLocal, user_id) as db:
        a = await dv.enqueue(db, bridge, action, args, requested_by="infra:phone")
        aid = a.id
    a = await dv.wait_for(user_id, aid, timeout_s=timeout_s)
    if a is None or a.status in ("queued", "running"):
        raise R.TaskError("Mac'en svarede ikke i tide")
    if a.status != "done":
        raise R.PermanentError(a.error or f"Handlingen endte som {a.status}")
    return dict(a.result or {})


def _v_android(ops: dict):
    def v(p: dict) -> dict:
        op = str(p.get("op", ""))
        if op not in ops:
            raise R.PermanentError(f"op skal være en af: {', '.join(ops)}")
        return {"phone_id": int(p.get("phone_id") or 0), "op": op, "args": {k: v for k, v in (p.get("args") or {}).items() if k != "serial"}}
    return v


async def _android(ctx: TaskContext, ops: dict) -> dict:
    phone, bridge = await _phone_and_bridge(ctx.user_id, ctx.payload["phone_id"])
    op = ctx.payload["op"]
    if not has_permission(phone.settings, OP_PERMISSION[op]):
        raise R.PermanentError(f"Tilladelsen '{OP_PERMISSION[op]}' er ikke givet til {phone.name}")
    args = {**ctx.payload["args"], "serial": (phone.settings or {}).get("serial", "")}
    res = await run_on_bridge(ctx.user_id, bridge, ops[op], args)
    if "image" in res:                     # keep screenshots on disk, not in the task row
        import base64

        from app.infra.paths import user_dir
        path = user_dir("phone", ctx.user_id, "screenshots") / f"task-{ctx.task_id}.png"
        path.write_bytes(base64.b64decode(res.pop("image")))
        res["path"] = str(path)
    if "data" in res:
        import base64

        from app.infra.paths import user_dir
        path = user_dir("phone", ctx.user_id, "files") / re.sub(r"[^A-Za-z0-9._-]", "_", res.get("name", "fil"))[:80]
        path.write_bytes(base64.b64decode(res.pop("data")))
        res["path"] = str(path)
    return {"phone": phone.name, "op": op, **res}


@handler("phone.android.read", worker="phone", risk=R.MEDIUM, description="Læs fra Android-telefon", validate=_v_android(ANDROID_READ_OPS),
         timeout_s=120, max_attempts=4)
async def android_read(ctx: TaskContext) -> dict:
    return await _android(ctx, ANDROID_READ_OPS)


@handler("phone.android.control", worker="phone", risk=R.HIGH, description="Styr Android-telefon", validate=_v_android(ANDROID_CONTROL_OPS),
         timeout_s=120, max_attempts=2)
async def android_control(ctx: TaskContext) -> dict:
    return await _android(ctx, ANDROID_CONTROL_OPS)


def _v_pair(p: dict) -> dict:
    code = str(p.get("code") or "").strip()
    if not re.fullmatch(r"\d{6}", code):
        raise R.PermanentError("Parringskoden er 6 cifre (vises på telefonen under 'Par enhed med parringskode')")
    return {"bridge_id": int(p.get("bridge_id") or 0), "pair": host_port(p.get("pair")), "connect": host_port(p.get("connect")),
            "code": code, "name": str(p.get("name") or "Android")[:60]}


@handler("phone.android.pair", worker="phone", risk=R.MEDIUM, description="Forbind en Android-telefon", validate=_v_pair,
         timeout_s=150, max_attempts=1)
async def android_pair(ctx: TaskContext) -> dict:
    """DevicePairingManager for Android: pair (once) → connect → register the phone as a Device."""
    from datetime import datetime, timezone

    from app.db.models import Device
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.services import devices as dv
    p = ctx.payload
    async with user_session(SessionLocal, ctx.user_id) as db:
        bridge = await db.get(Device, p["bridge_id"])
        if not bridge or bridge.status != "active" or bridge.platform in (*PHONE_PLATFORMS, "cloud"):
            raise R.PermanentError("Vælg den Mac, telefonen skal forbindes til")
        if not dv.is_online(bridge.last_seen_at):
            raise R.PermanentError("Mac'en er ikke online – start Jarvis til Mac og prøv igen")
    if not ctx.checkpoint.get("paired"):
        await run_on_bridge(ctx.user_id, bridge, "android_pair", {"host_port": p["pair"], "code": p["code"]})
        await ctx.save(paired=True)
    await run_on_bridge(ctx.user_id, bridge, "android_connect", {"host_port": p["connect"]})
    info = await run_on_bridge(ctx.user_id, bridge, "android_info", {"serial": p["connect"]})
    async with user_session(SessionLocal, ctx.user_id) as db:
        d = Device(name=(p["name"] if p["name"] != "Android" else info.get("model") or "Android")[:80], platform="android", status="active",
                   capabilities=[], last_seen_at=datetime.now(timezone.utc), version=str(info.get("android", ""))[:20],
                   settings={"serial": p["connect"], "bridge_id": bridge.id, "permissions": default_permissions("android")})
        db.add(d)
        await db.commit()
        return {"phone_id": d.id, "name": d.name, "model": info.get("model"), "android": info.get("android"), "battery": info.get("battery")}


# ------------------------------------------------------------------ automatic discovery + QR pairing (no addresses, no codes)
def new_pairing() -> dict:
    """Name + password for the phone's 'Pair device with QR code' scanner (Android Studio uses the same format)."""
    import string
    alphabet = string.ascii_lowercase + string.digits
    name = "jarvis-" + "".join(secrets.choice(alphabet) for _ in range(6))
    pw = "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(12))
    return {"name": name, "password": pw, "qr": f"WIFI:T:ADB;S:{name};P:{pw};;"}


async def android_bridges(user_id: int, *, online_only: bool = True) -> list:
    """Every computer of the user that can do Android (any Mac/PC/Pi with Jarvis' helper) – no choice needed."""
    from sqlalchemy import select

    from app.db.models import Device
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.services import devices as dv
    async with user_session(SessionLocal, user_id) as db:
        rows = (await db.scalars(select(Device).where(Device.status == "active", Device.platform.notin_((*PHONE_PLATFORMS, "cloud")))
                                 .order_by(Device.last_seen_at.desc().nulls_last()))).all()
    return [b for b in rows if "android_discover" in (b.capabilities or []) and (not online_only or dv.is_online(b.last_seen_at))]


async def register_phone(user_id: int, bridge, found: dict, *, explicit: bool = False) -> tuple[int, bool]:
    """Create (or refresh) the Device row for an approved phone. Returns (phone_id, created)."""
    from datetime import datetime, timezone

    from sqlalchemy import select

    from app.db.models import Device
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    now = datetime.now(timezone.utc)
    async with user_session(SessionLocal, user_id) as db:
        rows = (await db.scalars(select(Device).where(Device.platform == "android"))).all()
        matches = [x for x in rows if (x.settings or {}).get("serial") == found["id"]]
        d = next((x for x in matches if x.status == "active"), None) or (matches[0] if matches and not explicit else None)
        if d and d.status == "active":
            d.last_seen_at = now
            st = dict(d.settings or {})
            st["bridge_id"] = bridge.id                  # the phone may now be closer to another computer
            d.settings = st
            await db.commit()
            return d.id, False
        if d and d.status == "revoked":
            return d.id, False                           # removed by the user: never re-added behind their back
        name = (found.get("model") or "Android").strip()[:80] or "Android"
        d = Device(name=name, platform="android", status="active", capabilities=[], last_seen_at=now,
                   version=str(found.get("android") or "")[:20],
                   settings={"serial": found["id"], "bridge_id": bridge.id, "permissions": default_permissions("android"),
                             "transport": found.get("transport", "")})
        db.add(d)
        await db.commit()
        return d.id, True


@handler("phone.android.discover", worker="phone", risk=R.LOW, description="Find Android-telefoner", timeout_s=120, max_attempts=2)
async def android_discover(ctx: TaskContext) -> dict:
    """Ask every Android-capable computer what it sees. Approved phones are (re)connected and registered by themselves;
    new phones are listed so the app can show the QR code (Wi-Fi) or a one-tap approval (USB cable)."""
    bridges = await android_bridges(ctx.user_id)
    if not bridges:
        raise R.Unsupported("Ingen computer med Jarvis er online til at finde telefoner. Start Jarvis til Mac (version 1.5 eller nyere).")
    phones, added, errors = [], [], []
    for b in bridges:
        try:
            res = await run_on_bridge(ctx.user_id, b, "android_discover", {}, timeout_s=60)
        except R.TaskError as e:
            errors.append(f"{b.name}: {e}")
            continue
        for f in res.get("phones") or []:
            f = {**f, "bridge_id": b.id, "bridge": b.name}
            if f.get("approved"):
                pid, created = await register_phone(ctx.user_id, b, f)
                f["phone_id"] = pid
                if created:
                    added.append(f.get("model") or f["id"])
            phones.append(f)
    return {"phones": phones, "added": added, "errors": errors, "bridges": [b.name for b in bridges]}


def _v_qr(p: dict) -> dict:
    import re as _re
    name, pw = str(p.get("name") or ""), str(p.get("password") or "")
    if not _re.fullmatch(r"jarvis-[a-z0-9]{6}", name) or not _re.fullmatch(r"[A-Za-z0-9]{8,20}", pw):
        raise R.PermanentError("Ugyldig parringskode")
    return {"name": name, "password": pw, "bridge_id": int(p.get("bridge_id") or 0)}


@handler("phone.android.qr_pair", worker="phone", risk=R.MEDIUM, description="Forbind Android med QR-kode", validate=_v_qr,
         timeout_s=240, max_attempts=1)
async def android_qr_pair(ctx: TaskContext) -> dict:
    bridges = await android_bridges(ctx.user_id)
    if ctx.payload["bridge_id"]:
        bridges = [b for b in bridges if b.id == ctx.payload["bridge_id"]] or bridges
    if not bridges:
        raise R.Unsupported("Ingen computer med Jarvis er online. Start Jarvis til Mac (version 1.5 eller nyere), og prøv igen.")
    b = bridges[0]
    res = await run_on_bridge(ctx.user_id, b, "android_qr_pair", {"name": ctx.payload["name"], "password": ctx.payload["password"], "wait": 150},
                              timeout_s=200)
    pid, _ = await register_phone(ctx.user_id, b, {**res, "transport": "wifi"}, explicit=True)
    return {"phone_id": pid, "name": res.get("model") or "Android", "android": res.get("android"), "bridge": b.name}


@handler("phone.android.adopt", worker="phone", risk=R.MEDIUM, description="Godkend Android i USB-kabel", timeout_s=90, max_attempts=1)
async def android_adopt(ctx: TaskContext) -> dict:
    bid, sid = int(ctx.payload.get("bridge_id") or 0), str(ctx.payload.get("id") or "")
    b = next((x for x in await android_bridges(ctx.user_id) if x.id == bid), None)
    if not b:
        raise R.PermanentError("Computeren med telefonen er ikke online")
    res = await run_on_bridge(ctx.user_id, b, "android_adopt", {"id": sid})
    pid, _ = await register_phone(ctx.user_id, b, res, explicit=True)
    return {"phone_id": pid, "name": res.get("model") or "Android", "bridge": b.name}


@handler("phone.notify", worker="phone", risk=R.LOW, description="Send en notifikation til telefonen",
         services=("ntfy",), timeout_s=30, max_attempts=4)
async def notify_phone(ctx: TaskContext) -> dict:
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.services.notify import notify
    title, body = str(ctx.payload.get("title", "Jarvis"))[:120], str(ctx.payload.get("body", ""))[:1000]
    async with user_session(SessionLocal, ctx.user_id) as db:
        sent = await notify(db, title, body, level="info", link="#infrastruktur")
    if not any(v is True for k, v in sent.items() if k != "dashboard"):
        return {"sent": sent, "note": "Kun vist i appen: sæt NTFY_TOPIC eller slå notifikationer til i appen for at få dem på telefonen"}
    return {"sent": sent}
