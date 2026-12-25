"""CAD Analysis Agent: læs tekniske filer uden tunge programmer (FreeCAD og OpenCascade kan ikke køre på Vercel).

STL og OBJ måles rigtigt (mål, rumfang, løse dele). DXF giver lag, tekster, mål og blokke. STEP og IFC giver delenes navne, samlingens opbygning
og enheder, men ikke færdige flader. Hver fil får `limits`: det, der IKKE kan siges ud fra den. Rene funktioner, ingen netadgang.
"""
from __future__ import annotations

import io
import math
import re
import struct
import zipfile

MAX_BYTES = 3_200_000            # Vercel tager højst ca. 4,5 MB pr. kald, og base64 fylder en tredjedel mere
MAX_TRIS = 400_000
FORMATS = {"stl": "STL", "obj": "OBJ", "dxf": "DXF", "step": "STEP", "stp": "STEP", "ifc": "IFC", "fcstd": "FreeCAD", "dwg": "DWG"}


class CadError(ValueError):
    pass


def ext(name: str) -> str:
    m = re.search(r"\.([a-z0-9]{2,6})$", (name or "").lower())
    return m.group(1) if m else ""


def read(data: bytes, name: str) -> dict:
    """Filens indhold som struktur. Formatet afgøres af navnet OG indholdet, så en omdøbt fil afvises."""
    e = ext(name)
    if e not in FORMATS:
        raise CadError(f"Formatet .{e or '?'} kan ikke læses. Brug STEP, STL, OBJ, DXF, IFC eller FreeCAD.")
    if len(data) > MAX_BYTES:
        raise CadError("Filen er for stor (højst 3 MB).")
    if e == "dwg":
        raise CadError("DWG er et lukket format. Gem tegningen som DXF, så kan den læses.")
    head = data[:2000].decode("latin-1")
    if e in ("step", "stp", "ifc") and "ISO-10303-21" not in head:
        raise CadError("Filen er ikke en gyldig STEP- eller IFC-fil.")
    if e == "fcstd" and data[:2] != b"PK":
        raise CadError("Filen er ikke en gyldig FreeCAD-fil.")
    fn = {"stl": _stl, "obj": _obj, "dxf": _dxf, "step": _step, "stp": _step, "ifc": _ifc, "fcstd": _fcstd}[e]
    try:
        out = fn(data)
    except CadError:
        raise
    except (ValueError, IndexError, struct.error, KeyError, OverflowError, RecursionError, zipfile.BadZipFile) as err:
        raise CadError(f"Filen kunne ikke læses som {FORMATS[e]}. Den er måske beskadiget.") from err
    return {"format": FORMATS[e], "name": name[-120:], **{"units": "", "size": None, "parts": [], "assembly": [], "dimensions": [], "texts": [], "facts": [], "limits": []}, **out}


# ---------------------------------------------------------------- mesh (STL, OBJ)
def mesh_facts(tris: list[tuple]) -> dict:
    """Mål, overflade, rumfang, løse dele og om nettet er lukket. tris = [((x,y,z),(x,y,z),(x,y,z)), …]"""
    if not tris:
        raise CadError("Filen indeholder ingen flader.")
    ids: dict[tuple, int] = {}
    parent: list[int] = []

    def vid(p):
        k = (round(p[0], 4), round(p[1], 4), round(p[2], 4))
        if k not in ids:
            ids[k] = len(parent)
            parent.append(len(parent))
        return ids[k]

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    edges: dict[tuple, int] = {}
    faces = []
    for a, b, c in tris:
        i, j, k = vid(a), vid(b), vid(c)
        if i == j or j == k or i == k:
            continue
        faces.append((i, a, b, c))
        for u, v in ((i, j), (j, k), (k, i)):
            edges[(min(u, v), max(u, v))] = edges.get((min(u, v), max(u, v)), 0) + 1
            ru, rv = find(u), find(v)
            if ru != rv:
                parent[ru] = rv
    if not faces:
        raise CadError("Filen indeholder ingen gyldige flader.")
    bodies: dict[int, dict] = {}
    for i, a, b, c in faces:
        o = bodies.setdefault(find(i), {"n": 0, "vol": 0.0, "area": 0.0, "lo": [math.inf] * 3, "hi": [-math.inf] * 3})
        o["n"] += 1
        cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
        cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
        cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        o["area"] += math.sqrt(cx * cx + cy * cy + cz * cz) / 2
        o["vol"] += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
        for p in (a, b, c):
            for q in range(3):
                o["lo"][q], o["hi"][q] = min(o["lo"][q], p[q]), max(o["hi"][q], p[q])
    rows = sorted(bodies.values(), key=lambda o: -math.prod(max(h - l, 1e-9) for h, l in zip(o["hi"], o["lo"])))
    lo, hi = [min(o["lo"][q] for o in rows) for q in range(3)], [max(o["hi"][q] for o in rows) for q in range(3)]
    return {"size": [round(h - l, 3) for h, l in zip(hi, lo)], "triangles": len(faces), "closed": all(n == 2 for n in edges.values()),
            "volume": round(abs(sum(o["vol"] for o in rows)), 3), "area": round(sum(o["area"] for o in rows), 3),
            "bodies": [{"size": [round(h - l, 3) for h, l in zip(o["hi"], o["lo"])], "triangles": o["n"], "volume": round(abs(o["vol"]), 3)} for o in rows]}


