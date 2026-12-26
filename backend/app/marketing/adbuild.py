"""Byg en hel annonce hos Meta eller Google ud fra kladden. ALT oprettes med kampagnen på pause, så intet bruger penge, før brugeren starter den.

* Meta: kampagne → annoncesæt → én annonce pr. variant. Hvert trins id gemmes med det samme, så et nyt forsøg fortsætter i stedet for at lave dubletter.
* Google: budget, søgekampagne, annoncegruppe, søgeord og responsiv søgeannonce i ét samlet kald. Enten oprettes det hele eller intet.
"""
from __future__ import annotations

import json
import re
import time

from app.infra import runtime as R
from app.infra.engines.social import GRAPH
from app.marketing import accounts as A

# mål → (optimering, kræver pixel, hændelse)
META = {"traffic": ("LINK_CLICKS", ""), "awareness": ("REACH", ""), "leads": ("OFFSITE_CONVERSIONS", "LEAD"), "sales": ("OFFSITE_CONVERSIONS", "PURCHASE")}
CTA = {"kontakt": "CONTACT_US", "tilbud": "GET_QUOTE", "book": "BOOK_NOW", "bestil": "BOOK_NOW", "køb": "SHOP_NOW", "tilmeld": "SIGN_UP"}
GOOGLE_DK = "geoTargetConstants/2208"


def clean_setup(raw: dict | None) -> dict:
    """Det ekstra, en rigtig annonce skal bruge. Ren funktion."""
    raw = raw if isinstance(raw, dict) else {}

    def lines(k, n, limit):
        v = raw.get(k) or []
        v = v if isinstance(v, list) else re.split(r"[\n,]", str(v))
        return list(dict.fromkeys(re.sub(r"\s+", " ", str(x)).strip()[:limit] for x in v if str(x).strip()))[:n]
    pixel = re.sub(r"\D", "", str(raw.get("pixel_id") or ""))[:25]
    asset = str(raw.get("asset_id") or "")
    return {"keywords": lines("keywords", 30, 80), "places": lines("places", 15, 60), "pixel_id": pixel, "asset_id": int(asset) if asset.isdigit() else None}


def cta_of(text: str) -> str:
    t = (text or "").lower()
    return next((v for k, v in CTA.items() if k in t), "LEARN_MORE")


def missing(a, *, page: bool = True) -> list[str]:
    """Hvad mangler, før hele annoncen kan oprettes? Tom liste = klar. Ren funktion."""
    s, out = a.setup or {}, []
    if a.platform == "linkedin":
        return ["LinkedIn-kampagner oprettes i Campaign Manager"]
    if not a.landing_url:
        out.append("landingsside")
    if a.platform == "meta":
        if a.objective not in META:
            out.append("et andet mål (trafik, kendskab, leads eller salg)")
        elif META[a.objective][1] and not s.get("pixel_id"):
            out.append("id på jeres Meta-pixel (ellers vælg målet Trafik)")
        if not s.get("asset_id"):
            out.append("et godkendt billede")
        if not any(v.get("text") and v.get("headline") for v in a.variants or []):
            out.append("mindst én variant med overskrift og tekst")
        if not page:
            out.append("en forbundet Facebook-side")
    else:
        h, d = google_texts(a)
        if len(h) < 3:
            out.append(f"{3 - len(h)} overskrifter mere på højst 30 tegn")
        if len(d) < 2:
            out.append(f"{2 - len(d)} tekster mere på højst 90 tegn")
        if not s.get("keywords"):
            out.append("søgeord")
    return out


def google_texts(a) -> tuple[list[str], list[str]]:
    v = a.variants or []
    pick = lambda k, n: list(dict.fromkeys(x[k].strip() for x in v if x.get(k) and len(x[k].strip()) <= n))   # noqa: E731
    return pick("headline", 30)[:15], pick("text", 90)[:4]


