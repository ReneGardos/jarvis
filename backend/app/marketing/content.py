"""Indhold: kladde → kvalitetskontrol → godkendelse → planlagt → udgivet. Udgivelse går gennem den fælles sociale motor.

Dobbeltudgivelse er umulig på to niveauer: ét indhold har ét `SocialPost`, og `social_publications` er unik pr. opslag og platform.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta

from sqlalchemy import func, select

from app.db.models import SocialPost, SocialPublication
from app.infra import runtime as R
from app.marketing import approvals as AP
from app.marketing import policy as POL
from app.marketing.core import TZ, now
from app.marketing.models import MkAsset, MkContent

KINDS = {"post": "Opslag", "reel": "Reel", "article": "Artikel", "landing": "Landingsside", "ad_copy": "Annoncetekst",
         "product": "Produktbeskrivelse", "quote": "Tilbud", "script": "Manuskript"}
PLATFORMS = ("facebook", "instagram", "linkedin", "wordpress", "")
EDITABLE = ("draft", "changes", "reviewed", "awaiting", "failed")
STATUS = {"draft": "Kladde", "changes": "Skal rettes", "reviewed": "Kontrolleret", "awaiting": "Afventer dig", "scheduled": "Planlagt",
          "published": "Udgivet", "failed": "Fejlet", "uncertain": "Uvist – tjek platformen", "ready": "Klar til at indsætte"}
MAX_CHARS = {"facebook": 63206, "instagram": 2200, "linkedin": 3000}


def problem(kind: str, platform: str, title: str, body: str) -> str:
    """Formelle krav, der kan tjekkes uden AI. Ren funktion."""
    if kind not in KINDS:
        return f"Ukendt type. Vælg en af: {', '.join(KINDS)}"
    if platform not in PLATFORMS:
        return "Ukendt platform. Vælg facebook, instagram, linkedin eller wordpress"
    if not (body or "").strip():
        return "Teksten er tom"
    if kind in ("post", "reel") and platform not in ("facebook", "instagram", "linkedin"):
        return "Et opslag skal have en platform"
    if kind == "reel" and platform != "instagram":
        return "Reels udgives på Instagram"
    if kind == "post" and len(body) > MAX_CHARS.get(platform, 10 ** 6):
        return f"Teksten er for lang til {platform} (højst {MAX_CHARS[platform]} tegn)"
    return ""


def publishable(c: MkContent) -> str:
    """'' hvis API'et kan udgive indholdet, ellers forklaringen."""
    if c.kind == "article" and c.platform == "linkedin":
        return "LinkedIns API kan ikke udgive artikler. Læg den på hjemmesiden, og del den derfra som opslag, eller kopiér teksten ind på LinkedIn."
    if c.kind in ("post", "reel") and c.platform in ("facebook", "instagram", "linkedin"):
        return ""
    if c.platform == "wordpress" and c.kind in ("article", "landing"):
        return ""
    return "Den slags indhold udgives ikke direkte"


def public(c: MkContent) -> dict:
    keys = ("id", "campaign_id", "kind", "platform", "title", "body", "hashtags", "media", "status", "review", "version", "from_web", "agent",
            "scheduled_at", "published_at", "url", "error", "metrics", "created_at", "updated_at")
    return {k: getattr(c, k) for k in keys} | {"status_name": STATUS.get(c.status, c.status), "kind_name": KINDS.get(c.kind, c.kind),
                                               "blocked": publishable(c), "versions": len(c.history or [])}


async def save(db, *, kind: str, platform: str = "", title: str = "", body: str = "", hashtags=None, media=None, campaign_id=None,
               when: datetime | None = None, agent: str = "", from_web: bool = False, content_id: int | None = None) -> MkContent:
    from app.infra.engines.social import hashtags as clean_tags
    platform = (platform or "").lower().strip()
    if why := problem(kind, platform, title, body):
        raise ValueError(why)
    tags = clean_tags("", [str(t) for t in hashtags or []], limit=15)
    if content_id:
        c = await db.get(MkContent, content_id)
        if c is None:
            raise LookupError("Indholdet findes ikke")
        if c.status not in EDITABLE:
            raise ValueError("Indholdet er planlagt eller udgivet og kan ikke ændres. Lav en ny version.")
        c.history = [*(c.history or []), {"version": c.version, "title": c.title, "body": c.body, "at": now().isoformat(), "by": c.agent or "user"}][-20:]
        c.version += 1
        await AP.close(db, c.business_id, "mk_publish_now", {"content_id": c.id}, "rejected")     # et ja gælder kun den tekst, der blev set
        c.kind, c.platform = kind, platform
    else:
        c = MkContent(kind=kind, platform=platform, campaign_id=campaign_id, version=1, history=[], metrics={}, media=[])
        db.add(c)
    c.title, c.body, c.hashtags, c.status, c.review = title.strip()[:300], body.strip()[:60000], tags, "draft", {}
    c.from_web, c.agent, c.error = bool(from_web), agent, ""
    if media is not None:
        c.media = media[:10]
    if when:
        c.scheduled_at = when
    await db.commit()
    return c


