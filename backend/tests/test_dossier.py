"""Ejendomsmappe: parsere og vurderinger uden netværk."""
from app.services import dossier as D


def test_buildings_decode_codes_and_sort():
    b = D.parse_buildings([
        {"byg021BygningensAnvendelse": "910", "byg041BebyggetAreal": 24},
        {"byg021BygningensAnvendelse": {"kode": "120"}, "byg026Opfoerelsesaar": 1972, "byg039BygningensSamledeBoligAreal": 142, "byg041BebyggetAreal": 142,
         "byg054AntalEtager": 1, "byg032YdervaeggensMateriale": "1", "byg033Tagdaekningsmateriale": "3", "byg056Varmeinstallation": "2", "byg057Opvarmningsmiddel": "3"},
    ])
    assert b[0]["anvendelse"] == "Fritliggende enfamiliehus" and b[0]["ydervaeg"] == "Mursten" and b[0]["braendsel"] == "Olie"
    assert b[0]["asbest"] is True and b[1]["anvendelse"] == "Garage"


def test_polygon_wkt_and_area():
    p = D.parse_wkt_polygon("POLYGON((0 0, 20 0, 20 40, 0 40, 0 0))")
    assert p[0] == [0.0, 0.0] and round(D.polygon_area(p)) == 800
    assert D.parse_wkt_polygon({"type": "Polygon", "coordinates": [[[0, 0], [10, 0], [10, 10], [0, 0]]]})[1] == [10.0, 0.0]
    assert D.parse_wkt_polygon("noget andet") is None


def test_geo_parsers_and_soil():
    assert D.parse_jordart({"features": [{"attributes": {"jordart": "Moræneler"}}]}) == "Moræneler"
    assert D.jordart_vurdering("Moræneler")["niveau"] == "lav" and D.jordart_vurdering("Tørv")["niveau"] == "høj"
    assert D.parse_noise({"features": [{"properties": {"db_low": 55}}, {"properties": {"noise_in": 3}}]}) == 65
    assert D.parse_dkjord({"features": [{"properties": {"Lokalitetsnr": "751-001", "Lokalitetsnavn": "Tidl. tank"}}]})[0]["nr"] == "751-001"


def test_documents_and_summary():
    docs = D.documents({"adresse": "Skovvej 4, 8800 Viborg", "postnr": "8800"}, {"ejerlavskode": "620551", "matrikelnr": "9h"},
                       {"lokalplan": {"nr": "123", "navn": "Skovvej", "link": "https://dokument.plandata.dk/x.pdf"}}, "Viborg")
    titles = [x["titel"] for x in docs]
    assert any("Jordforureningsattest" in t for t in titles) and any("kloak" in t.lower() for t in titles) and docs[0]["url"].endswith(".pdf")
    v = D.summarize({"byggeret": {"rest_m2": 60, "bebygpct": 30, "kilde": "BR18-standard"}, "geo": {"forurening": [{"nr": 1}], "stoej_db": 63},
                     "bygninger": [{"opfoert": 1965, "asbest": False, "braendsel": "Olie"}], "plan": {}, "salg": {"marked": {"median_kvm_pris": 21000, "antal": 30}}})
    txt = " ".join(x["tekst"] for x in v)
    assert "60 m²" in txt and "forurening" in txt and "63 dB" in txt and "olietank" in txt and "21.000" in txt


