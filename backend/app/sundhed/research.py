"""Søgning i PubMed og ClinicalTrials.gov til Health & Performance. Bygger på Intelligence Engines hentefunktion (samme høflige kald)."""
from __future__ import annotations

import asyncio
import re
import xml.etree.ElementTree as ET
from datetime import date

from app.intel.providers import CONTACT, Ctx, _get
from app.intel.sources import clean, make
from app.sundhed import evidence as E

BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
STRONG = '(meta-analysis[pt] OR systematic review[pt] OR randomized controlled trial[pt] OR practice guideline[pt])'
TOPICS: dict[str, tuple[str, str]] = {
    "hypertrofi": ("Muskelopbygning", '(muscle hypertrophy[tiab] OR "muscle mass"[tiab] OR "lean mass"[tiab]) AND ("resistance training"[mh] OR "resistance training"[tiab] OR "strength training"[tiab])'),
    "styrke": ("Styrketræning", '("resistance training"[mh] OR "resistance training"[tiab]) AND (strength[tiab] OR 1RM[tiab])'),
    "protein": ("Protein", '("dietary protein"[tiab] OR "protein intake"[tiab] OR "protein supplementation"[tiab]) AND (exercise[tiab] OR muscle[tiab])'),
    "kreatin": ("Kreatin", '("creatine supplementation"[tiab] OR "creatine monohydrate"[tiab])'),
    "tilskud": ("Kosttilskud", '("dietary supplements"[mh] OR supplementation[ti]) AND (athletes[tiab] OR "exercise performance"[tiab] OR "resistance training"[tiab])'),
    "sportsnutrition": ("Sportsnutrition", '("sports nutritional physiological phenomena"[mh] OR "sports nutrition"[tiab])'),
    "fedttab": ("Fedttab", '("weight loss"[tiab] OR "fat loss"[tiab]) AND (exercise[tiab] OR diet[tiab]) AND ("body composition"[tiab])'),
    "kondition": ("Kondition", '("endurance training"[mh] OR "aerobic exercise"[tiab] OR "interval training"[tiab]) AND (VO2max[tiab] OR "cardiorespiratory fitness"[tiab])'),
    "restitution": ("Restitution", '("muscle recovery"[tiab] OR "exercise recovery"[tiab] OR "delayed onset muscle soreness"[tiab] OR overtraining[tiab])'),
    "soevn": ("Søvn", '(sleep[ti]) AND (exercise[tiab] OR athletes[tiab] OR "physical performance"[tiab])'),
    "metabolisme": ("Stofskifte", '("energy metabolism"[mh] OR "energy expenditure"[tiab]) AND (exercise[tiab] OR diet[tiab]) AND humans[mh]'),
    "aldring": ("Sund aldring", '("healthy aging"[mh] OR sarcopenia[tiab]) AND (exercise[tiab] OR nutrition[tiab])'),
    "ernaering": ("Ernæring", '("diet, healthy"[mh] OR "dietary pattern"[tiab]) AND (health[tiab])'),
}
# Danske ord i et frit spørgsmål → PubMed. Rækkefølgen betyder noget: det første, der passer, vinder.
_DA = [(r"kreatin", "kreatin"), (r"protein", "protein"), (r"hypertrofi|muskelopbyg|muskelmasse|muskelvækst|muskler", "hypertrofi"), (r"styrke", "styrke"), (r"søvn", "soevn"), (r"restitu|ømhed|overtræn", "restitution"),
       (r"fedttab|vægttab|tabe sig", "fedttab"), (r"kondi|udholdenhed|interval|løb", "kondition"), (r"kosttilskud|supplement", "tilskud"), (r"sportsnutrition|sportsernæring", "sportsnutrition"), (r"stofskifte|metabol", "metabolisme"), (r"aldring|ældre", "aldring"), (r"ernæring|kost", "ernaering")]
