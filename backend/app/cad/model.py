"""CAD på serveren: samme parametriske bygningsmodel som appen (lite/cad.js), så agenterne kan tegne, mens appen er lukket.

Rene funktioner, porteret 1:1 fra lite/cad.js (wallGeom, validateModel, bounds, estimate, SCHEMA). Geometrien (plan, facader,
3D, DXF/IFC/STEP) laves stadig i appen ud fra den samme model, når tegningen åbnes. Mål i millimeter, arealer i m².
Tjek: tests/test_cad.py sammenligner med appens tal for demohuset.
"""
from __future__ import annotations

import json
import math
import re

SCHEMA = "Du laver bygningsmodeller til CAD. Svar KUN med JSON i dette skema (mål i millimeter, akseparallelle vægge):\n{\"wallHeight\":2600,\"walls\":[{\"x1\":0,\"y1\":0,\"x2\":10000,\"y2\":0,\"thickness\":300,\"type\":\"ext\",\"openings\":[{\"pos\":5000,\"width\":1000,\"height\":2100,\"sill\":0,\"type\":\"door\"}]}],\"roof\":{\"type\":\"gable\",\"pitch\":35,\"overhang\":500},\"slab\":true,\"labels\":[{\"x\":2000,\"y\":2500,\"text\":\"Stue\"}]}\nRegler: ydervægge type \"ext\" (tykkelse 300), indervægge \"int\" (108). Åbninger: \"pos\" = afstand i mm fra vægstart til midten, \"sill\" = brystningshøjde (0 for døre, 900 for vinduer). Tag: \"type\" kan være \"gable\" (gavltag), \"hip\" (valmtag), \"mono\" (ensidet/pulttag, fx carport/skur) eller \"flat\" (fladt). Luk ydervæggene i en sammenhængende ring. Placer labels midt i rummene. Brug kun tal uden enheder."


def wall_geom(w: dict) -> dict:
    dx, dy = w["x2"] - w["x1"], w["y2"] - w["y1"]
    ln = math.hypot(dx, dy)
    if ln < 1:
        raise ValueError("Væg har længde 0")
    ux, uy = dx / ln, dy / ln
    return {"len": ln, "ux": ux, "uy": uy, "nx": -uy, "ny": ux, "dx": dx, "dy": dy}


def validate_model(m: dict) -> dict:
    errors, warnings = [], []
    walls = m.get("walls") or []
    if not walls:
        errors.append("Modellen har ingen vægge.")
    for i, w in enumerate(walls):
        try:
            g = wall_geom(w)
            axis = "x" if abs(g["ux"]) > 0.999 else "y" if abs(g["uy"]) > 0.999 else None
            if not axis:
                warnings.append(f"Væg {i + 1} er ikke vandret/lodret – skråvægge understøttes ikke præcist endnu.")
            for o in w.get("openings") or []:
                if o["pos"] - o["width"] / 2 < -1 or o["pos"] + o["width"] / 2 > g["len"] + 1:
                    errors.append(f"Åbning i væg {i + 1} ligger uden for væggen (pos {o['pos']}, bredde {o['width']}, "
                                  f"væglængde {round(g['len'])}).")
                if (o.get("sill") or 0) + o["height"] > m.get("wallHeight", 2600) + 1:
                    warnings.append(f"Åbning i væg {i + 1} er højere end væggen.")
        except (KeyError, TypeError, ValueError) as e:
            errors.append(f"Væg {i + 1}: {e}")
    return {"ok": not errors, "errors": errors, "warnings": warnings}


def bounds(m: dict) -> dict:
    xs = [v for w in m["walls"] for v in (w["x1"], w["x2"])]
    ys = [v for w in m["walls"] for v in (w["y1"], w["y2"])]
    return {"minX": min(xs), "minY": min(ys), "maxX": max(xs), "maxY": max(ys), "w": max(xs) - min(xs), "d": max(ys) - min(ys)}


def _r1(v: float) -> float:
    return math.floor(v * 10 + 0.5) / 10            # som Math.round i JS (halve op)


