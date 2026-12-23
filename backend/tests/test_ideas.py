from app.services import ideas as I


def serie(start, daglig_pct, n=400, hak=0.0):
    xs, v = [], start
    for i in range(n):
        v *= 1 + daglig_pct / 100 + (hak if i % 2 else -hak)
        xs.append(v)
    return xs


def test_stigende_papir_scorer_hoejt_med_grunde_og_faldende_lavt_med_advarsler():
    op = I.score_idea(serie(100, 0.12, hak=0.006))
    ned = I.score_idea(serie(100, -0.15))
    assert op["score"] >= 70 and op["type"] == "Momentum" and any("optrend" in g for g in op["grunde"]) and any("år" in g for g in op["grunde"])
    assert ned["score"] <= 30 and ned["type"] == "Svag" and any("nedtrend" in a for a in ned["advarsler"]) and not ned["grunde"]
    assert I.score_idea([1.0] * 50) is None                       # for lidt historik
    assert 0 <= I.score_idea(serie(100, 3.0, 300))["score"] <= 100


def test_store_udsving_giver_hoej_risiko_og_lavere_score():
    rolig, vild = I.score_idea(serie(100, 0.1)), I.score_idea(serie(100, 0.1, hak=0.04))
    assert rolig["risiko"] == "Lav" and vild["risiko"] == "Høj" and vild["score"] < rolig["score"]
    assert any("Udsving" in a for a in vild["advarsler"])
    assert I.score_idea(serie(100, 0.1, hak=0.04), krypto=True)["score"] > vild["score"]      # krypto tåler flere udsving, før det trækker ned


def test_overskrifter_flytter_scoren_hoejst_seks_point():
    idea = I.score_idea(serie(100, 0.05))
    heads = [{"titel": "Novo stiger efter opjustering", "url": "https://x/1", "sentiment": 1.0}, {"titel": "Novo rekord", "url": "https://x/2", "sentiment": 1.0},
             {"titel": "Novo vækst", "url": "https://x/3", "sentiment": 1.0}, {"titel": "Vestas dykker", "url": "https://x/4", "sentiment": -1.0}]
    op = I.news_adjust(idea, heads, "Novo")
    assert op["score"] == idea["score"] + 6 and "3 positive overskrifter det seneste døgn" in op["grunde"] and len(op["nyheder"]) == 2
    ned = I.news_adjust(idea, heads, "Vestas")
    assert ned["score"] == idea["score"] - 3 and "1 negativ overskrift det seneste døgn" in ned["advarsler"]
    assert I.news_adjust(idea, heads, "Carlsberg") is idea


def test_rangliste_hoejst_en_hoej_risiko_i_top_tre_og_svage_for_sig():
    mk = lambda s, r, n: {"symbol": n, "score": s, "risiko": r, "udsving_pct": 80 if r == "Høj" else 20}  # noqa: E731
    best, svage = I.rank([mk(95, "Høj", "a"), mk(90, "Høj", "b"), mk(85, "Høj", "c"), mk(80, "Lav", "d"), mk(75, "Middel", "e"), mk(50, "Lav", "f"), mk(30, "Lav", "g"), mk(20, "Høj", "h")])
    assert [i["symbol"] for i in best[:3]].count("a") == 1 and sum(1 for i in best[:3] if i["risiko"] == "Høj") == 1
    assert {i["symbol"] for i in best} == {"a", "b", "c", "d", "e"}             # under 55 er ikke et bud
    assert [i["symbol"] for i in svage] == ["h", "g"]


def test_tilbageblik_sammenligner_toppen_med_alle():
    series = {f"op{i}": serie(100, 0.10 + i * 0.01) for i in range(6)} | {f"ned{i}": serie(100, -0.10 - i * 0.01) for i in range(6)}
    t = I.lookback(series, set(), days=63, top=3)
    assert t["antal"] == 12 and t["top_snit_pct"] > t["alle_snit_pct"] > t["bund_snit_pct"] and all(s.startswith("op") for s in t["top"])
    assert I.lookback({"a": serie(100, 0.1)}, set()) is None


def test_score_kan_laeses_del_for_del_og_moenter_hentes_fra_yahoo():
    i = I.score_idea(serie(100, 0.12, hak=0.006))
    assert set(i["dele"]) == {"Momentum 12 mdr.", "Momentum 3 mdr.", "Trend", "Afstand til top", "Overophedet", "Udsving"}
    assert abs(50 + sum(i["dele"].values()) - i["score"]) <= 0.6 and i["dele"]["Trend"] == 8.0 and "afkast_1d" in i
    n = I.news_adjust(i, [{"titel": "Novo rekord", "url": "https://x", "sentiment": 1.0}], "Novo")
    assert n["dele"]["Dagens nyheder"] == 3.0
    from app.services import markets as M
    assert M.yahoo_symbol(M.resolve("btc"), "btc") == "BTC-USD" and M.yahoo_symbol(M.resolve("sol"), "sol") == "SOL-USD" and M.yahoo_symbol(M.resolve("novo"), "novo").endswith(".CO")