async def review(db, content_id: int, ok: bool, notes: str, by: str) -> MkContent:
    c = await db.get(MkContent, content_id)
    if c is None:
        raise LookupError("Indholdet findes ikke")
    if c.status not in ("draft", "changes", "reviewed"):
        raise ValueError("Kun kladder kan kvalitetskontrolleres")
    if c.agent and c.agent == by:
        raise PermissionError("En medarbejder kan ikke godkende sit eget arbejde")
    if not ok and not notes.strip():
        raise ValueError("Skriv hvad der skal rettes")
    c.status, c.review = "reviewed" if ok else "changes", {"ok": ok, "notes": notes[:2000], "by": by, "version": c.version, "at": now().isoformat()}
    await db.commit()
    return c


async def media_for(db, c: MkContent) -> list[dict]:
    """Aktiver → det, den sociale motor forstår. Kun godkendte aktiver må ud."""
    from app.marketing.media import public_url
    out = []
    for m in c.media or []:
        if not m.get("asset_id"):
            continue
        a = await db.get(MkAsset, int(m["asset_id"]))
        if a is None or a.status != "approved":
            raise ValueError("Et billede eller en video er ikke godkendt endnu")
        if a.media_project_id:
            out.append({"project_id": a.media_project_id, "kind": a.kind})
        else:
            url = public_url(a)
            if not url:
                raise ValueError("Mediet mangler en offentlig adresse. Sæt PUBLIC_API_URL på serveren, eller brug en https-adresse.")
            out.append({"kind": "video" if a.kind == "video" else "image", "url": url})
    return out