def estimate(m: dict) -> dict:
    """Deterministisk mængdeberegning – identisk med appens estimate()."""
    H = (m.get("wallHeight") or 2600) / 1000
    ext_len = int_len = ext_open = int_open = win_area = door_area = wall_vol = 0.0
    win_n = door_n = 0
    for w in m.get("walls") or []:
        try:
            g = wall_geom(w)
        except (KeyError, TypeError, ValueError):
            continue
        L, t = g["len"] / 1000, (w.get("thickness") or (300 if w.get("type") == "ext" else 108)) / 1000
        o_area = 0.0
        for o in w.get("openings") or []:
            a = ((o.get("width") or 0) / 1000) * ((o.get("height") or 0) / 1000)
            o_area += a
            if o.get("type") == "door":
                door_n += 1
                door_area += a
            else:
                win_n += 1
                win_area += a
        if w.get("type") == "int":
            int_len += L
            int_open += o_area
        else:
            ext_len += L
            ext_open += o_area
        wall_vol += max(0.0, L * H - o_area) * t
    b = bounds(m)
    fw, fd = b["w"] / 1000, b["d"] / 1000
    foot = fw * fd
    roof = m.get("roof") or {"type": "flat"}
    oh = (roof.get("overhang") if roof.get("overhang") is not None else 400) / 1000
    if roof.get("type") == "flat":
        roof_area = (fw + 2 * oh) * (fd + 2 * oh)
    else:
        pitch = (roof.get("pitch") if roof.get("pitch") is not None else 30) * math.pi / 180
        ridge_x = roof.get("ridgeAxis") == "x" or (not roof.get("ridgeAxis") and b["w"] >= b["d"])
        run = (fd if ridge_x else fw) / 2 + oh
        roof_area = 2 * (run / math.cos(pitch)) * ((fw if ridge_x else fd) + 2 * oh)
    return {"footprintArea": _r1(foot), "perimeter": _r1(ext_len), "wallHeight": H,
            "extWallArea": _r1(ext_len * H - ext_open), "intWallArea": _r1(int_len * H - int_open),
            "roofArea": _r1(roof_area), "slabArea": 0 if m.get("slab") is False else _r1(foot),
            "wallVolume": math.floor(wall_vol * 100 + 0.5) / 100,
            "windows": win_n, "windowArea": _r1(win_area), "doors": door_n, "doorArea": _r1(door_area)}


def parse_json(raw) -> dict | None:
    m = re.search(r"\{[\s\S]*\}", raw or "")
    try:
        v = json.loads(m.group(0)) if m else None
    except ValueError:
        return None
    return v if isinstance(v, dict) else None


ARCH_PROMPT = SCHEMA + ("\n\nDu er bygningskonstruktør. Lav en komplet, realistisk og lukket bygning ud fra beskrivelsen – med rigtige "
                        "mål, døre, vinduer og tag. Returnér KUN modellen som JSON.")
BUDGET_PROMPT = """Du er en erfaren dansk bygningskonstruktør/tømrer. Ud fra disse MÆNGDER laver du et KORT, vejledende byggebudget i DKK (materialer + arbejdstimer) med danske priser (2026).
Returnér KUN JSON: {"items":[{"post":"...","mængde":0,"enhed":"m2|m3|stk|m","enhedspris":0,"beløb":0}],"materialerTotal":0,"timer":0,"timepris":0,"arbejdTotal":0,"total":0,"note":"kort forbehold"}.
Vær konservativ, afrund pænt, og medtag mindst: fundament/slab, ydervægge, tag, vinduer, døre. Priser er vejledende."""


async def build_project(request: str, llm) -> dict:
    """Samme forløb som appens buildProject: arkitektur (AI) → mængder og kvalitetstjek (beregnet) → budget (AI).
    llm(messages, json_mode) -> tekst."""
    model = parse_json(await llm([{"role": "system", "content": ARCH_PROMPT}, {"role": "user", "content": request}], True))
    if not model or not model.get("walls"):
        raise ValueError("Kunne ikke planlægge en bygning ud fra beskrivelsen – angiv mål og bygningstype "
                         "(fx 'garage 6×6 m, saddeltag, port og en dør').")
    model["wallHeight"] = model.get("wallHeight") or 2600
    model.setdefault("slab", True)
    q, v = estimate(model), validate_model(model)
    try:
        budget = parse_json(await llm([{"role": "system", "content": BUDGET_PROMPT},
                                       {"role": "user", "content": json.dumps(q)}], True))
    except Exception:  # noqa: BLE001 – budgettet er vejledende; tegningen er det vigtige
        budget = None
    return {"request": request, "model": model, "quantities": q, "validation": v, "budget": budget}


def project_item(p: dict, item_id: str, created_ms: int) -> dict:
    """Elementet i den synkroniserede samling cadProjects – samme form som appens saveProject()."""
    return {"id": item_id, "request": p["request"], "quantities": p["quantities"], "budget": p.get("budget"),
            "model": p["model"], "createdAt": created_ms, "source": "server"}
