"""Universal Device Manager: enhedsregister, tilladelsesniveauer og kommandoer til enheder på brugerens netværk.

Arkitektur (genbruger computerstyringen i devices.py):
  * En NETVÆRKSBRO er en parret `Device` (Mac, Raspberry Pi, Linux, Windows) med handlingen `net_scan`.
    Den forbinder sig selv udad til skyen (long-poll) – ingen åbne porte i routeren, ingen direkte adgang til LAN'et.
  * Broen søger på sit netværk og melder fundene (POST /api/device/network/sync eller som svar på `net_scan`).
    Skyen gemmer dem i `NetworkDevice` – identitet = (bro, stable_id), aldrig IP'en alene.
  * En kommando til en enhed er en `DeviceAction` med `network_device_id`, niveau, godkendelse, udløb og idempotensnøgle.

Tilladelsesniveauer:
  1 Søgning · 2 Læse status · 3 Almindelig styring · 4 Følsom (kræver din godkendelse hver gang) · 5 Kritisk (altid spærret).
Hver enhed har et loft (`permission_level`, 1–4). AI'en kan aldrig godkende noget selv.

Rene funktioner (testes uden database): clean_found, reconcile, level_for, default_permission, allowed, command_for.
"""
from __future__ import annotations

import ipaddress
import re
from datetime import datetime, timedelta, timezone

from app.services import devices as dv

LEVEL_NAMES = {1: "Søgning", 2: "Læse", 3: "Styre", 4: "Følsom", 5: "Kritisk"}
APPROVAL_TTL = timedelta(minutes=15)
IDEMPOTENCY_WINDOW = timedelta(hours=24)
MAX_DEVICES_PER_SYNC = 400
CATEGORIES = ("tv", "speaker", "appliance", "hub", "printer", "light", "computer", "smart", "other", "phone", "tablet", "camera",
              "router", "nas", "console", "plug", "thermostat", "sensor", "lock", "alarm", "cover")
CATEGORY_LABEL = {"tv": "TV", "speaker": "Højttaler/radio", "appliance": "Hvidevare", "hub": "Smarthjem-central", "printer": "Printer",
                  "light": "Lys", "computer": "Computer", "smart": "Smart enhed", "other": "Ukendt enhed", "phone": "Telefon",
                  "tablet": "Tablet", "camera": "Kamera", "router": "Router", "nas": "NAS/lager", "console": "Spillekonsol",
                  "plug": "Stikkontakt/kontakt", "thermostat": "Termostat", "sensor": "Sensor", "lock": "Lås", "alarm": "Alarm",
                  "cover": "Port/gardin"}
SENSITIVE_CATS = {"lock", "alarm", "camera", "router", "nas", "computer", "phone", "tablet"}
COMMAND_LABEL = {"on": "Tænd", "off": "Sluk", "play": "Afspil", "pause": "Pause", "stop": "Stop", "next": "Næste",
                 "previous": "Forrige", "volume": "Lydstyrke", "volume_up": "Lyd op", "volume_down": "Lyd ned", "mute": "Lydløs",
                 "unmute": "Lyd til", "key": "Knap", "set": "Indstil", "open": "Åbn", "close": "Luk", "snapshot": "Billede",
                 "status": "Status", "play_url": "Afspil adresse/radio", "mirror": "Del Mac-skærm"}


# ------------------------------------------------------------------ rene funktioner
def _s(v, n: int) -> str:
    return str(v or "").strip()[:n]


def _is_lan(ip: str) -> bool:
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return (a.is_private or a.is_link_local) and not a.is_loopback and not a.is_multicast and not a.is_unspecified


def is_random_mac(mac: str) -> bool:
    try:
        return bool(int(mac.split(":")[0], 16) & 0x02)
    except (ValueError, IndexError):
        return False


