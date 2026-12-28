"""Den personlige kontekstgraf: hvad hænger sammen med hvad, hvor ved vi det fra, og hvor sikre er vi.

Grafen bygges, hver gang der spørges, ud fra de data, brugeren har lige nu. Den gemmes ikke. En kopi i sin egen tabel ville
kunne blive forældet og overleve en sletning. Kun brugerens egne rettelser til forbindelserne huskes.
Rene funktioner."""
from __future__ import annotations

import re
import unicodedata
from collections import deque

VERIFIED, USER, EXTERNAL, INFERRED, PREDICTION = "verified", "user", "external", "inferred", "prediction"
CERTAINTY = {VERIFIED: "Bekræftet", USER: "Du har skrevet det", EXTERNAL: "Kommer udefra", INFERRED: "Sluttet af Jarvis",
             PREDICTION: "Forudsigelse"}
TYPES = {"person": "Medarbejder", "kunde": "Kunde", "lead": "Lead", "faktura": "Faktura", "tilbud": "Tilbud", "besoeg": "Vagt",
         "regning": "Regning", "kreditor": "Kreditor", "opgave": "Opgave", "projekt": "Projekt", "mail": "Mail", "aftale": "Aftale",
         "minde": "Minde", "ansoegning": "Ansøgning"}
FREE_MAIL = {"gmail.com", "googlemail.com", "hotmail.com", "hotmail.dk", "outlook.com", "outlook.dk", "live.com", "live.dk", "msn.com",
             "icloud.com", "me.com", "mac.com", "yahoo.com", "yahoo.dk", "proton.me", "protonmail.com", "mail.dk", "email.dk", "jubii.dk"}
_COMPANY = re.compile(r"\b(aps|a s|as|ivs|i s|k s|p s|amba|smba|holding|v)\b")


def norm(s) -> str:
    """Små bogstaver, ingen tegnsætning, æ/ø/å bevares."""
    t = unicodedata.normalize("NFC", str(s or "")).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^\w]+", " ", t)).strip()


def name_key(name) -> str:
    """Navnet uden selskabsform, så "Byg ApS" og "Byg" er samme navn."""
    return re.sub(r"\s+", " ", _COMPANY.sub(" ", norm(name))).strip()


def mentions(text, name) -> bool:
    """Nævner teksten navnet? Korte enkeltnavne ("Mia", "Holm") tæller ikke: de rammer for ofte ved siden af."""
    k = name_key(name)
    if len(k) < 5 or (" " not in k and len(k) < 6):
        return False
    return re.search(rf"(?<!\w){re.escape(k)}(?!\w)", norm(text)) is not None


def addr(v) -> str:
    return str(v or "").strip().lower()


def domain(v) -> str:
    return addr(v).rpartition("@")[2]


def link_key(a: str, b: str) -> str:
    return "|".join(sorted((a, b)))


class Graph:
    def __init__(self, unlinked=()):
        self.nodes: dict[str, dict] = {}
        self.edges: dict[str, dict] = {}
        self.unlinked = set(unlinked or ())

    def node(self, kind: str, ref, label, *, source: str, certainty: str = USER, at=None, **data) -> str:
        nid = f"{kind}:{ref}"
        self.nodes.setdefault(nid, {"id": nid, "type": kind, "label": str(label or TYPES.get(kind, kind))[:140], "source": source,
                                    "certainty": certainty, "at": str(at)[:25] if at else None,
                                    "data": {k: v for k, v in data.items() if v not in (None, "")}})
        return nid

    def link(self, a: str, b: str, rel: str, why: str, certainty: str = VERIFIED) -> None:
        if a == b or a not in self.nodes or b not in self.nodes:
            return
        k = link_key(a, b)
        if k in self.unlinked:                      # brugeren har sagt, at de to ikke hører sammen
            return
        old = self.edges.get(k)
        if old and (old["certainty"] != INFERRED or certainty == INFERRED):
            return                                  # en sikker forbindelse erstattes aldrig af et gæt
        self.edges[k] = {"a": a, "b": b, "rel": rel, "why": why, "certainty": certainty}

    def around(self, nid: str) -> list[tuple[str, dict]]:
        return [(e["b"] if e["a"] == nid else e["a"], e) for e in self.edges.values() if nid in (e["a"], e["b"])]


