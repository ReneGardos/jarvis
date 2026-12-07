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