def clean_found(item: dict) -> dict | None:
    """Ét fund fra broen → felter til registret. Alt afkortes; adresser uden for hjemmenettet afvises."""
    if not isinstance(item, dict):
        return None
    sid = _s(item.get("stable_id"), 140)
    if not re.fullmatch(r"(udn|cast|mac|mdns|host|ip|ha|lg|hc|st|sonos):[^\s]{1,135}", sid):
        return None
    ip = _s(item.get("ip"), 45)
    if ip and not _is_lan(ip):
        return None
    if not ip and not sid.startswith(("ha:", "lg:", "hc:", "st:", "sonos:")):    # HA og producent-skyer har ingen IP
        return None
    mac = _s(item.get("mac"), 17).lower()
    if mac and not re.fullmatch(r"([0-9a-f]{2}:){5}[0-9a-f]{2}", mac):
        mac = ""
    cat = _s(item.get("kind") or item.get("category"), 20)
    lst = lambda k, n: [_s(x, 40) for x in (item.get(k) or []) if isinstance(x, str)][:n]  # noqa: E731
    try:
        conf = max(0.0, min(1.0, float(item.get("confidence") or 0)))
    except (TypeError, ValueError):
        conf = 0.0
    return {"stable_id": sid, "discovered_name": _s(item.get("name"), 80) or ip or sid, "ip": ip, "mac": mac,
            "hostname": _s(item.get("hostname"), 120), "manufacturer": _s(item.get("brand") or item.get("manufacturer"), 80),
            "model": _s(item.get("model"), 80), "category": cat if cat in CATEGORIES else "other", "os": _s(item.get("os"), 20),
            "protocols": lst("protocols", 20), "capabilities": lst("can", 30), "services": lst("services", 20),
            "state": _s(item.get("state"), 60), "confidence": round(conf, 2),
            "meta": {k: _s(item.get(k), 300) for k in ("how", "kind_label", "id") if item.get(k)}}


def reconcile(existing: list[dict], found: list[dict], full: bool = True) -> dict:
    """Sammenlign registret med en ny søgning. Ren funktion.

    `existing`: [{id, stable_id, mac, ip, online}] for én bro. `found`: rensede fund (clean_found).
    Matcher på stable_id; ellers på (ikke-tilfældig) MAC – så en enhed med ny IP eller bedre identitet ikke bliver en dublet.
    Returnerer {"create": [fund], "update": [(id, fund)], "offline": [id], "events": [{type, stable_id, …}]}."""
    by_sid = {e["stable_id"]: e for e in existing}
    by_mac = {e["mac"]: e for e in existing if e.get("mac") and not is_random_mac(e["mac"])}
    out = {"create": [], "update": [], "offline": [], "events": []}
    seen: set = set()
    uniq: dict = {}
    for f in found:
        uniq.setdefault(f["stable_id"], f)
    for f in uniq.values():
        e = by_sid.get(f["stable_id"])
        if e is None and f.get("mac") and not is_random_mac(f["mac"]):
            e = by_mac.get(f["mac"])
        if e is None and f["stable_id"].startswith("ip:"):
            e = next((x for x in existing if x.get("ip") == f["ip"] and x["stable_id"].startswith("ip:")), None)
        if e is None or e["id"] in seen:
            out["create"].append(f)
            out["events"].append({"type": "new", "stable_id": f["stable_id"], "name": f["discovered_name"]})
            continue
        seen.add(e["id"])
        out["update"].append((e["id"], f))
        if not e.get("online", True):
            out["events"].append({"type": "online", "id": e["id"], "name": f["discovered_name"]})
        if e.get("ip") and f.get("ip") and e["ip"] != f["ip"]:
            out["events"].append({"type": "ip_changed", "id": e["id"], "from": e["ip"], "to": f["ip"]})
    if full:
        for e in existing:
            if e["id"] not in seen and e.get("online", True):
                out["offline"].append(e["id"])
                out["events"].append({"type": "offline", "id": e["id"]})
    return out


def default_permission(category: str) -> int:
    """Hvor meget Jarvis må, før du selv har ændret det: læse på følsomme enheder, ellers almindelig styring."""
    return 2 if category in SENSITIVE_CATS else 3


