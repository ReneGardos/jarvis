"""Kampagnemotoren: research → strategi → budgetplan → indhold → kvalitetskontrol → godkendelse → publicering → overvågning →
optimering → rapport. Selve arbejdet er en JARVIS-plan med faste trin; flere kampagner kan køre samtidig.
"""
from __future__ import annotations

from datetime import datetime, time, timedelta

from sqlalchemy import select

from app.marketing.core import TZ, now, today
from app.marketing.models import MkCampaign, MkContent, MkDeal, MkTask
from app.orchestration import plan as P

PHASES = {"research": "Research", "strategy": "Strategi", "budget": "Budgetplan", "content": "Indhold", "qa": "Kvalitetskontrol", "approval": "Godkendelse",
          "publish": "Publicering", "monitor": "Overvågning", "optimise": "Optimering", "report": "Rapport"}
STATUS = {"draft": "Kladde", "working": "I produktion", "approval": "Afventer dig", "running": "Kører", "paused": "På pause", "finished": "Afsluttet",
          "failed": "Fejlet"}
CHANNELS = ("facebook", "instagram", "linkedin", "email", "website", "meta_ads", "google_ads", "linkedin_ads")
SOCIAL = ("facebook", "instagram", "linkedin")
STEP_PHASE = {"research": "research", "search": "research", "strategy": "strategy", "budget": "budget", "copy": "content", "posts": "content", "visuals": "content",
              "video": "content", "qa": "qa"}


def steps(c) -> list[dict]:
    """De faste trin for kampagnens kanaler. Uafhængige trin kan køre samtidig. Ren funktion."""
    ch, social = set(c.channels or []), [x for x in c.channels or [] if x in SOCIAL]
    ads = [x for x in c.channels or [] if x.endswith("_ads")]
    s = [P.new_step("research", "mk_competitor", "Find de vigtigste 3-5 konkurrenter for kampagnens mål og område. Læs deres egne sider, og gem hver med mk_competitor."),
         P.new_step("search", "mk_seo", "Find 8-15 søgeord, som målgruppen bruger, med hensigt. Gem dem med mk_keyword. Brug rigtige søgetal fra mk_seo, hvis de findes."),
         P.new_step("strategy", "mk_strategy", "Lav kampagnens strategi: målgruppe, ét hovedbudskab, tilbud, kanalernes roller, plan uge for uge og målepunkter. "
                    "Gem den med mk_strategy.", ["research", "search"]),
         P.new_step("budget", "mk_ads", f"Fordel kampagnens budget på {c.budget_dkk:.0f} kr. på kanaler, og begrund det. "
                    + (f"Gem mindst én annoncekladde med to varianter pr. platform ({', '.join(ads)}) med mk_ad. Hold dagsbudgettet inden for lofterne." if ads
                       else "Der er ikke valgt annoncekanaler, så lav ingen annoncer."), ["strategy"])]
    make = []
    if ch & {"website", "email"} or ads or not social:
        s.append(P.new_step("copy", "mk_copy", "Skriv kampagnens tekster" + (": en landingsside (mk_content, kind=landing, platform=wordpress)" if "website" in ch else "")
                            + (" og en kampagnemail (mk_mailing)" if "email" in ch else "") + ". Gem alt med værktøjerne.", ["strategy"]))
        make.append("copy")
    if social:
        s.append(P.new_step("posts", "mk_social", f"Skriv 2-3 opslag til hver af: {', '.join(social)}. Tilpas hver version til platformen, foreslå udgivelsestidspunkt, og "
                            "gem dem enkeltvis med mk_content.", ["strategy"]))
        make.append("posts")
    s.append(P.new_step("visuals", "mk_design", "Bestil 2-4 billeder til kampagnen med mk_asset. Præcise engelske prompts i virksomhedens stil og farver.", ["strategy"]))
    if "instagram" in ch:
        s.append(P.new_step("video", "mk_video", "Lav manuskript og sceneliste til én Reel på 15-30 sekunder, og gem med mk_asset (kind=video).", ["strategy"]))
    s.append(P.new_step("qa", "mk_brand", "Gennemgå ALLE kampagnens kladder med mk_list (type=content), og bedøm hver enkelt med mk_review. Godkend kun det, der kan "
                        "udgives, som det er.", make))
    return s