def test_overpass_and_classify():
    to_utm = lambda lat, lon: (lon * 1000, lat * 1000)   # noqa: E731 – simpel test-projektion
    body = {"elements": [
        {"type": "way", "id": 1, "tags": {"building": "house"}, "geometry": [{"lat": 0, "lon": 0}, {"lat": 0, "lon": 0.012}, {"lat": 0.008, "lon": 0.012}, {"lat": 0.008, "lon": 0}, {"lat": 0, "lon": 0}]},
        {"type": "way", "id": 2, "tags": {"building": "yes"}, "geometry": [{"lat": 0.012, "lon": 0}, {"lat": 0.012, "lon": 0.006}, {"lat": 0.016, "lon": 0.006}, {"lat": 0.016, "lon": 0}, {"lat": 0.012, "lon": 0}]},
        {"type": "way", "id": 3, "tags": {"building": "shed"}, "geometry": [{"lat": 0.2, "lon": 0.2}, {"lat": 0.2, "lon": 0.203}, {"lat": 0.203, "lon": 0.203}, {"lat": 0.2, "lon": 0.2}]},
    ]}
    b = D.parse_overpass(body, to_utm)
    assert len(b) == 3 and b[0]["areal"] == 96 and len(b[0]["ring"]) == 4
    grund = [[-5, -5], [20, -5], [20, 20], [-5, 20]]
    fp = D.classify_footprints(b, 5, 4, grund, [{"anvendelse": "Garage", "anvendelse_kode": "910", "bebygget_m2": 22}])
    assert fp["hus"]["id"] == 1 and fp["hus"]["type"] == "Hus"
    assert [u["id"] for u in fp["udhuse"]] == [2] and fp["udhuse"][0]["type"] == "Garage"
    assert D.point_in_poly(1, 1, grund) and not D.point_in_poly(30, 1, grund)
    assert D.aerial_bbox(100, 200, 40) == [60, 160, 140, 240]


def test_pick_archive():
    res = [{"title": "Bolius: find tegninger", "url": "https://www.bolius.dk/byggesag-x"},
           {"title": "WebLager – Viborg Kommune", "url": "https://weblager.dk/public/municipality/791/45/search/all"},
           {"title": "Byggesagsarkiv", "url": "https://viborg.dk/borger/byggesagsarkiv"},
           {"title": "WebLager igen", "url": "https://weblager.dk/public/other"}]
    a = D.pick_archive(res, "Viborg")
    assert [x["system"] for x in a] == ["Weblager", "Kommunen"]
    assert D.pick_archive([], "Viborg") == []


def test_dawa_and_housenumber_match():
    from app.services import property as P, dossier as D
    g = P.parse_dawa([{"betegnelse": "Danmarksgade 31, 7430 Ikast", "x": 9.16, "y": 56.14, "postnr": "7430", "postnrnavn": "Ikast", "kommunekode": "0756"}])
    assert g["kommune"] == "Ikast-Brande" and g["praecis"] and g["lat"] == 56.14
    assert P.parse_dawa([]) is None
    assert D.split_address("Danmarksgade 31, 7430 Ikast") == ("danmarksgade", "31")
    assert D.split_address("H.C. Andersens Vej 12 B, Odense") == ("h.c. andersens vej", "12b")
    sq = lambda x0, y0, s: [[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s]]
    blds = [{"ring": sq(0, 0, 14), "areal": 196, "osm_type": "house", "husnr": "33", "vej": "danmarksgade"},
            {"ring": sq(30, 0, 10), "areal": 100, "osm_type": "house", "husnr": "31", "vej": "danmarksgade"}]
    fp = D.classify_footprints(blds, 7, 7, None, [], "Danmarksgade 31, 7430 Ikast")
    assert fp["hus"]["husnr"] == "31"


def test_split_query_and_photon_pick():
    from app.services import property as P
    assert P.split_query("Denmarksgade 31, 7430 Ikast") == {"vej": "Denmarksgade", "nr": "31", "postnr": "7430", "by": "Ikast"}
    assert P.split_query("H.C. Andersens Vej 12B Odense")["nr"] == "12B"
    feats = {"features": [
        {"properties": {"countrycode": "DK", "street": "Danmarksgade", "housenumber": "13", "postcode": "9000", "city": "Aalborg"}, "geometry": {"coordinates": [9.9, 57.0]}},
        {"properties": {"countrycode": "DK", "street": "Danmarksgade", "housenumber": "31", "postcode": "7430", "city": "Ikast"}, "geometry": {"coordinates": [9.16, 56.14]}},
        {"properties": {"countrycode": "DE", "name": "Dänemark"}, "geometry": {"coordinates": [10, 54]}}]}
    r = P.parse_photon(feats, "7430", "31")
    assert r["by"] == "Ikast" and r["praecis"] and r["vej"] == "Danmarksgade"
    assert P.parse_photon({"features": []}) is None


