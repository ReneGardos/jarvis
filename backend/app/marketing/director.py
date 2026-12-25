"""Marketing Directorens indgang: én besked fra brugeren → den rigtige virksomhed → en plan, en kampagne eller et direkte svar."""
from __future__ import annotations

import re

from sqlalchemy import select

from app.marketing import analytics, core
from app.marketing import policy as POL
from app.marketing.models import MkBusiness, MkContent, MkTask
from app.marketing.scope import ALL, business_of, set_business

ADD_RX = re.compile(r"\b(tilføj|opret|registr[eé]r|læg)\b.{0,80}\b(virksomhed|firma|selskab|kunde|success marketing)", re.I | re.S)
RESULTS_RX = re.compile(r"\b(vis|se|hvordan|giv|hent|sammenlign)\b.{0,60}\b(resultat|tal|nøgletal|marketingresultat|performance|går det)", re.I | re.S)
CAMPAIGN_RX = re.compile(r"\b(start|lav|opret|kør|byg|planlæg)\b.{0,40}\bkampagne", re.I | re.S)
STOP_RX = re.compile(r"\bnødstop\b|\bstop (alt|al) marketing\b|\bstop success marketing\b", re.I)


async def start_plan(db, user_id: int, goal: str, *, steps: list[dict] | None = None, campaign_id: int | None = None, kind: str = "task", quiet: bool = False,
                     round_no: int = 0, commit: bool = True):
    """Opret planen for den virksomhed, sessionen er låst til. Uden faste trin planlægger direktøren selv."""
    from app.orchestration import plans
    bid = business_of(db)
    await POL.ensure_running(db, user_id, bid)
    job = plans.new_plan(goal)
    job.steps = [dict(s) for s in steps or []]
    job.review = {"mk": {"business_id": bid, "campaign_id": campaign_id, "kind": kind, "quiet": quiet, "round": round_no}}
    db.add(job)
    await db.flush()
    db.add(MkTask(job_id=job.id, agent="plan", campaign_id=campaign_id, title=goal[:300]))
    await db.flush()
    if commit:
        await db.commit()
    return job


async def corrections(db, user_id: int, job) -> object | None:
    """Kvalitetskontrollen bad om rettelser: send dem tilbage til dem, der lavede arbejdet, og kontrollér igen. Højst én runde."""
    from app.orchestration.plan import new_step
    m = (job.review or {}).get("mk") or {}
    if m.get("round", 0) >= 1 or job.status != "succeeded":
        return None
    rows = (await db.scalars(select(MkContent).where(MkContent.status == "changes", MkContent.updated_at >= job.created_at, MkContent.agent != "")
                             .order_by(MkContent.id).limit(12))).all()
    by: dict[str, list[MkContent]] = {}
    for c in rows:
        by.setdefault(c.agent, []).append(c)
    if not by:
        return None
    steps = [new_step(f"fix{i + 1}", agent, "Ret disse kladder efter kvalitetskontrollens bemærkninger. Gem hver med mk_content og det samme id.\n" + "\n".join(
        f"- id {c.id} ({c.kind}, {c.platform or 'ingen platform'}): {(c.review or {}).get('notes', '')[:500]}\n  Teksten nu: {c.body[:1200]}" for c in items))
        for i, (agent, items) in enumerate(list(by.items())[:5])]
    steps.append(new_step("qa", "mk_brand", "Gennemgå de rettede kladder igen med mk_list (type=content) og mk_review: id " + ", ".join(str(c.id) for c in rows), [s["id"] for s in steps]))
    return await start_plan(db, user_id, f"Rettelser efter kvalitetskontrol ({len(rows)} tekster)", steps=steps, campaign_id=m.get("campaign_id"), kind="corrections",
                            quiet=bool(m.get("quiet")), round_no=1)


