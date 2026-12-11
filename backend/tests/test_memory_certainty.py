"""Serverens hukommelse: antagelser mærkes, vægtes lavere og bekræftes; udløbne minder tæller ikke."""
from datetime import datetime, timedelta, timezone

from app.memory import scoring as S


def test_parse_said():
    raw = '{"memories": [{"kind": "fact", "content": "René bor i Viborg", "importance": 0.8, "said": true},' \
          ' {"kind": "preference", "content": "René kan lide korte svar", "importance": 0.6, "said": false, "tags": ["antagelse", "stil"]},' \
          ' {"kind": "fact", "content": "René har en datter", "importance": 0.7}]}'
    a, b, c = S.parse_extraction(raw)
    assert a["said"] is True and b["said"] is False and c["said"] is True          # mangler feltet: som før (sagt)
    assert b["tags"] == ["stil"]                                                    # modellen kan ikke selv sætte mærket
    assert "said" in S.EXTRACTION_PROMPT


def test_marks_and_confirm():
    assert S.is_assumption(["x", S.ASSUMED]) and not S.is_assumption(None)
    assert S.confirm_tags(["x", S.ASSUMED]) == ["x"] and S.confirm_tags(None) == []
    assert S.context_line("fact", 3, "Bor i Viborg", "user", []) == "- [fact#3] Bor i Viborg"
    assert S.context_line("fact", 4, "Har kat", "auto", []) == "- [fact#4] Har kat (lært i en samtale)"
    assert S.context_line("preference", 5, "Kort", "auto", [S.ASSUMED]).endswith("(antagelse – ikke bekræftet)")


def test_expiry():
    now = datetime(2026, 12, 11, tzinfo=timezone.utc)
    assert S.is_expired(now - timedelta(seconds=1), False, now)
    assert not S.is_expired(now - timedelta(days=1), True, now)        # fastgjort udløber aldrig
    assert not S.is_expired(None, False, now) and not S.is_expired(now + timedelta(days=1), False, now)
