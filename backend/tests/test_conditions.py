"""Betingelser for rutiner – rene funktioner (ingen database)."""
from app.services.conditions import check_rule, describe, get_path, normalize, passes

ORDER = {"Ordre": {"total": "1.250,50 kr", "linjer": [{"navn": "Vinduespudsning"}]}, "kunde": {"navn": "Viborg Tandklinik", "land": "DK"}, "tags": ["ny", "web"]}


def test_stier_og_store_bogstaver():
    assert get_path(ORDER, "ordre.total") == (True, "1.250,50 kr")
    assert get_path(ORDER, "Ordre.linjer.0.navn") == (True, "Vinduespudsning")
    assert get_path(ORDER, "ordre.linjer.5.navn")[0] is False and get_path(ORDER, "kunde.by")[0] is False


def test_sammenligninger_med_danske_tal():
    assert check_rule(ORDER, {"field": "ordre.total", "op": ">", "value": "1000"})
    assert not check_rule(ORDER, {"field": "ordre.total", "op": ">", "value": "1.500"})
    assert check_rule({"n": "1,5"}, {"field": "n", "op": "=", "value": "1.5"})
    assert check_rule(ORDER, {"field": "kunde.navn", "op": "contains", "value": "KLINIK"})
    assert check_rule(ORDER, {"field": "tags", "op": "contains", "value": "web"})
    assert check_rule(ORDER, {"field": "kunde.land", "op": "=", "value": "dk"})
    assert check_rule(ORDER, {"field": "kunde.by", "op": "!exists"}) and check_rule(ORDER, {"field": "kunde.by", "op": "!=", "value": "x"})
    assert not check_rule(ORDER, {"field": "kunde.by", "op": ">", "value": "1"})                  # mangler → ikke større


def test_alle_eller_mindst_en_og_rensning():
    rules = [{"field": "ordre.total", "op": ">", "value": "5000"}, {"field": "kunde.land", "op": "=", "value": "DK"}]
    assert not passes({"match": "all", "rules": rules}, ORDER) and passes({"match": "any", "rules": rules}, ORDER)
    assert passes(None, ORDER) and passes({"rules": []}, ORDER)                                   # ingen regler → kør
    assert normalize({"rules": [{"field": "x", "op": "import os"}, {"field": " a ", "op": "=", "value": 5}]}) == \
        {"match": "all", "rules": [{"field": "a", "op": "=", "value": "5"}]}
    assert describe({"match": "any", "rules": rules}) == "ordre.total er større end 5000 eller kunde.land er DK"
