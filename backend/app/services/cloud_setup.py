"""Jarvis sætter selv producenternes skyer op – på brugerens Mac (autopiloten) ELLER på skycomputeren (Chrome i skyen,
så ingen computer derhjemme behøver være tændt; se services/cloudpc.py).

Autopiloten åbner producentens side i brugerens egen browser (hvor han typisk allerede er logget ind), laver nøglen,
registrerer appen eller trykker "Godkend", og melder resultatet tilbage. Serveren tager værdien, forbinder og sletter
den igen fra loggen. Det eneste, brugeren selv skal, er at logge ind, hvis siden beder om det: autopiloten skriver
ALDRIG adgangskoder og godkender aldrig MitID/2-trins-login (det er dens faste regel).

Forløb (kind):
  lg_token      LG ThinQ: lav en personlig nøgle → forbind
  st_pat        SmartThings: lav en personlig nøgle (24 t) → forbind
  hc_app        Home Connect (ejer): registrér Jarvis → gem homeconnect_client_id → kæd hc_approve på
  hc_approve    Home Connect: godkend Jarvis (device flow) → hent token → forbind
  sonos_app     Sonos (ejer): opret integration + nøgle → gem sonos_client_id/_secret → kæd oauth_approve på
  oauth_approve SmartThings/Sonos: tryk Tillad på login-siden → serverens callback forbinder

Skycomputeren: samme opgaver, men brugeren logger selv ind i live-visningen (skærmen i appen), når Jarvis beder om det,
og trykker Fortsæt. Skycomputeren skriver heller aldrig i adgangskodefelter (cloudpc.assess).

Rene funktioner (testes): goal_for, parse, scrub, pick_via.
"""
from __future__ import annotations

import re
import uuid

LOGIN = ("Er du ikke logget ind, så brug tell med teksten 'Log ind på {site} i browseren på din Mac – Jarvis venter og gør resten' "
         "og vent derefter (wait 5 sek. ad gangen, højst 36 gange), indtil du er logget ind. Skriv ALDRIG adgangskoder, og godkend "
         "ALDRIG selv et login. ")
SKY_LOGIN = ("Er du ikke logget ind, så stop med ask og spoergsmaal 'Log ind på {site} på skærmen (tryk Åbn skærmen), og tryk "
             "Fortsæt, når du er inde'. Skriv ALDRIG adgangskoder, og godkend ALDRIG selv et login. ")
OUT_KEY = "Svar med done, hvor result er præcis én linje: NØGLE: <nøglens fulde værdi>"


def _sky(task: str, start: str) -> str:
    """Mac-opgaven omskrevet til skycomputeren (andre værktøjer: ask i stedet for tell+wait, svar i stedet for result)."""
    t = re.sub(r"Er du ikke logget ind, så brug tell med teksten '(.*?)' og vent derefter \(.*?\), indtil du er logget ind\. "
               r"Skriv ALDRIG adgangskoder, og godkend ALDRIG selv et login\. ", "", task)
    site = re.search(r"Log ind på (.*?) i browseren på din Mac", task)
    t = re.sub(r"brug tell (?:med teksten )?'([^']*)'(?: og vent| , og vent)?", r"stop med ask og spoergsmaal '\1 – tryk Fortsæt bagefter'", t)
    t = t.replace("brug tell og bed brugeren skrive den i feltet, og vent", "stop med ask og bed brugeren skrive den i feltet på skærmen")
    t = t.replace("hvor result er", "hvor svar er")
    login = SKY_LOGIN.format(site=site.group(1) if site else "siden") if site else ""
    return f"Åbn først {start} med goto. " + login + t



def goal_for(kind: str, *, label: str = "", redirect: str = "", url: str = "", via: str = "mac") -> tuple[str, str]:
    """(opgave til autopiloten, start-adresse). via="sky" giver opgaven til skycomputeren."""
    task, start = _goal_mac(kind, label=label, redirect=redirect, url=url)
    return (_sky(task, start), start) if via == "sky" else (task, start)


