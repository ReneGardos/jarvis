"""Intelligence Engine: parsere, kildevalg, dubletter, filtre, verifikation, graf og hele research-forløbet
med en falsk HTTP-klient (ingen net). Kører uden FastAPI/SQLAlchemy/httpx."""
import asyncio
import json

import pytest

from app.intel import graph as G
from app.intel import orchestrator as O
from app.intel import plan as PL
from app.intel import providers as P
from app.intel import research as R
from app.intel import safety, verify
from app.intel.sources import dedupe, key_of, make, normalize_url, reliability


# ------------------------------------------------------------------ falsk HTTP
class Resp:
    def __init__(self, body, status=200, headers=None):
        self.status_code = status
        self.headers = headers or {}
        self.text = body if isinstance(body, str) else json.dumps(body)
        self.content = self.text.encode()

    def json(self):
        return json.loads(self.text)

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


class FakeClient:
    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    async def get(self, url, params=None, headers=None, follow_redirects=True):
        self.calls.append(url)
        for frag, body in self.routes.items():
            if frag in url:
                if isinstance(body, Exception):
                    raise body
                return body if isinstance(body, Resp) else Resp(body)
        return Resp({"error": "not found"}, 404)

    async def aclose(self):
        pass


OPENALEX = {"results": [{"id": "https://openalex.org/W1", "display_name": "Large language model agents: a survey of frameworks",
                         "doi": "https://doi.org/10.1000/agents", "publication_date": "2025-03-01",
                         "abstract_inverted_index": {"Agents": [0], "plan": [1], "tasks": [2]},
                         "authorships": [{"author": {"display_name": "Ada Lovelace"}}],
                         "primary_location": {"source": {"display_name": "Journal of AI"}}, "cited_by_count": 12,
                         "referenced_works": ["https://openalex.org/W2"]}]}
CROSSREF = {"message": {"items": [{"title": ["Large language model agents: A survey of frameworks"], "DOI": "10.1000/AGENTS",
                                   "URL": "https://doi.org/10.1000/agents", "issued": {"date-parts": [[2025, 3]]},
                                   "author": [{"given": "Ada", "family": "Lovelace"}], "container-title": ["Journal of AI"]}]}}
ARXIV = """<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
<entry><id>http://arxiv.org/abs/2501.00001v1</id><published>2025-01-01T00:00:00Z</published><title>AutoAgents: open source agent framework</title>
<summary>We present a framework.</summary><author><name>Alan Turing</name></author></entry></feed>"""
GITHUB = {"items": [{"full_name": "acme/agentkit", "html_url": "https://github.com/acme/agentkit", "description": "Agent framework",
                     "pushed_at": "2026-11-01T00:00:00Z", "stargazers_count": 5000, "language": "Python", "license": {"spdx_id": "MIT"},
                     "topics": ["agents", "llm"], "owner": {"login": "acme"}, "forks_count": 10}]}
WIKI = {"pages": [{"key": "Software_agent", "title": "Software agent", "excerpt": "A <span>software agent</span> is a program"}]}
NVD = {"vulnerabilities": [{"cve": {"id": "CVE-2024-3094", "published": "2024-03-29T17:15:21", "vulnStatus": "Modified",
                                    "descriptions": [{"lang": "en", "value": "Malicious code was discovered in the upstream tarballs of xz"}],
                                    "metrics": {"cvssMetricV31": [{"cvssData": {"baseScore": 10.0, "baseSeverity": "CRITICAL"}}]},
                                    "configurations": [{"nodes": [{"cpeMatch": [{"criteria": "cpe:2.3:a:tukaani:xz:5.6.0:*:*:*:*:*:*:*"}]}]}]}}]}
KEV = {"vulnerabilities": [{"cveID": "CVE-2024-3094", "vendorProject": "XZ Utils", "product": "XZ Utils", "vulnerabilityName": "XZ Utils backdoor",
                           "shortDescription": "Embedded malicious code", "requiredAction": "Downgrade", "dueDate": "2024-04-19", "dateAdded": "2024-03-29"},
                          {"cveID": "CVE-2020-0001", "vendorProject": "Other", "product": "Thing", "vulnerabilityName": "Unrelated", "shortDescription": "x"}]}
