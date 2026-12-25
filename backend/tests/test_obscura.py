"""Serverbrowseren Obscura: rene funktioner, glibc-reserven og (når filen kan hentes) et rigtigt kørsels-forløb mod en lokal side."""
from __future__ import annotations

import asyncio
import functools
import http.server
import os
import socketserver
import threading

import pytest

from app.tools import obscura as O

JS_PAGE = b"""<!doctype html><html><head><title>JS-side</title></head><body><div id="app">Indl\xc3\xa6ser</div>
<script>setTimeout(()=>{document.getElementById('app').innerHTML='<h1>Villa til salg</h1><p>Kongevejen 3, 8800 Viborg</p>'+
'<p>Pris: 2.495.000 kr.</p><a href="https://example.com/b">Se mere</a>';document.title='Bolig 8800'},200)</script></body></html>"""


def run(coro):
    return asyncio.new_event_loop().run_until_complete(coro)


def test_command_is_read_only_and_never_stealth():
    c = O.command(["obscura"], "https://example.com", dump="markdown", selector="main", wait=2)
    assert c[:4] == ["obscura", "--obey-robots", "--user-agent", O.UA]
    assert c[4:6] == ["fetch", "https://example.com"] and ["--dump", "markdown"] == c[c.index("--dump"):c.index("--dump") + 2]
    assert "--stealth" not in c and "--allow-private-network" not in c
    assert "--screenshot" in O.command(["o"], "https://x.dk", screenshot="/tmp/a.png")
    assert O.command(["o"], "https://x.dk", eval_js="document.title")[-2:] == ["--eval", "document.title"]
    assert O.command(["o"], "https://x.dk", timeout=999)[O.command(["o"], "https://x.dk", timeout=999).index("--timeout") + 1] == "60"
    with pytest.raises(ValueError):
        O.command(["o"], "file:///etc/passwd")
    with pytest.raises(ValueError):
        O.command(["o"], "https://x.dk", dump="cookies")          # cookies/sessionsnøgler udleveres aldrig


def test_clean_text_title_and_render_decision():
    out = 'Fetching https://x.dk/...\nPage loaded: https://x.dk/ - "Bolig 8800"\nVilla\n\n\n\nPris 1 kr.'
    assert O.clean_text(out) == "Villa\n\nPris 1 kr." and O.page_title(out) == "Bolig 8800"
    assert O.needs_render("<div id=\"root\"></div>", "")
    assert O.needs_render("<noscript>Please enable JavaScript</noscript>" + "x" * 50, "Indhold " * 60)
    assert not O.needs_render("<p>…</p>", "Lang artikel " * 300)
    assert O.glibc_error("/lib64/libm.so.6: version `GLIBC_2.35' not found (required by obscura)")
    assert not O.glibc_error("Error: Failed to navigate")


def test_listing_urls_and_postnr():
    from app.services import boligkort as BK
    assert BK.listing_urls("8800")[0] == ("Boligsiden", "https://www.boligsiden.dk/postnummer/8800/tilsalg")
    assert BK.postnr_of("Viborg 8800") == "8800" and BK.postnr_of("Viborg") == ""
    with pytest.raises(ValueError):
        BK.listing_urls("88")


def test_falls_back_to_own_glibc_when_the_server_is_too_old(monkeypatch, tmp_path):
    calls = []
    fake = tmp_path / "obscura"
    fake.write_text("x")
    (tmp_path / "glibc").mkdir()
    (tmp_path / "glibc" / "ld-linux-x86-64.so.2").write_text("x")

    async def fake_run(cmd, timeout):
        calls.append(cmd)
        if cmd[0] == str(fake):
            return 1, "", f"{fake}: /lib64/libm.so.6: version `GLIBC_2.35' not found (required by {fake})"
        return 0, "obscura 0.2.9", ""
    monkeypatch.setattr(O, "_run", fake_run)
    monkeypatch.setattr(O, "GLIBC", tmp_path / "glibc")
    monkeypatch.setattr(O, "_ready", None)
    monkeypatch.setenv("JARVIS_OBSCURA_PATH", str(fake))
    base = run(O._ensure())
    assert base[0].endswith("ld-linux-x86-64.so.2") and base[1:3] == ["--library-path", str(tmp_path / "glibc")] and base[-1] == str(fake)
    assert O.status()["egen_glibc"] is True and len(calls) == 2
    monkeypatch.setattr(O, "_ready", None)
    monkeypatch.setenv("JARVIS_OBSCURA", "0")
    with pytest.raises(O.Unavailable):
        run(O._ensure())


def test_bad_checksum_is_never_used(monkeypatch, tmp_path):
    import io
    import urllib.request

    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False
    monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: Resp(b"ikke den rigtige fil"))
    with pytest.raises(O.Unavailable, match="kontrolsum"):
        O._download_to(tmp_path / "obscura")
    assert not (tmp_path / "obscura").exists() and not (tmp_path / "obscura.part").exists()


# ------------------------------------------------------------------ rigtig kørsel (hentes fra GitHub i CI)
@pytest.fixture(scope="module")
def site():
    class H(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            if self.path == "/robots.txt":
                body, ctype = b"User-agent: *\nDisallow: /hemmelig\n", "text/plain"
            else:
                body, ctype = JS_PAGE, "text/html; charset=utf-8"
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    srv = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(H))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


def _real_obscura():
    if not O.enabled():
        pytest.skip("Obscura findes ikke til denne maskine")
    try:
        run(O._ensure())
    except O.Unavailable as e:
        if os.environ.get("CI"):
            raise
        pytest.skip(str(e))


def test_real_obscura_reads_javascript_pages_screenshots_and_respects_robots(site):
    _real_obscura()
    r = run(O.fetch(site + "/", allow_private=True))
    assert "Villa til salg" in r["text"] and "2.495.000 kr." in r["text"] and r["engine"] == "obscura"
    assert run(O.evaluate(site + "/", "document.title", allow_private=True)) == "Bolig 8800"
    shot = run(O.screenshot(site + "/", allow_private=True))
    assert shot["png"][:8] == b"\x89PNG\r\n\x1a\n"
    with pytest.raises(PermissionError, match="robots"):
        run(O.fetch(site + "/hemmelig", allow_private=True))
    with pytest.raises(PermissionError):
        run(O.fetch(site + "/"))                                   # intern adresse uden udtrykkelig tilladelse


def test_browser_tool_reads_without_chromium(site, monkeypatch):
    _real_obscura()
    from app.tools.browser import IsolatedBrowser
    monkeypatch.setenv("VERCEL", "1")
    b = IsolatedBrowser(allow_hosts=frozenset({"127.0.0.1"}))
    assert not b.chromium_available()
    r = run(b.read(site + "/"))
    assert r["engine"] == "obscura" and "Villa til salg" in r["text"] and r["links"][0]["href"] == "https://example.com/b"
    assert run(b.screenshot(site + "/"))["bytes"] > 1000
    with pytest.raises(RuntimeError, match="kan kun læse"):
        run(b.act(site + "/", [{"action": "click", "selector": "a"}]))


def test_fetch_url_renders_javascript_pages_automatically(site, monkeypatch):
    _real_obscura()
    from app.tools import web

    async def ok(url):
        return None
    monkeypatch.setattr(web, "assert_public_url", ok)
    real = O.fetch
    monkeypatch.setattr(O, "fetch", lambda url, **k: real(url, **{**k, "allow_private": True}))
    page = run(web.fetch(site + "/"))
    assert page["engine"] == "obscura" and "Kongevejen 3" in page["text"]
    plain = run(web.fetch(site + "/", render="never"))
    assert "Kongevejen" not in plain["text"]