def pick_via(want: str | None, *, mac_online: bool, sky_ready: bool) -> str | None:
    """Hvor skal Jarvis arbejde? Mac'en først (brugerens egen browser, ofte allerede logget ind), ellers skycomputeren."""
    if want == "mac":
        return "mac" if mac_online else None
    if want == "sky":
        return "sky" if sky_ready else None
    return "mac" if mac_online else "sky" if sky_ready else None


def _goal_mac(kind: str, *, label: str = "", redirect: str = "", url: str = "") -> tuple[str, str]:
    if kind == "lg_token":
        return ("Lav en personlig nøgle til LG ThinQ til Jarvis. " + LOGIN.format(site="LG ThinQ (connect-pat.lgthinq.com)") +
                "Tryk 'ADD NEW TOKEN' (eller 'Create New Token'). Skriv Jarvis i navnefeltet. Sæt flueben i ALLE rettigheder under "
                "'Scope Of Authority'. Tryk 'CREATE TOKEN'. Find nøglen 'Jarvis' på listen og vis dens værdi (klik på den eller på "
                "øje-/kopiér-ikonet). " + OUT_KEY, "https://connect-pat.lgthinq.com")
    if kind == "st_pat":
        return ("Lav en personlig nøgle til Samsung SmartThings til Jarvis. " + LOGIN.format(site="SmartThings (Samsung-konto)") +
                "Tryk 'Generate new token'. Navn: Jarvis. Sæt flueben i alle rettigheder under Devices og Locations. Tryk 'Generate token'. "
                "Læs den nye nøgle, der vises (den vises kun én gang). " + OUT_KEY, "https://account.smartthings.com/tokens")
    if kind == "hc_app":
        return ("Registrér Jarvis som app hos Home Connect. " + LOGIN.format(site="Home Connect Developer (developer.home-connect.com)") +
                "Har du ingen udviklerkonto, så brug tell 'Opret en gratis konto på developer.home-connect.com med din Home Connect-e-mail' og vent. "
                "Gå til Applications → Register Application. Udfyld: Application ID = Jarvis; OAuth Flow = Device Flow; "
                "Home Connect User Account for Testing = brugerens Home Connect-e-mail (kender du den ikke, så brug tell og bed brugeren "
                "skrive den i feltet, og vent). Lad de øvrige felter være. Tryk Save/Register. Åbn appen 'Jarvis' på listen og læs Client ID. "
                "Svar med done, hvor result er præcis én linje: CLIENT_ID: <værdien>", "https://developer.home-connect.com/applications")
    if kind == "sonos_app":
        return ("Registrér Jarvis hos Sonos. " + LOGIN.format(site="Sonos Integration Manager (integration.sonos.com)") +
                "Har du ingen konto, så brug tell 'Opret en gratis udviklerkonto på integration.sonos.com' og vent. "
                "Opret en ny Control Integration med navnet Jarvis. Opret en API key til den. Under API key → Redirect URIs: tilføj præcis "
                f"{redirect} og gem. Læs Key og Secret. Svar med done, hvor result er præcis: CLIENT_ID: <Key> CLIENT_SECRET: <Secret>",
                "https://integration.sonos.com/integrations")
    if kind in ("oauth_approve", "hc_approve"):
        return (f"Giv Jarvis adgang til brugerens enheder hos {label}. Siden er allerede åbnet. " + LOGIN.format(site=label) +
                "Vælg brugerens hjem/husstand, hvis der spørges, og tryk Tillad / Allow / Authorize / Godkend / Continue. "
                "Bliv ved, til siden siger, at adgangen er givet, eller skifter til Jarvis. Svar med done, hvor result er: GODKENDT", url)
    raise ValueError("Ukendt opsætning")


