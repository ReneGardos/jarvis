"""Enheder UDEN en computer derhjemme: styring gennem producenternes egne skyer (som Google Home og Alexa gør).

Wifi-apparater er i forvejen forbundet til producentens sky. Jarvis-serveren taler med den sky via de officielle API'er:
  * LG ThinQ Connect    – LG-hvidevarer (ovn, vaskemaskine, tørretumbler, opvasker, køleskab, aircondition …).
                          Personlig nøgle (PAT), du selv laver på connect-pat.lgthinq.com – ingen opsætning hos ejeren.
  * Home Connect        – Bosch, Siemens, Neff, Gaggenau, Constructa … Login med kode (device flow).
                          Ejeren registrerer Jarvis gratis én gang på developer.home-connect.com (homeconnect_client_id).
  * Samsung SmartThings – Samsung TV, Samsung-hvidevarer og alt andet i SmartThings. OAuth (smartthings_client_id/_secret)
                          eller en personlig nøgle (gælder kun 24 timer – Samsungs regel).
  * Sonos               – Sonos-højttalere. OAuth (sonos_client_id/_secret fra integration.sonos.com).

Hver forbindelse er en "skybro": en `Device` med platform "cloud" – samme register, tilladelser, godkendelser og log som
broerne derhjemme. Kommandoer udføres direkte af serveren (der er ingen bro at sende dem til).
Nøgler gemmes krypteret pr. bruger (Secret "devcloud:{bruger}:{udbyder}") og sendes aldrig til appen eller AI'en.

Rene funktioner (testes uden net): lg_*, hc_*, st_*, sonos_* og to_found.
"""
from __future__ import annotations

import base64
import re
import time
import uuid

PROVIDERS = {
    "lg": {"label": "LG ThinQ", "auth": "token", "owner_keys": [],
           "covers": "LG-hvidevarer: ovn, komfur, emhætte, vaskemaskine, tørretumbler, opvasker, køleskab, aircondition, luftrenser, robotstøvsuger",
           "how": "Log ind på connect-pat.lgthinq.com med din LG-konto (samme som i ThinQ-appen, ikke Google/Facebook-login), tryk ADD NEW TOKEN, "
                  "giv den et navn, sæt flueben i alle rettigheder og tryk CREATE TOKEN. Kopiér nøglen herind.",
           "url": "https://connect-pat.lgthinq.com"},
    "homeconnect": {"label": "Home Connect", "auth": "device", "owner_keys": ["homeconnect_client_id"],
                    "covers": "Bosch, Siemens, Neff, Gaggenau, Constructa, Balay: ovn, opvasker, vaskemaskine, tørretumbler, kaffemaskine, emhætte, køleskab",
                    "how": "Tryk Forbind, åbn linket og log ind med din Home Connect-konto (SingleKey ID). Indtast koden, Jarvis viser.",
                    "url": "https://developer.home-connect.com",
                    "setup": ["Opret en gratis konto på developer.home-connect.com med samme e-mail som din Home Connect-app (SingleKey ID).",
                              "Applications → Register Application: OAuth Flow = Device Flow, Home Connect User Account for Testing = din Home Connect-e-mail.",
                              "Kopiér Client ID herind (homeconnect_client_id)."]},
    "smartthings": {"label": "Samsung SmartThings", "auth": "oauth", "owner_keys": ["smartthings_client_id", "smartthings_client_secret"],
                    "covers": "Samsung TV, Samsung-hvidevarer og alt andet, du har i SmartThings-appen (lys, stik, sensorer …)",
                    "how": "Tryk Forbind og log ind med din Samsung-konto. (Uden ejerens opsætning: personlig nøgle fra "
                           "account.smartthings.com/tokens – Samsung lader den kun virke i 24 timer.)",
                    "url": "https://account.smartthings.com/tokens",
                    "setup": ["Installér SmartThings CLI og kør: smartthings apps:create → OAuth-In App.",
                              "Redirect URI = adressen nedenfor. Scopes: r:devices:*, x:devices:*, r:locations:*.",
                              "Kopiér OAuth Client Id og Client Secret herind."]},
    "sonos": {"label": "Sonos", "auth": "oauth", "owner_keys": ["sonos_client_id", "sonos_client_secret"],
              "covers": "Sonos-højttalere: afspil, pause, næste, lydstyrke, lydløs",
              "how": "Tryk Forbind og log ind med din Sonos-konto.", "url": "https://integration.sonos.com",
              "setup": ["Opret en konto på integration.sonos.com → New Control Integration → opret en API key.",
                        "Tilføj redirect-adressen nedenfor under API key → Redirect URIs.",
                        "Kopiér Key og Secret herind."]},
}
CLOUD_PREFIX = {"lg": "lg", "homeconnect": "hc", "smartthings": "st", "sonos": "sonos"}

