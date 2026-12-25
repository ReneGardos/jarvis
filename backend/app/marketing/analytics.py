"""Nøgletal. Alle tal kommer fra en målt kilde; mangler kilden, er værdien None ("ingen data") – aldrig 0 (SM-8).

Definitioner (vises også i appen):
* Omsætning: værdien af vundne handler i CRM. ROAS: den omsætning, annonceplatformen selv har målt, delt med annonceudgiften.
* CPL: annonceudgift delt med leads målt af annonceplatformen. CAC: annonceudgift delt med nye kunder i CRM.
* ROI: (platformens målte annonceomsætning − annonceudgift) / annonceudgift. Al anden omsætning holdes udenfor, for den skyldes ikke annoncerne. Løn, produktion og bureau er ikke med.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta

from sqlalchemy import func, select

from app.marketing.core import TZ, today
from app.marketing.models import MkDeal, MkMetric

SUM = ("sessions", "conversions", "clicks", "impressions", "social_views", "engagement", "ad_spend", "ad_impressions", "ad_clicks", "ad_leads", "ad_revenue")
LAST = ("followers",)
MEAN = ("position",)
LABELS = {"revenue": "Omsætning (vundne handler)", "leads": "Leads", "conversions": "Konverteringer", "sessions": "Besøg på hjemmesiden",
          "clicks": "Klik fra Google", "position": "Placering i Google (gns.)", "impressions": "Visninger i Google", "social_views": "Visninger på sociale medier",
          "engagement": "Engagement", "followers": "Følgere", "ad_spend": "Annonceudgifter", "ad_impressions": "Annoncevisninger", "ad_clicks": "Annonceklik",
          "ad_leads": "Leads fra annoncer", "ad_revenue": "Omsætning fra annoncer", "customers": "Nye kunder", "cpl": "Pris pr. lead", "cac": "Pris pr. ny kunde",
          "roas": "ROAS", "roi": "ROI på annoncer"}
UNITS = {"revenue": "kr", "ad_spend": "kr", "ad_revenue": "kr", "cpl": "kr", "cac": "kr", "roas": "x", "roi": "%", "position": "plads"}
LOWER_IS_BETTER = {"position", "cpl", "cac"}
SOURCES = {"revenue": "CRM", "leads": "CRM", "customers": "CRM", "sessions": "Google Analytics 4", "conversions": "Google Analytics 4",
           "clicks": "Search Console", "impressions": "Search Console", "position": "Search Console", "social_views": "Instagram", "engagement": "Facebook/Instagram",
           "followers": "Facebook/Instagram", "ad_spend": "Annonceplatformene", "ad_leads": "Annonceplatformene", "ad_revenue": "Annonceplatformene",
           "ad_impressions": "Annonceplatformene", "ad_clicks": "Annonceplatformene", "cpl": "annonceudgift og annonceleads", "cac": "annonceudgift og nye kunder",
           "roas": "annonceomsætning", "roi": "annonceomsætning"}


async def put(db, day: date, channel: str, key: str, value: float, *, ref: str = "", campaign_id: int | None = None, source: str = "") -> None:
    row = await db.scalar(select(MkMetric).where(MkMetric.day == day, MkMetric.channel == channel, MkMetric.key == key, MkMetric.ref == ref))
    if row:
        row.value, row.source, row.campaign_id = float(value), source, campaign_id
    else:
        db.add(MkMetric(day=day, channel=channel, key=key, ref=ref, value=float(value), campaign_id=campaign_id, source=source))
        await db.flush()


def derive(v: dict) -> dict:
    """Afledte nøgletal. Mangler en af kilderne, eller divideres der med nul, er svaret None. Ren funktion."""
    def div(a, b):
        return round(a / b, 2) if a is not None and b else None
    spend = v.get("ad_spend")
    return {"cpl": div(spend, v.get("ad_leads")), "cac": div(spend, v.get("customers")), "roas": div(v.get("ad_revenue"), spend),
            "roi": round((v["ad_revenue"] - spend) / spend * 100, 1) if v.get("ad_revenue") is not None and spend else None}


def _bounds(start: date, end: date) -> tuple[datetime, datetime]:
    return datetime.combine(start, time.min, TZ), datetime.combine(end + timedelta(days=1), time.min, TZ)


async def totals(db, start: date, end: date, *, campaign_id: int | None = None, channel: str | None = None) -> dict:
    """Alle nøgletal for perioden. Sessionen afgør, om det er én virksomhed eller (scope ALL) alle brugerens."""
    q = select(MkMetric.key, func.sum(MkMetric.value), func.avg(MkMetric.value)).where(MkMetric.day >= start, MkMetric.day <= end).group_by(MkMetric.key)
    if campaign_id:
        q = q.where(MkMetric.campaign_id == campaign_id)
    if channel:
        q = q.where(MkMetric.channel == channel)
    out: dict = dict.fromkeys((*SUM, *LAST, *MEAN))
    for k, s, avg in (await db.execute(q)).all():
        if k in SUM:
            out[k] = round(s, 2)
        elif k in MEAN:
            out[k] = round(avg, 1)
    lq = select(MkMetric.business_id, MkMetric.channel, MkMetric.ref, MkMetric.value).where(MkMetric.key == "followers", MkMetric.day <= end) \
        .order_by(MkMetric.business_id, MkMetric.channel, MkMetric.ref, MkMetric.day.desc()).distinct(MkMetric.business_id, MkMetric.channel, MkMetric.ref)
    if not campaign_id:                                      # følgere hører ikke til en kampagne
        foll = [r[3] for r in (await db.execute(lq if not channel else lq.where(MkMetric.channel == channel))).all()]
        out["followers"] = sum(foll) if foll else None
    out |= {"leads": None, "customers": None, "revenue": None}
    if not channel:
        a, b = _bounds(start, end)
        dq = select(func.count()).select_from(MkDeal)
        if campaign_id:
            dq = dq.where(MkDeal.campaign_id == campaign_id)
        if await db.scalar(dq):                              # CRM er taget i brug → 0 er et rigtigt tal
            out["leads"] = await db.scalar(dq.where(MkDeal.created_at >= a, MkDeal.created_at < b))
            won = dq.where(MkDeal.stage == "won", MkDeal.won_at >= a, MkDeal.won_at < b)
            out["customers"] = await db.scalar(won)
            rev = select(func.sum(MkDeal.value_dkk)).where(MkDeal.stage == "won", MkDeal.won_at >= a, MkDeal.won_at < b)
            out["revenue"] = float(await db.scalar(rev.where(MkDeal.campaign_id == campaign_id) if campaign_id else rev) or 0) if out["customers"] else 0.0
    return out | derive(out)


def change(cur: dict, prev: dict) -> dict:
    return {k: round((v - prev[k]) / abs(prev[k]) * 100, 1) if v is not None and prev.get(k) else None for k, v in cur.items()}


async def report(db, days: int = 28, *, campaign_id: int | None = None, channel: str | None = None, end: date | None = None) -> dict:
    end = end or today()
    days = max(1, min(int(days), 366))
    start = end - timedelta(days=days - 1)
    cur = await totals(db, start, end, campaign_id=campaign_id, channel=channel)
    prev = await totals(db, start - timedelta(days=days), start - timedelta(days=1), campaign_id=campaign_id, channel=channel)
    ch = change(cur, prev)
    return {"from": start, "to": end, "days": days,
            "kpis": [{"key": k, "label": LABELS[k], "value": cur.get(k), "previous": prev.get(k), "change_pct": ch.get(k), "unit": UNITS.get(k, ""),
                      "lower_is_better": k in LOWER_IS_BETTER, "source": SOURCES.get(k, "Beregnet")} for k in LABELS]}


async def series(db, key: str, days: int = 28, *, end: date | None = None) -> list[dict]:
    if key not in (*SUM, *MEAN):
        raise ValueError("Der findes ingen daglig serie for det tal")
    end = end or today()
    agg = func.avg if key in MEAN else func.sum
    rows = (await db.execute(select(MkMetric.day, agg(MkMetric.value)).where(MkMetric.key == key, MkMetric.day > end - timedelta(days=days), MkMetric.day <= end)
                             .group_by(MkMetric.day).order_by(MkMetric.day))).all()
    return [{"day": d, "value": round(v, 2)} for d, v in rows]


async def by_channel(db, days: int = 28) -> list[dict]:
    start = today() - timedelta(days=days - 1)
    chans = (await db.scalars(select(MkMetric.channel).where(MkMetric.day >= start).distinct().order_by(MkMetric.channel))).all()
    return [{"channel": c, **{k: v for k, v in (await totals(db, start, today(), channel=c)).items() if v is not None}} for c in chans]


def as_text(rep: dict) -> str:
    def f(v, u):
        if v is None:
            return "ingen data"
        t = f"{v:,.2f}".rstrip("0").rstrip(".").replace(",", "§").replace(".", ",").replace("§", ".")
        return f"{t} {u}".strip()
    return f"Periode {rep['from']} til {rep['to']}, sammenlignet med de {rep['days']} dage før:\n" + "\n".join(
        f"- {k['label']}: {f(k['value'], k['unit'])}" + (f" ({k['change_pct']:+.0f} %)" if k["change_pct"] is not None else "") + f" [{k['source']}]"
        for k in rep["kpis"])


async def sync_google(db, user_id: int, property_id: int, days: int = 10) -> dict:
    """Daglige tal fra Search Console og GA4 for virksomhedens egen side + søgeordenes placeringer."""
    from app.infra.engines import google as G
    from app.marketing.models import MkKeyword
    gp = await G._load_prop(user_id, property_id)
    out = {"search": False, "analytics": False}
    end, start = today(), today() - timedelta(days=days)
    if gp.site_url and gp.gsc_conn_id:
        tok = await G._token(user_id, gp.gsc_conn_id)
        for r in G.gsc_rows(await G.gsc_query(tok, gp.site_url, G.gsc_body(str(start), str(end), ["date"], 100)), ["date"]):
            for k in ("clicks", "impressions", "position"):
                await put(db, date.fromisoformat(r["date"]), "google_search", k, r[k], source="Search Console")
        kws = {k.phrase.lower(): k for k in (await db.scalars(select(MkKeyword))).all()}
        if kws:
            for r in G.gsc_rows(await G.gsc_query(tok, gp.site_url, G.gsc_body(str(start), str(end), ["query"], 5000)), ["query"]):
                if kw := kws.get(r["query"].lower()):
                    pt = {"day": str(end), "position": round(r["position"], 1), "clicks": r["clicks"], "impressions": r["impressions"]}
                    kw.positions = [*[p for p in kw.positions or [] if p["day"] != pt["day"]], pt][-120:]
        out["search"] = True
    if gp.ga4_property and gp.ga4_conn_id:
        tok = await G._token(user_id, gp.ga4_conn_id)
        for r in G.ga4_rows(await G.ga4_report(tok, gp.ga4_property, G.ga4_body(str(start), str(end), ["date"], ["sessions", "keyEvents"], 100))):
            d = datetime.strptime(str(r["date"]), "%Y%m%d").date()
            await put(db, d, "website", "sessions", r.get("sessions", 0), source="GA4")
            await put(db, d, "website", "conversions", r.get("keyEvents", 0), source="GA4")
        out["analytics"] = True
    await db.commit()
    return out


async def sync_social(db) -> dict:
    """Følgere, engagement og kommentarer for virksomhedens egne konti. Det, platformen ikke tilbyder, siges ærligt."""
    from app.infra import runtime as R
    from app.infra.engines.social import GRAPH, _http
    from app.marketing import accounts as A
    from app.marketing.core import now
    from app.marketing.models import MkAccount, MkContent
    have = set((await db.scalars(select(MkAccount.platform))).all())
    out = {"followers": {}, "posts": 0, "new_comments": 0, "errors": [],
           "not_available": ["LinkedIn giver ikke tal eller kommentarer med adgangen til at skrive opslag"] if "linkedin" in have else []}
    for p in ("facebook", "instagram"):
        if p not in have:
            continue
        try:
            acc = await A.load(db, p)
            r = await _http("GET", f"{GRAPH}/{acc['page_id'] if p == 'facebook' else acc['ig_user_id']}", params={"fields": "followers_count", "access_token": acc["token"]})
            if r.status_code >= 300:
                raise R.TaskError(f"{p} svarede {r.status_code}: {r.text[:200]}")
            if (n := r.json().get("followers_count")) is not None:
                await put(db, today(), p, "followers", n, source=p.title())
                out["followers"][p] = n
            posts = (await db.scalars(select(MkContent).where(MkContent.platform == p, MkContent.status == "published").order_by(MkContent.id.desc()).limit(25))).all()
            for c in posts:
                ext = await _external_id(db, c)
                if not ext:
                    continue
                m = await _post_metrics(_http, GRAPH, p, ext, acc["token"])
                if m is None:
                    continue
                old = c.metrics or {}
                known = {x["id"] for x in old.get("comments_list") or []}
                out["new_comments"] += sum(1 for x in m["comments_list"] if x["id"] not in known)
                day = c.published_at.astimezone(TZ).date() if c.published_at else today()
                await put(db, day, p, "engagement", m["engagement"], ref=str(c.id), campaign_id=c.campaign_id, source=p.title())
                if m.get("views") is not None:
                    await put(db, day, p, "social_views", m["views"], ref=str(c.id), campaign_id=c.campaign_id, source=p.title())
                c.metrics = {**m, "at": now().isoformat()}
                out["posts"] += 1
        except R.TaskError as e:
            out["errors"].append(str(e)[:250])
    await db.commit()
    return out


async def _external_id(db, c) -> str:
    from app.db.models import SocialPublication
    return (await db.scalar(select(SocialPublication.external_id).where(SocialPublication.post_id == c.social_post_id,
                                                                       SocialPublication.status == "published"))) or "" if c.social_post_id else ""


async def _post_metrics(http, graph: str, platform: str, ext: str, token: str) -> dict | None:
    if platform == "facebook":
        r = await http("GET", f"{graph}/{ext}", params={"fields": "shares,reactions.summary(true).limit(0),comments.summary(true).limit(25){id,message,created_time}",
                                                       "access_token": token})
        if r.status_code >= 300:
            return None
        j = r.json()
        n = {"likes": ((j.get("reactions") or {}).get("summary") or {}).get("total_count", 0), "comments": ((j.get("comments") or {}).get("summary") or {}).get("total_count", 0),
             "shares": (j.get("shares") or {}).get("count", 0)}
        com = [{"id": x["id"], "text": str(x.get("message", ""))[:500], "at": x.get("created_time", "")} for x in (j.get("comments") or {}).get("data") or []]
        return {**n, "engagement": sum(n.values()), "views": None, "comments_list": com}
    r = await http("GET", f"{graph}/{ext}", params={"fields": "like_count,comments_count,comments.limit(25){id,text,timestamp}", "access_token": token})
    if r.status_code >= 300:
        return None
    j = r.json()
    n = {"likes": j.get("like_count", 0), "comments": j.get("comments_count", 0)}
    v = await http("GET", f"{graph}/{ext}/insights", params={"metric": "views", "access_token": token})
    views = None
    if v.status_code < 300 and (d := v.json().get("data")):
        views = ((d[0].get("values") or [{}])[0]).get("value")
    com = [{"id": x["id"], "text": str(x.get("text", ""))[:500], "at": x.get("timestamp", "")} for x in (j.get("comments") or {}).get("data") or []]
    return {**n, "engagement": sum(n.values()), "views": views, "comments_list": com}