async def campaign_from_text(llm, text: str, b: MkBusiness) -> dict:
    """Kampagnens felter fra brugerens sætning. Budget og datoer tages kun med, hvis de er nævnt."""
    from app.marketing.campaigns import CHANNELS
    from app.orchestration.plan import _json
    data = {}
    try:
        raw = await llm([{"role": "system", "content": f"I dag er det {core.today()}. Uddrag en marketingkampagne af brugerens tekst for {b.name}. Opfind intet; udelad det, der ikke er nævnt. "
                          f"Kanaler skal være fra: {', '.join(CHANNELS)}. Svar KUN med JSON: "
                          '{"name":"","goal":"","audience":"","geography":"","budget_dkk":0,"start_on":"YYYY-MM-DD","end_on":"YYYY-MM-DD","channels":[]}'},
                         {"role": "user", "content": text[:4000]}], None, True)
        data = _json(raw if isinstance(raw, str) else getattr(raw, "text", str(raw))) or {}
    except Exception:  # noqa: BLE001 – modellen kan være nede; så bruges brugerens egne ord
        pass
    data = {k: v for k, v in data.items() if v}
    if not re.search(r"\d", text):
        data = {k: v for k, v in data.items() if k not in ("budget_dkk", "start_on", "end_on")}      # ingen tal i teksten → ingen opdigtede tal
    return {"name": f"{b.name}: kampagne", "goal": text.strip()[:2000], **data}


async def ask(db, user_id: int, text: str, *, business_id: int | None = None, llm=None) -> dict:
    """→ {"type": "answer"|"question"|"plan"|"campaign"|"business", …}. Er virksomheden uklar, spørges der."""
    from app.marketing import campaigns
    text = text.strip()
    all_b = await core.businesses(db)
    if STOP_RX.search(text):
        return {"type": "stop", "text": await stop_all(db, user_id, True)}
    if ADD_RX.search(text) and not core.match(text, all_b) and not CAMPAIGN_RX.search(text):
        data = await core.profile_from_text(llm, text)
        if not data.get("name"):
            return {"type": "question", "text": "Hvad hedder virksomheden? Skriv gerne CVR, hjemmeside, ydelser, målgruppe og område med det samme.", "form": "business"}
        b = MkBusiness(**{"level": 1, "policy": {}, "schedule": {}, **data})
        db.add(b)
        await db.commit()
        gaps = core.missing(b)
        return {"type": "business", "business": core.public(b), "text": f"{b.name} er oprettet i SUCCESS MARKETING." + (f" Jeg mangler: {', '.join(gaps)}." if gaps else "")}
    if not all_b:
        return {"type": "question", "text": "Der er ingen virksomheder i SUCCESS MARKETING endnu. Skriv fx: Tilføj Success Cleaning ApS til SUCCESS MARKETING.", "form": "business"}
    current = next((b for b in all_b if b.id == business_id), None)
    b, why = core.resolve(text, all_b, current)
    if RESULTS_RX.search(text) and (b is not None or why == "many"):
        parts = []
        for x in [b] if b is not None else (core.match(text, all_b) or all_b):
            set_business(db, x.id)
            parts.append(f"**{x.name}**\n{analytics.as_text(await analytics.report(db, 28))}")
        set_business(db, None)
        return {"type": "answer", "text": "\n\n".join(parts), "business_id": b.id if b is not None else None}
    if b is None:
        q = "Hvilken virksomhed gælder det? Jeg arbejder for én ad gangen, så deres data ikke blandes." if why == "many" else "Hvilken virksomhed gælder det?"
        return {"type": "question", "text": q, "choices": [{"id": x.id, "name": x.name} for x in all_b]}
    set_business(db, b.id)
    if CAMPAIGN_RX.search(text):
        c = await campaigns.create(db, await campaign_from_text(llm, text, b))
        c, job = await campaigns.start(db, user_id, c.id)
        return {"type": "campaign", "campaign_id": c.id, "job_id": job.id, "business_id": b.id,
                "text": f"Kampagnen \"{c.name}\" for {b.name} er i gang med {len(job.steps)} trin. Intet udgives, før du har godkendt det."}
    job = await start_plan(db, user_id, text)
    return {"type": "plan", "job_id": job.id, "business_id": b.id, "text": f"AI Marketing Director er i gang for {b.name}."}