LG_API_KEY = "v6GFvkweNo7DK7yD3ylIZ9w52aKBU0eJ7wLXkSR3"  # gitleaks:allow – offentlig konstant fra LG's SDK (thinqconnect/const.py)
LG_AMERICAS = {"US", "CA", "MX", "BR", "AR", "CL", "CO", "PE", "UY", "PY", "BO", "EC", "VE", "CR", "PA", "GT", "HN", "SV", "NI", "DO",
               "PR", "JM", "TT", "BS", "BB"}
LG_ASIA = {"KR", "JP", "CN", "HK", "TW", "SG", "MY", "TH", "VN", "PH", "ID", "IN", "AU", "NZ", "BD", "KH", "LA", "LK", "MM", "NP"}
HC_API = "https://api.home-connect.com"
HC_ACCEPT = "application/vnd.bsh.sdk.v1+json"
HC_SCOPES = "IdentifyAppliance Monitor Settings Control"
ST_API = "https://api.smartthings.com"
ST_SCOPES = "r:devices:* x:devices:* r:locations:*"
SONOS_AUTH = "https://api.sonos.com/login/v3/oauth"
SONOS_TOKEN = "https://api.sonos.com/login/v3/oauth/access"
SONOS_API = "https://api.ws.sonos.com/control/api/v1"


class CloudError(Exception):
    """Fejl, der vises ærligt i appen."""


def _s(v, n: int = 80) -> str:
    return str(v or "").strip()[:n]


def to_found(prefix: str, ext_id: str, name: str, category: str, caps: list, *, brand: str = "", model: str = "", state: str = "",
             protocol: str = "", how: str = "") -> dict:
    """Én enhed fra en sky → samme form som broens fund (netværk.clean_found)."""
    return {"stable_id": f"{prefix}:{_s(ext_id, 120)}", "name": _s(name) or _s(model) or "Enhed", "kind": category, "can": caps,
            "brand": brand, "model": _s(model), "protocols": [protocol or prefix, "cloud"], "state": _s(state, 60), "confidence": 0.95,
            **({"how": how} if how else {})}


# ------------------------------------------------------------------ LG ThinQ Connect
def lg_region(country: str) -> str:
    c = str(country or "").upper()
    return "aic" if c in LG_AMERICAS else "kic" if c in LG_ASIA else "eic"


def lg_headers(token: str, country: str, client_id: str) -> dict:
    return {"Authorization": f"Bearer {token}", "x-country": country.upper(), "x-client-id": client_id, "x-api-key": LG_API_KEY,
            "x-service-phase": "OP", "x-message-id": base64.urlsafe_b64encode(uuid.uuid4().bytes)[:-2].decode()}


LG_CATEGORY = {"AIR_CONDITIONER": "thermostat", "SYSTEM_BOILER": "thermostat", "WATER_HEATER": "thermostat", "AIR_PURIFIER": "smart",
               "AIR_PURIFIER_FAN": "smart", "HUMIDIFIER": "smart", "DEHUMIDIFIER": "smart", "CEILING_FAN": "smart", "VENTILATOR": "smart"}


def lg_category(device_type: str) -> str:
    t = str(device_type or "").upper().removeprefix("DEVICE_")
    return LG_CATEGORY.get(t, "appliance")


def _lg_props(profile: dict) -> tuple[dict, str]:
    prop = (profile or {}).get("property") or {}
    loc = ""
    if isinstance(prop, list):                     # ovne med flere ovnrum: første rum
        first = prop[0] if prop else {}
        loc = _s((first.get("location") or {}).get("locationName"), 30)
        prop = {k: v for k, v in first.items() if k != "location"}
    return (prop if isinstance(prop, dict) else {}), loc


