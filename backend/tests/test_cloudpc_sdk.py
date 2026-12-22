"""Skycomputeren: den installerede E2B-pakke skal have de kald, services/cloudpc.py bruger.

De andre tests efterligner pakken og opdagede derfor ikke, at en sikkerhedslås i requirements.txt trak den ned til 1.0.2 (22/12-2026)."""
import inspect

import pytest


def test_e2b_desktop_har_de_kald_jarvis_bruger():
    e2b = pytest.importorskip("e2b_desktop")
    create = inspect.getattr_static(e2b.Sandbox, "create", None)
    assert isinstance(create, classmethod), "Sandbox.create() mangler – e2b-desktop er for gammel (kræver 2.x)"
    assert hasattr(e2b.Sandbox, "connect")