def build(docs: dict, *, mails=(), events=(), memories=(), unlinked=()) -> Graph:
    """docs = appens synkroniserede samlinger. mails og events = fra hubben. memories = [{id, content, assumption, at}]."""
    g = Graph(unlinked)
    rows = lambda k: [x for x in docs.get(k) or [] if isinstance(x, dict)]  # noqa: E731
    people: list[tuple[str, str]] = []            # (node, navn), som tekster kan nævne
    by_mail: dict[str, str] = {}
    by_domain: dict[str, str] = {}

    def contact(nid: str, name, mail) -> None:
        people.append((nid, str(name or "")))
        m = addr(mail)
        if "@" in m:
            by_mail.setdefault(m, nid)
            if domain(m) not in FREE_MAIL:
                by_domain.setdefault(domain(m), nid)

    for c in rows("business.customers"):
        contact(g.node("kunde", c.get("id"), c.get("navn"), source="Firma", mail=c.get("email"), tlf=c.get("tlf") or c.get("telefon")), c.get("navn"), c.get("email"))
    for e in rows("business.employees"):
        contact(g.node("person", e.get("id"), e.get("navn"), source="Firma", mail=e.get("email")), e.get("navn"), e.get("email"))
    for x in rows("leads"):
        contact(g.node("lead", x.get("id") or x.get("navn"), x.get("navn"), source="Leads", status=x.get("status"), mail=x.get("email") or x.get("mail")),
                x.get("navn"), x.get("email") or x.get("mail"))
    for coll, kind, title, word in (("business.invoices", "faktura", "Faktura", "Fakturaen"), ("business.quotes", "tilbud", "Tilbud", "Tilbuddet")):
        for i in rows(coll):
            nid = g.node(kind, i.get("id") or i.get("nr"), f"{title} {i.get('nr') or ''}".strip() + (f": {i['titel']}" if i.get("titel") else ""),
                         source="Firma", at=i.get("dato"), status=i.get("status"))
            g.link(nid, f"kunde:{i.get('kunde')}", "til", f"{word} er skrevet til kunden")
    for j in rows("business.jobs"):
        nid = g.node("besoeg", j.get("id"), f"Vagt {j.get('dato') or ''}".strip(), source="Vagtplanen", at=j.get("dato"), status=j.get("status"), tid=j.get("tid"))
        g.link(nid, f"kunde:{j.get('kunde')}", "hos", "Vagten ligger hos kunden")
        g.link(nid, f"person:{j.get('medarbejder')}", "udføres af", "Medarbejderen er sat på vagten")
    creditors: list[tuple[str, str]] = []
    for b in rows("bills"):
        k = name_key(b.get("kreditor"))
        nid = g.node("regning", b.get("id"), f"Regning fra {b.get('kreditor') or 'ukendt'}", source="Regninger", at=b.get("forfald"), beloeb=b.get("beloeb"), status=b.get("status"))
        if k:
            if f"kreditor:{k}" not in g.nodes:
                creditors.append((g.node("kreditor", k, b.get("kreditor"), source="Regninger"), str(b.get("kreditor"))))
            g.link(nid, f"kreditor:{k}", "fra", "Kreditor står på regningen")
    for p in rows("projects"):
        people.append((g.node("projekt", p.get("id"), p.get("name") or p.get("navn") or p.get("title"), source="Projekter"),
                       str(p.get("name") or p.get("navn") or p.get("title") or "")))
    for a in rows("ansog"):
        people.append((g.node("ansoegning", a.get("id"), f"{a.get('titel') or 'Ansøgning'}, {a.get('virksomhed') or ''}".strip(", "), source="Jobsøgning",
                              at=a.get("frist"), status=a.get("status")), str(a.get("virksomhed") or "")))
        if "@" in addr(a.get("email")):
            by_mail.setdefault(addr(a["email"]), f"ansoegning:{a.get('id')}")

    def named(nid: str, text: str, where: str) -> None:
        for other, name in people:
            if mentions(text, name):
                g.link(nid, other, "nævner", f"“{name}” står i {where}", INFERRED)

    for t in rows("tasks"):
        nid = g.node("opgave", t.get("id"), t.get("title") or t.get("text"), source="Opgaver", at=t.get("due"), done=bool(t.get("done")) or None)
        named(nid, f"{t.get('title') or t.get('text') or ''} {t.get('notes') or t.get('note') or ''}", "opgaven")
    for m in mails or ():
        f = addr(m.get("from"))
        nid = g.node("mail", f"{m.get('source')}|{m.get('uid')}", m.get("subject"), source=f"Mail ({m.get('account') or 'indbakke'})", certainty=EXTERNAL,
                     at=m.get("date"), fra=m.get("from_name") or f)
        if f in by_mail:
            g.link(nid, by_mail[f], "fra", f"Afsenderen er {f}")
        elif domain(f) in by_domain:
            g.link(nid, by_domain[domain(f)], "samme firma", f"Samme mail-domæne ({domain(f)})", INFERRED)
        named(nid, m.get("subject") or "", "emnet")
        for cid, name in creditors:
            if mentions(f"{m.get('from_name') or ''} {m.get('subject') or ''}", name):
                g.link(nid, cid, "nævner", f"“{name}” er afsender eller står i emnet", INFERRED)
    for e in events or ():
        nid = g.node("aftale", f"{e.get('source')}|{e.get('id')}", e.get("title"), source=f"Kalender ({e.get('account') or 'egen'})", certainty=EXTERNAL,
                     at=e.get("start"), sted=e.get("location"))
        named(nid, f"{e.get('title') or ''} {e.get('location') or ''}", "aftalen")
    for m in memories or ():
        nid = g.node("minde", m.get("id"), m.get("content"), source="Hukommelse", certainty=INFERRED if m.get("assumption") else USER, at=m.get("at"))
        named(nid, m.get("content") or "", "det, Jarvis husker")
    return g


