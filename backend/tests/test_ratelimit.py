"""Tests af rate limiting-middlewaren mod en minimal ASGI-app (ingen FastAPI nødvendig)."""
import asyncio

from app.core.ratelimit import DEFAULT_RULES, RateLimitMiddleware, Rule, SlidingWindow


async def ok_app(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"ok"})


def call(mw, path, method="POST", ip="1.1.1.1"):
    sent = []

    async def send(msg):
        sent.append(msg)

    asyncio.run(mw({"type": "http", "path": path, "method": method, "client": (ip, 1234)}, None, send))
    start = sent[0]
    return start["status"], dict(start["headers"])


def test_login_is_limited_per_ip():
    mw = RateLimitMiddleware(ok_app, window=SlidingWindow())
    for _ in range(10):
        assert call(mw, "/api/auth/login")[0] == 200
    status, headers = call(mw, "/api/auth/login")
    assert status == 429 and int(headers[b"retry-after"]) >= 1
    assert call(mw, "/api/auth/login", ip="2.2.2.2")[0] == 200   # anden IP påvirkes ikke
    assert call(mw, "/api/auth/me", method="GET")[0] == 200       # andre endpoints har egen kvote


def test_health_and_preflight_are_never_limited():
    mw = RateLimitMiddleware(ok_app, rules=(Rule("/api/", ((1, 60),)),))
    for _ in range(5):
        assert call(mw, "/api/health", method="GET")[0] == 200
        assert call(mw, "/api/chat", method="OPTIONS")[0] == 200


def test_first_matching_rule_wins():
    paths = [r.prefix for r in DEFAULT_RULES]
    assert paths.index("/api/auth/login") < paths.index("/api/")  # specifikke regler før den generelle


def test_sliding_window_expires():
    w = SlidingWindow()
    lim = ((2, 10.0),)
    assert w.hit("k", lim, now=0) == 0 and w.hit("k", lim, now=1) == 0
    assert w.hit("k", lim, now=2) > 0
    assert w.hit("k", lim, now=10.5) == 0


def test_multiple_windows():
    w = SlidingWindow()
    lim = ((3, 1.0), (4, 100.0))
    for t in (0, 0.1, 0.2):
        assert w.hit("k", lim, now=t) == 0
    assert w.hit("k", lim, now=0.3) > 0       # minut-loft
    assert w.hit("k", lim, now=1.5) == 0      # sekundvinduet er udløbet
    assert w.hit("k", lim, now=2.0) > 0       # men time-loftet (4) er nået


def test_non_http_passes_through():
    called = []

    async def app(scope, receive, send):
        called.append(scope["type"])
    asyncio.run(RateLimitMiddleware(app)({"type": "websocket", "path": "/api/x"}, None, None))
    assert called == ["websocket"]
