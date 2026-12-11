"""Tegning på serveren: Python-porten giver præcis appens tal (lite/cad.js) og samme forløb som appens buildProject."""
import asyncio
import json

from app.cad import model as C

# Appens demohus og appens egne tal (genereret med lite/cad.js: demoHouse(), estimate(), validateModel())
DEMO = json.loads("{\"units\": \"mm\", \"wallHeight\": 2600, \"walls\": [{\"x1\": 0, \"y1\": 0, \"x2\": 10000, \"y2\": 0, \"thickness\": 300, \"type\": \"ext\", \"openings\": [{\"pos\": 2000, \"width\": 1200, \"height\": 1300, \"sill\": 900, \"type\": \"window\"}, {\"pos\": 5000, \"width\": 1000, \"height\": 2100, \"sill\": 0, \"type\": \"door\"}, {\"pos\": 8000, \"width\": 1200, \"height\": 1300, \"sill\": 900, \"type\": \"window\"}]}, {\"x1\": 10000, \"y1\": 0, \"x2\": 10000, \"y2\": 8000, \"thickness\": 300, \"type\": \"ext\", \"openings\": [{\"pos\": 4000, \"width\": 1500, \"height\": 1300, \"sill\": 900, \"type\": \"window\"}]}, {\"x1\": 10000, \"y1\": 8000, \"x2\": 0, \"y2\": 8000, \"thickness\": 300, \"type\": \"ext\", \"openings\": [{\"pos\": 3000, \"width\": 1200, \"height\": 1300, \"sill\": 900, \"type\": \"window\"}]}, {\"x1\": 0, \"y1\": 8000, \"x2\": 0, \"y2\": 0, \"thickness\": 300, \"type\": \"ext\", \"openings\": []}, {\"x1\": 4000, \"y1\": 0, \"x2\": 4000, \"y2\": 5000, \"thickness\": 108, \"type\": \"int\", \"openings\": [{\"pos\": 3500, \"width\": 900, \"height\": 2100, \"sill\": 0, \"type\": \"door\"}]}, {\"x1\": 4000, \"y1\": 5000, \"x2\": 10000, \"y2\": 5000, \"thickness\": 108, \"type\": \"int\", \"openings\": [{\"pos\": 2500, \"width\": 900, \"height\": 2100, \"sill\": 0, \"type\": \"door\"}]}], \"roof\": {\"type\": \"gable\", \"pitch\": 35, \"overhang\": 500}, \"slab\": true, \"labels\": [{\"x\": 2000, \"y\": 2500, \"text\": \"Stue\"}, {\"x\": 7000, \"y\": 2500, \"text\": \"Vaerelse\"}, {\"x\": 7000, \"y\": 6500, \"text\": \"Koekken\"}, {\"x\": 2000, \"y\": 6500, \"text\": \"Bad\"}]}")
APP_ESTIMATE = {'footprintArea': 80, 'perimeter': 36, 'wallHeight': 2.6, 'extWallArea': 84.9, 'intWallArea': 24.8, 'roofArea': 120.9, 'slabArea': 80, 'wallVolume': 28.14, 'windows': 4, 'windowArea': 6.6, 'doors': 3, 'doorArea': 5.9}


def test_samme_tal_som_appen():
    assert C.estimate(DEMO) == APP_ESTIMATE
    assert C.validate_model(DEMO) == {"ok": True, "errors": [], "warnings": []}
    assert len(C.SCHEMA) == 785 and C.SCHEMA.startswith("Du laver bygningsmodeller til CAD")


def test_fejl_og_advarsler():
    bad = {"wallHeight": 2600, "walls": [{"x1": 0, "y1": 0, "x2": 3000, "y2": 0, "openings": [{"pos": 2900, "width": 1000, "height": 2100}]},
                                        {"x1": 0, "y1": 0, "x2": 2000, "y2": 2000}, {"x1": 5, "y1": 5, "x2": 5, "y2": 5}]}
    v = C.validate_model(bad)
    assert not v["ok"] and any("uden for væggen" in e for e in v["errors"]) and any("længde 0" in e for e in v["errors"])
    assert any("ikke vandret/lodret" in w for w in v["warnings"])
    assert C.validate_model({})["errors"] == ["Modellen har ingen vægge."]
    flat = C.estimate({"walls": [{"x1": 0, "y1": 0, "x2": 6000, "y2": 0, "type": "ext"}, {"x1": 6000, "y1": 0, "x2": 6000, "y2": 4000, "type": "ext"}],
                       "roof": {"type": "flat", "overhang": 0}, "slab": False})
    assert flat["footprintArea"] == 24.0 and flat["roofArea"] == 24.0 and flat["slabArea"] == 0 and flat["perimeter"] == 10.0


def test_forloeb_som_appen():
    calls = []

    async def llm(msgs, js):
        calls.append(msgs[0]["content"][:40])
        if "bygningskonstruktør. Lav en komplet" in msgs[0]["content"]:
            return "Her er modellen: " + json.dumps(DEMO)
        return '{"total": 412000, "note": "vejledende"}'
    p = asyncio.run(C.build_project("Hus 10 x 8 m med saddeltag", llm))
    assert p["quantities"] == APP_ESTIMATE and p["validation"]["ok"] and p["budget"]["total"] == 412000 and len(calls) == 2
    item = C.project_item(p, "srv-1", 5)
    assert item == {"id": "srv-1", "request": "Hus 10 x 8 m med saddeltag", "quantities": APP_ESTIMATE, "budget": p["budget"],
                    "model": p["model"], "createdAt": 5, "source": "server"}

    async def bad(msgs, js):
        return "Det kan jeg ikke"
    try:
        asyncio.run(C.build_project("noget uklart", bad))
        raise AssertionError("skulle fejle")
    except ValueError as e:
        assert "angiv mål" in str(e)

    async def no_budget(msgs, js):
        if "bygningskonstruktør. Lav en komplet" in msgs[0]["content"]:
            return json.dumps(DEMO)
        raise RuntimeError("model nede")
    assert asyncio.run(C.build_project("Hus", no_budget))["budget"] is None          # tegningen klarer sig uden budget