def lg_controls(profile: dict) -> dict:
    """Profilen fortæller, hvad der kan skrives. → {"on": (ressource, nøgle, værdi), "off": …, "set": (ressource, nøgle, {min,max})}."""
    props, loc = _lg_props(profile)
    out: dict = {}
    for res, fields in props.items():
        if not isinstance(fields, dict):
            continue
        for key, p in fields.items():
            if not isinstance(p, dict) or "w" not in (p.get("mode") or []):
                continue
            w = (p.get("value") or {}).get("w")
            if p.get("type") == "enum" and isinstance(w, list):
                for on, off in (("POWER_ON", "POWER_OFF"), ("START", "STOP"), ("ON", "OFF")):
                    if on in w and "on" not in out:
                        out["on"] = (res, key, on)
                    if off in w and "off" not in out:
                        out["off"] = (res, key, off)
            elif p.get("type") == "range" and isinstance(w, dict) and "temperature" in (res + key).lower() and "set" not in out:
                out["set"] = (res, key, {"min": w.get("min"), "max": w.get("max")})
            elif p.get("type") == "boolean" and key.lower().endswith(("power", "operation")) and "on" not in out:
                out["on"], out["off"] = (res, key, True), (res, key, False)
    if loc:
        out["_location"] = loc
    return out


def lg_caps(profile: dict) -> list:
    return [c for c in ("on", "off", "set") if c in lg_controls(profile)] + ["status"]


def lg_payload(profile: dict, cmd: str, value=None) -> dict:
    c = lg_controls(profile)
    if cmd not in c:
        raise CloudError("Apparatet tillader ikke det via LG's sky")
    res, key, v = c[cmd]
    if cmd == "set":
        try:
            t = float(str(value).replace(",", "."))
        except (TypeError, ValueError):
            raise CloudError("Angiv en temperatur") from None
        lo, hi = v.get("min"), v.get("max")
        if (lo is not None and t < lo) or (hi is not None and t > hi):
            raise CloudError(f"Temperaturen skal være mellem {lo} og {hi}")
        v = int(t) if t.is_integer() else t
    out = {res: {key: v}}
    if c.get("_location"):
        out["location"] = {"locationName": c["_location"]}
    return out


def lg_state_text(state) -> str:
    """Kort tilstand (fx "RUNNING · 180 °C") ud fra LG's state-svar."""
    s = state[0] if isinstance(state, list) and state else state
    if not isinstance(s, dict):
        return ""
    bits = []
    for res in ("runState", "operation", "temperature", "timer"):
        r = s.get(res)
        if isinstance(r, dict):
            for k, v in r.items():
                if k.lower().endswith(("state", "mode")) and isinstance(v, str):
                    bits.append(v)
                elif "temperature" in k.lower() and isinstance(v, (int, float)):
                    bits.append(f"{v} °{r.get('unit', 'C')[:1]}")
    return " · ".join(dict.fromkeys(bits))[:60]


def lg_found(devices: list, profiles: dict) -> list:
    out = []
    for d in devices or []:
        did = _s(d.get("deviceId"), 120)
        info = d.get("deviceInfo") or {}
        if not did:
            continue
        prof = profiles.get(did) or {}
        out.append(to_found("lg", did, info.get("alias") or info.get("modelName"), lg_category(info.get("deviceType")),
                            lg_caps(prof), brand="LG", model=info.get("modelName") or info.get("deviceType", ""), protocol="lgthinq",
                            how="Styres gennem LG's sky. Fjernstart skal være slået til på selve apparatet."))
    return out


# ------------------------------------------------------------------ Home Connect
HC_OVENISH = {"Oven", "CoffeeMaker", "CookProcessor", "WarmingDrawer", "Microwave"}


def hc_found(appliances: list) -> list:
    out = []
    for a in appliances or []:
        ha = _s(a.get("haId"), 120)
        if not ha:
            continue
        typ = _s(a.get("type"), 40)
        caps = ["on", "off", "status"] + (["set", "stop"] if typ == "Oven" else ["stop"] if typ in ("Dishwasher", "Washer", "Dryer", "WasherDryer") else [])
        out.append(to_found("hc", ha, a.get("name") or typ, "appliance", caps if a.get("connected", True) else ["status"],
                            brand=_s(a.get("brand"), 40).title(), model=f"{typ} {a.get('enumber', '')}".strip(), protocol="homeconnect",
                            state="forbundet" if a.get("connected", True) else "ikke forbundet",
                            how="Styres gennem Home Connect. Fjernstart skal være slået til på selve apparatet."))
    return out