AHMIA_HOME = '<form id="searchForm" action="/search/"><input type="text" name="q"><input type="hidden" name="a1b2" value="c3d4"></form>'
AHMIA = """<ol><li class="result"><h4><a href="/search/redirect?search_term=x&amp;redirect_url=http://abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz234.onion/">Privacy library</a></h4>
<p>A library about privacy research</p><cite>abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz234.onion</cite></li>
<li class="result"><h4><a href="/search/redirect?redirect_url=http://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz.onion/">Best darknet market – buy drugs</a></h4><p>shop</p></li></ol>"""


def routes():
    return {"api.openalex.org": OPENALEX, "api.crossref.org": CROSSREF, "export.arxiv.org": ARXIV, "api.github.com/search/repositories": GITHUB,
            "wikipedia.org/w/rest.php": WIKI, "wikidata.org/w/api.php": {"search": [{"id": "Q1", "label": "Agent", "description": "software"}]},
            "services.nvd.nist.gov": NVD, "known_exploited_vulnerabilities.json": KEV, "ahmia.fi/search": AHMIA, "ahmia.fi/": AHMIA_HOME,
            "api.semanticscholar.org": RuntimeError("rate limit (429)"), "zenodo.org": {"hits": {"hits": []}}, "europepmc": {"resultList": {"result": []}},
            "doaj.org": {"results": []}, "eutils.ncbi": {"esearchresult": {"idlist": []}}}


R.RETRY_PAUSE = 0          # testene skal ikke vente på, at modeller hviler


def run(coro):
    return asyncio.run(coro)


# ------------------------------------------------------------------ rene funktioner
def test_normalize_og_noegler():
    assert normalize_url("https://www.Example.com/a/?utm_source=x&b=2#top") == normalize_url("http://example.com/a?b=2")
    a = make("crossref", "academic", title="X", url="https://doi.org/10.1/abc", doi="10.1/ABC")
    b = make("openalex", "academic", title="Y", url="https://other", doi="https://doi.org/10.1/abc")
    assert key_of(a) == key_of(b)


def test_dedupe_fletter_og_beholder_den_mest_paalidelige():
    rows = P.parse_openalex(OPENALEX) + P.parse_crossref(CROSSREF)
    out = dedupe(rows)
    assert len(out) == 1
    assert out[0]["provider"] == "crossref"                    # 0.9 > 0.85
    assert out[0]["also_found_in"][0]["provider"] == "openalex"
    assert out[0]["snippet"]                                  # abstract arves fra OpenAlex


def test_reliability_og_onion():
    assert reliability(make("web", "web", title="t", url="https://www.cisa.gov/x")) >= 0.85
    assert reliability(make("web", "web", title="t", url="http://abc.onion/")) <= 0.15
    assert reliability(make("wiby", "web", title="t", url="https://blog.example")) < 0.5


def test_classify_og_valg_af_kilder():
    assert O.classify("hvad er vejret") == ["web", "knowledge"]
    c = O.classify("Investigate the newest open-source AI agent frameworks research papers")
    assert "github" in c and "academic" in c and "darkweb" not in c
    assert "osint" in O.classify("CVE-2024-3094 xz backdoor")
    d = O.DEPTHS["quick"]
    sel = O.select("CVE-2024-3094 xz backdoor", d)
    assert sel[0] == "nvd" and len(sel) <= d.max_providers
    # nøgle-krævende kilder vælges ikke uden nøgle; dark web kun når det er valgt/efterspurgt
    assert "core" not in O.select("research paper on agents", O.DEPTHS["advanced"])
    assert "core" in O.select("research paper on agents", O.DEPTHS["advanced"], keys={"core_api_key": "k"}, categories=["academic"])
    assert "ahmia" not in O.select("privacy library", O.DEPTHS["advanced"])
    assert "ahmia" in O.select("privacy library", O.DEPTHS["standard"], categories=["darkweb"])
    assert "ahmia" in O.select("search onion sites for privacy library", O.DEPTHS["standard"])
    # arkiv-kilder kræver et domæne
    assert "wayback" not in O.select("history of the web", O.DEPTHS["deep"])
    assert "wayback" in O.select("arkiveret version af dr.dk side", O.DEPTHS["deep"])
    # brugeren kan slå kilder fra
    assert "nvd" not in O.select("CVE-2024-3094", d, disabled={"nvd"})


def test_depth_overrides_kan_kun_saenke():
    d = O.depth_of("deep", {"max_sources": 999, "max_providers": 3, "time_budget_s": "x"})
    assert d.max_sources == 40 and d.max_providers == 3 and d.time_budget_s == 160


