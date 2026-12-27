# Fotorealistiske billeder af huset fra Jarvis. Kræver Blender 4.2 eller nyere (gratis: blender.org).
#
# Sådan gør du:
#   1. Åbn Blender, vælg fanen "Scripting" øverst, tryk "Open" og vælg denne fil. Tryk på afspil-knappen.
#   2. Vent. Blender svarer ikke imens – det er normalt. Billederne lægges på skrivebordet i mappen "Jarvis billeder".
# Eller fra Terminal på en Mac:
#   /Applications/Blender.app/Contents/MacOS/Blender -b -P "denne fil.py"
#
# Scriptet læser og sender ingenting. Det bygger huset i Blender og gemmer PNG-billeder.
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

S = json.loads(__SCENE__)
V = json.loads(__VALG__)
W, H, PRIK = (int(os.environ.get(k, d)) for k, d in (("JARVIS_W", V["w"]), ("JARVIS_H", V["h"]), ("JARVIS_PRIK", V["prik"])))
UD = os.environ.get("JARVIS_UD") or os.path.join(os.path.expanduser("~"), "Desktop", "Jarvis billeder", V["navn"])
os.makedirs(UD, exist_ok=True)
if bpy.app.version < (4, 2, 0):
    raise RuntimeError("Blender er for gammel (%s). Hent 4.2 eller nyere på blender.org." % bpy.app.version_string)

# Ny, tom scene – den fil, der er åben i Blender, røres ikke på disken
scene = bpy.data.scenes.new("Jarvis")
if bpy.context.window:
    bpy.context.window.scene = scene
rng = np.random.default_rng(7)


def lin(h, f=1.0):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(min(1.0, (x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) * f) for x in c) + (1.0,)


