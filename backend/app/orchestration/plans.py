"""Planer på serveren: en forældre-opgave, der planlægger, starter sine trin som egne opgaver og samler svaret.

Planen går frem trin for trin, fordi hvert serverkald højst må vare få minutter (Vercel). Tre ting skubber den:
appen (POST /api/jobs/{id}/advance, mens den er åben), hjerteslaget hvert 15. minut (run_waiting) og afslutningen af
hvert trin (on_child_finished). advance() låser forælderens række (SELECT … FOR UPDATE), så to samtidige skub aldrig
starter det samme trin to gange. Et trin køres kun af den, der først "gør krav" på det (claim_child).
"""
from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select, update

from app.agents.definitions import AGENTS
from app.db.models import Job
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session
from app.orchestration import plan as P
from app.orchestration import service
from app.orchestration import states as S

log = logging.getLogger("jarvis.plans")
CLAIM_STALE = timedelta(minutes=5)    # et krav på et trin, der aldrig blev kørt (processen døde), udløber
PLAN_TIMEOUT_S = 240


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _log(job: Job, dst: str, note: str = "") -> None:
    S.check_transition(job.status, dst)
    job.log = [*(job.log or []), {"at": _now().isoformat(), "from": job.status, "to": dst, **({"note": note} if note else {})}]
    job.status = dst
    job.heartbeat_at = _now()
    if dst in S.TERMINAL:
        job.finished_at = _now()


def is_plan(job: Job | None) -> bool:
    return bool(job) and job.agent == P.PLAN_AGENT


def new_plan(goal: str, device: bool = False) -> Job:
    """device=True: planen er startet fra appen, så trin i appens egne data (kunder, fakturaer …) må gå til appen."""
    return Job(goal=goal.strip()[:8000], agent=P.PLAN_AGENT, timeout_s=PLAN_TIMEOUT_S, max_attempts=2, qa=False, steps=[],
               review={"device": True} if device else None,
               log=[{"at": _now().isoformat(), "to": "queued", "note": "plan"}], pending_approvals=[], guidance=[], guidance_applied=0)


async def usable_agents(db, keys=P.PLAN_AGENTS) -> dict[str, str]:
    """De server-agenter, brugeren må bruge lige nu (ikke slået fra af admin eller af brugeren selv)."""
    from app.services.assistant import load_policy
    pol = await load_policy(db)
    out = {}
    for k in keys:
        if k not in AGENTS or k in pol.disabled_agents:
            continue
        if not (await service.limits_for(db, k)).enabled:
            continue
        out[k] = AGENTS[k].description[:220]
    return out


async def _team(work, job: Job) -> tuple[dict[str, str], str, int]:
    """→ (agenter, ekstra instruktion, højst antal trin). En plan i SUCCESS MARKETING bruger marketingmedarbejderne."""
    from app.marketing import bind
    mk = await bind.plan_setup(work, job, lambda keys: usable_agents(work, keys))
    return (mk[0], mk[1], bind.MAX_STEPS) if mk else (await usable_agents(work), "", P.MAX_STEPS)


async def _make_plan(user_id: int, job: Job) -> tuple[str, list[dict], str]:
    """→ (mål, trin, note). Ét genforsøg med forklaringen; ellers ét trin med assistenten."""
    async with user_session(SessionLocal, user_id) as work:
        work.info["job_id"] = job.id
        agents, extra, max_steps = await _team(work, job)
        if (job.review or {}).get("device"):
            agents = {**agents, P.DEVICE_AGENT: P.DEVICE_DESC}
        if not agents:
            raise RuntimeError("Ingen server-agenter er slået til – slå mindst én til under Agenter")
        llm = service.llm_factory(work, "planning")
        msgs = [{"role": "system", "content": P.planner_prompt(agents, max_steps) + (f"\n\n{extra}" if extra else "")},
                {"role": "user", "content": job.goal[:6000]}]
        err = ""
        for _ in range(2):
            try:
                raw = await llm(msgs, "reasoning", True)
                raw = raw if isinstance(raw, str) else getattr(raw, "text", str(raw))
                goal, steps = P.parse_plan(raw, list(agents), max_steps)
                await work.commit()
                return goal, steps, ""
            except ValueError as e:
                err = str(e)
                msgs += [{"role": "assistant", "content": str(raw)[:2000]}, {"role": "user", "content": f"Planen er ugyldig: {err}. Ret den og svar KUN med JSON."}]
            except Exception as e:  # noqa: BLE001 – modellen kunne ikke nås: løs opgaven som ét trin
                err = f"{type(e).__name__}: {str(e)[:200]}"
                break
        await work.commit()
        agent = next((a for a in ("assistant", "mk_director") if a in agents), "") or next((a for a in agents if a != P.DEVICE_AGENT), next(iter(agents)))
        return "", [P.new_step("s1", agent, job.goal[:4000])], f"Kunne ikke lave en plan ({err[:200]}) – løser opgaven som ét trin."


