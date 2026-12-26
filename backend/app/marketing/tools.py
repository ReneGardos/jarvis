"""Medarbejdernes værktøjer. To regler gælder dem alle:

1. Virksomheden kommer fra opgaven (sessionen), aldrig fra modellens argumenter (SM-2).
2. Intet værktøj her udgiver, sender eller bruger penge. `mk_publish`, `mk_mailing` og `mk_ad` beder om det; `*_now`-værktøjerne udfører
   en godkendelse, står ikke på nogen agents liste og kræver, at brugeren selv er afsenderen.
"""
from __future__ import annotations

from datetime import datetime
from functools import wraps

from sqlalchemy import select

from app.core.policy import Risk
from app.db.tenant import tenant_of
from app.marketing import ads, analytics, content, core, crm, inbox, mailing, media, seo
from app.marketing import policy as POL
from app.marketing.models import (MkAd, MkAsset, MkBusiness, MkCampaign, MkComment, MkCompany, MkCompetitor, MkContent, MkDeal, MkKeyword, MkMailing, MkNote,
                                  MkSeoIssue)
from app.marketing.scope import business_of, business_session
from app.tools.framework import Tool


def _dt(v) -> datetime | None:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v))
    except ValueError as e:
        raise ValueError("Tidspunktet skal være som 2026-01-31T09:00") from e
    return d if d.tzinfo else d.replace(tzinfo=core.TZ)


def _int(v) -> int | None:
    try:
        return int(v) if v not in (None, "") else None
    except (TypeError, ValueError) as e:
        raise ValueError("Id'et skal være et tal") from e


def _list(v) -> list:
    return v if isinstance(v, list) else [x.strip() for x in str(v or "").split(",") if x.strip()]


def staff(fn):
    """Kun i en opgave, der er bundet til en virksomhed – og kun når nødstoppet er slået fra."""
    @wraps(fn)
    async def run(ctx, a):
        if business_of(ctx.db) is None:
            raise PermissionError("Værktøjet virker kun i en opgave for en virksomhed i SUCCESS MARKETING")
        b = await POL.ensure_running(ctx.db, tenant_of(ctx.db), business_of(ctx.db))
        return await fn(ctx, a, b)
    return run


@staff
async def _business(ctx, a, b):
    return {**{k: v for k, v in core.public(b).items() if v not in (None, "", [], {})}, "rammer": {
        "niveau": f"{b.level} ({POL.LEVELS[b.level]})", "annonceloft pr. dag": b.ad_daily_limit_dkk, "annonceloft pr. måned": b.ad_monthly_limit_dkk}}


@staff
async def _list_items(ctx, a, b):
    db, n = ctx.db, max(1, min(_int(a.get("limit")) or 20, 50))
    kind, cid = str(a.get("type") or "content"), ctx.db.info.get("mk_campaign")
    ids = [_int(x) for x in _list(a.get("ids"))][:30]

    async def rows(cls, *where):
        q = select(cls).where(*where).order_by(cls.id.desc()).limit(n)
        return (await db.scalars(q)).all()
    if kind == "content":
        w = [MkContent.id.in_(ids)] if ids else ([MkContent.campaign_id == cid] if cid else [])
        if a.get("status"):
            w.append(MkContent.status == a["status"])
        found = await rows(MkContent, *w)
        ctx.tainted = ctx.tainted or any(c.from_web for c in found)
        return [{"id": c.id, "type": c.kind, "platform": c.platform, "status": c.status, "titel": c.title, "tekst": c.body[:1800 if ids or cid else 500], "hashtags": c.hashtags,
                 "bemærkninger": (c.review or {}).get("notes", ""), "tidspunkt": str(c.scheduled_at or ""), "af": c.agent} for c in found]
    if kind in ("leads", "competitors"):                 # hentet udefra: det, der skrives på baggrund af det, mærkes
        ctx.tainted = True
    if kind == "leads":
        rs = await rows(MkDeal, *([MkDeal.stage == a["status"]] if a.get("status") else []))
        comp = {c.id: c for c in (await db.scalars(select(MkCompany).where(MkCompany.id.in_([d.company_id for d in rs if d.company_id] or [0])))).all()}
        return [{"id": d.id, "titel": d.title, "status": d.stage, "score": d.score, "opfølgning": str(d.follow_up_on or ""), "værdi": d.value_dkk,
                 "virksomhed": getattr(comp.get(d.company_id), "name", ""), "cvr": getattr(comp.get(d.company_id), "cvr", "")} for d in rs]
    if kind == "campaigns":
        return [{"id": c.id, "navn": c.name, "status": c.status, "fase": c.phase, "budget": c.budget_dkk, "kanaler": c.channels} for c in await rows(MkCampaign)]
    if kind == "competitors":
        return [{"navn": c.name, "side": c.website, "position": c.positioning[:400], "priser": c.prices[:300], "styrker": c.strengths[:300], "svagheder": c.weaknesses[:300],
                 "kilder": c.sources} for c in await rows(MkCompetitor)]
    if kind == "keywords":
        return [{"søgeord": k.phrase, "hensigt": k.intent, "side": k.page, "prioritet": k.priority, "seneste": (k.positions or [None])[-1]} for k in await rows(MkKeyword)]
    if kind == "assets":
        return [{"id": x.id, "titel": x.title, "type": x.kind, "status": x.status, "format": x.aspect, "prompt": x.prompt[:300]} for x in await rows(MkAsset)]
    if kind == "ads":
        return [ads.public(x) for x in await rows(MkAd)]
    if kind == "mailings":
        return [{"id": m.id, "navn": m.name, "emne": m.subject, "status": m.status, "tal": await mailing.stats(db, m)} for m in await rows(MkMailing)]
    if kind == "notes":
        notes = await rows(MkNote)
        ctx.tainted = ctx.tainted or any(x.from_web for x in notes)
        return [{"titel": x.title, "tekst": x.text[:800], "type": x.kind} for x in notes]
    raise ValueError("type skal være content, leads, campaigns, competitors, keywords, assets, ads, mailings eller notes")


