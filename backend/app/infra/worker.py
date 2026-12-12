"""Standalone infra worker: `python -m app.infra.worker [--workers media,computer] [--once]`.

Started by launchd on the Mac (mac/server/launchd) or as the `worker` service in docker-compose. Several workers may
run at once – Postgres row locking makes sure a task is only taken by one. SIGTERM/SIGINT finish the current task
(graceful shutdown); a hard kill is recovered by the next worker via the stale heartbeat.
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import signal

from app.infra import runtime as R

log = logging.getLogger("jarvis.infra.worker")


async def main(workers: tuple[str, ...] | None, once: bool, idle_s: float) -> int:
    from app.infra.service import drain
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:   # Windows
            pass
    log.info("infra worker starting (workers=%s)", ",".join(workers or R.WORKERS))
    while not stop.is_set():
        out = await drain(budget_s=60.0, workers=workers, max_tasks=50)
        if out["ran"]:
            log.info("ran %s", out["ran"])
        if once:
            break
        try:
            await asyncio.wait_for(stop.wait(), timeout=idle_s if not out["ran"] else 0.5)
        except asyncio.TimeoutError:
            pass
    log.info("infra worker stopped")
    return 0


def cli(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jarvis-infra-worker")
    p.add_argument("--workers", default="", help="comma separated subset of: " + ",".join(R.WORKERS))
    p.add_argument("--once", action="store_true", help="drain the queue once and exit")
    p.add_argument("--idle", type=float, default=5.0, help="seconds to wait when the queue is empty")
    a = p.parse_args(argv)
    ws = tuple(w for w in (x.strip() for x in a.workers.split(",")) if w) or None
    bad = [w for w in ws or () if w not in R.WORKERS]
    if bad:
        p.error(f"unknown worker(s): {', '.join(bad)}")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    return asyncio.run(main(ws, a.once, a.idle))


if __name__ == "__main__":
    raise SystemExit(cli())
