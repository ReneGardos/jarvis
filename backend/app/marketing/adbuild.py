"""Byg en hel annonce hos Meta, Google eller LinkedIn ud fra kladden. ALT oprettes med kampagnen på pause, så intet bruger penge, før brugeren starter den.

* Meta: kampagne → annoncesæt → én annonce pr. variant. Hvert trins id gemmes med det samme, så et nyt forsøg fortsætter i stedet for at lave dubletter.
* Google: budget, søgekampagne, annoncegruppe, søgeord og responsiv søgeannonce i ét samlet kald. Enten oprettes det hele eller intet.
* Hos LinkedIn oprettes en kampagnegruppe → kampagne → én annonce pr. variant. Genoptages som hos Meta.
"""
from __future__ import annotations

import json
import re
import time
from datetime import datetime
from urllib.parse import quote

from app.infra import runtime as R
from app.infra.engines import social as SO
from app.infra.engines.social import GRAPH
from app.marketing import accounts as A

# mål → (optimering, kræver pixel, hændelse)
META = {"traffic": ("LINK_CLICKS", ""), "awareness": ("REACH", ""), "leads": ("OFFSITE_CONVERSIONS", "LEAD"), "sales": ("OFFSITE_CONVERSIONS", "PURCHASE")}
CTA = {"kontakt": "CONTACT_US", "tilbud": "GET_QUOTE", "book": "BOOK_NOW", "bestil": "BOOK_NOW", "køb": "SHOP_NOW", "tilmeld": "SIGN_UP"}
GOOGLE_DK = "geoTargetConstants/2208"
# mål → (LinkedIns mål, det budgettet optimeres efter). Leads kræver en formular og salg en konvertering, som skal laves hos LinkedIn.
LINKEDIN = {"traffic": ("WEBSITE_VISIT", "MAX_CLICK"), "awareness": ("BRAND_AWARENESS", "MAX_IMPRESSION")}
LI = "https://api.linkedin.com/rest"
ENGLISH = {"københavn": "Copenhagen"}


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
    elif a.platform == "linkedin":
        if a.objective not in LINKEDIN:
            out.append("et andet mål (trafik eller kendskab)")
        if not s.get("asset_id"):
            out.append("et godkendt billede")
        if not any(v.get("text") and v.get("headline") for v in a.variants or []):
            out.append("mindst én variant med overskrift og tekst")
        if not page:
            out.append("en forbundet virksomhedsside på LinkedIn (ikke en profil)")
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


async def _resumable(db, a, steps) -> None:
    """Kør trinene, som opretter det, der mangler. a.external_id og a.setup["made"] opdateres og gemmes undervejs."""
    made = dict((a.setup or {}).get("made") or {})

    async def keep(**kw):
        made.update(kw)
        a.setup = {**(a.setup or {}), "made": dict(made)}
        await db.commit()
    if made.get("busy", 0) > time.time():
        raise ValueError("Annoncen er ved at blive oprettet. Vent et øjeblik, og opdatér siden.")
    await keep(busy=int(time.time()) + 120)                    # to tryk må ikke give to kampagner; låsen udløber, hvis serveren dør
    try:
        await steps(made, keep)
        await keep(complete=True, busy=0)
    except Exception:
        await keep(busy=0)
        raise


async def meta(db, acc: dict, a, daily: float, *, page_id: str, image: str, advertiser: str) -> None:
    await _resumable(db, a, lambda made, keep: _meta_steps(db, acc, a, daily, made, keep, page_id=page_id, image=image, advertiser=advertiser))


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


async def _li(method: str, path: str, acc: dict, what: str, **kw):
    from app.marketing.ads import _bad, _http
    r = await _http(method, f"{LI}/{path}", token=acc["token"], headers=SO.LINKEDIN_HEADERS, **kw)
    if r.status_code >= 300:
        e = _bad(r, "LinkedIn")
        raise type(e)(f"{what}: {e}") from None
    return r


def _made_id(r, what: str) -> str:
    """LinkedIn svarer med id'et i en header, enten som tal eller som urn:li:…:tal."""
    if not (x := str(r.headers.get("x-restli-id") or "").rsplit(":", 1)[-1]):
        raise R.Uncertain(f"LinkedIn svarede uden id på {what}. Tjek Campaign Manager, før du prøver igen.")
    return x


async def _li_geo(acc: dict, places: list[str]) -> list[str]:
    """Bynavne → LinkedIns steder. Kun steder i Danmark, og hellere en fejl end et forkert sted."""
    out = []
    for p in places or ["Denmark"]:
        q = quote(ENGLISH.get(p.lower(), p), safe="")
        r = await _li("GET", f"adTargetingEntities?q=typeahead&query={q}&facet=urn%3Ali%3AadTargetingFacet%3Alocations&queryVersion=QUERY_USES_URNS"
                      "&locale.language=en&locale.country=US", acc, "Byerne blev ikke slået op")
        names = [(str(x.get("name") or ""), x.get("urn")) for x in r.json().get("elements") or [] if x.get("urn")]
        hit = next((u for n, u in names if n == "Denmark" or (places and n.endswith("Denmark"))), None)
        if not hit:
            raise R.PermanentError(f"LinkedIn kender ikke byen \"{p}\". Prøv det engelske navn, eller lad feltet stå tomt for hele Danmark.")
        out.append(hit)
    return list(dict.fromkeys(out))


