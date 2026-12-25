"""Leads og CRM: virksomheder, kontakter, pipeline, aktiviteter og tilbud – pr. virksomhed.

Reglerne: kun virksomhedsoplysninger med kilde, ingen automatisk indsamling af kontaktpersoner, reklamebeskyttede markeres tydeligt,
og intet herfra sender noget. En kold mail kræver samtykke (markedsføringsloven § 10) og kan ikke sendes fra modulet.
"""
from __future__ import annotations

import re
from datetime import date

from sqlalchemy import func, or_, select

from app.marketing.core import now, today
from app.marketing.models import MkActivity, MkCompany, MkContact, MkDeal

STAGES = {"new": "Nyt lead", "qualified": "Kvalificeret", "contacted": "Kontaktet", "meeting": "Møde", "quote": "Tilbud sendt", "won": "Vundet", "lost": "Tabt"}
OPEN = tuple(s for s in STAGES if s not in ("won", "lost"))
ACTIVITIES = {"note": "Note", "call": "Opkald", "email": "E-mail", "meeting": "Møde", "quote": "Tilbud", "stage": "Status"}
MAX_PER_CALL = 25


def _words(s: str) -> set[str]:
    return {w for w in re.findall(r"[\wæøå]+", (s or "").lower()) if len(w) > 3}


def score(c: dict, *, wanted: str = "", area: str = "") -> tuple[int, list[str]]:
    """0-100 med begrundelser ud fra det, der faktisk vides. Ren funktion; samme idé som lead-maskinen i appen."""
    s, why = 0, []
    hit = [w for w in _words(wanted) if any(x.startswith(w[:6]) for x in _words(f"{c.get('industry')} {c.get('name')}"))]
    if hit:
        s += 35
        why.append(f"Branchen passer ({', '.join(sorted(hit)[:2])})")
    place = (c.get("city") or "").lower() + " " + (c.get("address") or "").lower()
    if area and any(w in place for w in _words(area)):
        s += 20
        why.append("Ligger i området")
    n = c.get("employees")
    if isinstance(n, int) and n >= 2:
        s += 20 if n >= 10 else 10
        why.append(f"{n} ansatte")
    if c.get("website"):
        s += 10
        why.append("Har hjemmeside")
    if c.get("phone"):
        s += 5
        why.append("Har telefon")
    if c.get("cvr"):
        s += 10
        why.append("Fundet i CVR")
    if c.get("ad_protected"):
        s = min(s, 40)
        why.append("Reklamebeskyttet i CVR: må ikke kontaktes med reklame")
    elif c.get("ad_protected") is None:
        why.append("Reklamebeskyttelse er ikke kontrolleret")
    return min(100, s), why


def company_public(c: MkCompany) -> dict:
    return {k: getattr(c, k) for k in ("id", "name", "cvr", "industry", "city", "address", "website", "phone", "employees", "ad_protected", "source",
                                       "customer", "created_at")}


def deal_public(d: MkDeal, c: MkCompany | None = None) -> dict:
    return {k: getattr(d, k) for k in ("id", "company_id", "contact_id", "campaign_id", "title", "stage", "score", "score_why", "category", "channel",
                                       "value_dkk", "follow_up_on", "won_at", "lost_reason", "created_at", "updated_at")} | {
        "stage_name": STAGES.get(d.stage, d.stage), "company": company_public(c) if c else None,
        "overdue": bool(d.follow_up_on and d.stage in OPEN and d.follow_up_on < today())}


async def add_company(db, raw: dict) -> tuple[MkCompany, bool]:
    """Opret eller genfind (CVR først, ellers navn). → (virksomhed, ny?)."""
    name, cvr = str(raw.get("name") or "").strip()[:200], re.sub(r"\D", "", str(raw.get("cvr") or ""))[:8]
    if len(name) < 2:
        raise ValueError("Virksomheden mangler et navn")
    cond = [func.lower(MkCompany.name) == name.lower()]
    if len(cvr) == 8:
        cond.append(MkCompany.cvr == cvr)
    row = await db.scalar(select(MkCompany).where(or_(*cond)).limit(1))
    new = row is None
    if new:
        row = MkCompany(name=name)
        db.add(row)
    for k, n in (("industry", 200), ("city", 120), ("address", 300), ("website", 300), ("phone", 40), ("source", 500)):
        v = str(raw.get(k) or "").strip()[:n]
        if v and not getattr(row, k):
            setattr(row, k, v)
    if len(cvr) == 8:
        row.cvr = cvr
    if raw.get("employees") not in (None, "") and str(raw["employees"]).isdigit():
        row.employees = int(raw["employees"])
    if isinstance(raw.get("ad_protected"), bool):
        row.ad_protected = raw["ad_protected"]
    await db.flush()
    return row, new


async def add_lead(db, raw: dict, *, by: str = "user", campaign_id: int | None = None, wanted: str = "", area: str = "") -> tuple[MkDeal, bool]:
    """Registrér et lead. Har virksomheden allerede en åben sag, genbruges den, så listen ikke fyldes med dubletter."""
    if by != "user" and not str(raw.get("source") or "").strip():
        raise ValueError("Angiv kilden til virksomhedsoplysningerne")
    c, _ = await add_company(db, raw)
    d = await db.scalar(select(MkDeal).where(MkDeal.company_id == c.id, MkDeal.stage.in_(OPEN)).limit(1))
    new = d is None
    if new:
        d = MkDeal(company_id=c.id, title=str(raw.get("title") or c.name)[:300], stage="new", campaign_id=campaign_id,
                   channel=str(raw.get("channel") or ("research" if by != "user" else ""))[:40], category=str(raw.get("category") or "")[:80])
        db.add(d)
    d.score, d.score_why = score(company_public(c), wanted=wanted, area=area)
    if raw.get("value_dkk") not in (None, ""):
        d.value_dkk = max(0.0, float(raw["value_dkk"]))
    await db.flush()
    if raw.get("note"):
        db.add(MkActivity(deal_id=d.id, company_id=c.id, kind="note", text=str(raw["note"])[:4000], by=by))
    await db.commit()
    return d, new


