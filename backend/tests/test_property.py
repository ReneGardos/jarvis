"""Boliganalyse: fortolkning af rigtige svar fra Danmarks Statistik (Finans Danmark) og Plandata. Ingen netværk."""
from app.services import property as P

BM010 = """EJKAT20;OMR20;PRIS20;TID;INDHOLD
Parcel-/rækkehus;Odense;Realiseret handelspris;2025K2;17898
Parcel-/rækkehus;Odense;Realiseret handelspris;2025K3;19598
Parcel-/rækkehus;Odense;Realiseret handelspris;2025K4;18873
Parcel-/rækkehus;Odense;Realiseret handelspris;2026K1;19814
Parcel-/rækkehus;Odense;Realiseret handelspris;2026K2;21029
Parcel-/rækkehus;Odense;Første udbudspris;2025K2;19084
Parcel-/rækkehus;Odense;Første udbudspris;2025K3;20587
Parcel-/rækkehus;Odense;Første udbudspris;2025K4;19928
Parcel-/rækkehus;Odense;Første udbudspris;2026K1;20999
Parcel-/rækkehus;Odense;Første udbudspris;2026K2;22008
Parcel-/rækkehus;Frederiksberg;Realiseret handelspris;2025K2;95234
Parcel-/rækkehus;Frederiksberg;Realiseret handelspris;2025K3;83673
Parcel-/rækkehus;Frederiksberg;Realiseret handelspris;2025K4;85932
Parcel-/rækkehus;Frederiksberg;Realiseret handelspris;2026K1;87689
Parcel-/rækkehus;Frederiksberg;Realiseret handelspris;2026K2;..
Parcel-/rækkehus;Frederiksberg;Første udbudspris;2025K2;103409
Parcel-/rækkehus;Frederiksberg;Første udbudspris;2025K3;88174
Parcel-/rækkehus;Frederiksberg;Første udbudspris;2025K4;90467
Parcel-/rækkehus;Frederiksberg;Første udbudspris;2026K1;93553
Parcel-/rækkehus;Frederiksberg;Første udbudspris;2026K2;..
"""
BM020 = """BEV20;EJKAT20;OMR20;TID;INDHOLD
Solgte boliger;Parcel-/rækkehus;Odense;2025K2;455
Solgte boliger;Parcel-/rækkehus;Odense;2025K3;401
Solgte boliger;Parcel-/rækkehus;Odense;2025K4;373
Solgte boliger;Parcel-/rækkehus;Odense;2026K1;362
Solgte boliger;Parcel-/rækkehus;Odense;2026K2;410
Solgte boliger;Parcel-/rækkehus;Frederiksberg;2026K1;7
Boliger til salg, ultimo;Parcel-/rækkehus;Odense;2025K2;747
Boliger til salg, ultimo;Parcel-/rækkehus;Odense;2026K2;544
Boliger til salg, ultimo;Parcel-/rækkehus;Frederiksberg;2026K1;22
"""
BM030 = """EJKAT20;OMR20;TID;INDHOLD
Parcel-/rækkehus;Odense;2025K2;104
Parcel-/rækkehus;Odense;2026K2;92
Parcel-/rækkehus;Frederiksberg;2026K1;154
Parcel-/rækkehus;Frederiksberg;2026K2;0
"""


def test_parse_csv_handles_missing():
    rows = P.parse_csv(BM010)
    assert rows[0]["INDHOLD"] == 17898.0
    assert rows[14]["INDHOLD"] is None          # ".." = ingen data


def test_summarize_odense():
    s = P.summarize(P.parse_csv(BM010), P.parse_csv(BM020), P.parse_csv(BM030), "Odense")
    assert s["ok"] and s["kvartal"] == "2026K2" and s["m2_pris"] == 21029 and s["m2_udbud"] == 22008
    assert s["aendring_1aar_pct"] == round((21029 / 17898 - 1) * 100, 1)   # 17,5 %
    assert 3 < s["afslag_pct"] < 6
    assert s["salgstid_dage"] == 92
    assert s["solgt_seneste_aar"] == 401 + 373 + 362 + 410
    assert s["til_salg"] == 544
    assert s["historik"][-1] == {"kvartal": "2026K2", "m2": 21029}


def test_summarize_uses_last_quarter_with_data():
    s = P.summarize(P.parse_csv(BM010), P.parse_csv(BM020), P.parse_csv(BM030), "Frederiksberg")
    assert s["kvartal"] == "2026K1" and s["m2_pris"] == 87689
    assert s["salgstid_dage"] == 154                  # 0 dage i 2026K2 ignoreres
    assert P.summarize([], [], [], "Ingen")["ok"] is False


def test_score_prefers_cheap_rising_fast():
    stats = [
        {"omraade": "A", "ok": True, "m2_pris": 15000, "aendring_1aar_pct": 8, "salgstid_dage": 80, "afslag_pct": 2, "omsaetningshastighed": 0.8},
        {"omraade": "B", "ok": True, "m2_pris": 30000, "aendring_1aar_pct": -3, "salgstid_dage": 220, "afslag_pct": 8, "omsaetningshastighed": 0.2},
        {"omraade": "C", "ok": True, "m2_pris": 20000, "aendring_1aar_pct": 2, "salgstid_dage": 130, "afslag_pct": 4, "omsaetningshastighed": 0.5},
        {"omraade": "D", "ok": False},
    ]
    r = P.score_areas(stats)
    assert [x["omraade"] for x in r] == ["A", "C", "B"]
    assert "salgstid 80 dage" in r[0]["hvorfor"]