def test_geocode_fixes_misspelled_street(monkeypatch):
    import asyncio
    from app.services import property as P
    calls = []
    async def fake_get(url, params=None, ttl=0, as_json=False):
        calls.append((url, dict(params or {})))
        q = (params or {}).get("q", "")
        if "nominatim" in url:
            if "Danmarksgade 31" in q:
                return [{"lat": "56.14", "lon": "9.16", "display_name": "Danmarksgade 31, 7430 Ikast", "address": {"postcode": "7430", "city": "Ikast"}}]
            return []
        if "photon" in url:
            if q.startswith("Denmarksgade 7430"):
                return {"features": [{"properties": {"countrycode": "DK", "street": "Danmarksgade", "postcode": "7430", "city": "Ikast"}, "geometry": {"coordinates": [9.16, 56.14]}}]}
            return {"features": []}
        raise RuntimeError("401 Unauthorized")
    monkeypatch.setattr(P, "_get", fake_get)
    monkeypatch.delenv("DATAFORSYNINGEN_TOKEN", raising=False)
    r = asyncio.run(P.geocode("Denmarksgade 31, 7430 Ikast"))
    assert r["by"] == "Ikast" and "Danmarksgade" in r.get("note", "")
    assert not any("dataforsyningen" in u for u, _ in calls)


def test_utm_roundtrip_and_mercator():
    from app.services import property as P, dossier as D
    for lat, lon in [(56.1385, 9.1606), (55.676, 12.568), (57.05, 9.92), (54.9, 8.4)]:
        e, n = P.wgs84_to_utm32(lat, lon)
        la, lo = D.utm32_to_wgs84(e, n)
        assert abs(la - lat) < 1e-6 and abs(lo - lon) < 1e-6
    x, y = D.merc(0, 0)
    assert abs(x) < 1e-6 and abs(y) < 1e-6


def test_stitch_tiles_and_aerial_fallback(monkeypatch):
    import asyncio, io
    from PIL import Image
    from app.services import dossier as D

    class Res:
        def __init__(self, ok, content=b"", ctype="image/jpeg"):
            self.ok, self.content, self.headers = ok, content, {"content-type": ctype}
        def raise_for_status(self):
            if not self.ok:
                raise RuntimeError("Server error '500 '")
    tile = io.BytesIO(); Image.new("RGB", (256, 256), (90, 120, 70)).save(tile, "JPEG")

    class Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def get(self, url, params=None, headers=None):
            return Res(True, tile.getvalue()) if "/tile/" in url else Res(False)
    import sys, types
    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(AsyncClient=Client))
    out = asyncio.run(D.aerial(509579.35, 6222184.2, 40, 768))
    assert out["data"].startswith("data:image/jpeg;base64,") and "fliser" in out["kilde"] and out["skarp"] is False and out["bbox"][0] == 509539.35
    img = Image.open(io.BytesIO(__import__("base64").b64decode(out["data"].split(",")[1])))
    assert img.size == (768, 768)


def test_harvest_and_pick_plan_images():
    from app.services import dossier as D
    case = {"images": [{"imageSources": [{"url": "https://images.boligsiden.dk/images/case/1/600x400/a.webp"}, {"url": "https://images.boligsiden.dk/images/case/1/1440x960/a.webp"}]}],
            "floorPlans": [{"url": "https://images.boligsiden.dk/images/case/1/1440x960/plan.webp"}], "text": "ikke en url", "link": "https://www.boligsiden.dk/x"}
    imgs = D.harvest_images(case, "case")
    assert any(i["plan"] for i in imgs) and not any("boligsiden.dk/x" == i["url"][-14:] for i in imgs)
    r = D.pick_plan_images(imgs)
    assert r["plantegninger"] == ["https://images.boligsiden.dk/images/case/1/1440x960/plan.webp"]
    assert r["andre"] == ["https://images.boligsiden.dk/images/case/1/1440x960/a.webp"]


def test_pick_house_uses_bbr_area_when_point_is_on_street():
    from app.services import dossier as D
    sq = lambda x0, y0, w, h: [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]
    blds = [{"ring": sq(0, 10, 9, 7), "areal": 63, "osm_type": "garage"},          # tættest på vejen
            {"ring": sq(-20, 14, 14, 9), "areal": 126, "osm_type": "house"},        # huset (BBR 126 m²)
            {"ring": sq(25, 12, 16, 12), "areal": 192, "osm_type": "house"}]        # naboens større hus
    fp = D.classify_footprints(blds, 4, 0, None, [{"anvendelse": "Fritliggende enfamiliehus", "anvendelse_kode": "120", "bebygget_m2": 126}], "Vej 3, 7430 Ikast")
    assert fp["hus"]["areal"] == 126


