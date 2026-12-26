"""Annoncer hos Meta, Google og LinkedIn. Penge bruges kun efter et ja fra brugeren og aldrig over virksomhedens lofter.

* Er kladden fuldstændig, oprettes hele annoncen PÅ PAUSE med det godkendte dagsbudget (adbuild.py). Mangler der noget
  hos Meta, oprettes kun kampagnen, og resten færdiggøres i Ads Manager.
* Kampagner, der findes i forvejen, kobles på med deres id. Derefter kan JARVIS måle, starte og pause dem.
* At pause en annonce er altid tilladt (det sparer penge). At starte eller hæve kræver altid godkendelse.
* Vagten i `guard` pauser annoncer, hvis budgettet hos platformen er højere end det godkendte, eller når månedsloftet er brugt.
"""
from __future__ import annotations

import calendar
import re
from datetime import date, timedelta

from sqlalchemy import func, select

from app.infra import runtime as R
from app.infra.engines.social import GRAPH, LINKEDIN_HEADERS, _http
from app.marketing import accounts as A
from app.marketing import adbuild
from app.marketing import approvals as AP
from app.marketing import policy as POL
from app.marketing.core import today
from app.marketing.models import MkAccount, MkAd, MkMetric

PLATFORMS = {"meta": ("Meta Ads", "meta_ads"), "google": ("Google Ads", "google_ads"), "linkedin": ("LinkedIn Ads", "linkedin_ads")}
OBJECTIVES = {"leads": ("Leads", "OUTCOME_LEADS"), "traffic": ("Trafik", "OUTCOME_TRAFFIC"), "sales": ("Salg", "OUTCOME_SALES"),
              "awareness": ("Kendskab", "OUTCOME_AWARENESS"), "engagement": ("Engagement", "OUTCOME_ENGAGEMENT")}
STATUS = {"draft": "Kladde", "awaiting": "Afventer dig", "active": "Aktiv", "paused": "På pause", "ended": "Slut", "error": "Fejl"}


def public(a: MkAd) -> dict:
    keys = ("id", "campaign_id", "platform", "name", "objective", "audience", "variants", "landing_url", "daily_budget_dkk", "approved_budget_dkk",
            "start_on", "end_on", "status", "setup", "external_id", "external_status", "error", "agent", "created_at")
    return {k: getattr(a, k) for k in keys} | {"platform_name": PLATFORMS[a.platform][0], "status_name": STATUS.get(a.status, a.status),
                                             "missing": [] if a.external_id and not half_built(a) else adbuild.missing(a)}


def half_built(a: MkAd) -> bool:
    """Oprettelsen blev afbrudt undervejs: næste forsøg fortsætter, hvor den slap."""
    made = (a.setup or {}).get("made")
    return bool(made) and not made.get("complete")


