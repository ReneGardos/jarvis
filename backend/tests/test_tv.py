"""Rene funktioner i fjernsyn-som-skærm (uden database)."""
import asyncio
from datetime import timedelta

from app.services import tv as T


def test_codes_are_readable_and_normalized():
    codes = {T.new_code() for _ in range(300)}
    assert len(codes) > 290 and all(len(c) == 6 and not set(c) & set("0O1ILS5B8") for c in codes)
    assert T.normalize_code(" ab-c 2 3d ") == "ABC23D" and T.normalize_code(None) == ""
    assert T.new_secret().startswith("jtv_") and T.sha("a") != T.sha("b") and len(T.sha("a")) == 64


def test_tv_name():
    assert T.tv_name("Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) AppleWebKit/537.36") == "Samsung-fjernsyn"
    assert T.tv_name("Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/108") == "LG-fjernsyn"
    assert T.tv_name("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36") == "Chrome på Windows"
    assert T.tv_name("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18 Safari/605.1.15") == "Safari på Mac"
    assert T.tv_name("", "  Stuen   stor  ") == "Stuen stor" and T.tv_name("") == "Browser"


def test_messages_are_cleaned():
    out = T.clean_msgs([{"k": "move", "dx": 3, "dy": -2.5, "evil": {"a": 1}, "list": [1]}, {"k": "exec", "v": "rm"}, "x", {"k": "text", "v": "æ" * 50000},
                        {"k": "scroll", "dy": float("nan"), "dx": float("inf")}, {"k": "cam", "on": True, "why": None}, {"dx": 1}])
    assert out[0] == {"k": "move", "dx": 3, "dy": -2.5} and len(out[1]["v"]) == T.MAX_MSG and out[2] == {"k": "scroll"} and out[3] == {"k": "cam", "on": True, "why": None}
    assert len(out) == 4 and T.clean_msgs({"k": "tap"}) == [] and len(T.clean_msgs([{"k": "tap"}] * 500)) == 80


def test_online_and_dict():
    class L:
        id, name, phone, status, linked_at = 4, "Stue", "iPhone", "linked", None
        seen_at = T.now() - timedelta(seconds=5)
    assert T.link_dict(L)["online"] is True and T.is_online(T.now() - timedelta(minutes=2)) is False and T.is_online(None) is False


def test_hub_wakes_the_waiter():
    async def go():
        h = T.Hub()
        assert await h.wait(1, "tv", 0.01) is False
        h.ring(1, "tv")
        assert await h.wait(1, "tv", 0.01) is True and await h.wait(1, "ctl", 0.01) is False
    asyncio.run(go())


def test_cast_helpers():
    ok = ["https://renegardos.github.io", "http://localhost:3000"]
    assert T.base_ok("https://renegardos.github.io/jarvis/", ok) and T.base_ok("http://localhost:3000/", ok)
    for bad in ("https://renegardos.github.io.evil.dk/jarvis/", "https://evil.dk/", "https://renegardos.github.io/jarvis", "https://renegardos.github.io/jarvis/#x/",
                "https://renegardos.github.io@evil.dk/", "javascript:alert(1)/", "", "https://renegardos.github.io/a b/"):
        assert not T.base_ok(bad, ok), bad
    assert T.tv_page("https://renegardos.github.io/jarvis/", 7, "jtv_abc") == "https://renegardos.github.io/jarvis/tv.html#s=7.jtv_abc"
    assert T.page_way(["dlna", "cast"]) == "Chromecast" and T.page_way(["lg", "dlna"]) == "LG" and T.page_way(["samsung"]) == "Samsung" and T.page_way(["dlna", "airplay"]) == "" and T.page_way(None) == ""
