"""Kontoregler uden database: tokens, e-mail, registreringsform og administrationsrettigheder."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.services.accounts import (Actor, Target, activates_on_verify, can_view_user, check_admin_change, hash_token,
                                   initial_status, new_token, normalize_email, token_expiry, token_valid)

NOW = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)


def test_tokens_are_random_and_only_hash_is_stored():
    a, ha = new_token()
    b, hb = new_token()
    assert a != b and ha != hb and len(ha) == 64
    assert hash_token(a) == ha and a not in ha


def test_token_validity_purpose_use_and_expiry():
    row = SimpleNamespace(purpose="reset_password", used_at=None, expires_at=token_expiry("reset_password", NOW))
    assert token_valid(row, "reset_password", NOW)
    assert not token_valid(row, "verify_email", NOW)                        # forkert formål
    assert not token_valid(row, "reset_password", NOW + timedelta(hours=2))  # udløbet (1 time)
    row.used_at = NOW
    assert not token_valid(row, "reset_password", NOW)                      # engangsbrug
    assert not token_valid(None, "reset_password", NOW)


def test_email_normalization():
    assert normalize_email("  Rene@Example.DK ") == "rene@example.dk"
    for bad in ["", "rene", "rene@", "@x.dk", "a b@x.dk", "rene@x"]:
        with pytest.raises(ValueError):
            normalize_email(bad)


def test_registration_modes():
    assert initial_status("approval") == "pending" and initial_status("open") == "pending"
    with pytest.raises(PermissionError):
        initial_status("closed")
    assert activates_on_verify("open") and not activates_on_verify("approval")


SUPER = Actor(1, "super_admin", None)
ORGA = Actor(2, "org_admin", 10)


def test_nobody_changes_themselves():
    with pytest.raises(PermissionError):
        check_admin_change(SUPER, Target(1, "super_admin", None), new_role="user", active_super_admins=2)


def test_org_admin_limits():
    check_admin_change(ORGA, Target(3, "user", 10), new_role="restricted")            # tilladt
    check_admin_change(ORGA, Target(3, "user", 10), new_status="suspended")           # tilladt
    for target, kw in [(Target(3, "user", 11), {"new_role": "restricted"}),            # anden organisation
                       (Target(3, "user", 10), {"new_role": "org_admin"}),             # kan ikke udnævne admin
                       (Target(4, "org_admin", 10), {"new_status": "suspended"}),      # kan ikke røre anden admin
                       (Target(5, "user", None), {"new_role": "restricted"})]:         # uden organisation
        with pytest.raises(PermissionError):
            check_admin_change(ORGA, target, **kw)


def test_plain_users_cannot_administer():
    for role in ("user", "restricted"):
        with pytest.raises(PermissionError):
            check_admin_change(Actor(7, role, 10), Target(8, "user", 10), new_status="suspended")


def test_last_super_admin_is_protected():
    target = Target(9, "super_admin", None)
    with pytest.raises(PermissionError):
        check_admin_change(SUPER, target, new_role="user", active_super_admins=1)
    with pytest.raises(PermissionError):
        check_admin_change(SUPER, target, new_status="suspended", active_super_admins=1)
    check_admin_change(SUPER, target, new_role="user", active_super_admins=2)


def test_unknown_values_rejected():
    with pytest.raises(ValueError):
        check_admin_change(SUPER, Target(3, "user", None), new_role="god")
    with pytest.raises(ValueError):
        check_admin_change(SUPER, Target(3, "user", None), new_status="deleted")


def test_visibility():
    assert can_view_user(ORGA, Target(3, "user", 10))
    assert not can_view_user(ORGA, Target(3, "user", 11))
    assert can_view_user(SUPER, Target(3, "user", 11))
    assert can_view_user(Actor(5, "user", 10), Target(5, "user", 10))
    assert not can_view_user(Actor(5, "user", 10), Target(6, "user", 10))
