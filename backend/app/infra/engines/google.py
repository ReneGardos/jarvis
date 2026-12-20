"""ENGINE THREE – Google Search & Analytics Engine (official APIs only, no paid SEO platform).

* Search Console API (searchAnalytics.query) – queries, pages, countries, devices, search appearance; clicks,
  impressions, CTR, average position.
* Google Analytics Data API v1beta (runReport) – active users, sessions, page views, traffic sources, landing pages,
  engagement, events and key events (GA4's new name for conversions) where the property has them.
* OAuth 2.0 re-uses the existing Google login in app/services/connect.py (PKCE, refresh tokens, Fernet-encrypted per
  user). Two new connection kinds: "gsc" (webmasters.readonly) and "ga4" (analytics.readonly). Revoking = deleting
  the connection under Forbindelser.

Nothing is ever invented: if a property has no connection, no data or the API refuses, the task fails with that
reason. The analysis functions below are pure and only ever look at rows the API returned.
"""
from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta, timezone
from urllib.parse import quote

from app.infra import runtime as R
from app.infra.registry import TaskContext, handler

GSC_API = "https://www.googleapis.com/webmasters/v3"
GA4_API = "https://analyticsdata.googleapis.com/v1beta"
GA_ADMIN = "https://analyticsadmin.googleapis.com/v1beta"
GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly"
GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly"
GSC_DIMENSIONS = ("query", "page", "country", "device", "searchAppearance", "date")
GA4_METRICS = ("activeUsers", "sessions", "screenPageViews", "engagementRate", "averageSessionDuration", "keyEvents")
DATA_DELAY_DAYS = 3          # Search Console data is final after ~2–3 days


# ------------------------------------------------------------------ periods (pure)
def periods(days: int = 28, today: date | None = None) -> tuple[tuple[str, str], tuple[str, str]]:
    """(current, previous) date ranges of equal length, ending DATA_DELAY_DAYS ago."""
    end = (today or date.today()) - timedelta(days=DATA_DELAY_DAYS)
    start = end - timedelta(days=days - 1)
    pend = start - timedelta(days=1)
    pstart = pend - timedelta(days=days - 1)
    return (start.isoformat(), end.isoformat()), (pstart.isoformat(), pend.isoformat())


def gsc_body(start: str, end: str, dimensions: list[str], row_limit: int = 1000, start_row: int = 0) -> dict:
    bad = [d for d in dimensions if d not in GSC_DIMENSIONS]
    if bad:
        raise R.PermanentError(f"Ukendte dimensioner: {', '.join(bad)}")
    return {"startDate": start, "endDate": end, "dimensions": dimensions, "rowLimit": max(1, min(25000, row_limit)),
            "startRow": max(0, start_row), "type": "web", "dataState": "final"}


def ga4_body(start: str, end: str, dimensions: list[str], metrics: list[str], limit: int = 1000) -> dict:
    return {"dateRanges": [{"startDate": start, "endDate": end}], "dimensions": [{"name": d} for d in dimensions],
            "metrics": [{"name": m} for m in metrics], "limit": max(1, min(100000, limit)), "keepEmptyRows": False}


def gsc_rows(resp: dict, dimensions: list[str]) -> list[dict]:
    out = []
    for r in resp.get("rows") or []:
        keys = r.get("keys") or []
        row = {d: (keys[i] if i < len(keys) else "") for i, d in enumerate(dimensions)}
        row.update(clicks=float(r.get("clicks", 0)), impressions=float(r.get("impressions", 0)), ctr=float(r.get("ctr", 0)),
                   position=float(r.get("position", 0)))
        out.append(row)
    return out


def ga4_rows(resp: dict) -> list[dict]:
    dims = [h["name"] for h in resp.get("dimensionHeaders") or []]
    mets = [h["name"] for h in resp.get("metricHeaders") or []]
    out = []
    for r in resp.get("rows") or []:
        row = {d: v.get("value", "") for d, v in zip(dims, r.get("dimensionValues") or [])}
        for m, v in zip(mets, r.get("metricValues") or []):
            try:
                row[m] = float(v.get("value", 0))
            except (TypeError, ValueError):
                row[m] = 0.0
        out.append(row)
    return out


