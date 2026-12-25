"""Aktier og krypto: kurser, tekniske nøgletal, nyheder og et signal der er TESTET på historikken.

Ærlighed først: ingen model kan forudsige kurser pålideligt. Derfor trænes signalet walk-forward (lær på de første
70 %, mål på de sidste 30 % som modellen aldrig har set) og sammenlignes med det naive gæt "kursen stiger".
Har signalet ingen målbar fordel, siger svaret det – i stedet for at lade som om.

Datakilder (gratis): CoinGecko (krypto), Stooq (aktier, CSV) med Yahoo Finance-diagram som reserve, GDELT (nyheder),
Finnhub-firmanyheder hvis nøglen er sat. Alle beregninger er rene funktioner, der testes uden net.
"""
from __future__ import annotations

import csv
import io
import math
import re
import time
from datetime import date, datetime, timezone

UA = "Jarvis/5 (personlig assistent; github.com/ReneGardos/jarvis)"
HORIZON = 20                # handelsdage frem, som signalet vurderer
CRYPTO = {"btc": "bitcoin", "bitcoin": "bitcoin", "eth": "ethereum", "ethereum": "ethereum", "sol": "solana", "solana": "solana",
          "xrp": "ripple", "ada": "cardano", "doge": "dogecoin", "bnb": "binancecoin", "dot": "polkadot", "link": "chainlink",
          "avax": "avalanche-2", "matic": "matic-network", "ltc": "litecoin"}
DK = {"novo": "NOVO-B.CO", "novo nordisk": "NOVO-B.CO", "maersk": "MAERSK-B.CO", "mærsk": "MAERSK-B.CO", "dsv": "DSV.CO", "vestas": "VWS.CO",
      "carlsberg": "CARL-B.CO", "orsted": "ORSTED.CO", "ørsted": "ORSTED.CO", "danske bank": "DANSKE.CO", "coloplast": "COLO-B.CO",
      "genmab": "GMAB.CO", "pandora": "PNDORA.CO", "demant": "DEMANT.CO", "tryg": "TRYG.CO", "novonesis": "NSIS-B.CO"}
_cache: dict = {}


# ---------------- Rene nøgletal ----------------
def sma(xs: list[float], n: int) -> list[float | None]:
    out, s = [], 0.0
    for i, x in enumerate(xs):
        s += x
        if i >= n:
            s -= xs[i - n]
        out.append(s / n if i >= n - 1 else None)
    return out


def ema(xs: list[float], n: int) -> list[float]:
    k, out = 2 / (n + 1), []
    for i, x in enumerate(xs):
        out.append(x if i == 0 else x * k + out[-1] * (1 - k))
    return out


def rsi(xs: list[float], n: int = 14) -> list[float | None]:
    out: list[float | None] = [None] * len(xs)
    if len(xs) <= n:
        return out
    gains = [max(0.0, xs[i] - xs[i - 1]) for i in range(1, len(xs))]
    losses = [max(0.0, xs[i - 1] - xs[i]) for i in range(1, len(xs))]
    ag, al = sum(gains[:n]) / n, sum(losses[:n]) / n
    for i in range(n, len(xs)):
        if i > n:
            ag = (ag * (n - 1) + gains[i - 1]) / n
            al = (al * (n - 1) + losses[i - 1]) / n
        out[i] = 100.0 if al == 0 else 100 - 100 / (1 + ag / al)
    return out


def macd_hist(xs: list[float]) -> list[float]:
    line = [a - b for a, b in zip(ema(xs, 12), ema(xs, 26))]
    sig = ema(line, 9)
    return [a - b for a, b in zip(line, sig)]


def ret(xs: list[float], i: int, n: int) -> float | None:
    return xs[i] / xs[i - n] - 1 if i - n >= 0 and xs[i - n] else None


def volatility(xs: list[float], n: int = 20, periods: int = 252) -> float | None:
    if len(xs) <= n:
        return None
    r = [math.log(xs[i] / xs[i - 1]) for i in range(len(xs) - n, len(xs)) if xs[i - 1] > 0]
    m = sum(r) / len(r)
    return math.sqrt(sum((x - m) ** 2 for x in r) / (len(r) - 1)) * math.sqrt(periods)


def max_drawdown(xs: list[float]) -> float:
    peak, dd = xs[0], 0.0
    for x in xs:
        peak = max(peak, x)
        dd = min(dd, x / peak - 1)
    return dd


def features(xs: list[float]) -> list[list[float] | None]:
    """Én featurevektor pr. dag (None indtil der er nok historik)."""
    s50, s200, r14, mh = sma(xs, 50), sma(xs, 200), rsi(xs, 14), macd_hist(xs)
    out: list[list[float] | None] = []
    for i, x in enumerate(xs):
        r5, r20, r60 = ret(xs, i, 5), ret(xs, i, 20), ret(xs, i, 60)
        base200 = s200[i] or s50[i]
        if None in (r5, r20, r60, s50[i], r14[i]) or not base200:
            out.append(None)
            continue
        v = volatility(xs[: i + 1], 20) or 0.0
        out.append([r5, r20, r60, x / s50[i] - 1, x / base200 - 1, (r14[i] - 50) / 50, mh[i] / x * 100, v])
    return out


FEATURE_NAMES = ["afkast 1 uge", "afkast 1 md", "afkast 3 md", "kurs vs. 50-dages snit", "kurs vs. 200-dages snit", "RSI", "MACD", "volatilitet"]


def _sig(z: float) -> float:
    return 1 / (1 + math.exp(-max(-30, min(30, z))))