_TERMS = {"koffein": "caffeine", "beta-alanin": "beta-alanine", "citrullin": "citrulline", "magnesium": "magnesium supplementation", "zink": "zinc supplementation", "d-vitamin": "vitamin D supplementation", "omega-3": "omega-3 fatty acids",
          "faste": "intermittent fasting", "fibre": "dietary fiber", "sauna": "sauna", "isbad": "cold water immersion", "kulde": "cold water immersion", "ashwagandha": "ashwagandha", "nitrat": "dietary nitrate", "rødbede": "beetroot juice",
          "udstrækning": "stretching", "deload": "deload resistance training", "træning til udmattelse": "training to failure", "hviletid": "rest interval resistance training", "pauser": "rest interval resistance training", "volumen": "resistance training volume"}
PAGES = [
    ("Fødevarestyrelsen: De officielle Kostråd", "https://foedevarestyrelsen.dk/kost-og-foedevarer/alt-om-mad/de-officielle-kostraad"),
    ("Sundhedsstyrelsen: Fysisk aktivitet for voksne", "https://www.sst.dk/-/media/Viden/Fysisk-aktivitet/OP-FA-18-til-64.ashx"),
    ("Sundhed.dk: Sund kost", "https://www.sundhed.dk/borger/sygdomme-a-aa/hormoner-og-stofskifte/sygdomme/kost/sund-kost/"),
    ("EFSA: Referenceværdier", "https://www.efsa.europa.eu/en/topics/topic/drv"),
    ("NIH: Kosttilskud til træning", "https://ods.od.nih.gov/factsheets/ExerciseAndAthleticPerformance-HealthProfessional/"),
    ("WHO: Fysisk aktivitet", "https://www.who.int/news-room/fact-sheets/detail/physical-activity"),
]


def topics_out() -> list[dict]:
    return [{"id": k, "navn": v[0]} for k, v in TOPICS.items()]


def query_for(q: str) -> tuple[str, str]:
    """Frit spørgsmål (dansk eller engelsk) → (PubMed-søgning, hvad der blev søgt på)."""
    s = (q or "").lower().strip()
    if s in TOPICS:
        return TOPICS[s][1], TOPICS[s][0]
    for da, en in _TERMS.items():
        if da in s:
            return f'"{en}"[tiab] AND (exercise[tiab] OR muscle[tiab] OR performance[tiab] OR health[tiab])', en
    for rx, k in _DA:
        if re.search(rx, s):
            return TOPICS[k][1], TOPICS[k][0]
    words = [w for w in re.findall(r"[a-zæøå0-9\-]{3,}", s) if w not in {"hvad", "siger", "den", "det", "nyeste", "forskning", "forskningen", "ny", "nye", "studier", "inden", "for", "om", "kommet", "the", "and", "what", "does", "research"}][:6]
    return " AND ".join(f"{w}[tiab]" for w in words), " ".join(words)


def _text(el) -> str:
    return clean("".join(el.itertext())) if el is not None else ""


def _date(a) -> str:
    for path in (".//ArticleDate", ".//JournalIssue/PubDate", ".//PubMedPubDate[@PubStatus='pubmed']"):
        d = a.find(path)
        if d is None:
            continue
        y = d.findtext("Year") or (re.search(r"\d{4}", d.findtext("MedlineDate") or "") or [""])[0]
        if not y:
            continue
        m, months = d.findtext("Month") or "", "jan feb mar apr may jun jul aug sep oct nov dec".split()
        mm = int(m) if m.isdigit() else months.index(m[:3].lower()) + 1 if m[:3].lower() in months else 0
        dd = d.findtext("Day") or ""
        return f"{y}-{mm:02d}-{int(dd):02d}" if mm and dd.isdigit() else f"{y}-{mm:02d}" if mm else y
    return ""