def test_efterproevning_maaned_for_maaned():
    series = {f"op{i}": serie(100, 0.10 + i * 0.01, 520, hak=0.004) for i in range(6)} | {f"ned{i}": serie(100, -0.10 - i * 0.01, 520, hak=0.004) for i in range(6)}
    b = I.backtest_monthly(series, set(), top=3)
    assert b["perioder"] == 12 and b["slog_snittet"] == 12 and b["forskel_pct"] > 0 and b["raekke"][0]["maaneder_siden"] == 12 and b["raekke"][-1]["maaneder_siden"] == 1
    assert I.backtest_monthly({"a": serie(100, 0.1)}, set()) is None


def test_risiko_i_beholdning_udsving_vaerste_dag_fald_beta_og_spredning():
    import math
    a = [100 * (1 + 0.02 * math.sin(i / 3)) * (1.0005 ** i) for i in range(300)]
    b = [100 * (1 - 0.02 * math.sin(i / 3)) * (1.0005 ** i) for i in range(300)]          # svinger modsat a
    r = I.risk_stats({"a": a, "b": b}, {"a": 50, "b": 50}, a)
    alene = I.risk_stats({"a": a}, {"a": 100}, a)
    assert r["udsving_pct"] < alene["udsving_pct"] / 5 and r["spredning_gevinst_pct"] > 80          # modsatte udsving udligner hinanden
    assert alene["beta"] == 1.0 and alene["korrelation_sp500"] == 1.0 and alene["stoerste_fald_pct"] < 0 and alene["vaerste_dag_95_pct"] > 0
    assert r["foelges_ad"][0]["korrelation"] < -0.9 and r["modsat"] and r["bidrag"][0]["vaegt_pct"] == 50.0
    assert I.risk_stats({"a": a[:20]}, {"a": 1}) is None and I.risk_stats({"a": a}, {"a": 0}) is None
    assert round(sum(x["andel_af_risiko_pct"] for x in I.risk_stats({"a": a, "b": [v * 1.5 for v in a]}, {"a": 30, "b": 70})["bidrag"])) == 100


def test_temaer_sorterer_overskrifter_uden_ai():
    heads = [{"titel": "Nationalbanken sænker renten", "url": "https://a"}, {"titel": "Fed signals rate cut in March", "url": "https://b"}, {"titel": "Nvidia earnings beat forecasts", "url": "https://c"},
             {"titel": "Bitcoin falder under 90.000", "url": "https://d"}, {"titel": "Vejret bliver gråt", "url": "https://e"}, {"titel": "Inflation stiger", "url": ""}]
    r = I.themes(heads)
    assert r[0]["tema"] == "Renter og inflation" and r[0]["antal"] == 2 and [x["tema"] for x in r[1:]] == ["AI og teknologi", "Krypto"]      # Nvidia tæller kun i det første tema, den passer til
    assert all("Vejret" not in o["titel"] for x in r for o in x["overskrifter"]) and I.themes([]) == []


def test_score_for_en_uge_siden_kan_regnes_paa_samme_serie():
    xs = serie(100, 0.12, hak=0.006)
    nu, foer = I.score_idea(xs), I.score_idea(xs[:-5])
    assert nu and foer and abs(nu["score"] - foer["score"]) <= 15


def test_markedsklima_ud_fra_bredden():
    mk = lambda trend, a3: {"score": 60, "afkast_3m": a3, "dele": {"Trend": trend}}  # noqa: E731
    med = I.regime([mk(8.0, 5)] * 8 + [mk(-10.0, -5)] * 2)
    assert med["navn"] == "Medvind" and med["bredde_pct"] == 80 and med["optrend"] == 8 and med["steget_3m"] == 8
    assert I.regime([mk(-10.0, -5)] * 6 + [mk(8.0, 5)] * 4)["navn"] == "Modvind"
    assert I.regime([mk(8.0, 5)] * 5 + [mk(0.0, 1)] * 2 + [mk(-10.0, -5)] * 3)["navn"] == "Blandet"
    assert I.regime([mk(8.0, 5)] * 3) is None