def _mesh_out(m: dict, names: list[str] | None = None) -> dict:
    parts = [{"name": names[i] if names and i < len(names) else f"Del {i + 1}", "size": b["size"], "count": 1} for i, b in enumerate(m["bodies"][:60])]
    facts = [f"{m['triangles']} trekanter i {len(m['bodies'])} løse dele", f"Overflade {m['area']:g} enheder²"]
    limits = ["Filen angiver ikke måleenhed. Tallene er normalt millimeter, men det skal bekræftes.", "Materialer og tolerancer står ikke i filen."]
    if m["closed"]:
        facts.append(f"Rumfang {m['volume']:g} enheder³")
    else:
        limits.append("Overfladen er ikke lukket, så rumfanget kan ikke beregnes sikkert.")
    return {"size": m["size"], "mesh": {k: m[k] for k in ("triangles", "closed", "area")} | {"volume": m["volume"] if m["closed"] else None}, "parts": parts, "facts": facts, "limits": limits}


def _stl(data: bytes) -> dict:
    n = struct.unpack_from("<I", data, 80)[0] if len(data) >= 84 else -1
    if n >= 0 and len(data) == 84 + 50 * n:
        if n > MAX_TRIS:
            raise CadError("Modellen har for mange flader.")
        tris = []
        for i in range(n):
            v = struct.unpack_from("<9f", data, 84 + 50 * i + 12)
            if all(math.isfinite(x) for x in v):
                tris.append((v[0:3], v[3:6], v[6:9]))
        return _mesh_out(mesh_facts(tris))
    if not data.lstrip()[:5].lower() == b"solid":
        raise CadError("Filen er ikke en gyldig STL-fil.")
    v = [tuple(float(x) for x in m) for m in re.findall(r"vertex\s+(\S+)\s+(\S+)\s+(\S+)", data.decode("latin-1"))]
    return _mesh_out(mesh_facts([tuple(v[i:i + 3]) for i in range(0, len(v) - 2, 3)]))


def _obj(data: bytes) -> dict:
    vs, groups, cur = [], {}, "Del 1"
    for ln in data.decode("utf-8", "replace").splitlines():
        p = ln.split()
        if not p:
            continue
        if p[0] == "v":
            vs.append(tuple(float(x) for x in p[1:4]))
        elif p[0] in ("o", "g") and len(p) > 1:
            cur = " ".join(p[1:])[:80]
        elif p[0] == "f":
            idx = [int(x.split("/")[0]) for x in p[1:]]
            pts = [vs[i - 1 if i > 0 else i] for i in idx]
            groups.setdefault(cur, []).extend((pts[0], pts[i], pts[i + 1]) for i in range(1, len(pts) - 1))
    allt = [t for g in groups.values() for t in g]
    if len(allt) > MAX_TRIS:
        raise CadError("Modellen har for mange flader.")
    out = _mesh_out(mesh_facts(allt))
    if len(groups) > 1:                    # navngivne grupper er bedre end gættede løse dele
        out["parts"] = [{"name": n, "size": mesh_facts(t)["size"], "count": 1} for n, t in list(groups.items())[:60] if t]
        out["facts"][0] = f"{len(allt)} trekanter i {len(groups)} navngivne dele"
    return out


