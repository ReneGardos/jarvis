"""Jarvis sætter selv producenternes skyer op – på brugerens egen Mac (Jarvis til Mac, autopiloten).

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

Rene funktioner (testes): goal_for, parse, scrub.
"""
from __future__ import annotations

import re
import uuid

LOGIN = ("Er du ikke logget ind, så brug tell med teksten 'Log ind på {site} i browseren på din Mac – Jarvis venter og gør resten' "
         "og vent derefter (wait 5 sek. ad gangen, højst 36 gange), indtil du er logget ind. Skriv ALDRIG adgangskoder, og godkend "
         "ALDRIG selv et login. ")
OUT_KEY = "Svar med done, hvor result er præcis én linje: NØGLE: <nøglens fulde værdi>"


def goal_for(kind: str, *, label: str = "", redirect: str = "", url: str = "") -> tuple[str, str]:
    """(opgave til autopiloten, start-adresse)."""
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


async def finish(db, a) -> dict:
    """Kaldes, når Mac'en melder en opsætnings-opgave færdig. Forbinder, gemmer nøgler og sletter dem fra loggen."""
    from app.services import connect as C
    from app.services import device_cloud as DC
    from app.services import network as nw
    ctx = await C._read(db, _ctx_key(a.id)) or {}
    if not ctx:
        return {"ok": False, "message": "Opsætningen var udløbet"}
    await C._write(db, _ctx_key(a.id), None)
    provider, kind, uid = ctx["provider"], ctx["kind"], ctx["user_id"]
    res = dict(a.result or {})
    got = parse(kind, res.get("result", "")) if a.status == "done" else {}
    out: dict = {"ok": False}
    try:
        if a.status != "done":
            out["message"] = a.error or "Autopiloten blev ikke færdig"
        elif kind in ("lg_token", "st_pat"):
            if not got.get("token"):
                raise DC.CloudError("Autopiloten fandt ikke nøglen på siden – prøv igen, eller indsæt den selv")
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
                raise DC.CloudError("Autopiloten fandt ikke nøglerne på siden – prøv igen, eller skriv dem selv under Broer")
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
                   else "Autopiloten fik ikke trykket Tillad"}
    except DC.CloudError as e:
        out = {"ok": False, "message": str(e)}
    a.result = {**scrub(res, list(got.values()) if isinstance(got, dict) else []), "setup": {k: v for k, v in out.items() if k != "chain"}}
    await db.commit()
    if out.get("chain"):
        await chain_next(db, a, ctx)
    return out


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
