"""Aktier/krypto: nøgletal, backtest og parsere (ingen net)."""
import math
import random

from app.services import markets as M


def test_sma_rsi_og_drawdown():
    xs = [float(i) for i in range(1, 31)]
    assert M.sma(xs, 5)[4] == 3 and M.sma(xs, 5)[3] is None
    assert M.rsi(xs)[-1] == 100.0                       # kun stigninger
    assert M.rsi(list(reversed(xs)))[-1] == 0.0
    assert round(M.max_drawdown([100, 120, 60, 130]), 2) == -0.5


def test_summary_trend():
    xs = [100 * 1.002 ** i for i in range(300)]
    t = M.summary([f"d{i}" for i in range(300)], xs)
    assert t["trend"] == "optrend" and t["afkast"]["1m"] > 0 and t["rsi_tekst"] == "overkøbt (>70)"


def test_backtest_finder_moenster_og_er_aerlig_om_tilfaeldighed():
    rnd = random.Random(1)
    # Ren støj: signalet må ikke kalde sig pålideligt
    noise = [100.0]
    for _ in range(700):
        noise.append(noise[-1] * math.exp(rnd.gauss(0, 0.02)))
    bt = M.backtest(noise)
    assert bt["ok"] and bt["test_punkter"] >= 25 and 0 <= bt["sandsynlighed_op"] <= 100
    assert bt["paalidelig"] is False and bt["fordel_pp"] < 3
    # Kort historik
    assert M.backtest(noise[:150])["ok"] is False


def test_verdict_siger_fra_naar_der_ingen_fordel_er():
    v = M.verdict({"rsi14": 75, "volatilitet_pct": 80}, {"ok": True, "paalidelig": False, "traeffer_pct": 52, "naivt_pct": 55, "sandsynlighed_op": 61}, {"score": -0.5})
    assert v["retning"] == "neutral (usikker)"
    assert any("ingen dokumenteret fordel" in n for n in v["noter"]) and any("RSI over 70" in n for n in v["noter"])
    assert "Ikke investeringsrådgivning" in v["forbehold"]


def test_resolve_og_parsere():
    assert M.resolve("btc")["id"] == "bitcoin" and M.resolve("BTC")["type"] == "krypto"
    assert M.resolve("novo")["yahoo"] == "NOVO-B.CO"
    assert M.resolve("aapl")["stooq"] == "aapl.us"
    d, c = M.parse_stooq("Date,Open,High,Low,Close,Volume\n2026-12-01,1,1,1,190.5,10\n2026-12-02,1,1,1,191,10\n")
    assert d == ["2026-12-01", "2026-12-02"] and c == [190.5, 191.0]
    d, c = M.parse_coingecko({"prices": [[1764547200000, 90000.0], [1764590000000, 91000.0], [1764633600000, 92000.0]]})
    assert len(d) == 2 and c[0] == 91000.0
    d, c = M.parse_yahoo({"chart": {"result": [{"timestamp": [1764547200, 1764633600], "indicators": {"quote": [{"close": [700.0, None]}]}}]}})
    assert c == [700.0]
    assert M.lexical_sentiment("Novo shares surge after FDA approval") > 0 and M.lexical_sentiment("Bitcoin falls after exchange hack") < 0


def test_yahoo_kurs_lige_nu_med_aendring_og_dagens_forloeb():
    j = {"chart": {"result": [{"meta": {"regularMarketPrice": 110.0, "chartPreviousClose": 100.0, "currency": "USD", "shortName": "Apple Inc.", "regularMarketTime": 1766410000, "exchangeName": "NMS"},
                              "timestamp": [1766400000, 1766400300, 1766400600], "indicators": {"quote": [{"close": [101.0, None, 110.0]}]}}]}}
    q = M.parse_yahoo_quote(j)
    assert q["kurs"] == 110.0 and q["forrige"] == 100.0 and q["aendring_pct"] == 10.0 and q["valuta"] == "USD" and q["spark"] == [101.0, 110.0]
    assert M.parse_yahoo_quote({"chart": {"result": None}}) == {}
    assert M.parse_chart(j) == [[1766400000, 101.0], [1766400600, 110.0]]


def test_krypto_kurs_og_24_timers_aendring():
    q = M.parse_cg_simple({"bitcoin": {"usd": 90000, "dkk": 630000, "usd_24h_change": -10.0, "last_updated_at": 1766410000}}, "bitcoin")
    assert q["kurs"] == 90000 and q["aendring_pct"] == -10.0 and q["forrige"] == 100000 and q["kurs_dkk"] == 630000
    assert M.parse_cg_simple({}, "bitcoin") == {}


def test_indeks_og_valuta_slaas_kun_op_hos_yahoo():
    assert M.resolve("^gspc") == {"type": "aktie", "yahoo": "^GSPC", "stooq": "", "navn": "^GSPC"}
    assert M.resolve("DKK=X")["stooq"] == "" and M.sym_key(M.resolve("btc")) == "bitcoin"