async def update_deal(db, deal_id: int, raw: dict, by: str = "user") -> MkDeal:
    d = await db.get(MkDeal, deal_id)
    if d is None:
        raise LookupError("Leadet findes ikke")
    stage = raw.get("stage")
    if stage is not None and stage != d.stage:
        if stage not in STAGES:
            raise ValueError(f"Ukendt status. Vælg en af: {', '.join(STAGES)}")
        if by != "user" and stage in ("won", "lost"):
            raise PermissionError("Kun brugeren kan markere en handel som vundet eller tabt")
        db.add(MkActivity(deal_id=d.id, company_id=d.company_id, kind="stage", text=f"{STAGES[d.stage]} → {STAGES[stage]}", by=by))
        d.stage, d.won_at = stage, now() if stage == "won" else None
        if stage == "won" and d.company_id:
            (await db.get(MkCompany, d.company_id)).customer = True
    if "follow_up_on" in raw:
        v = raw["follow_up_on"]
        d.follow_up_on = date.fromisoformat(str(v)[:10]) if v else None
    if "value_dkk" in raw:
        d.value_dkk = None if raw["value_dkk"] in (None, "") else max(0.0, float(raw["value_dkk"]))
    for k, n in (("title", 300), ("category", 80), ("lost_reason", 300), ("channel", 40)):
        if raw.get(k) is not None:
            setattr(d, k, str(raw[k])[:n])
    await db.commit()
    return d


async def add_activity(db, deal_id: int, kind: str, text: str, by: str = "user", amount: float | None = None) -> MkActivity:
    d = await db.get(MkDeal, deal_id)
    if d is None:
        raise LookupError("Leadet findes ikke")
    if kind not in ACTIVITIES or not text.strip():
        raise ValueError("Skriv hvad der er sket")
    a = MkActivity(deal_id=d.id, company_id=d.company_id, kind=kind, text=text.strip()[:4000], by=by, amount_dkk=amount)
    if kind == "quote" and amount:
        d.value_dkk = amount
    db.add(a)
    await db.commit()
    return a


async def add_contact(db, company_id: int, raw: dict) -> MkContact:
    """Kontaktpersoner oprettes kun af brugeren selv – agenterne har intet værktøj til det (GDPR)."""
    from app.services.email_service import is_valid
    if await db.get(MkCompany, company_id) is None:
        raise LookupError("Virksomheden findes ikke")
    email = str(raw.get("email") or "").strip().lower()
    if email and not is_valid(email):
        raise ValueError("E-mailadressen er ikke gyldig")
    k = MkContact(company_id=company_id, email=email, **{f: str(raw.get(f) or "").strip()[:n] for f, n in
                                                         (("name", 160), ("role", 120), ("phone", 40), ("source", 500))})
    if not (k.name or k.email or k.phone):
        raise ValueError("Skriv et navn, en e-mail eller et telefonnummer")
    db.add(k)
    await db.commit()
    return k


async def pipeline(db) -> dict:
    rows = (await db.execute(select(MkDeal.stage, func.count(), func.sum(MkDeal.value_dkk)).group_by(MkDeal.stage))).all()
    by = {s: (n, v) for s, n, v in rows}
    due = await db.scalar(select(func.count()).select_from(MkDeal).where(MkDeal.follow_up_on <= today(), MkDeal.stage.in_(OPEN)))
    return {"stages": [{"key": s, "name": n, "count": by.get(s, (0, None))[0], "value_dkk": by.get(s, (0, None))[1]} for s, n in STAGES.items()],
            "due": due or 0}


async def cvr_lookup(q: str) -> list[dict]:
    """CVR-opslag på virksomheder (samme kilde som Intelligence)."""
    import httpx
    digits = re.sub(r"\D", "", q)
    params = {"country": "dk", **({"vat": digits} if len(digits) == 8 else {"search": q.strip()[:120]})}
    async with httpx.AsyncClient(timeout=15, headers={"User-Agent": "JARVIS Success Marketing"}) as c:
        r = await c.get("https://cvrapi.dk/api", params=params)
    if r.status_code == 404:
        return []
    if r.status_code >= 300:
        raise RuntimeError(f"CVR-opslaget svarede {r.status_code}. Prøv igen senere.")
    j = r.json()
    if j.get("error"):
        if j["error"] == "NOT_FOUND":
            return []
        raise RuntimeError(f"CVR-opslaget sagde nej: {j['error']}")
    emp = re.match(r"\d+", str(j.get("employees") or ""))
    return [{"name": j.get("name"), "cvr": str(j.get("vat") or ""), "industry": j.get("industrydesc") or "", "address": f"{j.get('address') or ''}, "
             f"{j.get('zipcode') or ''} {j.get('city') or ''}".strip(", "), "city": j.get("city") or "", "phone": str(j.get("phone") or ""),
             "employees": int(emp.group()) if emp else None, "ad_protected": bool(j.get("protected")) if "protected" in j else None,
             "ended": bool(j.get("enddate")), "source": "CVR (cvrapi.dk)"}]