def hc_request(ha: str, typ: str, cmd: str, value=None) -> tuple[str, str, dict | None]:
    """Kommando → (metode, sti, krop) mod Home Connect."""
    base = f"/api/homeappliances/{ha}"
    if cmd == "status":
        return "GET", base + "/status", None
    if cmd in ("on", "off"):
        val = "BSH.Common.EnumType.PowerState.On" if cmd == "on" else (
            "BSH.Common.EnumType.PowerState.Standby" if typ in HC_OVENISH else "BSH.Common.EnumType.PowerState.Off")
        return "PUT", base + "/settings/BSH.Common.Setting.PowerState", {"data": {"key": "BSH.Common.Setting.PowerState", "value": val}}
    if cmd == "stop":
        return "DELETE", base + "/programs/active", None
    if cmd == "set" and typ == "Oven":
        try:
            t = int(float(str(value).replace(",", ".")))
        except (TypeError, ValueError):
            raise CloudError("Angiv en temperatur") from None
        if not 30 <= t <= 275:
            raise CloudError("Ovnens temperatur skal være mellem 30 og 275 °C")
        return "PUT", base + "/programs/active", {"data": {"key": "Cooking.Oven.Program.HeatingMode.HotAir",
                                                           "options": [{"key": "Cooking.Oven.Option.SetpointTemperature", "value": t, "unit": "°C"}]}}
    raise CloudError("Apparatet tillader ikke det via Home Connect")


def hc_status_text(items: list) -> str:
    m = {str(i.get("key", "")).rsplit(".", 1)[-1]: str(i.get("value", "")).rsplit(".", 1)[-1] for i in items or [] if isinstance(i, dict)}
    bits = [m.get("OperationState"), m.get("DoorState") and f"dør {m['DoorState'].lower()}",
            m.get("RemoteControlStartAllowed") == "True" and "fjernstart tilladt"]
    return " · ".join(b for b in bits if b)[:60]


# ------------------------------------------------------------------ SmartThings
ST_CMD = {"on": ("switch", "on", None), "off": ("switch", "off", None), "volume_up": ("audioVolume", "volumeUp", None),
          "volume_down": ("audioVolume", "volumeDown", None), "mute": ("audioMute", "mute", None), "unmute": ("audioMute", "unmute", None),
          "play": ("mediaPlayback", "play", None), "pause": ("mediaPlayback", "pause", None), "stop": ("mediaPlayback", "stop", None),
          "next": ("mediaTrackControl", "nextTrack", None), "previous": ("mediaTrackControl", "previousTrack", None)}


def st_caps_of(device: dict) -> set:
    comps = device.get("components") or []
    main = next((c for c in comps if c.get("id") == "main"), comps[0] if comps else {})
    return {str(c.get("id")) for c in main.get("capabilities") or [] if c.get("id")}


def st_category(device: dict, caps: set) -> str:
    t = " ".join(str(x) for x in ((device.get("ocf") or {}).get("deviceType"), device.get("deviceTypeName"), device.get("name"))).lower()
    if "tv" in t or "tvChannel" in caps:
        return "tv"
    if "lock" in caps:
        return "lock"
    if caps & {"securitySystem"}:
        return "alarm"
    if caps & {"ovenOperatingState", "washerOperatingState", "dryerOperatingState", "dishwasherOperatingState", "refrigeration",
               "robotCleanerMovement"} or re.search(r"oven|washer|dryer|dishwasher|refrigerator|fridge", t):
        return "appliance"
    if caps & {"thermostatHeatingSetpoint", "thermostatCoolingSetpoint", "airConditionerMode"}:
        return "thermostat"
    if caps & {"videoStream", "imageCapture"}:
        return "camera"
    if "mediaPlayback" in caps and "audioVolume" in caps:
        return "speaker"
    if caps & {"switchLevel", "colorControl", "colorTemperature"}:
        return "light"
    if "windowShade" in caps or "doorControl" in caps:
        return "cover"
    if "switch" in caps:
        return "plug"
    if caps & {"motionSensor", "contactSensor", "temperatureMeasurement", "waterSensor", "smokeDetector"}:
        return "sensor"
    return "smart"


def st_device_caps(caps: set, category: str) -> list:
    if category in ("lock", "alarm", "camera"):
        return ["status"]                     # kun se – aldrig låse op/slå fra, og kameraer styres ikke herfra
    out = [k for k, (cap, _c, _a) in ST_CMD.items() if cap in caps]
    if "audioVolume" in caps:
        out.append("volume")
    if "switchLevel" in caps or caps & {"thermostatHeatingSetpoint", "thermostatCoolingSetpoint"}:
        out.append("set")
    return list(dict.fromkeys(out)) + ["status"]


