import base64
import io

from app.services import geodk as G
from app.services import dossier as D


def test_pick_typename_prefers_current_building_layer():
    cap = "<Name>GEODKV:bygning_hist</Name><Name>GEODKV:bygning_current</Name><Name>GEODKV:bygningspunkt_current</Name><Name>GEODKV:vejmidte_current</Name>"
    assert G.pick_typename(cap) == "GEODKV:bygning_current"
    assert G.pick_typename("<Name>gdk60:Bygning</Name>") == "gdk60:Bygning"
    assert G.pick_typename("<Name>x:vej</Name>") is None


def test_parse_buildings_geojson():
    gj = {"features": [
        {"id": "b1", "properties": {"bygningstype": "Bygning", "BBRUUID": "u-1"}, "geometry": {"type": "Polygon", "coordinates": [[[0, 0, 5], [14, 0, 5], [14, 9, 5], [0, 9, 5], [0, 0, 5]]]}},
        {"id": "b2", "properties": {"bygningstype": "Drivhus"}, "geometry": {"type": "MultiPolygon", "coordinates": [[[[20, 0], [24, 0], [24, 3], [20, 3], [20, 0]]]]}},
        {"id": "b3", "properties": {}, "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}}]}
    b = G.parse_buildings(gj)
    assert len(b) == 2 and b[0]["areal"] == 126 and len(b[0]["ring"]) == 4 and b[0]["bbr_uuid"] == "u-1"
    assert b[1]["osm_type"] == "greenhouse" and b[0]["kilde"] == "GeoDanmark"


def test_pack_heights_and_gtiff():
    from PIL import Image
    im = Image.new("F", (4, 2)); im.putdata([40.0, 40.2, 45.5, 46.0, 40.1, -9999.0, 44.0, 40.0])
    buf = io.BytesIO(); im.save(buf, format="TIFF")
    w, h, vals = G.parse_gtiff(buf.getvalue())
    assert (w, h) == (4, 2) and abs(vals[2] - 45.5) < 1e-6
    data, base = G.pack_heights(vals, [40.0] * 8)
    raw = base64.b64decode(data)
    assert base == 40.0 and raw[0] == 0 and raw[2] == 55 and raw[3] == 60 and raw[5] == 0


def test_merge_sources_borrows_house_number_from_osm():
    gdk = [{"ring": [[0, 0], [14, 0], [14, 9], [0, 9]], "areal": 126, "osm_type": "yes", "husnr": None, "vej": None, "kilde": "GeoDanmark"}]
    osm = [{"ring": [[1, 1], [13, 1], [13, 8], [1, 8]], "areal": 84, "osm_type": "house", "husnr": "31", "vej": "danmarksgade", "etager": 1, "tagform": None}]
    m = D.merge_sources(gdk, osm)
    assert m[0]["husnr"] == "31" and m[0]["osm_type"] == "house" and m[0]["areal"] == 126
