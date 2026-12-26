"""Et link til en hjemmeside, app eller et spil fra Webstudiet – uden GitHub og med ét tryk.

Siden ligger på serverens egen adresse (/s/{navn}/). Koden på den er lavet i Webstudiet og må ALDRIG kunne nå Jarvis:
hvert svar har "Content-Security-Policy: sandbox" uden allow-same-origin, så browseren giver siden sin egen, tomme identitet
(ingen cookies, intet lager, intet login). Derfor husker programmer ikke noget mellem besøg her – til det skal de udgives rigtigt.
Gemmes i settings: "weblink:{navn}" (navn, ejer, tid) og "webfiles:{navn}" (filerne). Ingen migration.
"""
from __future__ import annotations

import base64
import binascii
import re
import secrets
import unicodedata

META, FILES = "weblink:", "webfiles:"
MAX_LINKS = 25
MAX_FILES = 80
MAX_TOTAL = 4_000_000            # Vercel tager højst 4,5 MB pr. kald
SANDBOX = ("sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads "
           "allow-top-navigation-by-user-activation allow-top-navigation-to-custom-protocols")
_SLUG = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$")
_PATH = re.compile(r"^[\w][\w .@+-]*(?:/[\w][\w .@+-]*)*$")
_DATA = re.compile(r"^data:([\w.+-]+/[\w.+-]+)?(;base64)?,", re.I)
TYPES = {"html": "text/html", "htm": "text/html", "css": "text/css", "js": "text/javascript", "mjs": "text/javascript", "json": "application/json",
         "webmanifest": "application/manifest+json", "svg": "image/svg+xml", "txt": "text/plain", "xml": "application/xml", "md": "text/plain", "csv": "text/csv",
         "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "avif": "image/avif", "ico": "image/x-icon",
         "mp4": "video/mp4", "webm": "video/webm", "mp3": "audio/mpeg", "wav": "audio/wav", "pdf": "application/pdf", "woff2": "font/woff2", "woff": "font/woff", "glb": "model/gltf-binary"}
_TEXT = ("text/", "application/json", "application/manifest", "application/xml", "image/svg")
# Uden egen identitet kaster localStorage en fejl. Siden får et lager, der varer, til fanen lukkes, så intet går i stykker.
SHIM = ("<script>(function(){['localStorage','sessionStorage'].forEach(function(n){try{window[n].getItem('x')}catch(e){var d={};"
        "Object.defineProperty(window,n,{configurable:true,value:{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},"
        "removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}})}})})();</script>")


class BadSite(ValueError):
    pass


def slugify(name: str) -> str:
    s = name.lower().replace("æ", "ae").replace("ø", "oe").replace("å", "aa")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:40].strip("-")
    return s if valid_slug(s) else f"side-{s}".strip("-")[:40].strip("-")


def valid_slug(s: str) -> bool:
    return bool(_SLUG.match(s or ""))


def with_tail(slug: str) -> str:
    return f"{slug[:42].strip('-')}-{''.join(secrets.choice('abcdefghjkmnpqrstuvwxyz23456789') for _ in range(5))}"


def check_files(files: dict[str, str]) -> dict[str, str]:
    """Kun kendte filtyper og rene stier. Fejlen siger, hvad brugeren skal gøre."""
    if not any(p.lower() in ("index.html", "index.htm") for p in files):
        raise BadSite("Projektet mangler filen index.html.")
    if len(files) > MAX_FILES:
        raise BadSite(f"Der kan højst være {MAX_FILES} filer på et link.")
    total, big = 0, ("", 0)
    for path, text in files.items():
        if len(path) > 200 or not _PATH.match(path) or ".." in path:
            raise BadSite(f"Filnavnet kan ikke bruges: {path[:60]}")
        if path.rsplit(".", 1)[-1].lower() not in TYPES:
            raise BadSite(f"Filtypen kan ikke ligge på et link: {path[:60]}")
        if "\x00" in text:
            raise BadSite(f"Filen kan ikke læses: {path[:60]}")
        n = len(text.encode("utf-8", "replace"))
        total += n
        big = max(big, (path, n), key=lambda x: x[1])
    if total > MAX_TOTAL:
        raise BadSite(f"Siden fylder {total / 1e6:.1f} MB og må højst fylde {MAX_TOTAL / 1e6:.0f} MB. Den største fil er {big[0]} ({big[1] / 1e6:.1f} MB).")
    return files


def candidates(path: str) -> list[str]:
    """Adressen → de filer, den kan betyde: "" → index.html, "om" → om, om.html, om/index.html."""
    p = path.strip("/")
    if not p:
        return ["index.html", "index.htm"]
    return [p] if "." in p.rsplit("/", 1)[-1] else [p + ".html", p + "/index.html"]


def render(path: str, text: str) -> tuple[bytes, str]:
    kind = TYPES.get(path.rsplit(".", 1)[-1].lower(), "text/plain")
    m = _DATA.match(text)
    if m and not kind.startswith(_TEXT[0]):                          # billeder o.l. ligger som data:-adresser i projektet
        try:
            raw = text[m.end():]
            if m.group(2):
                return base64.b64decode(raw), kind
            from urllib.parse import unquote_to_bytes
            return unquote_to_bytes(raw), kind
        except (binascii.Error, ValueError):
            return b"", kind
    if kind == "text/html":
        head = re.search(r"<head\b[^>]*>", text, re.I)
        text = text[:head.end()] + SHIM + text[head.end():] if head else SHIM + text
    return text.encode("utf-8", "replace"), kind + ("; charset=utf-8" if kind.startswith(_TEXT) or kind == "text/javascript" else "")