@staff
async def _note(ctx, a, b):
    text = str(a.get("tekst") or "").strip()
    if len(text) < 5:
        raise ValueError("Skriv noget at gemme")
    ctx.db.add(MkNote(kind="decision" if a.get("type") == "decision" else "fact", title=str(a.get("titel") or "")[:200], text=text[:4000], by=ctx.agent, from_web=ctx.tainted))
    await ctx.db.commit()
    return "Gemt i virksomhedens viden"


@staff
async def _metrics(ctx, a, b):
    rep = await analytics.report(ctx.db, _int(a.get("days")) or 28, campaign_id=ctx.db.info.get("mk_campaign") if a.get("campaign") else None)
    return {"tal": analytics.as_text(rep), "pr. kanal": await analytics.by_channel(ctx.db, _int(a.get("days")) or 28)}


@staff
async def _strategy(ctx, a, b):
    text = str(a.get("tekst") or "").strip()
    if len(text) < 100:
        raise ValueError("Strategien er for kort. Medtag mål, målgruppe, budskab, kanaler, budgetfordeling og målepunkter.")
    ctx.db.add(MkNote(kind="strategy", title=str(a.get("titel") or f"Strategi {core.today():%d.%m.%Y}")[:200], text=text[:12000], by=ctx.agent, from_web=ctx.tainted))
    await ctx.db.commit()
    return "Strategien er gemt som forslag. Brugeren vælger, om den skal være virksomhedens gældende strategi."


@staff
async def _content(ctx, a, b):
    c = await content.save(ctx.db, kind=str(a.get("kind") or "post"), platform=str(a.get("platform") or ""), title=str(a.get("titel") or ""), body=str(a.get("tekst") or ""),
                           hashtags=_list(a.get("hashtags")), when=_dt(a.get("tidspunkt")), campaign_id=ctx.db.info.get("mk_campaign"), agent=ctx.agent,
                           from_web=ctx.tainted, content_id=_int(a.get("id")), media=[{"asset_id": _int(x)} for x in _list(a.get("asset_ids"))] if a.get("asset_ids") else None)
    return {"id": c.id, "status": "Gemt som kladde, version " + str(c.version), "næste": "Kvalitetskontrol"}


@staff
async def _review(ctx, a, b):
    ok = a.get("ok") is True or str(a.get("ok")).lower() in ("true", "ja", "1")
    c = await content.review(ctx.db, _int(a.get("id")) or 0, ok, str(a.get("bemærkninger") or ""), ctx.agent)
    return {"id": c.id, "status": content.STATUS[c.status]}


@staff
async def _publish(ctx, a, b):
    return await content.request_publish(ctx.db, b.user_id, _int(a.get("id")) or 0, _dt(a.get("tidspunkt")), ctx.agent)


