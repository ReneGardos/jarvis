"""Vurdering af et studie ud fra PubMeds oplysninger og resuméet. Faste regler, ingen AI, intet gættes: det, der ikke står der, er "ikke oplyst"."""
from __future__ import annotations

import re

DESIGN = {
    "retracted": ("Trukket tilbage", 0), "cell": ("Celleforsøg", 5), "animal": ("Dyreforsøg", 10), "case": ("Enkelte tilfælde", 15), "opinion": ("Kommentar eller leder", 10),
    "protocol": ("Plan for et studie, ingen resultater endnu", 5), "review": ("Fortællende oversigt", 35), "observational": ("Observationsstudie", 40), "trial": ("Forsøg uden sikker lodtrækning", 45),
    "rct": ("Lodtrækningsforsøg", 65), "systematic": ("Systematisk oversigt", 75), "meta": ("Meta-analyse", 85), "guideline": ("Faglig retningslinje", 80), "unknown": ("Design ikke oplyst", 25),
}
LEVEL = {"staerk": "Stærk evidens", "moderat": "Moderat evidens", "begraenset": "Begrænset evidens", "utilstraekkelig": "Utilstrækkelig evidens"}
_WORDS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split())}
_WORDS.update({"thirty": 30, "forty": 40, "fifty": 50, "sixty": 60})
_PEOPLE = r"(?:participants|subjects|adults|men|women|males|females|athletes|patients|individuals|people|volunteers|players|runners|cyclists|children|adolescents|students|lifters)"


def _int(s: str) -> int:
    return int(re.sub(r"[,\s]", "", s))


def design(pubtypes: list[str], title: str, abstract: str, mesh: list[str]) -> str:
    pt = {p.lower() for p in pubtypes or []}
    t, a, m = (title or "").lower(), (abstract or "").lower(), {x.lower() for x in mesh or []}
    if "retracted publication" in pt or t.startswith("retracted"):
        return "retracted"
    if pt & {"editorial", "comment", "letter", "news"}:
        return "opinion"
    human = "humans" in m or re.search(_PEOPLE, a)
    if re.search(r"\b(mice|mouse|rats?|murine|rodents?|zebrafish|piglets?|broilers?)\b", t) or ("animals" in m and "humans" not in m) or (not human and re.search(r"\b(mice|rats)\b", a)):
        return "animal"
    if re.search(r"\b(in vitro|cell line|c2c12|myotubes?)\b", t) or (not human and re.search(r"\b(in vitro|c2c12|cultured cells|myotubes)\b", a)):
        return "cell"
    if "clinical trial protocol" in pt or re.search(r"\b(study protocol|protocol for|trial protocol)\b", t):
        return "protocol"
    if "meta-analysis" in pt or "network meta-analysis" in pt or re.search(r"\bmeta-?analy", t):
        return "meta"
    if "systematic review" in pt or re.search(r"\bsystematic review\b|\bumbrella review\b", t):
        return "systematic"
    if pt & {"practice guideline", "guideline", "consensus development conference"} or re.search(r"\b(position (stand|statement)|consensus statement|guidelines?)\b", t):
        return "guideline"
    if "randomized controlled trial" in pt or re.search(r"\brandomi[sz]ed\b", t) or re.search(r"\bwere randomi[sz]ed|randomly (assigned|allocated)|randomi[sz]ed,? (double|single|placebo|controlled|crossover|cross-over)", a):
        return "rct"
    if "case reports" in pt or re.search(r"\bcase (report|series)\b", t):
        return "case"
    if pt & {"observational study"} or re.search(r"\b(cohort|cross-sectional|case-control|observational|prospective study|longitudinal study|uk biobank|nhanes|mendelian)\b", t + " " + a[:1500]):
        return "observational"
    if pt & {"clinical trial", "controlled clinical trial", "pilot projects"} or re.search(r"\b(intervention|crossover|trained for|supplemented)\b", a):
        return "trial"
    if "review" in pt or re.search(r"\b(review|overview)\b", t):
        return "review"
    return "unknown"


def participants(abstract: str) -> int | None:
    a = abstract or ""
    found = [_int(m) for m in re.findall(rf"\b(\d{{1,3}}(?:,\d{{3}})+|\d{{1,6}})\s+(?:[a-z\-]+\s+){{0,4}}{_PEOPLE}\b", a, re.I)]
    found += [_int(m) for m in re.findall(r"\b[nN]\s*=\s*(\d{1,3}(?:,\d{3})+|\d{1,6})\b", a)]
    for w, n in _WORDS.items():
        if re.search(rf"\b{w}(?:-(?:one|two|three|four|five|six|seven|eight|nine))?\s+(?:[a-z\-]+\s+){{0,4}}{_PEOPLE}\b", a, re.I):
            m = re.search(rf"\b{w}-(one|two|three|four|five|six|seven|eight|nine)\b", a, re.I)
            found.append(n + (_WORDS[m.group(1).lower()] if m else 0))
    found = [f for f in found if 2 <= f <= 5_000_000 and not 1900 <= f <= 2100]
    return max(found) if found else None