async def published_today(db, *, auto_only: bool = True) -> int:
    start = now().astimezone(TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    rows = (await db.scalars(select(MkContent).where(MkContent.updated_at >= start, MkContent.status.in_(("scheduled", "published", "uncertain"))))).all()
    return sum(1 for c in rows if not auto_only or str((c.review or {}).get("basis", "")).startswith("standing:"))


async def request_publish(db, user_id: int, content_id: int, when: datetime | None, by: str) -> dict:
    """En medarbejder (eller dagsplanen) vil udgive. Politikken afgør: enten sættes det i kø, eller også spørges brugeren."""
    c = await db.get(MkContent, content_id)
    if c is None:
        raise LookupError("Indholdet findes ikke")
    b = await POL.ensure_running(db, user_id, c.business_id)
    if why := publishable(c):
        raise ValueError(why)
    if c.status in ("scheduled", "published", "uncertain"):
        return {"status": c.status, "message": "Indholdet er allerede planlagt eller udgivet"}
    if c.status == "changes":
        raise ValueError("Kvalitetskontrollen har bedt om rettelser")
    await _precheck(db, c)
    channel = "website" if c.platform == "wordpress" else c.platform
    reviewed = c.status == "reviewed" and (c.review or {}).get("version") == c.version
    v = POL.decide(b.level, b.policy, "publish", channel, reviewed=reviewed, from_web=c.from_web, done_today=await published_today(db))
    if when:
        c.scheduled_at = when
    if v.auto:
        return await publish(db, user_id, c.id, c.scheduled_at, basis=f"standing:level{b.level}", actor=by)
    c.status = "awaiting"
    a = await AP.ask(db, b, "mk_publish_now", {"content_id": c.id, "version": c.version},
                     f"udgiv {KINDS[c.kind].lower()} på {c.platform}: \"{(c.title or c.body)[:120]}\"", v.why, by)
    return {"status": "awaiting", "approval_id": a.id, "message": f"Afventer brugerens godkendelse. {v.why}."}


async def _precheck(db, c: MkContent) -> None:
    from app.infra.engines.social import check_media
    if c.platform == "wordpress":
        return
    items = await media_for(db, c)
    try:
        check_media(c.platform, items)
    except R.TaskError as e:
        raise ValueError(str(e)) from e
    if c.kind == "reel" and not any(m["kind"] == "video" for m in items):
        raise ValueError("Et Reel kræver en færdig, godkendt video fra mediebiblioteket")


async def publish(db, user_id: int, content_id: int, when: datetime | None, *, basis: str, actor: str = "user", version: int | None = None,
                  approval_id: int | None = None) -> dict:
    """Sæt udgivelsen i kø. Kaldes kun med et ja: brugerens eget tryk, en godkendelse eller en frigivet kanal."""
    from app.infra.service import enqueue
    from app.services.audit import audit
    c = await db.scalar(select(MkContent).where(MkContent.id == content_id).with_for_update())
    if c is None:
        raise LookupError("Indholdet findes ikke")
    b = await POL.ensure_running(db, user_id, c.business_id)
    if version is not None and version != c.version:
        raise ValueError("Indholdet er ændret, siden du blev spurgt. Se den nye version, og godkend igen.")
    if why := publishable(c):
        raise ValueError(why)
    if c.status in ("scheduled", "published", "uncertain"):
        raise ValueError(f"Indholdet kan ikke udgives igen ({STATUS[c.status].lower()})")
    await _precheck(db, c)
    if when and when.tzinfo is None:
        when = when.replace(tzinfo=TZ)
    if when and when < now() - timedelta(minutes=1):
        when = None
    if c.platform == "wordpress":
        kind, payload, key = "mk.website", {"business_id": b.id, "content_id": c.id}, f"mk-web-{c.id}-v{c.version}"
    else:
        post = await db.get(SocialPost, c.social_post_id) if c.social_post_id else None
        if post is None:
            post = SocialPost(platforms=[c.platform], mk_business_id=b.id, profile=b.name, media=[], variants={})
            db.add(post)
        old = (await db.scalars(select(SocialPublication).where(SocialPublication.post_id == post.id))).all() if post.id else []
        if any(p.status in ("published", "publishing", "uncertain") for p in old):
            raise ValueError("Et tidligere forsøg kan være nået frem. Tjek platformen, før du prøver igen.")
        from app.infra.engines.social import caption_for
        post.title, post.body, post.media = c.title[:200], c.body, await media_for(db, c)
        post.variants = {c.platform: {"text": caption_for(c.platform, c.body, list(c.hashtags or [])), "title": c.title}}
        post.status, post.approved_at, post.scheduled_at = "scheduled", now(), when
        await db.flush()
        c.social_post_id = post.id
        kind, payload, key = "social.publish", {"post_id": post.id, "platform": c.platform}, f"mk-pub-{post.id}-v{c.version}"
    n = int((c.review or {}).get("tries") or 0) + 1
    c.status, c.error, c.scheduled_at = "scheduled", "", when
    c.review = {**(c.review or {}), "basis": basis, "tries": n}
    await AP.close(db, b.id, "mk_publish_now", {"content_id": c.id}, keep=approval_id)
    # enqueue gemmer i samme transaktion: enten findes både "planlagt" og opgaven, eller ingen af dem
    t, _ = await enqueue(db, user_id, kind, payload, title=f"{b.name}: {c.title or c.body[:60]}", idempotency_key=f"{key}-{n}", run_after=when, approved=True)
    await db.commit()
    await audit(db, actor, "marketing.publish", f"mk:{b.id} content:{c.id}", basis, details={"platform": c.platform, "when": str(when or "nu")})
    return {"status": "scheduled", "task_id": t.id, "message": "Planlagt" if when else "Udgives nu"}


async def on_publication(user_id: int, post_id: int) -> None:
    """Kaldes af den sociale motor, når en udgivelse skifter tilstand."""
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.marketing.scope import business_session
    async with user_session(SessionLocal, user_id) as db:
        post = await db.get(SocialPost, post_id)
        pub = await db.scalar(select(SocialPublication).where(SocialPublication.post_id == post_id).order_by(SocialPublication.id.desc()))
    if not post or not post.mk_business_id or not pub:
        return
    async with business_session(SessionLocal, user_id, post.mk_business_id) as db:
        c = await db.scalar(select(MkContent).where(MkContent.social_post_id == post_id))
        if c is None:
            return
        c.status = {"published": "published", "failed": "failed", "uncertain": "uncertain"}.get(pub.status, "scheduled")
        c.url, c.error, c.published_at = pub.url or c.url, pub.error or "", pub.published_at
        await db.commit()


async def on_failure(user_id: int, post_id: int, err: R.TaskError, *, last: bool) -> None:
    """Udgivelsen fejlede. Kan den prøves igen af sig selv, bliver den stående som planlagt; ellers vises fejlen på indholdet."""
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.marketing.scope import business_session
    async with user_session(SessionLocal, user_id) as db:
        post = await db.get(SocialPost, post_id)
    if not post or not post.mk_business_id:
        return
    async with business_session(SessionLocal, user_id, post.mk_business_id) as db:
        c = await db.scalar(select(MkContent).where(MkContent.social_post_id == post_id))
        if c is None or c.status == "published":
            return
        c.error = str(err)[:1000]
        if err.kind == "uncertain":
            c.status = "uncertain"
        elif last:
            c.status = "failed"
        await db.commit()


async def cancel_scheduled(db, user_id: int, content_id: int | None = None) -> int:
    """Træk planlagte udgivelser tilbage (nødstop eller fortryd). Det, der allerede er ved at blive sendt, kan ikke trækkes tilbage."""
    from app.db.models import InfraTask
    from app.infra.service import control
    q = select(MkContent).where(MkContent.status == "scheduled")
    n = 0
    for c in (await db.scalars(q if content_id is None else q.where(MkContent.id == content_id))).all():
        prefix = f"x:mk-web-{c.id}-v" if c.platform == "wordpress" else f"x:mk-pub-{c.social_post_id}-v"
        tasks = (await db.scalars(select(InfraTask).where(InfraTask.idempotency_key.startswith(prefix)))).all()
        if any(t.status == R.RUNNING for t in tasks):
            continue
        for t in tasks:
            if t.status not in R.TERMINAL:
                await control(db, t, "cancel")
        c.status = "reviewed" if (c.review or {}).get("ok") else "draft"
        n += 1
    await db.commit()
    return n


async def move(db, user_id: int, content_id: int, when: datetime | None) -> MkContent:
    """Brugeren flytter indholdet i kalenderen. Er det planlagt, flyttes selve udgivelsen med; ellers er det kun datoen."""
    c = await db.get(MkContent, content_id)
    if c is None:
        raise LookupError("Indholdet findes ikke")
    if when and when.tzinfo is None:
        when = when.replace(tzinfo=TZ)
    if c.status == "scheduled":
        if when is None or when <= now():
            raise ValueError("Planlagt indhold kan kun flyttes til et tidspunkt i fremtiden")
        version = c.version
        await _precheck(db, c)                       # hellere sige nej, før den gamle tid er trukket tilbage
        if not await cancel_scheduled(db, user_id, content_id):
            raise ValueError("Opslaget er ved at blive sendt og kan ikke flyttes")
        await publish(db, user_id, content_id, when, basis="user", version=version)
    elif c.status in EDITABLE:
        c.scheduled_at = when
        await db.commit()
    else:
        raise ValueError("Udgivet indhold kan ikke flyttes")
    return c


async def share(db, content_id: int, platform: str = "linkedin") -> MkContent:
    """En artikel, der er udgivet på hjemmesiden → en kladde til et opslag, som linker til den."""
    c = await db.get(MkContent, content_id)
    if c is None:
        raise LookupError("Indholdet findes ikke")
    if c.kind not in ("article", "landing") or c.status != "published" or not c.url.startswith("https://"):
        raise ValueError("Kun en artikel eller side, der er udgivet på hjemmesiden, kan deles")
    lead = next((re.sub(r"[*_`]", "", x).strip() for x in c.body.split("\n") if x.strip() and not re.match(r"\s*(#|[-*] )", x)), "")
    body = "\n\n".join(x for x in (c.title, lead if len(lead) <= 600 else lead[:600].rsplit(" ", 1)[0] + " …", c.url) if x)
    return await save(db, kind="post", platform=platform, title=c.title, body=body, hashtags=c.hashtags, campaign_id=c.campaign_id, from_web=c.from_web)


async def overview(db) -> dict:
    rows = (await db.execute(select(MkContent.status, func.count()).group_by(MkContent.status))).all()
    return {s: n for s, n in rows}
