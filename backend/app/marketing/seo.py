"""SEO: gennemgang af flere sider på virksomhedens eget domæne, prioriteret plan, schema markup og godkendte rettelser."""
from __future__ import annotations

import json
import re
from urllib.parse import urljoin, urlparse

from sqlalchemy import select

from app.marketing import approvals as AP
from app.marketing import policy as POL
from app.marketing.models import MkSeoIssue

MAX_PAGES = 12
SEVERITY = {"high": 3, "medium": 2, "low": 1}
_SKIP = re.compile(r"\.(pdf|jpe?g|png|webp|gif|svg|zip|docx?|xlsx?|mp4|css|js|xml)$", re.I)


def same_site(url: str, root: str) -> bool:
    a, b = urlparse(url), urlparse(root)
    return a.scheme in ("http", "https") and (a.hostname or "").removeprefix("www.") == (b.hostname or "").removeprefix("www.")


def clean_url(url: str) -> str:
    u = urlparse(url)
    return f"{u.scheme}://{u.netloc}{u.path or '/'}"


def links_in(html: str, base: str) -> list[str]:
    out = []
    for h in re.findall(r"<a\b[^>]*?href=[\"']([^\"'#]+)", html or "", re.I):
        u = clean_url(urljoin(base, h.strip())) if not re.match(r"^(mailto|tel|javascript):", h, re.I) else ""
        if u and same_site(u, base) and not _SKIP.search(u) and u not in out:
            out.append(u)
    return out


def prioritise(pages: list[dict]) -> list[dict]:
    """Samme fund på flere sider bliver ét punkt pr. side, sorteret efter alvor, vægt og hvor mange sider det rammer. Ren funktion."""
    count: dict[str, int] = {}
    for p in pages:
        for c in p["checks"]:
            if not c["ok"]:
                count[c["key"]] = count.get(c["key"], 0) + 1
    out = [{"url": p["url"], "key": c["key"], "title": c["title"], "detail": c["detail"], "severity": c["severity"],
            "priority": SEVERITY.get(c["severity"], 1) * 100 + min(99, int(c["weight"]) * 5 + count[c["key"]] * 3)}
           for p in pages for c in p["checks"] if not c["ok"]]
    return sorted(out, key=lambda x: -x["priority"])


async def _get(url: str) -> str:
    """Hent en side; hver omdirigering tjekkes mod interne adresser, og vi forlader aldrig domænet."""
    import httpx

    from app.core.netsafe import assert_public_url
    from app.services.seo import MAX_BYTES, UA
    root = url
    async with httpx.AsyncClient(timeout=15, follow_redirects=False, headers={"User-Agent": UA}) as c:
        for _ in range(4):
            await assert_public_url(url)
            r = await c.get(url)
            if r.is_redirect and "location" in r.headers:
                url = str(r.url.join(r.headers["location"]))
                if not same_site(url, root):
                    return ""
                continue
            return r.content[:MAX_BYTES].decode(r.encoding or "utf-8", errors="replace") if r.status_code < 300 else ""
    return ""


async def discover(root: str, limit: int = MAX_PAGES) -> list[str]:
    """Forsiden, dens links og sitemap.xml."""
    root = clean_url(root if re.match(r"^https?://", root, re.I) else "https://" + root)
    urls = [root]
    try:
        urls += links_in(await _get(root), root)
    except Exception:  # noqa: BLE001 – forsiden giver selv en tydelig fejl i gennemgangen
        pass
    try:
        for u in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", await _get(urljoin(root, "/sitemap.xml")))[:200]:
            if same_site(u, root) and not _SKIP.search(u):
                urls.append(clean_url(u))
    except Exception:  # noqa: BLE001 – intet sitemap er et fund i gennemgangen, ikke en fejl
        pass
    return list(dict.fromkeys(urls))[:limit]


async def pagespeed(url: str) -> dict | None:
    """Googles PageSpeed Insights (gratis, uden nøgle, men med en lav fælles kvote). None = ikke målt."""
    import httpx
    try:
        async with httpx.AsyncClient(timeout=75) as c:
            r = await c.get("https://www.googleapis.com/pagespeedonline/v5/runPagespeed", params={"url": url, "strategy": "mobile", "category": "performance"})
        if r.status_code >= 300:
            return None
        lh = r.json()["lighthouseResult"]
        a = lh["audits"]
        return {"score": round((lh["categories"]["performance"]["score"] or 0) * 100), "lcp": a["largest-contentful-paint"].get("displayValue", ""),
                "cls": a["cumulative-layout-shift"].get("displayValue", ""), "tbt": a["total-blocking-time"].get("displayValue", "")}
    except Exception:  # noqa: BLE001
        return None