# ---------------- Materialer ----------------
def materiale(navn, d):
    m = bpy.data.materials.new(navn)
    m.use_nodes = True
    t = m.node_tree
    N, L = t.nodes, t.links
    b = next(n for n in N if n.type == "BSDF_PRINCIPLED")
    ud = next(n for n in N if n.type == "OUTPUT_MATERIAL")
    art, farve = d["art"], d.get("farve", "#cccccc")
    b.inputs["Base Color"].default_value = lin(farve)
    b.inputs["Roughness"].default_value = 0.6
    uv = N.new("ShaderNodeUVMap")
    uv.uv_map = "UV"

    def stoej(skala, detalje=6.0, kilde=None, straek=None):
        n = N.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = skala
        n.inputs["Detail"].default_value = detalje
        src = kilde or uv.outputs[0]
        if straek:
            k = N.new("ShaderNodeMapping")
            k.inputs["Scale"].default_value = straek
            L.new(src, k.inputs["Vector"])
            src = k.outputs[0]
        L.new(src, n.inputs["Vector"])
        return n.outputs[0]

    def bump(hoejde, styrke, afstand, efter=None):
        n = N.new("ShaderNodeBump")
        n.inputs["Strength"].default_value = styrke
        n.inputs["Distance"].default_value = afstand
        L.new(hoejde, n.inputs["Height"])
        if efter:
            L.new(efter, n.inputs["Normal"])
        return n.outputs[0]

    def bland(fac, a, c):
        n = N.new("ShaderNodeMix")
        n.data_type = "RGBA"
        i = {s.identifier: s for s in n.inputs}
        L.new(fac, i["Factor_Float"])
        for k, x in (("A_Color", a), ("B_Color", c)):
            if hasattr(x, "is_output"):
                L.new(x, i[k])
            else:
                i[k].default_value = x
        return next(s for s in n.outputs if s.identifier == "Result_Color")

    def sten(bredde, hoejde, fuge, f1, f2, ffuge, offset=0.5, drej=False, ujaevn=0.1):
        n = N.new("ShaderNodeTexBrick")
        n.offset, n.offset_frequency, n.squash = offset, 2, 1.0
        for k, v in (("Scale", 1.0), ("Mortar Size", fuge), ("Mortar Smooth", ujaevn), ("Bias", 0.0), ("Brick Width", bredde), ("Row Height", hoejde)):
            n.inputs[k].default_value = v
        n.inputs["Color1"].default_value, n.inputs["Color2"].default_value, n.inputs["Mortar"].default_value = f1, f2, ffuge
        k = N.new("ShaderNodeMapping")
        k.inputs["Rotation"].default_value = (0, 0, math.pi / 2 if drej else 0)
        k.inputs["Location"].default_value = (50.0, 50.0, 0)
        L.new(uv.outputs[0], k.inputs["Vector"])
        L.new(k.outputs[0], n.inputs["Vector"])
        inv = N.new("ShaderNodeMath")
        inv.operation = "SUBTRACT"
        inv.inputs[0].default_value = 1.0
        L.new(n.outputs[1], inv.inputs[1])
        return n.outputs[0], inv.outputs[0]

    bc, nor = b.inputs["Base Color"], b.inputs["Normal"]
    if art == "glas":
        # symmetrisk refleks (Schlick) – ruden er én flade og skal se ens ud indefra og udefra
        lw, p5, sk, tr, gl, mx = N.new("ShaderNodeLayerWeight"), N.new("ShaderNodeMath"), N.new("ShaderNodeMath"), N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeBsdfGlossy"), N.new("ShaderNodeMixShader")
        lw.inputs[0].default_value = 0.5
        p5.operation, p5.inputs[1].default_value = "POWER", 5.0
        sk.operation, sk.inputs[1].default_value, sk.inputs[2].default_value = "MULTIPLY_ADD", 0.9, 0.08
        L.new(lw.outputs[1], p5.inputs[0]); L.new(p5.outputs[0], sk.inputs[0])
        tr.inputs[0].default_value = (0.93, 0.96, 0.95, 1)
        gl.inputs["Roughness"].default_value = 0.0
        L.new(sk.outputs[0], mx.inputs[0]); L.new(tr.outputs[0], mx.inputs[1]); L.new(gl.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], ud.inputs[0])
    elif art in ("brick", "longbrick", "stik"):
        bw, rh = {"brick": (0.24, 0.0667), "longbrick": (0.54, 0.05), "stik": (0.228, 0.0667)}[art]
        c, h = sten(bw, rh, 0.006, lin(farve, 0.5), lin(farve, 1.2), lin(d.get("fuge") or "#cfc8bc", 0.6), 0.0 if art == "stik" else 0.5, art == "stik")
        L.new(c, bc)
        b.inputs["Roughness"].default_value = 0.88
        L.new(bump(stoej(160), 0.25, 0.002, bump(h, 0.9, 0.006)), nor)
    elif art in ("boardV", "boardH"):
        c, h = sten(3.6, 0.125, 0.004, lin(farve, 0.8), lin(farve, 1.25), lin(farve, 0.25), 0.37, art == "boardV")
        g = stoej(6, 8, straek=(28, 1.2, 1) if art == "boardV" else (1.2, 28, 1))
        L.new(bland(g, c, lin(farve, 0.7)), bc)
        b.inputs["Roughness"].default_value = 0.72
        L.new(bump(g, 0.25, 0.002, bump(h, 1.0, 0.012)), nor)
    elif art in ("render", "maling", "v_maling", "beton", "grus", "g_beton", "g_plan", "g_terrazzo"):
        ru = {"render": 0.92, "maling": 0.75, "v_maling": 0.75, "beton": 0.85, "grus": 0.95, "g_beton": 0.35, "g_plan": 0.6, "g_terrazzo": 0.25}[art]
        b.inputs["Roughness"].default_value = ru
        s = {"g_terrazzo": 45, "grus": 60, "render": 2, "beton": 3, "g_beton": 2}.get(art, 1.5)
        k = {"g_terrazzo": 0.6, "grus": 0.5, "beton": 0.75, "g_beton": 0.8, "render": 0.9}.get(art, 0.97)
        L.new(bland(stoej(s), lin(farve), lin(farve, k)), bc)
        if art in ("render", "beton", "grus"):
            L.new(bump(stoej(120), 0.3, 0.003), nor)
    elif art in ("tile", "wave", "slate", "seam", "pv", "panel"):
        bw, rh, fu, of = {"tile": (0.3, 0.35, 0.004, 0.0), "wave": (1.0, 1.5, 0.004, 0.0), "slate": (0.3, 0.2, 0.003, 0.5), "seam": (0.5, 200.0, 0.012, 0.0), "pv": (1.0, 1.7, 0.015, 0.0), "panel": (3.0, 1.2, 0.008, 0.0)}[art]
        c, h = sten(bw, rh, fu, lin(farve, 0.85), lin(farve, 1.2), lin(farve, 0.35 if art != "seam" else 1.0), of)
        L.new(c, bc)
        b.inputs["Roughness"].default_value = {"tile": 0.6, "slate": 0.55, "seam": 0.42, "pv": 0.12, "wave": 0.8}.get(art, 0.6)
        if art == "seam":
            b.inputs["Metallic"].default_value = 0.35
            i = N.new("ShaderNodeMath"); i.operation = "SUBTRACT"; i.inputs[0].default_value = 1.0
            L.new(h, i.inputs[1]); h = i.outputs[0]
        nn = bump(h, 1.0, 0.02 if art != "slate" else 0.008)
        if art in ("tile", "wave"):
            w = N.new("ShaderNodeTexWave")
            w.bands_direction = "X"
            w.inputs["Scale"].default_value = (1 / 0.3 if art == "tile" else 1 / 0.177) * (2 * math.pi / 20)
            L.new(uv.outputs[0], w.inputs["Vector"])
            nn = bump(w.outputs[1], 1.0, 0.045, nn)
        L.new(nn, nor)
    elif art in ("thatch", "green"):
        g = stoej(12, 10, straek=(6, 0.6, 1) if art == "thatch" else None)
        L.new(bland(g, lin(farve, 0.45), lin(farve, 1.3)), bc)
        b.inputs["Roughness"].default_value = 0.95
        L.new(bump(g, 1.0, 0.05), nor)
    elif art in ("g_planke", "g_sildeben", "moebeltrae"):
        if art == "moebeltrae":
            g = stoej(5, 8, N.new("ShaderNodeTexCoord").outputs["Object"], (1.2, 1.2, 14))
            L.new(bland(g, lin(farve, 1.1), lin(farve, 0.7)), bc)
        else:
            l, bb = d.get("l") or 2.2, d.get("b") or 0.18
            c, h = sten(l, bb, 0.0012, lin(farve, 0.82), lin(farve, 1.12), lin(farve, 0.3), 0.37)
            g = stoej(4, 9, straek=(1.0, 22, 1))
            L.new(bland(g, c, lin(farve, 0.72)), bc)
            L.new(bump(h, 0.5, 0.002), nor)
        b.inputs["Roughness"].default_value = 0.42
    elif art in ("g_klinke", "g_tern", "v_flise", "v_lamel"):
        l, bb = d.get("l") or 0.6, d.get("b") or 0.6
        if art == "v_flise":
            l, bb = d.get("b") or 0.2, d.get("l") or 0.1
        if art == "v_lamel":
            c, h = sten(8.0, 0.04, 0.008, lin(farve, 0.9), lin(farve, 1.1), lin(farve, 0.08), 0.0, True)
        else:
            f2 = lin(d["farve2"]) if art == "g_tern" and d.get("farve2") else lin(farve, 1.06)
            c, h = sten(l, bb, 0.0025, lin(farve, 0.94), f2, lin(d.get("fuge") or "#888888"), 0.5 if d.get("forbandt") else 0.0)
        L.new(c, bc)
        b.inputs["Roughness"].default_value = 0.08 if d.get("blank") else 0.4
        L.new(bump(h, 0.7, 0.002 if art != "v_lamel" else 0.02), nor)
    elif art in ("l_traebeton", "l_lamel"):
        l, bb = (d.get("l") or 1.2, d.get("b") or 0.6) if art == "l_traebeton" else (8.0, d.get("b") or 0.04)
        c, h = sten(l, bb, 0.004 if art == "l_traebeton" else 0.007, lin(farve, 0.95), lin(farve, 1.05), lin(d.get("fuge") or farve, 1.0 if art == "l_traebeton" else 0.08), 0.0)
        g = stoej(140 if art == "l_traebeton" else 5, 8, straek=(1, 1, 1) if art == "l_traebeton" else (1.0, 22, 1))
        L.new(bland(g, c, lin(farve, 0.6 if art == "l_traebeton" else 0.75)), bc)
        b.inputs["Roughness"].default_value = 0.98 if art == "l_traebeton" else 0.65
        L.new(bump(g, 0.7 if art == "l_traebeton" else 0.2, 0.004, bump(h, 1.0, 0.006)), nor)
    elif art == "port":
        c, h = sten(50.0, 0.5, 0.006, lin(farve), lin(farve, 1.05), lin(farve, 0.4))
        L.new(c, bc); L.new(bump(h, 1.0, 0.01), nor)
        b.inputs["Roughness"].default_value = 0.45
    elif art == "metal":
        b.inputs["Metallic"].default_value = 1.0
        b.inputs["Roughness"].default_value = max(0.08, d.get("ru", 0.3))
    elif art == "stof":
        b.inputs["Roughness"].default_value = 0.95
        if "Sheen Weight" in b.inputs:
            b.inputs["Sheen Weight"].default_value = 0.3
        L.new(bump(stoej(350, 3, N.new("ShaderNodeTexCoord").outputs["Object"]), 0.35, 0.002), nor)
    elif art == "skaerm":
        b.inputs["Emission Color"].default_value = (1.0, 0.8, 0.55, 1)
        b.inputs["Emission Strength"].default_value = 1.5
    elif art == "graes":
        L.new(bland(stoej(0.35, 4), lin("#3f5a22"), lin("#6f8440")), bc)
        b.inputs["Roughness"].default_value = 0.8
    elif art == "blad":
        L.new(bland(stoej(1.2, 4), lin(farve, 0.6), lin(farve, 1.2)) if d.get("farve") else bland(stoej(1.2, 4), lin("#2f4a1d"), lin("#55742f")), bc)
        b.inputs["Roughness"].default_value = 0.55
    else:
        b.inputs["Roughness"].default_value = d.get("ru", 0.45)
    return m


