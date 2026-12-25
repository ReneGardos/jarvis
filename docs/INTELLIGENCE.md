# JARVIS Intelligence Engine 1.1

Research på tværs af lovligt tilgængelige kilder, med kildekontrol, research-agent, vidensbase og vidensgraf.
I appen hedder det **Intelligence Center** (Mere → Web & kode). I chatten hedder værktøjet `intel_research` ("undersøg …").

## Opbygning

```
lite/intel.js ── Intelligence Center (faner) + chat-værktøj intel_research
      │  HTTPS + login (nøgler forlader aldrig serveren)
backend/app/api/routes/intel.py ── /api/intel/*  (SSE for live fremskridt, dagligt loft, aktivitetslog)
      │
backend/app/intel/
  research.py      JARVIS DEEP RESEARCH AGENT: delspørgsmål → søg → følg referencer → læs originaler → verificér → rapport → påstandskontrol
  orchestrator.py  forstår forespørgslen, vælger kilder (ikke alle hver gang), søger parallelt, fjerner dubletter
  providers.py     33 kilder (30 aktive + Bing/Google Scholar som "ikke tilgængelig")
  plan.py          søgeplan (dansk + engelsk + navn), rette søgeord til hver kilde, relevans, uddrag af de rigtige afsnit
  verify.py        kildestatus + hver påstand holdt op mod kildens tekst (tal, ord, særskilt AI-kontrol)
  probe.py         live-test af alle kilder (knap i appen + ugentlig GitHub Actions)
  safety.py        indholdsfilter, domæne-lister, sikker hentning (SSRF, ingen .onion, ingen binærfiler)
  graph.py         entiteter og relationer: bekræftet (fra kildens metadata) vs. udledt (AI)
  github.py        repo-analyse: arkitektur, afhængigheder, licens, integrationsforslag
  store.py         Postgres-vidensbase: rapporter, dokumenter, graf, opbevaringstid
```

Genbrugt fra Jarvis: `core/netsafe.py` (SSRF), `core/injection.py` (ubetroet indhold), `tools/web.py` (websøgning og HTML→tekst),
`memory/textsearch.py` (søgning og dubletter), `services/assistant.make_llm` (Groq-modellerne), `services/audit.py`, tenant-laget og Konto → Nøgler.

## Kilder

| Kategori | Kilde | Nøgle |
|---|---|---|
| Web | Jarvis' websøgning (SearXNG → Brave → Groq-browsersøgning → DuckDuckGo) | Groq (har du) |
| Web | Brave Search API | `brave_api_key` (gratis plan) |
| Web | Marginalia Search, Wiby | ingen (Marginalia: valgfri egen nøgle) |
| Web | Bing Search API | – lukket af Microsoft i 2025 |
| Vidensbaser | Wikipedia (dansk → engelsk), Wikidata-søgning + Wikidata SPARQL (fakta til grafen) | ingen |
| Arkiver | Internet Archive, Wayback Machine CDX, Common Crawl Index | ingen (Wayback/Common Crawl kun når der er et domæne i spørgsmålet) |
| Forskning | OpenAlex (+ følg referencer), Crossref, Semantic Scholar, arXiv, PubMed, Europe PMC, DOAJ, Zenodo | ingen (valgfri nøgler hæver loftet) |
| Forskning | CORE | `core_api_key` (gratis) |
| Forskning | Google Scholar | – ingen tilladt API; dækkes af OpenAlex/Semantic Scholar/Crossref |
| Tor/onion | Ahmia (offentligt, filtreret indeks) | ingen – kun når du vælger "Dark web" eller nævner onion/Tor |
| OSINT | GDELT, NIST NVD, CISA KEV, CISA advisories, MITRE ATT&CK, OpenStreetMap, CVR, data.gov, data.europa.eu, dine RSS-feeds | ingen (NVD: valgfri nøgle) |
| GitHub | Repositories, kodesøgning, repo-analyse | `github_token` (findes allerede; kodesøgning kræver den) |

