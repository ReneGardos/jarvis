"""Testsider til forretningsidéer: én lille side uden scripts, der tæller besøg og tager imod tilmeldinger. Rene funktioner.

Siden siger tydeligt, at det ikke er klar endnu. Mailadresser vises kun for ejeren, sendes aldrig til AI og slettes med siden.
Besøg tælles uden cookies: adressen blandes med dagens tilfældige tal, og fingeraftrykkene smides væk næste dag.
"""
from __future__ import annotations

import hashlib
import re
import secrets
from datetime import datetime, timezone
from html import escape
from urllib.parse import parse_qs

PREFIX, MAX_SIDER, MAX_TILMELDTE, MAX_BODY, HONEYPOT = "biztest:", 10, 500, 4000, "_hjemmeside"
_ID = re.compile(r"[a-z2-9]{12}")
_MAIL = re.compile(r"[^@\s<>\"',;]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}")
BOT = re.compile(r"bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|curl|wget|python|headless|monitor", re.I)
CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"


def ny_id() -> str:
    return "".join(secrets.choice("abcdefghijkmnpqrstuvwxyz23456789") for _ in range(12))


def gyldig(sid) -> bool:
    return isinstance(sid, str) and bool(_ID.fullmatch(sid))


def _t(v, n: int) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\x7f]", " ", str(v or ""))).strip()[:n]


def rens(d: dict) -> dict:
    """Ejerens felter → sidens indhold. ValueError, hvis noget nødvendigt mangler."""
    side = {"overskrift": _t(d.get("overskrift"), 90), "tekst": _t(d.get("tekst"), 400), "pris": _t(d.get("pris"), 60), "afsender": _t(d.get("afsender"), 80),
            "mail": _t(d.get("mail"), 200), "fordele": [x for x in (_t(f, 120) for f in (d.get("fordele") or [])[:4]) if x]}
    if len(side["overskrift"]) < 4:
        raise ValueError("Skriv en overskrift.")
    if not side["afsender"] or not _MAIL.fullmatch(side["mail"]):
        raise ValueError("Skriv dit navn eller firma og en mailadresse. Besøgende skal kunne se, hvem der står bag.")
    return side


def tael(v: dict, ip: str, ua: str, nu: datetime | None = None) -> dict | None:
    """Et besøg → ny værdi, eller None, når det ikke skal tælles (robot eller samme person igen i dag)."""
    if not ua or BOT.search(ua):
        return None
    dag = (nu or datetime.now(timezone.utc)).date().isoformat()
    i = v.get("idag") or {}
    if i.get("dag") != dag:
        i = {"dag": dag, "salt": secrets.token_hex(16), "set": []}
    fp = hashlib.sha256(f"{i['salt']}|{ip}|{ua}".encode()).hexdigest()[:16]
    if fp in i["set"]:
        return None
    return {**v, "besoeg": int(v.get("besoeg") or 0) + 1, "idag": {**i, "set": [*i["set"], fp][-5000:]}}


def laes_mail(raw: bytes) -> tuple[str, bool]:
    """Formularen → (mail eller "", robot)."""
    f = parse_qs(raw.decode("utf-8", "replace"), keep_blank_values=True, max_num_fields=10)
    mail = _t((f.get("mail") or [""])[0], 200).lower()
    return (mail if _MAIL.fullmatch(mail) else ""), bool((f.get(HONEYPOT) or [""])[0].strip())


def tilmeld(v: dict, mail: str, nu: datetime | None = None) -> tuple[dict, bool]:
    """→ (ny værdi, om den er ny). Samme mail tæller kun én gang."""
    l = v.get("tilmeldte") or []
    if any(x["mail"] == mail for x in l) or len(l) >= MAX_TILMELDTE:
        return v, False
    return {**v, "tilmeldte": [*l, {"mail": mail, "t": (nu or datetime.now(timezone.utc)).isoformat()}]}, True