def level_for(category: str, command: str) -> int:
    """Hvor følsom er handlingen (1–5)?"""
    if command == "scan":
        return 1
    if command == "status":
        return 2
    if category in ("lock", "alarm"):
        return 5                                          # låse op / slå alarm fra: aldrig
    if command in ("snapshot", "mirror") or category == "camera":
        return 4
    if category == "cover" and command in ("open", "close"):
        return 4                                          # garageporte kan være en sikkerhedsrisiko
    if category in ("computer", "router", "nas", "phone", "tablet") and command != "on":
        return 4
    if category == "appliance" and command in ("on", "set", "open"):
        return 4                                          # tænde/starte en ovn eller maskine på afstand: du godkender hver gang
    return 3


def is_cloud(bridge) -> bool:
    return (getattr(bridge, "platform", "") or "") == "cloud"


def cloud_provider(bridge) -> str:
    return str((getattr(bridge, "settings", None) or {}).get("cloud", ""))


def bridge_online(bridge) -> bool:
    """En bro derhjemme er online, når den har meldt sig inden for 90 sek. En skyforbindelse er altid "online",
    så længe den er aktiv – det er producentens sky, der svarer."""
    if is_cloud(bridge):
        return getattr(bridge, "status", "") == "active"
    return dv.is_online(getattr(bridge, "last_seen_at", None))


def allowed(capabilities: list, command: str) -> bool:
    can = set(capabilities or [])
    if command in can:
        return True
    if command in ("volume_up", "volume_down"):
        return bool(can & {"volume", "volume_step"})
    if command == "unmute":
        return "mute" in can
    return False


def command_for(nd: dict, command: str, value=None, url: str = "", radio: str = "") -> tuple[str, dict]:
    """Kommando på en enhed i registret → (handling, argumenter) til broen. Kaster ValueError med dansk besked."""
    command = str(command or "").strip().lower()
    if command not in COMMAND_LABEL:
        raise ValueError(f"Ukendt kommando. Brug: {', '.join(COMMAND_LABEL)}")
    if not allowed(nd.get("capabilities") or [], command):
        can = [COMMAND_LABEL.get(c, c) for c in nd.get("capabilities") or [] if c in COMMAND_LABEL]
        raise ValueError(f"{nd.get('name') or 'Enheden'} kan ikke “{COMMAND_LABEL[command]}”"
                         + (f". Den kan: {', '.join(can)}" if can else ". Den tilbyder ingen styring, Jarvis kan bruge"))
    dev = nd["stable_id"]
    if command == "mirror":
        return "net_mirror", dv.validate("net_mirror", {"device": dev})
    if command == "play_url":
        return "net_play", dv.validate("net_play", {"device": dev, **({"url": url} if url else {}), **({"radio": radio} if radio else {})})
    args = {"device": dev, "command": command}
    if value not in (None, ""):
        args["value"] = value
    return "net_control", dv.validate("net_control", args)


def display_name(nd) -> str:
    g = nd.get if isinstance(nd, dict) else (lambda k: getattr(nd, k, ""))
    return g("name") or g("discovered_name") or g("ip") or "Enhed"


def device_dict(nd, bridge_name: str = "") -> dict:
    return {"id": nd.id, "bridge_id": nd.bridge_id, "bridge": bridge_name, "stable_id": nd.stable_id, "name": display_name(nd),
            "custom_name": nd.name, "discovered_name": nd.discovered_name, "ip": nd.ip, "mac": nd.mac, "hostname": nd.hostname,
            "manufacturer": nd.manufacturer, "model": nd.model, "category": nd.category,
            "category_label": CATEGORY_LABEL.get(nd.category, "Enhed"), "os": nd.os, "protocols": nd.protocols or [],
            "capabilities": nd.capabilities or [], "services": nd.services or [], "state": nd.state, "confidence": nd.confidence,
            "online": nd.online, "permission_level": nd.permission_level, "hidden": nd.hidden,
            "controllable": any(c in COMMAND_LABEL and c != "status" for c in nd.capabilities or []),
            "how": (nd.meta or {}).get("how", ""), "first_seen_at": nd.first_seen_at, "last_seen_at": nd.last_seen_at}