async def save(db, raw: dict, *, agent: str = "", campaign_id: int | None = None, ad_id: int | None = None) -> MkAd:
    a = await db.get(MkAd, ad_id) if ad_id else None
    if ad_id and a is None:
        raise LookupError("Annoncen findes ikke")
    if a and a.status == "active":
        raise ValueError("Sæt annoncen på pause, før du ændrer den")
    platform = (a.platform if a else str(raw.get("platform") or "").lower())
    if platform not in PLATFORMS:
        raise ValueError("Vælg meta, google eller linkedin")
    if a is None:
        a = MkAd(platform=platform, campaign_id=campaign_id, agent=agent, name="")
        db.add(a)
    a.name = str(raw.get("name") or a.name or "Annonce").strip()[:200]
    if raw.get("objective"):
        if raw["objective"] not in OBJECTIVES:
            raise ValueError(f"Ukendt mål. Vælg en af: {', '.join(OBJECTIVES)}")
        a.objective = raw["objective"]
    if raw.get("audience") is not None:
        a.audience = str(raw["audience"])[:3000]
    if raw.get("variants") is not None:
        a.variants = [{k: str(v.get(k) or "").strip()[:n] for k, n in (("headline", 200), ("text", 2000), ("cta", 60))}
                      for v in raw["variants"] if isinstance(v, dict)][:6]
    if raw.get("landing_url") is not None:
        u = str(raw["landing_url"]).strip()
        if u and not re.fullmatch(r"https?://[^\s\"'<>]{4,480}", u):
            raise ValueError("Landingssiden skal være en gyldig adresse")
        a.landing_url = u
    if raw.get("setup") is not None:
        a.setup = {**adbuild.clean_setup(raw["setup"]), **({"made": a.setup["made"]} if (a.setup or {}).get("made") else {})}
    if raw.get("daily_budget_dkk") is not None:
        a.daily_budget_dkk = round(max(0.0, float(raw["daily_budget_dkk"])), 2)
    for k in ("start_on", "end_on"):
        if k in raw:
            setattr(a, k, date.fromisoformat(str(raw[k])[:10]) if raw[k] else None)
    if raw.get("external_id") is not None and not agent:           # kun brugeren kan koble en rigtig kampagne på
        x = str(raw["external_id"]).strip()
        if x and not re.fullmatch(r"\d{3,25}", x):
            raise ValueError("Kampagnens id skal være tal")
        a.external_id = x
    a.status, a.error = "draft" if a.status in (None, "awaiting", "error") else a.status, ""
    await db.commit()
    await AP.close(db, a.business_id, "mk_ad_now", {"ad_id": a.id}, "rejected")
    await db.commit()
    return a


async def spend(db, since: date, until: date | None = None) -> float:
    q = select(func.coalesce(func.sum(MkMetric.value), 0.0)).where(MkMetric.key == "ad_spend", MkMetric.day >= since)
    return float(await db.scalar(q if until is None else q.where(MkMetric.day <= until)) or 0)


async def budget_problem(db, b, a: MkAd, daily: float) -> str:
    active = await db.scalar(select(func.coalesce(func.sum(MkAd.approved_budget_dkk), 0.0)).where(MkAd.status == "active", MkAd.id != a.id))
    d = today()
    left = calendar.monthrange(d.year, d.month)[1] - d.day + 1
    return POL.check_ad_budget(daily, daily_limit=b.ad_daily_limit_dkk, active_daily=float(active or 0), monthly_limit=b.ad_monthly_limit_dkk,
                               month_spent=await spend(db, d.replace(day=1)), days_left=left)


async def request_start(db, user_id: int, ad_id: int, by: str) -> dict:
    """Bed brugeren om at starte annoncen med dens dagsbudget. Der findes ingen vej uden om godkendelsen."""
    a = await db.get(MkAd, ad_id)
    if a is None:
        raise LookupError("Annoncen findes ikke")
    b = await POL.ensure_running(db, user_id, a.business_id)
    if why := await budget_problem(db, b, a, a.daily_budget_dkk):
        raise ValueError(why)
    v = POL.decide(b.level, b.policy, "ad_start", a.platform)
    if a.status != "active":
        a.status = "awaiting"
    ap = await AP.ask(db, b, "mk_ad_now", {"ad_id": a.id, "daily_budget_dkk": a.daily_budget_dkk},
                      f"start {PLATFORMS[a.platform][0]}-kampagnen \"{a.name}\" for op til {a.daily_budget_dkk:.0f} kr. om dagen med {b.name} som annoncør og betaler", v.why, by, money=True)
    return {"status": "awaiting", "approval_id": ap.id, "message": "Afventer brugerens godkendelse. Annoncekroner kræver altid et ja."}


