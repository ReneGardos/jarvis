"""Jarvis' bud: en målt rangliste over aktier og mønter – ikke rådgivning.

Jarvis gennemgår et fast univers (store danske og amerikanske aktier, de største mønter) plus brugerens egen liste, og giver
hvert papir en score 0–100 ud fra ting, der kan måles på kursen: momentum (12 måneder uden den seneste måned, og 3 måneder),
trend (over 50- og 200-dages snit), afstand til årets top, overophedning (RSI) og udsving. Dagens overskrifter kan flytte
scoren nogle få point. Listen viser altid HVORFOR, hvor stor risikoen er, og hvordan samme opskrift klarede sig sidst
("tilbageblik") – så man kan se, at det er en model og ikke en spådom.
"""
from __future__ import annotations

import asyncio
import re
import time
from datetime import datetime, timezone

from app.services import markets as M

UNIVERSE = ["novo", "dsv", "mærsk", "vestas", "carlsberg", "ørsted", "danske bank", "coloplast", "genmab", "pandora", "demant", "tryg", "novonesis",
            "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO", "LLY", "JPM", "V", "COST", "NFLX", "AMD",
            "btc", "eth", "sol"]
MAX_SYMBOLS = 42
LOOKBACK = 63                     # handelsdage (ca. 3 måneder) i tilbageblikket
_cache: dict = {}


