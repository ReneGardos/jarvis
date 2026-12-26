"""Engineering Lab: filerne kontrolleret af uafhængige programmer.

  - STEP læses af OpenCascade (kernen i FreeCAD): alle legemer findes, er gyldige (BRepCheck), og rumfang og udstrækning passer med modellen.
  - DXF gennemgås af ezdxf, Excel af openpyxl, PDF af pypdf.
Kører i CI: pip install cadquery-ocp ezdxf openpyxl pypdf.  Kør: python lite/tests/lab_filer.py
"""
import io, json, pathlib, subprocess, sys, tempfile, zipfile

import ezdxf, openpyxl
from OCP import BRepGProp as _bg
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS
from pypdf import PdfReader

VOL = getattr(_bg.BRepGProp, "VolumeProperties_s", None) or getattr(_bg.BRepGProp, "VolumeProperties")
AS_SOLID = getattr(TopoDS, "Solid_s", None) or getattr(TopoDS, "Solid")
LITE = pathlib.Path(__file__).resolve().parent.parent
JS = """
import { writeFileSync } from "node:fs"; import { byg } from "./lab-modeller.js"; import { adskil } from "./lab-skil.js"; import * as P from "./lab-projekt.js"; import * as X from "./lab-eksport.js";
const [,, type, param, ud] = process.argv, p = P.nyt(type, JSON.parse(param)), s = byg(p.type, P.param(p)), A = s.komp.length > 1 ? adskil(s) : null, z = await X.pakke(s, A, p, P.metaAf(p)); writeFileSync(ud, z.zip);
console.log(JSON.stringify({ legemer: s.komp.reduce((a, k) => a + s.dele[k.del].legemer.length, 0), volumen: s.komp.reduce((a, k) => a + s.dele[k.del].volumen, 0), tyngde: [0, 1, 2].map((j) => { let m = 0, t = 0; for (const k of s.komp) for (const l of s.dele[k.del].legemer) { const q = [0, 1, 2].reduce((a, i) => a + k.M[i][j] * l.tyngde[i], k.at[j]); m += l.volumen; t += q * l.volumen; } return t / m; }), navn: s.navn }));
"""
SAGER = [("gearkasse", {}), ("gearkasse", {"P": 10, "i": 5}), ("bjaelke", {"huller": 4}), ("spaer", {}), ("loeftebuk", {}), ("kabinet", {}), ("planetgear", {}), ("planetgear", {"P": 4, "i": 3.5}), ("flange", {}), ("flange", {"DN": 200}), ("konsol", {}), ("udstoedning", {}), ("udstoedning", {"cyl": 6, "Vd": 3000, "L": 5000}), ("skitse", {}), ("skitse", {"maade": "drej", "model": {"former": [{"t": "poly", "P": [[8, 0, 0], [30, 0, 0], [30, 10, 4], [15, 10, 0], [15, 40, 0], [8, 40, 0]]}]}}),
         ("fri", {"model": {"navn": "Bænk", "dele": [{"form": "kasse", "maal": [1200, 300, 40], "at": [0, 0, 400], "mat": "c24", "huller": [{"x": 100, "y": 0, "d": 30}]}, {"form": "roer", "d": 48, "t": 3, "h": 400, "at": [-500, 0, 0], "antal": 2, "trin": [1000, 0, 0]}]}})]

js = LITE / "_lab_filer.mjs"; js.write_text(JS)
try:
    for typ, param in SAGER:
        with tempfile.TemporaryDirectory() as d:
            ud = pathlib.Path(d) / "p.zip"
            r = subprocess.run(["node", str(js), typ, json.dumps(param), str(ud)], cwd=LITE, capture_output=True, text=True); assert r.returncode == 0, r.stderr[-2000:]
            facit = json.loads(r.stdout); z = zipfile.ZipFile(ud); assert z.testzip() is None
            step = next(n for n in z.namelist() if n.endswith(".step") and "eksploderet" not in n); f = pathlib.Path(d) / "m.step"; f.write_bytes(z.read(step))
            R = STEPControl_Reader(); assert R.ReadFile(str(f)) == IFSelect_RetDone, typ; assert R.TransferRoots() >= 1; shape = R.OneShape()
            n, vol, c, daarlig, ex = 0, 0.0, [0.0] * 3, [], TopExp_Explorer(shape, TopAbs_SOLID)
            while ex.More():
                so = AS_SOLID(ex.Current()); gp = GProp_GProps(); VOL(so, gp); m = gp.Mass(); n += 1
                if m <= 0 or not BRepCheck_Analyzer(so).IsValid(): daarlig.append((n, m))
                q = gp.CentreOfMass(); vol += m; c = [c[0] + q.X() * m, c[1] + q.Y() * m, c[2] + q.Z() * m]; ex.Next()
            c = [x / vol for x in c]; print(f"{facit['navn']}: {n} legemer, {vol / 1000:.1f} cm³ (model {facit['volumen'] / 1000:.1f}), tyngdepunkt {[round(x, 2) for x in c]}")
            assert n == facit["legemer"], (n, facit["legemer"]); assert not daarlig, ("ugyldige eller vendte legemer", daarlig[:10])
            assert abs(vol - facit["volumen"]) / facit["volumen"] < 1e-3, "rumfang"; assert all(abs(a - b) < 0.5 for a, b in zip(c, facit["tyngde"])), ("placering", c, facit["tyngde"])
            dxf = [x for x in z.namelist() if x.endswith(".dxf")]; assert dxf
            for x in dxf: doc = ezdxf.read(io.StringIO(z.read(x).decode("ascii"))); a = doc.audit(); assert not a.has_errors, (x, a.errors[:3]); assert len(doc.modelspace()) > 0
            for x in z.namelist():
                if x.endswith(".pdf"): P = PdfReader(io.BytesIO(z.read(x))).pages; assert len(P) >= 1 and P[0].extract_text().strip(), x
                if x.endswith(".xlsx"): wb = openpyxl.load_workbook(io.BytesIO(z.read(x))); assert wb.sheetnames == ["Stykliste", "Beregninger"] and str(wb["Stykliste"]["I4"].value).startswith("=")
            print(f"   {len(dxf)} DXF, PDF og Excel i orden")
finally:
    js.unlink(missing_ok=True)
print("OK lab-filer")