async def start(db, user_id: int, ad_id: int, daily: float, *, basis: str, approval_id: int | None = None) -> dict:
    from app.services.audit import audit
    a = await db.scalar(select(MkAd).where(MkAd.id == ad_id).with_for_update())
    if a is None:
        raise LookupError("Annoncen findes ikke")
    b = await POL.ensure_running(db, user_id, a.business_id)
    if abs(daily - a.daily_budget_dkk) > 0.005:
        raise ValueError("Budgettet er ændret, siden du blev spurgt. Se beløbet, og godkend igen.")
    if why := await budget_problem(db, b, a, daily):
        raise ValueError(why)
    acc = await A.load(db, PLATFORMS[a.platform][1])
    if (row := await db.scalar(select(MkAccount).where(MkAccount.platform == PLATFORMS[a.platform][1]))) and row.status == "error":
        raise ValueError(f"Annoncekontoen kan ikke bruges: {row.error} Test kontoen igen under Forbind konti.")
    made = await _build(db, b, acc, a, daily) if not a.external_id or half_built(a) else ""
    if made:                                                          # oprettet på pause: bruger ingen penge endnu
        a.approved_budget_dkk, a.status, a.external_status = daily, "paused", "PAUSED"
        await AP.close(db, b.id, "mk_ad_now", {"ad_id": a.id}, keep=approval_id)
        await db.commit()
        await audit(db, "user", "marketing.ad_create", f"mk:{b.id} ad:{a.id}", basis, details={"daily_dkk": daily})
        return {"status": "paused", "message": made}
    if not a.external_id:
        raise ValueError(f"Lav kampagnen i {PLATFORMS[a.platform][0]}, og skriv dens id her først")
    live = await remote(acc, a)
    if live["daily_dkk"] is not None and live["daily_dkk"] > daily + 0.5:
        raise ValueError(f"Kampagnens budget hos platformen er {live['daily_dkk']:.0f} kr. om dagen, men du har godkendt {daily:.0f} kr. Ret det hos platformen først.")
    await _set_status(acc, a, True)
    a.approved_budget_dkk, a.status, a.external_status, a.error = daily, "active", "ACTIVE", ""
    await AP.close(db, b.id, "mk_ad_now", {"ad_id": a.id}, keep=approval_id)
    await db.commit()
    await audit(db, "user", "marketing.ad_start", f"mk:{b.id} ad:{a.id}", basis, details={"daily_dkk": daily})
    return {"status": "active", "message": f"Kampagnen er startet med højst {daily:.0f} kr. om dagen"}


async def _build(db, b, acc: dict, a: MkAd, daily: float) -> str:
    """Opret annoncen hos platformen på pause. → beskeden til brugeren, eller "" hvis den skal laves hos platformen og kobles på."""
    from app.marketing.media import public_url
    from app.marketing.models import MkAsset
    if a.platform == "google" and not adbuild.missing(a):
        await adbuild.google(db, acc, a, daily, f"{today():%d.%m.%Y} nr. {a.id}")
        return "Hele søgekampagnen er oprettet på pause hos Google. Se den igennem, og tryk Start, når den er klar."
    page = await db.scalar(select(MkAccount).where(MkAccount.platform == ("facebook" if a.platform == "meta" else "linkedin")))
    if a.platform == "linkedin" and page and ":organization:" not in page.fields.get("author_urn", ""):
        page = None
    lacks = adbuild.missing(a, page=page is not None)
    if lacks and a.platform != "meta":
        raise ValueError(f"Annoncen mangler {', '.join(lacks)}. Udfyld det, eller skriv id'et på en kampagne, du selv har lavet.")
    if lacks and not a.external_id:
        a.external_id = await _meta_create(acc, a, daily)
        return f"Kampagnen er oprettet på pause hos Meta. Annoncen selv mangler {', '.join(lacks)}, så gør den færdig i Ads Manager, og tryk Start her bagefter."
    if lacks:
        raise ValueError(f"Annoncen mangler {', '.join(lacks)}")
    asset = await db.get(MkAsset, a.setup["asset_id"])
    if asset is None or asset.status != "approved" or asset.kind != "image" or not public_url(asset):
        raise ValueError("Vælg et godkendt billede fra Creative Studio til annoncen")
    if a.platform == "linkedin":
        await adbuild.linkedin(db, acc, a, daily, author=page.fields["author_urn"], image=public_url(asset))
        where = ", ".join(a.setup.get("places") or []) or "hele Danmark"
        return (f"Hele annoncen er oprettet på pause hos LinkedIn med {page.name} som afsender. Den vises for alle på dansk LinkedIn i {where}. "
                "Skal den kun ramme bestemte jobtitler eller brancher, så vælg dem i Campaign Manager. Tryk Start, når den er klar.")
    await adbuild.meta(db, acc, a, daily, page_id=page.fields["page_id"], image=public_url(asset), advertiser=b.name)
    return f"Hele annoncen er oprettet på pause hos Meta med {b.name} som annoncør og betaler. Se den igennem, og tryk Start, når den er klar."


