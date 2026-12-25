"""Undersøg et firmas hjemmeside grundigt: forsiden måles (SEO-tjekket + teknik), og de sider, der fortæller noget om firmaet
(kontakt, om os, ydelser, priser, job, afdelinger), læses. Alt her er målt eller læst – vurderingen laves bagefter i appen.
Rene funktioner er testbare uden netværk; hentning går gennem SSRF-værnet."""
from __future__ import annotations

import asyncio
import re
from datetime import date
from urllib.parse import urldefrag, urljoin, urlparse

from app.services.ansog import find_emails
from app.services.seo import _Collector

SIDER = [  # rækkefølgen er vigtigheden
    ("kontakt", r"kontakt|contact|find-?os|find-vej"), ("om", r"om-?os|om_os|/om(/|$)|about|hvem-er-vi|historie"),
    ("job", r"job|karriere|career|ledige?-stilling"), ("steder", r"afdeling|lokation|butikker|klinikker|vores-huse|showroom"),
    ("ydelser", r"ydelse|service|behandling|produkt|losning|løsning|hvad-vi"), ("priser", r"pris|price"), ("folk", r"medarbejder|personale|team|ansatte"),
]
CMS = [("WordPress", r"wp-content|wp-includes"), ("Wix", r"static\.wixstatic|wix\.com"), ("Squarespace", r"squarespace"), ("Shopify", r"cdn\.shopify"),
       ("Webflow", r"webflow"), ("Joomla", r"/media/jui/|joomla"), ("Drupal", r"drupal"), ("Umbraco", r"umbraco"), ("One.com", r"onecom|one\.com"),
       ("Simply", r"simplesite|123hjemmeside"), ("DanDomain", r"dandomain"), ("Golden Planet/Smartweb", r"smartweb|mywebshop")]


def pick_pages(html: str, url: str, limit: int = 4) -> list[tuple[str, str]]:
    """De undersider på samme domæne, der siger mest om firmaet: [(slags, adresse)], højst én af hver slags. Ren funktion."""
    p = _Collector()
    p.feed(html or "")
    host = (urlparse(url).hostname or "").removeprefix("www.")
    urls: list[str] = []
    for a in p.anchors:
        full = urldefrag(urljoin(url, a))[0]
        u = urlparse(full)
        if u.scheme not in ("http", "https") or (u.hostname or "").removeprefix("www.") != host:
            continue
        if re.search(r"\.(pdf|jpe?g|png|zip|docx?|xlsx?|mp4)$", u.path, re.I) or full.rstrip("/") == url.rstrip("/") or full in urls:
            continue
        urls.append(full)
    out: list[tuple[str, str]] = []
    for slags, rx in SIDER:
        hit = sorted((u for u in urls if re.search(rx, urlparse(u).path, re.I) and u not in [x[1] for x in out]), key=len)
        if hit:
            out.append((slags, hit[0]))
    return out[:limit]


def tech(html: str, url: str, year: int | None = None) -> dict:
    """Målbare ting på forsiden. Ren funktion."""
    h, low = html or "", (html or "").lower()
    year = year or date.today().year
    p = _Collector()
    p.feed(h)
    text = " ".join(" ".join(p.text).split())
    years = [int(y) for y in re.findall(r"(?:©|&copy;|copyright)\D{0,40}?(?:20\d\d\s*[-–]\s*)?(20\d\d)", h, re.I) if int(y) <= year]
    gen = re.search(r'<meta[^>]+name=["\']generator["\'][^>]+content=["\']([^"\']{1,80})', h, re.I)
    return {
        "cms": next((n for n, rx in CMS if re.search(rx, low)), ""), "generator": gen.group(1) if gen else "",
        "copyright": max(years) if years else None,
        "ring_link": any(a.lower().startswith("tel:") for a in p.anchors),
        "formular": bool(re.search(r"<form\b", low)) and bool(re.search(r"<textarea|type=[\"']email", low)),
        "booking": bool(re.search(r"book(ing)?[ -]?(tid|nu|online|en)|bestil tid|tidsbestilling|online booking|onlinebooking|planway|ezme|geckobooking|easypractice", low)),
        "webshop": bool(re.search(r"woocommerce|cdn\.shopify|læg i kurv|laeg-i-kurv|add-to-cart|/kurv|/cart", low)),
        "maaling": bool(re.search(r"gtag\(|googletagmanager|google-analytics|plausible|matomo|fbq\(", low)),
        "sociale": sorted({n for n in ("facebook", "instagram", "linkedin", "tiktok") if any(f"{n}.com/" in a.lower() for a in p.anchors)}),
        "gammel_teknik": sorted({n for n, rx in (("Flash", r"\.swf\b"), ("tabel-layout", r"<table[^>]+(cellpadding|cellspacing)"), ("frames", r"<frameset"), ("<font>", r"<font\b")) if re.search(rx, low)}),
        "tekst": text[:200],
    }


async def undersoeg(url: str, billede: bool = False) -> dict:
    from app.services import seo
    from app.tools import web
    html, final, info = await seo.fetch_html(url)
    if info["status"] >= 400:
        raise ValueError(f"Siden svarer med fejl {info['status']}")
    rep = seo.analyze_html(html, final, **info).as_dict()

    async def read(slags: str, u: str, n: int) -> dict | None:
        try:
            r = await asyncio.wait_for(web.fetch(u, max_chars=n), 35)
        except Exception:  # noqa: BLE001 – en underside, der ikke vil læses, springes over
            return None
        t = " ".join(str(r.get("text", "")).split())
        return {"slags": slags, "url": r.get("url") or u, "tekst": t} if len(t) > 40 else None

    async def shot() -> str:
        if not billede:
            return ""
        try:
            from app.tools import obscura
            return _data_url(await asyncio.wait_for(obscura.screenshot(final, timeout=20), 45))
        except Exception:  # noqa: BLE001 – billedet er en bonus
            return ""

    jobs = [read("forside", final, 5000)] + [read(s, u, 3500) for s, u in pick_pages(html, final)]
    *pages, img = await asyncio.gather(*jobs, shot())
    sider = [p for p in pages if p]
    return {"url": final, "score": rep["score"], "titel": rep["facts"]["title"], "ms": info["ms"],
            "mangler": [{"key": c["key"], "title": c["title"], "detail": c["detail"], "severity": c["severity"]} for c in rep["checks"] if not c["ok"]][:10],
            "teknik": tech(html, final), "sider": sider, "emails": find_emails(" ".join(p["tekst"] for p in sider)), "billede": img}


def _data_url(shot: dict) -> str:
    """Obscuras skærmbillede → data-adresse til billed-AI'en (tom, hvis det er for stort). Ren funktion."""
    import base64
    raw = shot.get("png") or shot.get("image") or shot.get("data") or b""
    b64 = raw if isinstance(raw, str) else base64.b64encode(raw).decode()
    b64 = b64.split(",", 1)[-1]
    return f"data:image/png;base64,{b64}" if b64 and len(b64) < 3_500_000 else ""
