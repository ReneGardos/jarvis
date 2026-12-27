"""Health & Performance: evidensvurdering, PubMed-læsning, rapport, kryptering, coach og målinger udefra. Ingen net, ingen database."""
import asyncio
import json
from datetime import date

import pytest

from app.intel.providers import Ctx
from app.sundhed import coach as C
from app.sundhed import evidence as E
from app.sundhed import research as R
from app.sundhed import seal as X

META = "Data from 49 studies with 1863 participants showed that protein significantly increased lean mass (SMD 0.20, 95% CI 0.01 to 0.39)."
RCT = "Thirty-four healthy resistance-trained men were randomly assigned to one of three groups and trained for 8 weeks. There was no significant difference compared with the control group (p = 0.31)."


def art(pmid, title, abstract, types=(), mesh=("Humans",), coi="", date_=("2026", "Dec", "20")):
    return (f"<PubmedArticle><MedlineCitation><PMID>{pmid}</PMID><Article><Journal><Title>J Test</Title><JournalIssue><PubDate><Year>{date_[0]}</Year><Month>{date_[1]}</Month><Day>{date_[2]}</Day></PubDate></JournalIssue></Journal>"
            f"<ArticleTitle>{title}</ArticleTitle><Abstract><AbstractText Label=\"RESULTS\">{abstract}</AbstractText></Abstract><AuthorList><Author><LastName>Hansen</LastName><Initials>A</Initials></Author></AuthorList>"
            f"<PublicationTypeList>{''.join(f'<PublicationType>{t}</PublicationType>' for t in types)}</PublicationTypeList></Article><MeshHeadingList>{''.join(f'<MeshHeading><DescriptorName>{m}</DescriptorName></MeshHeading>' for m in mesh)}</MeshHeadingList>"
            f"<CoiStatement>{coi}</CoiStatement></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType=\"doi\">10.1/{pmid}</ArticleId></ArticleIdList></PubmedData></PubmedArticle>")


XML = "<PubmedArticleSet>" + art(1, "Protein: a meta-analysis", META, ["Meta-Analysis"], coi="The authors declare no competing interests.") + art(2, "Volume in trained men", RCT, ["Randomized Controlled Trial"]) + art(3, "Creatine in mice", "C57 mice were fed creatine for 4 weeks.", [], ["Animals", "Mice"]) + "</PubmedArticleSet>"


def test_vurdering_af_studier():
    m = E.assess({"title": "Protein: a meta-analysis", "abstract": META, "pubtypes": ["Meta-Analysis"], "mesh": ["Humans"], "coi": "The authors declare no conflict of interest."})
    assert (m["design"], m["studier"], m["deltagere"], m["niveau"], m["signifikans"], m["relevans"]) == ("meta", 49, 1863, "staerk", "sikker", "lille")
    assert m["effekt"]["low"] == 0.01 and m["interessekonflikt"].startswith("ingen")
    r = E.assess({"title": "Volume in trained men", "abstract": RCT, "pubtypes": ["Randomized Controlled Trial"], "mesh": ["Humans"]})
    assert (r["deltagere"], r["periode"], r["kontrolgruppe"], r["signifikans"], r["interessekonflikt"]) == (34, "8 uger", True, "ikke sikker", "ikke oplyst i PubMed")
    assert "kun mænd" in r["population"] and r["niveau"] != "staerk"


@pytest.mark.parametrize("title,abstract,types,mesh,want", [
    ("Creatine in mice", "C57 mice were fed.", [], ["Animals", "Mice"], "animal"), ("Leucine in C2C12 myotubes", "Cells were treated.", [], [], "cell"),
    ("Sleep and strength: a cohort", "We followed 900 adults for 5 years.", [], ["Humans"], "observational"), ("Trial of X", "text", ["Retracted Publication", "Meta-Analysis"], [], "retracted"),
    ("Creatine and sleep: study protocol for a randomized trial", "Participants will be randomized.", [], [], "protocol"), ("Position stand: caffeine", "text", ["Review"], ["Humans"], "guideline"), ("Ukendt", "", [], [], "unknown")])
def test_design(title, abstract, types, mesh, want):
    assert E.design(types, title, abstract, mesh) == want


def test_svage_studier_kan_aldrig_blive_staerke():
    for t, types, mesh in (("Creatine in rats: a meta-analysis", ["Meta-Analysis"], ["Animals"]), ("X", ["Retracted Publication", "Meta-Analysis"], []), ("A meta-analysis", ["Meta-Analysis"], [])):
        v = E.assess({"title": t, "abstract": META if mesh or "Retracted" in types[0] else "", "pubtypes": types, "mesh": mesh})
        assert v["niveau"] == "utilstraekkelig", t


def test_effekt_der_krydser_nul_og_maengder_der_ikke_er_effekter():
    assert E.effect("SMD = 0.10 (95% CI -0.05 to 0.25)")["crosses"] is True
    assert E.effect("RR 0.80, 95% CI 0.70 to 0.92")["crosses"] is False
    assert E.effect("20 g protein per day") == {}