async def pause(db, ad_id: int, why: str, actor: str = "user") -> MkAd:
    from app.services.audit import audit
    a = await db.get(MkAd, ad_id)
    if a is None:
        raise LookupError("Annoncen findes ikke")
    if a.external_id:
        await _set_status(await A.load(db, PLATFORMS[a.platform][1]), a, False)
    a.status, a.external_status = "paused", "PAUSED"
    await db.commit()
    await audit(db, actor, "marketing.ad_pause", f"mk:{a.business_id} ad:{a.id}", "allow", details={"why": why[:300]})
    return a


# ------------------------------------------------------------------ platformene
def _bad(r, name: str) -> R.TaskError:
    if r.status_code in (401, 403):
        return R.AuthError(f"{name} afviste adgangen ({r.status_code}): {r.text[:250]}")
    return (R.TaskError if r.status_code in (429, 500, 502, 503) else R.PermanentError)(f"{name} svarede {r.status_code}: {r.text[:300]}")


async def _meta_create(acc: dict, a: MkAd, daily: float) -> str:
    r = await _http("POST", f"{GRAPH}/act_{acc['ad_account_id']}/campaigns", data={
        "name": a.name, "objective": OBJECTIVES[a.objective][1], "status": "PAUSED", "special_ad_categories": "[]", "buying_type": "AUCTION",
        "daily_budget": str(int(round(daily * 100))), "bid_strategy": "LOWEST_COST_WITHOUT_CAP", "access_token": acc["token"]})
    if r.status_code >= 300:
        raise _bad(r, "Meta")
    return str(r.json()["id"])


def _li_headers() -> dict:
    return LINKEDIN_HEADERS


async def _gaql(acc: dict, query: str) -> list[dict]:
    tok, rows, page = await A.google_ads_token(acc), [], ""
    for _ in range(10):
        r = await _http("POST", f"{A.GOOGLE_ADS}/customers/{acc['customer_id']}/googleAds:search", token=tok, headers=A.google_headers(acc),
                        json={"query": query, **({"pageToken": page} if page else {})})
        if r.status_code >= 300:
            raise _bad(r, "Google Ads")
        j = r.json()
        rows += j.get("results") or []
        page = j.get("nextPageToken") or ""
        if not page:
            break
    return rows


async def remote(acc: dict, a: MkAd) -> dict:
    """Kampagnens rigtige tilstand og dagsbudget hos platformen. daily_dkk=None → platformen oplyser intet dagsbudget på kampagnen."""
    if a.platform == "meta":
        r = await _http("GET", f"{GRAPH}/{a.external_id}", params={"fields": "effective_status,daily_budget,adsets{daily_budget,effective_status}",
                                                                   "access_token": acc["token"]})
        if r.status_code >= 300:
            raise _bad(r, "Meta")
        j = r.json()
        cents = int(j.get("daily_budget") or 0) or sum(int(s.get("daily_budget") or 0) for s in (j.get("adsets") or {}).get("data") or [])
        return {"status": j.get("effective_status", ""), "daily_dkk": cents / 100 if cents else None}
    if a.platform == "google":
        rows = await _gaql(acc, f"SELECT campaign.status, campaign_budget.amount_micros FROM campaign WHERE campaign.id = {int(a.external_id)}")
        if not rows:
            raise R.PermanentError("Kampagnen findes ikke i Google Ads")
        micros = int((rows[0].get("campaignBudget") or {}).get("amountMicros") or 0)
        return {"status": (rows[0].get("campaign") or {}).get("status", ""), "daily_dkk": micros / 1e6 if micros else None}
    r = await _http("GET", f"https://api.linkedin.com/rest/adAccounts/{acc['account_id']}/adCampaigns/{a.external_id}", token=acc["token"], headers=_li_headers())
    if r.status_code >= 300:
        raise _bad(r, "LinkedIn")
    j = r.json()
    amt = (j.get("dailyBudget") or {}).get("amount")
    return {"status": j.get("status", ""), "daily_dkk": float(amt) if amt else None}