MAT = {k: materiale(k, d) for k, d in S["mat"].items()}
MAT["bark"] = materiale("bark", {"art": "beton", "farve": "#5d5146"})
MAT["graes"], MAT["blad"] = materiale("graes", {"art": "graes"}), materiale("blad", {"art": "blad"})


def legeme(navn, v, f, mat):
    """Flader med UV i meter: u vandret langs fladen, v opad (lodret på vægge, op ad taget på tagflader)."""
    me = bpy.data.meshes.new(navn)
    me.from_pydata(v, [], f)
    me.update()
    uv = me.uv_layers.new(name="UV")
    vz = Vector((0, 0, 1))
    for p in me.polygons:
        n = p.normal
        u = vz.cross(n)
        u = Vector((1, 0, 0)) if u.length < 0.02 else u.normalized()
        w = n.cross(u)
        for li in p.loop_indices:
            q = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (q.dot(u), q.dot(w))
    me.materials.append(MAT[mat])
    o = bpy.data.objects.new(navn, me)
    scene.collection.objects.link(o)
    return o


for d in S["dele"]:
    a = d["v"]
    legeme(d["mat"], [a[i:i + 3] for i in range(0, len(a), 3)], d["f"], d["mat"])


def trekanter(navn, P, mat):
    """Mange løse trekanter på én gang: P har formen (n, 3, 3)."""
    n = len(P)
    me = bpy.data.meshes.new(navn)
    me.vertices.add(n * 3); me.loops.add(n * 3); me.polygons.add(n)
    me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    me.loops.foreach_set("vertex_index", np.arange(n * 3, dtype=np.int32))
    me.polygons.foreach_set("loop_start", np.arange(0, n * 3, 3, dtype=np.int32))
    uv = me.uv_layers.new(name="UV")
    uv.data.foreach_set("uv", P.reshape(-1, 3)[:, :2].astype(np.float32).ravel())
    me.update(calc_edges=True)
    me.materials.append(MAT[mat])
    o = bpy.data.objects.new(navn, me)
    scene.collection.objects.link(o)


