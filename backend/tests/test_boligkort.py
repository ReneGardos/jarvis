"""Boligkort: geometri og vurdering af boliger (ingen net)."""
import pytest

from app.services import boligkort as K


def test_polygon_og_cirkel():
    sq = [[56.0, 9.0], [56.0, 9.2], [56.2, 9.2], [56.2, 9.0]]
    assert K.point_in_polygon(56.1, 9.1, sq) and not K.point_in_polygon(56.3, 9.1, sq)
    a = K.clean_area({"type": "cirkel", "lat": 56.45, "lon": 9.4, "radius_m": 1000})
    assert K.inside(a, 56.452, 9.401) and not K.inside(a, 56.47, 9.4)
    assert 1100 < K.haversine_m(56.45, 9.4, 56.46, 9.4) < 1120


def test_clean_area_afviser_skrald():
    with pytest.raises(ValueError):
        K.clean_area({"type": "polygon", "punkter": [[56, 9], [56.1, 9]]})
    with pytest.raises(ValueError):
        K.clean_area({"type": "cirkel", "lat": 40, "lon": 2})
    assert K.clean_area({"omraade": "8800 Viborg"})["type"] == "navn"
    assert K.clean_area({"type": "cirkel", "lat": 56.4, "lon": 9.4, "radius_m": 10})["radius_m"] == 200


def test_vurdering_billig_bolig_scorer_hoejt_og_maks_bud_rammer_maalet():
    billig = K.score_listing({"pris": 1_600_000, "boligareal": 130, "energimaerke": "D", "opfoert": 1972, "dage_til_salg": 120}, 20000, rest_m2=50)
    dyr = K.score_listing({"pris": 3_400_000, "boligareal": 130, "energimaerke": "C"}, 20000)
    assert billig["score"] > dyr["score"]
    assert billig["rabat_pct"] > 30 and dyr["rabat_pct"] < 0
    assert billig["tilbyg_m2"] == 0            # tilbygning betaler sig ikke ved 20.000 kr/m² (byggepris 25.000)
    assert any("dage til salg" in w for w in billig["hvorfor"])
    # maks. bud giver ca. målmarginen
    x = {"pris": billig["maks_bud"], "boligareal": 130, "energimaerke": "D", "opfoert": 1972}
    assert 13.5 <= K.score_listing(x, 20000, 50)["margin_pct"] <= 16.5


def test_tilbygning_bruges_kun_naar_den_betaler_sig():
    v = K.score_listing({"pris": 3_000_000, "boligareal": 120}, 32000, rest_m2=60)
    assert v["tilbyg_m2"] == 40 and any("byggeret" in w for w in v["hvorfor"])


def test_mangler_data_og_rangering():
    assert K.score_listing({"pris": 0, "boligareal": 100}, 20000)["score"] is None
    r = K.rank([{"vurdering": {"score": 40}}, {"vurdering": {"score": None}}, {"vurdering": {"score": 80}}])
    assert [x["vurdering"]["score"] for x in r] == [80, 40, None]
    assert K.num("2.495.000 kr") == 2495000 and K.num("1,9") == 1.9


def test_handlingsplanens_renovering_og_standard_bruges_i_scoren():
    base = {"pris": 1_600_000, "boligareal": 130, "energimaerke": "E", "opfoert": 1972}
    grov = K.score_listing(base, 20000)
    plan = K.score_listing({**base, "renovering": 250_000, "standard": 1.06, "reno_mode": "selv"}, 20000)
    assert grov["renovering"] == 130 * 2800 and plan["renovering"] == 250_000
    assert plan["salgspris"] == round(130 * 20000 * 1.06) and plan["standard"] == 1.06
    assert plan["fortjeneste"] > grov["fortjeneste"]
    assert any("handlingsplanen" in w for w in plan["hvorfor"]) and any("antagelse" in w for w in plan["hvorfor"])
    assert K.score_listing({**base, "standard": 9}, 20000)["standard"] == 1.2          # vilde tal klippes
    assert any("ukendt" in w for w in K.score_listing({"pris": 1_600_000, "boligareal": 130}, 20000)["hvorfor"])