def api_error(status: int, text: str) -> R.TaskError:
    """Google error → our error class. Quota errors (429, or 403 with a quota/rate reason) are transient."""
    low = (text or "").lower()
    if status == 403 and any(w in low for w in ("service_disabled", "accessnotconfigured", "has not been used in project", "is disabled")):
        m = re.search(r"https://console\.(?:developers|cloud)\.google\.com/apis/[^\s\"'\\]+", text or "")
        where = f" Slå det til her: {m.group(0)}" if m else " Slå det til under APIs & Services i Google Cloud."
        return R.PermanentError("Google-API'et er ikke slået til i dit Google Cloud-projekt endnu." + where +
                                " Vent et minut efter, og tryk Prøv igen.")
    if status == 429 or (status == 403 and any(w in low for w in ("quota", "ratelimit", "rate limit", "resource_exhausted"))):
        return R.TaskError(f"Googles kvote er brugt lige nu ({status}) – Jarvis prøver igen senere")
    kind = R.classify_http(status)
    if kind == "auth":
        return R.AuthError(f"Google afviste adgangen ({status}). Forbind kontoen igen, eller tjek at den har adgang til egenskaben.")
    if kind == "transient":
        return R.TaskError(f"Google svarede {status} – prøver igen")
    return R.PermanentError(f"Google afviste forespørgslen ({status}): {text[:200]}")


# ------------------------------------------------------------------ analysis (pure, only real rows)
def totals(rows: list[dict]) -> dict:
    clicks = sum(r["clicks"] for r in rows)
    impr = sum(r["impressions"] for r in rows)
    pos = sum(r["position"] * r["impressions"] for r in rows) / impr if impr else 0.0
    return {"clicks": round(clicks), "impressions": round(impr), "ctr": round(clicks / impr, 4) if impr else 0.0, "position": round(pos, 1)}


def pct_change(new: float, old: float) -> float | None:
    if not old:
        return None
    return round(100.0 * (new - old) / old, 1)


def compare(cur: list[dict], prev: list[dict]) -> dict:
    a, b = totals(cur), totals(prev)
    return {"current": a, "previous": b, "change_pct": {k: pct_change(a[k], b[k]) for k in ("clicks", "impressions", "ctr")},
            "position_change": round(a["position"] - b["position"], 1) if a["position"] and b["position"] else None}


def declining(cur: list[dict], prev: list[dict], key: str = "query", *, min_prev_clicks: float = 10, min_drop_pct: float = 30) -> list[dict]:
    now = {r[key]: r for r in cur}
    out = []
    for r in prev:
        if r["clicks"] < min_prev_clicks:
            continue
        c = now.get(r[key], {"clicks": 0.0, "impressions": 0.0, "position": 0.0})
        ch = pct_change(c["clicks"], r["clicks"])
        if ch is not None and ch <= -min_drop_pct:
            out.append({key: r[key], "clicks_before": round(r["clicks"]), "clicks_now": round(c["clicks"]), "change_pct": ch,
                        "position_before": round(r["position"], 1), "position_now": round(c["position"], 1) if c["position"] else None})
    return sorted(out, key=lambda x: x["clicks_now"] - x["clicks_before"])[:25]


def expected_ctr(position: float) -> float:
    """A rough, generic organic CTR benchmark by average position (heuristic, labelled as such in the UI).
    Only used to flag pages for a human look – never shown as a fact about the site."""
    if position <= 0:
        return 0.0
    return max(0.01, 0.30 * math.exp(-0.32 * (position - 1)))


def low_ctr(rows: list[dict], key: str = "page", *, min_impressions: float = 200, factor: float = 0.5) -> list[dict]:
    out = []
    for r in rows:
        if r["impressions"] >= min_impressions and r["position"] and r["ctr"] < expected_ctr(r["position"]) * factor:
            out.append({key: r[key], "impressions": round(r["impressions"]), "clicks": round(r["clicks"]), "ctr": round(r["ctr"], 4),
                        "position": round(r["position"], 1), "benchmark_ctr": round(expected_ctr(r["position"]), 4)})
    return sorted(out, key=lambda x: -x["impressions"])[:25]


def striking_distance(rows: list[dict], key: str = "query", *, lo: float = 4, hi: float = 15, min_impressions: float = 100) -> list[dict]:
    """Ranking just below the top results with real demand → the most realistic improvement potential."""
    out = [{key: r[key], "impressions": round(r["impressions"]), "clicks": round(r["clicks"]), "position": round(r["position"], 1)}
           for r in rows if lo <= r["position"] <= hi and r["impressions"] >= min_impressions]
    return sorted(out, key=lambda x: -x["impressions"])[:25]