def studies(abstract: str) -> int | None:
    m = [int(x) for x in re.findall(r"\b(\d{1,4})\s+(?:[a-z\-]+\s+){0,3}(?:studies|trials|rcts|articles|publications)\b", abstract or "", re.I)]
    m = [x for x in m if 2 <= x <= 900]
    inc = re.search(r"(?:included|comprised|from|of)\s+(\d{1,3})\s+(?:[a-z\-]+\s+){0,3}(?:studies|trials|rcts)\b", abstract or "", re.I)
    return int(inc.group(1)) if inc else (min(m) if m else None)


def duration(abstract: str) -> str:
    enh = {"day": "dage", "week": "uger", "month": "måneder", "year": "år"}
    m = re.findall(r"\b(\d{1,3}|" + "|".join(_WORDS) + r")[\s\-]*(day|week|month|year)s?\b(?!\s*(?:old|of age))", abstract or "", re.I)
    m = [((int(a) if a.isdigit() else _WORDS[a.lower()]), b.lower()) for a, b in m]
    m = [(a, b) for a, b in m if a and not (b == "year" and a > 40)]
    if not m:
        return ""
    days = {"day": 1, "week": 7, "month": 30, "year": 365}
    a, b = max(m, key=lambda x: x[0] * days[x[1]])
    return f"{a} {enh[b]}"


_EFF = re.compile(r"\b(SMD|WMD|MD|ES|Hedges['’]?s?\s*g|Cohen['’]?s?\s*d|g|d|HR|RR|OR|effect size)\b\s*(?:was|of|=|:)?\s*(?:was\s*)?([\-−–]?\d+(?:\.\d+)?)\s*(?:[a-zA-Z/%·\-⁻¹ ]{0,18})?"
                  r"(?:[;,(\[]\s*(?:95\s*%\s*(?:CI|confidence interval)s?)?\s*[:=,]?\s*[\[(]?\s*([\-−–]?\d+(?:\.\d+)?)\s*(?:to|,|–|-|;)\s*([\-−–]?\d+(?:\.\d+)?))?")


def _f(s: str) -> float:
    return float(s.replace("−", "-").replace("–", "-"))


def effect(abstract: str) -> dict:
    """Første effektstørrelse med sikkerhedsinterval. ratio = måles mod 1 i stedet for 0."""
    best = None
    for m in _EFF.finditer(abstract or ""):
        kind = re.sub(r"\s+", " ", m.group(1))
        if kind in ("g", "d", "OR", "MD", "ES") and not m.group(3):
            continue                    # for korte forkortelser til at stå alene ("20 g protein")
        ratio = kind in ("HR", "RR", "OR")
        out = {"type": kind, "value": _f(m.group(2)), "ratio": ratio}
        if m.group(3):
            lo, hi = sorted((_f(m.group(3)), _f(m.group(4))))
            if not lo <= out["value"] <= hi:
                continue
            nul = 1 if ratio else 0
            out.update(low=lo, high=hi, crosses=lo <= nul <= hi)
            return out
        best = best or out
    return best or {}


def significance(abstract: str, eff: dict) -> str:
    a = (abstract or "").lower()
    if eff.get("crosses") is True:
        return "ikke sikker"
    if eff.get("crosses") is False:
        return "sikker"
    neg = bool(re.search(r"\b(no|not|without)\s+(?:a\s+|any\s+|statistically\s+)*(?:significant|statistically)|did not (?:differ|improve|increase|enhance|affect)|no (?:effect|difference|benefit|changes?)\b", a))
    pos = bool(re.search(r"p\s*[<=≤]\s*0?\.0[0-4]|(?<!not )(?<!no )\bsignificant(?:ly)?\s+(?:improv|increas|reduc|greater|higher|lower|enhanc|effect|decreas)", a))
    return "blandet" if neg and pos else "ikke sikker" if neg else "sikker" if pos else "ikke oplyst"


def relevance(eff: dict) -> str:
    """Klinisk relevans: kun for standardiserede mål, hvor størrelsen kan sammenlignes. Ellers ikke oplyst."""
    if not eff or eff.get("ratio") or not re.match(r"SMD|Hedges|Cohen|ES|effect size|g$|d$", eff.get("type", "")):
        return "kan ikke afgøres af resuméet"
    v = abs(eff["value"])
    return "meget lille" if v < 0.2 else "lille" if v < 0.5 else "mellem" if v < 0.8 else "stor"


