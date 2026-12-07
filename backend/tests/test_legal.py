"""Jura: parser til Retsinformations LexDania-XML, valg af gældende lov og udvælgelse af paragraffer (uden net)."""
from app.services import legal as L

XML = """<?xml version="1.0" encoding="UTF-8"?>
<Dokument id="x"><Meta><DocumentTitle>Bekendtgørelse af lov om leje</DocumentTitle><DocumentType>LBK nr 927 af 04/09/2019</DocumentType></Meta>
<DokumentIndhold><Kapitel><Explicatus>Kapitel 1</Explicatus><ParagrafGruppe>
<Paragraf localId="1"><Explicatus>§ 1.</Explicatus><Stk><Exitus><Linea><Char>Loven gælder for leje af hus.</Char></Linea></Exitus></Stk></Paragraf>
<Paragraf localId="2"><Explicatus>§ 34.</Explicatus><Stk><Exitus><Linea><Char>Udlejeren kan kræve et depositum på højst 3 måneders leje.</Char></Linea></Exitus></Stk>
<Stk><Explicatus>Stk. 2.</Explicatus><Exitus><Linea><Char>Depositum tilbagebetales ved fraflytning.</Char></Linea></Exitus></Stk></Paragraf>
<Paragraf localId="3"><Explicatus>§ 187.</Explicatus><Stk><Exitus><Linea><Char>Istandsættelse ved fraflytning og depositum skal opgøres inden 2 uger.</Char></Linea></Exitus></Stk></Paragraf>
</ParagrafGruppe></Kapitel></DokumentIndhold></Dokument>"""


def test_parse_lexdania():
    d = L.parse_lexdania(XML)
    assert d["title"] == "Bekendtgørelse af lov om leje" and d["short"].startswith("LBK")
    assert [p["nr"] for p in d["paragraphs"]] == ["§ 1", "§ 34", "§ 187"]
    assert "Stk. 2. Depositum tilbagebetales" in d["paragraphs"][1]["text"]


def test_pick_paragraphs_ord_og_nummer():
    paras = L.parse_lexdania(XML)["paragraphs"]
    top = L.pick_paragraphs(paras, "hvad siger loven om depositum ved fraflytning", 2)
    assert {p["nr"] for p in top} == {"§ 34", "§ 187"}
    assert L.pick_paragraphs(paras, "hvad står der i § 1", 1)[0]["nr"] == "§ 1"


def test_match_laws():
    assert L.match_laws("min udlejer vil beholde mit depositum")[0]["key"] == "lejeloven"
    assert L.match_laws("Jeg er blevet fyret uden varsel")[0]["key"] == "funktionaerloven"
    assert L.match_laws("inkasso har sendt et rykkergebyr")[0]["key"] == "inkassoloven"
    assert L.match_laws("Hvad siger Købeloven om reklamation?")[0]["key"] == "koebeloven"
    assert L.match_laws("hej") == []


def test_pick_current_og_eli():
    docs = [
        {"title": "Lov om ændring af lejeloven", "documentTypeEliCode": "LOVH", "retsinfoLink": "/eli/lta/2025/100", "isHistoryFlag": False, "popularTitle": ""},
        {"title": "Bekendtgørelse af lov om leje", "popularTitle": "Lejeloven", "documentTypeEliCode": "LBK", "retsinfoLink": "/eli/lta/2024/927", "isHistoryFlag": False},
        {"title": "Bekendtgørelse af lov om leje", "popularTitle": "Lejeloven", "documentTypeEliCode": "LBK", "retsinfoLink": "/eli/lta/2022/500", "isHistoryFlag": True},
        {"title": "Pressenævnets kendelse", "documentTypeEliCode": "KEN", "retsinfoLink": "/eli/retsinfo/2026/1", "isHistoryFlag": False},
    ]
    # "Lov om ændring af lejeloven" er nyere og nævner navnet, men er kun ændringerne
    assert L.pick_current(docs, "Lejeloven") == "/eli/lta/2024/927"
    assert L.pick_current([docs[3]], "Lejeloven") is None
    assert L.eli_from_urls(["https://www.retsinformation.dk/eli/lta/2024/927", "https://evil.dk/eli/lta/1/1", "https://www.retsinformation.dk/eli/lta/2024/927#P34"]) == ["/eli/lta/2024/927"]
    assert L.ELI_RE.fullmatch("/eli/lta/2024/927") and not L.ELI_RE.fullmatch("/eli/lta/2024/927/../../x")