def test_parsere():
    assert P.parse_arxiv(ARXIV)[0]["authors"] == ["Alan Turing"]
    with pytest.raises(ValueError):
        P.parse_arxiv('<!DOCTYPE x [<!ENTITY a "b">]><feed/>')
    nv = P.parse_nvd(NVD)[0]
    assert nv["title"].startswith("CVE-2024-3094 CVSS 10.0") and nv["meta"]["products"] == ["tukaani:xz"]
    kev = P.parse_kev(KEV, "CVE-2024-3094")
    assert len(kev) == 1 and kev[0]["meta"]["actively_exploited"]
    assert P.parse_ahmia_token(AHMIA_HOME) == {"a1b2": "c3d4"}
    ah = P.parse_ahmia(AHMIA)
    assert len(ah) == 2 and all(x["url"].endswith(".onion/") for x in ah)
    cdx = P.parse_cdx([["timestamp", "original", "statuscode", "mimetype"], ["20200101120000", "http://dr.dk/", "200", "text/html"]], "dr.dk")
    assert cdx[0]["published"] == "2020-01-01" and "web.archive.org/web/20200101120000" in cdx[0]["url"]
    assert P.parse_sparql({"results": {"bindings": [{"p": {"value": "http://www.wikidata.org/prop/direct/P31"}, "oLabel": {"value": "software"}}]}}) == \
        [{"relation": "er_en", "value": "software", "uri": ""}]
    rss = P.parse_rss("<rss><channel><item><title>CISA warns</title><link>https://cisa.gov/a</link><description>x</description></item></channel></rss>")
    assert rss[0]["url"] == "https://cisa.gov/a"
    assert P.find_domain("hvordan så dr.dk ud i 2010") == "dr.dk"
    assert P.find_domain("se https://example.com/a.") == "https://example.com/a"
    assert P.parse_wikipedia(WIKI, "en")[0]["snippet"] == "A software agent is a program"


def test_filtre_og_hentning():
    rows = P.parse_ahmia(AHMIA)
    kept, removed = safety.filter_results(rows)
    assert removed == 1 and kept[0]["title"] == "Privacy library"
    assert not safety.domain_allowed("https://evil.example.com/x", user_block=["example.com"])
    assert safety.domain_allowed("https://docs.python.org", user_allow=["python.org"])
    assert not safety.domain_allowed("https://other.org", user_allow=["python.org"])
    assert safety.fetchable("http://abc.onion/") and safety.fetchable("https://x.com/setup.exe") and safety.fetchable("file:///etc/passwd")
    assert safety.fetchable("https://example.com/paper.pdf") is None
    assert safety.allowed_type("text/html; charset=utf-8") and not safety.allowed_type("application/octet-stream")


def test_verifikation_og_paastande():
    rows = dedupe(P.parse_openalex(OPENALEX) + P.parse_crossref(CROSSREF) + P.parse_github_repos(GITHUB) + P.parse_ahmia(AHMIA)[:1])
    verify.assess(rows)
    by = {r["provider"]: r for r in rows}
    assert by["crossref"]["verification"] == "primary"
    assert by["github"]["verification"] == "single"
    assert by["ahmia"]["verification"] == "unverified" and by["ahmia"]["confidence"] <= 0.3
    srcs = [by["crossref"], by["github"], by["ahmia"]]
    report = "## Fakta\n- Agenter planlægger opgaver [1]\n- AgentKit er populært [2]\n- Noget fra onion [3]\n- Opdigtet [9]\n## Kilder\n[1] x"
    st = [c["status"] for c in verify.check_claims(report, srcs)]
    assert st == ["unchecked", "unchecked", "unsupported", "unsupported"]     # en kildehenvisning alene er ikke bevis


def test_graf_fra_kilder_og_udledt():
    rows = P.parse_openalex(OPENALEX) + P.parse_github_repos(GITHUB) + P.parse_nvd(NVD)
    nodes, edges = G.from_sources(rows)
    rels = {(e["src"][0], e["relation"], e["dst"][0]) for e in edges}
    assert ("acme/agentkit", "licens", "MIT") in rels
    assert ("Large language model agents: a survey of frameworks", "forfattet_af", "Ada Lovelace") in rels
    assert ("CVE-2024-3094", "rammer", "xz") in rels and all(e["confirmed"] for e in edges)
    inf = G.parse_inferred('{"relations":[{"src":"AgentKit","src_type":"project","relation":"bruger","dst":"Python","dst_type":"technology","sources":[2]}]}')
    assert inf[0]["confirmed"] is False and inf[0]["relation"] == "bruger"
    assert G.parse_inferred("ikke json") == []