def st_found(items: list) -> list:
    out = []
    for d in items or []:
        did = _s(d.get("deviceId"), 120)
        if not did:
            continue
        caps = st_caps_of(d)
        cat = st_category(d, caps)
        ocf = d.get("ocf") or {}
        out.append(to_found("st", did, d.get("label") or d.get("name"), cat, st_device_caps(caps, cat),
                            brand=_s(ocf.get("manufacturerName") or d.get("manufacturerName"), 40),
                            model=ocf.get("modelNumber") or d.get("deviceTypeName") or "", protocol="smartthings",
                            how="Styres gennem Samsung SmartThings."))
    return out


def st_commands(cmd: str, value, caps: set) -> list:
    if cmd in ST_CMD:
        cap, c, _ = ST_CMD[cmd]
        return [{"component": "main", "capability": cap, "command": c, "arguments": []}]
    if cmd == "volume":
        return [{"component": "main", "capability": "audioVolume", "command": "setVolume", "arguments": [max(0, min(100, int(float(value))))]}]
    if cmd == "set":
        v = float(str(value).replace(",", "."))
        if "switchLevel" in caps:
            return [{"component": "main", "capability": "switchLevel", "command": "setLevel", "arguments": [max(0, min(100, int(v)))]}]
        if "thermostatHeatingSetpoint" in caps:
            if not 5 <= v <= 30:
                raise CloudError("Temperaturen skal være mellem 5 og 30 °C")
            return [{"component": "main", "capability": "thermostatHeatingSetpoint", "command": "setHeatingSetpoint", "arguments": [v]}]
        if "thermostatCoolingSetpoint" in caps:
            if not 16 <= v <= 30:
                raise CloudError("Temperaturen skal være mellem 16 og 30 °C")
            return [{"component": "main", "capability": "thermostatCoolingSetpoint", "command": "setCoolingSetpoint", "arguments": [v]}]
    raise CloudError("Enheden tillader ikke det via SmartThings")


def st_status_text(status: dict) -> str:
    main = ((status or {}).get("components") or {}).get("main") or {}
    g = lambda cap, attr: ((main.get(cap) or {}).get(attr) or {}).get("value")  # noqa: E731
    bits = [g("switch", "switch"), g("audioVolume", "volume") is not None and f"lyd {g('audioVolume', 'volume')}",
            g("mediaPlayback", "playbackStatus"), g("lock", "lock"), g("temperatureMeasurement", "temperature") is not None
            and f"{g('temperatureMeasurement', 'temperature')} °C"]
    return " · ".join(str(b) for b in bits if b)[:60]


# ------------------------------------------------------------------ Sonos
SONOS_CAPS = ["play", "pause", "next", "previous", "volume", "volume_up", "volume_down", "mute", "unmute", "status"]


def sonos_found(households: list[dict]) -> list:
    """[{groups, players}] pr. husstand → én enhed pr. højttaler."""
    out = []
    for hh in households or []:
        state = {p: g.get("playbackState", "") for g in hh.get("groups") or [] for p in g.get("playerIds") or []}
        for p in hh.get("players") or []:
            pid = _s(p.get("id"), 120)
            if pid:
                out.append(to_found("sonos", pid, p.get("name"), "speaker", list(SONOS_CAPS), brand="Sonos", model="Sonos",
                                    state=str(state.get(pid, "")).replace("PLAYBACK_STATE_", "").lower(), protocol="sonos",
                                    how="Styres gennem Sonos' sky."))
    return out


def sonos_group_of(households: list[dict], player_id: str) -> str:
    for hh in households or []:
        for g in hh.get("groups") or []:
            if player_id in (g.get("playerIds") or []):
                return g["id"]
    raise CloudError("Højttaleren er ikke i en gruppe lige nu – er den tændt?")


def sonos_request(group: str, cmd: str, value=None) -> tuple[str, str, dict | None]:
    p = f"/groups/{group}"
    simple = {"play": "/playback/play", "pause": "/playback/pause", "next": "/playback/skipToNextTrack",
              "previous": "/playback/skipToPreviousTrack", "status": "/playback"}
    if cmd in simple:
        return ("GET" if cmd == "status" else "POST"), p + simple[cmd], None if cmd == "status" else {}
    if cmd == "volume":
        return "POST", p + "/groupVolume", {"volume": max(0, min(100, int(float(value))))}
    if cmd in ("volume_up", "volume_down"):
        return "POST", p + "/groupVolume/relative", {"volumeDelta": 5 if cmd == "volume_up" else -5}
    if cmd in ("mute", "unmute"):
        return "POST", p + "/groupVolume/mute", {"muted": cmd == "mute"}
    raise CloudError("Sonos tillader ikke det")