def limits(abstract: str) -> list[str]:
    a, out = (abstract or "").lower(), []
    for rx, da in ((r"small sample|limited (?:sample|number)", "få deltagere"), (r"(?:high|substantial|considerable|significant|moderate|large) (?:between-study )?heterogene|heterogeneous", "studierne er forskellige"), (r"risk of bias|low[- ]quality|methodological", "svagheder i metoden"),
                   (r"(?:very )?low certainty|low[- ]certainty|certainty of (?:the )?evidence (?:was|is) (?:very )?low", "lav sikkerhed ifølge forfatterne"), (r"publication bias", "risiko for, at kun gode resultater er udgivet"),
                   (r"further (?:research|studies)|more research|future (?:research|studies)", "forfatterne efterlyser mere forskning"), (r"self-reported|questionnaire", "bygger på selvrapportering"), (r"\bpilot\b|preliminary", "foreløbigt studie")):
        if re.search(rx, a):
            out.append(da)
    return out


def conflict(coi: str) -> str:
    c = re.sub(r"\s+", " ", coi or "").strip()
    if not c:
        return "ikke oplyst i PubMed"
    if re.search(r"\b(no|none|nothing|not)\b.{0,40}\b(conflict|competing|interest|disclos|declar)|declare that they have no|no competing", c, re.I) and not re.search(r"\b(received|grants? from|consult|employ|funded by|advisory board|shareholder)\b", c, re.I):
        return "ingen oplyst af forfatterne"
    return "oplyst: " + c[:220]


def population(abstract: str) -> str:
    a, out = (abstract or "").lower(), []
    for rx, da in ((r"\btrained\b(?! for)|resistance-trained|athletes|players|lifters", "trænede"), (r"\buntrained\b|sedentary|inactive", "utrænede"), (r"older (?:adults|men|women|people)|elderly|postmenopausal|≥ ?6[05]", "ældre"),
                   (r"young (?:adults|men|women|males)|college|university students", "unge voksne"), (r"\bobes|overweight", "overvægtige"), (r"patients|disease|diabet|cancer", "patienter"), (r"children|adolescents", "børn og unge")):
        if re.search(rx, a):
            out.append(da)
    sex = (bool(re.search(r"\b(men|males?)\b", a)), bool(re.search(r"\b(women|females?)\b", a)))
    if sex == (True, False):
        out.append("kun mænd")
    elif sex == (False, True):
        out.append("kun kvinder")
    return ", ".join(out)


def assess(p: dict) -> dict:
    """p: {title, abstract, pubtypes, mesh, coi}. Giver alle felter, et niveau og en ærlig sætning om, hvad det kan bruges til."""
    a = p.get("abstract") or ""
    d = design(p.get("pubtypes") or [], p.get("title") or "", a, p.get("mesh") or [])
    n, k, eff, lim = participants(a), studies(a) if d in ("meta", "systematic") else None, effect(a), limits(a)
    sig, control = significance(a, eff), bool(re.search(r"placebo|control group|controlled|sham|comparator|versus|compared with", a, re.I))
    score = DESIGN[d][1]
    if d in ("rct", "trial", "observational") and n:
        score += 10 if n >= 200 else 5 if n >= 60 else -8 if n < 25 else 0
    if d in ("meta", "systematic") and k:
        score += 5 if k >= 15 else -10 if k < 6 else 0
    if d == "rct" and not control:
        score -= 5
    score -= 5 * len({"svagheder i metoden", "lav sikkerhed ifølge forfatterne", "foreløbigt studie", "få deltagere"} & set(lim))
    if not a:
        score = min(score, 20)
        lim = ["PubMed har intet resumé"] + lim
    score = max(0, min(95, score))
    level = "staerk" if score >= 80 else "moderat" if score >= 60 else "begraenset" if score >= 35 else "utilstraekkelig"
    if d in ("animal", "cell"):
        use = "Kan ikke overføres til mennesker."
    elif d == "retracted":
        use = "Artiklen er trukket tilbage. Brug den ikke."
    elif d == "protocol":
        use = "Der er ingen resultater endnu."
    elif level == "staerk":
        use = "God grund til at se på planen igen, hvis emnet er relevant for dig. Intet ændres, før du siger ja."
    elif d == "observational":
        use = "Viser en sammenhæng, ikke en årsag."
    elif level == "moderat":
        use = "En brik i billedet. Ét studie er ikke nok til at ændre din plan."
    else:
        use = "For svagt til at ændre noget."
    return {"design": d, "design_navn": DESIGN[d][0], "deltagere": n, "studier": k, "population": population(a), "periode": duration(a), "kontrolgruppe": control, "effekt": eff, "signifikans": sig,
            "relevans": relevance(eff), "begraensninger": lim, "interessekonflikt": conflict(p.get("coi", "")), "gentaget": f"samler {k} studier" if k else "ét studie" if d in ("rct", "trial", "observational", "case") else "ikke oplyst",
            "score": score, "niveau": level, "niveau_navn": LEVEL[level], "brug": use}