def ud(sid: str, v: dict, base: str) -> dict:
    l = v.get("tilmeldte") or []
    return {"id": sid, "url": f"{base}/t/{sid}", "side": v.get("side") or {}, "besoeg": int(v.get("besoeg") or 0), "tilmeldte": len(l), "mails": [x["mail"] for x in l][::-1], "oprettet": v.get("oprettet") or ""}


_CSS = """*{box-sizing:border-box}body{margin:0;font:18px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#14202b;background:#f3f6f8}
main{max-width:620px;margin:0 auto;padding:clamp(40px,9vh,104px) 22px 56px}h1{font-size:clamp(32px,8vw,50px);line-height:1.08;letter-spacing:-.02em;margin:0 0 18px;text-wrap:balance}
.t{font-size:20px;color:#42525f;margin:0 0 26px}ul{margin:0 0 26px;padding:0;list-style:none;display:grid;gap:10px}li{padding-left:30px;position:relative}li::before{content:"";position:absolute;left:3px;top:.42em;width:15px;height:8px;border:solid #0a7a5c;border-width:0 0 3px 3px;transform:rotate(-45deg)}
.p{font-weight:700;font-size:24px;margin:0 0 26px}form{background:#fff;border-radius:18px;padding:22px;box-shadow:0 1px 2px #0001,0 14px 40px #14202b14}label{display:block;font-weight:600;margin-bottom:8px}
input[type=email]{width:100%;font:inherit;padding:14px 15px;border:1.5px solid #b9c5ce;border-radius:12px;background:#fff;color:inherit}button{width:100%;margin-top:12px;font:inherit;font-weight:700;padding:15px;border:0;border-radius:12px;background:#0a7a5c;color:#fff;cursor:pointer}
:is(input,button):focus-visible{outline:3px solid #0a7a5c66;outline-offset:2px}.n{font-size:14.5px;color:#52626f;margin:14px 0 0}footer{margin-top:34px;font-size:14.5px;color:#52626f}.h{position:absolute;left:-9999px}
@media(prefers-color-scheme:dark){body{background:#0e151b;color:#e9eff3}.t,.n,footer{color:#a9b7c2}form{background:#18222b;box-shadow:none}input[type=email]{background:#0e151b;border-color:#3a4a57}li::before{border-color:#3ecfa4}}"""


def _skal(titel: str, indhold: str) -> str:
    return (f'<!doctype html><html lang="da"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
            f"<title>{escape(titel)}</title><style>{_CSS}</style></head><body><main>{indhold}</main></body></html>")


def html(v: dict, fejl: str = "") -> str:
    s = v["side"]
    e = {k: escape(str(s.get(k) or "")) for k in ("overskrift", "tekst", "pris", "afsender", "mail")}
    fordele = "".join(f"<li>{escape(x)}</li>" for x in s.get("fordele") or [])
    return _skal(s["overskrift"], f"<h1>{e['overskrift']}</h1>" + (f'<p class="t">{e["tekst"]}</p>' if e["tekst"] else "") + (f"<ul>{fordele}</ul>" if fordele else "")
                 + (f'<p class="p">{e["pris"]}</p>' if e["pris"] else "")
                 + f'<form method="post"><label for="m">Få besked, når det er klar</label><input id="m" name="mail" type="email" required maxlength="200" autocomplete="email" placeholder="din@mail.dk">'
                   f'<div class="h" aria-hidden="true"><input name="{HONEYPOT}" tabindex="-1" autocomplete="off"></div><button>Skriv mig op</button>'
                 + (f'<p class="n" role="alert"><b>{escape(fejl)}</b></p>' if fejl else "")
                 + f'<p class="n">Det er ikke klar endnu, og du køber ikke noget. {e["afsender"]} bruger kun din mail til at give dig besked om det her. Skriv til {e["mail"]}, hvis du vil slettes.</p></form><footer>{e["afsender"]} · {e["mail"]}</footer>')


def tak(v: dict) -> str:
    return _skal("Tak", f'<h1>Tak. Du er skrevet op.</h1><p class="t">Du får en mail fra {escape(v["side"]["afsender"])}, når det er klar.</p>')


def besked(titel: str) -> str:
    return _skal(titel, f"<h1>{escape(titel)}</h1>")