def parse(kind: str, text: str) -> dict:
    """Træk værdierne ud af autopilotens svar. Ren funktion."""
    t = str(text or "")
    if kind in ("lg_token", "st_pat"):
        m = re.search(r"N[ØO]GLE:\s*([A-Za-z0-9._~+/=\-]{16,400})", t)
        return {"token": m.group(1)} if m else {}
    if kind in ("hc_app", "sonos_app"):
        cid = re.search(r"CLIENT_ID:\s*([A-Za-z0-9._\-]{8,200})", t)
        sec = re.search(r"CLIENT_SECRET:\s*([A-Za-z0-9._\-]{8,200})", t)
        return {**({"client_id": cid.group(1)} if cid else {}), **({"client_secret": sec.group(1)} if sec else {})}
    if kind in ("oauth_approve", "hc_approve"):
        return {"approved": bool(re.search(r"GODKENDT", t, re.I))}
    return {}


def scrub(value, secrets_: list[str]):
    """Fjern nøgler fra et resultat, før det gemmes i loggen."""
    secrets_ = [x for x in secrets_ if x and len(x) >= 8]
    if isinstance(value, str):
        for x in secrets_:
            value = value.replace(x, "[gemt krypteret]")
        return value
    if isinstance(value, list):
        return [scrub(v, secrets_) for v in value]
    if isinstance(value, dict):
        return {k: scrub(v, secrets_) for k, v in value.items()}
    return value


# ------------------------------------------------------------------ database
def _ctx_key(action_id: int) -> str:
    return f"cloudsetup:{action_id}"


async def _set_owner_secret(db, name: str, value: str) -> None:
    from sqlalchemy import select

    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    vault = SecretVault(get_settings().master_key)
    row = await db.scalar(select(Secret).where(Secret.name == name))
    if row:
        row.ciphertext = vault.encrypt(value.strip())
    else:
        db.add(Secret(name=name, ciphertext=vault.encrypt(value.strip())))
    await db.commit()


async def enqueue(db, mac, user, provider: str, kind: str, *, url: str = "", redirect: str = "", extra: dict | None = None):
    """Læg en opsætnings-opgave i køen til brugerens Mac og husk konteksten (krypteret)."""
    from app.services import connect as C
    from app.services import device_cloud as DC
    from app.services import devices as dv
    task, start = goal_for(kind, label=DC.PROVIDERS[provider]["label"], redirect=redirect, url=url)
    a = await dv.enqueue(db, mac, "computer_task", {"task": task, "start_url": start, "max_steps": 45},
                         requested_by=f"cloudsetup:{provider}:{kind}"[:40])
    await C._write(db, _ctx_key(a.id), {"user_id": user.id, "provider": provider, "kind": kind,
                                         "owner": (user.role or "") == "super_admin", "redirect": redirect, **(extra or {})})
    return a


async def complete(db, ctx: dict, *, ok: bool, text: str, error: str = "") -> tuple[dict, dict]:
    """Fælles afslutning (Mac og sky): forbind/gem nøgler ud fra svaret. Returnerer (resultat, fundne værdier)."""
    from app.services import device_cloud as DC
    from app.services import network as nw
    provider, kind, uid = ctx["provider"], ctx["kind"], ctx["user_id"]
    got = parse(kind, text) if ok else {}
    out: dict = {"ok": False}
    try:
        if not ok:
            out["message"] = error or "Jarvis blev ikke færdig"
        elif kind in ("lg_token", "st_pat"):
            if not got.get("token"):
                raise DC.CloudError("Jarvis fandt ikke nøglen på siden – prøv igen, eller indsæt den selv")
            if provider == "lg":
                cid = f"jarvis-{uuid.uuid4()}"
                await DC.verify_lg(got["token"], ctx.get("country", "DK"), cid)
                cred = {"access_token": got["token"], "country": ctx.get("country", "DK"), "client_id": cid}
            else:
                import time
                cred = {"access_token": got["token"], "expires_at": time.time() + 86000, "pat": True}
            r = await nw.attach_cloud(db, uid, provider, cred)
            out = {"ok": True, "message": f"{r['name']} er forbundet: {r['found']} apparater fundet"}
        elif kind in ("hc_app", "sonos_app"):
            if not ctx.get("owner"):
                raise DC.CloudError("Kun ejeren af Jarvis kan slå en udbyder til")
            keys = DC.PROVIDERS[provider]["owner_keys"]
            if not got.get("client_id") or (len(keys) > 1 and not got.get("client_secret")):
                raise DC.CloudError("Jarvis fandt ikke nøglerne på siden – prøv igen, eller skriv dem selv under Broer")
            await _set_owner_secret(db, keys[0], got["client_id"])
            if len(keys) > 1:
                await _set_owner_secret(db, keys[1], got["client_secret"])
            out = {"ok": True, "message": f"{DC.PROVIDERS[provider]['label']} er slået til – Jarvis godkender nu adgangen", "chain": True}
        elif kind == "hc_approve":
            cred = await DC.hc_poll(db, ctx["device_code"])
            if cred is None:
                raise DC.CloudError("Home Connect har ikke fået godkendelsen endnu – tryk Forbind igen")
            r = await nw.attach_cloud(db, uid, provider, cred)
            out = {"ok": True, "message": f"Home Connect er forbundet: {r['found']} apparater fundet"}
        elif kind == "oauth_approve":
            out = {"ok": got.get("approved", False), "message": "Godkendt – forbindelsen oprettes" if got.get("approved")
                   else "Jarvis fik ikke trykket Tillad"}
    except DC.CloudError as e:
        out = {"ok": False, "message": str(e)}
    return out, got


