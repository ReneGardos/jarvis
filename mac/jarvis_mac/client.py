"""Forbindelsen til Jarvis-serveren (kun standardbiblioteket)."""
from __future__ import annotations

import json
import ssl
import urllib.error
import urllib.request


class ServerError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def _ctx():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


class Client:
    def __init__(self, server: str, token: str = ""):
        self.server, self.token = server.rstrip("/"), token

    def call(self, method: str, path: str, body: dict | None = None, timeout: float = 40):
        headers = {"Content-Type": "application/json", "User-Agent": "jarvis-mac"}
        if self.token:
            headers["X-Device-Token"] = self.token
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.server + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=_ctx()) as r:  # noqa: S310
                raw = r.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            try:
                msg = json.loads(e.read()).get("detail") or str(e)
            except Exception:
                msg = str(e)
            raise ServerError(e.code, str(msg)) from None

    def claim(self, code: str, name: str, capabilities: list[str], version: str, platform: str = "mac") -> dict:
        return self.call("POST", "/api/device/claim",
                         {"code": code, "name": name, "platform": platform, "capabilities": capabilities, "version": version})

    def next(self, wait: int = 20) -> list[dict]:
        return self.call("GET", f"/api/device/next?wait={wait}", timeout=wait + 20) or []

    def progress(self, action_id: int, line: str = "") -> str:
        """Meld et skridt i en opgave. Svaret er, hvad du har trykket i appen: "" · "pause" · "stop"."""
        return str((self.call("POST", f"/api/device/actions/{action_id}/progress", {"line": line[:300]}, timeout=20) or {}).get("control") or "")

    def exchange(self, session: int, body: bytes) -> dict:
        """Fjernsession uden WebSocket: send ét billede, få ventende mus/tastatur tilbage."""
        req = urllib.request.Request(f"{self.server}/api/remote/device/{int(session)}", data=body, method="POST",
                                     headers={"Content-Type": "application/octet-stream", "User-Agent": "jarvis-mac", "X-Device-Token": self.token})
        try:
            with urllib.request.urlopen(req, timeout=30, context=_ctx()) as r:  # noqa: S310
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            raise ServerError(e.code, e.read()[:200].decode(errors="replace")) from None

    def report(self, action_id: int, ok: bool, result: dict, error: str = "") -> None:
        self.call("POST", f"/api/device/actions/{action_id}/result", {"ok": ok, "result": result, "error": error[:3900]},
                  timeout=60)

    def sync_network(self, body: dict) -> dict:
        """Send resultatet af en søgning til skyens enhedsregister. Svaret kan indeholde ny konfiguration."""
        return self.call("POST", "/api/device/network/sync", body, timeout=40) or {}

    def heartbeat(self, capabilities: list[str] | None = None, version: str = "") -> dict:
        """Melder liv – og (ved start) hvad Mac'en kan nu, så nye evner (fx Android) virker uden ny parring."""
        body = {"capabilities": capabilities, "version": version} if capabilities is not None else {}
        return self.call("POST", "/api/device/heartbeat", body)