# ------------------------------------------------------------------ lager
def _key(user_id: int, provider: str) -> str:
    return f"devcloud:{user_id}:{provider}"


async def load_cred(db, user_id: int, provider: str) -> dict:
    from app.services import connect as C
    return (await C._read(db, _key(user_id, provider))) or {}


async def save_cred(db, user_id: int, provider: str, cred: dict | None) -> None:
    from app.services import connect as C
    await C._write(db, _key(user_id, provider), cred)


async def _http():
    import httpx
    return httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=8.0), follow_redirects=False)


async def owner_keys(db, provider: str) -> dict:
    from app.services.appbuilder import secret
    return {k: await secret(db, k) for k in PROVIDERS[provider]["owner_keys"]}


async def ready(db) -> dict:
    """Hvilke udbydere kan bruges nu (ejerens nøgler lagt ind, eller ingen behov)?"""
    out = {}
    for p, meta in PROVIDERS.items():
        keys = await owner_keys(db, p)
        out[p] = all(keys.values()) if meta["owner_keys"] else True
    return out


# ------------------------------------------------------------------ tokens
async def _refresh(db, user_id: int, provider: str, cred: dict) -> dict:
    """Forny et OAuth-token, hvis det er ved at udløbe. Personlige nøgler (LG, SmartThings-PAT) fornyes ikke."""
    if not cred.get("refresh_token") or cred.get("expires_at", 1e18) - time.time() > 120:
        return cred
    keys = await owner_keys(db, provider)
    async with await _http() as c:
        if provider == "homeconnect":
            data = {"grant_type": "refresh_token", "refresh_token": cred["refresh_token"], "client_id": keys["homeconnect_client_id"]}
            r = await c.post(HC_API + "/security/oauth/token", data=data)
        elif provider == "smartthings":
            r = await c.post(ST_API + "/oauth/token", data={"grant_type": "refresh_token", "refresh_token": cred["refresh_token"],
                                                             "client_id": keys["smartthings_client_id"]},
                             auth=(keys["smartthings_client_id"], keys["smartthings_client_secret"]))
        elif provider == "sonos":
            r = await c.post(SONOS_TOKEN, data={"grant_type": "refresh_token", "refresh_token": cred["refresh_token"]},
                             auth=(keys["sonos_client_id"], keys["sonos_client_secret"]))
        else:
            return cred
    if r.status_code >= 400:
        raise CloudError(f"{PROVIDERS[provider]['label']}: login er udløbet – forbind igen under Enheder → Broer")
    j = r.json()
    cred = {**cred, "access_token": j["access_token"], "refresh_token": j.get("refresh_token", cred["refresh_token"]),
            "expires_at": time.time() + float(j.get("expires_in") or 3600)}
    await save_cred(db, user_id, provider, cred)
    return cred


def token_cred(j: dict) -> dict:
    return {"access_token": j["access_token"], "refresh_token": j.get("refresh_token", ""),
            "expires_at": time.time() + float(j.get("expires_in") or 3600)}


async def _call(c, method: str, url: str, headers: dict, body=None, label: str = ""):
    try:
        r = await c.request(method, url, headers=headers, json=body if body is not None else None)
    except Exception as e:  # noqa: BLE001
        raise CloudError(f"{label}: kunne ikke nå tjenesten ({type(e).__name__})") from None
    if r.status_code == 401:
        raise CloudError(f"{label}: nøglen virker ikke længere – forbind igen under Enheder → Broer")
    if r.status_code >= 400:
        try:
            j = r.json()
            msg = (j.get("error") or {}).get("description") or (j.get("error") or {}).get("message") or j.get("message") or ""
        except Exception:  # noqa: BLE001
            msg = ""
        if r.status_code == 409 or "RemoteStart" in str(msg) or "remote" in str(msg).lower():
            raise CloudError(f"{label}: apparatet tillader ikke fjernstyring lige nu – slå fjernstart til på selve apparatet")
        raise CloudError(f"{label}: tjenesten svarede {r.status_code}{(' – ' + str(msg)[:160]) if msg else ''}")
    if r.status_code == 204 or not r.content:
        return {}
    try:
        return r.json()
    except ValueError:
        return {}