def test_stoerste_bevaegelser_udtynding_og_fakta_til_overblikket():
    qs = [{"symbol": "a", "aendring_pct": 1.0, "kurs": 1}, {"symbol": "b", "aendring_pct": -5.0, "kurs": 2}, {"symbol": "c"}, {"symbol": "d", "aendring_pct": 3.0, "kurs": 3}]
    assert [q["symbol"] for q in M.movers(qs, 2)] == ["b", "d"]
    pts = [[i, i] for i in range(1000)]
    t = M.thin(pts, 100)
    assert len(t) <= 101 and t[0] == [0, 0] and t[-1] == [999, 999] and M.thin(pts[:5]) == pts[:5]
    f = M.brief_facts([{"navn": "S&P 500", "kurs": 6000, "aendring_pct": -1.2}], qs, [{"titel": "Fed holder renten", "kilde": "x"}])
    assert "S&P 500: 6000 (-1.20 %)" in f and "b: 2 (-5.00 %)" in f and "Fed holder renten" in f


def test_reserve_naar_yahoo_ikke_svarer_seneste_lukkekurs_fra_stooq():
    q = M.quote_from_closes(["2026-12-18", "2026-12-21", "2026-12-22"], [100.0, 100.0, 104.0])
    assert q["kurs"] == 104.0 and q["forrige"] == 100.0 and q["aendring_pct"] == 4.0 and q["lukkekurs"] is True and q["spark"] == [100.0, 100.0, 104.0] and q["tid"] > 0
    assert M.quote_from_closes([], []) == {} and "aendring_pct" not in M.quote_from_closes(["2026-12-22"], [5.0])
    assert M.stooq_symbol(M.resolve("AAPL")) == "aapl.us" and M.stooq_symbol(M.resolve("novo")) == ""    # danske aktier har ingen reserve
    assert M.stooq_symbol(M.resolve("^GSPC")) == "^spx" and M.stooq_symbol(M.resolve("^OMXC25")) == ""
    d = [f"2026-{m:02d}-15" for m in range(1, 13)]
    pts = M.points_from_closes(d, list(range(1, 13)), 31)
    assert [p[1] for p in pts] == [11, 12] and M.points_from_closes(["x"], [1], 31) == []


def test_nyhedsfeed_laeses_og_danske_ord_giver_stemning():
    xml = """<rss><channel><title>x</title>
    <item><title>Novo stiger efter opjustering - Børsen</title><link>https://borsen.dk/nyheder/abc</link><pubDate>Tue, 22 Dec 2026 14:05:00 GMT</pubDate><source url="https://borsen.dk">Børsen</source></item>
    <item><title><![CDATA[Vestas dykker &amp; advarer om underskud]]></title><link>https://example.dk/a</link><pubDate>ikke en dato</pubDate></item>
    <item><title>Uden link</title></item><item><title>Farligt</title><link>javascript:alert(1)</link></item></channel></rss>"""
    n = M.parse_rss(xml)
    assert n == [{"titel": "Novo stiger efter opjustering", "url": "https://borsen.dk/nyheder/abc", "kilde": "Børsen", "tid": 1797948300},
                 {"titel": "Vestas dykker & advarer om underskud", "url": "https://example.dk/a", "kilde": "", "tid": 0}]
    assert M.lexical_sentiment(n[0]["titel"]) == 1.0 and M.lexical_sentiment(n[1]["titel"]) == -1.0
    assert M.parse_rss("") == [] and len(M.parse_rss(xml, limit=1)) == 1
    assert [x["titel"][:5] for x in M.about(n, "vestas")] == ["Vesta"] and M.about(n, "no") == [] and M.about(n, "Tas") == []


def test_moenter_falder_tilbage_til_yahoo_og_fem_aar_spoerger_ikke_coingecko(monkeypatch):
    import asyncio
    from app.services import markets as M
    kald = []
    async def get(url, params=None, **k):
        kald.append(url)
        if "coingecko" in url:
            raise RuntimeError("429")
        return {"chart": {"result": [{"meta": {"regularMarketPrice": 90000, "chartPreviousClose": 88000, "currency": "USD", "regularMarketTime": 1766361600},
                                      "timestamp": [1, 2], "indicators": {"quote": [{"close": [88000, 90000]}]}}]}}
    async def secret(db, name):
        return ""
    monkeypatch.setattr(M, "_get", get)
    monkeypatch.setattr(M, "_secret", secret)
    c = asyncio.run(M.chart(None, "btc", "5y"))
    assert c["kilde"] == "Yahoo Finance" and len(c["punkter"]) == 2 and not any("coingecko" in u for u in kald) and "BTC-USD" in kald[0]
    kald.clear()
    assert asyncio.run(M.chart(None, "eth", "1mo"))["kilde"] == "Yahoo Finance" and "coingecko" in kald[0] and "ETH-USD" in kald[1]
    q = asyncio.run(M.quotes(None, ["btc"]))["kurser"][0]
    assert q["kurs"] == 90000 and q["key"] == "bitcoin" and q["type"] == "krypto" and q["valuta"] == "USD"
    assert M.stooq_currency(M.resolve("NVDA")) == "USD" and M.stooq_currency(M.resolve("SAP.DE")) == "EUR" and M.stooq_currency(M.resolve("VOD.L")) == "?"