def actions_for(nd: dict) -> list[dict]:
    """Det, enheden faktisk kan – med niveau og om din tilladelse dækker det (bruges af appen og AI'en)."""
    out = []
    caps = list(nd.get("capabilities") or [])
    extra = [c for c in ("volume_up", "volume_down") if "volume_step" in caps or "volume" in caps]
    for c in dict.fromkeys([x for x in caps if x in COMMAND_LABEL] + extra + (["unmute"] if "mute" in caps else [])):
        lvl = level_for(nd.get("category", "other"), c)
        out.append({"command": c, "label": COMMAND_LABEL[c], "level": lvl, "needs_approval": lvl == 4,
                    "blocked": lvl >= 5, "permitted": lvl <= int(nd.get("permission_level") or 0) and lvl < 5})
    return out


# ------------------------------------------------------------------ database
def _now() -> datetime:
    return datetime.now(timezone.utc)


async def sync_registry(db, bridge, items: list, *, full: bool = True, network: dict | None = None, error: str = "") -> dict:
    """Læg en søgning fra broen ind i registret. Kører med brugerens session (tenant)."""
    from sqlalchemy import select

    from app.db.models import NetworkDevice
    found = [x for x in (clean_found(i) for i in (items or [])[:MAX_DEVICES_PER_SYNC]) if x]
    rows = (await db.scalars(select(NetworkDevice).where(NetworkDevice.bridge_id == bridge.id))).all()
    by_id = {r.id: r for r in rows}
    plan = reconcile([{"id": r.id, "stable_id": r.stable_id, "mac": r.mac, "ip": r.ip, "online": r.online} for r in rows],
                     found, full=full and not error)
    now = _now()
    for f in plan["create"]:
        db.add(NetworkDevice(bridge_id=bridge.id, permission_level=default_permission(f["category"]), online=True,
                             first_seen_at=now, last_seen_at=now, **f))
    for rid, f in plan["update"]:
        r = by_id[rid]
        for k, v in f.items():
            if k == "meta":
                r.meta = {**(r.meta or {}), **v}
            elif k == "category" and v == "other" and r.category != "other":
                continue                                    # en dårligere søgning overskriver ikke en god kategori
            elif v or k in ("capabilities", "state", "online"):
                setattr(r, k, v)
        r.online, r.last_seen_at = True, now
    for rid in plan["offline"]:
        by_id[rid].online = False
    bridge.last_scan_at = now
    bridge.last_scan_error = (error or "")[:300]
    if network is not None:
        bridge.network = {k: str(v)[:60] for k, v in (network or {}).items() if k in ("ip", "cidr")} | \
            ({"drivers": network["drivers"][:20]} if isinstance(network.get("drivers"), list) else
             {"drivers": (bridge.network or {}).get("drivers", [])})
    await db.commit()
    return {"found": len(found), "new": len(plan["create"]), "updated": len(plan["update"]), "offline": len(plan["offline"]),
            "events": plan["events"][:50]}