def clip(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def pct_change(a: float, b: float) -> float:
    return (b / a - 1) * 100 if a else 0.0


def score_idea(closes: list[float], krypto: bool = False) -> dict | None:
    """Score 0–100 med begrundelser ud fra daglige lukkekurser (ældste først). Kræver ca. et halvt års kurser. Ren funktion."""
    xs = [float(c) for c in closes if c]
    if len(xs) < 130:
        return None
    last = xs[-1]
    yr = xs[-252:]
    m3 = pct_change(xs[-64], last) if len(xs) > 64 else 0.0
    m12_1 = pct_change(xs[-252], xs[-22]) if len(xs) >= 252 else pct_change(xs[0], xs[-22])
    a1 = pct_change(yr[0], last)
    sma50, sma200 = M.sma(xs, 50)[-1], M.sma(xs, 200)[-1]
    rsi = M.rsi(xs)[-1] or 50.0
    vol = (M.volatility(xs, n=min(126, len(xs) - 1)) or 0) * 100
    dd = (M.max_drawdown(yr) or 0) * 100
    top = max(yr)
    fra_top = pct_change(top, last)                      # 0 = på toppen, −20 = 20 % under
    over50, over200 = bool(sma50 and last > sma50), bool(sma200 and last > sma200)

    dele = {"Momentum 12 mdr.": clip(m12_1, -40, 60) * 0.30, "Momentum 3 mdr.": clip(m3, -25, 30) * 0.45,
            "Trend": 8.0 if over50 and over200 else (-10.0 if not over50 and not over200 else 0.0),
            "Afstand til top": 5.0 if fra_top > -5 else (-4.0 if fra_top < -30 else 0.0),
            "Overophedet": -8.0 if rsi > 78 else 0.0, "Udsving": -clip(vol - (60 if krypto else 35), 0, 40) * 0.25}
    s = 50.0 + sum(dele.values())
    score = int(round(clip(s, 0, 100)))
    d1 = pct_change(xs[-2], last)
    u1 = pct_change(xs[-6], last)

    num = lambda x, d=0: f"{x:,.{d}f}".replace(",", "X").replace(".", ",").replace("X", ".")  # noqa: E731 – dansk talformat
    grunde, adv = [], []
    if a1 >= 10:
        grunde.append(f"Op {num(a1)} % på et år")
    if m3 >= 5:
        grunde.append(f"Op {num(m3)} % på 3 måneder")
    if over50 and over200:
        grunde.append("Over både 50- og 200-dages snit (optrend)")
    if fra_top > -5:
        grunde.append("Tæt på årets top" if fra_top < -0.5 else "På årets top")
    if m3 <= -10:
        adv.append(f"Ned {num(abs(m3))} % på 3 måneder")
    if not over50 and not over200:
        adv.append("Under både 50- og 200-dages snit (nedtrend)")
    if rsi > 78:
        adv.append(f"RSI {num(rsi)} – steget meget på kort tid")
    if dd <= -35:
        adv.append(f"Har været nede med {num(abs(dd))} % fra toppen i år")
    hoej = 75 if krypto else 45
    risiko = "Høj" if vol >= hoej or dd <= -40 else "Lav" if vol < 22 and dd > -20 else "Middel"
    if vol >= hoej:
        adv.append(f"Udsving {num(vol)} % om året – kursen kan flytte sig meget")
    vending = rsi < 35 and over200
    typ = "Vending" if vending else "Momentum" if score >= 62 else "Svag" if score <= 38 else "Neutral"
    if vending:
        grunde.append(f"RSI {num(rsi)} i en optrend – faldet kan være en pause")
    return {"score": score, "type": typ, "risiko": risiko, "kurs": round(last, 4), "afkast_3m": round(m3, 1), "afkast_1aar": round(a1, 1), "rsi": round(rsi, 1),
            "udsving_pct": round(vol, 1), "fra_top_pct": round(fra_top, 1), "afkast_1d": round(d1, 2), "afkast_1u": round(u1, 1), "stoerste_fald_pct": round(dd, 1),
            "dele": {k: round(v, 1) for k, v in dele.items()}, "grunde": grunde[:4], "advarsler": adv[:3]}


def news_adjust(idea: dict, headlines: list[dict], navn: str | list[str]) -> dict:
    """Dagens overskrifter om papiret flytter scoren højst ±6 point. Ren funktion."""
    hits = M.about(headlines, navn)
    pos = sum(1 for h in hits if (h.get("sentiment") or 0) > 0)
    neg = sum(1 for h in hits if (h.get("sentiment") or 0) < 0)
    if not pos and not neg:
        return idea
    out = {**idea, "grunde": list(idea["grunde"]), "advarsler": list(idea["advarsler"])}
    delta = clip((pos - neg) * 3, -6, 6)
    out["score"] = int(clip(idea["score"] + delta, 0, 100))
    out["dele"] = {**idea.get("dele", {}), "Dagens nyheder": float(delta)}
    if pos > neg:
        out["grunde"].append(f"{pos} positiv{'e' if pos > 1 else ''} overskrift{'er' if pos > 1 else ''} det seneste døgn")
    elif neg > pos:
        out["advarsler"].append(f"{neg} negativ{'e' if neg > 1 else ''} overskrift{'er' if neg > 1 else ''} det seneste døgn")
    out["nyheder"] = [{"titel": h["titel"], "url": h["url"], "kilde": h.get("kilde", "")} for h in hits[:2]]
    return out


def lookback(series: dict[str, list[float]], krypto: set[str], days: int = LOOKBACK, top: int = 5) -> dict | None:
    """Tilbageblik: de `top` højeste score for `days` handelsdage siden – hvordan gik de bagefter, mod gennemsnittet af alle? Ren funktion.
    Ét tilbageblik er ikke et bevis; det viser bare, om opskriften ramte ved siden af sidst."""
    rows = []
    for sym, xs in series.items():
        if len(xs) < 130 + days:
            continue
        then = score_idea(xs[:-days], sym in krypto)
        if then:
            rows.append((then["score"], pct_change(xs[-days - 1], xs[-1]), sym))
    if len(rows) < top * 2:
        return None
    rows.sort(key=lambda r: -r[0])
    avg = lambda rs: round(sum(r[1] for r in rs) / len(rs), 1)  # noqa: E731
    return {"dage": days, "top_antal": top, "top_snit_pct": avg(rows[:top]), "alle_snit_pct": avg(rows), "bund_snit_pct": avg(rows[-top:]), "antal": len(rows),
            "top": [r[2] for r in rows[:top]]}


def backtest_monthly(series: dict[str, list[float]], krypto: set[str], step: int = 21, top: int = 5, max_periods: int = 12) -> dict | None:
    """Efterprøvning måned for måned: hvis man hver måned (21 handelsdage) havde taget de `top` højeste score, hvordan gik de den følgende
    måned mod gennemsnittet af alle papirer? Ren funktion. Bygger på de samme kurser som scoren – ingen handelsomkostninger, få perioder."""
    rows = []
    for k in range(1, max_periods + 1):
        back = k * step                                   # perioden starter `back` dage tilbage og varer `step` dage
        scored = []
        for sym, xs in series.items():
            if len(xs) < 130 + back:
                continue
            then = score_idea(xs[:-back], sym in krypto)
            if then:
                end = len(xs) - back + step
                scored.append((then["score"], pct_change(xs[-back - 1], xs[end - 1])))
        if len(scored) < top * 2:
            break
        scored.sort(key=lambda r: -r[0])
        t = sum(r[1] for r in scored[:top]) / top
        a = sum(r[1] for r in scored) / len(scored)
        rows.append({"maaneder_siden": k, "top_pct": round(t, 1), "alle_pct": round(a, 1)})
    if len(rows) < 3:
        return None
    rows.reverse()                                        # ældste først
    slog = sum(1 for r in rows if r["top_pct"] > r["alle_pct"])
    avg = lambda key: round(sum(r[key] for r in rows) / len(rows), 2)  # noqa: E731
    return {"perioder": len(rows), "slog_snittet": slog, "top_snit_pct": avg("top_pct"), "alle_snit_pct": avg("alle_pct"),
            "forskel_pct": round(avg("top_pct") - avg("alle_pct"), 2), "top_antal": top, "raekke": rows}


def rank(ideas: list[dict], top: int = 6, bottom: int = 3) -> tuple[list[dict], list[dict]]:
    """Højeste score først; højst én "Høj risiko" blandt de tre første, så toppen ikke kun er de vildeste papirer. Ren funktion."""
    xs = sorted(ideas, key=lambda i: (-i["score"], i["udsving_pct"]))
    best = [i for i in xs if i["score"] >= 55][:top]
    hoeje = [i for i in best[:3] if i["risiko"] == "Høj"]
    if len(hoeje) > 1:
        rolige = [i for i in best[3:] if i["risiko"] != "Høj"]
        for flyt in hoeje[1:]:
            if not rolige:
                break
            a, b = best.index(flyt), best.index(rolige.pop(0))
            best[a], best[b] = best[b], best[a]
    svage = [i for i in reversed(xs) if i["score"] <= 40 and i not in best][:bottom]
    return best, svage


def daily(points: list, krypto: bool = False) -> list[tuple[str, float]]:
    """[[unix-sekunder, kurs], …] → [(ÅÅÅÅ-MM-DD, kurs)] med én kurs pr. dag (den seneste). Mønter handles også i weekenden; dér beholdes kun
    hverdage (og altid den allerseneste dag, så kursen er frisk i weekenden), så "12 måneder" og "50 dage" betyder det samme som for aktier, og dagene kan parres med aktiernes. Ren funktion."""
    out: dict[str, float] = {}
    for t, v in points or []:
        d = datetime.fromtimestamp(int(t), tz=timezone.utc)
        out[d.strftime("%Y-%m-%d")] = float(v)
    rows = sorted(out.items())
    if krypto:
        rows = [r for k, r in enumerate(rows) if k == len(rows) - 1 or datetime.strptime(r[0], "%Y-%m-%d").weekday() < 5]
    return rows


def align(series: dict[str, list[tuple[str, float]]], min_days: int = 60) -> dict[str, list[float]]:
    """Behold kun de dage, ALLE papirer har en kurs for (børserne har forskellige helligdage), så afkast sammenlignes dag for dag.
    Papirer med under `min_days` dage holdes ude af fællesmængden og returneres tomme. Ren funktion."""
    ok = {n: dict(xs) for n, xs in series.items() if len(xs) >= min_days}
    if not ok:
        return {n: [] for n in series}
    days = sorted(set.intersection(*(set(d) for d in ok.values())))
    if len(days) < min_days:                               # for lidt overlap: brug hver serie for sig (gammel opførsel, parret bagfra)
        return {n: [v for _, v in xs] for n, xs in series.items()}
    return {n: ([ok[n][d] for d in days] if n in ok else []) for n in series}


async def _points(db, name: str, rng: str = "2y") -> tuple[dict, list[tuple[str, float]]]:
    sym = M.resolve(name)
    k = sym["type"] == "krypto"
    try:
        j = await M._get(f"https://query1.finance.yahoo.com/v8/finance/chart/{M.yahoo_symbol(sym, name)}", {"range": rng, "interval": "1d"}, ttl=3600)
        pts = daily(M.parse_chart(j), k)
    except Exception:  # noqa: BLE001
        if not k:
            raise
        pts = []
    if not pts and k:                                      # reserve: CoinGecko, højst et år uden nøgle
        key = await M._secret(db, "coingecko_api_key")
        j = await M._get(f"https://api.coingecko.com/api/v3/coins/{sym['id']}/market_chart", {"vs_currency": "usd", "days": "365", "interval": "daily"},
                         ttl=3600, headers={"x-cg-demo-api-key": key} if key else None)
        pts = daily([[int(t) // 1000, v] for t, v in j.get("prices") or []], True)
    return sym, pts


async def _closes(db, name: str, rng: str = "2y") -> tuple[dict, list[float]]:
    sym, pts = await _points(db, name, rng)
    return sym, [v for _, v in pts]


async def ideas(db, extra: list[str] | None = None) -> dict:
    names = list(dict.fromkeys([*UNIVERSE, *[str(x).strip()[:40] for x in (extra or []) if str(x).strip()]]))[:MAX_SYMBOLS]
    ck = "ideas:" + ",".join(sorted(n.lower() for n in names))
    hit = _cache.get(ck)
    if hit and time.time() - hit[0] < 1800:
        return {**hit[1], "gemt": True}
    sem = asyncio.Semaphore(6)

    async def one(name: str):
        async with sem:
            try:
                return name, *(await _closes(db, name))
            except Exception:  # noqa: BLE001 – et papir uden kurser springes over
                return name, None, []

    rows = await asyncio.gather(*(one(n) for n in names))
    try:
        heads = [h for h in await M.feed_news("", 30) if (h.get("tid") or 0) > time.time() - 86400]      # kun det seneste døgn flytter scoren
        for h in heads:
            h["sentiment"] = M.lexical_sentiment(h["titel"])
    except Exception:  # noqa: BLE001
        heads = []
    out, series, krypto, seen, dubletter = [], {}, set(), set(), 0
    for name, sym, xs in rows:
        if not sym:
            continue
        if M.sym_key(sym) in seen:                         # fx "novo" i universet og "NOVO-B.CO" på brugerens liste
            dubletter += 1
            continue
        k = sym["type"] == "krypto"
        idea = score_idea(xs, k)
        if not idea:
            continue
        seen.add(M.sym_key(sym))
        series[name] = xs
        if k:
            krypto.add(name)
        før = score_idea(xs[:-5], k)                       # samme måling for en uge (5 handelsdage) siden – uden nyheder
        uge = {"score_uge_siden": før["score"], "score_aendring": idea["score"] - før["score"]} if før else {}
        idea = {**news_adjust(idea, heads, M.names(sym)), **uge}
        y = sym.get("yahoo", "")
        dansk = y.endswith(".CO")
        usa = not k and not re.search(r"[.^=]", y)         # SAP.DE, ^GSPC og DKK=X er ikke amerikanske aktier i dollar
        out.append({"symbol": name, "key": M.sym_key(sym), "navn": M.names(sym)[0], "klasse": "krypto" if k else "dansk aktie" if dansk else "amerikansk aktie" if usa else "andet",
                    "valuta": "DKK" if dansk else "USD" if k or usa else "", "spark": [round(v, 4) for v in xs[-60:]], **idea})
    best, svage = rank(out)
    res = {"klima": regime(out), "bud": best, "svage": svage, "alle": [{k: v for k, v in i.items() if k != "spark"} for i in sorted(out, key=lambda i: -i["score"])],
           "tilbageblik": lookback(series, krypto), "efterproevning": backtest_monthly(series, krypto), "univers": len(out), "sprunget_over": len(names) - len(out) - dubletter, "tid": int(time.time()),
           "metode": "Score 0–100 ud fra momentum (12 måneder uden den seneste, og 3 måneder), trend (50- og 200-dages snit), afstand til årets top, overophedning (RSI) og udsving. Dagens overskrifter kan flytte scoren højst 6 point.",
           "forbehold": "En målt rangliste, ikke en anbefaling. Papirer, der er steget, kan falde igen – især dem med høj risiko. Jarvis kender ikke din økonomi og lægger ingen ordrer."}
    if out:
        _cache[ck] = (time.time(), res)
    return res


# ---------------- Risiko i en beholdning ----------------
def returns(xs: list[float]) -> list[float]:
    return [xs[i] / xs[i - 1] - 1 for i in range(1, len(xs)) if xs[i - 1]]


def corr(a: list[float], b: list[float]) -> float | None:
    n = min(len(a), len(b))
    if n < 30:
        return None
    a, b = a[-n:], b[-n:]
    ma, mb = sum(a) / n, sum(b) / n
    va, vb = sum((x - ma) ** 2 for x in a), sum((y - mb) ** 2 for y in b)
    if not va or not vb:
        return None
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (va * vb) ** 0.5


def risk_stats(series: dict[str, list[float]], weights: dict[str, float], bench: list[float] | None = None) -> dict | None:
    """Risiko for en beholdning ud fra et års daglige kurser: udsving, værste dag (95 %), største fald, følsomhed over for S&P 500,
    hvor meget hvert papir bidrager, og hvilke papirer der følges ad. Vægte = andel af værdien. Ren funktion.
    Serierne skal dække de samme dage (se `align`)."""
    syms = [s for s in weights if weights[s] > 0 and len(series.get(s) or []) >= 60]
    if not syms:
        return None
    tot = sum(weights[s] for s in syms)
    w = {s: weights[s] / tot for s in syms}
    rets = {s: returns(series[s]) for s in syms}
    n = min(len(r) for r in rets.values())
    n = min(n, 252)
    port = [sum(w[s] * rets[s][-n + i] for s in syms) for i in range(n)]
    mean = sum(port) / n
    sd = (sum((x - mean) ** 2 for x in port) / max(1, n - 1)) ** 0.5
    vol = sd * 252 ** 0.5 * 100
    var95 = -sorted(port)[max(0, int(n * 0.05) - 1)] * 100
    value, peak, dd = 1.0, 1.0, 0.0
    for r in port:
        value *= 1 + r
        peak = max(peak, value)
        dd = min(dd, value / peak - 1)
    own = {s: (sum((x - sum(rets[s][-n:]) / n) ** 2 for x in rets[s][-n:]) / max(1, n - 1)) ** 0.5 * 252 ** 0.5 * 100 for s in syms}
    bidrag = sorted(({"symbol": s, "vaegt_pct": round(w[s] * 100, 1), "udsving_pct": round(own[s], 1),
                      "andel_af_risiko_pct": round((corr(rets[s][-n:], port) or 0) * w[s] * own[s] / vol * 100, 1) if vol else 0.0} for s in syms), key=lambda x: -x["andel_af_risiko_pct"])
    par = []
    for i, a in enumerate(syms):
        for b in syms[i + 1:]:
            c = corr(rets[a][-n:], rets[b][-n:])
            if c is not None:
                par.append({"a": a, "b": b, "korrelation": round(c, 2)})
    par.sort(key=lambda p: -p["korrelation"])
    vaegtet = sum(w[s] * own[s] for s in syms)
    out = {"udsving_pct": round(vol, 1), "vaerste_dag_95_pct": round(var95, 2), "stoerste_fald_pct": round(dd * 100, 1), "afkast_1aar_pct": round((value - 1) * 100, 1),
           "dage": n, "bidrag": bidrag, "foelges_ad": par[:3], "modsat": [p for p in reversed(par[-2:]) if p["korrelation"] < 0.2],
           "spredning_gevinst_pct": round((1 - vol / vaegtet) * 100, 0) if vaegtet else 0}
    if bench and len(bench) > 60:
        rb = returns(bench)[-n:]
        c = corr(port[-len(rb):], rb)
        mb = sum(rb) / len(rb)
        vb = sum((x - mb) ** 2 for x in rb)
        if c is not None and vb:
            out["beta"] = round(sum((p - mean) * (x - mb) for p, x in zip(port[-len(rb):], rb)) / vb, 2)
            out["korrelation_sp500"] = round(c, 2)
    return out


async def portfolio_risk(db, positions: list[dict]) -> dict:
    """positions: [{sym, vaerdi}] (værdi i samme valuta, fx kroner). Henter et års kurser pr. papir + S&P 500."""
    pos = [(str(p.get("sym") or "").strip()[:40], float(p.get("vaerdi") or 0)) for p in positions or []]
    samlet: dict[str, float] = {}
    for s, v in pos:                                       # samme papir købt ad to gange står to gange i beholdningen: læg værdien sammen
        if s and v > 0:
            navn = next((x for x in samlet if x.lower() == s.lower()), s)
            samlet[navn] = samlet.get(navn, 0.0) + v
    pos = list(samlet.items())[:25]
    if not pos:
        raise ValueError("Ingen papirer med værdi")
    sem = asyncio.Semaphore(6)

    async def one(name: str):
        async with sem:
            try:
                return name, (await _points(db, name, "1y"))[1]
            except Exception:  # noqa: BLE001
                return name, []

    rows = await asyncio.gather(*(one(s) for s, _ in pos), one("^GSPC"))
    alle = align({n: xs for n, xs in rows})              # samme dage for alle papirer og for S&P 500
    series = {n: alle[n] for n, _ in rows[:-1]}
    res = risk_stats(series, dict(pos), alle["^GSPC"])
    if not res:
        raise ValueError("Der var ikke kurser nok til at regne risikoen")
    res["mangler"] = [s for s, _ in pos if len(series.get(s) or []) < 60]
    res["forbehold"] = "Regnet på det seneste års kurser – fortiden siger ikke, hvad der sker næste år. Uden valutakurs og udbytte."
    return res


# ---------------- Dagens temaer i nyhederne ----------------
# "ord*" = begynder med; ellers hele ordet. Delord må ikke tælle: "konkurRENTEr", "turmOIL" og engelsk "told" gav forkerte temaer.
THEMES = [("Renter og inflation", "rente* styringsrente* realkreditrente* inflation* nationalbank* centralbank* fed federal_reserve ecb rate_cut* rate_hike* interest_rate* treasury treasuries obligation*"),
          ("AI og teknologi", "ai kunstig_intelligens nvidia* chip chips mikrochip* semiconductor* microsoft* apple apples alphabet* google* openai* tech techaktie* techgigant* teknologi*"),
          ("Regnskaber", "regnskab* årsregnskab* kvartalsregnskab* earnings kvartal* quarter* guidance forventninger* opjuster* nedjuster* profit profits overskud* underskud*"),
          ("Energi og råvarer", "olie* råolie* oil crude naturgas* gas gaspris* opec guld guldpris* gold kobber* energi* energy vindmølle* havvind* vindenergi* ørsted* vestas*"),
          ("Krypto", "bitcoin* krypto* crypto* ethereum* solana* stablecoin*"),
          ("Handel og politik", "straftold* toldsats* toldkrig* toldmur* tariff* trump* handelskrig* sanktion* sanctions valg folketingsvalg* regering* eu kina* china*"),
          ("Danske selskaber", "novo novos novonesis* mærsk* maersk* dsv dsvs carlsberg* danske_bank* pandora* genmab* coloplast* c25 tryg demant* zealand*")]


def _theme_re(ord_: str) -> re.Pattern:
    return re.compile(r"(?<!\w)(?:" + "|".join(re.escape(o.rstrip("*")).replace("_", " ") + (r"\w*" if o.endswith("*") else "") for o in ord_.split()) + r")(?!\w)")


_THEME_RE = [(n, _theme_re(o)) for n, o in THEMES]


def themes(heads: list[dict], max_per: int = 4) -> list[dict]:
    """Sortér overskrifter i temaer efter hele ord (uden AI). Hver overskrift tæller i det første tema, den passer til. Ren funktion."""
    out: dict[str, list[dict]] = {}
    for h in heads or []:
        t = str(h.get("titel") or "").lower()
        navn = next((n for n, pat in _THEME_RE if pat.search(t)), None)
        if navn and h.get("url"):
            out.setdefault(navn, []).append({"titel": str(h.get("titel"))[:200], "url": h["url"], "kilde": h.get("kilde", "")})
    rows = [{"tema": n, "antal": len(v), "overskrifter": v[:max_per]} for n, v in out.items()]
    return sorted(rows, key=lambda r: -r["antal"])


_digest: dict = {}


async def digest(db) -> dict:
    """Dagens temaer: overskrifterne grupperet efter emne + (hvis AI svarer) én dansk sætning pr. tema. Kun ud fra overskrifterne."""
    if _digest.get("t") and time.time() - _digest["t"] < (1800 if _digest["v"]["metode"] == "AI" else 120):
        return {**_digest["v"], "gemt": True}
    heads = await M.market_news(db, 30)
    rows = themes(heads)
    metode = "ord"
    if rows:
        try:
            from app.services.businessplan import ask_json
            fakta = "\n".join(f"TEMA {r['tema']}: " + " | ".join(o["titel"] for o in r["overskrifter"]) for r in rows[:6])
            j = await ask_json(db, "Du skriver til en dansk privatinvestor. Nedenfor står dagens overskrifter sorteret i temaer. Brug KUN overskrifterne – opfind ingen tal eller begivenheder. "
                                   "Svar KUN med JSON: {\"temaer\":{\"<temaets navn>\":\"én kort sætning på dansk om, hvad overskrifterne handler om\"}}. Ingen købs- eller salgsanbefalinger.", fakta, max_tokens=450)
            tekst = j.get("temaer") or {}
            for r in rows:
                if isinstance(tekst.get(r["tema"]), str):
                    r["resume"] = tekst[r["tema"]][:260]
                    metode = "AI"
        except Exception:  # noqa: BLE001
            pass
    out = {"temaer": rows[:6], "antal_overskrifter": len(heads), "metode": metode, "tid": int(time.time()),
           "forbehold": "Temaerne er dannet ud fra overskrifter alene – læs artiklen, før du handler på den."}
    _digest.update(t=time.time(), v=out)
    return out


# ---------------- Markedsklima ----------------
def regime(ideas: list[dict]) -> dict | None:
    """Markedsklimaet ud fra bredden i de målte papirer: hvor mange ligger i optrend (over både 50- og 200-dages snit), hvor mange i nedtrend,
    og hvor mange er steget på 3 måneder. Ren funktion."""
    xs = [i for i in ideas or [] if isinstance(i.get("dele"), dict)]
    if len(xs) < 8:
        return None
    n = len(xs)
    op = sum(1 for i in xs if i["dele"].get("Trend", 0) > 0)
    ned = sum(1 for i in xs if i["dele"].get("Trend", 0) < 0)
    plus3 = sum(1 for i in xs if (i.get("afkast_3m") or 0) > 0)
    bredde = round(op / n * 100)
    navn = "Medvind" if bredde >= 60 and ned / n <= 0.2 else "Modvind" if ned / n >= 0.45 or bredde <= 25 else "Blandet"
    tekst = {"Medvind": "De fleste målte papirer ligger i optrend. Høje score er mere almindelige i sådan et marked – og kan vende hurtigt, hvis stemningen skifter.",
             "Modvind": "Mange af de målte papirer ligger i nedtrend. Momentum-signaler fejler oftere, når markedet som helhed falder.",
             "Blandet": "Der er nogenlunde lige mange papirer i optrend og nedtrend – markedet peger ikke tydeligt i én retning."}[navn]
    return {"navn": navn, "bredde_pct": bredde, "optrend": op, "nedtrend": ned, "steget_3m": plus3, "antal": n, "snit_score": round(sum(i["score"] for i in xs) / n), "tekst": tekst}


# ---------------- For og imod: AI-analyse af ét papir, kun ud fra målte tal og overskrifter ----------------
def thesis_facts(navn: str, idea: dict, heads: list[dict]) -> str:
    """Fakta-teksten til AI'en. Overskrifterne får numre, så svaret kan henvise til dem. Ren funktion."""
    tal = [f"Papir: {navn}", f"Score {idea['score']} af 100 ({idea.get('type', '')}, risiko {idea.get('risiko', '')})",
           f"Afkast: 1 uge {idea.get('afkast_1u')} %, 3 måneder {idea.get('afkast_3m')} %, 12 måneder {idea.get('afkast_1aar')} %",
           f"RSI {idea.get('rsi')}, udsving om året {idea.get('udsving_pct')} %, afstand til årets top {idea.get('fra_top_pct')} %, største fald det seneste år {idea.get('stoerste_fald_pct')} %",
           "Scorens dele: " + ", ".join(f"{k} {v:+}" for k, v in (idea.get("dele") or {}).items())]
    hs = [f"[{k + 1}] {str(h.get('titel'))[:160]}" for k, h in enumerate(heads[:8])]
    return "\n".join(tal) + "\nOVERSKRIFTER:\n" + ("\n".join(hs) if hs else "(ingen)")


# Sætninger, der ligner et råd ("køb nu", "du bør sælge", "anbefaler at købe"), smides væk – instruksen til AI'en er ikke nok i sig selv.
_RAAD = re.compile(r"\b(?:køb|sælg|hold)\s+(?:nu|aktien|papiret|mønten)\b|\b(?:bør|skal|anbefal\w*)\b[^.]{0,30}\b(?:købe?|sælge?)\b", re.I)


def thesis_clean(j: dict, heads: list[dict]) -> dict:
    """Ryd AI-svaret: højst 4 punkter pr. side, korte tekster, og kildenumre skal pege på en rigtig overskrift. Ren funktion."""
    def punkter(key: str) -> list[dict]:
        out = []
        for p in (j.get(key) or [])[:4]:
            if isinstance(p, str):
                p = {"tekst": p}
            if not isinstance(p, dict) or not str(p.get("tekst") or "").strip() or _RAAD.search(str(p["tekst"])):
                continue
            k = p.get("kilde")
            h = heads[k - 1] if isinstance(k, int) and 1 <= k <= min(len(heads), 8) else None
            out.append({"tekst": str(p["tekst"])[:260], **({"kilde": {"titel": str(h.get("titel"))[:160], "url": h.get("url", "")}} if h and h.get("url") else {})})
        return out
    kort = str(j.get("kort") or "")[:400]
    return {"kort": "" if _RAAD.search(kort) else kort, "for": punkter("for"), "imod": punkter("imod"),
            "hold_oeje": [str(x)[:200] for x in (j.get("hold_oeje") or []) if isinstance(x, str) and not _RAAD.search(x)][:3]}


async def thesis(db, name: str) -> dict:
    """For og imod for ét papir. AI'en får KUN de målte tal og overskrifterne; uden AI vises målingens egne grunde og advarsler."""
    name = str(name or "").strip()[:40]
    ck = "thesis:" + name.lower()
    hit = _cache.get(ck)
    if hit and time.time() - hit[0] < (3600 if hit[1]["metode"] == "AI" else 120):      # svarede AI ikke, prøves den igen efter to minutter
        return {**hit[1], "gemt": True}
    sym, xs = await _closes(db, name)
    idea = score_idea(xs, sym["type"] == "krypto")
    if not idea:
        raise ValueError("Der er for kort kurshistorik til at analysere papiret")
    try:
        heads = await M.news(db, sym, 8)
    except Exception:  # noqa: BLE001
        heads = []
    out = {"kort": "", "for": [{"tekst": g} for g in idea["grunde"]], "imod": [{"tekst": a} for a in idea["advarsler"]], "hold_oeje": [], "metode": "tal"}
    try:
        from app.services.businessplan import ask_json
        j = await ask_json(db, "Du er aktieanalytiker og skriver til en dansk privatinvestor. Brug KUN tallene og overskrifterne nedenfor – opfind ingen tal, begivenheder eller kursmål. "
                               "Svar KUN med JSON: {\"kort\":\"2 sætninger: hvad kendetegner papiret lige nu\",\"for\":[{\"tekst\":\"kort argument for\",\"kilde\":<nummer på overskrift eller null>}],"
                               "\"imod\":[{\"tekst\":\"kort argument imod / risiko\",\"kilde\":<nummer eller null>}],\"hold_oeje\":[\"op til 3 ting at holde øje med\"]}. "
                               "Højst 4 punkter pr. side, og mindst ét imod. Skriv ALDRIG køb, sælg eller hold, og lov ingen kursudvikling.", thesis_facts(M.names(sym)[0], idea, heads), max_tokens=700)
        ren = thesis_clean(j, heads)
        if ren["for"] or ren["imod"]:
            out = {**ren, "metode": "AI"}
    except Exception:  # noqa: BLE001
        pass
    out.update(symbol=name, navn=M.names(sym)[0], score=idea["score"], tid=int(time.time()),
               forbehold="Skrevet ud fra målte kurstal og overskrifter alene – ingen regnskabsanalyse. Ikke en anbefaling om at købe eller sælge.")
    _cache[ck] = (time.time(), out)
    return out


# ---------------- Gennemsnitslinjer til grafen ----------------
def averages_for(punkter: list, dage: list[tuple[str, float]]) -> dict | None:
    """50- og 200-dages snit på linje med grafens punkter (None, hvor der ikke er historik nok). dage = [(ÅÅÅÅ-MM-DD, kurs)]. Ren funktion."""
    if len(dage) < 50 or not punkter:
        return None
    import bisect
    datoer, xs = [d for d, _ in dage], [v for _, v in dage]
    s50, s200 = M.sma(xs, 50), M.sma(xs, 200)
    ix = [bisect.bisect_right(datoer, datetime.fromtimestamp(int(t), tz=timezone.utc).strftime("%Y-%m-%d")) - 1 for t, _ in punkter]
    ud = lambda s: [round(s[i], 4) if i >= 0 and s[i] is not None else None for i in ix]  # noqa: E731
    return {"50": ud(s50), "200": ud(s200)}


async def chart(db, symbol: str, rng: str = "1mo") -> dict:
    """Grafen fra markets.chart + gennemsnitslinjer på 1M, 6M og 1Å. Kan historikken ikke hentes, vises grafen uden linjer."""
    out = await M.chart(db, symbol, rng)
    if rng in ("1mo", "6mo", "1y"):
        try:
            snit = averages_for(out["punkter"], (await _points(db, symbol))[1])
            if snit:
                out = {**out, "snit": snit}
        except Exception:  # noqa: BLE001
            pass
    return out
