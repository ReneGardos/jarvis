"""STEP-eksporten indlæst af OpenCascade (samme kerne som FreeCAD; Fusion/SolidWorks bruger egne, men læser samme AP214).

Kører i CI (pip install cadquery-ocp). Kør: python lite/tests/step_occ.py
"""
import pathlib, subprocess, sys, tempfile

from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_VERTEX
from OCP.BRep import BRep_Tool
from OCP.TopoDS import TopoDS

# navnene skiftede mellem OCP-versioner (Vertex_s → Vertex)
AS_VERTEX = getattr(TopoDS, "Vertex_s", None) or getattr(TopoDS, "Vertex")
PNT = getattr(BRep_Tool, "Pnt_s", None) or getattr(BRep_Tool, "Pnt")
from OCP.TopExp import TopExp_Explorer

LITE = pathlib.Path(__file__).resolve().parent.parent
js = ("import('./cad.js').then(({toSTEP, demoHouse, stepSolids}) => { const m = demoHouse(); const b = stepSolids(m);"
      " const P = b.flatMap((x) => x.pts), ext = (i) => Math.max(...P.map((p) => p[i])) - Math.min(...P.map((p) => p[i]));"
      " process.stdout.write(JSON.stringify({step: toSTEP(m, {name: 'Testhus'}), faces: b.reduce((a, x) => a + x.faces.length, 0),"
      " size: [ext(0), ext(1), ext(2)], solids: b.length, volume: b.reduce((a, x) => a + x.volume, 0)}))})")
out = subprocess.run(["node", "--input-type=module", "-e", js], cwd=LITE, capture_output=True, text=True, check=True).stdout
import json
data = json.loads(out)
with tempfile.TemporaryDirectory() as d:
    f = pathlib.Path(d) / "hus.step"
    f.write_text(data["step"])
    r = STEPControl_Reader()
    assert r.ReadFile(str(f)) == IFSelect_RetDone, "OpenCascade kunne ikke læse filen"
    assert r.TransferRoots() >= 1, "ingen rødder overført"
    shape = r.OneShape()
    n, ex = 0, TopExp_Explorer(shape, TopAbs_FACE)
    while ex.More():
        n += 1; ex.Next()
    pts, vx = [], TopExp_Explorer(shape, TopAbs_VERTEX)          # hjørnepunkternes udstrækning (en Bnd_Box af plane flader er polstret)
    while vx.More():
        p = PNT(AS_VERTEX(vx.Current()))
        pts.append((p.X(), p.Y(), p.Z())); vx.Next()
    x0, y0, z0 = (min(q[i] for q in pts) for i in range(3))
    x1, y1, z1 = (max(q[i] for q in pts) for i in range(3))
    print(f"flader: {n} af {data['faces']} · størrelse {x1 - x0:.0f} × {y1 - y0:.0f} × {z1 - z0:.0f} mm")
    assert n >= data["faces"] * 0.95, (n, data["faces"])
    sx, sy, sz = data["size"]
    assert abs((x1 - x0) - sx) < 1 and abs((y1 - y0) - sy) < 1 and abs((z1 - z0) - sz) < 1, ("mål i millimeter som modellen", data["size"])
    assert abs(sx - 11000) < 1 and abs(sy - 9000) < 1, "huset med udhæng er 11 × 9 m"
    # vægge, gulv og tag er massive legemer: rigtigt antal, gyldige (BRepCheck) og samlet rumfang som modellen
    from OCP.TopAbs import TopAbs_SOLID
    from OCP.BRepCheck import BRepCheck_Analyzer
    from OCP.GProp import GProp_GProps
    from OCP import BRepGProp as _bg
    VOL = getattr(_bg.BRepGProp, "VolumeProperties_s", None) or getattr(_bg.BRepGProp, "VolumeProperties")
    AS_SOLID = getattr(TopoDS, "Solid_s", None) or getattr(TopoDS, "Solid")
    ns, vol, sx = 0, 0.0, TopExp_Explorer(shape, TopAbs_SOLID)
    while sx.More():
        so = AS_SOLID(sx.Current())
        assert BRepCheck_Analyzer(so).IsValid(), f"legeme nr. {ns + 1} er ugyldigt"
        gp = GProp_GProps(); VOL(so, gp); vol += abs(gp.Mass())
        ns += 1; sx.Next()
    print(f"legemer: {ns} af {data['solids']} · rumfang {vol / 1e9:.3f} m³ (model {data['volume'] / 1e9:.3f} m³)")
    assert ns == data["solids"], (ns, data["solids"])
    assert abs(vol - data["volume"]) / data["volume"] < 1e-3, (vol, data["volume"])
print("OK step")
