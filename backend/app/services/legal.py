"""Jura: slå dansk lov op i Retsinformation og find afgørelser på nettet.

Retsinformation udgiver alle love som LexDania-XML på https://www.retsinformation.dk/eli/<type>/<år>/<nr>/xml.
Vi finder den gældende udgave af en lov (søge-API'et, ellers websøgning), henter XML'en og plukker de paragraffer,
der passer til spørgsmålet. Kun Retsinformations egen adresse hentes direkte – andre sider kun som søgeresultater.
Parsere og udvælgelse er rene funktioner (testes uden net).
"""
from __future__ import annotations

import re
import unicodedata
import xml.etree.ElementTree as ET

RI = "https://www.retsinformation.dk"
ELI_RE = re.compile(r"/eli/(lta|retsinfo|ft|mt)/(\d{4})/(\d{1,6})")
UA = "Mozilla/5.0 (compatible; JarvisAssistant/1.0; +https://github.com/ReneGardos/jarvis)"

# Kerne-love til hverdagssager. "ord" er stammer (uden æøå-problemer, se _norm), der peger på loven.
LAWS: list[dict] = [
    {"key": "lejeloven", "navn": "Lejeloven", "omraade": "Leje", "ord": ["leje", "lejer", "udlejer", "depositum", "husleje", "fraflyt", "indflyt", "lejemaal", "opsigelse af lejl", "huslejenaevn"]},
    {"key": "koebeloven", "navn": "Købeloven", "omraade": "Køb og forbrug", "ord": ["koeb", "kob", "reklamation", "mangel", "defekt", "garanti", "ombyt", "saelger", "forhandler", "vare"]},
    {"key": "forbrugeraftaleloven", "navn": "Forbrugeraftaleloven", "omraade": "Køb og forbrug", "ord": ["fortryd", "nethandel", "webshop", "abonnement", "telefonsalg", "doersalg", "returret", "fjernsalg"]},
    {"key": "aftaleloven", "navn": "Aftaleloven", "omraade": "Aftaler og kontrakter", "ord": ["aftale", "kontrakt", "vilkaar", "urimelig", "ugyldig", "underskrev", "tilbud", "accept", "fuldmagt"]},
    {"key": "funktionaerloven", "navn": "Funktionærloven", "omraade": "Arbejde", "ord": ["funktionaer", "fyret", "afsked", "opsagt", "opsigelsesvarsel", "fratraed", "godtgoerelse", "arbejdsgiver", "ansat", "bortvis"]},
    {"key": "ferieloven", "navn": "Ferieloven", "omraade": "Arbejde", "ord": ["ferie", "feriepenge", "ferietillaeg", "afspadsering"]},
    {"key": "ansaettelsesbevisloven", "navn": "Ansættelsesbevisloven", "omraade": "Arbejde", "ord": ["ansaettelsesbevis", "ansaettelseskontrakt", "kontrakt paa job"]},
    {"key": "inkassoloven", "navn": "Inkassoloven", "omraade": "Gæld og inkasso", "ord": ["inkasso", "rykker", "rykkergebyr", "gaeld", "skylder", "betalingspaamind", "lindorff", "intrum"]},
    {"key": "renteloven", "navn": "Renteloven", "omraade": "Gæld og inkasso", "ord": ["morarente", "rente", "forsinket betaling", "kompensationsbeloeb"]},
    {"key": "forvaltningsloven", "navn": "Forvaltningsloven", "omraade": "Myndigheder", "ord": ["kommune", "afgoerelse", "partshoer", "begrundelse", "aktindsigt i egen sag", "myndighed", "sagsbehandl", "klagevejledning"]},
    {"key": "offentlighedsloven", "navn": "Offentlighedsloven", "omraade": "Myndigheder", "ord": ["aktindsigt", "offentlighed", "dokumenter fra kommunen"]},
    {"key": "retssikkerhedsloven", "navn": "Retssikkerhedsloven", "omraade": "Myndigheder", "ord": ["socialsag", "kontanthjaelp", "klage over kommunen", "ankestyrelsen", "bisidder"]},
    {"key": "databeskyttelsesloven", "navn": "Databeskyttelsesloven", "omraade": "Persondata", "ord": ["gdpr", "persondata", "personoplysning", "indsigt", "slet mine", "datatilsyn", "overvaag", "kamera", "samtykke"]},
    {"key": "straffeloven", "navn": "Straffeloven", "omraade": "Straf", "ord": ["straf", "politi", "anmeld", "sigtet", "tiltalt", "vold", "tyveri", "trussel", "chikane", "bedrageri", "svindel", "injurie", "kraenk"]},
    {"key": "faerdselsloven", "navn": "Færdselsloven", "omraade": "Trafik", "ord": ["faerdsel", "fartbøde", "fartboede", "bil", "koerekort", "klip", "spirituskoersel", "parkering", "fotovogn"]},
    {"key": "retsplejeloven", "navn": "Retsplejeloven", "omraade": "Retssager", "ord": ["retssag", "retten", "stævning", "staevning", "anke", "fri proces", "retshjaelp", "forsvarer", "betalingspaakrav", "smaasag", "fogedret"]},
    {"key": "erstatningsansvarsloven", "navn": "Erstatningsansvarsloven", "omraade": "Erstatning", "ord": ["erstatning", "skade", "godtgoerelse for svie", "tort", "ulykke", "personskade"]},
    {"key": "markedsfoeringsloven", "navn": "Markedsføringsloven", "omraade": "Erhverv", "ord": ["markedsfoering", "reklame", "spam", "nyhedsbrev", "vildledende"]},
    {"key": "aegtefaelleloven", "navn": "Ægtefælleloven", "omraade": "Familie", "ord": ["skilsmisse", "aegtefaelle", "formue", "saereje", "bodeling", "aegtepagt"]},
    {"key": "foraeldreansvarsloven", "navn": "Forældreansvarsloven", "omraade": "Familie", "ord": ["samvaer", "foraeldremyndighed", "boepael", "familieret"]},
    {"key": "arveloven", "navn": "Arveloven", "omraade": "Familie", "ord": ["arv", "testamente", "doedsbo", "tvangsarv"]},
    {"key": "skatteforvaltningsloven", "navn": "Skatteforvaltningsloven", "omraade": "Skat", "ord": ["skat", "skattestyrelsen", "forskudsopgoer", "aarsopgoer", "genoptag", "skatteankestyrelsen"]},
    {"key": "selskabsloven", "navn": "Selskabsloven", "omraade": "Erhverv", "ord": ["anpartsselskab", "aps", "aktieselskab", "direktoer", "bestyrelse", "generalforsamling", "kapitalejer"]},
]
BY_KEY = {x["key"]: x for x in LAWS}