def test_koordinater_fra_appen_og_praecise_photon_traef():
    assert K.given_point({"lat": 56.45, "lon": 9.4, "adresse": "X"})["kilde"] == "appen"
    assert K.given_point({"lat": 40, "lon": 2}) is None and K.given_point({}) is None
    f = lambda nr, pn: {"features": [{"properties": {"countrycode": "DK", "street": "Vestergade", "housenumber": nr, "postcode": pn, "city": "Viborg"}, "geometry": {"coordinates": [9.4, 56.45]}}]}
    assert K.photon_exact(f("12", "8800"), "Vestergade 12, 8800 Viborg")["lat"] == 56.45
    assert K.photon_exact(f("14", "8800"), "Vestergade 12, 8800 Viborg") is None      # forkert husnummer
    assert K.photon_exact(f("12", "8000"), "Vestergade 12, 8800 Viborg") is None      # forkert postnummer
    assert K.photon_exact(f("12", "8800"), "Vestergade, Viborg") is None              # uden nummer/postnr → Nominatim


def test_scan_never_waits_for_plandata_or_market_figures(monkeypatch):
    """Plandata og Danmarks Statistik svarer ikke → gennemgangen bliver færdig på få sekunder med BR18-standard og udbudspriser."""
    import asyncio
    import time

    from app.services import boligkort as BK
    from app.services import property as P
    calls = {"plan": 0}

    async def geocode(q):
        return {"lat": 56.17, "lon": 9.55, "adresse": "8600 Silkeborg", "kommune": "Silkeborg", "postnr": "8600"}

    async def haenger(*a, **k):
        calls["plan"] += 1
        await asyncio.sleep(60)

    async def nede(*a, **k):
        raise RuntimeError("All connection attempts failed")
    monkeypatch.setattr(P, "geocode", geocode)
    monkeypatch.setattr(P, "plan_at", haenger)
    monkeypatch.setattr(P, "market", nede)
    monkeypatch.setattr(BK, "PLAN_WAIT", 0.3)
    boliger = [{"adresse": f"Vej {i}, 8600 Silkeborg", "pris": 2_000_000 + i * 10_000, "boligareal": 120, "grund": 800, "kvm_pris": 16000 + i * 50,
                "lat": 56.17, "lon": 9.55} for i in range(60)]
    t0 = time.monotonic()
    r = asyncio.new_event_loop().run_until_complete(BK.scan({"omraade": "8600 Silkeborg", "radius_m": 12000}, boliger))
    assert time.monotonic() - t0 < 5
    assert calls["plan"] == 1                                        # ét prøveopslag – ikke 60
    assert len(r["boliger"]) == 60 and r["m2pris_kilde"] == "udbud" and r["m2pris"] > 0
    assert r["boliger"][0]["vurdering"]["score"] is not None and r["boliger"][0]["byggeret"]["kilde"] == "BR18-standard"
    assert any(f.startswith("lokalplaner: Plandata svarede ikke") for f in r["fejl"]) and any(f.startswith("markedstal") for f in r["fejl"])


def test_quick_search_skips_local_plans_and_score_explains_the_discount_needed(monkeypatch):
    import asyncio

    from app.services import boligkort as BK
    from app.services import property as P
    calls = {"plan": 0}

    async def geocode(q):
        return {"lat": 56.17, "lon": 9.55, "adresse": "8600 Silkeborg", "kommune": "Silkeborg", "postnr": "8600"}

    async def plan(*a, **k):
        calls["plan"] += 1
        return {}

    async def market(*a, **k):
        return {"m2_pris": 18000}
    monkeypatch.setattr(P, "geocode", geocode)
    monkeypatch.setattr(P, "plan_at", plan)
    monkeypatch.setattr(P, "market", market)
    boliger = [{"adresse": "Dyr 1, 8600 Silkeborg", "pris": 3_200_000, "boligareal": 120, "lat": 56.17, "lon": 9.55},
               {"adresse": "Billig 2, 8600 Silkeborg", "pris": 1_300_000, "boligareal": 120, "lat": 56.17, "lon": 9.55}]
    r = asyncio.new_event_loop().run_until_complete(BK.scan({"omraade": "8600 Silkeborg", "radius_m": 12000}, boliger, lokalplaner=False))
    assert calls["plan"] == 0 and r["detalje"] == "hurtig" and not any(f.startswith("lokalplaner") for f in r["fejl"])
    by = {b["adresse"][:3]: b["vurdering"] for b in r["boliger"]}
    assert by["Dyr"]["fortjeneste"] < 0 and by["Dyr"]["afslag_pct"] > 0 and by["Dyr"]["maks_bud"] < 3_200_000
    assert by["Bil"]["fortjeneste"] > 0 and by["Bil"]["afslag_pct"] == 0 and by["Bil"]["handelsomk"] > 0
    r2 = asyncio.new_event_loop().run_until_complete(BK.scan({"omraade": "8600 Silkeborg", "radius_m": 12000}, boliger))
    assert calls["plan"] >= 2 and r2["detalje"] == "detaljeret"