async def halt(db, user_id: int) -> dict:
    """Stop alt igangværende for den valgte virksomhed: planer på pause, planlagte udgivelser og mails tilbage, annoncer på pause."""
    from app.db.models import InfraTask
    from app.infra.service import control
    from app.marketing import ads, content
    from app.marketing.models import MkAd, MkMailing
    from app.orchestration import plans
    out = {"plans": 0, "posts": await content.cancel_scheduled(db, user_id), "mailings": 0, "ads": 0, "errors": []}
    ids = (await db.scalars(select(MkTask.job_id).where(MkTask.agent == "plan").order_by(MkTask.id.desc()).limit(200))).all()
    for jid in ids:
        j = await plans.pause(user_id, jid)
        out["plans"] += j.status == "paused"
    for m in (await db.scalars(select(MkMailing).where(MkMailing.status.in_(("scheduled", "sending", "active"))))).all():
        m.status = "paused"
        out["mailings"] += 1
        for t in (await db.scalars(select(InfraTask).where(InfraTask.idempotency_key.startswith(f"x:mk-mail-{m.id}-"), InfraTask.status.in_(("queued", "retrying"))))).all():
            await control(db, t, "cancel")
    await db.commit()
    for aid in (await db.scalars(select(MkAd.id).where(MkAd.status == "active", MkAd.approved_budget_dkk > 0))).all():
        try:
            await ads.pause(db, aid, "nødstop")
            out["ads"] += 1
        except Exception as e:  # noqa: BLE001 – sig det højt: annoncen kan stadig bruge penge
            await db.rollback()
            out["errors"].append(f"En annonce kunne ikke pauses hos platformen. Stop den selv dér: {str(e)[:200]}")
    return out


async def stop_all(db, user_id: int, on: bool) -> str:
    """Nødstoppet for alle virksomheder. Flaget sættes FØRST, så intet nyt når ud, mens resten ryddes op."""
    from sqlalchemy.orm.attributes import flag_modified

    from app.db.models import User
    from app.services.audit import audit
    u = await db.get(User, user_id)
    u.preferences = {**(u.preferences or {}), "mk_stop": on}
    flag_modified(u, "preferences")
    await db.commit()
    await audit(db, "user", "marketing.stop_all", "alle virksomheder", "on" if on else "off")
    if not on:
        return "Nødstoppet er slået fra. Planer på pause og tilbagetrukne opslag startes ikke af sig selv."
    tot, errs = {"plans": 0, "posts": 0, "mailings": 0, "ads": 0}, []
    for b in await core.businesses(db, archived=True):
        set_business(db, b.id)
        r = await halt(db, user_id)
        errs += r.pop("errors")
        tot = {k: tot[k] + r[k] for k in tot}
    set_business(db, None)
    return (f"Nødstoppet er slået til for alle virksomheder. På pause eller trukket tilbage: {tot['plans']} opgaver, {tot['posts']} opslag, {tot['mailings']} udsendelser og "
            f"{tot['ads']} annoncer." + (" " + " ".join(errs) if errs else ""))


async def resume_plans(db, user_id: int) -> int:
    """Når nødstoppet slås fra for en virksomhed: fortsæt de planer, der blev sat på pause."""
    from app.db.models import Job
    from app.orchestration import service
    from app.orchestration import states as S
    n = 0
    ids = select(MkTask.job_id).where(MkTask.agent == "plan")
    for j in (await db.scalars(select(Job).where(Job.id.in_(ids), Job.status == S.PAUSED))).all():
        rec = service.to_record(j)
        S.check_transition(rec.status, S.QUEUED)
        rec.log.append({"from": rec.status, "to": S.QUEUED, "note": "nødstoppet er slået fra"})
        rec.status = S.QUEUED
        service.apply(rec, j)
        n += 1
    await db.commit()
    return n


def scope_all(db) -> None:
    set_business(db, ALL)