# ------------------------------------------------------------------ liste og styring
async def list_devices(db, user_id: int, provider: str) -> list:
    """Hent brugerens enheder fra producentens sky → fund til registret."""
    cred = await _refresh(db, user_id, provider, await load_cred(db, user_id, provider))
    if not cred.get("access_token"):
        raise CloudError(f"{PROVIDERS[provider]['label']} er ikke forbundet")
    label = PROVIDERS[provider]["label"]
    async with await _http() as c:
        if provider == "lg":
            base = f"https://api-{lg_region(cred['country'])}.lgthinq.com"
            h = lambda: lg_headers(cred["access_token"], cred["country"], cred["client_id"])  # noqa: E731
            devs = (await _call(c, "GET", base + "/devices", h(), label=label)).get("response") or []
            profiles = {}
            for d in devs[:40]:
                did = d.get("deviceId")
                try:
                    profiles[did] = (await _call(c, "GET", f"{base}/devices/{did}/profile", h(), label=label)).get("response") or {}
                except CloudError:
                    profiles[did] = {}
            cred["profiles"] = profiles                   # bruges ved styring (hvad må skrives)
            await save_cred(db, user_id, provider, cred)
            return lg_found(devs, profiles)
        if provider == "homeconnect":
            j = await _call(c, "GET", HC_API + "/api/homeappliances", {"Authorization": f"Bearer {cred['access_token']}", "Accept": HC_ACCEPT},
                            label=label)
            apps = (j.get("data") or {}).get("homeappliances") or []
            cred["types"] = {a.get("haId"): a.get("type") for a in apps}
            await save_cred(db, user_id, provider, cred)
            return hc_found(apps)
        if provider == "smartthings":
            j = await _call(c, "GET", ST_API + "/v1/devices", {"Authorization": f"Bearer {cred['access_token']}"}, label=label)
            items = (j.get("items") or [])[:200]
            cred["caps"] = {d.get("deviceId"): sorted(st_caps_of(d)) for d in items}
            await save_cred(db, user_id, provider, cred)
            return st_found(items)
        if provider == "sonos":
            return sonos_found(await _sonos_households(c, cred))
    raise CloudError("Ukendt udbyder")


async def _sonos_households(c, cred) -> list[dict]:
    h = {"Authorization": f"Bearer {cred['access_token']}"}
    hhs = (await _call(c, "GET", SONOS_API + "/households", h, label="Sonos")).get("households") or []
    out = []
    for hh in hhs[:5]:
        g = await _call(c, "GET", f"{SONOS_API}/households/{hh['id']}/groups", h, label="Sonos")
        out.append({"id": hh["id"], "groups": g.get("groups") or [], "players": g.get("players") or []})
    return out


async def execute(db, user_id: int, provider: str, stable_id: str, cmd: str, value=None) -> dict:
    """Udfør én kommando gennem producentens sky. Returnerer et resultat som broernes (done, state …)."""
    pref, _, ext = stable_id.partition(":")
    if CLOUD_PREFIX.get(provider) != pref or not ext:
        raise CloudError("Enheden hører ikke til denne forbindelse")
    cred = await _refresh(db, user_id, provider, await load_cred(db, user_id, provider))
    if not cred.get("access_token"):
        raise CloudError(f"{PROVIDERS[provider]['label']} er ikke forbundet")
    label = PROVIDERS[provider]["label"]
    async with await _http() as c:
        if provider == "lg":
            base = f"https://api-{lg_region(cred['country'])}.lgthinq.com/devices/{ext}"
            h = lg_headers(cred["access_token"], cred["country"], cred["client_id"])
            if cmd == "status":
                st = (await _call(c, "GET", base + "/state", h, label=label)).get("response")
                return {"done": "status", "state": lg_state_text(st)}
            payload = lg_payload((cred.get("profiles") or {}).get(ext) or {}, cmd, value)
            await _call(c, "POST", base + "/control", {**h, "x-conditional-control": "true"}, payload, label=label)
            return {"done": cmd}
        if provider == "homeconnect":
            typ = (cred.get("types") or {}).get(ext, "")
            method, path, body = hc_request(ext, typ, cmd, value)
            h = {"Authorization": f"Bearer {cred['access_token']}", "Accept": HC_ACCEPT, "Content-Type": HC_ACCEPT}
            j = await _call(c, method, HC_API + path, h, body, label=label)
            if cmd == "status":
                return {"done": "status", "state": hc_status_text((j.get("data") or {}).get("status") or [])}
            return {"done": cmd, **({"temperature": value} if cmd == "set" else {})}
        if provider == "smartthings":
            h = {"Authorization": f"Bearer {cred['access_token']}"}
            if cmd == "status":
                return {"done": "status", "state": st_status_text(await _call(c, "GET", f"{ST_API}/v1/devices/{ext}/status", h, label=label))}
            caps = set((cred.get("caps") or {}).get(ext) or [])
            await _call(c, "POST", f"{ST_API}/v1/devices/{ext}/commands", h, {"commands": st_commands(cmd, value, caps)}, label=label)
            return {"done": cmd, **({"volume": int(float(value))} if cmd == "volume" else {})}
        if provider == "sonos":
            group = sonos_group_of(await _sonos_households(c, cred), ext)
            method, path, body = sonos_request(group, cmd, value)
            j = await _call(c, method, SONOS_API + path, {"Authorization": f"Bearer {cred['access_token']}"}, body, label=label)
            if cmd == "status":
                return {"done": "status", "state": str(j.get("playbackState", "")).replace("PLAYBACK_STATE_", "").lower()}
            return {"done": cmd, **({"volume": int(float(value))} if cmd == "volume" else {})}
    raise CloudError("Ukendt udbyder")