hus, G = S["hus"], S["haek"]
X0, X1, Y0, Y1, JORD = hus["x0"] - G, hus["x1"] + G, hus["y0"] - G, hus["y1"] + G, -0.15
legeme("jord", [(-400, -400, JORD), (400, -400, JORD), (400, 400, JORD), (-400, 400, JORD)], [(0, 1, 2, 3)], "graes")
if any(k["ude"] for k in S["kameraer"]):
    # Græs: strå overalt på grunden undtagen på belægning og under huset
    antal = int(os.environ.get("JARVIS_GRAES", 700000))
    p = np.column_stack([rng.uniform(X0, X1, antal), rng.uniform(Y0, Y1, antal)])
    fri = np.ones(antal, bool)
    for x0, y0, x1, y1 in S["haard"]:
        fri &= ~((p[:, 0] > x0) & (p[:, 0] < x1) & (p[:, 1] > y0) & (p[:, 1] < y1))
    p = p[fri]; n = len(p)
    a, h, w, b = rng.uniform(0, 2 * np.pi, n), rng.uniform(0.025, 0.065, n), rng.uniform(0.003, 0.007, n), rng.uniform(0, 0.03, n)
    c, s = np.cos(a), np.sin(a)
    T = np.zeros((n, 3, 3)); T[:, :, 2] = JORD
    T[:, 0, 0], T[:, 0, 1] = p[:, 0] - c * w, p[:, 1] - s * w
    T[:, 1, 0], T[:, 1, 1] = p[:, 0] + c * w, p[:, 1] + s * w
    T[:, 2, 0], T[:, 2, 1], T[:, 2, 2] = p[:, 0] - s * b, p[:, 1] + c * b, JORD + h
    trekanter("graes", T, "graes")
    # Hæk rundt om grunden: blade i et 70 cm bredt bælte, 1,8 m højt
    omk = 2 * (X1 - X0) + 2 * (Y1 - Y0); n = int(omk * 3200)
    t = rng.uniform(0, omk, n); tv = rng.uniform(-0.35, 0.35, n); z = JORD + 1.85 * np.sqrt(rng.uniform(0, 1, n)) + 0.06 * np.sin(t * 5)
    lx, ly = X1 - X0, Y1 - Y0
    x = np.select([t < lx, t < lx + ly, t < 2 * lx + ly], [X0 + t, X1 + tv, X1 - (t - lx - ly)], X0 + tv)
    y = np.select([t < lx, t < lx + ly, t < 2 * lx + ly], [Y0 + tv, Y0 + (t - lx), Y1 + tv], Y1 - (t - 2 * lx - ly))
    c = np.column_stack([x, y, z])[:, None, :]
    trekanter("haek", c + rng.normal(0, 0.032, (n, 3, 3)), "blad")

    # Træer uden for hækken: stamme og klynger af blade
    B, stammer = [], []
    for i in range(9):
        v = 2 * math.pi * (i + rng.uniform(0.1, 0.6)) / 9
        tx, ty = (X0 + X1) / 2 + math.cos(v) * (lx / 2 + rng.uniform(5, 14)), (Y0 + Y1) / 2 + math.sin(v) * (ly / 2 + rng.uniform(5, 14))
        th = rng.uniform(6.5, 10.5)
        r0 = th * 0.022
        stammer.append((tx, ty, th, r0))
        for _ in range(26):
            q = rng.normal(0, 1, 3); q /= np.linalg.norm(q); q *= rng.uniform(0.35, 1.0)
            midt = np.array([tx + q[0] * th * 0.27, ty + q[1] * th * 0.27, JORD + th * 0.66 + q[2] * th * 0.3])
            m = midt + rng.normal(0, th * 0.055, (700, 3))
            B.append(m[:, None, :] + rng.normal(0, 0.07, (700, 3, 3)))
    # Træerne fra situationsplanen
    for t in S.get("traeer", []):
        tx, ty, th = t["x"], t["y"], t["h"]
        stammer.append((tx, ty, th, th * 0.018))
        for _ in range(26):
            q = rng.normal(0, 1, 3); q /= np.linalg.norm(q); q *= rng.uniform(0.35, 1.0)
            midt = np.array([tx + q[0] * t["d"] * 0.4, ty + q[1] * t["d"] * 0.4, JORD + th * 0.64 + q[2] * th * 0.28])
            m = midt + rng.normal(0, th * 0.05, (600, 3))
            B.append(m[:, None, :] + rng.normal(0, 0.055, (600, 3, 3)))
    trekanter("trae", np.concatenate(B), "blad")
    for tx, ty, th, r0 in stammer:
        ring = lambda z, r: [(tx + math.cos(a * math.pi / 4) * r, ty + math.sin(a * math.pi / 4) * r, z) for a in range(8)]
        legeme("stamme", ring(JORD, r0 * 1.3) + ring(JORD + th * 0.7, r0 * 0.6), [(a, (a + 1) % 8, 8 + (a + 1) % 8, 8 + a) for a in range(8)], "bark")