Nøgler sættes under **Konto → Nøgler** (krypteret i databasen) eller som miljøvariabel med samme navn i STORE bogstaver på Vercel.

## Dybder

| | Kilder pr. søgning | Maks. kilder | Originaler læst | Delspørgsmål | Referencer | Tidsloft |
|---|---|---|---|---|---|---|
| Hurtig | 5 | 12 | 2 | 0 | nej | 45 s |
| Standard | 8 | 25 | 4 | 0 | nej | 90 s |
| Dyb | 10 | 40 | 6 | 3 | nej | 160 s |
| Avanceret | 14 | 60 | 8 | 5 | ja | 250 s |

Brugerens egne lofter (`limits` i indstillingerne) kan kun gøre tallene mindre. `INTEL_MAX_SECONDS` (standard 270) holder alt under Vercels 300 sekunder.
Dagligt loft pr. bruger: `INTEL_DAILY_LIMIT` (standard 60; dyb tæller 2, avanceret 3).

## API

| Metode | Sti | Formål |
|---|---|---|
| GET | `/api/intel/providers` | kilder, status, nøgler sat?, sundhed (kald, fejl, svartid, rate-limit), dybder |
| GET/PUT | `/api/intel/settings` | slåede-fra kilder, RSS-feeds, blokerede/tilladte domæner, opbevaringstid, lofter |
| POST | `/api/intel/search` | hurtig søgning uden rapport (`providers` = vælg kilder selv) |
| POST | `/api/intel/research` | fuld research → rapport, påstande, kilder, gemmes (`save`) |
| POST | `/api/intel/research/stream` | samme med live fremskridt (Server-Sent Events: `progress`, `result`, `error`, `end`) |
| GET/DELETE | `/api/intel/reports[/{id}]` | historik, åbn, slet (`with_sources=true` sletter kilder, ingen anden rapport bruger) |
| GET | `/api/intel/reports/{id}/export?fmt=md|json` | eksport |
| GET | `/api/intel/knowledge?q=` · `/knowledge/{id}` | søg i tidligere viden · se en kilde med læst tekst |
| DELETE | `/api/intel/knowledge?confirm=SLET` | slet hele vidensbasen |
| GET | `/api/intel/graph?q=` · `/api/intel/stats` | vidensgraf · tal |
| GET | `/api/intel/github/analyze?repo=ejer/navn` | repo-analyse |

## Database

Migration `0014_intel` (kører af sig selv ved opstart, idempotent): `intel_reports`, `intel_documents` (unik pr. bruger på DOI/URL → dubletter
opdateres i stedet for at gemmes igen), `intel_entities`, `intel_edges` (`confirmed` adskiller bekræftet fra udledt). Alle er bruger-ejede.
Opbevaringstid: brugerens `retention_days` sætter `expires_at`; cron-hjerteslaget og listevisningen sletter udløbne rækker.

Ingen ekstra tjenester er nødvendige: Neon/Postgres er nok. Redis og objektlager er ikke brugt (se "Ikke lavet").

## Sikkerhed

- **Ubetroet indhold:** alle kilder pakkes i tilfældige `UNTRUSTED_…`-afgrænsere og scannes for injektionsforsøg (`core/injection.py`).
  Kilder med mistænkelig tekst markeres. Intelligence-modulet har ingen værktøjer, der skriver noget – hentet indhold kan derfor ikke ændre indstillinger eller udføre handlinger.
- **SSRF:** kun offentlige http(s)-adresser; hver omdirigering tjekkes igen (`core/netsafe.py`). Ingen indlejrede logins.
- **Filer:** eksekverbare filer og arkiver hentes aldrig; kun tekst/HTML/PDF/JSON/XML; loft 2 MB; XML med DTD/entiteter afvises.
- **Tor/onion:** kun Ahmias offentlige indeks via clearnet; onion-sider kontaktes aldrig af serveren (testet), onion-links er ikke klikbare i appen,
  resultater, der ligner ulovlige markedspladser, overgrebsmateriale, våben-/narkosalg eller "hacking for hire", filtreres fra, og anonyme kilder er altid "ubekræftet" (tillid ≤ 0,3).
