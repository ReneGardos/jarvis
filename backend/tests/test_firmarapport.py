from app.services import firmarapport as F

XBRL = """<?xml version="1.0" encoding="UTF-8"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:fsa="http://xbrl.dcca.dk/fsa" xmlns:xbrldi="http://xbrl.org/2006/xbrldi">
  <xbrli:context id="d2025"><xbrli:entity><xbrli:identifier scheme="x">12345678</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2025-01-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="i2025"><xbrli:entity><xbrli:identifier scheme="x">12345678</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:instant>2025-12-31</xbrli:instant></xbrli:period></xbrli:context>
  <xbrli:context id="d2024"><xbrli:entity><xbrli:identifier scheme="x">12345678</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2024-01-01</xbrli:startDate><xbrli:endDate>2024-12-31</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="seg"><xbrli:entity><xbrli:identifier scheme="x">12345678</xbrli:identifier><xbrli:segment><xbrldi:explicitMember dimension="a">b</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:instant>2025-12-31</xbrli:instant></xbrli:period></xbrli:context>
  <fsa:GrossProfitLoss contextRef="d2025" unitRef="DKK" decimals="0">2400000</fsa:GrossProfitLoss>
  <fsa:GrossProfitLoss contextRef="d2024" unitRef="DKK" decimals="0">2000000</fsa:GrossProfitLoss>
  <fsa:ProfitLoss contextRef="d2025" unitRef="DKK" decimals="0">-150000</fsa:ProfitLoss>
  <fsa:Equity contextRef="i2025" unitRef="DKK" decimals="0">300000</fsa:Equity>
  <fsa:Equity contextRef="seg" unitRef="DKK" decimals="0">999</fsa:Equity>
  <fsa:Assets contextRef="i2025" unitRef="DKK" decimals="0">1500000</fsa:Assets>
  <fsa:AverageNumberOfEmployees contextRef="d2025" unitRef="pure" decimals="0">7</fsa:AverageNumberOfEmployees>
</xbrli:xbrl>"""


def test_query_kraever_cvr():
    q = F.build_query("12 34 56 78")
    assert q["query"]["bool"]["must"][0] == {"term": {"cvrNummer": 12345678}}
    try:
        F.build_query("123")
        assert False
    except ValueError:
        pass


def test_hits_til_regnskaber_nyeste_foerst_og_uden_dubletter():
    j = {"hits": {"hits": [
        {"_source": {"regnskab": {"regnskabsperiode": {"startDato": "2025-01-01", "slutDato": "2025-12-31"}}, "offentliggoerelsesTidspunkt": "2026-05-01T10:00:00",
                     "dokumenter": [{"dokumentUrl": "http://x/2025.pdf", "dokumentMimeType": "application/pdf"}, {"dokumentUrl": "http://x/2025.xml", "dokumentMimeType": "application/xml", "dokumentType": "AARSRAPPORT"}]}},
        {"_source": {"regnskab": {"regnskabsperiode": {"slutDato": "2025-12-31"}}, "dokumenter": [{"dokumentUrl": "http://x/dublet.xml", "dokumentMimeType": "application/xml"}]}},
        {"_source": {"regnskab": {"regnskabsperiode": {"slutDato": "2024-12-31"}}, "dokumenter": [{"dokumentUrl": "http://x/2024.xml", "dokumentMimeType": "application/xml"}]}},
        {"_source": {"regnskab": {}, "dokumenter": []}},
    ]}}
    r = F.hits_to_reports(j)
    assert [x["slut"] for x in r] == ["2025-12-31", "2024-12-31"]
    assert r[0]["xbrl"] == "http://x/2025.xml" and r[0]["pdf"] == "http://x/2025.pdf"


def test_xbrl_noegletal_kun_for_perioden_og_uden_dimensioner():
    t = F.parse_xbrl(XBRL, "2025-12-31")
    assert t == {"bruttofortjeneste": 2400000.0, "resultat": -150000.0, "egenkapital": 300000.0, "aktiver": 1500000.0, "ansatte": 7.0}
    assert F.parse_xbrl(XBRL, "2024-12-31") == {"bruttofortjeneste": 2000000.0}


def test_analyse_faresignaler_og_plusser():
    years = [{"slut": "2025-12-31", "bruttofortjeneste": 2400000, "resultat": -150000, "egenkapital": 100000, "aktiver": 1500000},
             {"slut": "2024-12-31", "bruttofortjeneste": 2000000, "resultat": -20000, "egenkapital": 250000, "aktiver": 1400000}]
    a = F.analyse(years, today="2026-12-26")
    assert a["solvens"] == 6.7 and a["vaekst"] == 20.0
    assert "Underskud to år i træk" in a["flag"] and any("faldet mere end 30" in f for f in a["flag"]) and any("Lav soliditet" in f for f in a["flag"])
    assert any("Vækst" in p for p in a["plus"])
    god = F.analyse([{"slut": "2025-12-31", "resultat": 500000, "egenkapital": 2000000, "aktiver": 4000000}] * 3, today="2026-06-01")
    assert god["flag"] == [] and "Overskud de seneste tre år" in god["plus"]
    gammel = F.analyse([{"slut": "2022-12-31", "resultat": 1, "egenkapital": 1, "aktiver": 2}], today="2026-12-26")
    assert any("nyere mangler" in f for f in gammel["flag"])
    assert F.analyse([])["flag"] == ["Ingen offentliggjorte regnskabstal fundet"]


def test_xbrl_med_entiteter_afvises():
    bad = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>'
    try:
        F.parse_xbrl(bad, "2025-12-31")
        assert False
    except ValueError:
        pass
