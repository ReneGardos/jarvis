"""Forretningsplan: finansiel model, idé-score og den færdige mappe (ingen net, ingen AI)."""
import io
import zipfile

from app.services import businessplan as BP

PLAN = {
    "navn": "Vinduespolering Pro", "slogan": "Rene vinduer hver måned – helt automatisk", "farve": "#D4AF37",
    "resume": "Abonnement på vinduespolering for villaer i Midtjylland.", "problem": "Folk glemmer at bestille.", "loesning": "Fast abonnement med app.",
    "marked": {"tekst": "Ca. 300.000 villaer i Midtjylland [1].", "tam": 450_000_000, "sam": 90_000_000, "som": 3_000_000},
    "kunder": ["Travle børnefamilier", "Ældre villaejere"],
    "konkurrence": {"tekst": "Mange små firmaer.", "konkurrenter": [{"navn": "Lokal A", "pris": "299 kr", "styrker": "Billig", "svagheder": "Ingen app"}], "differentiering": "Abonnement + app"},
    "forretningsmodel": "199 kr/md pr. husstand", "go_to_market": ["Facebook-annoncer: CAC 300 kr"], "drift": "2 polerere", "organisation": "René + 2",
    "jura": "ApS, moms", "risici": ["Vinter → indendørs pakke"], "swot": {"styrker": ["Brand"], "svagheder": ["Lille"], "muligheder": ["Erhverv"], "trusler": ["Priskrig"]},
    "milepaele": ["Måned 1: 20 kunder"],
    "antagelser": {"model": "abonnement", "pris": 199, "nye_kunder_md": 20, "vaekst_pct_md": 6, "churn_pct_md": 2.5, "vareforbrug_pct": 45, "cac": 300,
                   "marketing_fast_md": 3000, "loen_md": 0, "loen_efter_md": [{"maaned": 6, "beloeb": 32000}], "faste_md": 4000, "startinvestering": 40000, "egenkapital": 60000},
    "idetest": {"problem": {"score": 7, "begrundelse": "Reelt"}, "marked": 8, "betalingsvilje": 6, "konkurrence": 5, "oekonomi": 6, "skalerbarhed": 5, "eksekvering": 8, "risiko": 7},
    "feedback": "Churn om vinteren er den største risiko.", "eksperimenter": [{"test": "Landingsside + 500 kr annoncer", "succeskriterie": "20 tilmeldinger", "pris": "500 kr", "tid": "7 dage"}],
    "pitch": {"problem": ["Glemmer at bestille"], "ask": ["150.000 kr"]}, "_kilder": [{"title": "DST", "url": "https://dst.dk"}],
}


def test_model_regner_kunder_churn_og_skat():
    fm = BP.financial_model({"pris": 100, "nye_kunder_md": 10, "vaekst_pct_md": 0, "churn_pct_md": 10, "vareforbrug_pct": 0, "cac": 0,
                             "marketing_fast_md": 0, "faste_md": 0, "startinvestering": 0, "egenkapital": 0})
    m = fm["maaneder"]
    assert m[0]["kunder"] == 10 and m[1]["kunder"] == 19          # 10*0,9 + 10
    assert m[0]["omsaetning"] == 1000
    assert m[0]["skat"] == round(0.22 * 1000)                       # overskud fra start → skat
    assert fm["resume"]["break_even_maaned"] == 1
    assert fm["resume"]["ltv"] == 1000                              # 100 / 10 %


def test_model_underskud_foerst_skat_foerst_naar_akk_positiv():
    fm = BP.financial_model({"pris": 1000, "nye_kunder_md": 1, "vaekst_pct_md": 0, "churn_pct_md": 0, "vareforbrug_pct": 0, "cac": 0,
                             "marketing_fast_md": 0, "faste_md": 3500, "startinvestering": 0, "egenkapital": 10000})
    m = fm["maaneder"]
    assert m[0]["ebitda"] == -2500 and m[0]["skat"] == 0
    first_tax = next(r for r in m if r["skat"] > 0)
    akk = sum(r["ebitda"] for r in m[: first_tax["maaned"]])
    assert akk > 0 and first_tax["skat"] == round(0.22 * akk)
    assert fm["resume"]["kapitalbehov"] == 0 and fm["resume"]["laveste_likviditet"] == 10000 - 2500 - 1500 - 500


def test_engangs_og_rensning_af_input():
    a = BP.clean_assumptions({"model": "engangssalg", "pris": "2.500", "churn_pct_md": 500, "ukendt": 1})
    assert a["model"] == "engangs" and a["pris"] == 2500 and a["churn_pct_md"] == 60 and "ukendt" not in a
    fm = BP.financial_model({"model": "engangs", "pris": 1000, "nye_kunder_md": 5, "vaekst_pct_md": 0})
    assert fm["maaneder"][3]["omsaetning"] == 5000


def test_scenarier_og_ide_score():
    sc = BP.scenarios(PLAN["antagelser"])
    assert sc["pessimistisk"]["omsaetning_aar3"] < sc["forventet"]["omsaetning_aar3"] < sc["optimistisk"]["omsaetning_aar3"]
    s = BP.idea_score(PLAN["idetest"])
    assert 60 <= s["total"] <= 70 and len(s["svageste"]) == 3
    assert BP.idea_score({})["total"] == 0


def test_mappe_indeholder_word_excel_pptx_og_billeder():
    name, data = BP.build_bundle(PLAN)
    assert name == "Vinduespolering Pro.zip"
    z = zipfile.ZipFile(io.BytesIO(data))
    names = z.namelist()
    for f in ("01 Forretningsplan.docx", "02 Finansiel model.xlsx", "03 Pitch deck.pptx", "billeder/logo-koncept.svg", "billeder/omsaetning.png", "billeder/marked.png", "LÆS MIG.md"):
        assert any(n.endswith(f) for n in names), f
    from docx import Document
    from openpyxl import load_workbook
    from pptx import Presentation
    doc = Document(io.BytesIO(z.read("Vinduespolering Pro/01 Forretningsplan.docx")))
    text = "\n".join(p.text for p in doc.paragraphs)
    assert "Idétest og feedback" in text and "Break-even" in text
    wb = load_workbook(io.BytesIO(z.read("Vinduespolering Pro/02 Finansiel model.xlsx")))
    assert wb["Måned"]["D2"].value.startswith("=") and wb["Antagelser"]["B4"].value == 199
    assert len(Presentation(io.BytesIO(z.read("Vinduespolering Pro/03 Pitch deck.pptx"))).slides) == 12


def test_excel_formler_giver_samme_tal_som_python():
    """Regner Excel-formlerne efter i Python (for de vigtigste kolonner) og sammenligner med modellen."""
    fm = BP.financial_model(PLAN["antagelser"])
    a = fm["antagelser"]
    kunder = 0.0
    for r in fm["maaneder"][:24]:
        nye = min(a["nye_kunder_md"] * (1 + a["vaekst_pct_md"] / 100) ** (r["maaned"] - 1), a["max_nye_kunder_md"])
        kunder = kunder * (1 - a["churn_pct_md"] / 100) + nye
        assert abs(round(kunder * a["pris"]) - r["omsaetning"]) <= 1
        assert r["loen"] == (32000 if r["maaned"] >= 6 else 0)


def test_parse_json_taaler_kodeblok():
    assert BP.parse_json('```json\n{"a": 1}\n```') == {"a": 1}