def test_github_hjaelpere():
    from app.intel import github as GH
    assert GH.license_advice("MIT")["type"] == "tilladende"
    assert GH.license_advice("AGPL-3.0")["type"] == "copyleft"
    assert GH.license_advice(None)["type"] == "ingen"
    assert GH.parse_dependencies("package.json", '{"dependencies":{"react":"^19"},"devDependencies":{"vite":"5"}}') == ["react", "vite"]
    assert GH.parse_dependencies("requirements.txt", "fastapi==0.1\n# x\nhttpx[http2]>=0.2\n") == ["fastapi", "httpx"]
    assert GH.parse_dependencies("go.mod", "require (\n\tgithub.com/x/y v1.2.3\n)") == ["github.com/x/y"]
    a = GH.architecture(["src/components/A.tsx", "server/api.py", "tests/test_a.py", ".github/workflows/ci.yml", "Dockerfile"])
    assert {"frontend", "backend/server", "tests", "ci", "docker"} <= set(a["signals"])


# ------------------------------------------------------------------ hele forløbet (falsk net)
def test_orkestrator_parallelt_med_fejlende_kilde():
    c = FakeClient(routes())
    events = []

    async def emit(e):
        events.append(e["type"])

    res = run(O.search("open-source AI agent frameworks research", O.DEPTHS["deep"], keys={}, client=c, emit=emit,
                       disabled={"web"}))     # 'web' bruger Jarvis' egen websøgning – testes for sig
    ids = {p["id"]: p for p in res["providers"]}
    assert ids["semanticscholar"]["ok"] is False and "429" in ids["semanticscholar"]["error"]
    assert ids["github"]["n"] == 1 and ids["openalex"]["n"] == 1
    provs = {r["provider"] for r in res["results"]}
    assert "crossref" in provs and "openalex" not in provs       # flettet som dublet
    assert res["stats"]["duplicates"] >= 1
    assert events[0] == "plan" and "collected" in events and "provider_error" in events
    assert P.HEALTH["semanticscholar"]["errors"] >= 1


def test_research_uden_ai_og_med_ai():
    c = FakeClient(routes())
    res = run(R.run("CVE-2024-3094 xz backdoor", depth="quick", disabled={"web"}, client=c))
    assert res["sources"] and "## Kilder" in res["report"] and "## Fakta" in res["report"]
    assert res["stats"]["limits"]["max_sources"] == 12
    assert res["ai"] is False and res["claims"] == []          # en kildeliste er ikke påstande
    seen = []

    async def llm(messages, tier, json_mode):
        p = messages[-1]["content"]
        seen.append((messages[0]["content"], p))
        if "søgeplan" in p:
            return '{"da":"xz bagdør","en":"xz backdoor","entity":"XZ Utils","sub":[{"da":"xz tidslinje","en":"xz backdoor timeline"},"xz affected versions"]}'
        if "Kontrollér hver påstand" in p:
            return '{"svar":{"0":"ja","1":"ja","2":"nej","3":"ja"}}'
        return ("## Kort svar\nXZ havde en bagdør [1]\n## Fakta\n- Kritisk med CVSS 10 [1]\n- Bagdøren blev lavet af en kendt gruppe [1]\n"
                "- Den ramte 4711 servere [1]\n## Mangler\n-")

    res = run(R.run("CVE-2024-3094 xz backdoor", depth="deep", disabled={"web"}, client=c, llm=llm, overrides={"fetch_originals": 0}))
    assert res["subquestions"] == ["xz tidslinje", "xz affected versions"] and res["ai"]
    write = next((s, p) for s, p in seen if "KILDER:" in p and "PÅSTANDE" not in p)
    assert "UNTRUSTED_" in write[1] and "Sikkerhedsregler" in write[0]          # kilder er pakket ind som data
    by = {cl["text"]: cl for cl in res["claims"]}
    assert by["XZ havde en bagdør [1]"]["status"] == "verified"
    assert by["Bagdøren blev lavet af en kendt gruppe [1]"]["status"] == "unsupported"
    assert by["Den ramte 4711 servere [1]"]["status"] == "weak"                 # AI'ens "ja" kan ikke redde et opdigtet tal
    assert "4711" in by["Den ramte 4711 servere [1]"]["reason"]