@staff
async def _campaign(ctx, a, b):
    from app.marketing import campaigns
    c = await campaigns.create(ctx.db, {"name": a.get("navn"), "goal": a.get("mål"), "audience": a.get("målgruppe"), "geography": a.get("område"),
                                        "budget_dkk": a.get("budget"), "start_on": a.get("start"), "end_on": a.get("slut"), "channels": _list(a.get("kanaler"))})
    return {"id": c.id, "status": "Kampagnen er oprettet som kladde. Brugeren sætter produktionen i gang."}


@staff
async def _seo(ctx, a, b):
    from app.db.models import GoogleProperty
    issues = (await ctx.db.scalars(select(MkSeoIssue).where(MkSeoIssue.status.in_(("open", "approved"))).order_by(MkSeoIssue.priority.desc()).limit(25))).all()
    snap = {}
    if b.google_property_id:
        gp = await ctx.db.get(GoogleProperty, b.google_property_id)
        snap = {k: ((gp.snapshot or {}).get(k) or [])[:12] for k in ("queries", "striking_distance", "declining_queries", "low_ctr_pages")} if gp else {}
    return {"fund": [{"id": i.id, "side": i.url, "punkt": i.title, "detalje": i.detail[:300], "alvor": i.severity, "rettelse": i.fix[:200]} for i in issues],
            "google": snap or "Search Console er ikke forbundet for virksomheden", "schema": seo.schema(b)}


@staff
async def _keyword(ctx, a, b):
    items, saved = a.get("søgeord") if isinstance(a.get("søgeord"), list) else [a], 0
    for it in items[:30]:
        it = it if isinstance(it, dict) else {"ord": it}
        phrase = str(it.get("ord") or it.get("søgeord") or "").strip().lower()[:200]
        if len(phrase) < 2:
            continue
        k = await ctx.db.scalar(select(MkKeyword).where(MkKeyword.phrase == phrase))
        if k is None:
            k = MkKeyword(phrase=phrase, positions=[])
            ctx.db.add(k)
        k.intent, k.page = str(it.get("hensigt") or k.intent or "")[:40], str(it.get("side") or k.page or "")[:500]
        k.priority = max(1, min(3, _int(it.get("prioritet")) or 2))
        await ctx.db.flush()
        saved += 1
    await ctx.db.commit()
    return f"{saved} søgeord gemt"


@staff
async def _seo_fix(ctx, a, b):
    i, fix = await ctx.db.get(MkSeoIssue, _int(a.get("id")) or 0), str(a.get("rettelse") or "").strip()
    if i is None:
        raise LookupError("Punktet findes ikke. Brug et id fra mk_seo.")
    if not fix:
        raise ValueError("Skriv den færdige rettelse")
    if i.key == "title" and not 10 <= len(fix) <= 70:
        raise ValueError("En sidetitel skal være på 10-70 tegn")
    if i.key == "description" and not 70 <= len(fix) <= 160:
        raise ValueError("En beskrivelse til Google skal være på 70-160 tegn. Skriv kun selve teksten.")
    i.fix = fix[:4000]
    await ctx.db.commit()
    return "Rettelsen er gemt som forslag. Den lægges først på siden, når brugeren har godkendt den."


@staff
async def _asset(ctx, a, b):
    kind = str(a.get("kind") or "image")
    if kind not in ("image", "video"):
        raise ValueError("kind skal være image eller video")
    prompt = str(a.get("prompt") or "").strip()
    if len(prompt) < 15:
        raise ValueError("Beskriv motivet mere præcist")
    x = await media.add(ctx.db, title=str(a.get("titel") or "")[:200], kind=kind, prompt=prompt, aspect=str(a.get("format") or ("9:16" if kind == "video" else "1:1")),
                        campaign_id=ctx.db.info.get("mk_campaign"), agent=ctx.agent)
    return {"id": x.id, "status": "Bestilt. Billedet eller videoen er ikke lavet endnu; det sker i Creative Studio."}


