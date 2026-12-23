"""Jarvis' bud: en målt rangliste over aktier og mønter – ikke rådgivning.

Jarvis gennemgår et fast univers (store danske og amerikanske aktier, de største mønter) plus brugerens egen liste, og giver
hvert papir en score 0–100 ud fra ting, der kan måles på kursen: momentum (12 måneder uden den seneste måned, og 3 måneder),
trend (over 50- og 200-dages snit), afstand til årets top, overophedning (RSI) og udsving. Dagens overskrifter kan flytte
scoren nogle få point. Listen viser altid HVORFOR, hvor stor risikoen er, og hvordan samme opskrift klarede sig sidst
("tilbageblik") – så man kan se, at det er en model og ikke en spådom.
"""
from __future__ import annotations

import asyncio
import time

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

    s = 50.0
    s += clip(m12_1, -40, 60) * 0.30
    s += clip(m3, -25, 30) * 0.45
    s += 8 if over50 and over200 else (-10 if not over50 and not over200 else 0)
    s += 5 if fra_top > -5 else (-4 if fra_top < -30 else 0)
    s -= 8 if rsi > 78 else 0
    s -= clip(vol - (60 if krypto else 35), 0, 40) * 0.25
    score = int(round(clip(s, 0, 100)))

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
            "udsving_pct": round(vol, 1), "fra_top_pct": round(fra_top, 1), "grunde": grunde[:4], "advarsler": adv[:3]}


def news_adjust(idea: dict, headlines: list[dict], navn: str) -> dict:
    """Dagens overskrifter om papiret flytter scoren højst ±6 point. Ren funktion."""
    hits = M.about(headlines, navn)
    pos = sum(1 for h in hits if (h.get("sentiment") or 0) > 0)
    neg = sum(1 for h in hits if (h.get("sentiment") or 0) < 0)
    if not pos and not neg:
        return idea
    out = {**idea, "grunde": list(idea["grunde"]), "advarsler": list(idea["advarsler"])}
    out["score"] = int(clip(idea["score"] + clip((pos - neg) * 3, -6, 6), 0, 100))
    if pos > neg:
        out["grunde"].append(f"{pos} positiv{'e' if pos > 1 else ''} overskrift{'er' if pos > 1 else ''} i dag")
    elif neg > pos:
        out["advarsler"].append(f"{neg} negativ{'e' if neg > 1 else ''} overskrift{'er' if neg > 1 else ''} i dag")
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


async def _closes(db, name: str) -> tuple[dict, list[float]]:
    sym = M.resolve(name)
    if sym["type"] == "krypto":
        key = await M._secret(db, "coingecko_api_key")
        j = await M._get(f"https://api.coingecko.com/api/v3/coins/{sym['id']}/market_chart", {"vs_currency": "usd", "days": "500", "interval": "daily"},
                         ttl=3600, headers={"x-cg-demo-api-key": key} if key else None)
        return sym, [float(v) for _, v in j.get("prices") or []]
    j = await M._get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym['yahoo']}", {"range": "2y", "interval": "1d"}, ttl=3600)
    return sym, [p[1] for p in M.parse_chart(j)]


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
        heads = await M.feed_news("", 30)
        for h in heads:
            h["sentiment"] = M.lexical_sentiment(h["titel"])
    except Exception:  # noqa: BLE001
        heads = []
    out, series, krypto, seen = [], {}, set(), set()
    for name, sym, xs in rows:
        if not sym or M.sym_key(sym) in seen:
            continue
        k = sym["type"] == "krypto"
        idea = score_idea(xs, k)
        if not idea:
            continue
        seen.add(M.sym_key(sym))
        series[name] = xs
        if k:
            krypto.add(name)
        idea = news_adjust(idea, heads, sym["navn"])
        out.append({"symbol": name, "key": M.sym_key(sym), "navn": sym["navn"], "klasse": "krypto" if k else "dansk aktie" if sym.get("yahoo", "").endswith(".CO") else "amerikansk aktie",
                    "valuta": "USD" if k or not sym.get("yahoo", "").endswith(".CO") else "DKK", "spark": [round(v, 4) for v in xs[-60:]], **idea})
    best, svage = rank(out)
    res = {"bud": best, "svage": svage, "alle": [{"symbol": i["symbol"], "navn": i["navn"], "score": i["score"], "kurs": i["kurs"], "risiko": i["risiko"]} for i in sorted(out, key=lambda i: -i["score"])],
           "tilbageblik": lookback(series, krypto), "univers": len(out), "sprunget_over": len(names) - len(out), "tid": int(time.time()),
           "metode": "Score 0–100 ud fra momentum (12 måneder uden den seneste, og 3 måneder), trend (50- og 200-dages snit), afstand til årets top, overophedning (RSI) og udsving. Dagens overskrifter kan flytte scoren højst 6 point.",
           "forbehold": "En målt rangliste, ikke en anbefaling. Papirer, der er steget, kan falde igen – især dem med høj risiko. Jarvis kender ikke din økonomi og lægger ingen ordrer."}
    if out:
        _cache[ck] = (time.time(), res)
    return res
