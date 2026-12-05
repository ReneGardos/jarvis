"""Boligdata: parserne tåler de rigtige svarformater, og markedsstatistikken regnes rigtigt – uden netværk."""
from datetime import date

from app.services import property as P


def test_address_search_and_husnummer():
    hits = P.parse_address_search({"fund": [
        {"type": "husnummer", "id": "0a3f507a-1111-2222-3333-444455556666", "titel": "Vestergade 12, 8800 Viborg", "vejnavn": "Vestergade", "husnummer": "12"},
        {"type": "vejnavn", "id": "x", "titel": "Vestergade"}]})
    assert len(hits) == 1 and hits[0]["postnr"] == "8800"
    a = P.parse_husnummer({"husnummer": {"id_lokalid": "abc", "adgangsadressebetegnelse": "Vestergade 12, 8800 Viborg", "vejnavn": "Vestergade",
                                          "husnummertekst": "12", "postnummer": {"postnr": "8800", "navn": "Viborg"},
                                          "navngivenvejkommunedel": {"kommune": "0791"}, "adgangspunkt": {"koordinater": {"x": 528000.5, "y": 6255000.2}}}})
    assert a["postnr"] == "8800" and a["kommunekode"] == "0791" and a["x"] == 528000.5


def test_utm_to_wgs84_viborg():
    lat, lon = P.utm32_to_wgs84(528000, 6255000)
    assert 56.43 < lat < 56.46 and 9.44 < lon < 9.47


def test_plan_features_pick_most_specific():
    ramme = P.parse_plan_features({"features": [{"properties": {"plannavn": "Boligområde", "planNr": "1.B.2", "BEBYGPCT": 30, "maxetager": 2}}]}, "kommuneplanramme")
    lp = P.parse_plan_features({"features": [{"properties": {"plannavn": "Lokalplan 123", "bebygpct": "25", "maxbygnhjd": 8.5, "doklink": "https://dokument.plandata.dk/x.pdf"}}]}, "lokalplan")
    assert ramme[0]["bebyggelsesprocent"] == 30 and ramme[0]["max_etager"] == 2
    assert lp[0]["bebyggelsesprocent"] == 25 and lp[0]["max_hoejde_m"] == 8.5 and lp[0]["dokument"].endswith(".pdf")


def test_boligsiden_cases_and_sales():
    cases = P.parse_boligsiden_cases({"cases": [
        {"caseID": "c1", "address": {"roadName": "Skovvej", "houseNumber": "4", "zipCode": 8800, "cityName": "Viborg"}, "priceCash": 2495000,
         "housingArea": 140, "lotArea": 1100, "numberOfRooms": 5, "yearBuilt": 1974, "timeOnMarket": {"current": {"days": 210}},
         "coordinates": {"lat": 56.45, "lon": 9.4}, "slugAddress": "skovvej-4-8800-viborg"},
        {"caseID": "c2", "address": {"roadName": "Uden pris"}}]})
    assert len(cases) == 1
    c = cases[0]
    assert c["adresse"] == "Skovvej 4, 8800 Viborg" and c["kvm_pris"] == 17821 and c["dage_til_salg"] == 210 and c["grundareal"] == 1100
    sales = P.parse_boligsiden_sales({"addresses": [
        {"roadName": "Skovvej", "houseNumber": "6", "zipCode": 8800, "cityName": "Viborg", "livingArea": 120,
         "registrations": [{"amount": 1800000, "date": "2019-03-01", "type": "normal"}, {"amount": 2400000, "date": "2026-05-02T00:00:00Z", "type": "normal"}]}]})
    assert sales[0]["pris"] == 2400000 and sales[0]["dato"] == "2026-05-02" and sales[0]["kvm_pris"] == 20000


def test_market_stats_median_and_trend():
    today = date(2026, 12, 1)
    s = [{"kvm_pris": v, "dato": d, "handelstype": "fri handel"} for v, d in [
        (20000, "2026-10-01"), (22000, "2026-08-01"), (21000, "2026-03-01"), (19000, "2026-02-01"),
        (18000, "2025-10-01"), (17000, "2025-08-01"), (18500, "2025-03-01"), (1000, "2026-01-01")]]
    m = P.market_stats(s, today=today)
    assert m["antal"] == 7                       # urealistisk m²-pris frasorteret
    assert m["median_kvm_pris"] == 19000
    assert m["udvikling_pct_12m"] > 0
