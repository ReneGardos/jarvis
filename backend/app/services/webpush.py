"""Web Push (RFC 8030/8291/8292) uden ekstra afhængigheder – kun `cryptography`, som serveren allerede bruger.

* Serveren laver selv sit VAPID-nøglepar første gang og gemmer den private nøgle krypteret (samme boks som
  AI-nøgler). Ingen hemmelighed skal håndteres af et menneske.
* Kun kendte push-tjenester (Apple, Google, Mozilla, Microsoft) accepteres som modtager, så et abonnement ikke kan
  bruges til at få serveren til at kalde vilkårlige adresser (SSRF).
* Abonnementer, som push-tjenesten melder ugyldige (404/410), slettes automatisk."""
from __future__ import annotations

import base64
import json
import logging
import os
import struct
import time
from urllib.parse import urlparse

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF, HKDFExpand

log = logging.getLogger("jarvis.webpush")

PUSH_HOSTS = ("web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com",
              "push.services.mozilla.com", "notify.windows.com", "android.googleapis.com")
VAPID_SECRET = "vapid_private_key"
SUBJECT = "mailto:r.rasmus96@gmail.com"


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def b64u_dec(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def allowed_endpoint(url: str) -> bool:
    u = urlparse(url)
    host = (u.hostname or "").lower()
    return u.scheme == "https" and any(host == h or host.endswith("." + h) for h in PUSH_HOSTS)


def public_raw(key: ec.EllipticCurvePrivateKey | ec.EllipticCurvePublicKey) -> bytes:
    pub = key.public_key() if isinstance(key, ec.EllipticCurvePrivateKey) else key
    return pub.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


# ---------------- RFC 8291: kryptering af indholdet (aes128gcm) ----------------
def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def encrypt(payload: bytes, ua_public: bytes, auth_secret: bytes, *, salt: bytes | None = None,
            as_key: ec.EllipticCurvePrivateKey | None = None) -> bytes:
    as_key = as_key or ec.generate_private_key(ec.SECP256R1())
    salt = salt or os.urandom(16)
    as_public = public_raw(as_key)
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public)
    shared = as_key.exchange(ec.ECDH(), ua_key)
    ikm = _hkdf(auth_secret, shared, b"WebPush: info\x00" + ua_public + as_public, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    body = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)          # \x02 = sidste (og eneste) record
    return salt + struct.pack(">I", 4096) + bytes([len(as_public)]) + as_public + body


def decrypt(data: bytes, ua_key: ec.EllipticCurvePrivateKey, auth_secret: bytes) -> bytes:
    """Modtagersiden (browseren). Bruges i tests til at bevise at krypteringen er korrekt."""
    salt, idlen = data[:16], data[20]
    as_public = data[21:21 + idlen]
    shared = ua_key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_public))
    ikm = _hkdf(auth_secret, shared, b"WebPush: info\x00" + public_raw(ua_key) + as_public, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    plain = AESGCM(cek).decrypt(nonce, data[21 + idlen:], None)
    return plain.rstrip(b"\x00")[:-1]


# ---------------- RFC 8292: VAPID ----------------
def vapid_header(endpoint: str, key: ec.EllipticCurvePrivateKey, *, now: int | None = None) -> str:
    u = urlparse(endpoint)
    claims = {"aud": f"{u.scheme}://{u.netloc}", "exp": int(now or time.time()) + 12 * 3600, "sub": SUBJECT}
    head = b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    body = b64u(json.dumps(claims, separators=(",", ":")).encode())
    der = key.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(der)
    sig = b64u(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={head}.{body}.{sig}, k={b64u(public_raw(key))}"


async def vapid_key(db) -> ec.EllipticCurvePrivateKey:
    """Henter (eller opretter første gang) serverens VAPID-nøgle fra den krypterede boks."""
    from sqlalchemy import select
    from sqlalchemy.exc import IntegrityError

    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    vault = SecretVault(get_settings().master_key)
    row = await db.scalar(select(Secret).where(Secret.name == VAPID_SECRET))
    if row:
        return serialization.load_pem_private_key(vault.decrypt(row.ciphertext).encode(), password=None)
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    db.add(Secret(name=VAPID_SECRET, ciphertext=vault.encrypt(pem)))
    try:
        await db.commit()
    except IntegrityError:                     # en anden instans nåede det først – brug dens nøgle
        await db.rollback()
        return await vapid_key(db)
    return key


async def send(db, sub, title: str, body: str = "", url: str = "/jarvis/", tag: str = "") -> str:
    """Sender én notifikation. Returnerer 'ok', 'gone' (abonnement slettet) eller en fejltekst."""
    import httpx
    if not allowed_endpoint(sub.endpoint):
        return "afvist: ukendt push-tjeneste"
    key = await vapid_key(db)
    payload = json.dumps({"title": title[:120], "body": body[:400], "url": url, "tag": tag}, ensure_ascii=False).encode()
    data = encrypt(payload, b64u_dec(sub.p256dh), b64u_dec(sub.auth))
    headers = {"TTL": "86400", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
               "Urgency": "normal", "Authorization": vapid_header(sub.endpoint, key)}
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as c:
            r = await c.post(sub.endpoint, content=data, headers=headers)
    except Exception as e:  # noqa: BLE001
        return f"fejl: {type(e).__name__}"
    if r.status_code in (404, 410):
        await db.delete(sub)
        await db.commit()
        return "gone"
    return "ok" if r.status_code < 300 else f"fejl: HTTP {r.status_code}"


async def send_to_user(db, title: str, body: str = "", url: str = "/jarvis/", tag: str = "") -> dict:
    """Til alle den aktuelle brugers enheder (tenant-scopet session)."""
    from sqlalchemy import select

    from app.db.models import PushSubscription
    subs = (await db.scalars(select(PushSubscription))).all()
    results = [await send(db, s, title, body, url, tag) for s in subs]
    return {"devices": len(subs), "ok": results.count("ok"), "removed": results.count("gone")}
