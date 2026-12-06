"""Hjerteslaget fra GitHub Actions uden hemmelighed: kun et GitHub OIDC-token fra cron-tick.yml på main i repoet."""
import asyncio
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app.api.routes import cron

REPO = "ReneGardos/jarvis"
GOOD = {"repository": REPO, "ref": "refs/heads/main", "event_name": "schedule",
        "workflow_ref": f"{REPO}/.github/workflows/cron-tick.yml@refs/heads/main"}


def test_claims_only_accept_the_cron_workflow_on_main():
    assert cron.check_github_claims(GOOD, REPO)
    assert cron.check_github_claims({**GOOD, "event_name": "workflow_dispatch"}, REPO)
    assert not cron.check_github_claims({**GOOD, "repository": "skurk/jarvis"}, REPO)                 # fork
    assert not cron.check_github_claims({**GOOD, "ref": "refs/heads/feature"}, REPO)                 # anden gren
    assert not cron.check_github_claims({**GOOD, "workflow_ref": f"{REPO}/.github/workflows/ci.yml@refs/heads/main"}, REPO)
    assert not cron.check_github_claims({**GOOD, "event_name": "pull_request"}, REPO)


@pytest.fixture
def signer(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    class FakeJWKS:
        def get_signing_key_from_jwt(self, token):
            return type("K", (), {"key": key.public_key()})()
    monkeypatch.setattr(cron, "_jwks", FakeJWKS())
    monkeypatch.setenv("CRON_GITHUB_REPO", REPO)

    def make(claims, aud=cron.GH_AUDIENCE, iss=cron.GH_ISSUER, k=key, exp=300):
        now = int(time.time())
        return jwt.encode({**claims, "aud": aud, "iss": iss, "iat": now, "exp": now + exp}, k, algorithm="RS256")
    return make


def test_signed_github_token_is_verified(signer):
    ok = lambda t: asyncio.run(cron._github_ok(t))  # noqa: E731
    assert ok(signer(GOOD))
    assert not ok(signer(GOOD, aud="andet"))
    assert not ok(signer(GOOD, iss="https://evil.example"))
    assert not ok(signer(GOOD, exp=-10))                                                   # udløbet
    assert not ok(signer({**GOOD, "repository": "skurk/jarvis"}))
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    assert not ok(signer(GOOD, k=other))                                                   # forkert nøgle
    assert not ok("ikke-et-token")