def trend(series: list[tuple[str, float]]) -> dict:
    """Least-squares slope over a daily series → direction and % change per week relative to the mean."""
    pts = [(i, v) for i, (_, v) in enumerate(sorted(series))]
    n = len(pts)
    if n < 7:
        return {"direction": "for få data", "weekly_change_pct": None, "days": n}
    mx, my = sum(x for x, _ in pts) / n, sum(y for _, y in pts) / n
    den = sum((x - mx) ** 2 for x, _ in pts)
    slope = sum((x - mx) * (y - my) for x, y in pts) / den if den else 0.0
    wk = round(100.0 * slope * 7 / my, 1) if my else None
    direction = "stigende" if wk and wk > 3 else "faldende" if wk and wk < -3 else "stabil"
    return {"direction": direction, "weekly_change_pct": wk, "days": n}


def recommendations(snapshot: dict) -> list[dict]:
    """Concrete, data-backed suggestions. id is stable so the same finding is tracked over time, not duplicated."""
    recs = []
    for r in snapshot.get("low_ctr_pages", [])[:5]:
        recs.append({"id": f"ctr:{r['page']}"[:200], "type": "ctr", "target": r["page"], "metric": "ctr", "baseline": r["ctr"],
                     "text": f"Siden {r['page']} vises {r['impressions']} gange, men kun {r['ctr'] * 100:.1f} % klikker (position {r['position']}). "
                             "Skriv en tydeligere titel og meta-beskrivelse, der matcher søgningerne."})
    for r in snapshot.get("declining_queries", [])[:5]:
        recs.append({"id": f"decline:{r['query']}"[:200], "type": "decline", "target": r["query"], "metric": "clicks",
                     "baseline": r["clicks_now"],
                     "text": f"Søgningen \"{r['query']}\" er faldet fra {r['clicks_before']} til {r['clicks_now']} klik ({r['change_pct']} %). "
                             "Tjek om siden stadig besvarer søgningen, og om konkurrenter har bedre indhold."})
    for r in snapshot.get("striking_distance", [])[:5]:
        recs.append({"id": f"rank:{r['query']}"[:200], "type": "rank", "target": r["query"], "metric": "position",
                     "baseline": r["position"],
                     "text": f"\"{r['query']}\" ligger på position {r['position']} med {r['impressions']} visninger. "
                             "Et afsnit, der svarer direkte på søgningen, og interne links kan løfte den ind i top 3."})
    return recs


def merge_recommendations(old: list[dict], new: list[dict], now_iso: str) -> list[dict]:
    """Keep status/history of existing recs (implemented, dismissed), add new ones as 'open'."""
    by_id = {r["id"]: r for r in old}
    for r in new:
        if r["id"] in by_id:
            by_id[r["id"]] = {**r, **{k: by_id[r["id"]][k] for k in ("status", "created", "implemented_at", "baseline") if k in by_id[r["id"]]}}
        else:
            by_id[r["id"]] = {**r, "status": "open", "created": now_iso}
    return list(by_id.values())[:200]


def measure(recs: list[dict], snapshot: dict) -> list[dict]:
    """Results over time: for implemented recommendations, compare the baseline with today's real value."""
    pages = {r["page"]: r for r in snapshot.get("pages", [])}
    queries = {r["query"]: r for r in snapshot.get("queries", [])}
    out = []
    for r in recs:
        if r.get("status") != "implemented":
            continue
        row = pages.get(r["target"]) if r["type"] == "ctr" else queries.get(r["target"])
        now = None if row is None else (row["ctr"] if r["metric"] == "ctr" else row["clicks"] if r["metric"] == "clicks" else row["position"])
        better = None if now is None else (now < r["baseline"] if r["metric"] == "position" else now > r["baseline"])
        out.append({"id": r["id"], "metric": r["metric"], "baseline": r["baseline"], "now": now, "improved": better})
    return out


