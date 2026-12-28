"""Officielle danske geodata fra Datafordeleren (frie grunddata – kræver kun API-nøglen `datafordeler_api_key`):
- GeoDanmark bygninger: de opmålte bygningsomrids (det kommunerne selv bruger) – mere præcise og komplette end OpenStreetMap.
- Danmarks Højdemodel (DHM): laserscannet overflade og terræn i 0,4 m net → bygningshøjde, rygningens retning, taghældning.
- GeoDanmark forårs-ortofoto: 10-12,5 cm luftfoto taget lodret – skarpere og mere retvendt end satellitfoto.
Rene parsere testes for sig; nettet kaldes kun i de asynkrone funktioner."""
from __future__ import annotations

import base64
import io
import re
import time
from typing import Any

WFS = "https://wfs.datafordeler.dk/GEODKV/GEODKV_WFS/1.0.0/WFS"
WCS = "https://wcs.datafordeler.dk/DHMNedboer/dhm_wcs/1.0.0/WCS"
ORTO = "https://wms.datafordeler.dk/GeoDanmarkOrto/orto_foraar/1.0.0/WMS"
ORTO_FLISER = "https://wmts.datafordeler.dk/GeoDanmarkOrto/orto_foraar_webm/1.0.0/WMTS"
UA = "Mozilla/5.0 (compatible; JarvisEjendom/1.0; +https://renegardos.github.io/jarvis/)"
_cache: dict[str, Any] = {"typename": None, "t": 0.0}


def pick_typename(capabilities: str) -> str | None:
    """Find bygningslaget i GetCapabilities (aktuelle data, ikke historik). Ren funktion."""
    names = re.findall(r"<(?:\w+:)?Name>([^<]+)</(?:\w+:)?Name>", capabilities or "")
    c = [n for n in names if re.search(r"(^|[:_])bygning(_current)?$", n, re.I)]
    c.sort(key=lambda n: (0 if n.lower().endswith("_current") else 1, len(n)))
    return c[0] if c else None


def _area(ring: list[list[float]]) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))) / 2


def parse_buildings(geojson: Any) -> list[dict]:
    """GeoJSON FeatureCollection → samme form som OSM-omridsene (ring i UTM32 uden lukkepunkt). Ren funktion."""
    out = []
    for f in (geojson or {}).get("features") or []:
        g = f.get("geometry") or {}
        polys = [g.get("coordinates")] if g.get("type") == "Polygon" else (g.get("coordinates") or []) if g.get("type") == "MultiPolygon" else []
        p = {str(k).lower(): v for k, v in (f.get("properties") or {}).items()}
        for poly in polys:
            if not poly or len(poly[0]) < 4:
                continue
            ring = [[round(float(c[0]), 2), round(float(c[1]), 2)] for c in poly[0]]
            if ring[0] == ring[-1]:
                ring = ring[:-1]
            if len(ring) < 3 or _area(ring) < 4:
                continue
            typ = str(p.get("bygningstype") or p.get("bygningstypetekst") or "").lower()
            osm_type = "greenhouse" if "drivhus" in typ else "shed" if any(k in typ for k in ("tank", "silo", "andet")) else "yes"
            out.append({"id": f.get("id") or p.get("id_lokalid"), "ring": ring, "areal": round(_area(ring), 1), "osm_type": osm_type, "etager": None, "tagform": None,
                        "husnr": None, "vej": None, "bbr_uuid": p.get("bbruuid") or p.get("bbr_uuid"), "kilde": "GeoDanmark"})
    return out


def parse_gtiff(raw: bytes) -> tuple[int, int, list[float]]:
    """Float-GeoTIFF fra WCS → (bredde, højde, værdier række for række fra nord). Bruger Pillow."""
    from PIL import Image
    im = Image.open(io.BytesIO(raw))
    if im.mode != "F":
        im = im.convert("F")
    return im.width, im.height, list(im.getdata())


def pack_heights(surface: list[float], terrain: list[float]) -> tuple[str, float]:
    """Højde over terræn i decimeter (0-255 → 0-25,5 m) som base64. Manglende data (nodata) bliver 0. Ren funktion."""
    ok = sorted(t for t in terrain if -50 < t < 500)
    base = ok[len(ok) // 2] if ok else 0.0
    b = bytearray(len(surface))
    for i, s in enumerate(surface):
        t = terrain[i] if i < len(terrain) and -50 < terrain[i] < 500 else base
        h = (s - t) if -50 < s < 600 else 0.0
        b[i] = max(0, min(255, round(h * 10)))
    return base64.b64encode(bytes(b)).decode(), round(base, 2)


async def api_key(db) -> str:
    from app.services.salgsdata import _secret
    return await _secret(db, "datafordeler_api_key")


async def buildings(db, x: float, y: float, r: float = 120) -> list[dict]:
    import httpx
    key = await api_key(db)
    if not key:
        raise RuntimeError("mangler Datafordeler API-nøgle")
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}, follow_redirects=True) as c:
        if not _cache["typename"] or time.time() - _cache["t"] > 86400:
            cap = await c.get(WFS, params={"service": "WFS", "version": "2.0.0", "request": "GetCapabilities", "apikey": key})
            cap.raise_for_status()
            _cache.update(typename=pick_typename(cap.text), t=time.time())
        if not _cache["typename"]:
            raise RuntimeError("bygningslaget blev ikke fundet i GeoDanmark-tjenesten")
        res = await c.get(WFS, params={"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": _cache["typename"], "count": "400", "srsName": "urn:ogc:def:crs:EPSG::25832",
                                       "bbox": f"{x - r:.1f},{y - r:.1f},{x + r:.1f},{y + r:.1f},urn:ogc:def:crs:EPSG::25832", "outputFormat": "application/json", "apikey": key})
        res.raise_for_status()
        return parse_buildings(res.json())