# ---------------------------------------------------------------- DXF
_DXF_UNITS = {1: "tommer", 2: "fod", 4: "mm", 5: "cm", 6: "m"}


def _dxf(data: bytes) -> dict:
    if data[:18] == b"AutoCAD Binary DXF":
        raise CadError("Binær DXF kan ikke læses. Gem den som almindelig (ASCII) DXF.")
    rows = data.decode("utf-8", "replace").splitlines()
    pairs = []
    for i in range(0, len(rows) - 1, 2):
        try:
            pairs.append((int(rows[i].strip()), rows[i + 1].strip()))
        except ValueError as e:
            raise CadError("Filen er ikke en gyldig DXF-fil.") from e
    if not any(v == "SECTION" for c, v in pairs[:40] if c == 0):
        raise CadError("Filen er ikke en gyldig DXF-fil.")
    units, section, ents, cur = "", "", [], None
    for i, (c, v) in enumerate(pairs):
        if c == 9 and v == "$INSUNITS" and i + 1 < len(pairs):
            units = _DXF_UNITS.get(int(pairs[i + 1][1]), "")
        if c == 0:
            if v == "SECTION":
                section, cur = pairs[i + 1][1] if i + 1 < len(pairs) else "", None
            elif section == "ENTITIES" and v != "ENDSEC":
                cur = {"t": v, "v": {}}
                ents.append(cur)
            else:
                cur = None
        elif cur is not None:
            cur["v"].setdefault(c, []).append(v)
    layers, texts, dims, blocks, xs, ys = {}, [], [], {}, [], []
    for e in ents:
        g = lambda k, d="": e["v"].get(k, [d])[0]  # noqa: B023, E731
        layers[g(8, "0")] = layers.get(g(8, "0"), 0) + 1
        if e["t"] in ("TEXT", "MTEXT"):
            t = re.sub(r"\\[A-Za-z][^;\\]*;|[{}]", "", "".join(e["v"].get(3, [])) + g(1)).replace("\\P", " ").strip()
            if t:
                texts.append(t[:200])
        elif e["t"] == "DIMENSION":
            val, over = e["v"].get(42), g(1)
            if val:
                dims.append({"value": round(float(val[0]), 3), "text": over if over not in ("", "<>") else "", "unit": units})
        elif e["t"] == "INSERT":
            blocks[g(2, "?")] = blocks.get(g(2, "?"), 0) + 1
        if e["t"] in ("LINE", "LWPOLYLINE", "VERTEX", "POINT"):
            for k, out in ((10, xs), (11, xs), (20, ys), (21, ys)):
                out.extend(float(x) for x in e["v"].get(k, []))
        elif e["t"] in ("CIRCLE", "ARC") and 40 in e["v"]:
            r, x, y = float(g(40)), float(g(10, "0")), float(g(20, "0"))
            xs += [x - r, x + r]
            ys += [y - r, y + r]
    size = [round(max(xs) - min(xs), 3), round(max(ys) - min(ys), 3)] if xs and ys else None
    odd = [d for d in dims if d["text"] and (m := re.search(r"\d+(?:[.,]\d+)?", d["text"])) and abs(float(m.group(0).replace(",", ".")) - d["value"]) > max(0.5, d["value"] * 0.01)]
    limits = ["En 2D-tegning viser ikke dybde, materiale eller indvendige dele, medmindre det står skrevet."]
    if not units:
        limits.append("Tegningen angiver ikke måleenhed.")
    if odd:
        limits.append(f"{len(odd)} mål har en tekst, der ikke passer med det tegnede. Spørg den, der har tegnet, før du bruger dem.")
    circles = sorted({round(2 * float(e["v"][40][0]), 3) for e in ents if e["t"] == "CIRCLE" and 40 in e["v"]})
    return {"units": units, "size": size, "dimensions": dims[:80], "texts": list(dict.fromkeys(texts))[:80], "parts": [{"name": n, "count": c, "size": None} for n, c in sorted(blocks.items(), key=lambda t: -t[1]) if not n.startswith("*")][:60],
            "facts": [f"{len(ents)} elementer på {len(layers)} lag: " + ", ".join(sorted(layers, key=lambda k: -layers[k])[:12])]
            + ([f"Cirkler med diameter {', '.join(f'{c:g}' for c in circles[:12])}"] if circles else []), "limits": limits}