def parse_efetch(xml_text: str) -> list[dict]:
    """PubMed efetch → artikler med alt, vurderingen skal bruge. Egne entiteter afvises (XML-bombe-værn)."""
    if "<!ENTITY" in xml_text:
        raise ValueError("uventet XML")
    root = ET.fromstring(re.sub(r"<!DOCTYPE[^>]*>", "", xml_text, count=1).encode())
    out = []
    for a in root.iter("PubmedArticle"):
        pmid = a.findtext(".//MedlineCitation/PMID") or ""
        abstract = " ".join(((t.get("Label") + ": ") if t.get("Label") else "") + _text(t) for t in a.iterfind(".//Article/Abstract/AbstractText")).strip()
        doi = next((x.text or "" for x in a.iterfind(".//PubmedData/ArticleIdList/ArticleId") if x.get("IdType") == "doi"), "")
        pmc = next((x.text or "" for x in a.iterfind(".//PubmedData/ArticleIdList/ArticleId") if x.get("IdType") == "pmc"), "")
        out.append({"pmid": pmid, "title": _text(a.find(".//ArticleTitle")), "abstract": abstract[:6000], "journal": a.findtext(".//Journal/Title") or "", "date": _date(a), "doi": doi, "pmc": pmc,
                    "pubtypes": [_text(x) for x in a.iterfind(".//PublicationTypeList/PublicationType")], "mesh": [_text(x) for x in a.iterfind(".//MeshHeading/DescriptorName")], "coi": _text(a.find(".//CoiStatement")),
                    "authors": [f"{x.findtext('LastName') or ''} {x.findtext('Initials') or ''}".strip() for x in a.iterfind(".//AuthorList/Author")][:12]})
    return [x for x in out if x["pmid"] and x["title"]]


def to_source(p: dict, topic: str = "") -> dict:
    """Artikel → Intelligence Engines kildeformat, så den ender i samme vidensbase."""
    v = E.assess(p)
    r = make("pubmed", "academic", title=p["title"], url=f"https://pubmed.ncbi.nlm.nih.gov/{p['pmid']}/", snippet=p["abstract"], published=p["date"], source_name=p["journal"] or "PubMed", kind=f"sundhed:{v['design']}", authors=p["authors"], doi=p["doi"],
             meta={"pmid": p["pmid"], "pmc": p["pmc"], "pubtype": p["pubtypes"], "sundhed": {**v, "emne": topic}})
    r["confidence"] = v["score"] / 100
    return r


async def search(ctx: Ctx, term: str, *, days: int | None = None, limit: int = 8, strong: bool = True, newest: bool = True) -> list[dict]:
    if not term.strip():
        return []
    extra = {"api_key": ctx.keys["ncbi_api_key"]} if ctx.keys.get("ncbi_api_key") else {}
    common = {"db": "pubmed", "tool": "jarvis", "email": CONTACT, **extra}
    q = {**common, "term": f"({term}) AND {STRONG}" if strong else term, "retmode": "json", "retmax": min(limit, 25), "sort": "pub_date" if newest else "relevance"}
    if days:
        q.update(datetype="edat", reldate=int(days))
    ids = ((await _get(ctx, "pubmed", BASE + "esearch.fcgi", params=q)).get("esearchresult") or {}).get("idlist", [])
    if not ids:
        return []
    await asyncio.sleep(0.35)                      # NCBI: højst tre kald i sekundet uden nøgle
    return parse_efetch(await _get(ctx, "pubmed", BASE + "efetch.fcgi", params={**common, "id": ",".join(ids), "retmode": "xml"}, as_text=True))


def parse_trials(j: dict) -> list[dict]:
    out = []
    for s in j.get("studies", []):
        p = s.get("protocolSection") or {}
        i, st, d = p.get("identificationModule") or {}, p.get("statusModule") or {}, p.get("designModule") or {}
        if i.get("nctId"):
            out.append({"id": i["nctId"], "title": clean(i.get("briefTitle", ""))[:300], "status": st.get("overallStatus", ""), "deltagere": (d.get("enrollmentInfo") or {}).get("count"),
                        "opdateret": (st.get("lastUpdatePostDateStruct") or {}).get("date", ""), "resultater": bool(s.get("hasResults")), "url": f"https://clinicaltrials.gov/study/{i['nctId']}"})
    return out


