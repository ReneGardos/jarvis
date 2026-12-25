"""IntegrationRegistry / handler registry: which task kinds exist, which worker runs them, how risky they are.

Engines register their handlers at import time with @handler(...). The runtime (service.py) never knows engine
details; an engine never touches task state directly – it raises the exceptions from runtime.py instead.
"""
from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from app.infra import runtime as R


@dataclass
class TaskContext:
    """What a handler gets. `checkpoint` survives crashes/restarts: save progress with `await ctx.save(...)`."""
    task_id: int
    user_id: int
    kind: str
    payload: dict
    checkpoint: dict
    attempt: int
    approved: bool
    _save: Callable[[dict], Awaitable[None]] | None = None
    _cancelled: Callable[[], Awaitable[bool]] | None = None
    _log: list = field(default_factory=list)

    async def save(self, **progress) -> None:
        self.checkpoint.update(progress)
        if self._save:
            await self._save(dict(self.checkpoint))

    async def check_cancel(self) -> None:
        if self._cancelled and await self._cancelled():
            raise CancelledByUser()

    def log(self, msg: str) -> None:
        self._log.append(str(msg)[:300])


class CancelledByUser(Exception):
    pass


Handler = Callable[[TaskContext], Awaitable[dict]]


@dataclass(frozen=True)
class HandlerSpec:
    kind: str
    worker: str
    risk: int
    fn: Handler
    description: str
    validate: Callable[[dict], dict] | None = None
    services: tuple[str, ...] = ()           # zero-cost services it needs (app/infra/zerocost.SERVICES)
    timeout_s: int = 300
    max_attempts: int = 3
    local_only: bool = False                 # needs the Mac/self-hosted server (browser, ffmpeg, adb) – not serverless
    trusted: Callable[[dict, dict], bool] | None = None   # (user_policy, payload) → narrowly scoped auto-approval

    def public(self) -> dict[str, Any]:
        return {"kind": self.kind, "worker": self.worker, "risk": self.risk, "risk_name": R.RISK_NAME.get(self.risk, str(self.risk)),
                "description": self.description, "local_only": self.local_only, "services": list(self.services),
                "needs_approval": R.needs_approval(self.risk)}


_REGISTRY: dict[str, HandlerSpec] = {}


def handler(kind: str, *, worker: str, risk: int, description: str, **kw):
    if worker not in R.WORKERS:
        raise ValueError(f"Unknown worker {worker}")

    def deco(fn: Handler) -> Handler:
        _REGISTRY[kind] = HandlerSpec(kind=kind, worker=worker, risk=risk, fn=fn, description=description, **kw)
        return fn
    return deco


def get(kind: str) -> HandlerSpec:
    load_engines()
    spec = _REGISTRY.get(kind)
    if spec is None:
        raise R.Unsupported(f"Unknown task kind '{kind}'")
    return spec


def all_specs() -> list[HandlerSpec]:
    load_engines()
    return sorted(_REGISTRY.values(), key=lambda s: (s.worker, s.kind))


_loaded = False


def load_engines() -> None:
    """Import every engine once so its handlers register. Engines import heavy things lazily inside handlers."""
    global _loaded
    if _loaded:
        return
    _loaded = True
    from app.infra.engines import cloud, computer, google, media, phone, social  # noqa: F401
    from app.marketing import tasks  # noqa: F401