def find(g: Graph, q: str, limit: int = 5) -> list[dict]:
    """Det, der spørges om: præcist navn først, så ting, hvor alle ord findes. Mennesker og firmaer før fakturaer og mails."""
    k, words = name_key(q), [w for w in norm(q).split() if len(w) > 1]
    if not words:
        return []
    first = {"kunde": 0, "person": 0, "lead": 0, "kreditor": 1, "projekt": 1, "ansoegning": 1}
    hits = []
    for n in g.nodes.values():
        label = norm(n["label"])
        if name_key(n["label"]) == k:
            hits.append((0, first.get(n["type"], 2), n))
        elif all(w in label for w in words) or addr(q) == n["data"].get("mail", "").lower():
            hits.append((1, first.get(n["type"], 2), n))
    return [n for _, _, n in sorted(hits, key=lambda h: h[:2])[:limit]]


def neighbourhood(g: Graph, start: str, depth: int = 2, limit: int = 40) -> dict:
    """Alt inden for `depth` led af start, nærmest først. Hvert punkt siger, hvordan det hænger sammen, og hvor sikkert det er."""
    if start not in g.nodes:
        return {"node": None, "items": []}
    seen, out, queue = {start}, [], deque([(start, 0, [])])
    while queue and len(out) < limit:
        nid, d, trail = queue.popleft()
        if d >= depth:
            continue
        for other, e in sorted(g.around(nid), key=lambda x: str(g.nodes[x[0]].get("at") or ""), reverse=True):
            if other in seen:
                continue
            seen.add(other)
            weak = INFERRED if INFERRED in (e["certainty"], *[t["certainty"] for t in trail]) else e["certainty"]
            step = {"rel": e["rel"], "why": e["why"], "certainty": e["certainty"], "via": g.nodes[nid]["label"], "link": link_key(nid, other)}
            out.append({**g.nodes[other], "distance": d + 1, "link_certainty": weak, "path": [*trail, step]})
            queue.append((other, d + 1, [*trail, step]))
            if len(out) >= limit:
                break
    return {"node": g.nodes[start], "items": out}


def describe(ctx: dict) -> str:
    """Kontekst som tekst til en agent: kilde og sikkerhed står ved hver linje."""
    n = ctx.get("node")
    if not n:
        return "Jeg har intet om det."
    lines = [f"{TYPES.get(n['type'], n['type'])}: {n['label']} (kilde: {n['source']}, {CERTAINTY[n['certainty']].lower()})"]
    for i in ctx["items"]:
        extra = ", ".join(f"{k}: {v}" for k, v in i["data"].items() if k in ("status", "beloeb", "sted", "fra", "tid"))
        lines.append(f"- {TYPES.get(i['type'], i['type'])}: {i['label']}" + (f" [{str(i['at'])[:16]}]" if i["at"] else "") + (f" ({extra})" if extra else "")
                     + f". {i['path'][-1]['why']}. Kilde: {i['source']}. Forbindelsen er {CERTAINTY[i['link_certainty']].lower()}.")
    return "\n".join(lines)
