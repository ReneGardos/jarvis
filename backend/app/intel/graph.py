"""Vidensgraf: entiteter og relationer fra de indsamlede kilder.

- confirmed=True: relationen står direkte i kildens strukturerede metadata (forfatter på en artikel, licens på et repo,
  produkt i en CVE, fakta fra Wikidata). Kilden gemmes som bevis.
- confirmed=False: udledt (fx af AI ud fra rapportteksten eller samtidig forekomst). Vises altid som "udledt".
"""
from __future__ import annotations

import json
import re

from app.intel.sources import domain

KINDS = ("person", "company", "technology", "product", "paper", "website", "document", "event", "concept", "project",
         "component", "failure", "procedure", "tool")        # de sidste fire bruges af app/engineering


def node(name: str, kind: str) -> tuple[str, str] | None:
    name = re.sub(r"\s+", " ", str(name or "")).strip()[:200]
    return (name, kind if kind in KINDS else "concept") if len(name) >= 2 else None


def from_sources(results: list[dict]) -> tuple[list[tuple[str, str]], list[dict]]:
    """Bekræftede noder og kanter ud fra kildernes metadata. Ren funktion (testes).
    Returnerer (noder, kanter) hvor kant = {src:(navn,type), dst:(navn,type), relation, confirmed, source_index}."""
    nodes: list[tuple[str, str]] = []
    edges: list[dict] = []

    def add(n):
        if n and n not in nodes:
            nodes.append(n)
        return n

    def link(a, b, rel, idx):
        if a and b and a != b:
            edges.append({"src": a, "dst": b, "relation": rel, "confirmed": True, "source_index": idx})

    for i, r in enumerate(results):
        m = r.get("meta") or {}
        k = r.get("kind", "")
        if r["category"] == "academic":
            p = add(node(r["title"], "paper"))
            for a in r.get("authors", [])[:8]:
                link(p, add(node(a, "person")), "forfattet_af", i)
            if r.get("source_name") and r["source_name"] not in ("OpenAlex", "Crossref", "CORE", "Zenodo"):
                link(p, add(node(r["source_name"], "document")), "udgivet_i", i)
        elif k == "repository":
            p = add(node(m.get("full_name") or r["title"], "project"))
            for a in r.get("authors", [])[:1]:
                link(p, add(node(a, "company")), "ejet_af", i)
            if m.get("language"):
                link(p, add(node(m["language"], "technology")), "skrevet_i", i)
            if m.get("license") and m["license"] != "NOASSERTION":
                link(p, add(node(m["license"], "concept")), "licens", i)
            for t in (m.get("topics") or [])[:5]:
                link(p, add(node(t, "concept")), "emne", i)
        elif k == "cve":
            v = add(node(m.get("cve") or r["title"], "event"))
            for prod in (m.get("products") or [])[:6]:
                vendor, _, name = prod.partition(":")
                pn = add(node(name.replace("_", " ") or vendor, "product"))
                link(v, pn, "rammer", i)
                if vendor and name:
                    link(pn, add(node(vendor.replace("_", " "), "company")), "fra", i)
        elif k == "company":
            c = add(node(r["title"].split(" (CVR")[0], "company"))
            for o in (m.get("owners") or [])[:5]:
                link(c, add(node(o, "person")), "ejer", i)
        elif k == "entity" and m.get("facts"):
            e = add(node(r["title"].split(" (Q")[0], "concept"))
            for f in m["facts"][:15]:
                kind = {"grundlagt_af": "person", "direktør": "person", "land": "concept", "hovedsæde": "concept", "udvikler": "company",
                        "producent": "company", "programmeringssprog": "technology", "licens": "concept"}.get(f["relation"], "concept")
                if f["relation"] in ("hjemmeside",):
                    kind = "website"
                if f["relation"] == "oprettet":
                    continue
                link(e, add(node(f["value"], kind)), f["relation"], i)
        if r.get("url") and k not in ("snapshot", "crawl", "onion"):
            d = domain(r["url"])
            if d and r["category"] in ("web", "osint"):
                link(add(node(r["title"], "document")), add(node(d, "website")), "publiceret_på", i)
    return nodes, edges


GRAPH_PROMPT = """Udtræk de vigtigste entiteter og relationer fra rapporten nedenfor (højst 20 relationer).
Typer: person, company, technology, product, paper, website, document, event, concept, project.
Svar KUN med JSON: {"relations":[{"src":"navn","src_type":"type","relation":"kort_verbum","dst":"navn","dst_type":"type","sources":[1,2]}]}
"sources" er rapportens kildenumre [n], der støtter relationen. Opfind intet, der ikke står i rapporten."""


def parse_inferred(text: str) -> list[dict]:
    m = re.search(r"\{.*\}", text or "", re.S)
    try:
        data = json.loads(m.group(0)) if m else {}
    except ValueError:
        return []
    out = []
    for x in (data.get("relations") or [])[:20]:
        a, b = node(x.get("src"), x.get("src_type", "")), node(x.get("dst"), x.get("dst_type", ""))
        rel = re.sub(r"[^\wæøå]+", "_", str(x.get("relation", "relateret")).lower()).strip("_")[:40] or "relateret"
        if a and b and a != b:
            srcs = [int(s) for s in x.get("sources", []) if str(s).isdigit()][:5]
            out.append({"src": a, "dst": b, "relation": rel, "confirmed": False, "sources": srcs})
    return out
