"""Sager: flere fund om den samme kunde, person eller ansøgning hører sammen og bør løses på én gang. Rene funktioner.

Kun sikre forbindelser samler: står et navn bare i en tekst, er det et gæt, og så får fundet lov at stå alene."""
from __future__ import annotations

from app.personal import context as C

ANCHORS = {"kunde": 0, "lead": 1, "ansoegning": 2}


def anchor(r: dict, g: C.Graph) -> dict | None:
    """Hvem handler fundet om? → {id, label, type} eller None, hvis det er uklart eller handler om flere."""
    hits: dict[str, dict] = {}
    refs = [e.get("ref") for e in r.get("evidence") or []] + [r["key"].partition(":")[2] if r["kind"] in ("faktura_forfalden", "kunde_stille") else ""]
    for ref in refs:
        for nid in (ref, f"kunde:{ref}") if ref else ():
            n = g.nodes.get(nid)
            if not n:
                continue
            if n["type"] in ANCHORS:
                hits[nid] = n
            else:
                hits.update({o: g.nodes[o] for o, e in g.around(nid) if g.nodes[o]["type"] in ANCHORS and e["certainty"] != C.INFERRED})
    if len({C.name_key(n["label"]) for n in hits.values()}) != 1:
        return None
    n = min(hits.values(), key=lambda n: ANCHORS[n["type"]])
    return {"id": n["id"], "label": n["label"], "type": n["type"]}


def tag(found: list[dict], g: C.Graph) -> list[dict]:
    """Skriv sagen på hvert fund. Aftrykket røres ikke: at noget hører sammen, gør det ikke til en ny sag."""
    return [{**r, "case": a} if (a := anchor(r, g)) else r for r in found]


def group(recs: list[dict], rank: dict[str, int]) -> list[dict]:
    """→ [{id, label, type, ids, prepare, priority}] for sager med mindst to åbne fund. recs er sorteret."""
    by: dict[str, list[dict]] = {}
    for r in recs:
        if r.get("case"):
            by.setdefault(r["case"]["id"], []).append(r)
    out = [{**xs[0]["case"], "ids": [r["id"] for r in xs], "prepare": sum(1 for r in xs if (r.get("action") or {}).get("type") == "job"), "priority": min((r["priority"] for r in xs), key=lambda p: rank.get(p, 9))}
           for xs in by.values() if len(xs) > 1]
    return sorted(out, key=lambda c: rank.get(c["priority"], 9))


def goal(label: str, parts: list[str]) -> str:
    """Ordren til agenten. parts er Jarvis' egne ordrer fra de enkelte fund, aldrig andres tekst."""
    steps = "\n".join(f"{n}. {p}" for n, p in enumerate(parts, 1))
    return (f"Flere ting handler om {label}. Løs dem samlet, så modtageren får én henvendelse i stedet for flere.\n{steps}\n"
            "Slå først sagen op med context_lookup. Skriv ÉN mail som udkast med mail_draft, der dækker det hele i en naturlig rækkefølge. "
            "Er der noget, der ikke bør stå sammen (fx en rykker og en invitation), så skriv to udkast, og sig hvorfor. Slut med en kort liste over, hvad der er dækket. Send ikke noget.")