async def _replan(user_id: int, job: Job, steps: list[dict], round_no: int) -> tuple[list[str], str]:
    """Ny plan for det, der mangler, når trin er fejlet. Fejler genplanlægningen, går planen videre som før."""
    async with user_session(SessionLocal, user_id) as work:
        work.info["job_id"] = job.id
        try:
            agents, extra, _ = await _team(work, job)
            if not agents:
                return [], "genplanlægning sprunget over: ingen agenter"
            raw = await service.llm_factory(work, "planning")(
                [{"role": "system", "content": P.replan_prompt(agents) + (f"\n\n{extra}" if extra else "")}, {"role": "user", "content": P.replan_input(job.goal, steps)}],
                "reasoning", True)
            raw = raw if isinstance(raw, str) else getattr(raw, "text", str(raw))
            data = P._json(raw) or {}
            if not data.get("steps"):
                await work.commit()
                return [], "genplanlægning: ingen anden vej fundet"
            _, new = P.parse_plan(raw, list(agents), max_steps=3)
            await work.commit()
        except Exception as e:  # noqa: BLE001 – planen må aldrig gå i stå af genplanlægningen
            log.info("Plan %s: genplanlægning fejlede (%s)", job.id, e)
            return [], f"genplanlægning fejlede: {type(e).__name__}"
    ids = P.merge_replan(steps, new, round_no)
    return ids, f"ny plan for resten efter fejl: {len(ids)} trin ({', '.join(ids)})"


async def _final_answer(user_id: int, job: Job, steps: list[dict]) -> str:
    async with user_session(SessionLocal, user_id) as work:
        work.info["job_id"] = job.id
        try:
            from app.services.persona import persona_block
            sys_ = P.final_prompt()
            pb = await persona_block(work)
            sys_ = sys_ + ("\n\n" + pb if pb else "")
            extra = (await _team(work, job))[1] if (job.review or {}).get("mk") else ""
            if extra:
                sys_ += ("\n\nDu er AI Marketing Director og rapporterer til brugeren: hvad er lavet, hvad er kontrolleret, hvad venter på "
                         "godkendelse. Sig aldrig, at noget er udgivet eller sendt, medmindre et trin viser det.\n\n" + extra.split("\n\n", 1)[1])
            dig = P.digest(job.goal, steps)
            if P.wants_challenge(steps):                  # en anden agent udfordrer resultaterne, før svaret skrives
                try:
                    raw = await service.llm_factory(work, "qa")(
                        [{"role": "system", "content": P.challenge_prompt()}, {"role": "user", "content": dig}], "reasoning", True)
                    issues = P.parse_challenge(raw if isinstance(raw, str) else getattr(raw, "text", str(raw)))
                    job.review = {**(job.review or {}), "challenge": issues}
                    dig = P.with_challenge(dig, issues)
                except Exception as e:  # noqa: BLE001 – gennemgangen må aldrig stoppe svaret
                    log.info("Plan %s: gennemgang sprunget over (%s)", job.id, e)
            out = await service.llm_factory(work, "assistant")(
                [{"role": "system", "content": sys_}, {"role": "user", "content": dig}], "reasoning", False)
            out = out if isinstance(out, str) else getattr(out, "text", str(out))
            await work.commit()
            if out.strip():
                return out.strip()
        except Exception as e:  # noqa: BLE001 – svaret kan altid skrives uden model
            log.info("Plan %s: samlet svar uden model (%s)", job.id, e)
    return P.fallback_answer(steps)


async def _children(db, steps: list[dict]) -> dict[int, dict]:
    ids = [s["job_id"] for s in steps if s.get("job_id")]
    if not ids:
        return {}
    rows = (await db.execute(select(Job.id, Job.status, Job.result, Job.error).where(Job.id.in_(ids)))).all()
    return {r.id: {"status": r.status, "result": r.result, "error": r.error} for r in rows}


async def _cancel(db, job: Job, steps: list[dict]) -> None:
    for s in steps:
        if not s.get("job_id"):
            if s["status"] in (P.PENDING, P.DEVICE):
                s["status"], s["error"] = P.SKIPPED, "planen blev stoppet"
            continue
        child = await db.get(Job, s["job_id"])
        if child is None or child.status in S.TERMINAL:
            continue
        child.cancel_requested = True                   # en kørende proces ser flaget før næste trin
        if child.status in (S.QUEUED, S.WAITING_APPROVAL):
            _log(child, S.CANCELLED, "planen blev stoppet")
    _log(job, S.CANCELLED, "annulleret af brugeren")