def weekly_report(name: str, snap: dict) -> str:
    c = snap.get("search", {}).get("compare", {})
    cur, ch = c.get("current", {}), c.get("change_pct", {})
    fmt = lambda v: "–" if v is None else f"{v:+.1f} %"  # noqa: E731
    lines = [f"# Ugerapport – {name}", f"Periode: {snap.get('period', {}).get('current')} (sammenlignet med {snap.get('period', {}).get('previous')})", ""]
    if cur:
        lines += ["## Google-søgning (Search Console)",
                  f"- Klik: {cur.get('clicks')} ({fmt(ch.get('clicks'))})", f"- Visninger: {cur.get('impressions')} ({fmt(ch.get('impressions'))})",
                  f"- CTR: {cur.get('ctr', 0) * 100:.2f} % ({fmt(ch.get('ctr'))})", f"- Gns. position: {cur.get('position')}", ""]
    ga = snap.get("analytics", {})
    if ga.get("totals"):
        t = ga["totals"]
        lines += ["## Besøg (Google Analytics)", f"- Aktive brugere: {round(t.get('activeUsers', 0))}", f"- Sessioner: {round(t.get('sessions', 0))}",
                  f"- Sidevisninger: {round(t.get('screenPageViews', 0))}", f"- Engagement: {t.get('engagementRate', 0) * 100:.1f} %",
                  f"- Tendens: {ga.get('trend', {}).get('direction', '–')}", ""]
        if "keyEvents" in t:
            lines.insert(-1, f"- Konverteringer (key events): {round(t['keyEvents'])}")
    recs = [r for r in snap.get("recommendations", []) if r.get("status") == "open"][:6]
    if recs:
        lines += ["## Anbefalinger", *[f"- {r['text']}" for r in recs], ""]
    m = snap.get("results", [])
    if m:
        lines += ["## Resultater af gennemførte anbefalinger",
                  *[f"- {x['id']}: {x['metric']} {x['baseline']} → {x['now'] if x['now'] is not None else 'ingen data'}"
                    f"{' (bedre)' if x['improved'] else ' (ikke bedre endnu)' if x['improved'] is False else ''}" for x in m], ""]
    if not cur and not ga.get("totals"):
        lines.append("Ingen data endnu – forbind Search Console og/eller Analytics for dette website.")
    return "\n".join(lines)


def site_domain(site_url: str) -> str:
    """sc-domain:eksempel.dk / https://www.eksempel.dk/ → eksempel.dk (pure)."""
    s = (site_url or "").lower().removeprefix("sc-domain:")
    s = re.sub(r"^https?://", "", s).split("/")[0]
    return s.removeprefix("www.")


def _plain(name: str) -> str:
    """"René Gardos" → "renegardos" (pure)."""
    import unicodedata
    s = unicodedata.normalize("NFKD", name.lower())
    return re.sub(r"[^a-z0-9]", "", "".join(ch for ch in s if not unicodedata.combining(ch)))


def match_properties(sites: list[dict], props: list[dict]) -> list[dict]:
    """Pair Search Console sites with GA4 properties so the user never types an id (pure).
    A GA4 property belongs to a site when its name contains the site's domain or its brand word; with exactly one of each
    they are paired. Unpaired GA4 properties become their own entries. At most 8 websites."""
    out, used = [], set()
    seen = set()
    for s in sites:
        dom = site_domain(s.get("site_url", ""))
        if not dom or dom in seen or s.get("permission") == "siteUnverifiedUser":
            continue
        seen.add(dom)
        stem = _plain(dom.split(".")[0])
        hit = next((p for p in props if p.get("property") not in used and
                    (dom in (p.get("name") or "").lower() or (len(stem) >= 4 and stem in _plain(p.get("name") or "")))), None)
        out.append({"name": dom, "site_url": s["site_url"], "gsc_conn_id": s.get("conn_id", ""),
                    "ga4_property": (hit or {}).get("property", ""), "ga4_conn_id": (hit or {}).get("conn_id", "")})
        if hit:
            used.add(hit["property"])
    free = [p for p in props if p.get("property") not in used]
    if len(out) == 1 and not out[0]["ga4_property"] and len(free) == 1:
        out[0].update(ga4_property=free[0]["property"], ga4_conn_id=free[0].get("conn_id", ""))
        free = []
    out += [{"name": p.get("name") or p["property"], "site_url": "", "gsc_conn_id": "", "ga4_property": p["property"],
             "ga4_conn_id": p.get("conn_id", "")} for p in free if p.get("property")]
    return out[:8]


