"""En lille WebSocket-klient (RFC 6455) kun med standardbiblioteket, så hjælperen kan installeres overalt uden ekstra pakker."""
from __future__ import annotations

import base64
import hashlib
import os
import select
import socket
import struct
import threading
from urllib.parse import urlsplit


class WSError(OSError):
    pass


class WSClosed(WSError):
    pass


def mask(data: bytes, key: bytes) -> bytes:
    n = len(data)
    return (int.from_bytes(data, "little") ^ int.from_bytes((key * (n // 4 + 1))[:n], "little")).to_bytes(n, "little") if n else b""


def frame(op: int, data: bytes, key: bytes | None = None) -> bytes:
    """Én maskeret ramme fra klienten. Ren funktion (key kan gives i tests)."""
    key = key or os.urandom(4)
    n = len(data)
    head = bytes([0x80 | op]) + (bytes([0x80 | n]) if n < 126 else b"\xfe" + struct.pack(">H", n) if n < 65536 else b"\xff" + struct.pack(">Q", n))
    return head + key + mask(data, key)


class WS:
    def __init__(self, url: str, headers: dict | None = None, timeout: float = 15):
        u = urlsplit(url)
        tls = u.scheme in ("wss", "https")
        port = u.port or (443 if tls else 80)
        s = _connect(u.hostname, port, timeout)
        if tls:
            from jarvis_mac.client import _ctx
            s = _ctx().wrap_socket(s, server_hostname=u.hostname)
        s.settimeout(timeout)
        s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self.s, self.buf, self.lock, self.open = s, b"", threading.Lock(), True
        key = base64.b64encode(os.urandom(16)).decode()
        path = (u.path or "/") + (f"?{u.query}" if u.query else "")
        lines = [f"GET {path} HTTP/1.1", f"Host: {u.netloc}", "Upgrade: websocket", "Connection: Upgrade", f"Sec-WebSocket-Key: {key}",
                 "Sec-WebSocket-Version: 13", *(f"{k}: {v}" for k, v in (headers or {}).items())]
        s.sendall(("\r\n".join(lines) + "\r\n\r\n").encode())
        while b"\r\n\r\n" not in self.buf:
            d = s.recv(4096)
            if not d or len(self.buf) > 65536:
                raise WSError("Serveren afviste live-forbindelsen")
            self.buf += d
        head, self.buf = self.buf.split(b"\r\n\r\n", 1)
        want = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())
        if b" 101 " not in head.split(b"\r\n", 1)[0] or want not in head:
            self.close()
            raise WSError(head.split(b"\r\n", 1)[0].decode(errors="replace"))

    def send(self, data: bytes | str) -> None:
        op, raw = (1, data.encode()) if isinstance(data, str) else (2, data)
        self._raw(frame(op, raw))

    def _raw(self, b: bytes) -> None:
        with self.lock:
            if not self.open:
                raise WSClosed("lukket")
            try:
                self.s.sendall(b)
            except OSError as e:
                self.open = False
                raise WSClosed(str(e)) from None

    def _need(self, n: int) -> bytes:
        while len(self.buf) < n:
            try:
                d = self.s.recv(65536)
            except OSError as e:
                self.open = False
                raise WSClosed(str(e)) from None
            if not d:
                self.open = False
                raise WSClosed("forbindelsen blev lukket")
            self.buf += d
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def ready(self, wait: float) -> bool:
        if self.buf or getattr(self.s, "pending", lambda: 0)():
            return True
        try:
            return bool(select.select([self.s], [], [], max(0, wait))[0])
        except (OSError, ValueError):
            self.open = False
            raise WSClosed("lukket") from None

    def recv(self, wait: float = 0) -> str | bytes | None:
        """Næste besked – eller None, hvis der ikke kommer noget inden `wait` sekunder."""
        if not self.ready(wait):
            return None
        parts, kind = [], 0
        while True:
            a, b = self._need(2)
            n = b & 127
            if n == 126:
                n = struct.unpack(">H", self._need(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._need(8))[0]
            if n > 16_000_000:
                raise WSError("for stor besked")
            key = self._need(4) if b & 128 else b""
            data = self._need(n)
            data = mask(data, key) if key else data
            op = a & 15
            if op == 8:
                self.close()
                raise WSClosed("serveren lukkede forbindelsen")
            if op == 9:
                self._raw(frame(10, data))
            if op in (9, 10):
                if not parts and not self.ready(0):
                    return None
                continue
            kind = op or kind
            parts.append(data)
            if a & 128:
                raw = b"".join(parts)
                return raw.decode("utf-8", "replace") if kind == 1 else raw

    def close(self) -> None:
        if self.open:
            self.open = False
            try:
                self.s.sendall(frame(8, b"\x03\xe8"))
            except OSError:
                pass
        try:
            self.s.close()
        except OSError:
            pass


def _connect(host: str, port: int, timeout: float) -> socket.socket:
    """Direkte – eller gennem firmaets proxy, hvis HTTPS_PROXY er sat."""
    import urllib.request
    proxy = urllib.request.getproxies().get("https") if port == 443 and not urllib.request.proxy_bypass(host) else None
    if not proxy:
        return socket.create_connection((host, port), timeout)
    p = urlsplit(proxy if "//" in proxy else "http://" + proxy)
    s = socket.create_connection((p.hostname, p.port or 8080), timeout)
    auth = f"Proxy-Authorization: Basic {base64.b64encode(f'{p.username}:{p.password}'.encode()).decode()}\r\n" if p.username else ""
    s.sendall(f"CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n{auth}\r\n".encode())
    head = b""
    while b"\r\n\r\n" not in head:
        d = s.recv(1024)
        if not d:
            raise WSError("proxyen svarede ikke")
        head += d
    if b" 200" not in head.split(b"\r\n", 1)[0]:
        raise WSError("proxyen afviste forbindelsen")
    return s
