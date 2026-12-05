"""n8n: webhooks gemmes krypteret pr. bruger, vises maskeret og kun https."""
import pytest

from app.services import n8n


def test_mask_clean_find():
    assert n8n.mask("https://n8n.example.dk/webhook/7f3a9c2e-1111-2222") == "https://n8n.example.dk/webhook/7f3…"
    assert n8n.mask("http://x") == ""
    items = n8n.clean([{"name": "Ny kunde", "url": "https://n8n.example.dk/webhook/abc"}, {"name": "ny kunde", "url": "https://x.dk/w"},
                       {"name": "", "url": "https://x.dk/w"}])
    assert len(items) == 1
    with pytest.raises(ValueError):
        n8n.clean([{"name": "Lokal", "url": "http://localhost:5678/webhook/x"}])
    assert n8n.find(items, "kunde")["name"] == "Ny kunde" and n8n.find(items, "faktura") is None
    assert n8n.public(items) == [{"name": "Ny kunde", "url": "https://n8n.example.dk/webhook/abc", "beskrivelse": ""}]