async def _meta(path: str, acc: dict, data: dict, what: str) -> str:
    from app.marketing.ads import _bad, _http
    r = await _http("POST", f"{GRAPH}/{path}", data={k: v if isinstance(v, str) else json.dumps(v) for k, v in data.items()} | {"access_token": acc["token"]})
    if r.status_code >= 300:
        e = _bad(r, "Meta")
        raise type(e)(f"{what}: {e}") from None
    return str(r.json()["id"])


async def _meta_geo(acc: dict, places: list[str]) -> dict:
    from app.marketing.ads import _bad, _http
    if not places:
        return {"countries": ["DK"]}
    cities = []
    for p in places:
        r = await _http("GET", f"{GRAPH}/search", params={"type": "adgeolocation", "location_types": '["city"]', "country_code": "DK", "q": p, "limit": 1, "access_token": acc["token"]})
        if r.status_code >= 300:
            raise _bad(r, "Meta")
        hit = (r.json().get("data") or [None])[0]
        if not hit:
            raise R.PermanentError(f"Meta kender ikke byen \"{p}\". Ret den, eller lad feltet stå tomt for hele Danmark.")
        cities.append({"key": str(hit["key"]), "radius": 17, "distance_unit": "kilometer"})
    return {"cities": cities}


async def meta(db, acc: dict, a, daily: float, *, page_id: str, image: str, advertiser: str) -> None:
    """Opret det, der mangler. a.external_id og a.setup["made"] opdateres og gemmes undervejs."""
    made = dict((a.setup or {}).get("made") or {})

    async def keep(**kw):
        made.update(kw)
        a.setup = {**(a.setup or {}), "made": dict(made)}
        await db.commit()
    if made.get("busy", 0) > time.time():
        raise ValueError("Annoncen er ved at blive oprettet. Vent et øjeblik, og opdatér siden.")
    await keep(busy=int(time.time()) + 120)                    # to tryk må ikke give to kampagner; låsen udløber, hvis serveren dør
    try:
        await _meta_steps(db, acc, a, daily, made, keep, page_id=page_id, image=image, advertiser=advertiser)
        await keep(complete=True, busy=0)
    except Exception:
        await keep(busy=0)
        raise


async def _meta_steps(db, acc: dict, a, daily: float, made: dict, keep, *, page_id: str, image: str, advertiser: str) -> None:
    from app.marketing.ads import _meta_create
    s, act = a.setup or {}, f"act_{acc['ad_account_id']}"
    geo = await _meta_geo(acc, s.get("places") or []) if "adset" not in made else {}      # slå byerne op, før noget oprettes
    if not a.external_id:
        a.external_id = await _meta_create(acc, a, daily)
        a.external_status = "PAUSED"
        await db.commit()
    goal, event = META[a.objective]
    if "adset" not in made:
        body = {"name": a.name, "campaign_id": a.external_id, "status": "ACTIVE", "billing_event": "IMPRESSIONS", "optimization_goal": goal,
                "targeting": {"geo_locations": geo, "age_min": 18, "targeting_automation": {"advantage_audience": 0}},
                "dsa_beneficiary": advertiser, "dsa_payor": advertiser}
        if a.objective != "awareness":
            body["destination_type"] = "WEBSITE"
        if event:
            body["promoted_object"] = {"pixel_id": s["pixel_id"], "custom_event_type": event}
        if a.end_on:
            body["end_time"] = f"{a.end_on.isoformat()}T23:59:00+0100"
        await keep(adset=await _meta(f"{act}/adsets", acc, body, "Annoncesættet blev ikke oprettet"))
    done = list(made.get("ads") or [])
    variants = [v for v in a.variants if v.get("text") and v.get("headline")]
    for i, v in enumerate(variants[len(done):], len(done) + 1):
        story = {"page_id": page_id, "link_data": {"link": a.landing_url, "message": v["text"], "name": v["headline"], "picture": image,
                                                   "call_to_action": {"type": cta_of(v.get("cta", "")), "value": {"link": a.landing_url}}}}
        creative = await _meta(f"{act}/adcreatives", acc, {"name": f"{a.name} {i}", "object_story_spec": story}, f"Annonce {i} blev ikke oprettet")
        done.append(await _meta(f"{act}/ads", acc, {"name": f"{a.name} {i}", "adset_id": made["adset"], "creative": {"creative_id": creative}, "status": "ACTIVE"},
                                f"Annonce {i} blev ikke oprettet"))
        await keep(ads=list(done))