def test_harvest_facts_and_docs():
    case = {"address": {"livingArea": 126, "lotArea": "812", "numberOfRooms": 5, "buildings": [{"yearBuilt": 1962, "numberOfFloors": 1}]},
            "documents": [{"url": "https://m.dk/sag/123/salgsopstilling.pdf"}, {"url": "https://m.dk/img/1.jpg"}]}
    f = D.harvest_facts(case)
    assert f["boligareal"] == 126 and f["grundareal"] == 812 and f["vaerelser"] == 5 and f["byggeaar"] == 1962 and f["etager"] == 1
    assert D.harvest_docs(case) == ["https://m.dk/sag/123/salgsopstilling.pdf"]


def test_bbr_punkt_vaelger_det_rigtige_hus():
    """Naboens hus har samme størrelse og husnummer-tag mangler: BBR's eget punkt for huset afgør det."""
    from app.services import dossier as D
    assert D.parse_wkt_point("POINT(512345.67 6234567.8)") == [512345.67, 6234567.8]
    assert D.parse_wkt_point("POINT Z (1 2 3)") == [1.0, 2.0]
    assert D.parse_wkt_point({"type": "Point", "coordinates": [3, 4]}) == [3.0, 4.0]
    assert D.parse_wkt_point(None) is None and D.parse_wkt_point("POLYGON((0 0,1 0,1 1))") is None
    assert D.parse_buildings([{"byg021BygningensAnvendelse": "120", "byg404Koordinat": "POINT(10 20)"}])[0]["punkt"] == [10.0, 20.0]
    sq = lambda x0, y0, w, h: [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]
    nabo = {"ring": sq(0, 8, 12, 10), "areal": 120, "osm_type": "house"}               # adressepunktet ligger tættest på naboen
    hus = {"ring": sq(-30, 8, 12, 10), "areal": 120, "osm_type": "house"}
    garage = {"ring": sq(-14, 10, 6, 6), "areal": 36, "osm_type": "garage"}
    bbr = [{"anvendelse": "Fritliggende enfamiliehus", "anvendelse_kode": "120", "bebygget_m2": 120, "bolig_m2": 120, "punkt": [-24, 13]},
           {"anvendelse": "Garage", "anvendelse_kode": "910", "bebygget_m2": 36, "punkt": [-11, 13]}]
    assert D.main_bbr_point(bbr) == [-24, 13]
    fp = D.classify_footprints([nabo, hus, garage], 2, 0, None, bbr, "Vej 3, 7430 Ikast")
    assert fp["hus"]["ring"] == hus["ring"]
    # uden punkt: som før (ingen ændring for ældre data)
    assert D.main_bbr_point([{"anvendelse_kode": "120", "bebygget_m2": 120}]) is None


def test_parse_osm_map_builds_rings_and_borrows_house_numbers():
    body = {"elements": [
        {"type": "node", "id": 1, "lat": 56.0, "lon": 9.0}, {"type": "node", "id": 2, "lat": 56.0, "lon": 9.0002}, {"type": "node", "id": 3, "lat": 56.0001, "lon": 9.0002}, {"type": "node", "id": 4, "lat": 56.0001, "lon": 9.0},
        {"type": "node", "id": 9, "lat": 56.00005, "lon": 9.0001, "tags": {"addr:housenumber": "31", "addr:street": "Danmarksgade"}},
        {"type": "way", "id": 100, "nodes": [1, 2, 3, 4, 1], "tags": {"building": "house"}},
        {"type": "way", "id": 101, "nodes": [1, 2, 77], "tags": {"building": "yes"}},
        {"type": "way", "id": 102, "nodes": [1, 2], "tags": {"highway": "residential"}}]}
    to_utm = lambda la, lo: ((lo - 9.0) * 62000, (la - 56.0) * 111320)
    b = D.parse_osm_map(body, to_utm)
    assert len(b) == 1 and b[0]["id"] == 100 and len(b[0]["ring"]) == 4 and 120 < b[0]["areal"] < 150
    assert b[0]["husnr"] == "31" and b[0]["vej"] == "danmarksgade" and b[0]["osm_type"] == "house"