async def request_command(db, nd, bridge, command: str, *, value=None, url: str = "", radio: str = "", actor: str = "user",
                          idempotency_key: str = ""):
    """Opret en kommando efter alle tjek. Returnerer (DeviceAction, status) – status: queued / awaiting_approval / duplicate.
    Kaster PermissionError (spærret/over loftet) eller ValueError (ugyldig)."""
    from sqlalchemy import select

    from app.db.models import DeviceAction
    from app.services.audit import audit
    nd_d = {"name": display_name(nd), "stable_id": nd.stable_id, "capabilities": nd.capabilities or [], "category": nd.category}
    key = re.sub(r"[^A-Za-z0-9_.:-]", "", str(idempotency_key or ""))[:64]
    if key:
        old = await db.scalar(select(DeviceAction).where(DeviceAction.idempotency_key == key,
                                                         DeviceAction.created_at > _now() - IDEMPOTENCY_WINDOW))
        if old is not None:
            return old, "duplicate"
    level = level_for(nd.category, str(command or "").lower())
    target = f"{display_name(nd)} · {COMMAND_LABEL.get(command, command)}"
    if level >= 5:
        await audit(db, actor, "network.command", target, "blocked", {"level": level})
        raise PermissionError("Det gør Jarvis aldrig: låse op og slå alarmer fra klarer du selv i låsens eller alarmens egen app")
    if level > int(nd.permission_level or 0):
        await audit(db, actor, "network.command", target, "denied", {"level": level, "permission": nd.permission_level})
        raise PermissionError(f"{display_name(nd)} har tilladelse til niveau {nd.permission_level} ({LEVEL_NAMES.get(nd.permission_level)}). "
                              f"“{COMMAND_LABEL.get(command, command)}” kræver niveau {level} ({LEVEL_NAMES[level]}) – "
                              "du kan hæve det under enhedens indstillinger i Enheder")
    action, args = command_for(nd_d, command, value, url, radio)
    if action not in (bridge.capabilities or []):
        raise ValueError(f"{bridge.name} kan ikke {action} endnu – opdatér broen (kør installationskommandoen igen)")
    status = "awaiting_approval" if level == 4 else "queued"
    # oprettes færdig i ét skridt, så broen aldrig kan nå at hente en følsom kommando før den er godkendt
    a = DeviceAction(device_id=bridge.id, action=action, args=args, risk=dv.ACTIONS[action].risk, requested_by=actor[:40],
                     status="awaiting" if level == 4 else "queued", approval="pending" if level == 4 else "",
                     expires_at=_now() + APPROVAL_TTL if level == 4 else None, network_device_id=nd.id, level=level,
                     idempotency_key=key)
    db.add(a)
    await db.commit()
    await audit(db, actor, "network.command", target, status, {"level": level, "action": action, "id": a.id})
    if status == "queued" and is_cloud(bridge):
        await run_cloud(db, a, nd, bridge)
    if status == "awaiting_approval":
        try:
            from app.services.notify import notify
            await notify(db, "Jarvis beder om godkendelse", f"{target} (følsom handling)", level="warning", link="/#enheder")
        except Exception:  # noqa: BLE001 – notifikation er en bonus
            pass
    return a, status


async def run_cloud(db, a, nd, bridge) -> None:
    """Udfør en kommando gennem producentens sky med det samme (der er ingen bro at sende den til)."""
    from app.services import device_cloud as DC
    args = a.args or {}
    cmd = "play_url" if a.action == "net_play" else str(args.get("command", ""))
    a.status, a.started_at = "running", _now()
    await db.commit()
    try:
        res = await DC.execute(db, nd.user_id, cloud_provider(bridge), nd.stable_id, cmd, args.get("value"))
        a.status, a.result = "done", {**res, "device": display_name(nd), "via": cloud_provider(bridge)}
        if res.get("state"):
            nd.state = str(res["state"])[:60]
        bridge.last_seen_at, bridge.last_scan_error = _now(), ""
    except DC.CloudError as e:
        a.status, a.error = "failed", str(e)[:3900]
    except Exception as e:  # noqa: BLE001 – en uventet fejl hos udbyderen skal vises, ikke vælte appen
        a.status, a.error = "failed", f"{type(e).__name__}: {e}"[:500]
    a.finished_at = _now()
    await db.commit()


async def refresh_cloud(db, bridge) -> dict:
    """Hent enhederne fra producentens sky og læg dem i registret."""
    from app.services import device_cloud as DC
    try:
        items = await DC.list_devices(db, bridge.user_id, cloud_provider(bridge))
    except DC.CloudError as e:
        bridge.last_scan_at, bridge.last_scan_error = _now(), str(e)[:300]
        await db.commit()
        raise
    bridge.last_seen_at = _now()
    return await sync_registry(db, bridge, items, full=True)


async def attach_cloud(db, user_id: int, provider: str, cred: dict) -> dict:
    """Gem nøglen, opret (eller genbrug) skybroen og hent enhederne. Bruges af appen og af den automatiske opsætning."""
    from sqlalchemy import select

    from app.db.models import Device
    from app.services import device_cloud as DC
    from app.services.audit import audit
    rows = (await db.scalars(select(Device).where(Device.status == "active", Device.platform == "cloud"))).all()
    b = next((x for x in rows if cloud_provider(x) == provider), None)
    if b is None:
        if len(rows) >= 8:
            raise DC.CloudError("Højst 8 skyforbindelser")
        b = Device(name=DC.PROVIDERS[provider]["label"], platform="cloud", status="active", capabilities=["net_scan", "net_control", "net_play"],
                   settings={"cloud": provider, "scan_minutes": 60}, version="sky", last_seen_at=_now())
        db.add(b)
        await db.commit()
    await DC.save_cred(db, user_id, provider, cred)
    res = await refresh_cloud(db, b)
    await audit(db, "user", "network.cloud.connect", provider, details={"found": res["found"]})
    return {"bridge_id": b.id, "name": b.name, **res}