def linkedin_campaign(a, account: str, group: str, daily: float, geo: list[str], start_ms: int) -> dict:
    """Kampagnen på pause med det godkendte dagsbudget i kroner. Ren funktion."""
    goal, optimise = LINKEDIN[a.objective]
    both = [{"or": {"urn:li:adTargetingFacet:locations": geo}}, {"or": {"urn:li:adTargetingFacet:interfaceLocales": ["urn:li:locale:da_DK"]}}]
    return {"account": account, "campaignGroup": group, "name": a.name, "status": "PAUSED", "type": "SPONSORED_UPDATES", "objectiveType": goal,
            "optimizationTargetType": optimise, "costType": "CPM", "unitCost": {"amount": "0", "currencyCode": "DKK"},
            "dailyBudget": {"amount": f"{daily:.2f}", "currencyCode": "DKK"}, "creativeSelection": "OPTIMIZED", "locale": {"country": "DK", "language": "da"},
            "offsiteDeliveryEnabled": False, "audienceExpansionEnabled": False, "politicalIntent": "NOT_POLITICAL",
            "runSchedule": {"start": start_ms, **({"end": _end_ms(a.end_on)} if a.end_on else {})}, "targetingCriteria": {"include": {"and": both}}}


def _end_ms(day) -> int:
    from app.marketing.core import TZ
    return int(datetime(day.year, day.month, day.day, 23, 59, tzinfo=TZ).timestamp() * 1000)


async def linkedin(db, acc: dict, a, daily: float, *, author: str, image: str) -> None:
    await _resumable(db, a, lambda made, keep: _linkedin_steps(db, acc, a, daily, made, keep, author=author, image=image))


async def _linkedin_steps(db, acc: dict, a, daily: float, made: dict, keep, *, author: str, image: str) -> None:
    root, account = f"adAccounts/{acc['account_id']}", f"urn:li:sponsoredAccount:{acc['account_id']}"
    start_ms = int(time.time() * 1000) + 60_000
    if not a.external_id:                                     # alt, der kan sige nej, prøves, før noget oprettes
        cur = (await _li("GET", root, acc, "Annoncekontoen blev ikke fundet")).json().get("currency")
        if cur != "DKK":
            raise R.PermanentError(f"Annoncekontoen afregner i {cur or 'ukendt valuta'}, men budgettet er godkendt i DKK. Brug en konto i DKK.")
        geo = await _li_geo(acc, (a.setup or {}).get("places") or [])
    asset = a.setup["asset_id"]
    if "image" not in made or made.get("image_of") != asset:      # billedet kan være skiftet ud efter et afbrudt forsøg
        await keep(image=await SO.linkedin_image(acc["token"], author, {"url": image}), image_of=asset)
    if not a.external_id:
        if "group" not in made:
            r = await _li("POST", f"{root}/adCampaignGroups", acc, "Kampagnegruppen blev ikke oprettet",
                          json={"account": account, "name": a.name, "status": "ACTIVE", "runSchedule": {"start": start_ms}})
            await keep(group=_made_id(r, "kampagnegruppen"))
        r = await _li("POST", f"{root}/adCampaigns", acc, "Kampagnen blev ikke oprettet",
                      json=linkedin_campaign(a, account, f"urn:li:sponsoredCampaignGroup:{made['group']}", daily, geo, start_ms))
        a.external_id, a.external_status = _made_id(r, "kampagnen"), "PAUSED"
        await db.commit()
    done = list(made.get("ads") or [])
    variants = [v for v in a.variants if v.get("text") and v.get("headline")]
    for i, v in enumerate(variants[len(done):], len(done) + 1):
        post = {"adContext": {"dscAdAccount": account, "dscStatus": "ACTIVE"}, "author": author, "commentary": SO.linkedin_text(v["text"]), "visibility": "PUBLIC",
                "lifecycleState": "PUBLISHED", "isReshareDisabledByAuthor": False,
                "content": {"article": {"source": a.landing_url, "title": v["headline"], "thumbnail": made["image"]}}}
        r = await _li("POST", f"{root}/creatives?action=createInline", acc, f"Annonce {i} blev ikke oprettet",
                      json={"creative": {"inlineContent": {"post": post}, "campaign": f"urn:li:sponsoredCampaign:{a.external_id}", "intendedStatus": "ACTIVE"}})
        done.append(_made_id(r, f"annonce {i}"))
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