# ---------------- Lys ----------------
verden = bpy.data.worlds.new("Himmel")
scene.world = verden
verden.use_nodes = True
WN, WL = verden.node_tree.nodes, verden.node_tree.links
bg = next(n for n in WN if n.type == "BACKGROUND")
himmel = WN.new("ShaderNodeTexSky")
for t in ("NISHITA", "MULTIPLE_SCATTERING"):   # navnet skiftede i Blender 5
    try:
        himmel.sky_type = t
        break
    except TypeError:
        pass
himmel.sun_disc = False
sol = bpy.data.lights.new("Sol", "SUN")
solo = bpy.data.objects.new("Sol", sol)
scene.collection.objects.link(solo)
rumlys = []
for l in S["lamper"]:
    a = bpy.data.lights.new("Loftlampe", "AREA")
    a.shape, a.size, a.size_y, a.color = "RECTANGLE", l["w"], l["d"], (1.0, 0.78, 0.55)
    o = bpy.data.objects.new("Loftlampe", a)
    o.location = (l["x"], l["y"], l["z"])
    o.visible_camera = False
    scene.collection.objects.link(o)
    rumlys.append((a, l["areal"]))


def lys(k):
    """Sol, himmel og lamper til ét billede."""
    aften, sky = k["lys"] == "aften", S["vejr"] != "klart"
    hoejde = math.radians(1.5 if aften else 32)
    # solen står på den side, kameraet ser fra, forskudt 50 grader – så ligger facaden i lys med skygger
    d = Vector(k["pos"]) - Vector(k["maal"])
    az = math.atan2(d.y, d.x) + math.radians(50) if k["ude"] else math.radians(-120)
    if not aften and k["ude"] and math.sin(az) > 0.35:   # i Danmark står solen aldrig i nord midt på dagen
        az = math.radians(-20 if math.cos(az) > 0 else -160)
    r = Vector((math.cos(az) * math.cos(hoejde), math.sin(az) * math.cos(hoejde), math.sin(hoejde)))
    solo.rotation_euler = r.to_track_quat("Z", "Y").to_euler()
    himmel.sun_elevation, himmel.sun_rotation = hoejde, math.pi / 2 - az
    for q in list(bg.inputs[0].links):
        WL.remove(q)
    if sky:
        bg.inputs[0].default_value = (0.72, 0.77, 0.83, 1) if not aften else (0.09, 0.13, 0.22, 1)
        bg.inputs[1].default_value = 1.0
    else:
        WL.new(himmel.outputs[0], bg.inputs[0])
        bg.inputs[1].default_value = 0.11 if not aften else 0.16
    sol.angle = math.radians(0.8 if not sky else 60)
    sol.energy = (0.6 if sky else 4.2) if not aften else (0.0 if sky else 0.25)
    sol.color = (1.0, 0.95, 0.88) if not aften else (1.0, 0.55, 0.3)
    for a, areal in rumlys:
        a.energy = areal * (9 if aften else (0.7 if not k["ude"] else 0.0))
        a.color = (1.0, 0.76, 0.5) if aften else (1.0, 0.93, 0.85)
    scene.view_settings.exposure = (0.3 if not aften else 0.8) if k["ude"] else (1.55 if not aften else 0.6)