async def advance(user_id: int, job_id: int) -> Job:
    """Skub planen ét skridt: planlæg (første gang), start de trin, der er klar, eller skriv det samlede svar.
    Kører aldrig selve trinene – det gør run_next()."""
    async with user_session(SessionLocal, user_id) as db:
        job = await db.scalar(select(Job).where(Job.id == job_id).with_for_update())
        if job is None:
            raise LookupError("Opgaven findes ikke")
        if not is_plan(job) or job.status in S.TERMINAL:
            return job
        steps = [dict(s) for s in (job.steps or [])]
        if job.cancel_requested:
            await _cancel(db, job, steps)
            job.steps = steps
            await db.commit()
            if (job.review or {}).get("mk"):
                from app.marketing import bind
                await bind.finished(user_id, job)
            return job
        if (job.review or {}).get("mk") and job.status in (S.QUEUED, S.WAITING_STEPS):
            from app.marketing import bind
            if await bind.stopped(user_id, job):         # nødstoppet: intet nyt trin startes
                _log(job, S.PAUSED, "nødstoppet er slået til")
                await db.commit()
                return job
        if job.status == S.QUEUED:
            _log(job, S.RUNNING, "planlægger" if not steps else "genoptaget")
            job.started_at = job.started_at or _now()
            job.finished_at, job.attempts = None, (job.attempts or 0) + 1
            if not steps:
                await db.commit()                       # vis "arbejder" med det samme; planlægningen kan tage lidt tid
                goal, steps, note = await _make_plan(user_id, job)
                job.result = ""
                if note:
                    job.log = [*job.log, {"at": _now().isoformat(), "from": S.RUNNING, "to": S.RUNNING, "note": note}]
                if goal:
                    job.review = {**(job.review or {}), "plan_goal": goal}
            _log(job, S.WAITING_STEPS, f"{len(steps)} trin")
        if job.status == S.WAITING_STEPS:
            P.refresh(steps, await _children(db, steps))
            P.expire_device(steps, _now().timestamp())
            replans = int((job.review or {}).get("replans") or 0)
            if P.replan_targets(steps) and replans < P.MAX_REPLANS:
                # Et trin fejlede (efter agentens egne forsøg og rettelser): Master-kernen lægger en ny vej for resten
                # i stedet for at give op. Højst én gang pr. plan, så en umulig opgave ikke kører i ring.
                job.review = {**(job.review or {}), "replans": replans + 1}
                await db.commit()
                new_ids, note = await _replan(user_id, job, steps, replans + 1)
                job.log = [*job.log, {"at": _now().isoformat(), "from": S.WAITING_STEPS, "to": S.WAITING_STEPS, "note": note}]
            P.skip_blocked(steps)
            from app.marketing import bind
            for st in P.ready(steps):
                if st["agent"] == P.DEVICE_AGENT:          # appen udfører trinnet (se device_step)
                    P.hand_to_device(st, steps, job.goal, _now().isoformat())
                    continue
                lim = await service.limits_for(db, st["agent"])
                child = Job(goal=P.child_goal(st, steps, job.goal), agent=st["agent"], timeout_s=lim.timeout_s,
                            max_attempts=lim.max_attempts, qa=lim.qa, steps=[], pending_approvals=[], guidance=[], guidance_applied=0,
                            log=[{"at": _now().isoformat(), "to": "queued", "note": f"trin {st['id']} i plan", "from_job": job.id, "depth": 1}])
                db.add(child)
                await db.flush()
                st["job_id"], st["status"] = child.id, P.RUNNING
                await bind.child(db, job, child, st)
            job.steps = steps
            job.heartbeat_at = _now()
            if P.finished(steps):
                _log(job, S.RUNNING, "samler svaret")
                await db.commit()
                answer = await _final_answer(user_id, job, steps)
                res = P.outcome(steps)
                job.result = answer
                job.review = {**(job.review or {}), "ok": res == "succeeded", "issues": P.issues(steps), "summary": res}
                if res == "failed":
                    job.error = "Ingen af planens trin lykkedes"
                    _log(job, S.FAILED, job.error)
                else:
                    _log(job, S.SUCCEEDED, "alle trin færdige" if res == "succeeded" else "delvist færdig")
        await db.commit()
    if job.status in S.TERMINAL and (job.review or {}).get("mk"):
        from app.marketing import bind
        await bind.finished(user_id, job)
    return job