@staff
async def _ad(ctx, a, b):
    x = await ads.save(ctx.db, {"platform": a.get("platform"), "name": a.get("navn"), "objective": a.get("mål"), "audience": a.get("målgruppe"),
                                "variants": a.get("varianter") if isinstance(a.get("varianter"), list) else None, "landing_url": a.get("landingsside"),
                                "daily_budget_dkk": a.get("dagsbudget"),
                                **({"setup": {"keywords": _list(a.get("søgeord")), "places": _list(a.get("byer"))}} if a.get("søgeord") or a.get("byer") else {})}, agent=ctx.agent, campaign_id=ctx.db.info.get("mk_campaign"), ad_id=_int(a.get("id")))
    why = await ads.budget_problem(ctx.db, b, x, x.daily_budget_dkk)
    return {"id": x.id, "status": "Gemt som kladde. Kun brugeren kan starte annoncen.", "mangler": ads.adbuild.missing(x), **({"bemærk": why} if why else {})}


@staff
async def _cvr(ctx, a, b):
    r = await crm.cvr_lookup(str(a.get("q") or ""))
    return r or "Ikke fundet i CVR"


@staff
async def _lead(ctx, a, b):
    d, new = await crm.add_lead(ctx.db, {"name": a.get("navn"), "cvr": a.get("cvr"), "industry": a.get("branche"), "city": a.get("by"), "address": a.get("adresse"),
                                         "website": a.get("hjemmeside"), "phone": a.get("telefon"), "employees": a.get("ansatte"), "ad_protected": a.get("reklamebeskyttet"),
                                         "source": a.get("kilde"), "category": a.get("kategori"), "note": a.get("hvorfor")}, by=ctx.agent,
                                campaign_id=ctx.db.info.get("mk_campaign"), wanted=" ".join([*(b.audiences or []), str(a.get("kategori") or "")]), area=b.geography)
    return {"id": d.id, "ny": new, "score": d.score, "hvorfor": d.score_why}


@staff
async def _deal(ctx, a, b):
    did, raw = _int(a.get("id")) or 0, {}
    for k, v in (("stage", "status"), ("follow_up_on", "opfølgning"), ("category", "kategori")):
        if a.get(v):
            raw[k] = a[v]
    d = await crm.update_deal(ctx.db, did, raw, by=ctx.agent)
    if a.get("note"):
        await crm.add_activity(ctx.db, did, "note", str(a["note"]), by=ctx.agent)
    return {"id": d.id, "status": d.stage, "opfølgning": str(d.follow_up_on or "")}


@staff
async def _mailing(ctx, a, b):
    if a.get("send"):
        return await mailing.request_send(ctx.db, b.user_id, _int(a.get("id")) or 0, ctx.agent)
    m = await mailing.save(ctx.db, {"kind": a.get("kind") or "newsletter", "name": a.get("navn"), "subject": a.get("emne"), "subject_b": a.get("emne_b"), "body": a.get("tekst"),
                                    "segment": _list(a.get("segment")) if a.get("segment") else None, "flow_delay_days": _int(a.get("dage"))}, agent=ctx.agent,
                           campaign_id=ctx.db.info.get("mk_campaign"), mailing_id=_int(a.get("id")))
    return {"id": m.id, "status": "Gemt som kladde", "modtagere med samtykke lige nu": len(await mailing.audience(ctx.db, m)) if m.kind != "template" else None}


@staff
async def _competitor(ctx, a, b):
    name = str(a.get("navn") or "").strip()[:200]
    src = [s for s in _list(a.get("kilder")) if str(s).startswith("http")][:10]
    if len(name) < 2 or not src:
        raise ValueError("Angiv konkurrentens navn og mindst én kildeadresse")
    c = await ctx.db.scalar(select(MkCompetitor).where(MkCompetitor.name == name))
    if c is None:
        c = MkCompetitor(name=name)
        ctx.db.add(c)
    c.sources, c.website = src, str(a.get("hjemmeside") or c.website or "")[:300]
    for f, k in (("positioning", "position"), ("prices", "priser"), ("strengths", "styrker"), ("weaknesses", "svagheder")):
        if a.get(k):
            setattr(c, f, str(a[k])[:3000])
    await ctx.db.commit()
    return f"{name} er gemt"


@staff
async def _report(ctx, a, b):
    text = str(a.get("tekst") or "").strip()
    if len(text) < 50:
        raise ValueError("Rapporten er tom")
    ctx.db.add(MkNote(kind="report", title=str(a.get("titel") or f"Rapport {core.today():%d.%m.%Y}")[:200], text=text[:20000], by=ctx.agent))
    await ctx.db.commit()
    return "Rapporten er gemt"