# ---------------- Kamera og beregning ----------------
kam = bpy.data.cameras.new("Kamera")
kamo = bpy.data.objects.new("Kamera", kam)
scene.collection.objects.link(kamo)
scene.camera = kamo
r = scene.render
r.engine = "CYCLES"
r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, 100
r.image_settings.file_format = "PNG"
cy = scene.cycles
cy.samples, cy.use_adaptive_sampling, cy.adaptive_threshold = PRIK, True, 0.02
cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transparent_max_bounces = 10, 5, 4, 16
cy.sample_clamp_indirect = 8.0
cy.use_denoising = True
try:
    cy.denoiser = "OPENIMAGEDENOISE"
except TypeError:
    cy.use_denoising = False
scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except TypeError:
    pass
maskine = "processoren"
try:   # brug grafikkortet, hvis der er et (Metal på Mac)
    pr = bpy.context.preferences.addons["cycles"].preferences
    for typ in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            pr.compute_device_type = typ
        except TypeError:
            continue
        pr.get_devices()
        gpu = [x for x in pr.devices if x.type == typ]
        if gpu:
            for x in pr.devices:
                x.use = x.type == typ
            cy.device = "GPU"
            maskine = "grafikkortet (%s)" % typ
            break
except Exception as e:
    print("Jarvis: grafikkortet kan ikke bruges:", e)
