"""Ejendomsmappe: parsere og vurderinger uden netværk."""
from app.services import dossier as D


def test_buildings_decode_codes_and_sort():
    b = D.parse_buildings([
        {"byg021BygningensAnvendelse": "910", "byg041BebyggetAreal": 24},
        {"byg021BygningensAnvendelse": {"kode": "120"}, "byg026Opfoerelsesaar": 1972, "byg039BygningensSamledeBoligAreal": 142, "byg041BebyggetAreal": 142,
         "byg054AntalEtager": 1, "byg032YdervaeggensMateriale": "1", "byg033Tagdaekningsmateriale": "3", "byg056Varmeinstallation": "2", "byg057Opvarmningsmiddel": "3"},
    ])
    assert b[0]["anvendelse"] == "Fritliggende enfamiliehus" and b[0]["ydervaeg"] == "Mursten" and b[0]["braendsel"] == "Olie"
    assert b[0]["asbest"] is True and b[1]["anvendelse"] == "Garage"


def test_polygon_wkt_and_area():
    p = D.parse_wkt_polygon("POLYGON((0 0, 20 0, 20 40, 0 40, 0 0))")
    assert p[0] == [0.0, 0.0] and round(D.polygon_area(p)) == 800
    assert D.parse_wkt_polygon({"type": "Polygon", "coordinates": [[[0, 0], [10, 0], [10, 10], [0, 0]]]})[1] == [10.0, 0.0]
    assert D.parse_wkt_polygon("noget andet") is None


def test_geo_parsers_and_soil():
    assert D.parse_jordart({"features": [{"attributes": {"jordart": "Moræneler"}}]}) == "Moræneler"
    assert D.jordart_vurdering("Moræneler")["niveau"] == "lav" and D.jordart_vurdering("Tørv")["niveau"] == "høj"
    assert D.parse_noise({"features": [{"properties": {"db_low": 55}}, {"properties": {"noise_in": 3}}]}) == 65
    assert D.parse_dkjord({"features": [{"properties": {"Lokalitetsnr": "751-001", "Lokalitetsnavn": "Tidl. tank"}}]})[0]["nr"] == "751-001"


def test_documents_and_summary():
    docs = D.documents({"adresse": "Skovvej 4, 8800 Viborg", "postnr": "8800"}, {"ejerlavskode": "620551", "matrikelnr": "9h"},
                       {"lokalplan": {"nr": "123", "navn": "Skovvej", "link": "https://dokument.plandata.dk/x.pdf"}}, "Viborg")
    titles = [x["titel"] for x in docs]
    assert any("Jordforureningsattest" in t for t in titles) and any("kloak" in t.lower() for t in titles) and docs[0]["url"].endswith(".pdf")
    v = D.summarize({"byggeret": {"rest_m2": 60, "bebygpct": 30, "kilde": "BR18-standard"}, "geo": {"forurening": [{"nr": 1}], "stoej_db": 63},
                     "bygninger": [{"opfoert": 1965, "asbest": False, "braendsel": "Olie"}], "plan": {}, "salg": {"marked": {"median_kvm_pris": 21000, "antal": 30}}})
    txt = " ".join(x["tekst"] for x in v)
    assert "60 m²" in txt and "forurening" in txt and "63 dB" in txt and "olietank" in txt and "21.000" in txt