def test_boligsiden_bygninger_uden_bbr():
    from app.services.dossier import parse_boligsiden_buildings, house_area_bbr
    a = {"buildings": [{"buildingName": "Udhus", "totalArea": 49}, {"buildingName": "Fritliggende enfamiliehus", "totalArea": 99, "housingArea": 99, "numberOfFloors": 1, "yearBuilt": 1965},
                       {"buildingName": "Garage", "totalArea": 14}, {"buildingName": "Tom"}]}
    b = parse_boligsiden_buildings(a)
    assert [x["anvendelse_kode"] for x in b] == ["120", "930", "910"]
    assert b[0]["bebygget_m2"] == 99 and b[0]["bolig_m2"] == 99 and b[1]["bebygget_m2"] == 49 and b[1]["bolig_m2"] is None
    assert house_area_bbr(b) == 99
    # hus i to plan: det samlede areal er ikke grundplanen
    assert parse_boligsiden_buildings({"buildings": [{"buildingName": "Villa", "totalArea": 180, "housingArea": 180, "numberOfFloors": 2}]})[0]["bebygget_m2"] is None
    assert parse_boligsiden_buildings({}) == [] and parse_boligsiden_buildings({"buildings": "x"}) == []


def test_arkiv_vaelger_den_skarpeste_aargang(monkeypatch):
    """Nyeste årgang er uskarp, en ældre er skarp: den ældre bruges, med årgang i kilden. Er ingen tydeligt skarpere, beholdes den nyeste."""
    import asyncio, io, sys, types
    from PIL import Image, ImageFilter
    from app.services import dossier as D
    skarp = Image.effect_noise((256, 256), 70).convert("RGB"); slor = skarp.filter(ImageFilter.GaussianBlur(4))
    jpg = lambda im: (lambda b: (im.save(b, "JPEG", quality=92), b.getvalue())[1])(io.BytesIO())
    assert D.skarphed(skarp) > 5 * D.skarphed(slor) and D.skarphed(Image.new("RGB", (64, 64), (9, 9, 9))) == 0
    foto = {"30": jpg(slor), "20": jpg(skarp), "10": jpg(slor)}; kald = []

    class Res:
        def __init__(self, content=b"", js=None, ok=True): self.content, self.js, self.ok, self.headers = content, js, ok, {"content-type": "image/jpeg"}
        def json(self): return self.js
        def raise_for_status(self):
            if not self.ok: raise RuntimeError("fejl")

    class Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def get(self, url, params=None, headers=None):
            kald.append(url)
            if "waybackconfig" in url:
                return Res(js={n: {"itemTitle": f"World Imagery (Wayback 20{y}-05-01)"} for n, y in (("40", 26), ("30", 25), ("20", 22), ("10", 18))})
            if "/tilemap/" in url:   # udgave 40 har ikke nyt foto her: flisen kommer fra 30
                nr = url.split("/tilemap/")[1].split("/")[0]; return Res(js={"data": [1], "select": [30]} if nr == "40" else {"data": [1]})
            if "/WMTS/" in url:
                return Res(foto[url.split("/tile/")[1].split("/")[0]])
            return Res(jpg(slor))
    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(AsyncClient=Client))
    monkeypatch.setattr(D, "_arkiv", {"liste": [], "valg": {}})
    ud = asyncio.run(D.aerial(509579.35, 6222184.2, 40, 512))
    assert ud["arkiv"] == "2022-05-01" and "2022-05-01" in ud["kilde"] and ud["skarp"] is False and sum("/tilemap/" in u for u in kald) == 3
    foto["20"] = foto["30"]; monkeypatch.setattr(D, "_arkiv", {"liste": [], "valg": {}})
    ud = asyncio.run(D.aerial(509579.35, 6222184.2, 40, 512))
    assert "arkiv" not in ud and ud["kilde"].startswith("Luftfoto: Esri World Imagery (")