def test_for_og_imod_fakta_og_oprydning_af_ai_svar():
    idea = I.score_idea(serie(100, 0.12, hak=0.006))
    heads = [{"titel": "Novo hæver forventningerne", "url": "https://a"}, {"titel": "Uden link", "url": ""}]
    f = I.thesis_facts("Novo Nordisk", idea, heads)
    assert "Papir: Novo Nordisk" in f and "[1] Novo hæver" in f and "Scorens dele:" in f and "Trend +8.0" in f
    ren = I.thesis_clean({"kort": "x" * 900, "for": [{"tekst": "Stærk trend", "kilde": 1}, {"tekst": "Opdigtet kilde", "kilde": 7}, "Ren tekst", {"tekst": ""}, {"tekst": "5"}, {"tekst": "6"}],
                          "imod": [{"tekst": "Dyr", "kilde": 2}], "hold_oeje": ["Regnskab", 4]}, heads)
    assert len(ren["kort"]) == 400 and len(ren["for"]) == 3 and ren["for"][0]["kilde"]["url"] == "https://a" and "kilde" not in ren["for"][1] and ren["for"][2]["tekst"] == "Ren tekst"
    assert "kilde" not in ren["imod"][0] and ren["hold_oeje"] == ["Regnskab"]          # overskrift uden link kan ikke være kilde


def test_dage_parres_paa_dato_og_moenter_uden_weekend():
    dag = 86400
    start = 1766361600                                     # mandag 22/12-2025 00:00 UTC
    pts = [[start + i * dag, 100 + i] for i in range(14)]
    d = I.daily(pts, krypto=True)
    assert len(d) == 11 and d[-1] == ("2026-01-04", 113.0) and d[0] == ("2025-12-22", 100.0) and d[5][0] == "2025-12-29"          # weekender er væk, men den seneste dag (søndag) beholdes
    assert len(I.daily(pts)) == 14 and I.daily([[start, 1], [start + 3600, 2]]) == [("2025-12-22", 2.0)]
    a = [(f"d{i:03}", 100.0 + i) for i in range(100)]
    b = [(f"d{i:03}", 50.0 + i) for i in range(100) if i % 10]                                  # b mangler hver tiende dag (helligdage)
    r = I.align({"a": a, "b": b, "kort": a[:5]})
    assert len(r["a"]) == len(r["b"]) == 90 and r["kort"] == [] and r["a"][0] == 101.0 and r["b"][0] == 51.0
    uden = I.align({"a": a[:70], "b": [(f"x{i}", 1.0) for i in range(70)]})                     # intet overlap → hver for sig
    assert len(uden["a"]) == 70 and len(uden["b"]) == 70 and I.align({"a": a[:5]}) == {"a": []}


def test_nyheder_findes_paa_rigtige_navne_og_ikke_paa_delord():
    from app.services import markets as M
    h = lambda *ts: [{"titel": x, "url": "https://x"} for x in ts]  # noqa: E731
    find = lambda s, *ts: [x["titel"] for x in M.about(h(*ts), M.names(M.resolve(s)))]  # noqa: E731
    assert find("COST", "Costs are rising", "Costco beats estimates") == ["Costco beats estimates"]
    assert find("NVDA", "Nvidia's record", "Nvidias rekord", "NVIDIA up") == ["Nvidia's record", "Nvidias rekord", "NVIDIA up"]
    assert find("btc", "Bitcoin falls") and find("V", "Visa beats") and not find("META", "Metal prices", "meta analysis")
    assert find("novo", "Novonesis opjusterer", "Novo-aktien falder", "Novo Nordisks nye pille") == ["Novo-aktien falder", "Novo Nordisks nye pille"]
    assert not find("tryg", "Tryghed for pensionister") and M.names(M.resolve("SAP.DE")) == ["SAP.DE"]


def test_temaer_tager_ikke_delord():
    tema = lambda x: [r["tema"] for r in I.themes([{"titel": x, "url": "https://x"}])]  # noqa: E731
    for x in ("Konkurrenter presser Netto", "CEO told staff to return", "Market turmoil hits Europe", "Dansk vinder af milliardkontrakt"):
        assert tema(x) == [], x
    assert tema("Rentefald på vej") == ["Renter og inflation"] and tema("Fed holds steady") == ["Renter og inflation"] and tema("AI-aktier stiger") == ["AI og teknologi"]
    assert tema("Olieprisen stiger") == ["Energi og råvarer"] and tema("Trump varsler straftold") == ["Handel og politik"] and tema("Danske Bank ansætter") == ["Danske selskaber"]


