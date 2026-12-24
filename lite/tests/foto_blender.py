"""Den rigtige Blender kører scriptet fra Jarvis og regner alle slags billeder af et indrettet hus.

Kør:  python lite/tests/foto_blender.py <sti til blender> <mappe til billeder>     (kræver node og Pillow)
"""
import os, pathlib, subprocess, sys
from PIL import Image, ImageStat

LITE = pathlib.Path(__file__).resolve().parent.parent
BLENDER, UD = sys.argv[1], pathlib.Path(sys.argv[2]); UD.mkdir(parents=True, exist_ok=True)
JS = r"""
const [O, U, B] = await Promise.all(['arkitekt-ord', 'cad-ops', 'foto-blender'].map((f) => import(process.cwd() + '/' + f + '.js'))), fs = await import('node:fs');
const a = U.applyOps(O.husFraTekst('Tegn et hus på 160 m² med tre værelser, to bade og garage').m, [{ op: 'indret' }]).m, b = O.udfoer(U.applyOps(O.husFraTekst('Tegn et skandinavisk hus på 140 m² med tre værelser').m, [{ op: 'etager', antal: 2 }]).m, []).m;
fs.writeFileSync(process.argv[1] + '/a.py', (await B.fotoScript(a, { navn: 'Ægte prøvehus', billeder: Object.keys(B.BILLEDER) })).py);
fs.writeFileSync(process.argv[1] + '/b.py', (await B.fotoScript(b, { navn: 'To etager', billeder: ['gade', 'luft'], vejr: 'sky' })).py);
"""
subprocess.run(["node", "--input-type=module", "-e", JS, str(UD)], cwd=LITE, check=True)
for n, antal in (("a", 8), ("b", 2)):
    ud = UD / n; env = {**os.environ, "JARVIS_UD": str(ud), "JARVIS_W": "800", "JARVIS_H": "450", "JARVIS_PRIK": os.environ.get("PRIK", "40")}
    r = subprocess.run([BLENDER, "-b", "--factory-startup", "--python-exit-code", "3", "-P", str(UD / f"{n}.py")], env=env, capture_output=True, text=True)
    print("\n".join(l for l in r.stdout.splitlines() if l.startswith("Jarvis:") or "Error" in l)); assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-3000:]
    f = sorted(ud.glob("*.png")); assert len(f) == antal, f
    for p in f:
        im = Image.open(p).convert("RGB"); s = ImageStat.Stat(im); lys = sum(s.mean) / 3; print(p.name, "lys", round(lys), "variation", round(sum(s.stddev) / 3))
        if os.environ.get("VIS"):   # små kopier i loggen
            import base64, io
            b = io.BytesIO(); im.save(b, "JPEG", quality=72); t = base64.b64encode(b.getvalue()).decode()
            for i in range(0, len(t), 400): print("BILLEDE", n, p.stem[:2], t[i:i + 400])
        assert im.size == (800, 450); assert 25 < lys < 235, (p.name, "for mørkt eller for lyst", lys); assert sum(s.stddev) / 3 > 12, (p.name, "næsten ensfarvet")
print("OK")