def _norm(s: str) -> str:
    s = str(s or "").lower().replace("æ", "ae").replace("ø", "oe").replace("å", "aa")
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c))


def match_laws(query: str, limit: int = 2) -> list[dict]:
    """De love, et spørgsmål handler om (navn nævnt direkte vægter mest). Ren funktion."""
    q = _norm(query)
    scored = []
    for law in LAWS:
        score = 10 if _norm(law["navn"]) in q or law["key"] in q else 0
        score += sum(2 if len(w) > 6 else 1 for w in law["ord"] if w in q)
        if score:
            scored.append((score, law))
    scored.sort(key=lambda x: -x[0])
    return [law for _, law in scored[:limit]]


def pick_current(docs: list[dict], navn: str) -> str | None:
    """Vælg den gældende udgave af en lov blandt Retsinformations søgeresultater. Returnerer ELI-stien. Ren funktion."""
    n = _norm(navn)
    best = None
    for d in docs or []:
        if d.get("isHistoryFlag"):
            continue
        code = str(d.get("documentTypeEliCode") or "").upper()
        if code not in {"LBK", "LOVH", "LOV", "LTA"} and "lov" not in _norm(d.get("documentType", "")):
            continue
        title = _norm(d.get("title", ""))
        if re.match(r"(lov|bekendtgoerelse) om (aendring|ikrafttraeden)", title):
            continue                                   # ændringslove indeholder kun ændringerne, ikke loven
        popular = _norm(d.get("popularTitle", ""))
        if n not in f"{popular} {title}":
            continue
        link = str(d.get("retsinfoLink") or "")
        m = ELI_RE.search(link)
        if not m:
            continue
        # Præcist kaldenavn først, så nyeste udgave; lovbekendtgørelser (samlet udgave) foretrækkes ved samme år
        key = (1 if popular == n else 0, int(m.group(2)), 1 if code == "LBK" else 0, int(m.group(3)))
        if best is None or key > best[0]:
            best = (key, m.group(0))
    return best[1] if best else None


def eli_from_urls(urls: list[str]) -> list[str]:
    """ELI-stier i en liste af links (fx søgeresultater). Ren funktion."""
    out: list[str] = []
    for u in urls:
        if "retsinformation.dk" not in str(u):
            continue
        m = ELI_RE.search(str(u))
        if m and m.group(0) not in out:
            out.append(m.group(0))
    return out


def _text(el) -> str:
    return re.sub(r"\s+", " ", "".join(el.itertext())).strip()


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_lexdania(xml: str | bytes) -> dict:
    """LexDania-XML → {title, short, paragraphs:[{nr, text}]}. Ren funktion."""
    root = ET.fromstring(xml)
    title = short = ""
    for el in root.iter():
        t = _local(el.tag)
        if not title and t in {"DocumentTitle", "Titel"}:
            title = _text(el)
        if not short and t in {"DocumentType", "Kortnavn", "ShortName"}:
            short = _text(el)
    paragraphs = []
    for p in root.iter():
        if _local(p.tag) != "Paragraf":
            continue
        nr, parts = "", []
        for ch in p:
            t = _local(ch.tag)
            if t == "Explicatus" and not nr:
                nr = _text(ch).rstrip(".")
            elif t == "Stk":
                label = next((_text(x) for x in ch if _local(x.tag) == "Explicatus"), "")
                body = " ".join(_text(x) for x in ch if _local(x.tag) != "Explicatus")
                parts.append(f"{label} {body}".strip())
            elif t != "Explicatus":
                parts.append(_text(ch))
        text = " ".join(x for x in parts if x)
        if nr and text:
            paragraphs.append({"nr": nr, "text": text[:2500]})
    return {"title": title[:300], "short": short[:120], "paragraphs": paragraphs}


