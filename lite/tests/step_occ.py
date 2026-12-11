"""STEP-eksporten indlæst af OpenCascade (samme kerne som FreeCAD; Fusion/SolidWorks bruger egne, men læser samme AP214).

Kører i CI (pip install cadquery-ocp). Kør: python lite/tests/step_occ.py
"""
import pathlib, subprocess, sys, tempfile

from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE
from OCP.TopExp import TopExp_Explorer
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib

LITE = pathlib.Path(__file__).resolve().parent.parent
js = ("import('./cad.js').then(({toSTEP, demoHouse, mesh3d}) => { const m = demoHouse();"
      " process.stdout.write(JSON.stringify({step: toSTEP(m, {name: 'Testhus'}), faces: mesh3d(m).faces.length}))})")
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
    box = Bnd_Box()
    BRepBndLib.Add_s(shape, box)
    lo, hi = box.CornerMin(), box.CornerMax()
    x0, y0, z0, x1, y1, z1 = lo.X(), lo.Y(), lo.Z(), hi.X(), hi.Y(), hi.Z()
    print(f"flader: {n} af {data['faces']} · størrelse {x1 - x0:.0f} × {y1 - y0:.0f} × {z1 - z0:.0f} mm")
    assert n >= data["faces"] * 0.95, (n, data["faces"])
    assert 3000 < (x1 - x0) < 50000 and 2000 < (z1 - z0) < 15000, "mål i millimeter"
print("OK step")
