"""Rate limiting som ren ASGI-middleware (ingen afhængigheder – testes uden FastAPI).

Glidende vindue pr. klient-IP og regel. Supplerer kontolåsningen i auth.py: kontolås beskytter én konto,
IP-loftet beskytter mod at én angriber prøver mange konti eller overbelaster AI-endpoints.
Hukommelsen er pr. proces – backenden kører som én proces bag Caddy, så det er dækkende her.
"""
from __future__ import annotations

import json
import time
from collections import deque
from dataclasses import dataclass


@dataclass(frozen=True)
class Rule:
    prefix: str
    limits: tuple[tuple[int, float], ...]   # (antal, sekunder), fx ((10, 60), (50, 3600))
    methods: frozenset[str] = frozenset()   # tom = alle metoder


DEFAULT_RULES: tuple[Rule, ...] = (
    Rule("/api/auth/login", ((10, 60), (50, 3600)), frozenset({"POST"})),
    Rule("/api/auth/invite", ((20, 60), (100, 3600)), frozenset({"POST"})),
    Rule("/api/chat", ((60, 60), (1500, 86400))),
    Rule("/api/documents", ((60, 60),)),
    Rule("/api/engineering/", ((40, 60), (400, 3600)), frozenset({"POST"})),      # billeder, AI og søgning; GET (fremskridt) følger den almindelige regel
    Rule("/api/remote/", ((1500, 60),)),                 # levende skærm uden WebSocket: ét kald pr. billede og pr. museklik
    Rule("/api/tv/", ((1500, 60),)),                     # fjernsyn som skærm, når den direkte forbindelse ikke kan bruges: ét kald pr. bevægelse
    Rule("/api/", ((300, 60),)),
    Rule("/s/", ((600, 60),)),                           # hjemmesider på link: en side henter en håndfuld filer
)
EXEMPT = ("/api/health",)


class SlidingWindow:
    def __init__(self, max_keys: int = 20000):
        self.hits: dict[str, deque[float]] = {}
        self.max_keys = max_keys

    def hit(self, key: str, limits: tuple[tuple[int, float], ...], now: float | None = None) -> float:
        """Registrerer et kald. Returnerer 0 hvis tilladt, ellers sekunder til næste tilladte kald."""
        now = time.monotonic() if now is None else now
        q = self.hits.setdefault(key, deque())
        longest = max(w for _, w in limits)
        while q and now - q[0] >= longest:
            q.popleft()
        for n, window in limits:
            inside = [t for t in q if now - t < window]
            if len(inside) >= n:
                return max(0.001, window - (now - inside[0]))
        q.append(now)
        if len(self.hits) > self.max_keys:  # undgå ubegrænset hukommelse
            for k in list(self.hits)[: len(self.hits) // 10]:
                del self.hits[k]
        return 0.0


# Delt vindue for appen (én proces). Tests nulstiller det mellem scenarier med DEFAULT_WINDOW.hits.clear().
DEFAULT_WINDOW = SlidingWindow()


class RateLimitMiddleware:
    def __init__(self, app, rules: tuple[Rule, ...] = DEFAULT_RULES, window: SlidingWindow | None = None):
        self.app, self.rules, self.window = app, rules, window or DEFAULT_WINDOW

    def _rule(self, path: str, method: str) -> Rule | None:
        if path.startswith(EXEMPT) or method == "OPTIONS":
            return None
        for r in self.rules:
            if path.startswith(r.prefix) and (not r.methods or method in r.methods):
                return r
        return None

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            return await self.app(scope, receive, send)
        rule = self._rule(scope.get("path", ""), scope.get("method", "GET"))
        if rule:
            ip = (scope.get("client") or ("ukendt", 0))[0]
            wait = self.window.hit(f"{rule.prefix}|{ip}", rule.limits)
            if wait:
                body = json.dumps({"detail": "For mange forespørgsler – prøv igen om lidt"}).encode()
                await send({"type": "http.response.start", "status": 429, "headers": [
                    (b"content-type", b"application/json"), (b"retry-after", str(int(wait) + 1).encode()),
                    (b"content-length", str(len(body)).encode())]})
                await send({"type": "http.response.body", "body": body})
                return
        await self.app(scope, receive, send)