@staff
async def _comments(ctx, a, b):
    ctx.tainted = True                                   # skrevet af fremmede
    rows = (await ctx.db.scalars(select(MkComment).where(MkComment.status == "new", MkComment.suggestion == "").order_by(MkComment.at.desc()).limit(20))).all()
    return [{"id": c.id, "platform": c.platform, "opslag": c.post_text, "fra": c.author, "kommentar": c.text[:1000]} for c in rows] or "Ingen nye kommentarer uden forslag"


@staff
async def _reply(ctx, a, b):
    await inbox.suggest(ctx.db, _int(a.get("id")) or 0, str(a.get("svar") or ""), ctx.agent)
    return "Gemt som forslag. Brugeren sender det selv."


# ------------------------------------------------------------------ udførelse af en godkendelse
def approved(fn):
    """Kun via `execute_approval`: brugeren er afsender, og virksomheden står i den godkendelse, serveren selv oprettede."""
    @wraps(fn)
    async def run(ctx, a):
        from app.db.session import SessionLocal
        if ctx.actor != "user" or not ctx.approval_id:
            raise PermissionError("Kun en godkendelse fra brugeren kan udføre det her")
        uid = tenant_of(ctx.db)
        async with business_session(SessionLocal, uid, int(a.get("_business") or 0)) as db:
            if await db.get(MkBusiness, int(a.get("_business") or 0)) is None:
                raise LookupError("Virksomheden findes ikke")
            return await fn(db, uid, a, ctx.approval_id)
    return run


@approved
async def _publish_now(db, uid, a, apid):
    c = await db.get(MkContent, int(a["content_id"]))
    return await content.publish(db, uid, int(a["content_id"]), c.scheduled_at if c else None, basis=f"approval:{apid}", version=int(a["version"]), approval_id=apid)


@approved
async def _mailing_now(db, uid, a, apid):
    return await mailing.start(db, uid, int(a["mailing_id"]), basis=f"approval:{apid}", approval_id=apid)


@approved
async def _ad_now(db, uid, a, apid):
    return await ads.start(db, uid, int(a["ad_id"]), float(a["daily_budget_dkk"]), basis=f"approval:{apid}", approval_id=apid)


@approved
async def _seo_now(db, uid, a, apid):
    return await seo.apply(db, uid, int(a["issue_id"]), str(a["fix"]), f"approval:{apid}")