async def _set_status(acc: dict, a: MkAd, on: bool) -> None:
    if a.platform == "meta":
        r = await _http("POST", f"{GRAPH}/{a.external_id}", data={"status": "ACTIVE" if on else "PAUSED", "access_token": acc["token"]})
    elif a.platform == "google":
        tok = await A.google_ads_token(acc)
        name = f"customers/{acc['customer_id']}/campaigns/{a.external_id}"
        r = await _http("POST", f"{A.GOOGLE_ADS}/customers/{acc['customer_id']}/campaigns:mutate", token=tok, headers=A.google_headers(acc),
                        json={"operations": [{"update": {"resourceName": name, "status": "ENABLED" if on else "PAUSED"}, "updateMask": "status"}]})
    else:
        r = await _http("POST", f"https://api.linkedin.com/rest/adAccounts/{acc['account_id']}/adCampaigns/{a.external_id}", token=acc["token"],
                        headers={**_li_headers(), "X-RestLi-Method": "PARTIAL_UPDATE"}, json={"patch": {"$set": {"status": "ACTIVE" if on else "PAUSED"}}})
    if r.status_code >= 300:
        raise _bad(r, PLATFORMS[a.platform][0])


_META_LEAD = ("lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead")
_META_BUY = ("omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase")


def meta_row(j: dict) -> dict:
    """Metas svar → nøgletal. Den samme konvertering rapporteres under flere navne, så kun den første bruges. Ren funktion."""
    def pick(rows, names):
        d = {x.get("action_type"): float(x.get("value") or 0) for x in rows or []}
        return next((d[n] for n in names if n in d), None)
    out = {"ad_spend": float(j.get("spend") or 0), "ad_impressions": float(j.get("impressions") or 0), "ad_clicks": float(j.get("clicks") or 0),
           "ad_leads": pick(j.get("actions"), _META_LEAD), "ad_revenue": pick(j.get("action_values"), _META_BUY)}
    return {k: v for k, v in out.items() if v is not None}


async def daily(acc: dict, a: MkAd, start: date, end: date) -> dict[date, dict]:
    """Rigtige tal pr. dag for én kampagne."""
    if a.platform == "meta":
        r = await _http("GET", f"{GRAPH}/{a.external_id}/insights", params={
            "fields": "spend,impressions,clicks,actions,action_values", "time_increment": 1, "limit": 100,
            "time_range": f'{{"since":"{start}","until":"{end}"}}', "access_token": acc["token"]})
        if r.status_code >= 300:
            raise _bad(r, "Meta")
        return {date.fromisoformat(x["date_start"]): meta_row(x) for x in r.json().get("data") or []}
    if a.platform == "google":
        rows = await _gaql(acc, "SELECT segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value "
                                f"FROM campaign WHERE campaign.id = {int(a.external_id)} AND segments.date BETWEEN '{start}' AND '{end}'")
        out = {}
        for x in rows:
            m = x.get("metrics") or {}
            out[date.fromisoformat(x["segments"]["date"])] = {
                "ad_spend": int(m.get("costMicros") or 0) / 1e6, "ad_impressions": float(m.get("impressions") or 0), "ad_clicks": float(m.get("clicks") or 0),
                "ad_leads": float(m.get("conversions") or 0), "ad_revenue": float(m.get("conversionsValue") or 0)}
        return out
    dr = (f"(start:(year:{start.year},month:{start.month},day:{start.day}),end:(year:{end.year},month:{end.month},day:{end.day}))")
    r = await _http("GET", "https://api.linkedin.com/rest/adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY"
                    f"&dateRange={dr}&campaigns=List(urn%3Ali%3AsponsoredCampaign%3A{a.external_id})"
                    "&fields=costInLocalCurrency,impressions,clicks,oneClickLeads,externalWebsiteConversions,dateRange", token=acc["token"], headers=_li_headers())
    if r.status_code >= 300:
        raise _bad(r, "LinkedIn")
    out = {}
    for x in r.json().get("elements") or []:
        s = x["dateRange"]["start"]
        out[date(s["year"], s["month"], s["day"])] = {
            "ad_spend": float(x.get("costInLocalCurrency") or 0), "ad_impressions": float(x.get("impressions") or 0), "ad_clicks": float(x.get("clicks") or 0),
            "ad_leads": float((x.get("oneClickLeads") or 0) + (x.get("externalWebsiteConversions") or 0))}
    return out