# ---------------------------------------------------------------- STEP og IFC (ISO 10303-21)
_ENT = re.compile(r"#(\d+)\s*=\s*([A-Z0-9_]+)\s*\((.*)\)\s*$", re.S)


def _p21(data: bytes) -> dict[int, tuple[str, str]]:
    """Deler filen i poster. Semikolon inde i tekster ('…') deler ikke."""
    body = data.decode("latin-1")
    body = body[body.find("DATA;") + 5:]
    out: dict[int, tuple[str, str]] = {}
    for m in re.finditer(r"(?:[^;']|'(?:[^']|'')*')+", body):
        e = _ENT.match(m.group(0).strip())
        if e:
            out[int(e.group(1))] = (e.group(2), e.group(3))
    if not out:
        raise CadError("Filen indeholder ingen data.")
    return out


def _args(s: str) -> list[str]:
    out, depth, cur, quoted = [], 0, "", False
    for ch in s:
        if ch == "'":
            quoted = not quoted
        if not quoted:
            depth += (ch == "(") - (ch == ")")
            if ch == "," and depth == 0:
                out.append(cur.strip())
                cur = ""
                continue
        cur += ch
    return [*out, cur.strip()]


def _text(s: str) -> str:
    s = s.strip()
    if not s.startswith("'"):
        return ""
    s = re.sub(r"\\X2\\([0-9A-F]+)\\X0\\", lambda m: "".join(chr(int(m.group(1)[i:i + 4], 16)) for i in range(0, len(m.group(1)) - 3, 4)), s[1:-1].replace("''", "'"))
    return re.sub(r"\\X\\([0-9A-F]{2})", lambda m: chr(int(m.group(1), 16)), s).strip()[:120]


def _ref(s: str) -> int:
    m = re.match(r"#(\d+)", s.strip())
    return int(m.group(1)) if m else 0


def _p21_units(raw: str) -> str:
    if re.search(r"LENGTH_UNIT\(\)[^;]{0,120}SI_UNIT\(\s*\.MILLI\.\s*,\s*\.METRE\.|SI_UNIT\([^)]*\.MILLI\.\s*,\s*\.METRE\.|IFCSIUNIT\(\*,\s*\.LENGTHUNIT\.,\s*\.MILLI\.", raw):
        return "mm"
    if re.search(r"CONVERSION_BASED_UNIT\(\s*'INCH'", raw, re.I):
        return "tommer"
    if re.search(r"IFCSIUNIT\(\*,\s*\.LENGTHUNIT\.,\s*\$,\s*\.METRE\.|SI_UNIT\(\s*\$\s*,\s*\.METRE\.", raw):
        return "m"
    return ""