async def device_step(user_id: int, job_id: int, sid: str, device_id: str, *, claim: bool = False,
                      ok: bool = False, text: str = "") -> tuple[Job, bool]:
    """Appen: gør krav på et app-trin (claim=True) eller aflever resultatet. → (planen, accepteret)."""
    async with user_session(SessionLocal, user_id) as db:
        job = await db.scalar(select(Job).where(Job.id == job_id).with_for_update())
        if job is None or not is_plan(job):
            raise LookupError("Planen findes ikke")
        steps = [dict(s) for s in (job.steps or [])]
        step = next((s for s in steps if s.get("id") == sid), None)
        if job.status in S.TERMINAL or job.cancel_requested:
            return job, False
        accepted = P.claim_device(step, device_id, _now().timestamp()) if claim else P.device_result(step, ok, text)
        if accepted:
            job.steps = steps
            job.heartbeat_at = _now()
            await db.commit()
    if accepted and not claim:
        job = await advance(user_id, job_id)              # start det, der byggede på trinnet / skriv det samlede svar
    return job, accepted


async def pause(user_id: int, job_id: int) -> Job:
    """Sæt planen på pause: ingen nye trin startes. Trin, der allerede arbejder, gør deres trin færdigt."""
    async with user_session(SessionLocal, user_id) as db:
        job = await db.scalar(select(Job).where(Job.id == job_id).with_for_update())
        if job is None:
            raise LookupError("Opgaven findes ikke")
        if job.status in (S.QUEUED, S.WAITING_STEPS):
            _log(job, S.PAUSED, "sat på pause af brugeren")
            await db.commit()
        return job


async def claim_child(user_id: int, parent_id: int) -> int | None:
    """Gør krav på ét trin i kø, så kun én proces kører det. → job-id eller None."""
    async with user_session(SessionLocal, user_id) as db:
        parent = await db.get(Job, parent_id)
        ids = [s["job_id"] for s in (parent.steps or []) if s.get("job_id")] if parent else []
        if not ids:
            return None
        cutoff = _now() - CLAIM_STALE
        for jid in (await db.scalars(select(Job.id).where(Job.id.in_(ids), Job.status == S.QUEUED).order_by(Job.id))).all():
            res = await db.execute(update(Job).where(Job.id == jid, Job.status == S.QUEUED,
                                                     or_(Job.heartbeat_at.is_(None), Job.heartbeat_at < cutoff)).values(heartbeat_at=_now()))
            await db.commit()
            if res.rowcount == 1:
                return jid
    return None


async def run_next(user_id: int, parent_id: int) -> int | None:
    """Kør højst ét trin (det passer inden for et serverkald). → id på det kørte trin eller None."""
    jid = await claim_child(user_id, parent_id)
    if jid is None:
        return None
    await service.run_job(user_id, jid)
    return jid


async def pump(user_id: int, job_id: int) -> tuple[Job, int | None]:
    """Det, appen kalder: skub planen, kør ét trin, skub igen. → (forælderen, id på kørt trin)."""
    job = await advance(user_id, job_id)
    ran = None
    if job.status == S.WAITING_STEPS:
        ran = await run_next(user_id, job_id)
        if ran is not None:
            job = await advance(user_id, job_id)
    return job, ran


async def on_child_finished(user_id: int, child: Job) -> None:
    """Kaldes, når en opgave er afsluttet: er den et trin i en plan, skubbes planen (start næste trin / skriv svaret)."""
    origin = next((x for x in (child.log or []) if isinstance(x, dict) and x.get("from_job")), None)
    if not origin or child.status not in S.TERMINAL and child.status != S.WAITING_APPROVAL:
        return
    try:
        async with user_session(SessionLocal, user_id) as db:
            parent = await db.get(Job, int(origin["from_job"]))
            if not is_plan(parent):
                return
        await advance(user_id, parent.id)
    except Exception as e:  # noqa: BLE001 – planen skubbes også af appen og hjerteslaget
        log.info("Kunne ikke skubbe plan efter trin %s: %s", child.id, e)


async def run_waiting(budget_s: float = 40.0, max_children: int = 3) -> list:
    """Hjerteslaget: skub alle planer, der venter på trin (alle brugere), og kør op til max_children trin."""
    started, ran = time.monotonic(), []
    async with system_session(SessionLocal) as db:
        rows = (await db.execute(select(Job.id, Job.user_id).where(Job.agent == P.PLAN_AGENT,
                                                                   Job.status.in_((S.QUEUED, S.WAITING_STEPS))).order_by(Job.id).limit(25))).all()
    for r in rows:
        if time.monotonic() - started > budget_s or len(ran) >= max_children:
            break
        try:
            job = await advance(r.user_id, r.id)
            if job.status == S.WAITING_STEPS:
                jid = await run_next(r.user_id, r.id)
                if jid is not None:
                    ran.append(jid)
                    await advance(r.user_id, r.id)
        except Exception as e:  # noqa: BLE001 – én plan, der fejler, må ikke stoppe de andre
            ran.append(f"fejl: {type(e).__name__}")
            log.warning("Plan %s kunne ikke skubbes: %s", r.id, e)
    return ran