- **Privatliv:** ingen opslag på privatpersoner; CVR bruges kun til virksomhedsdata.
- **Lister:** `INTEL_BLOCKED_DOMAINS` / `INTEL_ALLOWED_DOMAINS` (kommasepareret) + brugerens egne. Blokering vinder altid.
- **Revision:** hver research, indstillingsændring, sletning og repo-analyse skrives i aktivitetsloggen.
- **Loft:** dagligt loft pr. bruger + den eksisterende IP-baserede rate limiting.

## Test

- `backend/tests/test_intel.py` (13 tests, ingen net): parsere for alle centrale kilder, kildevalg, dybdelofter, dubletter, filtre, sikker hentning,
  verifikation, påstandskontrol, graf, GitHub-hjælpere, parallel søgning med en fejlende kilde, hele research-forløbet med og uden AI, og at onion-adresser aldrig kontaktes.
- `backend/tests/test_intel_api.py` (Postgres i CI): login, kilder, indstillinger, research, gem, eksport, dubletter i vidensbasen, tenant-isolation, graf, SSE, sletning og dagligt loft.
- `lite/tests/intel.test.js` (5 tests): SSE-parser, rapport-HTML (henvisninger, ingen klikbare onion-links, escaping), chat-værktøjet og grafen.

**Live-prøve:** `.github/workflows/intel-live.yml` kører `backend/scripts/intel_probe.py` mod de rigtige kilder, når motoren ændres, og hver mandag.
22. december 2026 svarede 22 af 28 kilder derfra. Semantic Scholar, Marginalia, GDELT og GitHub-kodesøgning afviste på grund af delte gratis lofter,
Common Crawl var overbelastet, og Jarvis' websøgning kræver serverens nøgler. Test fra serveren selv: Intelligence Center → Kilder & API → **Test alle kilder**.

## Hvad en påstands status betyder

| Status | Betydning |
|---|---|
| Efterprøvet | teksten er genfundet i kilden (ord eller AI-kontrol), og kilden er primær, omtalt af flere, eller der er mindst to |
| Én kilde | teksten er genfundet, men kun i én almindelig kilde |
| Ikke efterprøvet | der er en rigtig kilde, men indholdet er ikke kontrolleret |
| Svag | kilden støtter kun en del, eller et tal i påstanden står ikke i kilden |
| Uden belæg | kilden findes ikke, siger noget andet eller er ubekræftet |

## Ikke lavet (kendte begrænsninger)

1. **Onion-sider hentes ikke.** Det kræver en separat, isoleret Tor-tjeneste (egen container/VM uden adgang til Jarvis' net og hemmeligheder). Vercel kan ikke køre Tor.
2. **Ingen vektorsøgning (pgvector).** Der er ingen embedding-model i skyen i dag; vidensbasen bruger nøgleordssøgning med rangering. Neon understøtter pgvector, så det kan tilføjes, når der vælges en embedding-udbyder.
3. **Ingen baggrundsjobs til research.** Research kører i selve kaldet (højst ca. 4½ minut). Længere undersøgelser kan senere lægges på den eksisterende agent-jobkø.
4. **Ingen malware-scanning af filer**, fordi intet downloades eller gemmes som fil – kun tekst.
5. **Sundhedstal pr. kilde** gemmes kun i den serverinstans, der svarede (serverless). Rapportens egne tal gemmes altid.
6. **MITRE ATT&CK** slås op på teknik-ID (T1059) eller via websøgning på attack.mitre.org – hele STIX-datasættet (ca. 40 MB) er for stort til serverless.
7. **Redis/objektlager** bruges ikke; Postgres dækker behovet i dag.