def test_parse_areas_levels():
    info = {"variables": [{"id": "OMR20", "values": [
        {"id": "00", "text": "Hele landet"}, {"id": "084", "text": "Region Hovedstaden"}, {"id": "01", "text": "Landsdel København by"},
        {"id": "101", "text": "København"}, {"id": "085", "text": "Region Sjælland"}, {"id": "350", "text": "Lejre"}]}]}
    a = P.parse_areas(info)
    assert [x["niveau"] for x in a] == ["land", "region", "landsdel", "kommune", "region", "kommune"]
    assert a[3]["region"] == "Region Hovedstaden" and a[5]["region"] == "Region Sjælland"
    assert P.find_area(a, "lejre kommune")["id"] == "350"
    assert P.find_area(a, "101")["navn"] == "København"


def test_utm32_known_points():
    x, y = P.wgs84_to_utm32(55.6761, 12.5683)          # København
    assert 724000 < x < 725000 and 6175000 < y < 6176500
    x, y = P.wgs84_to_utm32(56.0, 9.0)                  # centralmeridianen → x = 500.000
    assert abs(x - 500000) < 0.01


def test_parse_plan_and_build_right():
    lp = {"features": [{"properties": {"lp_plannavn": "Boligområde ved Hjallese", "lp_plannr": "8-123", "delnr": "A", "bebygpct": 25,
                                         "maxetager": 1.5, "maxbygnhjd": 8.5, "mingrund": 700, "anvendelsegenerel": "Boligområde",
                                         "doklink": "https://dokument.plandata.dk/x.pdf"}}]}
    kp = {"features": [{"properties": {"plannavn": "Kløvermosevej", "plannr": "7.R.9", "bebygpct": None, "anvendelsegenerel": "Rekreativt område",
                                         "doklink": "https://dokument.plandata.dk/11_11243563_1751377300148.pdf", "fremtidigzonestatus": "Byzone"}}]}
    p = P.parse_plan(lp, kp)
    assert p["lokalplan"]["nr"] == "8-123" and p["bebygpct"] == 25 and p["maxetager"] == 1.5 and p["mingrund"] == 700
    r = P.build_right(p, grund_m2=800, eksisterende_m2=140)
    assert r["kilde"] == "lokalplan" and r["maks_etageareal"] == 200 and r["rest_m2"] == 60
    # Ingen lokalplan → BR18's 30 %
    r2 = P.build_right(P.parse_plan({"features": []}, kp), grund_m2=800, eksisterende_m2=140)
    assert r2["kilde"] == "BR18-standard" and r2["bebygpct"] == 30 and r2["rest_m2"] == 100


def test_parse_geocoders():
    n = P.parse_nominatim([{"lat": "55.3784", "lon": "10.3653", "display_name": "Hjallesevej 100, 5230 Odense M",
                            "address": {"postcode": "5230", "city": "Odense", "municipality": "Odense Kommune"}}])
    assert n["postnr"] == "5230" and n["kommune"] == "Odense" and abs(n["lat"] - 55.3784) < 1e-6
    ph = P.parse_photon({"features": [{"geometry": {"coordinates": [10.3653, 55.3784]},
                                       "properties": {"street": "Hjallesevej", "housenumber": "100", "postcode": "5230", "city": "Odense", "county": "Odense Kommune"}}]})
    assert ph["adresse"] == "Hjallesevej 100, 5230 Odense" and ph["lon"] == 10.3653
    assert P.parse_nominatim([]) is None and P.parse_photon({}) is None



# ---------------- Endpoints (kræver login; datakilderne er erstattet med faste svar) ----------------
from test_tenant_api import client, run, users  # noqa: E402,F401


def test_bolig_endpoints(users, monkeypatch):  # noqa: F811
    _, a, _ = users

    async def fake_market(omraade, kategori="hus"):
        if omraade == "x":
            raise ValueError("Kender ikke området 'x'")
        return {"omraade": "Odense", "ok": True, "m2_pris": 21029}

    async def fake_lookup(adresse, grund=None, areal=None, kategori="hus"):
        return {"adresse": {"adresse": adresse}, "byggeret": P.build_right({}, grund, areal)}

    async def broken(*a, **k):
        raise RuntimeError("timeout")

    monkeypatch.setattr(P, "market", fake_market)
    monkeypatch.setattr(P, "lookup", fake_lookup)
    monkeypatch.setattr(P, "screen", broken)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/property/market", params={"omraade": "Odense"})).status_code == 401
            r = await c.get("/api/property/market", params={"omraade": "Odense"}, headers=a)
            assert r.status_code == 200 and r.json()["m2_pris"] == 21029
            assert (await c.get("/api/property/market", params={"omraade": "x"}, headers=a)).status_code == 400
            r = await c.get("/api/property/lookup", params={"adresse": "Hjallesevej 100, Odense", "grund": 800, "areal": 140}, headers=a)
            assert r.status_code == 200 and r.json()["byggeret"]["rest_m2"] == 100
            assert (await c.get("/api/property/screen", headers=a)).status_code == 502
    run(scenario())
