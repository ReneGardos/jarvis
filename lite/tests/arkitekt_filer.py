"""Arkitektens filer læst af uafhængige programmer: IfcOpenShell (IFC-skema og geometri), ezdxf (DXF), openpyxl (Excel) og pypdf (PDF).

Kører i CI (pip install ifcopenshell ezdxf openpyxl pypdf). Kør: python lite/tests/arkitekt_filer.py
Programmer, der ikke er installeret, springes over lokalt – i CI (CI=true) er det en fejl.
"""
import importlib.util, json, os, pathlib, subprocess, sys, tempfile

LITE = pathlib.Path(__file__).resolve().parent.parent
JS = r"""
const [O, B, C, X, S, P, U, K, F] = await Promise.all(['arkitekt-ord', 'bim', 'cad', 'xlsx', 'tegningssaet', 'cad-plan', 'cad-ops', 'konstruktion', 'cad-build'].map((f) => import(process.cwd() + '/' + f + '.js')));
const fs = await import('node:fs'), ud = process.argv[1], ét = O.husFraTekst('Tegn et hus på 150 m² med tre værelser og to bade').m, to = U.applyOps(ét, [{ op: 'etager', antal: 2 }, { op: 'indret' }, { op: 'tag', type: 'valmtag', haeldning: 30 }]).m, gar = O.husFraTekst('Tegn et skandinavisk hus på 160 m² med tre værelser og garage').m, til = O.udfoer(ét, [{ op: 'tilbyg', side: 'S', m2: 20 }]).m, info = {};
for (const [n, m] of Object.entries({ et_plan: ét, to_etager: to, garage: gar, tilbygning: til, demo: C.demoHouse() })) {
  fs.writeFileSync(`${ud}/${n}.ifc`, B.toBIM(m)); fs.writeFileSync(`${ud}/${n}.dxf`, C.toDXF(m)); fs.writeFileSync(`${ud}/${n}.xlsx`, await X.projectXlsx(m)); const s = await S.setPdf(m); fs.writeFileSync(`${ud}/${n}.pdf`, s.pdf);
  const ext = m.walls.filter((w) => w.type !== 'int'), b = C.bounds(m); info[n] = { w: b.w, d: b.d, etager: m.floors || 1, rum: P.detectRooms(m).length, ark: s.ark.length, vinduer: C.estimate(m).windows, ext: ext.length, kip: Math.max(...C.stepSolids(C.stacked(m)).flatMap((q) => q.pts.map((p) => p[2]))) };
}
process.stdout.write(JSON.stringify(info));
"""


def har(m):
    if importlib.util.find_spec(m): return True
    if os.environ.get("CI"): sys.exit(f"{m} mangler i CI")
    print("springer over:", m); return False


with tempfile.TemporaryDirectory() as d:
    r = subprocess.run(["node", "--input-type=module", "-e", JS, d], cwd=LITE, capture_output=True, text=True); assert r.returncode == 0, r.stderr[-2000:]
    info = json.loads(r.stdout); d = pathlib.Path(d); fejl = []
    if har("ifcopenshell"):
        import ifcopenshell, ifcopenshell.geom, ifcopenshell.validate
        import ifcopenshell.util.element as ue
        for n, i in info.items():
            f = ifcopenshell.open(str(d / f"{n}.ifc")); log = ifcopenshell.validate.json_logger(); ifcopenshell.validate.validate(f, log, express_rules=True)
            for s in log.statements[:8]: fejl.append((n, str(s.get("message", s))[:400], str(s.get("instance", ""))[:200]))
            assert len(f.by_type("IfcBuildingStorey")) == i["etager"], n
            assert len(f.by_type("IfcSpace")) >= i["rum"] and len(f.by_type("IfcRoof")) == 1, n
            S = ifcopenshell.geom.settings(); S.set("use-world-coords", True); lo, hi, k = [1e9] * 3, [-1e9] * 3, 0
            for e in f.by_type("IfcElement"):
                if not e.Representation or e.is_a("IfcOpeningElement"): continue
                v = ifcopenshell.geom.create_shape(S, e).geometry.verts; k += 1; assert v, (n, e)
                for a in range(3): lo[a] = min(lo[a], *v[a::3]); hi[a] = max(hi[a], *v[a::3])
            assert abs(hi[2] * 1000 - i["kip"]) < 2, (n, "kip", hi[2], i["kip"]); assert hi[0] - lo[0] >= i["w"] / 1000, n
            w = f.by_type("IfcWall")[0]; assert "Qto_WallBaseQuantities" in ue.get_psets(w), n
            print("IFC", n, f.schema, k, "elementer med geometri, kip", round(hi[2], 3), "m")
        assert not fejl, "\n".join(map(str, fejl))
    if har("ezdxf"):
        import ezdxf
        from ezdxf import bbox
        for n, i in info.items():
            doc = ezdxf.readfile(d / f"{n}.dxf"); a = doc.audit(); assert not a.errors, (n, [e.message for e in a.errors][:5]); e = bbox.extents(doc.modelspace()); assert e.size.x >= i["w"] - 1, n; print("DXF", n, len(doc.modelspace()), "streger")
    if har("openpyxl"):
        import openpyxl
        for n in info: b = openpyxl.load_workbook(d / f"{n}.xlsx"); assert b.sheetnames[:4] == ["Projekt", "Mængder og pris", "Rum", "Vinduer og døre"], b.sheetnames; assert str(b["Mængder og pris"]["F5"].value).startswith("="); print("XLSX", n, len(b.sheetnames), "ark")
    if har("pypdf"):
        from pypdf import PdfReader
        for n, i in info.items():
            p = PdfReader(d / f"{n}.pdf"); assert len(p.pages) == i["ark"]; assert abs(float(p.pages[0].mediabox.width) - 1190.55) < 0.1; t = "".join(x.extract_text() for x in p.pages); assert "ikke til udførelse" in t and "Materialeoversigt" in t; print("PDF", n, len(p.pages), "ark")
print("OK")