def overview(snap: dict) -> dict:
    """What the phone shows for one website: headline numbers, best queries, nearly-there queries, top advice (pure)."""
    snap = snap or {}
    c = (snap.get("search") or {}).get("compare") or {}
    ga = snap.get("analytics") or {}
    t = ga.get("totals") or {}
    return {"period": (snap.get("period") or {}).get("current"), "fetched_at": snap.get("fetched_at"),
            "search": {"now": c.get("current"), "change_pct": c.get("change_pct")} if c else None,
            "visits": {"users": round(t.get("activeUsers", 0)), "sessions": round(t.get("sessions", 0)),
                       "change_pct": {k: (ga.get("change_pct") or {}).get(k) for k in ("activeUsers", "sessions")},
                       "trend": (ga.get("trend") or {}).get("direction")} if t else None,
            "top_queries": [{k: r.get(k) for k in ("query", "clicks", "impressions", "position")} for r in (snap.get("queries") or [])[:5]],
            "almost": [{k: r.get(k) for k in ("query", "impressions", "position")} for r in (snap.get("striking_distance") or [])[:5]],
            "sources": [{"source": r.get("sessionSourceMedium"), "sessions": round(r.get("sessions", 0))} for r in (ga.get("sources") or [])[:5]],
            "advice": [{"id": r["id"], "text": r["text"]} for r in (snap.get("recommendations") or []) if r.get("status") == "open"][:5]}


# ------------------------------------------------------------------ HTTP (official APIs)
async def _token(user_id: int, conn_id: str) -> str:
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    from app.services import connect as C
    async with system_session(SessionLocal) as db:
        conn = next((c for c in await C.load(db, user_id) if c["id"] == conn_id), None)
        if not conn:
            raise R.AuthError("Google-forbindelsen findes ikke længere – forbind igen under Forbindelser")
        try:
            return await C.fresh_token(db, user_id, conn)
        except ValueError as e:
            raise R.AuthError(f"Google-login kunne ikke fornys: {e}") from e


async def _post(url: str, token: str, body: dict) -> dict:
    import httpx
    async with httpx.AsyncClient(timeout=httpx.Timeout(40.0, connect=10.0)) as c:
        r = await c.post(url, json=body, headers={"Authorization": f"Bearer {token}"})
    if r.status_code >= 300:
        raise api_error(r.status_code, r.text)
    return r.json()


async def _get(url: str, token: str) -> dict:
    import httpx
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as c:
        r = await c.get(url, headers={"Authorization": f"Bearer {token}"})
    if r.status_code >= 300:
        raise api_error(r.status_code, r.text)
    return r.json()


async def gsc_query(token: str, site: str, body: dict) -> dict:
    return await _post(f"{GSC_API}/sites/{quote(site, safe='')}/searchAnalytics/query", token, body)


async def gsc_sites(token: str) -> list[dict]:
    return (await _get(f"{GSC_API}/sites", token)).get("siteEntry") or []


async def ga4_report(token: str, prop: str, body: dict) -> dict:
    if not prop.startswith("properties/"):
        prop = f"properties/{prop}"
    return await _post(f"{GA4_API}/{prop}:runReport", token, body)


async def ga4_properties(token: str) -> list[dict]:
    out = []
    for acc in (await _get(f"{GA_ADMIN}/accountSummaries?pageSize=200", token)).get("accountSummaries") or []:
        for p in acc.get("propertySummaries") or []:
            out.append({"property": p.get("property"), "name": p.get("displayName"), "account": acc.get("displayName")})
    return out


# ------------------------------------------------------------------ handlers
def _v_prop(p: dict) -> dict:
    pid = int(p.get("property_id") or 0)
    if pid <= 0:
        raise R.PermanentError("property_id mangler")
    return {"property_id": pid, "days": max(7, min(90, int(p.get("days") or 28))), "notify": bool(p.get("notify")),
            "week": str(p.get("week") or "")[:10]}


async def _load_prop(user_id: int, pid: int):
    from app.db.models import GoogleProperty
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    async with user_session(SessionLocal, user_id) as db:
        gp = await db.get(GoogleProperty, pid)
        if not gp:
            raise R.PermanentError("Websitet findes ikke")
        return gp


@handler("google.sync", worker="google", risk=R.LOW, description="Hent Search Console- og Analytics-data", validate=_v_prop,
         services=("search_console", "analytics_data"), timeout_s=240, max_attempts=5)