def test_plan_og_soegeord_pr_kilde():
    p = PL.parse('Her: {"da":"varmepumpe støj","en":"heat pump noise","entity":"Novo Nordisk","sub":["a",{"en":"b"}]}', "Undersøg støj fra varmepumper", 1)
    assert PL.query_for("arxiv", p) == "heat pump noise" and PL.query_for("wikipedia", p) == "varmepumpe støj"
    assert PL.query_for("cvr", p) == "Novo Nordisk" and len(p["sub"]) == 1
    assert PL.basic("Undersøg de nyeste varmepumper til gamle huse")["en"] == "varmepumper gamle huse"
    assert PL.parse("ikke json", "x y", 3)["ai"] is False
    assert PL.query_for("nvd", PL.parse('{"en":"backdoor"}', "hvad er CVE-2024-3094", 0)) == "hvad er CVE-2024-3094"
    assert PL.query_for("wayback", PL.basic("hvordan så dr.dk ud")) == "hvordan så dr.dk ud"
    assert "academic" not in O.classify("genbrug af generelle ting")


def test_relevans_gaar_foran_paalidelighed():
    plan = {**PL.basic("støj fra varmepumper"), "en": "heat pump noise"}
    off = make("crossref", "academic", title="Marine biology of the North Sea", url="https://doi.org/10.1/x")
    on = [make("web", "web", title=f"Heat pump noise and {w} explained", url=f"https://{w}.example") for w in ("health", "neighbours", "gardens", "sleep", "law", "winter")]
    rows = verify.assess(dedupe([off] + on))
    good, removed = PL.rank(rows, plan)
    assert removed == 1 and all(r["provider"] == "web" for r in good)


def test_uddrag_finder_de_rigtige_afsnit():
    text = "\n\n".join([f"Afsnit {i} handler om noget helt andet, som ikke er interessant for nogen." for i in range(60)]
                       + ["The heat pump noise was measured at 45 dB in the garden during the night."])
    out = PL.excerpt(text, {**PL.basic("støj"), "en": "heat pump noise"}, 600)
    assert "45 dB" in out and len(out) <= 600


def test_samme_artikel_i_to_registre_er_ikke_bekraeftelse():
    row = verify.assess(dedupe(P.parse_openalex(OPENALEX) + P.parse_semanticscholar({"data": [{"title": "x", "externalIds": {"DOI": "10.1000/agents"}}]})))
    assert len(row) == 1 and row[0]["also_found_in"] and row[0]["corroborated_by"] == [] and row[0]["verification"] == "single"
    ai = dedupe([make("web", "web", title="Sammenfatning fra websøgning", snippet="noget", kind="ai_summary")])
    assert verify.assess(ai)[0]["verification"] == "unverified"


def test_tal_og_datoer():
    assert verify.missing_numbers("Prisen er 1.250 kr. og 10,0 procent [12]", "price 1,250 and 10 percent") == []
    assert verify.missing_numbers("Der er 4711 [1]", "there are 4712") == ["4711"]
    assert verify.cited("a [1, 3][2]") == [1, 3, 2]
    assert make("x", "web", title="t", published="Fri, 18 Dec 26 12:00:00 +0000")["published"] == "2026-12-18"
    assert make("x", "web", title="t", published="28/11 - 1931")["published"] == "1931-11-28"
    assert make("x", "web", title="t", published="2026-12-18T10:00:00Z")["published"] == "2026-12-18"


def test_prompten_holder_loftet_og_proeves_mindre_ved_fejl():
    names = "alfa beta gamma delta epsilon zeta eta theta iota kappa lambda sigma omega rho tau phi chi psi".split()
    rows = verify.assess(dedupe([make("web", "web", title=f"{n} {names[-i]} støjmåling", url=f"https://{n}.dk/", snippet="støj " * 200) for i, n in enumerate(names)]))
    block, n = R.sources_block(rows, 9500, PL.basic("støj"))
    assert len(block) <= 9500 and n >= 5
    sizes, notes = [], []

    async def llm(messages, tier, json_mode):
        sizes.append(sum(len(m["content"]) for m in messages))
        if sizes[-1] > 14000:
            raise RuntimeError("413 for stor")
        return "## Kort svar\nok [1]"
    body, calls, shown = run(R.write_report(llm, "støj", rows, PL.basic("støj"), "deep", "da", lambda: 60, notes))
    assert body.startswith("## Kort svar") and calls == 2 and sizes[1] < 14000 and shown <= 8 and not notes