def _step(data: bytes) -> dict:
    ent = _p21(data)
    raw = data.decode("latin-1")
    of = lambda t: {i: _args(a) for i, (n, a) in ent.items() if n == t}  # noqa: E731
    products = {i: (_text(a[1]) if len(a) > 1 else "") or _text(a[0]) or f"Del {i}" for i, a in of("PRODUCT").items()}
    formation = {i: _ref(a[2]) for n in ("PRODUCT_DEFINITION_FORMATION", "PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE") for i, a in of(n).items() if len(a) > 2}
    definition = {i: formation.get(_ref(a[2]), 0) for i, a in of("PRODUCT_DEFINITION").items() if len(a) > 2}
    links: dict[tuple[str, str], int] = {}
    child: dict[str, int] = {}
    for a in of("NEXT_ASSEMBLY_USAGE_OCCURRENCE").values():
        if len(a) > 4:
            p, c = products.get(definition.get(_ref(a[3]), 0)), products.get(definition.get(_ref(a[4]), 0))
            if p and c:
                links[(p, c)] = links.get((p, c), 0) + 1
                child[c] = child.get(c, 0) + 1
    dia = sorted({round(2 * float(a[2]), 3) for a in of("CYLINDRICAL_SURFACE").values() if len(a) > 2})
    size = None
    if not links:                                  # i en samling ligger delene i hver sit koordinatsystem – så giver et samlet mål ingen mening
        pts = [[float(x) for x in re.findall(r"[-+]?\d*\.?\d+(?:[Ee][-+]?\d+)?", a[1])] for a in (of("CARTESIAN_POINT").values()) if len(a) > 1]
        used = {_ref(a[1]) for a in of("VERTEX_POINT").values() if len(a) > 1}
        cps = of("CARTESIAN_POINT")
        vp = [[float(x) for x in re.findall(r"[-+]?\d*\.?\d+(?:[Ee][-+]?\d+)?", cps[i][1])] for i in used if i in cps]
        pts = [p for p in (vp or pts) if len(p) == 3]
        if len(pts) > 1:
            size = [round(max(p[q] for p in pts) - min(p[q] for p in pts), 3) for q in range(3)]
    units = _p21_units(raw)
    limits = ["Delenes navne og samling er læst fra filen. Selve 3D-fladerne kan ikke vises her. Gem modellen som STL eller OBJ for at se den i 3D."]
    if size:
        limits.append("Målet er regnet ud fra modellens hjørnepunkter. Runde flader kan stikke lidt længere ud.")
    if not units:
        limits.append("Måleenheden kunne ikke læses.")
    names = list(dict.fromkeys(products.values()))
    return {"units": units, "size": size, "parts": [{"name": n, "count": max(1, child.get(n, 0)), "size": None} for n in names[:80]],
            "assembly": [{"parent": p, "child": c, "count": k} for (p, c), k in list(links.items())[:200]],
            "facts": [f"{len(names)} dele, {len(links)} samlinger"] + ([f"Cylindriske flader med diameter {', '.join(f'{d:g}' for d in dia[:16])}"] if dia else []), "limits": limits}


_IFC_NAMES = {"IFCWALL": "Væg", "IFCWALLSTANDARDCASE": "Væg", "IFCSLAB": "Dæk", "IFCBEAM": "Bjælke", "IFCCOLUMN": "Søjle", "IFCROOF": "Tag", "IFCDOOR": "Dør", "IFCWINDOW": "Vindue",
              "IFCSTAIR": "Trappe", "IFCFOOTING": "Fundament", "IFCMEMBER": "Konstruktionsdel", "IFCPLATE": "Plade", "IFCRAILING": "Værn", "IFCCOVERING": "Beklædning",
              "IFCPIPESEGMENT": "Rør", "IFCDUCTSEGMENT": "Kanal", "IFCPUMP": "Pumpe", "IFCVALVE": "Ventil", "IFCBOILER": "Kedel", "IFCFURNISHINGELEMENT": "Inventar", "IFCSPACE": "Rum",
              "IFCMECHANICALFASTENER": "Beslag"}


def _ifc(data: bytes) -> dict:
    ent = _p21(data)
    count, storeys, mats = {}, [], []
    for n, a in ent.values():
        if n in _IFC_NAMES:
            count[_IFC_NAMES[n]] = count.get(_IFC_NAMES[n], 0) + 1
        elif n == "IFCBUILDINGSTOREY":
            storeys.append(_text(_args(a)[2]) or "Etage")
        elif n == "IFCMATERIAL":
            mats.append(_text(_args(a)[0]))
    mats = list(dict.fromkeys(m for m in mats if m))
    return {"units": _p21_units(data.decode("latin-1")), "parts": [{"name": k, "count": v, "size": None} for k, v in sorted(count.items(), key=lambda t: -t[1])],
            "facts": ([f"Etager: {', '.join(storeys[:12])}"] if storeys else []) + ([f"Materialer angivet i modellen: {', '.join(mats[:20])}"] if mats else []),
            "limits": ["Bygningsdelene er talt op fra modellen. Bæreevne kan ikke vurderes ud fra filen."]}