async def sync(ctx: TaskContext) -> dict:
    from app.db.models import GoogleProperty
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    p = ctx.payload
    gp = await _load_prop(ctx.user_id, p["property_id"])
    if not (gp.site_url and gp.gsc_conn_id) and not (gp.ga4_property and gp.ga4_conn_id):
        raise R.PermanentError("Websitet har hverken Search Console eller Analytics forbundet")
    cur, prev = periods(p["days"])
    snap: dict = {"period": {"current": f"{cur[0]} – {cur[1]}", "previous": f"{prev[0]} – {prev[1]}"},
                  "fetched_at": datetime.now(timezone.utc).isoformat()}
    if gp.site_url and gp.gsc_conn_id:
        tok = await _token(ctx.user_id, gp.gsc_conn_id)
        q_now = gsc_rows(await gsc_query(tok, gp.site_url, gsc_body(*cur, ["query"], 1000)), ["query"])
        q_prev = gsc_rows(await gsc_query(tok, gp.site_url, gsc_body(*prev, ["query"], 1000)), ["query"])
        await ctx.save(step="gsc_queries")
        pages = gsc_rows(await gsc_query(tok, gp.site_url, gsc_body(*cur, ["page"], 500)), ["page"])
        countries = gsc_rows(await gsc_query(tok, gp.site_url, gsc_body(*cur, ["country"], 50)), ["country"])
        devices = gsc_rows(await gsc_query(tok, gp.site_url, gsc_body(*cur, ["device"], 10)), ["device"])
        try:
            appearance = gsc_rows(await gsc_query(tok, gp.site_url, gsc_body(*cur, ["searchAppearance"], 50)), ["searchAppearance"])
        except R.PermanentError:
            appearance = []          # not every property has search appearance data
        snap["search"] = {"compare": compare(q_now, q_prev), "countries": countries[:20], "devices": devices}
        snap["search"]["appearance"] = appearance[:20]
        snap["queries"] = sorted(q_now, key=lambda r: -r["clicks"])[:200]
        snap["pages"] = sorted(pages, key=lambda r: -r["clicks"])[:200]
        snap["declining_queries"] = declining(q_now, q_prev)
        snap["low_ctr_pages"] = low_ctr(pages)
        snap["striking_distance"] = striking_distance(q_now)
        await ctx.save(step="gsc_done")
    if gp.ga4_property and gp.ga4_conn_id:
        tok = await _token(ctx.user_id, gp.ga4_conn_id)
        mets = list(GA4_METRICS)
        try:
            tot = ga4_rows(await ga4_report(tok, gp.ga4_property, ga4_body(*cur, [], mets, 1)))
        except R.PermanentError:
            mets = [m for m in mets if m != "keyEvents"]          # property without key events
            tot = ga4_rows(await ga4_report(tok, gp.ga4_property, ga4_body(*cur, [], mets, 1)))
        tot_prev = ga4_rows(await ga4_report(tok, gp.ga4_property, ga4_body(*prev, [], mets, 1)))
        series = ga4_rows(await ga4_report(tok, gp.ga4_property, ga4_body(*cur, ["date"], ["sessions"], 120)))
        sources = ga4_rows(await ga4_report(tok, gp.ga4_property, ga4_body(*cur, ["sessionSourceMedium"], ["sessions", "activeUsers"], 25)))
        landing = ga4_rows(await ga4_report(tok, gp.ga4_property, ga4_body(*cur, ["landingPage"], ["sessions", "engagementRate"], 25)))
        events = ga4_rows(await ga4_report(tok, gp.ga4_property, ga4_body(*cur, ["eventName"], ["eventCount"], 25)))
        t, tp = (tot[0] if tot else {}), (tot_prev[0] if tot_prev else {})
        snap["analytics"] = {"totals": t, "previous": tp, "change_pct": {m: pct_change(t.get(m, 0), tp.get(m, 0)) for m in mets},
                             "trend": trend([(r["date"], r["sessions"]) for r in series]), "sources": sources, "landing_pages": landing,
                             "events": events}
    async with user_session(SessionLocal, ctx.user_id) as db:
        row = await db.get(GoogleProperty, gp.id)
        now = datetime.now(timezone.utc)
        row.recommendations = merge_recommendations(list(row.recommendations or []), recommendations(snap), now.isoformat())
        snap["recommendations"] = row.recommendations
        snap["results"] = measure(row.recommendations, snap)
        row.snapshot, row.last_sync_at = snap, now
        await db.commit()
    return {"property": gp.name, "search": bool(snap.get("search")), "analytics": bool(snap.get("analytics")),
            "recommendations": len([r for r in snap["recommendations"] if r.get("status") == "open"]),
            "report": weekly_report(gp.name, snap)}


@handler("google.report", worker="google", risk=R.LOW, description="Ugerapport for et website", validate=_v_prop, timeout_s=30)
async def report(ctx: TaskContext) -> dict:
    gp = await _load_prop(ctx.user_id, ctx.payload["property_id"])
    if not gp.snapshot:
        raise R.PermanentError("Ingen data endnu – kør en synkronisering først")
    return {"property": gp.name, "report": weekly_report(gp.name, gp.snapshot), "fetched_at": gp.snapshot.get("fetched_at")}