def _values(got) -> list[str]:
    return [v for v in (got or {}).values() if isinstance(v, str)]


async def finish(db, a) -> dict:
    """Kaldes, når Mac'en melder en opsætnings-opgave færdig. Forbinder, gemmer nøgler og sletter dem fra loggen."""
    from app.services import connect as C
    ctx = await C._read(db, _ctx_key(a.id)) or {}
    if not ctx:
        return {"ok": False, "message": "Opsætningen var udløbet"}
    await C._write(db, _ctx_key(a.id), None)
    res = dict(a.result or {})
    out, got = await complete(db, ctx, ok=a.status == "done", text=res.get("result", ""), error=a.error or "Autopiloten blev ikke færdig")
    a.result = {**scrub(res, _values(got)), "setup": {k: v for k, v in out.items() if k != "chain"}}
    await db.commit()
    if out.get("chain"):
        await chain_next(db, a, ctx)
    return out


# ------------------------------------------------------------------ skycomputeren (ingen computer derhjemme)
def _sky_key(user_id: int) -> str:
    return f"cloudsetup:sky:{user_id}"


async def sky_ready(db, user) -> bool:
    """Skycomputeren kræver ejeren (den koster penge) og en E2B-nøgle."""
    if (user.role or "") != "super_admin":
        return False
    from app.services import cloudpc as CP
    return await CP._has_key(db)


async def sky_start(db, user, provider: str, kind: str, *, url: str = "", redirect: str = "", extra: dict | None = None,
                    run: bool = True) -> dict:
    """Start opsætningen på skycomputeren og arbejd, til den er færdig, skal have hjælp (login) eller et ja."""
    from app.services import cloudpc as CP
    from app.services import connect as C
    from app.services import device_cloud as DC
    task, _ = goal_for(kind, label=DC.PROVIDERS[provider]["label"], redirect=redirect, url=url, via="sky")
    ctx = {"user_id": user.id, "provider": provider, "kind": kind, "owner": (user.role or "") == "super_admin",
           "redirect": redirect, "task": task, **(extra or {})}
    await C._write(db, _sky_key(user.id), ctx)
    if not run:                      # næste trin i en kæde: læg opgaven klar (ét kald må højst vare 300 sek.) → appen fortsætter
        st = await CP._load(db, user.id)
        st.update(opgave=task, pending=None)
        await CP._save(db, user.id, st)
        return {"via": "sky", "provider": provider, "kind": kind, "status": "pause", "tekst": "Jarvis går videre til næste trin …"}
    res = await CP.run(db, user.id, opgave=task)
    return await _sky_after(db, user, ctx, res)