def progress(c: MkCampaign, plan_steps: list[dict] | None = None) -> list[dict]:
    """De ti faser med tilstand ud fra planens rigtige trin og kampagnens status."""
    saved, out = dict(c.phases or {}), []
    for key, name in PHASES.items():
        st = saved.get(key, {}).get("status", "waiting")
        mine = [s for s in plan_steps or [] if STEP_PHASE.get(s["id"]) == key]
        if mine and st == "waiting":
            states = {s["status"] for s in mine}
            st = ("done" if states == {P.DONE} else "failed" if states & {P.FAILED, P.SKIPPED} and not states & {P.RUNNING, P.PENDING}
                  else "working" if states & {P.RUNNING, P.WAITING, P.DONE} else "waiting")
        out.append({"key": key, "name": name, "status": st, "note": saved.get(key, {}).get("note", "")})
    return out


def set_phase(c: MkCampaign, key: str, status: str, note: str = "") -> None:
    c.phases = {**(c.phases or {}), key: {"status": status, "at": now().isoformat(), "note": note[:300]}}
    c.phase = key


def public(c: MkCampaign, plan_steps: list[dict] | None = None) -> dict:
    keys = ("id", "name", "goal", "audience", "geography", "budget_dkk", "start_on", "end_on", "channels", "kpis", "agents", "status", "phase", "plan_job_id",
            "result", "created_at")
    return {k: getattr(c, k) for k in keys} | {"status_name": STATUS.get(c.status, c.status), "phases": progress(c, plan_steps)}


def check(raw: dict) -> dict:
    from datetime import date
    out = {"name": str(raw.get("name") or "").strip()[:200], "goal": str(raw.get("goal") or "").strip()[:3000],
           "audience": str(raw.get("audience") or "").strip()[:2000], "geography": str(raw.get("geography") or "").strip()[:300],
           "channels": [x for x in dict.fromkeys(raw.get("channels") or []) if x in CHANNELS],
           "kpis": [{"key": str(k.get("key"))[:40], "target": float(k.get("target") or 0)} for k in raw.get("kpis") or [] if isinstance(k, dict) and k.get("key")][:10]}
    try:
        out["budget_dkk"] = max(0.0, float(raw.get("budget_dkk") or 0))
        for k in ("start_on", "end_on"):
            v = raw.get(k)
            out[k] = v if isinstance(v, date) else (date.fromisoformat(str(v)[:10]) if v else None)
    except (TypeError, ValueError) as e:
        raise ValueError("Budget eller dato er ikke gyldig") from e
    if not out["name"] or not out["goal"]:
        raise ValueError("Kampagnen skal have et navn og et mål")
    if out["start_on"] and out["end_on"] and out["end_on"] < out["start_on"]:
        raise ValueError("Slutdatoen ligger før startdatoen")
    return out


async def create(db, raw: dict) -> MkCampaign:
    v = check(raw)
    c = MkCampaign(**v, status="draft", phases={}, agents=[])
    c.channels = c.channels or ["facebook", "instagram"]
    db.add(c)
    await db.commit()
    return c


async def start(db, user_id: int, campaign_id: int):
    """Sæt produktionen i gang. Intet kommer ud af huset, før godkendelsen."""
    from app.marketing import director
    c = await db.scalar(select(MkCampaign).where(MkCampaign.id == campaign_id).with_for_update())
    if c is None:
        raise LookupError("Kampagnen findes ikke")
    if c.status not in ("draft", "failed"):
        raise ValueError(f"Kampagnen er allerede i gang ({STATUS[c.status].lower()})")
    st = steps(c)
    c.status, c.phases, c.phase, c.agents = "working", {}, "research", sorted({s["agent"] for s in st})
    job = await director.start_plan(db, user_id, f"Kampagne: {c.name}. {c.goal}", steps=st, campaign_id=c.id, commit=False)
    c.plan_job_id = job.id
    await db.commit()
    return c, job


async def on_plan_finished(db, campaign_id: int, job) -> None:
    c = await db.get(MkCampaign, campaign_id)
    if c is None:
        return
    if job.id != c.plan_job_id:                      # slutrapport eller rettelser, ikke selve produktionen
        if (job.review or {}).get("mk", {}).get("kind") == "report" and job.status == "succeeded":
            c.result = job.result
            set_phase(c, "report", "done")
        return
    if job.status == "cancelled":
        c.status = "draft"
        return
    n = (await db.scalars(select(MkContent.id).where(MkContent.campaign_id == c.id))).all()
    if job.status != "succeeded" or not n:
        c.status = "failed"
        c.result = job.error or "Der blev ikke lavet noget indhold"
        return
    for s in progress(c, job.steps):
        if s["key"] in ("research", "strategy", "budget", "content", "qa"):
            c.phases = {**(c.phases or {}), s["key"]: {"status": s["status"], "at": now().isoformat(), "note": ""}}
    set_phase(c, "approval", "working", "Se indholdet igennem, og godkend det samlet eller enkeltvis")
    c.status, c.result = "approval", job.result