def test_ai_fakta_har_alle_tal_og_raad_smides_vaek():
    assert "None" not in I.thesis_facts("X", I.score_idea(serie(100, 0.12, hak=0.006)), [])
    r = I.thesis_clean({"kort": "Du bør købe aktien.", "for": ["Køb nu", "Selskabet vil købe egne aktier"], "imod": ["Vi anbefaler at sælge"], "hold_oeje": ["Sælg aktien ved 100", "Regnskab"]}, [])
    assert r == {"kort": "", "for": [{"tekst": "Selskabet vil købe egne aktier"}], "imod": [], "hold_oeje": ["Regnskab"]}


def test_ideas_hele_vejen_dubletter_valuta_og_gamle_nyheder(monkeypatch):
    import asyncio
    import time
    from app.services import markets as M
    async def closes(db, name, rng="2y"):
        if name == "AMD":
            raise RuntimeError("ingen kurser")
        return M.resolve(name), serie(100, 0.1, 520, hak=0.006)
    async def feed(sprog="", limit=10):
        nu = int(time.time())
        return [{"titel": "Nvidia rekord", "url": "https://a", "tid": nu - 60}, {"titel": "Tesla rekord", "url": "https://b", "tid": nu - 5 * 86400}]
    monkeypatch.setattr(I, "_closes", closes)
    monkeypatch.setattr(M, "feed_news", feed)
    I._cache.clear()
    r = asyncio.run(I.ideas(None, ["NOVO-B.CO", "SAP.DE"]))
    I._cache.clear()
    a = {x["symbol"]: x for x in r["alle"]}
    assert r["sprunget_over"] == 1 and "NOVO-B.CO" not in a                          # kun AMD mangler; dubletten tæller ikke som fejl
    assert a["NVDA"]["navn"] == "Nvidia" and a["NVDA"]["valuta"] == "USD" and a["novo"]["valuta"] == "DKK" and a["SAP.DE"]["klasse"] == "andet" and a["SAP.DE"]["valuta"] == ""
    assert a["NVDA"]["dele"]["Dagens nyheder"] == 3.0 and "Dagens nyheder" not in a["TSLA"]["dele"]      # fem dage gammel overskrift flytter ikke scoren


def test_samme_papir_to_gange_laegges_sammen_i_risikoen(monkeypatch):
    import asyncio
    from app.services import markets as M
    async def points(db, name, rng="2y"):
        return M.resolve(name), [(f"d{i:03}", v) for i, v in enumerate(serie(100, 0.1, 250, hak=0.006 if name == "NVDA" else 0.004))]
    monkeypatch.setattr(I, "_points", points)
    r = asyncio.run(I.portfolio_risk(None, [{"sym": "NVDA", "vaerdi": 100}, {"sym": "nvda", "vaerdi": 200}, {"sym": "novo", "vaerdi": 100}]))
    assert {b["symbol"]: b["vaegt_pct"] for b in r["bidrag"]} == {"NVDA": 75.0, "novo": 25.0}


def test_kursbesked_kun_naar_der_er_handlet_i_dag():
    from datetime import datetime, timezone
    from app.services.brief import market_moves
    fre = int(datetime(2026, 12, 18, 16, tzinfo=timezone.utc).timestamp())
    q = [{"key": "tsla", "navn": "Tesla", "type": "aktie", "kurs": 1, "aendring_pct": 5.0, "tid": fre}]
    assert len(market_moves(q, set(), "2026-12-18")) == 1 and market_moves(q, set(), "2026-12-19") == [] and market_moves(q, set(), "2026-12-21") == []


def test_gennemsnitslinjer_foelger_grafens_punkter(monkeypatch):
    import asyncio
    from datetime import datetime, timedelta, timezone
    from app.services import markets as M
    d0 = datetime(2025, 1, 1, tzinfo=timezone.utc)
    dage = [((d0 + timedelta(days=i)).strftime("%Y-%m-%d"), float(i)) for i in range(260)]
    pkt = [[int((d0 + timedelta(days=i, hours=15)).timestamp()), float(i)] for i in (10, 60, 259)]
    r = I.averages_for(pkt, dage)
    assert r["50"] == [None, 35.5, 234.5] and r["200"] == [None, None, 159.5] and I.averages_for(pkt, dage[:20]) is None
    async def graf(db, s, rng="1mo"):
        return {"punkter": pkt}
    async def nede(db, s, rng="2y"):
        raise RuntimeError("nede")
    monkeypatch.setattr(M, "chart", graf)
    monkeypatch.setattr(I, "_points", nede)
    assert asyncio.run(I.chart(None, "NVDA", "1y")) == {"punkter": pkt}          # grafen vises, selv om historikken fejler