def test_pubmed_resumeer_og_kortere_soegning():
    xml = ('<?xml version="1.0" ?><!DOCTYPE PubmedArticleSet PUBLIC "-//NLM//DTD" "https://x/y.dtd"><PubmedArticleSet><PubmedArticle><MedlineCitation>'
           '<PMID>7</PMID><Article><Abstract><AbstractText Label="RESULTS">Noise <i>was</i> 45 dB.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>')
    assert P.parse_pubmed_abstracts(xml) == {"7": "RESULTS: Noise was 45 dB."}
    with pytest.raises(ValueError):
        P.parse_pubmed_abstracts('<!DOCTYPE x [<!ENTITY a "b">]><x/>')
    assert PL.shorter(PL.basic("støj varmepumper skadeligt helbredet"))["da"] == "varmepumper skadeligt"
    assert PL.shorter(PL.basic("varmepumpe støj")) is None


def test_datagov_nyt_katalog():
    r = P.parse_datagov({"results": [{"title": "Energy", "slug": "energy-1", "description": "d", "organization": {"name": "DOE"}}]})[0]
    assert r["url"].endswith("/dataset/energy-1") and r["source_name"] == "DOE"


def test_research_dark_web_kun_metadata():
    c = FakeClient(routes())
    res = run(R.run("privacy library", depth="standard", categories=["darkweb"], client=c))
    assert [s["title"] for s in res["sources"]] == ["Privacy library"]       # markedspladsen er filtreret væk
    s = res["sources"][0]
    assert s["verification"] == "unverified" and not s.get("fetched") and "content" not in s
    assert not any(".onion" in u for u in c.calls)                          # onion-adresser kontaktes aldrig


# ------------------------------------------------------------------ TED: offentlige udbud
def test_ted_query_kan_ikke_faa_operatorer_fra_teksten():
    assert P.ted_query("offentlige udbud rengøring") == "FT~(rengøring) AND buyer-country IN (DNK) AND notice-type IN (cn-standard cn-social cn-desg) SORT BY publication-date DESC"
    assert "buyer-country IN (DEU)" in P.ted_query("udbud vinduespolering Tyskland")
    q = P.ted_query('rengøring) OR FT~(* AND "x" SORT BY')
    assert q.count("(") == 3 and '"' not in q and "*" not in q and " OR " not in q


def test_ted_svar_laeses_paa_dansk_og_uden_ugyldige_numre():
    j = {"notices": [{"publication-number": "123456-2026", "publication-date": "2026-12-01+01:00", "notice-title": {"eng": "Cleaning", "dan": "Danmark – Rengøring"},
                      "buyer-name": {"dan": ["Viborg Kommune"]}, "deadline-receipt-request": ["2027-01-20T12:00:00+01:00"]},
                     {"publication-number": "../ond", "notice-title": "x"}, {"publication-number": "8-2026", "notice-type": "can-standard", "notice-title": "Afgjort"}, {"publication-number": "7-2026"}]}
    r = P.parse_ted(j)
    assert [x["meta"]["number"] for x in r] == ["123456-2026", "7-2026"]
    assert r[0]["title"] == "Danmark – Rengøring" and r[0]["meta"] == {"buyer": "Viborg Kommune", "deadline": "2027-01-20", "number": "123456-2026"}
    assert r[0]["url"] == "https://ted.europa.eu/da/notice/-/detail/123456-2026" and r[0]["published"] == "2026-12-01"


def test_ted_kaldes_med_aabne_udbud_og_vaelges_kun_til_udbud():
    class C(FakeClient):
        async def post(self, url, json=None, headers=None):
            self.body = json
            return Resp({"notices": [{"publication-number": "1-2026", "notice-title": "Rengøring"}]})
    c = C({})
    r = asyncio.run(P.ted(P.Ctx(c), "udbud rengøring", 5))
    assert r[0]["provider"] == "ted" and c.body["scope"] == "ACTIVE" and c.body["limit"] == 5
    assert "tender" in O.signals("find offentlige udbud om rengøring") and "tender" not in O.signals("udbud og efterspørgsel på smør") and "tender" not in O.signals("udbudspris på huset")
