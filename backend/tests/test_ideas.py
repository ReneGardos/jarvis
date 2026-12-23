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
    assert op["score"] == idea["score"] + 6 and "3 positive overskrifter i dag" in op["grunde"] and len(op["nyheder"]) == 2
    ned = I.news_adjust(idea, heads, "Vestas")
    assert ned["score"] == idea["score"] - 3 and "1 negativ overskrift i dag" in ned["advarsler"]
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
