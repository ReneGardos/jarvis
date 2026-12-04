"""Netværkssikkerhed (SSRF): AI'en må ikke nå interne adresser – router, database, cloud-metadata, localhost.

Bruges af både hentning af sider (tools/web.py) og den isolerede browser (tools/browser.py).
Modulet har ingen afhængigheder ud over standardbiblioteket, så det kan testes overalt.
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.parse import urlparse


def is_public_ip(ip: str) -> bool:
    a = ipaddress.ip_address(ip)
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped:  # ::ffff:10.0.0.1 m.fl.
        a = a.ipv4_mapped
    return not (a.is_private or a.is_loopback or a.is_link_local or a.is_reserved or a.is_multicast or a.is_unspecified)


async def assert_public_url(url: str, *, schemes: tuple[str, ...] = ("http", "https"),
                            allow_hosts: frozenset[str] | set[str] = frozenset()) -> None:
    """Afviser alt andet end offentlige http(s)-adresser. allow_hosts er en eksplicit undtagelse (fx lokale tests)."""
    u = urlparse(url)
    if not u.hostname:
        raise PermissionError("Adressen mangler et værtsnavn")
    host = u.hostname.lower()
    if host in allow_hosts:
        if u.scheme not in ("http", "https"):
            raise PermissionError("Kun http(s)-adresser er tilladt")
        return
    if u.scheme not in schemes:
        raise PermissionError(f"Kun {'/'.join(schemes)}-adresser er tilladt")
    if u.username or u.password:
        raise PermissionError("Adresser med indlejret login er ikke tilladt")
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise PermissionError(f"{host} kunne ikke slås op") from e
    for info in infos:
        if not is_public_ip(info[4][0]):
            raise PermissionError(f"{host} peger på en intern adresse")
