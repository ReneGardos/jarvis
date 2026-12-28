"""Kryptering af følsomme synk-samlinger i databasen. Rene funktioner.

En samling i SENSITIVE gemmes som ét element {"id": "_forseglet", "v": <Fernet>}. Ældre, ukrypterede data læses stadig og bliver
krypteret ved næste skrivning. Kan data ikke låses op (skiftet nøgle), fejler læsningen højt – der svares aldrig med en tom liste,
for så ville appen tro, at alt var slettet."""
from __future__ import annotations

import json

SENSITIVE = {"health"}
MARK = "_forseglet"


class SealError(RuntimeError):
    pass


def _vault():
    from app.core.config import get_settings
    from app.core.security import SecretVault
    return SecretVault(get_settings().master_key)


def base(col: str) -> str:
    return col.removeprefix("bak.")


def is_sealed(data) -> bool:
    return isinstance(data, list) and len(data) == 1 and isinstance(data[0], dict) and data[0].get("id") == MARK


def seal(col: str, data: list, vault=None) -> list:
    if base(col) not in SENSITIVE or is_sealed(data):
        return data
    return [{"id": MARK, "v": (vault or _vault()).encrypt(json.dumps(data, ensure_ascii=False, default=str))}]


def unseal(col: str, data: list | None, vault=None) -> list:
    if not is_sealed(data):
        return data or []
    try:
        return json.loads((vault or _vault()).decrypt(data[0]["v"]))
    except Exception as e:  # noqa: BLE001 – samme besked uanset årsag, uden indhold
        raise SealError("Sundhedsdata kan ikke låses op med serverens nøgle") from e
