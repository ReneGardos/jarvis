"""Naboernes salgspriser: rene funktioner (ingen net)."""
from datetime import date

from app.services import salgsdata as SD


def test_circle_wkt_lukket_polygon():
    w = SD.circle_wkt(575000, 6223000, 100, 8)
    assert w.startswith("POLYGON((") and w.count(",") == 8
    first = w[9:].split(",")[0].strip(); last = w[:-2].split(",")[-1].strip()
    assert first == last


def test_parse_sales_filtrerer_og_tager_nyeste():
    sk = [
        {"bestemtFastEjendomBFENr": 1, "handelsoplysningerLokalId": "a", "overtagelsesdato": "2026-03-01"},
        {"bestemtFastEjendomBFENr": 1, "handelsoplysningerLokalId": "b", "overtagelsesdato": "2024-06-01"},
        {"bestemtFastEjendomBFENr": 2, "handelsoplysningerLokalId": "c"},
        {"bestemtFastEjendomBFENr": 3, "handelsoplysningerLokalId": "d"},
        {"bestemtFastEjendomBFENr": 4, "handelsoplysningerLokalId": "e"},
    ]
    ho = [
        {"id_lokalId": "a", "samletKoebesum": 2450000, "koebsaftaleDato": "2026-02-10"},
        {"id_lokalId": "b", "samletKoebesum": 2100000, "koebsaftaleDato": "2024-05-01"},
        {"id_lokalId": "c", "samletKoebesum": 150000, "koebsaftaleDato": "2025-01-01"},     # familiehandel
        {"id_lokalId": "d", "samletKoebesum": 1900000, "koebsaftaleDato": "2019-01-01"},    # for gammel
        {"id_lokalId": "e", "kontantKoebesum": "1950000.00", "samletKoebesum": 2000000, "koebsaftaleDato": "2025-09-01"},
    ]
    r = SD.parse_sales(sk, ho, 3, today=date(2026, 12, 6))
    assert [x["bfe"] for x in r] == [1, 4]
    assert r[0]["pris"] == 2450000 and r[1]["pris"] == 1950000


def test_with_area_median_og_afvigere():
    sales = [{"bfe": i, "pris": p, "dato": "2026-01-01"} for i, p in [(1, 2400000), (2, 2100000), (3, 1950000), (4, 9000000), (5, 2000000)]]
    areas = {1: {"m2": 130}, 2: {"m2": 118}, 3: {"m2": 110}, 4: {"m2": 120}}
    r = SD.with_area(sales, areas)
    assert r["antal"] == 3                         # 9 mio. fjernes, bfe 5 har intet areal
    assert r["median_kr_m2"] == round(2100000 / 118)
    assert SD.with_area([], {})["antal"] == 0


def test_setup_tekst_naevner_hvad_der_mangler():
    assert "MitID Erhverv" in SD.SETUP_TEXT and "Konto" in SD.SETUP_TEXT