def train_logreg(X: list[list[float]], y: list[int], l2: float = 0.5, epochs: int = 400, lr: float = 0.1) -> dict:
    """Logistisk regression med standardisering og L2 (ren Python, deterministisk)."""
    d = len(X[0])
    mu = [sum(r[j] for r in X) / len(X) for j in range(d)]
    sd = [math.sqrt(sum((r[j] - mu[j]) ** 2 for r in X) / len(X)) or 1.0 for j in range(d)]
    Z = [[(r[j] - mu[j]) / sd[j] for j in range(d)] for r in X]
    w, b, n = [0.0] * d, 0.0, len(Z)
    for _ in range(epochs):
        gw, gb = [0.0] * d, 0.0
        for z, t in zip(Z, y):
            e = _sig(b + sum(wj * zj for wj, zj in zip(w, z))) - t
            gb += e
            for j in range(d):
                gw[j] += e * z[j]
        b -= lr * gb / n
        w = [wj - lr * (g / n + l2 * wj / n) for wj, g in zip(w, gw)]
    return {"w": w, "b": b, "mu": mu, "sd": sd}


def predict(m: dict, x: list[float]) -> float:
    return _sig(m["b"] + sum(w * (xj - mu) / sd for w, xj, mu, sd in zip(m["w"], x, m["mu"], m["sd"])))