# ------------------------------------------------------------------ forbind
async def verify_lg(token: str, country: str, client_id: str) -> int:
    async with await _http() as c:
        j = await _call(c, "GET", f"https://api-{lg_region(country)}.lgthinq.com/devices", lg_headers(token, country, client_id), label="LG ThinQ")
    return len(j.get("response") or [])


async def hc_start(db) -> dict:
    keys = await owner_keys(db, "homeconnect")
    if not keys.get("homeconnect_client_id"):
        raise CloudError("Home Connect er ikke slået til endnu: ejeren registrerer Jarvis gratis én gang på developer.home-connect.com "
                         "(OAuth Flow: Device Flow) og lægger Client ID ind som nøglen homeconnect_client_id")
    async with await _http() as c:
        r = await c.post(HC_API + "/security/oauth/device_authorization", data={"client_id": keys["homeconnect_client_id"], "scope": HC_SCOPES})
    if r.status_code >= 400:
        raise CloudError(f"Home Connect svarede {r.status_code}")
    return r.json()


async def hc_poll(db, device_code: str) -> dict | None:
    """None = brugeren er ikke færdig endnu."""
    keys = await owner_keys(db, "homeconnect")
    async with await _http() as c:
        r = await c.post(HC_API + "/security/oauth/token", data={"grant_type": "device_code", "device_code": device_code,
                                                                  "client_id": keys["homeconnect_client_id"]})
    if r.status_code == 400 and r.json().get("error") in ("authorization_pending", "slow_down"):
        return None
    if r.status_code >= 400:
        raise CloudError("Home Connect-login blev afvist eller er udløbet – prøv igen")
    return token_cred(r.json())


def oauth_url(provider: str, client_id: str, redirect: str, state: str) -> str:
    from urllib.parse import urlencode
    if provider == "smartthings":
        return ST_API + "/oauth/authorize?" + urlencode({"client_id": client_id, "response_type": "code", "redirect_uri": redirect,
                                                          "scope": ST_SCOPES, "state": state})
    if provider == "sonos":
        return SONOS_AUTH + "?" + urlencode({"client_id": client_id, "response_type": "code", "redirect_uri": redirect,
                                             "scope": "playback-control-all", "state": state})
    raise CloudError("Ukendt udbyder")


async def oauth_exchange(db, provider: str, code: str, redirect: str) -> dict:
    keys = await owner_keys(db, provider)
    async with await _http() as c:
        if provider == "smartthings":
            r = await c.post(ST_API + "/oauth/token", data={"grant_type": "authorization_code", "code": code, "redirect_uri": redirect,
                                                             "client_id": keys["smartthings_client_id"]},
                             auth=(keys["smartthings_client_id"], keys["smartthings_client_secret"]))
        else:
            r = await c.post(SONOS_TOKEN, data={"grant_type": "authorization_code", "code": code, "redirect_uri": redirect},
                             auth=(keys["sonos_client_id"], keys["sonos_client_secret"]))
    if r.status_code >= 400:
        raise CloudError(f"{PROVIDERS[provider]['label']}: login blev afvist ({r.status_code})")
    return token_cred(r.json())