print("Jarvis: %d billeder på %s, %d x %d" % (len(S["kameraer"]), maskine, W, H), flush=True)

for i, k in enumerate(S["kameraer"], 1):
    pos, maal = Vector(k["pos"]), Vector(k["maal"])
    if k["ude"] and pos.z < 3:   # i øjenhøjde: vandret kamera med forskudt billede, så lodrette linjer er lodrette
        afst = (Vector((maal.x, maal.y, 0)) - Vector((pos.x, pos.y, 0))).length
        kam.shift_y = (maal.z - pos.z) / afst * k["linse"] / 36
        maal = Vector((maal.x, maal.y, pos.z))
    else:
        kam.shift_y = 0
    if not k["ude"]:
        maal = Vector((maal.x, maal.y, pos.z)); kam.shift_y = -0.05
    kam.lens, kam.clip_start, kam.clip_end = k["linse"], 0.05, 1500
    kamo.location, kamo.rotation_euler = pos, (maal - pos).to_track_quat("-Z", "Y").to_euler()
    lys(k)
    fil = os.path.join(UD, "%02d %s.png" % (i, k["titel"].replace(",", "")))
    r.filepath = fil
    t = time.time()
    print("Jarvis: billede %d af %d – %s …" % (i, len(S["kameraer"]), k["titel"]), flush=True)
    bpy.ops.render.render(write_still=True, scene=scene.name)
    if not os.path.isfile(fil):
        raise RuntimeError("Billedet blev ikke gemt: " + fil)
    print("Jarvis: færdig på %d sekunder" % (time.time() - t), flush=True)
print("Jarvis: alle billeder ligger i", UD, flush=True)
if not bpy.app.background and sys.platform == "darwin":
    import subprocess
    subprocess.Popen(["open", UD])