def backtest(xs: list[float], horizon: int = HORIZON, split: float = 0.7) -> dict:
    """Walk-forward: træn på første del, test på sidste del (ikke-overlappende test-punkter). Ren funktion."""
    F = features(xs)
    idx = [i for i, f in enumerate(F) if f is not None and i + horizon < len(xs)]
    if len(idx) < 120:
        return {"ok": False, "grund": f"for kort historik ({len(idx)} brugbare dage, kræver 120)"}
    cut = int(len(idx) * split)
    tr, te = idx[: cut - horizon], idx[cut::max(1, horizon // 4)]       # gap = horisont → intet læk
    y = lambda i: 1 if xs[i + horizon] > xs[i] else 0  # noqa: E731
    m = train_logreg([F[i] for i in tr], [y(i) for i in tr])
    hits, brier, up, strat, hold = 0, 0.0, 0, [], []
    for i in te:
        p, t = predict(m, F[i]), y(i)
        hits += int((p >= 0.5) == bool(t))
        brier += (p - t) ** 2
        up += t
        r = xs[i + horizon] / xs[i] - 1
        hold.append(r)
        strat.append(r if p >= 0.5 else 0.0)
    n = len(te)
    base = max(up, n - up) / n
    acc = hits / n
    full = train_logreg([F[i] for i in idx], [y(i) for i in idx])
    p_now = predict(full, F[-1]) if F[-1] is not None else None
    infl = sorted(zip(FEATURE_NAMES, full["w"]), key=lambda t: abs(t[1]), reverse=True)[:3]
    edge = acc - base
    return {"ok": True, "horisont_dage": horizon, "test_punkter": n, "traeffer_pct": round(acc * 100, 1), "naivt_pct": round(base * 100, 1),
            "fordel_pp": round(edge * 100, 1), "brier": round(brier / n, 3),
            "strategi_afkast_pct": round(sum(strat) / n * 100, 2), "hold_afkast_pct": round(sum(hold) / n * 100, 2),
            "sandsynlighed_op": round(p_now * 100) if p_now is not None else None,
            "vigtigst": [{"faktor": k, "retning": "op" if w > 0 else "ned"} for k, w in infl],
            "paalidelig": edge >= 0.03 and n >= 25}


def summary(dates: list[str], xs: list[float]) -> dict:
    """Tekniske nøgletal for seneste dag. Ren funktion."""
    i = len(xs) - 1
    s50, s200, r = sma(xs, 50)[-1], sma(xs, 200)[-1], rsi(xs)[-1]
    trend = ("optrend" if s50 and s200 and xs[i] > s50 > s200 else "nedtrend" if s50 and s200 and xs[i] < s50 < s200 else "sidelæns/blandet")
    pct = lambda v: round(v * 100, 1) if v is not None else None  # noqa: E731
    yr = min(252, i)
    return {"kurs": round(xs[i], 4), "dato": dates[i], "afkast": {"1u": pct(ret(xs, i, 5)), "1m": pct(ret(xs, i, 21)), "3m": pct(ret(xs, i, 63)), "1aar": pct(ret(xs, i, yr))},
            "sma50": round(s50, 4) if s50 else None, "sma200": round(s200, 4) if s200 else None, "rsi14": round(r, 1) if r is not None else None,
            "rsi_tekst": ("overkøbt (>70)" if r and r > 70 else "oversolgt (<30)" if r and r < 30 else "neutral") if r is not None else "",
            "volatilitet_pct": pct(volatility(xs)), "max_fald_1aar_pct": pct(max_drawdown(xs[-yr:])), "trend": trend,
            "top_1aar": round(max(xs[-yr:]), 4), "bund_1aar": round(min(xs[-yr:]), 4)}


POS = re.compile(r"\b(beat|beats|surge|soar|rall(y|ies)|record|upgrade|strong|growth|profit|approval|approved|bullish|gain|jumps?|stiger|stigning|rekord|vækst|opjuster|godkend|overskud|hæver|løfter|fremgang|optur|brager)\w*", re.I)
NEG = re.compile(r"\b(miss|plunge|crash|fall|falls|drop|downgrade|weak|loss|lawsuit|probe|fraud|bearish|hack|ban|recall|falder|fald|tab|nedjuster|sagsøg|bøde|dykker|styrtdyk|underskud|sænker|fyrer|advar|konkurs|nedtur|skuffe)\w*", re.I)


def lexical_sentiment(title: str) -> float:
    p, n = len(POS.findall(title or "")), len(NEG.findall(title or ""))
    return 0.0 if p == n else max(-1.0, min(1.0, (p - n) / max(p, n)))


def parse_stooq(text: str) -> tuple[list[str], list[float]]:
    d, c = [], []
    for r in csv.DictReader(io.StringIO(text)):
        try:
            v = float(r.get("Close") or r.get("Zamkniecie") or "")
        except ValueError:
            continue
        d.append(r.get("Date") or r.get("Data"))
        c.append(v)
    return d, c


def parse_yahoo(j: dict) -> tuple[list[str], list[float]]:
    res = (j.get("chart", {}).get("result") or [None])[0] or {}
    ts, cl = res.get("timestamp") or [], ((res.get("indicators", {}).get("quote") or [{}])[0].get("close") or [])
    d, c = [], []
    for t, v in zip(ts, cl):
        if v is not None:
            d.append(datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d"))
            c.append(float(v))
    return d, c


def parse_coingecko(j: dict) -> tuple[list[str], list[float]]:
    by_day: dict = {}
    for t, v in j.get("prices") or []:
        by_day[datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%d")] = float(v)
    ds = sorted(by_day)
    return ds, [by_day[x] for x in ds]


def resolve(symbol: str, kind: str = "") -> dict:
    """Gæt type og datakilde-symbol. 'btc' → krypto bitcoin; 'novo' → NOVO-B.CO; 'AAPL' → aktie."""
    s = (symbol or "").strip()
    low = s.lower()
    if kind == "krypto" or (kind != "aktie" and low in CRYPTO):
        return {"type": "krypto", "id": CRYPTO.get(low, low.replace(" ", "-")), "navn": s.upper() if len(s) <= 5 else s.title()}
    if low in DK:
        return {"type": "aktie", "yahoo": DK[low], "stooq": "", "navn": s.title()}
    t = s.upper().replace(" ", "")
    if t.startswith("^") or "=" in t:              # indeks, valuta, råvarer: kun Yahoo
        return {"type": "aktie", "yahoo": t, "stooq": "", "navn": t}
    stooq = t.lower() if "." in t else f"{t.lower()}.us"
    return {"type": "aktie", "yahoo": t, "stooq": "" if t.endswith(".CO") else stooq, "navn": t}


# ---------------- Net ----------------
async def _get(url: str, params: dict | None = None, *, as_json: bool = True, ttl: float = 900, headers: dict | None = None):
    import httpx
    key = url + str(sorted((params or {}).items()))
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA, **(headers or {})}, follow_redirects=True) as c:
        r = await c.get(url, params=params)
        r.raise_for_status()
        val = r.json() if as_json else r.text
    _cache[key] = (time.time(), val)
    return val


async def _secret(db, name: str) -> str:
    from app.services.appbuilder import secret
    try:
        return await secret(db, name)
    except Exception:  # noqa: BLE001
        return ""


async def history(db, sym: dict) -> tuple[list[str], list[float], str]:
    if sym["type"] == "krypto":
        key = await _secret(db, "coingecko_api_key")
        h = {"x-cg-demo-api-key": key} if key else None
        j = await _get(f"https://api.coingecko.com/api/v3/coins/{sym['id']}/market_chart", {"vs_currency": "usd", "days": "365", "interval": "daily"}, headers=h)
        d, c = parse_coingecko(j)
        return d, c, "CoinGecko (USD)"
    errs = []
    if sym.get("stooq"):
        try:
            d, c = parse_stooq(await _get("https://stooq.com/q/d/l/", {"s": sym["stooq"], "i": "d"}, as_json=False))
            if len(c) > 60:
                return d[-800:], c[-800:], "Stooq"
        except Exception as e:  # noqa: BLE001
            errs.append(f"Stooq: {e}")
    try:
        d, c = parse_yahoo(await _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym['yahoo']}", {"range": "3y", "interval": "1d"}))
        if c:
            return d, c, "Yahoo Finance"
    except Exception as e:  # noqa: BLE001
        errs.append(f"Yahoo: {e}")
    raise ValueError(f"Fandt ingen kurser for {sym['navn']}. " + "; ".join(errs)[:200])


def parse_rss(xml: str, limit: int = 20) -> list[dict]:
    """Nyhedsfeed (RSS) → [{titel, url, kilde, tid}]. Læses med mønstre, ikke en XML-fortolker (feedet er fremmed tekst). Ren funktion."""
    import html as _html
    from email.utils import parsedate_to_datetime
    out = []
    for item in re.findall(r"(?is)<item\b.*?</item>", xml or "")[: limit * 2]:
        def tag(name: str) -> str:
            m = re.search(rf"(?is)<{name}\b[^>]*>(.*?)</{name}>", item)
            v = m.group(1) if m else ""
            v = re.sub(r"(?is)<!\[CDATA\[(.*?)\]\]>", r"\1", v)
            return _html.unescape(re.sub(r"(?s)<[^>]+>", "", v)).strip()
        titel, url, kilde = tag("title"), tag("link"), tag("source")
        if kilde and titel.endswith(f" - {kilde}"):          # nogle feeds sætter kilden efter titlen
            titel = titel[: -len(kilde) - 3].strip()
        try:
            tid = int(parsedate_to_datetime(tag("pubDate")).timestamp())
        except (TypeError, ValueError):
            tid = 0
        if titel and url.startswith("http"):
            out.append({"titel": titel[:240], "url": url[:600], "kilde": kilde[:60], "tid": tid})
    return out[:limit]


# Udgivernes egne RSS-feeds (lavet til at blive læst af feedlæsere). Danske først.
FEEDS = [("DR Penge", "https://www.dr.dk/nyheder/service/feeds/penge", "da"), ("Børsen", "https://borsen.dk/rss", "da"),
         ("MarketWatch", "https://feeds.content.dowjones.io/public/rss/mw_topstories", "en")]


async def feed_news(sprog: str = "", limit: int = 10) -> list[dict]:
    """Overskrifter fra udgivernes RSS-feeds (10 min cache). sprog "da"/"en" eller tom for alle."""
    out: list[dict] = []
    for navn, url, lang in FEEDS:
        if sprog and lang != sprog:
            continue
        try:
            for n in parse_rss(await _get(url, None, ttl=600, as_json=False), limit):
                out.append({**n, "kilde": n["kilde"] or navn, "sprog": lang})
        except Exception:  # noqa: BLE001 – et feed, der ikke svarer, må ikke stoppe de andre
            continue
    return out


# Navne, som overskrifterne bruger (en avis skriver "Nvidia", ikke "NVDA"). Første navn er visningsnavnet. Nøgle = Yahoo-symbol eller mønt-id.
NAMES = {"NOVO-B.CO": ["Novo Nordisk", "Novo"], "MAERSK-B.CO": ["Mærsk", "Maersk"], "DSV.CO": ["DSV"], "VWS.CO": ["Vestas"], "CARL-B.CO": ["Carlsberg"],
         "ORSTED.CO": ["Ørsted", "Orsted"], "DANSKE.CO": ["Danske Bank"], "COLO-B.CO": ["Coloplast"], "GMAB.CO": ["Genmab"], "PNDORA.CO": ["Pandora"],
         "DEMANT.CO": ["Demant"], "TRYG.CO": ["Tryg"], "NSIS-B.CO": ["Novonesis"],
         "AAPL": ["Apple"], "MSFT": ["Microsoft"], "NVDA": ["Nvidia", "NVIDIA"], "GOOGL": ["Alphabet", "Google"], "AMZN": ["Amazon"], "META": ["Meta", "Facebook"],
         "TSLA": ["Tesla"], "AVGO": ["Broadcom"], "LLY": ["Eli Lilly", "Lilly"], "JPM": ["JPMorgan", "JP Morgan", "J.P. Morgan"], "V": ["Visa"], "COST": ["Costco"],
         "NFLX": ["Netflix"], "AMD": ["AMD"], "bitcoin": ["Bitcoin", "BTC"], "ethereum": ["Ethereum", "Ether"], "solana": ["Solana"]}


def names(sym: dict) -> list[str]:
    """Navnene på et papir (fra `resolve`): kendte navne, ellers det, brugeren skrev. Ren funktion."""
    return NAMES.get(sym.get("id") or sym.get("yahoo") or "") or [sym.get("navn", "")]


def about(items: list[dict], navn: str | list[str]) -> list[dict]:
    """De overskrifter, der nævner papiret. En liste af navne (fra `names`) søges som hele ord med samme store/små bogstaver, også i ejefald
    ("Nvidias", "Apple's") – så "Costs" ikke bliver til Costco og "Novonesis" ikke til Novo. En tekst søges fra ordets start. Ren funktion."""
    if isinstance(navn, list):
        ord_ = [re.escape(x) for x in navn if len(x.strip()) >= 3]
        if not ord_:
            return []
        helt = re.compile(rf"(?<!\w)(?:{'|'.join(ord_)})(?:['’]?s)?(?!\w)")
        return [x for x in items if helt.search(x.get("titel", ""))]
    n = (navn or "").strip()
    if len(n) < 3:
        return []
    pat = re.compile(rf"(?<![\wæøåÆØÅ]){re.escape(n)}", re.I)
    return [x for x in items if pat.search(x.get("titel", ""))]


async def news(db, sym: dict, limit: int = 12) -> list[dict]:
    q = names(sym)[0]
    out: list[dict] = []
    fk = await _secret(db, "finnhub_api_key")
    if fk and sym["type"] == "aktie" and "." not in sym.get("yahoo", "."):
        try:
            today = date.today()
            j = await _get("https://finnhub.io/api/v1/company-news", {"symbol": sym["yahoo"], "from": date.fromordinal(today.toordinal() - 14).isoformat(), "to": today.isoformat(), "token": fk})
            out += [{"titel": x.get("headline", ""), "url": x.get("url", ""), "kilde": x.get("source", ""), "dato": datetime.fromtimestamp(x.get("datetime", 0), timezone.utc).strftime("%Y-%m-%d")} for x in j[:limit]]
        except Exception:  # noqa: BLE001
            pass
    if len(out) < 5 and sym.get("yahoo", "").endswith(".CO"):      # danske papirer: det, de danske erhvervsfeeds skriver om dem
        try:
            for n in about(await feed_news("da", 30), names(sym)):
                out.append({"titel": n["titel"], "url": n["url"], "kilde": n["kilde"], "dato": datetime.fromtimestamp(n["tid"], timezone.utc).strftime("%Y-%m-%d") if n["tid"] else ""})
        except Exception:  # noqa: BLE001
            pass
    if len(out) < 5:
        try:
            j = await _get("https://api.gdeltproject.org/api/v2/doc/doc", {"query": f'"{q}" sourcelang:english', "mode": "artlist", "format": "json", "maxrecords": str(limit), "timespan": "7d", "sort": "datedesc"}, ttl=1800)
            out += [{"titel": a.get("title", ""), "url": a.get("url", ""), "kilde": a.get("domain", ""), "dato": (a.get("seendate") or "")[:8]} for a in j.get("articles", [])]
        except Exception:  # noqa: BLE001
            pass
    seen, uniq = set(), []
    for n in out:
        k = n["titel"].lower()[:60]
        if n["titel"] and k not in seen:
            seen.add(k)
            uniq.append(n)
    return uniq[:limit]


async def score_news(db, navn: str, items: list[dict]) -> dict:
    """AI-vurdering af overskrifterne (−1..+1) med ordliste som reserve."""
    if not items:
        return {"score": 0.0, "metode": "ingen nyheder", "items": []}
    try:
        from app.services.businessplan import ask_json
        lines = "\n".join(f"{i}. {n['titel']}" for i, n in enumerate(items))
        j = await ask_json(db, "Du vurderer nyhedsoverskrifter for en investor. Svar KUN med JSON: {\"scores\":[tal mellem -1 og 1 pr. overskrift i rækkefølge],\"opsummering\":\"2 linjer på dansk: hvad betyder nyhederne for kursen, og hvor sikkert er det\"}",
                           f"Aktiv: {navn}\n{lines}", max_tokens=600)
        sc = [max(-1.0, min(1.0, float(x))) for x in (j.get("scores") or [])][: len(items)]
        if len(sc) == len(items):
            for n, s in zip(items, sc):
                n["sentiment"] = round(s, 2)
            return {"score": round(sum(sc) / len(sc), 2), "metode": "AI", "opsummering": j.get("opsummering", ""), "items": items}
    except Exception:  # noqa: BLE001
        pass
    for n in items:
        n["sentiment"] = lexical_sentiment(n["titel"])
    return {"score": round(sum(n["sentiment"] for n in items) / len(items), 2), "metode": "ordliste", "items": items}


def verdict(tech: dict, bt: dict, nyheder: dict) -> dict:
    """Samlet, ærlig vurdering. Ren funktion."""
    p = bt.get("sandsynlighed_op") if bt.get("ok") else None
    notes = []
    if bt.get("ok") and not bt.get("paalidelig"):
        notes.append(f"Signalet har ingen dokumenteret fordel her ({bt['traeffer_pct']} % træf mod {bt['naivt_pct']} % ved bare at gætte) – brug det ikke som købssignal.")
    if tech.get("rsi14") and tech["rsi14"] > 70:
        notes.append("RSI over 70: kursen er steget hurtigt og er ofte mere udsat for et tilbagefald.")
    if tech.get("rsi14") and tech["rsi14"] < 30:
        notes.append("RSI under 30: kraftigt solgt ned – kan vende, men faldende kniv-risiko.")
    if (tech.get("volatilitet_pct") or 0) > 60:
        notes.append(f"Meget høj volatilitet ({tech['volatilitet_pct']} % p.a.): store udsving begge veje.")
    ns = nyheder.get("score", 0)
    if abs(ns) >= 0.3:
        notes.append(f"Nyhederne er overvejende {'positive' if ns > 0 else 'negative'} (indgår ikke i det testede signal).")
    if p is None:
        lean = "ingen vurdering"
    elif bt.get("paalidelig"):
        lean = "svagt op" if p >= 55 else "svagt ned" if p <= 45 else "neutral"
    else:
        lean = "neutral (usikker)"
    return {"retning": lean, "sandsynlighed_op": p, "noter": notes,
            "forbehold": "Ikke investeringsrådgivning. Historiske mønstre gentager sig ikke nødvendigvis; spred risikoen og invester kun penge du kan undvære."}


async def analyze(db, symbol: str, kind: str = "") -> dict:
    sym = resolve(symbol, kind)
    d, c, src = await history(db, sym)
    if len(c) < 30:
        raise ValueError(f"For lidt kurshistorik for {sym['navn']}")
    tech = summary(d, c)
    bt = backtest(c)
    ny = await score_news(db, sym["navn"], await news(db, sym))
    step = max(1, len(c) // 120)
    return {"symbol": sym, "kilde": src, "teknisk": tech, "backtest": bt, "nyheder": ny, "vurdering": verdict(tech, bt, ny),
            "historik": [{"d": d[i], "c": round(c[i], 4)} for i in range(0, len(c), step)] + [{"d": d[-1], "c": round(c[-1], 4)}],
            "seneste": {d[i]: round(c[i], 4) for i in range(max(0, len(c) - 400), len(c))}}


# ======================= Investeringssiden: løbende kurser, grafer, overblik, nyheder =======================
# Kurser i løbet af dagen: krypto fra CoinGecko (ca. 1 min), amerikanske aktier fra Finnhub hvis nøglen er sat (realtid),
# ellers Yahoo Finance-diagrammet (børskurser typisk 15 min forsinkede). Hvert svar gemmes i 60 sekunder.
OVERVIEW = [("OMX C25", "^OMXC25"), ("S&P 500", "^GSPC"), ("Nasdaq", "^IXIC"), ("Europa 50", "^STOXX50E"), ("Tyskland DAX", "^GDAXI"),
            ("VIX (uro)", "^VIX"), ("USA-rente 10 år", "^TNX"), ("Dollar i kroner", "DKK=X"), ("Guld", "GC=F"), ("Olie (Brent)", "BZ=F"),
            ("Bitcoin", "btc"), ("Ethereum", "eth")]
RANGES = {"1d": ("1d", "5m", "1"), "5d": ("5d", "30m", "7"), "1mo": ("1mo", "1d", "30"), "6mo": ("6mo", "1d", "180"), "1y": ("1y", "1d", "365"), "5y": ("5y", "1wk", "1825")}
MAX_QUOTES = 30


def sym_key(sym: dict) -> str:
    return (sym.get("id") or sym.get("yahoo") or "").lower()


def yahoo_symbol(sym: dict, name: str = "") -> str:
    """Yahoo-symbolet. Mønter hedder TICKER-USD hos Yahoo (CoinGeckos gratis adgang giver højst 365 dages historik). Ren funktion."""
    if sym["type"] != "krypto":
        return sym["yahoo"]
    tick = next((k for k, v in CRYPTO.items() if v == sym["id"] and len(k) <= 5), name or sym.get("navn", ""))
    return f"{tick.upper()}-USD"


def stooq_currency(sym: dict) -> str:
    """Stooq oplyser ikke valuta. Kun de børser, vi er sikre på; ellers "?" så papiret holdes ude af summen i stedet for at tælle som dollar."""
    st = stooq_symbol(sym)
    return "USD" if st.endswith(".us") else "EUR" if st.endswith(".de") else "?"


def parse_yahoo_quote(j: dict) -> dict:
    """Seneste kurs, ændring siden sidste lukning og dagens forløb fra Yahoo-diagrammet. Ren funktion."""
    res = (j.get("chart", {}).get("result") or [None])[0] or {}
    meta = res.get("meta") or {}
    ts = res.get("timestamp") or []
    cl = ((res.get("indicators", {}).get("quote") or [{}])[0].get("close") or [])
    pts = [(int(t), float(v)) for t, v in zip(ts, cl) if v is not None]
    kurs = meta.get("regularMarketPrice") or (pts[-1][1] if pts else None)
    prev = meta.get("chartPreviousClose") or meta.get("previousClose")
    if kurs is None:
        return {}
    kurs = float(kurs)
    out = {"kurs": round(kurs, 4), "valuta": meta.get("currency") or "", "navn": meta.get("shortName") or meta.get("longName") or "",
           "tid": int(meta.get("regularMarketTime") or (pts[-1][0] if pts else 0)), "boers": meta.get("exchangeName") or "",
           "spark": [round(v, 4) for _, v in pts[:: max(1, len(pts) // 40)]] if pts else []}
    if prev:
        out["forrige"] = round(float(prev), 4)
        out["aendring_pct"] = round((kurs / float(prev) - 1) * 100, 2)
    return out


def parse_cg_simple(j: dict, cid: str) -> dict:
    x = (j or {}).get(cid) or {}
    if x.get("usd") is None:
        return {}
    out = {"kurs": float(x["usd"]), "valuta": "USD", "tid": int(x.get("last_updated_at") or 0), "spark": []}
    if x.get("usd_24h_change") is not None:
        ch = float(x["usd_24h_change"])
        out["aendring_pct"] = round(ch, 2)
        out["forrige"] = round(out["kurs"] / (1 + ch / 100), 6) if ch > -100 else None
    if x.get("dkk") is not None:
        out["kurs_dkk"] = float(x["dkk"])
    return out


def parse_chart(j: dict) -> list[list]:
    """[[unix-sekunder, kurs], …] fra Yahoo-diagrammet. Ren funktion."""
    res = (j.get("chart", {}).get("result") or [None])[0] or {}
    cl = ((res.get("indicators", {}).get("quote") or [{}])[0].get("close") or [])
    return [[int(t), round(float(v), 4)] for t, v in zip(res.get("timestamp") or [], cl) if v is not None]


def thin(points: list, n: int = 240) -> list:
    if len(points) <= n:
        return points
    step = len(points) / n
    out = [points[int(i * step)] for i in range(n)]
    if out[-1] != points[-1]:
        out.append(points[-1])
    return out


def movers(quotes: list[dict], n: int = 6) -> list[dict]:
    """Største bevægelser i dag (begge veje). Ren funktion."""
    ok = [q for q in quotes if isinstance(q.get("aendring_pct"), (int, float))]
    return sorted(ok, key=lambda q: -abs(q["aendring_pct"]))[:n]


async def _crypto_quotes(db, syms: list[dict]) -> dict[str, dict]:
    if not syms:
        return {}
    key = await _secret(db, "coingecko_api_key")
    ids = ",".join(sorted({s["id"] for s in syms}))
    try:
        j = await _get("https://api.coingecko.com/api/v3/simple/price", {"ids": ids, "vs_currencies": "usd,dkk", "include_24hr_change": "true", "include_last_updated_at": "true"},
                       ttl=60, headers={"x-cg-demo-api-key": key} if key else None)
    except Exception:  # noqa: BLE001
        return {}
    return {s["id"]: {**q, "kilde": "CoinGecko"} for s in syms if (q := parse_cg_simple(j, s["id"]))}


# Reserve, når Yahoo ikke svarer serveren: Stooq's daglige kurser (seneste lukkekurs, ikke kurser i løbet af dagen)
STOOQ_ALT = {"^GSPC": "^spx", "^IXIC": "^ndq", "^GDAXI": "^dax", "GC=F": "xauusd", "DKK=X": "usddkk", "EURDKK=X": "eurdkk"}
RANGE_DAYS = {"5d": 7, "1mo": 31, "6mo": 183, "1y": 366, "5y": 1830}


def stooq_symbol(sym: dict) -> str:
    return sym.get("stooq") or STOOQ_ALT.get(sym.get("yahoo", ""), "")


def quote_from_closes(dates: list[str], closes: list[float]) -> dict:
    """Kurs og ændring ud fra de to seneste lukkekurser. Ren funktion."""
    if not closes:
        return {}
    out = {"kurs": round(float(closes[-1]), 4), "valuta": "", "spark": [round(float(v), 4) for v in closes[-30:]], "lukkekurs": True}
    try:
        out["tid"] = int(datetime.strptime(dates[-1], "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp()) + 17 * 3600
    except (ValueError, IndexError):
        out["tid"] = 0
    if len(closes) > 1 and closes[-2]:
        out["forrige"] = round(float(closes[-2]), 4)
        out["aendring_pct"] = round((closes[-1] / closes[-2] - 1) * 100, 2)
    return out


def points_from_closes(dates: list[str], closes: list[float], days: int) -> list[list]:
    """[[unix-sekunder, kurs], …] for de seneste `days` dage. Ren funktion."""
    pts = []
    for d, c in zip(dates, closes):
        try:
            pts.append([int(datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp()), round(float(c), 4)])
        except ValueError:
            continue
    if not pts:
        return []
    cut = pts[-1][0] - days * 86400
    return [p for p in pts if p[0] >= cut]


async def _stooq_daily(sym: dict) -> tuple[list[str], list[float]]:
    st = stooq_symbol(sym)
    if not st:
        return [], []
    return parse_stooq(await _get("https://stooq.com/q/d/l/", {"s": st, "i": "d"}, ttl=900, as_json=False))


async def _stock_quote(db, sym: dict, fk: str) -> dict:
    y = sym["yahoo"]
    q: dict = {}
    try:
        q = parse_yahoo_quote(await _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{y}", {"range": "1d", "interval": "5m"}, ttl=60))
        if q:
            q["kilde"] = "Yahoo Finance (kan være 15 min forsinket)"
    except Exception:  # noqa: BLE001
        q = {}
    if not q:                                          # Yahoo svarede ikke: vis seneste lukkekurs i stedet for ingenting
        try:
            q = quote_from_closes(*await _stooq_daily(sym))
            if q:
                q["valuta"] = stooq_currency(sym)
                q["kilde"] = "Stooq (seneste lukkekurs – ikke dagens kurs)"
        except Exception:  # noqa: BLE001
            q = {}
    if fk and re.fullmatch(r"[A-Z]{1,5}", y):          # amerikansk aktie: realtid fra Finnhub
        try:
            f = await _get("https://finnhub.io/api/v1/quote", {"symbol": y, "token": fk}, ttl=30)
            if f.get("c"):
                q = {**q, "kurs": float(f["c"]), "forrige": float(f.get("pc") or 0) or q.get("forrige"), "tid": int(f.get("t") or q.get("tid") or 0),
                     "valuta": q.get("valuta") or "USD", "kilde": "Finnhub (realtid)", "spark": q.get("spark", [])}
                if q.get("forrige"):
                    q["aendring_pct"] = round((q["kurs"] / q["forrige"] - 1) * 100, 2)
        except Exception:  # noqa: BLE001
            pass
    return q


async def quotes(db, symbols: list[str]) -> dict:
    """Kurser lige nu for en liste af papirer og mønter."""
    import asyncio
    names = [s.strip()[:40] for s in symbols if s and s.strip()][:MAX_QUOTES]
    syms = [(n, resolve(n)) for n in dict.fromkeys(names)]
    cg = await _crypto_quotes(db, [s for _, s in syms if s["type"] == "krypto"])
    fk = await _secret(db, "finnhub_api_key")
    sem = asyncio.Semaphore(5)

    async def one(name: str, sym: dict) -> dict:
        base = {"symbol": name, "key": sym_key(sym), "type": sym["type"], "navn": sym["navn"]}
        if sym["type"] == "krypto":
            q = cg.get(sym["id"]) or {}
            if not q:                                  # CoinGecko afviste os (429 ses i drift): samme mønt hos Yahoo
                try:
                    async with sem:
                        q = parse_yahoo_quote(await _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{yahoo_symbol(sym, name)}", {"range": "1d", "interval": "5m"}, ttl=60))
                    if q:
                        q["kilde"] = "Yahoo Finance"
                except Exception:  # noqa: BLE001
                    q = {}
        else:
            async with sem:
                q = await _stock_quote(db, sym, fk)
        if not q:
            return {**base, "fejl": "ingen kurs"}
        navn = q.pop("navn", "") or base["navn"]
        return {**base, **q, "navn": base["navn"] if sym["type"] == "krypto" or name.lower() in DK else navn}

    rows = await asyncio.gather(*(one(n, s) for n, s in syms))
    return {"kurser": list(rows), "tid": int(time.time()), "realtid_usa": bool(fk)}


async def overview(db) -> dict:
    r = await quotes(db, [s for _, s in OVERVIEW])
    label = {s.lower(): n for n, s in OVERVIEW}
    for q in r["kurser"]:
        q["navn"] = label.get(q["symbol"].lower(), q["navn"])
    return r


async def chart(db, symbol: str, rng: str = "1mo") -> dict:
    sym = resolve(symbol)
    yr, interval, days = RANGES.get(rng, RANGES["1mo"])
    if sym["type"] == "krypto":
        if rng != "5y":                                # uden nøgle giver CoinGecko højst 365 dage (ellers 401)
            try:
                key = await _secret(db, "coingecko_api_key")
                j = await _get(f"https://api.coingecko.com/api/v3/coins/{sym['id']}/market_chart", {"vs_currency": "usd", "days": days},
                               ttl=120 if rng == "1d" else 900, headers={"x-cg-demo-api-key": key} if key else None)
                pts = [[int(t / 1000), round(float(v), 6)] for t, v in j.get("prices") or []]
                if pts:
                    return {"symbol": sym, "interval": rng, "punkter": thin(pts), "valuta": "USD", "kilde": "CoinGecko"}
            except Exception:  # noqa: BLE001 – 429/401: prøv Yahoo nedenfor
                pass
        pts = parse_chart(await _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{yahoo_symbol(sym, symbol)}", {"range": yr, "interval": interval}, ttl=60 if rng == "1d" else 900))
        if not pts:
            raise ValueError(f"Fandt ingen kurser for {sym['navn']}")
        return {"symbol": sym, "interval": rng, "punkter": thin(pts), "valuta": "USD", "kilde": "Yahoo Finance"}
    try:
        j = await _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym['yahoo']}", {"range": yr, "interval": interval}, ttl=60 if rng == "1d" else 900)
        pts = parse_chart(j)
        if not pts:
            raise ValueError("ingen punkter")
        meta = ((j.get("chart", {}).get("result") or [None])[0] or {}).get("meta") or {}
        return {"symbol": sym, "interval": rng, "punkter": thin(pts), "valuta": meta.get("currency") or "", "forrige": meta.get("chartPreviousClose"), "kilde": "Yahoo Finance"}
    except Exception as e:  # noqa: BLE001 – reserve: daglige kurser fra Stooq (ingen graf for dagens forløb)
        d, c = await _stooq_daily(sym)
        pts = points_from_closes(d, c, RANGE_DAYS.get(rng, 31) if rng != "1d" else 7)
        if not pts:
            raise ValueError(f"Fandt ingen kurser for {sym['navn']}") from e
        return {"symbol": sym, "interval": rng, "punkter": thin(pts), "valuta": "", "forrige": None,
                "kilde": "Stooq (daglige lukkekurser)" + (" – dagens forløb kan ikke vises lige nu" if rng == "1d" else "")}


async def market_news(db, limit: int = 14) -> list[dict]:
    """Markedsnyheder: Finnhub (hvis nøgle) ellers GDELT. Stemning efter ordliste (ingen AI-kvote)."""
    out: list[dict] = []
    fk = await _secret(db, "finnhub_api_key")
    if fk:
        try:
            j = await _get("https://finnhub.io/api/v1/news", {"category": "general", "token": fk}, ttl=300)
            out += [{"titel": x.get("headline", ""), "url": x.get("url", ""), "kilde": x.get("source", ""), "tid": int(x.get("datetime") or 0)} for x in j[: limit * 2]]
        except Exception:  # noqa: BLE001
            pass
    if len(out) < 6:                                   # udgivernes egne feeds: danske erhvervsnyheder + internationale markedsnyheder
        out += await feed_news("", 10)
    if len(out) < 6:
        try:
            j = await _get("https://api.gdeltproject.org/api/v2/doc/doc", {"query": '("stock market" OR stocks OR "federal reserve" OR bitcoin) sourcelang:english', "mode": "artlist",
                                                                         "format": "json", "maxrecords": str(limit * 2), "timespan": "1d", "sort": "datedesc"}, ttl=600)
            for a in j.get("articles", []):
                sd = a.get("seendate") or ""
                try:
                    t = int(datetime.strptime(sd, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc).timestamp())
                except ValueError:
                    t = 0
                out.append({"titel": a.get("title", ""), "url": a.get("url", ""), "kilde": a.get("domain", ""), "tid": t})
        except Exception:  # noqa: BLE001
            pass
    seen, uniq = set(), []
    for n in out:
        k = n["titel"].lower()[:60]
        if n["titel"] and n["url"].startswith("http") and k not in seen:
            seen.add(k)
            n["sentiment"] = lexical_sentiment(n["titel"])
            uniq.append(n)
    return sorted(uniq, key=lambda n: -n["tid"])[:limit]


def brief_facts(over: list[dict], watch: list[dict], headlines: list[dict]) -> str:
    """De tal og overskrifter, AI'en må bygge dagens markedsoverblik på. Ren funktion."""
    def line(q: dict) -> str:
        return f"{q.get('navn') or q.get('symbol')}: {q.get('kurs')} ({q['aendring_pct']:+.2f} %)"
    a = [line(q) for q in over if isinstance(q.get("aendring_pct"), (int, float))]
    b = [line(q) for q in movers(watch, 8)]
    c = [f"- {n['titel']} ({n.get('kilde', '')})" for n in headlines[:10]]
    return "MARKEDET NU:\n" + "\n".join(a) + ("\n\nBRUGERENS LISTE (største bevægelser):\n" + "\n".join(b) if b else "") + ("\n\nOVERSKRIFTER:\n" + "\n".join(c) if c else "")


async def brief(db, symbols: list[str]) -> dict:
    """Kort AI-overblik: hvad flytter markedet lige nu – kun ud fra de hentede tal og overskrifter."""
    over = (await overview(db))["kurser"]
    watch = (await quotes(db, symbols))["kurser"] if symbols else []
    heads = await market_news(db, 10)
    facts = brief_facts(over, watch, heads)
    ck = "brief:" + ",".join(sorted(s.lower() for s in symbols))
    hit = _cache.get(ck)
    if hit and time.time() - hit[0] < 1200:
        return {**hit[1], "gemt": True}
    tekst, metode = "", "tal"
    try:
        from app.services.businessplan import ask_json
        j = await ask_json(db, "Du er markedsanalytiker og skriver til en dansk privatinvestor. Brug KUN tallene og overskrifterne nedenfor – opfind intet. "
                               "Svar KUN med JSON: {\"overblik\":\"3-4 korte sætninger på dansk: hvordan bevæger markedet sig i dag, og hvad ser ud til at drive det\","
                               "\"hold_oeje\":[\"op til 3 korte punkter om, hvad på brugerens liste der bevæger sig mest og den sandsynlige grund, hvis en overskrift forklarer det\"]}. "
                               "Giv ingen købs- eller salgsanbefalinger.", facts, max_tokens=500)
        tekst = str(j.get("overblik") or "")[:900]
        punkter = [str(x)[:240] for x in (j.get("hold_oeje") or [])][:3]
        metode = "AI"
    except Exception:  # noqa: BLE001
        punkter = []
    if not tekst:
        op = [q for q in over if (q.get("aendring_pct") or 0) > 0]
        tekst = f"{len(op)} af {len([q for q in over if 'aendring_pct' in q])} markeder er oppe i dag." if over else ""
    out = {"overblik": tekst, "hold_oeje": punkter, "metode": metode, "tid": int(time.time()),
           "forbehold": "Overblik ud fra offentlige kurser og overskrifter. Ikke investeringsrådgivning."}
    _cache[ck] = (time.time(), out)
    return out


async def fundamentals(db, symbol: str) -> dict:
    """Nøgletal og næste regnskab (kræver Finnhub-nøgle; kun amerikanske aktier på gratis-planen)."""
    sym = resolve(symbol)
    fk = await _secret(db, "finnhub_api_key")
    if sym["type"] != "aktie" or not fk or not re.fullmatch(r"[A-Z]{1,5}", sym["yahoo"]):
        return {"ok": False, "grund": "ingen nøgle" if not fk else "kun amerikanske aktier"}
    out: dict = {"ok": True, "kilde": "Finnhub"}
    try:
        m = (await _get("https://finnhub.io/api/v1/stock/metric", {"symbol": sym["yahoo"], "metric": "all", "token": fk}, ttl=6 * 3600)).get("metric") or {}
        pick = {"pe": "peTTM", "markedsvaerdi_mio": "marketCapitalization", "udbytte_pct": "dividendYieldIndicatedAnnual", "hoej_52u": "52WeekHigh", "lav_52u": "52WeekLow",
                "eps_vaekst_pct": "epsGrowthTTMYoy", "omsaetning_vaekst_pct": "revenueGrowthTTMYoy", "margin_pct": "netProfitMarginTTM", "beta": "beta"}
        out["tal"] = {k: round(float(m[v]), 2) for k, v in pick.items() if isinstance(m.get(v), (int, float))}
    except Exception:  # noqa: BLE001
        out["tal"] = {}
    try:
        today = date.today()
        j = await _get("https://finnhub.io/api/v1/calendar/earnings", {"symbol": sym["yahoo"], "from": today.isoformat(), "to": date.fromordinal(today.toordinal() + 120).isoformat(), "token": fk}, ttl=6 * 3600)
        nxt = sorted((x.get("date") for x in j.get("earningsCalendar") or [] if x.get("date")))
        out["naeste_regnskab"] = nxt[0] if nxt else ""
    except Exception:  # noqa: BLE001
        out["naeste_regnskab"] = ""
    return out