async def heights(db, x: float, y: float, r: float = 32, n: int = 128) -> dict:
    """Højde over terræn i et kvadrat om punktet: n × n celler (standard 0,5 m)."""
    import asyncio
    import httpx
    key = await api_key(db)
    if not key:
        raise RuntimeError("mangler Datafordeler API-nøgle")
    bb = [round(x - r, 2), round(y - r, 2), round(x + r, 2), round(y + r, 2)]
    p = {"apikey": key, "SERVICE": "WCS", "REQUEST": "GetCoverage", "VERSION": "1.0.0", "STYLE": "default", "FORMAT": "GTiff", "BBOX": ",".join(map(str, bb)),
         "CRS": "EPSG:25832", "RESPONSE_CRS": "EPSG:25832", "WIDTH": str(n), "HEIGHT": str(n)}
    async with httpx.AsyncClient(timeout=25, headers={"User-Agent": UA}, follow_redirects=True) as c:
        rs, rt = await asyncio.gather(c.get(WCS, params={**p, "COVERAGE": "dhm_overflade"}), c.get(WCS, params={**p, "COVERAGE": "dhm_terraen"}))
    rs.raise_for_status(); rt.raise_for_status()
    w, h, s = parse_gtiff(rs.content)
    _, _, t = parse_gtiff(rt.content)
    data, base = pack_heights(s, t)
    return {"bbox": bb, "n": w, "m": h, "celle": round(2 * r / w, 3), "terraen": base, "dm": data, "kilde": "Danmarks Højdemodel (Klimadatastyrelsen)"}


class OrtoFejl(RuntimeError):
    """Statens luftfoto kom ikke. grund: mangler (ingen nøgle) | afvist (nøglen er forkert, udløbet eller for ny) | fejl."""

    def __init__(self, grund: str, tekst: str):
        super().__init__(tekst); self.grund = grund


def skjul(e: Any) -> str:
    """Fejlteksten uden nøglen: httpx skriver hele adressen i sine fejl, også apikey. Ren funktion."""
    return re.sub(r"(apikey=)[^&\s'\"]+", r"\1…", str(e), flags=re.I)


def _er_foto(res) -> bool:
    return res.headers.get("content-type", "").startswith("image") and len(res.content) >= 2000


async def ortho(db, bb: list[float], size: int = 768, bb3857: list[float] | None = None) -> bytes:
    """Forårs-ortofoto over bb (UTM32). Først WMS; svarer den ikke, hentes de samme fotos som fliser (WMTS)."""
    import httpx
    key = (await api_key(db) or "").strip()
    if not key:
        raise OrtoFejl("mangler", "mangler Datafordeler API-nøgle")
    status = []
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}, follow_redirects=True) as c:
        try:
            res = await c.get(ORTO, params={"apikey": key, "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": "orto_foraar", "STYLES": "", "CRS": "EPSG:25832",
                                            "BBOX": ",".join(map(str, bb)), "WIDTH": str(size), "HEIGHT": str(size), "FORMAT": "image/jpeg"})
            if res.status_code == 200 and _er_foto(res):
                return res.content
            status.append(res.status_code)
        except httpx.HTTPError:
            status.append(0)
        if bb3857 and status[0] not in (401, 403):
            from app.services.dossier import _stitch_tiles
            try:
                return await _stitch_tiles(c, bb3857, size, lambda z, row, col: (ORTO_FLISER, {
                    "service": "WMTS", "request": "GetTile", "version": "1.0.0", "layer": "orto_foraar_webm", "style": "default", "format": "image/jpeg",
                    "tilematrixset": "DFD_GoogleMapsCompatible", "tilematrix": str(z), "tilerow": str(row), "tilecol": str(col), "apikey": key}), 20)
            except httpx.HTTPStatusError as e:
                status.append(e.response.status_code)
            except Exception:  # noqa: BLE001 – en flise kunne ikke læses
                status.append(0)
    if any(k in (401, 403) for k in status):
        raise OrtoFejl("afvist", "Datafordeleren afviste nøglen")
    raise OrtoFejl("fejl", "ortofoto-tjenesten svarede ikke med et billede (" + ", ".join(str(k or "ingen forbindelse") for k in status) + ")")