async def sync(db, days: int = 7) -> dict:
    """Hent tal for alle koblede kampagner, og kør vagten. Én platform, der fejler, stopper ikke de andre."""
    from app.marketing.analytics import put
    out = {"updated": 0, "errors": [], "paused": []}
    end = today()
    for aid in (await db.scalars(select(MkAd.id).where(MkAd.external_id != ""))).all():
        a = await db.get(MkAd, aid, populate_existing=True)
        try:
            acc = await A.load(db, PLATFORMS[a.platform][1])
            for day, vals in (await daily(acc, a, end - timedelta(days=days), end)).items():
                for k, v in vals.items():
                    await put(db, day, f"ads_{a.platform}", k, v, ref=str(a.id), campaign_id=a.campaign_id, source=PLATFORMS[a.platform][0])
            live = await remote(acc, a)
            a.external_status, a.error = live["status"][:40], ""
            if live["status"] in ("ACTIVE", "ENABLED"):
                a.status = "active"
            elif a.status == "active":
                a.status = "paused"
            await db.commit()
            out["updated"] += 1
            if a.status == "active" and a.approved_budget_dkk <= 0:         # brugerens egen kampagne: rør den ikke, men sig det
                a.error = "Kampagnen kører hos platformen, men du har ikke godkendt et budget her. Godkend det, så JARVIS kan holde øje."
                await db.commit()
            elif a.status == "active" and (why := await guard(db, a, live["daily_dkk"])):
                await pause(db, a.id, why, actor="system")
                out["paused"].append(f"{a.name}: {why}")
        except R.TaskError as e:
            await db.rollback()
            row = await db.get(MkAd, aid, populate_existing=True)
            row.error = str(e)[:500]
            await db.commit()
            out["errors"].append(f"{row.name}: {str(e)[:200]}")
    return out


async def guard(db, a: MkAd, live_daily: float | None) -> str:
    from app.marketing.models import MkBusiness
    b = await db.get(MkBusiness, a.business_id)
    if live_daily is not None and live_daily > a.approved_budget_dkk + 0.5:
        return f"Budgettet hos platformen ({live_daily:.0f} kr. om dagen) er højere end det godkendte ({a.approved_budget_dkk:.0f} kr.)"
    used = await spend(db, today().replace(day=1))
    if b.ad_monthly_limit_dkk > 0 and used >= b.ad_monthly_limit_dkk:
        return f"Månedsloftet på {b.ad_monthly_limit_dkk:.0f} kr. er brugt"
    if a.end_on and a.end_on < today():
        return "Kampagnens slutdato er passeret"
    return ""


def compare_variants(rows: list[dict]) -> dict:
    """A/B: er der en vinder? Kræver mindst 100 klik pr. variant og en tydelig forskel (z ≥ 1,96). Ren funktion."""
    if len(rows) < 2 or any(r["clicks"] < 100 for r in rows):
        return {"winner": None, "why": "For få klik til at afgøre det (mindst 100 pr. variant)"}
    a, b = sorted(rows, key=lambda r: -(r["conversions"] / r["clicks"]))[:2]
    p = (a["conversions"] + b["conversions"]) / (a["clicks"] + b["clicks"])
    se = (p * (1 - p) * (1 / a["clicks"] + 1 / b["clicks"])) ** 0.5
    z = (a["conversions"] / a["clicks"] - b["conversions"] / b["clicks"]) / se if se else 0
    return {"winner": a["name"] if z >= 1.96 else None, "why": "Forskellen er tydelig" if z >= 1.96 else "Forskellen kan være tilfældig"}