def slots(n: int, start: datetime, end: datetime | None) -> list[datetime]:
    """Fordel n opslag jævnt over perioden, kl. 9, 12 eller 17 dansk tid. Ren funktion."""
    first = start.astimezone(TZ).date() + timedelta(days=1)
    last = max(first, end.astimezone(TZ).date()) if end else first + timedelta(days=max(0, (n - 1) * 2))
    span = (last - first).days
    return [datetime.combine(first + timedelta(days=round(i * span / max(1, n - 1)) if n > 1 else 0), time((9, 12, 17)[i % 3]), TZ) for i in range(n)]


async def approve(db, user_id: int, campaign_id: int) -> dict:
    """Brugerens samlede ja: alt kontrolleret indhold, der kan udgives, planlægges. Annoncer og mails godkendes for sig, da de koster eller sendes til mange."""
    from app.marketing import content
    c = await db.get(MkCampaign, campaign_id)
    if c is None:
        raise LookupError("Kampagnen findes ikke")
    if c.status not in ("approval", "running", "paused"):
        raise ValueError("Kampagnen er ikke klar til godkendelse endnu")
    ids = (await db.scalars(select(MkContent.id).where(MkContent.campaign_id == c.id, MkContent.status.in_(("reviewed", "awaiting"))).order_by(MkContent.id))).all()
    t0 = datetime.combine(max(c.start_on or today(), today()) - timedelta(days=1), time(12), TZ)
    times = slots(len(ids), t0, datetime.combine(c.end_on, time(12), TZ) if c.end_on else None)
    out = {"scheduled": 0, "skipped": []}
    for cid, when in zip(ids, times):
        item = await db.get(MkContent, cid)
        name = item.title or item.body[:50]
        if why := content.publishable(item):
            out["skipped"].append(f"{name}: {why}")
            continue
        try:
            await content.publish(db, user_id, cid, item.scheduled_at if item.scheduled_at and item.scheduled_at > now() else when, basis="user")
            out["scheduled"] += 1
        except (ValueError, LookupError) as e:
            await db.rollback()
            out["skipped"].append(f"{name}: {e}")
    c = await db.get(MkCampaign, campaign_id, populate_existing=True)
    if out["scheduled"]:
        set_phase(c, "approval", "done")
        set_phase(c, "publish", "working", f"{out['scheduled']} planlagt")
        c.status = "running"
    await db.commit()
    return out


async def watch(db, user_id: int) -> list[str]:
    """Dagens tilsyn: opdatér faserne for kørende kampagner, og bestil slutrapporten, når perioden er ovre."""
    from app.marketing import analytics, director
    out = []
    for c in (await db.scalars(select(MkCampaign).where(MkCampaign.status == "running"))).all():
        states = (await db.scalars(select(MkContent.status).where(MkContent.campaign_id == c.id))).all()
        done = sum(1 for s in states if s == "published")
        if done:
            set_phase(c, "publish", "done" if not any(s == "scheduled" for s in states) else "working", f"{done} af {len(states)} udgivet")
            set_phase(c, "monitor", "working", "Tal hentes hver dag")
        if c.end_on and c.end_on < today():
            rep = await analytics.report(db, max(1, (c.end_on - (c.start_on or c.created_at.date())).days + 1), campaign_id=c.id, end=c.end_on)
            leads = len((await db.scalars(select(MkDeal.id).where(MkDeal.campaign_id == c.id))).all())
            c.status = "finished"
            set_phase(c, "monitor", "done")
            set_phase(c, "report", "working")
            await director.start_plan(db, user_id, f"Skriv slutrapporten for kampagnen \"{c.name}\". Mål: {c.goal}. Leads: {leads}. Udgivet: {done} af {len(states)}.\n"
                                      + analytics.as_text(rep), steps=[P.new_step("report", "mk_analytics", "Skriv slutrapporten: hvad blev målt, hvad virkede, hvad gjorde ikke, "
                                      "og hvad skal gøres anderledes næste gang. Brug kun tallene herunder.\n" + analytics.as_text(rep))], campaign_id=c.id, kind="report", commit=False)
        out.append(f"{c.name}: {done} af {len(states)} udgivet")
    await db.commit()
    return out


async def tasks_of(db, campaign_id: int) -> list[MkTask]:
    return list((await db.scalars(select(MkTask).where(MkTask.campaign_id == campaign_id).order_by(MkTask.id))).all())