def cloud_due(bridge, now=None) -> bool:
    """Skal skyforbindelsen hentes igen (efter dens interval, standard 60 min.; 0 = kun når du beder om det)?"""
    mins = int((getattr(bridge, "settings", None) or {}).get("scan_minutes", 60) or 0)
    last = getattr(bridge, "last_scan_at", None)
    return mins > 0 and (last is None or (now or _now()) - last >= timedelta(minutes=mins))


async def refresh_due_clouds(limit: int = 5) -> dict:
    """Til baggrundens hjerteslag: hent enhederne fra producenternes skyer, når deres interval er gået.
    Så opdager Jarvis nye apparater, og apparater der går offline, uden en computer derhjemme."""
    from sqlalchemy import select

    from app.db.models import Device
    from app.db.session import SessionLocal
    from app.db.tenant import system_session, user_session
    from app.services import device_cloud as DC
    async with system_session(SessionLocal) as s:
        rows = (await s.execute(select(Device.id, Device.user_id, Device.settings, Device.last_scan_at)
                                .where(Device.status == "active", Device.platform == "cloud"))).all()
    due = [r for r in rows if cloud_due(type("B", (), {"settings": r.settings, "last_scan_at": r.last_scan_at})())][:limit]
    out = {"due": len(due), "ok": 0, "failed": 0}
    for r in due:
        async with user_session(SessionLocal, r.user_id) as s:
            b = await s.get(Device, r.id)
            try:
                await refresh_cloud(s, b)
                out["ok"] += 1
            except (DC.CloudError, Exception):  # noqa: BLE001 – én fejlende udbyder må ikke stoppe hjerteslaget
                out["failed"] += 1
    return out


async def expire_approvals(db) -> int:
    from sqlalchemy import update

    from app.db.models import DeviceAction
    now = _now()
    r = await db.execute(update(DeviceAction).where(DeviceAction.status == "awaiting", DeviceAction.expires_at < now)
                         .values(status="expired", approval="rejected", error="Godkendelsen udløb", finished_at=now))
    await db.commit()
    return r.rowcount or 0


async def decide(db, a, approve: bool, actor: str = "user") -> None:
    """Godkend eller afvis en følsom kommando. Kun brugeren (via appen) kalder denne – aldrig AI'en."""
    from app.services.audit import audit
    if a.status != "awaiting" or a.approval != "pending":
        raise ValueError(f"Kommandoen er ikke til godkendelse (status: {a.status})")
    if a.expires_at and a.expires_at < _now():
        a.status, a.approval, a.error, a.finished_at = "expired", "rejected", "Godkendelsen udløb", _now()
        await db.commit()
        raise ValueError("Godkendelsen er udløbet – bed om handlingen igen")
    if approve:
        a.status, a.approval, a.created_at = "queued", "approved", _now()     # kø-tiden starter nu
    else:
        a.status, a.approval, a.error, a.finished_at = "cancelled", "rejected", "Afvist af dig", _now()
    await db.commit()
    await audit(db, actor, "network.approval", f"#{a.id} {dv.summarize(a.action, a.args or {})}",
                "approved" if approve else "rejected")
    if approve:
        from app.db.models import Device, NetworkDevice
        bridge = await db.get(Device, a.device_id)
        nd = await db.get(NetworkDevice, a.network_device_id) if a.network_device_id else None
        if bridge is not None and nd is not None and is_cloud(bridge):
            await run_cloud(db, a, nd, bridge)


def command_dict(a, nd=None) -> dict:
    out = dv.action_dict(a, with_image=False)
    out.update(level=a.level, level_name=LEVEL_NAMES.get(a.level, ""), approval=a.approval, expires_at=a.expires_at,
               network_device_id=a.network_device_id, device_name=display_name(nd) if nd is not None else "")
    return out