def register(registry) -> None:
    def add(name, desc, params, fn, risk=Risk.WRITE_LOCAL, taints=False):
        registry.register(Tool(name, desc, params, risk, fn, taints, staging=risk == Risk.WRITE_LOCAL))
    add("mk_business", "Virksomhedens fulde profil, brand og rammer.", {}, _business, Risk.READ)
    add("mk_list", "Se det, bureauet allerede har lavet for virksomheden.", {"type": "content|leads|campaigns|competitors|keywords|assets|ads|mailings|notes", "status": "valgfri",
        "ids": "[id] for bestemte tekster (valgfri)", "limit": "standard 20"}, _list_items, Risk.READ)
    add("mk_note", "Gem en oplysning eller beslutning, kollegerne skal kende.", {"titel": "kort", "tekst": "1-5 sætninger", "type": "fact|decision"}, _note)
    add("mk_metrics", "Målte nøgletal med ændring og kilde. 'Ingen data' betyder, at kilden ikke er forbundet.", {"days": "standard 28", "campaign": "true for kun kampagnen"},
        _metrics, Risk.READ)
    add("mk_strategy", "Gem en færdig strategi som forslag.", {"titel": "", "tekst": "hele strategien i markdown"}, _strategy)
    add("mk_content", "Gem en færdig tekst som kladde. Med id rettes en eksisterende.", {"kind": "post|reel|article|landing|ad_copy|product|quote|script",
        "platform": "facebook|instagram|linkedin|wordpress eller tom", "titel": "", "tekst": "den færdige tekst", "hashtags": "[ord]", "tidspunkt": "2026-01-31T09:00 (valgfri)",
        "asset_ids": "[id fra mediebiblioteket] (valgfri)", "id": "ret denne kladde (valgfri)"}, _content)
    add("mk_review", "Bedøm en kladde: ok=true eller false med præcise bemærkninger.", {"id": "kladdens id", "ok": "true|false", "bemærkninger": "hvad skal rettes"}, _review)
    add("mk_publish", "Bed om at få en kontrolleret tekst udgivet. Virksomhedens regler afgør, om brugeren først skal godkende.", {"id": "kladdens id",
        "tidspunkt": "2026-01-31T09:00 (valgfri)"}, _publish)
    add("mk_campaign", "Opret en kampagne som kladde.", {"navn": "", "mål": "", "målgruppe": "", "område": "", "budget": "kr. i alt", "start": "YYYY-MM-DD", "slut": "YYYY-MM-DD",
        "kanaler": "[facebook, instagram, linkedin, email, website, meta_ads, google_ads, linkedin_ads]"}, _campaign)
    add("mk_seo", "SEO-fund på virksomhedens side, rigtige søgetal fra Google (hvis forbundet) og færdigt schema markup.", {}, _seo, Risk.READ, True)
    add("mk_keyword", "Gem søgeord.", {"søgeord": '[{"ord":"","hensigt":"købe|vide|finde","side":"adresse (valgfri)","prioritet":1}]'}, _keyword)
    add("mk_seo_fix", "Gem en færdig rettelse til et SEO-fund.", {"id": "fundets id fra mk_seo", "rettelse": "den færdige tekst eller kode"}, _seo_fix)
    add("mk_asset", "Bestil et billede eller en video til mediebiblioteket.", {"kind": "image|video", "titel": "", "prompt": "motivet på engelsk (video: manuskript og scener)",
        "format": "1:1|4:5|9:16|16:9"}, _asset)
    add("mk_ad", "Gem en annoncekladde.", {"platform": "meta|google|linkedin", "navn": "", "mål": "leads|traffic|sales|awareness|engagement", "målgruppe": "",
        "varianter": '[{"headline":"","text":"","cta":""}] mindst to', "landingsside": "https://…", "søgeord": "[ord] til Google", "byer": "[danske byer] (tom = hele Danmark)", "dagsbudget": "kr.", "id": "ret denne (valgfri)"}, _ad)
    add("mk_cvr", "Slå en virksomhed op i CVR på navn eller nummer.", {"q": "navn eller CVR-nummer"}, _cvr, Risk.READ, True)
    add("mk_lead", "Registrér en virksomhed som lead. Kun virksomhedsoplysninger, altid med kilde.", {"navn": "", "cvr": "", "branche": "", "by": "", "adresse": "", "hjemmeside": "",
        "telefon": "virksomhedens nummer", "ansatte": "tal", "reklamebeskyttet": "true|false fra mk_cvr", "kategori": "", "hvorfor": "hvorfor passer de", "kilde": "adresse eller CVR"}, _lead)
    add("mk_deal", "Flyt et lead i pipelinen, sæt opfølgning eller skriv en note.", {"id": "leadets id", "status": "new|qualified|contacted|meeting|quote", "opfølgning": "YYYY-MM-DD",
        "kategori": "", "note": ""}, _deal)
    add("mk_mailing", "Gem et nyhedsbrev eller et flow som kladde, eller bed om at få det sendt (send=true og id).", {"kind": "newsletter|campaign|template|flow", "navn": "", "emne": "",
        "emne_b": "til A/B-test (valgfri)", "tekst": "{navn} indsættes automatisk", "segment": "[tags] (valgfri)", "dage": "flow: dage efter tilmelding", "id": "", "send": "true"}, _mailing)
    add("mk_competitor", "Gem en konkurrent med kilder.", {"navn": "", "hjemmeside": "", "position": "", "priser": "eller 'ikke oplyst'", "styrker": "", "svagheder": "", "kilder": "[adresser]"},
        _competitor)
    add("mk_comments", "Nye kommentarer på virksomhedens opslag, der mangler et svarforslag.", {}, _comments, Risk.READ, True)
    add("mk_reply", "Gem et forslag til svar på en kommentar. Det sendes ikke.", {"id": "kommentarens id fra mk_comments", "svar": "det færdige svar"}, _reply)
    add("mk_report", "Gem en rapport.", {"titel": "", "tekst": "markdown"}, _report)
    for name, desc, fn, risk in (("mk_publish_now", "Udgiv det godkendte indhold.", _publish_now, Risk.EXTERNAL), ("mk_mailing_now", "Send den godkendte mail.", _mailing_now, Risk.EXTERNAL),
                                 ("mk_ad_now", "Start den godkendte annonce.", _ad_now, Risk.CONSEQUENTIAL), ("mk_seo_now", "Læg den godkendte rettelse på hjemmesiden.", _seo_now, Risk.EXTERNAL)):
        add(name, desc, {}, fn, risk)