def google_ops(a, cid: str, daily: float, geo: list[str], stamp: str) -> list[dict]:
    """Hele søgekampagnen som én transaktion med midlertidige id'er. Ren funktion."""
    h, d = google_texts(a)
    r = f"customers/{cid}"
    budget, camp, group = f"{r}/campaignBudgets/-1", f"{r}/campaigns/-2", f"{r}/adGroups/-3"
    ops = [{"campaignBudgetOperation": {"create": {"resourceName": budget, "name": f"{a.name} {stamp}", "amountMicros": str(int(round(daily * 1_000_000))),
                                                   "deliveryMethod": "STANDARD", "explicitlyShared": False}}},
           {"campaignOperation": {"create": {"resourceName": camp, "name": f"{a.name} {stamp}", "status": "PAUSED", "advertisingChannelType": "SEARCH", "campaignBudget": budget,
                                             "targetSpend": {}, "containsEuPoliticalAdvertising": "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
                                             "networkSettings": {"targetGoogleSearch": True, "targetSearchNetwork": False, "targetContentNetwork": False}}}}]
    ops += [{"campaignCriterionOperation": {"create": {"campaign": camp, "location": {"geoTargetConstant": g}}}} for g in geo]
    ops.append({"adGroupOperation": {"create": {"resourceName": group, "name": a.name, "campaign": camp, "status": "ENABLED", "type": "SEARCH_STANDARD"}}})
    ops += [{"adGroupCriterionOperation": {"create": {"adGroup": group, "status": "ENABLED", "keyword": {"text": k, "matchType": "PHRASE"}}}} for k in a.setup["keywords"]]
    ops.append({"adGroupAdOperation": {"create": {"adGroup": group, "status": "ENABLED", "ad": {"finalUrls": [a.landing_url], "responsiveSearchAd": {
        "headlines": [{"text": x} for x in h], "descriptions": [{"text": x} for x in d]}}}}})
    return ops


async def google(db, acc: dict, a, daily: float, stamp: str) -> None:
    from app.marketing.ads import _bad, _http
    tok, head = await A.google_ads_token(acc), A.google_headers(acc)
    geo = []
    if places := (a.setup or {}).get("places"):
        r = await _http("POST", f"{A.GOOGLE_ADS}/geoTargetConstants:suggest", token=tok, headers=head, json={"locale": "da", "countryCode": "DK", "locationNames": {"names": places}})
        if r.status_code >= 300:
            raise _bad(r, "Google Ads")
        hits = {}
        for x in r.json().get("geoTargetConstantSuggestions") or []:
            hits.setdefault(str(x.get("searchTerm") or "").lower(), (x.get("geoTargetConstant") or {}).get("resourceName"))
        geo = [hits.get(p.lower()) for p in places]
        if lost := [p for p, g in zip(places, geo, strict=True) if not g]:
            raise R.PermanentError(f"Google kender ikke: {', '.join(lost)}. Ret det, eller lad feltet stå tomt for hele Danmark.")
    r = await _http("POST", f"{A.GOOGLE_ADS}/customers/{acc['customer_id']}/googleAds:mutate", token=tok, headers=head,
                    json={"mutateOperations": google_ops(a, acc["customer_id"], daily, geo or [GOOGLE_DK], stamp)})
    if r.status_code >= 300:
        raise _bad(r, "Google Ads")
    name = next((x["campaignResult"]["resourceName"] for x in r.json().get("mutateOperationResponses") or [] if x.get("campaignResult")), "")
    if not name:
        raise R.Uncertain("Google svarede uden et kampagne-id. Tjek Google Ads, før du prøver igen.")
    a.external_id, a.external_status, a.setup = name.rsplit("/", 1)[1], "PAUSED", {**(a.setup or {}), "made": {"complete": True}}
    await db.commit()