async def sky_continue(db, user, *, godkend: bool | None = None) -> dict:
    """Brugeren har logget ind / svaret ja eller nej → arbejd videre."""
    from app.services import cloudpc as CP
    from app.services import connect as C
    ctx = await C._read(db, _sky_key(user.id)) or {}
    if not ctx:
        return {"via": "sky", "status": "udloebet", "tekst": "Opsætningen er ikke i gang længere – tryk »Lad Jarvis gøre det« igen."}
    res = await CP.run(db, user.id, godkend=godkend)
    if res.get("status") == "klar" and ctx.get("task"):     # maskinen var slukket (højst 1 time) → start opgaven forfra
        res = await CP.run(db, user.id, opgave=ctx["task"])
    return await _sky_after(db, user, ctx, res)


async def _scrub_pc(db, user_id: int, values: list[str]) -> None:
    """Fjern nøglerne fra skycomputerens gemte trin-historik."""
    if not values:
        return
    from app.services import cloudpc as CP
    st = await CP._load(db, user_id)
    if st:
        await CP._save(db, user_id, scrub(st, values))


async def _sky_after(db, user, ctx: dict, res: dict) -> dict:
    from app.services import connect as C
    keep = ("status", "tekst", "billede", "live_url", "side", "tid_tilbage_min")
    out = {"via": "sky", "provider": ctx["provider"], "kind": ctx["kind"], **{k: res.get(k) for k in keep if k in res}}
    out["trin"] = [{k: h.get(k) for k in ("handling", "beskrivelse", "resultat")} for h in (res.get("trin") or [])][-6:]
    if res.get("status") != "faerdig":
        return out                                   # spørgsmål (log ind), godkend, pause → appen viser skærmen + knapper
    await C._write(db, _sky_key(user.id), None)
    setup, got = await complete(db, ctx, ok=True, text=res.get("tekst", ""))
    vals = _values(got)
    await _scrub_pc(db, user.id, vals)
    out = scrub(out, vals)
    out["setup"] = {k: v for k, v in setup.items() if k != "chain"}
    if setup.get("chain"):
        nxt = await _sky_chain(db, user, ctx)
        nxt["setup_before"] = out["setup"]
        return nxt
    return out


async def _sky_chain(db, user, ctx: dict) -> dict:
    from app.services import connect as C
    from app.services import device_cloud as DC
    p = ctx["provider"]
    if p == "homeconnect":
        j = await DC.hc_start(db)
        return await sky_start(db, user, p, "hc_approve", url=j.get("verification_uri_complete") or j.get("verification_uri"),
                               redirect=ctx["redirect"], extra={"device_code": j["device_code"]}, run=False)
    import secrets as _s
    keys = await DC.owner_keys(db, p)
    state = _s.token_urlsafe(24)
    await C.put_state(db, state, {"user_id": user.id, "kind": f"cloud:{p}", "redirect": ctx["redirect"]})
    url = DC.oauth_url(p, keys[DC.PROVIDERS[p]["owner_keys"][0]], ctx["redirect"], state)
    return await sky_start(db, user, p, "oauth_approve", url=url, redirect=ctx["redirect"], run=False)


async def chain_next(db, prev, ctx) -> None:
    """Efter at ejeren har slået en udbyder til: gå direkte videre til at godkende adgangen."""
    from app.db.models import Device, User
    from app.services import connect as C
    from app.services import device_cloud as DC
    mac = await db.get(Device, prev.device_id)
    user = await db.get(User, ctx["user_id"])
    if mac is None or user is None:
        return
    if ctx["provider"] == "homeconnect":
        j = await DC.hc_start(db)
        await enqueue(db, mac, user, "homeconnect", "hc_approve", url=j.get("verification_uri_complete") or j.get("verification_uri"),
                      extra={"device_code": j["device_code"]})
    elif ctx["provider"] in ("sonos", "smartthings"):
        import secrets as _s
        keys = await DC.owner_keys(db, ctx["provider"])
        state = _s.token_urlsafe(24)
        await C.put_state(db, state, {"user_id": user.id, "kind": f"cloud:{ctx['provider']}", "redirect": ctx["redirect"]})
        url = DC.oauth_url(ctx["provider"], keys[DC.PROVIDERS[ctx["provider"]]["owner_keys"][0]], ctx["redirect"], state)
        await enqueue(db, mac, user, ctx["provider"], "oauth_approve", url=url, redirect=ctx["redirect"])