def _fcstd(data: bytes) -> dict:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        info = z.getinfo("Document.xml")
        if info.file_size > 20_000_000:
            raise CadError("Filen er for stor, når den pakkes ud.")
        xml = z.read(info)
    if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:               # FreeCAD skriver dem aldrig; de bruges til angreb på XML-læsere
        raise CadError("Filen indeholder ikke-tilladt XML.")
    import xml.etree.ElementTree as ET
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as e:
        raise CadError("FreeCAD-filen kunne ikke læses.") from e
    types = {o.get("name"): o.get("type", "") for o in root.iter("Object") if o.get("type")}
    labels, dims = {}, []
    for o in root.iter("Object"):
        name = o.get("name")
        for p in o.iter("Property"):
            if p.get("name") == "Label" and (s := p.find("String")) is not None:
                labels[name] = s.get("value", "")
            f = p.find("Float")
            if f is not None and p.get("name") in ("Length", "Width", "Height", "Radius", "Radius1", "Radius2", "Angle", "Thickness"):
                dims.append((name, p.get("name"), float(f.get("value", 0))))
    keep = [n for n, t in types.items() if t.startswith(("Part::", "PartDesign::Body", "Mesh::", "App::Part", "Assembly::"))]
    return {"units": "mm", "parts": [{"name": (labels.get(n) or n)[:80], "count": 1, "size": None} for n in keep[:80]],
            "dimensions": [{"value": round(v, 3), "text": f"{labels.get(n) or n}: {k}", "unit": "°" if k == "Angle" else "mm"} for n, k, v in dims[:80]],
            "facts": [f"{len(keep)} emner i modellen"], "limits": ["3D-formen kan ikke vises her. Eksportér til STL fra FreeCAD for at se den."]}


def compare(a: dict, b: dict) -> list[str]:
    """Forskelle mellem to udgaver af en tegning, i ord."""
    out = []
    if a.get("units") != b.get("units"):
        out.append(f"Måleenhed: {a.get('units') or 'ukendt'} → {b.get('units') or 'ukendt'}")
    if a.get("size") and b.get("size") and a["size"] != b["size"]:
        out.append(f"Ydre mål: {' × '.join(f'{x:g}' for x in a['size'])} → {' × '.join(f'{x:g}' for x in b['size'])}")
    pa, pb = ({p["name"]: p.get("count", 1) for p in x.get("parts", [])} for x in (a, b))
    out += [f"Ny del: {n}" for n in pb if n not in pa] + [f"Fjernet del: {n}" for n in pa if n not in pb]
    out += [f"{n}: {pa[n]} → {pb[n]} stk." for n in pa if n in pb and pa[n] != pb[n]]
    da, db = ([d["value"] for d in x.get("dimensions", [])] for x in (a, b))
    new, gone = [x for x in db if x not in da], [x for x in da if x not in db]
    if new or gone:
        out.append(f"Mål ændret: væk {', '.join(f'{x:g}' for x in gone[:10]) or '–'}, nye {', '.join(f'{x:g}' for x in new[:10]) or '–'}")
    ta, tb = set(a.get("texts", [])), set(b.get("texts", []))
    out += [f"Ny tekst: {t}" for t in sorted(tb - ta)[:10]] + [f"Fjernet tekst: {t}" for t in sorted(ta - tb)[:10]]
    return out[:60]


def as_source(cad: dict) -> str:
    """Filens indhold som tekst, så Component Agent kan bruge og citere det."""
    size = f"Ydre mål: {' x '.join(f'{x:g}' for x in cad['size'])} {cad['units']}" if cad.get("size") else ""
    rows = [f"{cad['format']}-fil {cad['name']}", size, *cad["facts"], *(f"Del: {p['name']} ({p['count']} stk.)" for p in cad["parts"][:60]),
            *(f"{x['parent']} består af {x['count']} x {x['child']}" for x in cad["assembly"][:80]),
            *(f"Mål: {d['text']} {d['value']:g} {d['unit']}".replace("  ", " ") for d in cad["dimensions"][:60]), *(f"Tekst: {t}" for t in cad["texts"][:60])]
    return "\n".join(r for r in rows if r)