async def trials(ctx: Ctx, term: str, limit: int = 5) -> list[dict]:
    return parse_trials(await _get(ctx, "clinicaltrials", "https://clinicaltrials.gov/api/v2/studies", params={"query.term": term[:200], "pageSize": min(limit, 10), "sort": "LastUpdatePostDate:desc"}))


def rank(rows: list[dict], topics: list[str] | None = None) -> list[dict]:
    """Bedste evidens først, derefter nyeste. Dyr, celler og tilbagetrukne nederst."""
    s = lambda r: r["meta"]["sundhed"]  # noqa: E731
    return sorted(rows, key=lambda r: (s(r)["score"] + (5 if topics and s(r).get("emne") in topics else 0), r.get("published") or ""), reverse=True)


def direction(rows: list[dict]) -> str:
    """Peger de stærke studier samme vej? Tæller kun dem, hvor resuméet siger noget tydeligt."""
    xs = [r["meta"]["sundhed"]["signifikans"] for r in rows if r["meta"]["sundhed"]["niveau"] in ("staerk", "moderat")]
    yes, no = xs.count("sikker"), xs.count("ikke sikker")
    if yes + no < 2:
        return "For få klare resultater til at sige noget samlet."
    if min(yes, no) / (yes + no) >= 0.3:
        return f"Modstridende: {yes} fandt en sikker effekt, {no} gjorde ikke."
    return f"{yes} af {yes + no} fandt en sikker effekt." if yes >= no else f"{no} af {yes + no} fandt ingen sikker effekt."


def line(i: int, r: dict) -> str:
    v = r["meta"]["sundhed"]
    facts = [v["design_navn"], f"{v['studier']} studier" if v["studier"] else "", f"{v['deltagere']:,} deltagere".replace(",", ".") if v["deltagere"] else "deltagere ikke oplyst", v["periode"], f"resultat: {v['signifikans']}"]
    da = f"\n  {r['meta']['dansk']}" if r["meta"].get("dansk") else ""
    return f"- **{r['title']}** [{i}]{da}\n  {' · '.join(x for x in facts if x)}. {v['niveau_navn']}. {v['brug']}"


def report(title: str, groups: list[tuple[str, list[dict]]], *, pages: list[dict] | None = None, tri: list[dict] | None = None, today: date) -> tuple[str, list[dict]]:
    """Markdown-rapport og kilderne i samme rækkefølge som [numrene]."""
    src: list[dict] = []
    parts = [f"## {title}", f"Udarbejdet {today.isoformat()}. Vurderingen bygger på resuméerne i PubMed, ikke på hele artiklerne."]
    for name, rows in groups:
        if not rows:
            continue
        parts.append(f"### {name}")
        for r in rows:
            src.append(r)
            parts.append(line(len(src), r))
        if len(rows) > 1:
            parts.append(f"_{direction(rows)}_")
    changed = [p for p in pages or [] if p.get("aendret")]
    if changed:
        parts.append("### Ændringer hos myndighederne\n" + "\n".join(f"- [{p['navn']}]({p['url']}) er ændret siden sidst. Åbn siden, og se hvad der er nyt." for p in changed))
    if tri:
        parts.append("### Forsøg på vej\n" + "\n".join(f"- [{t['title']}]({t['url']}) – {t['status'].replace('_', ' ').lower()}, opdateret {t['opdateret']}" for t in tri))
    if not src and not changed:
        parts.append("Der er ikke kommet nye studier af god kvalitet om dine emner.")
    return "\n\n".join(parts), src


def numbers_ok(da: str, source: str) -> bool:
    """Alle tal i en AI-sætning skal stå i resuméet. Ellers kasseres sætningen."""
    norm = lambda t: {x.replace(",", ".").rstrip("0").rstrip(".") if "." in x.replace(",", ".") else x for x in re.findall(r"\d+(?:[.,]\d+)?", t)}  # noqa: E731
    return norm(da) <= norm(source.replace("−", "-"))