async def audit_site(db, b, *, max_pages: int = MAX_PAGES, speed: bool = True) -> dict:
    """Gennemgå siden og opdatér planen. Et fund, der er væk ved næste gennemgang, markeres selv som løst."""
    from app.services import seo as S
    if not b.website:
        raise ValueError("Virksomheden mangler en hjemmeside i profilen")
    pages, errors = [], []
    for u in await discover(b.website, max_pages):
        try:
            rep = await S.audit(u)
            pages.append({"url": u, "score": rep.score, "checks": [{k: getattr(c, k) for k in ("key", "ok", "severity", "title", "detail", "weight")} for c in rep.checks],
                          "facts": rep.facts})
        except Exception as e:  # noqa: BLE001 – en side, der ikke svarer, stopper ikke resten
            errors.append(f"{u}: {str(e)[:150]}")
    if not pages:
        raise RuntimeError("Hjemmesiden kunne ikke hentes. " + (errors[0] if errors else ""))
    spd = await pagespeed(pages[0]["url"]) if speed else None
    found = prioritise(pages)
    if spd and spd["score"] < 90:
        found.append({"url": pages[0]["url"], "key": "pagespeed", "title": f"Mobilhastighed: {spd['score']} af 100",
                      "detail": f"Største element vises efter {spd['lcp']}, blokering {spd['tbt']}, forskydning {spd['cls']}.",
                      "severity": "high" if spd["score"] < 50 else "medium", "priority": 330 if spd["score"] < 50 else 230})
    have = {(i.url, i.key): i for i in (await db.scalars(select(MkSeoIssue))).all()}
    seen = set()
    for f in found:
        k = (f["url"][:500], f["key"][:80])
        seen.add(k)
        row = have.get(k)
        if row is None:
            db.add(MkSeoIssue(url=k[0], key=k[1], title=f["title"][:300], detail=f["detail"][:4000], severity=f["severity"], priority=f["priority"]))
        else:
            row.title, row.detail, row.severity, row.priority = f["title"][:300], f["detail"][:4000], f["severity"], f["priority"]
            if row.status in ("fixed", "implemented"):
                row.status = "open"
    checked = {p["url"][:500] for p in pages}
    fixed = 0
    for k, row in have.items():
        if k not in seen and k[0] in checked and row.status in ("open", "approved", "implemented") and (k[1] != "pagespeed" or spd):
            row.status = "fixed"
            fixed += 1
    await db.commit()
    return {"pages": [{"url": p["url"], "score": p["score"]} for p in pages], "score": round(sum(p["score"] for p in pages) / len(pages)),
            "issues": len(found), "fixed": fixed, "speed": spd, "errors": errors}


def schema(b, kind: str = "LocalBusiness") -> str:
    """Schema markup ud fra profilen. Kun felter, der findes – ingen opdigtede anmeldelser eller åbningstider."""
    d: dict = {"@context": "https://schema.org", "@type": kind, "name": b.name}
    if b.website:
        d["url"] = b.website
    if b.description:
        d["description"] = b.description[:300]
    if b.logo_url:
        d["logo"] = b.logo_url
    if b.cvr:
        d["vatID"] = f"DK{b.cvr}"
    if b.geography:
        d["areaServed"] = b.geography
    if b.services:
        d["makesOffer"] = [{"@type": "Offer", "itemOffered": {"@type": "Service", "name": s}} for s in b.services[:20]]
    return '<script type="application/ld+json">\n' + json.dumps(d, ensure_ascii=False, indent=2).replace("</", "<\\/") + "\n</script>"


def public(i: MkSeoIssue) -> dict:
    return {k: getattr(i, k) for k in ("id", "url", "key", "title", "detail", "severity", "priority", "fix", "status", "updated_at")} | {"can_apply": can_apply(i)}


def can_apply(i: MkSeoIssue) -> bool:
    """Titlen og beskrivelsen kan rettes gennem WordPress' API. Andre rettelser leveres færdige, men lægges ind af et menneske eller udvikleragenten."""
    return bool(i.fix) and i.key.startswith(("title", "description"))


async def request_apply(db, user_id: int, issue_id: int, by: str) -> dict:
    i = await db.get(MkSeoIssue, issue_id)
    if i is None:
        raise LookupError("Punktet findes ikke")
    if not can_apply(i):
        raise ValueError("Den rettelse kan ikke lægges ind automatisk. Kopiér teksten ind på hjemmesiden.")
    b = await POL.ensure_running(db, user_id, i.business_id)
    a = await AP.ask(db, b, "mk_seo_now", {"issue_id": i.id, "fix": i.fix}, f"ret {'titlen' if i.key.startswith('title') else 'beskrivelsen til Google'} på {i.url} til \"{i.fix[:120]}\"", "Ændringer på hjemmesiden godkendes af dig", by)
    return {"status": "awaiting", "approval_id": a.id}


async def apply(db, user_id: int, issue_id: int, fix: str, basis: str) -> dict:
    from app.marketing import accounts as A
    from app.marketing.website import set_description, set_title
    from app.services.audit import audit
    i = await db.get(MkSeoIssue, issue_id)
    if i is None:
        raise LookupError("Punktet findes ikke")
    b = await POL.ensure_running(db, user_id, i.business_id)
    if fix != i.fix or not can_apply(i):
        raise ValueError("Rettelsen er ændret, siden du blev spurgt")
    res = await (set_title if i.key.startswith("title") else set_description)(await A.load(db, "wordpress"), i.url, i.fix)
    i.status = "implemented"
    await db.commit()
    await audit(db, "user", "marketing.seo_apply", f"mk:{b.id} seo:{i.id}", basis, details={"url": i.url, "key": i.key, "text": i.fix})
    return res