_STOP = {"hvad", "hvordan", "hvornaar", "kan", "skal", "maa", "jeg", "min", "mit", "mine", "har", "til", "med", "som", "det", "den",
         "der", "for", "paa", "ikke", "efter", "loven", "siger", "regler", "reglerne", "om", "en", "et", "og", "eller", "hvis", "vil"}


def pick_paragraphs(paragraphs: list[dict], query: str, k: int = 5) -> list[dict]:
    """De paragraffer der bedst passer til spørgsmålet. "§ 12" i spørgsmålet giver præcis den. Ren funktion."""
    wanted = {m.group(1) for m in re.finditer(r"§\s*(\d+\s?[a-z]?)", str(query or ""))}
    exact = [p for p in paragraphs if re.sub(r"[§\s.]", "", p["nr"]) in {re.sub(r"\s", "", w) for w in wanted}]
    words = [w[:6] for w in re.findall(r"[a-z0-9]+", _norm(query)) if len(w) > 2 and w not in _STOP]
    scored = []
    for i, p in enumerate(paragraphs):
        hay = _norm(p["text"])
        s = sum(hay.count(w) for w in words)
        if s:
            scored.append((s, -i, p))
    scored.sort(key=lambda x: (-x[0], -x[1]))
    out = exact + [p for _, _, p in scored if p not in exact]
    return out[:k]


async def _current_eli(c, law: dict, key: str | None = None) -> str | None:
    """Gældende udgave: Retsinformations søge-API → ellers websøgning efter et ELI-link."""
    try:
        r = await c.get(f"{RI}/api/documentsearch", params={"t": law["navn"], "ps": 50, "h": "false"})
        if r.status_code == 200:
            eli = pick_current((r.json() or {}).get("documents") or [], law["navn"])
            if eli:
                return eli
    except Exception:  # noqa: BLE001 – falder tilbage til websøgning
        pass
    try:
        from app.tools import web
        hits = await web.search(f"{law['navn']} lovbekendtgørelse site:retsinformation.dk", 8, "da", key=key)
        elis = eli_from_urls([h.get("url", "") for h in hits])
        return elis[0] if elis else None
    except Exception:  # noqa: BLE001
        return None


async def fetch_law(c, eli: str) -> dict:
    if not ELI_RE.fullmatch(eli):
        raise ValueError("Ugyldig lov-adresse")
    r = await c.get(f"{RI}{eli}/xml")
    r.raise_for_status()
    doc = parse_lexdania(r.content)
    doc["url"] = f"{RI}{eli}"
    return doc


async def lookup(query: str, key: str | None = None, laws: list[str] | None = None) -> dict:
    """Slå et juridisk spørgsmål op: relevante paragraffer fra de love det handler om + afgørelser/vejledninger fra nettet."""
    import httpx
    q = str(query or "").strip()[:500]
    chosen = [BY_KEY[k] for k in (laws or []) if k in BY_KEY] or match_laws(q)
    out_laws, why = [], []
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}, follow_redirects=True) as c:
        for law in chosen[:2]:
            try:
                eli = await _current_eli(c, law, key)
                if not eli:
                    why.append(f"{law['navn']}: fandt ikke den gældende udgave")
                    continue
                doc = await fetch_law(c, eli)
                paras = pick_paragraphs(doc["paragraphs"], q, 5)
                out_laws.append({"key": law["key"], "navn": law["navn"], "omraade": law["omraade"], "titel": doc["title"] or law["navn"],
                                 "url": doc["url"], "paragraffer": paras, "antal": len(doc["paragraphs"])})
            except Exception as e:  # noqa: BLE001
                why.append(f"{law['navn']}: {type(e).__name__}")
    sources: list[dict] = []
    try:
        from app.tools import web
        hits = await web.search(f"{q} lov regler afgørelse", 6, "da", key=key)
        sources = [{"title": str(h.get("title", ""))[:200], "url": h.get("url", ""), "snippet": str(h.get("snippet", ""))[:600]} for h in hits]
    except Exception as e:  # noqa: BLE001
        why.append(f"Websøgning: {str(e)[:120]}")
    return {"q": q, "omraade": (chosen[0]["omraade"] if chosen else ""), "laws": out_laws, "sources": sources, "problemer": why}
