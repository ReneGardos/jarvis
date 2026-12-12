"""Tegning → "Importér tegning": en DXF-fil fra et andet CAD-program bliver til en redigerbar tegning (uden AI).

Kør:  python lite/tests/dxf_ui.py [mappe-til-skærmbillede]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})

OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
# Et hus på 6 × 4 m i meter fra "et andet program": lukket polylinje (ydervægge) + én indervæg + rumnavn med ø
POLY = "".join(f"10\n{x}\n20\n{y}\n" for x, y in [(0, 0), (6, 0), (6, 4), (0, 4)])
DXF = ("0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n"
       f"0\nLWPOLYLINE\n8\nA-WALL\n90\n4\n70\n1\n{POLY}"
       "0\nLINE\n8\nA-WALL\n10\n3\n20\n0\n11\n3\n21\n4\n"
       "0\nTEXT\n8\nTEKST\n10\n1\n20\n2\n40\n0.2\n1\nK\\U+00F8kken\n0\nENDSEC\n0\nEOF\n")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        await ctx.add_init_script("""localStorage.setItem('jarvis_backend_token','t');
          localStorage.setItem('jarvis_backend_user', JSON.stringify({id:1, role:'super_admin', email:'r@x', name:'René'}));
          localStorage.setItem('jarvis_device_account','1'); localStorage.setItem('jarvis_onboarded','1');
          const s = JSON.parse(localStorage.getItem('jarvis_settings')||'{}'); s.onboarded = true; s.name = 'René'; localStorage.setItem('jarvis_settings', JSON.stringify(s));""")
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}

        async def api(route):
            if route.request.method == "OPTIONS":
                return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
            u = urlsplit(route.request.url).path
            if u in ("/api/auth/me", "/api/me"):
                return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "r@x", "name": "René", "role": "super_admin"}))
            if u.startswith("/api/sync"):
                return await route.abort()
            if u in ("/api/jobs", "/api/agent-registry", "/api/custom-agents") or "registry" in u:
                return await route.fulfill(status=200, headers=h, body="[]")
            return await route.fulfill(status=200, headers=h, body=json.dumps({"items": []}))
        await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
        await page.route(BASE + "**", serve)
        await page.route(API + "/**", api)
        await page.goto(BASE + "index.html")
        await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
        await page.evaluate("import('./app.js').then(m => m.go('tegning'))")
        await page.wait_for_selector("#cadPhotoFile", state="attached", timeout=20000)
        accept = await page.get_attribute("#cadPhotoFile", "accept")
        assert ".dxf" in accept and ".pdf" in accept, accept
        await page.set_input_files("#cadPhotoFile", files=[{"name": "hus.dxf", "mimeType": "image/vnd.dxf", "buffer": DXF.encode()}])
        await page.wait_for_function("/vægge/.test(document.querySelector('#cadMsg')?.textContent || '')", timeout=15000)
        msg = await page.inner_text("#cadMsg")
        assert "5 vægge (4 ydervægge)" in msg and "hus.dxf" in msg, msg
        # Modellen er gemt som den aktuelle tegning: 6 × 4 m, indervæg midt i, rumnavnet med ø
        m = await page.evaluate("import('./core.js').then(c => c.state.settings.cadModel || null)")
        assert m and m.get("source") == "dxf", m
        if m:
            assert any(w["type"] == "int" and w["x1"] == 3000 for w in m["walls"]), m["walls"]
            assert [l["text"] for l in m["labels"]] == ["Køkken"], m["labels"]
        if OUT:
            OUT.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=str(OUT / "dxf-import.png"))
        await b.close()
        assert not errors, errors
        print("OK dxf-import")

asyncio.run(main())