class Client:
    def __init__(self):
        self.calls = []

    async def get(self, url, params=None, headers=None, follow_redirects=True):
        self.calls.append((url, params))
        body = {"esearchresult": {"idlist": ["1", "2", "3"]}} if "esearch" in url else XML if "efetch" in url else {"studies": [{"protocolSection": {"identificationModule": {"nctId": "NCT1", "briefTitle": "T"}, "statusModule": {"overallStatus": "RECRUITING", "lastUpdatePostDateStruct": {"date": "2026-12-01"}}}}]}

        class Resp:
            status_code, headers = 200, {}
            text = body if isinstance(body, str) else json.dumps(body)
            content = text.encode()

            def json(self):
                return json.loads(self.text)

            def raise_for_status(self):
                pass
        return Resp()


def test_soegning_rangering_og_rapport():
    c = Client()
    ps = asyncio.run(R.search(Ctx(client=c), R.TOPICS["protein"][1], days=7))
    assert [p["pmid"] for p in ps] == ["1", "2", "3"] and ps[0]["date"] == "2026-12-20" and ps[0]["doi"] == "10.1/1"
    q = c.calls[0][1]
    assert q["reldate"] == 7 and q["datetype"] == "edat" and "meta-analysis[pt]" in q["term"]
    rows = R.rank([R.to_source(p, "protein") for p in ps])
    assert [r["meta"]["pmid"] for r in rows] == ["1", "2", "3"]
    md, src = R.report("Ugens forskning", [("Protein", rows), ("Søvn", [])], pages=[{"navn": "EFSA", "url": "https://efsa.europa.eu", "aendret": True}], today=date(2026, 12, 27))
    assert len(src) == 3 and "Stærk evidens" in md and "Kan ikke overføres til mennesker" in md and "### Søvn" not in md and "ændret siden sidst" in md
    assert asyncio.run(R.trials(Ctx(client=c), "creatine"))[0]["url"].endswith("NCT1")


def test_tom_rapport_siger_det():
    assert "ikke kommet nye studier" in R.report("Uge", [("Protein", [])], today=date(2026, 12, 27))[0]


def test_spoergsmaal_paa_dansk():
    assert R.query_for("Hvad er det nyeste inden for muskelopbygning?")[1] == "Muskelopbygning"
    assert R.query_for("Er der nye studier om restitution og søvn?")[1] in ("Søvn", "Restitution")
    assert "caffeine" in R.query_for("koffein før træning")[0]


def test_ai_saetning_med_opdigtet_tal_kasseres():
    assert R.numbers_ok("49 studier fandt en lille effekt på 0,20.", META)
    assert not R.numbers_ok("Styrken steg 35 %.", META)


def test_xml_bombe_afvises():
    with pytest.raises(ValueError):
        R.parse_efetch('<!DOCTYPE x [<!ENTITY a "b">]><PubmedArticleSet/>')


class Vault:
    def encrypt(self, s):
        return s[::-1]

    def decrypt(self, s):
        if s == "ødelagt":
            raise ValueError
        return s[::-1]


def test_kryptering():
    v, data = Vault(), [{"id": "k:1", "vaegt": 65}]
    s = X.seal("health", data, v)
    assert X.is_sealed(s) and "65" not in json.dumps(s).replace("56", "") and X.unseal("health", s, v) == data
    assert X.seal("bak.health", data, v) != data and X.seal("tasks", data, v) == data
    assert X.unseal("health", data, v) == data              # ældre, ukrypterede data læses stadig
    with pytest.raises(X.SealError):                        # aldrig en tom liste ved forkert nøgle
        X.unseal("health", [{"id": X.MARK, "v": "ødelagt"}], v)


T = date(2026, 12, 27)
P = {"id": "profil", "slags": "profil", "alder": 33, "maal": "byg"}
FLAD = [{"id": f"k:{d}", "slags": "krop", "dato": f"2026-12-{d:02d}", "vaegt": 65.0} for d in (4, 10, 17, 25)]


def test_coach_og_graenser():
    assert [f["key"] for f in C.findings([P, *FLAD], T)] == ["vaegt"]
    for x in ({"saerligt": ["spis"]}, {"saerligt": ["gravid"]}, {"alder": 16}):
        assert C.findings([{**P, **x}, *FLAD], T) == []
    f = C.findings([P, *FLAD], T)
    p = C.pick(f, {}, T, False)
    assert "vægt" not in (p["title"] + p["body"]).lower()    # intet følsomt på låseskærmen
    assert C.pick(f, {"vaegt": "2026-12-24"}, T, True) is None


def test_maalinger_udefra():
    items = [{"id": "s:2026-12-27", "slags": "soevn", "dato": "2026-12-27", "timer": 8}]
    out, saved = C.ingest(items, {"soevn": 25200, "hvilepuls": "54,5", "vaegt": "65,2", "skridt": 9000, "fedt": 200, "ukendt": 1}, T, 1)
    s = next(x for x in out if x["id"] == "s:2026-12-27")
    assert s["timer"] == 8 and s["hvilepuls"] == 54.5 and s["skridt"] == 9000        # brugerens egen søvn vinder
    assert set(saved) == {"hvilepuls", "vaegt", "skridt"}
    out, saved = C.ingest(out, {"skridt": 12000}, T, 2)
    assert next(x for x in out if x["id"] == "s:2026-12-27")["skridt"] == 12000
    assert C.ingest([], {"dato": "2031-01-01", "vaegt": 70}, T, 1) == ([], [])
    assert C.ingest([], {"soevn": 25200}, T, 1)[0][0]["timer"] == 7
