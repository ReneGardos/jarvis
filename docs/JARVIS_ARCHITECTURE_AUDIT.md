# JARVIS 3.0 Ultimate – arkitektur-audit

*11. december 2026. Grundlag: hele repoet `ReneGardos/jarvis` på `main` (commit `f7c11fc`, PR #145), alle JavaScript-tests kørt
lokalt, den udgivne app og projektets statusnoter. Backup: grenen `backup/pre-jarvis-3.0-ultimate`. Udvikling:
`feature/jarvis-3.0-upgrade`. (Grenen `backup/pre-jarvis-3.0` fandtes allerede fra 4. december og er ikke rørt.)*

## 1. Arkitektur, som den faktisk er

| Lag | Hvad | Hvor det kører | Status |
|---|---|---|---|
| `lite/` | Appen René bruger: PWA i ren JavaScript (178 moduler, ca. 46.000 linjer), IndexedDB, service worker | GitHub Pages `renegardos.github.io/jarvis` | Live. Udgivet version = `main` (deployment `f7c11fc`, 9. dec.) |
| `api/` | Edge-funktioner: `chat`, `stt`, `tts`, `image`, `news` (+ ny `models`) | Vercel-projektet `jarvis-ai` | Live. **Udgives med hånden** – ikke automatisk ved merge |
| `backend/` | FastAPI: 28 rute-filer, 243 endpoints, 35 tabeller, migrationer 0001–0015, 23 agent-definitioner, opgave-motor med tilstandsmaskine | Vercel-projektet `jarvis-backend` (Frankfurt) + Neon Postgres | Live |
| `frontend/` | Next.js 15-dashboard til backend | Ingen steder | Bygges og typetjekkes i CI, men er ikke udgivet. Appen er `lite/` |
| `mac/`, `ios/` | Jarvis til Mac (hjemmebase/enheder), iOS-app (Swift) | Brugerens egne maskiner | Testet i CI; ikke bekræftet på Renés enheder |
| `selfhost/` | Egen AI-server: Ollama + adgangsvagt (gate) + Caddy | Lejet server eller egen Mac | Scripts testet med efterligninger; ikke prøvet på en rigtig server |
| `infra/`, `docker-compose.yml` | Postgres, Qdrant, Ollama, SearXNG, Caddy til fuld lokal drift | Ikke i brug i skyen | Skrevet; bruges først ved lokal drift |

GitHub Pages er den aktive app – ikke en gammel kopi og ikke en omdirigering. Den taler med to servere: `jarvis-ai` (chat, tale, billeder)
og `jarvis-backend` (konti, synkronisering, agenter, enheder, mail m.m.).

De teknologier, specifikationen nævner (Next.js, FastAPI, SQLAlchemy, Alembic, PostgreSQL, Qdrant, Ollama, SearXNG), findes alle i repoet.
I skyen bruges **ikke** Qdrant (søgning sker i Postgres uden vektordatabase), Ollama eller SearXNG – de hører til den lokale opsætning.

## 2. Hvad virker (målt i dag)

- 671 app-tests og 69 API-tests består lokalt (før arbejdet: 665 og 46).
- 24 browsertests og backend-suiten (ca. 60 testfiler, Postgres) kører i CI ved hvert push.
- Flere brugere, roller og dataisolation pr. bruger i datalaget (`backend/app/db/tenant.py`: alle ejede tabeller filtreres automatisk).
- Opgave-motor med køer, genforsøg, godkendelser, QA-runde og genoptagelse efter genstart (`backend/app/orchestration/`).
- Enheder: parring med kode, hjemmebase der selv henter opgaver (ingen åbne porte), godkendelsesniveauer (`docs/ENHEDER.md`).
- MCP-klient med OAuth, krypterede tokens pr. bruger og krav om brugerens ja til alt, der ikke er læsning.

## 3. Hvad var brudt eller svagt

| # | Problem | Alvor | Status |
|---|---|---|---|
| 1 | **Chatten hang på én udbyder.** `api/chat.js` kendte kun Groq (plus Gemini som eneste reserve, kun for tekst). Når Groqs lofter var nået, fik man "AI'en er travl" | Kritisk | **Rettet** – se `JARVIS_AI_ENGINE.md` |
| 2 | **Groq strammer gratis-planen 14. december 2026** til 10 kald/minut og 100 kald/døgn pr. model (to uafhængige kilder; Groqs egen side er ikke læst direkte). Med fem modeller i kæden er det ca. 500 chat-svar i døgnet for alle brugere tilsammen | Kritisk | Afbødet: flere gratis udbydere kan nu kobles på med en nøgle hver |
| 3 | **Et svar, der døde undervejs, blev markeret som færdigt** (`done` blev sendt efter en afbrudt strøm), og et svar der døde før første ord gav fejl i stedet for at prøve næste model | Høj | **Rettet** |
| 4 | **Ingen 0 kr.-garanti i backend.** Standardbudgettet var 400 kr./md., og en Anthropic- eller OpenAI-nøgle blev brugt automatisk ved svære opgaver. Stemmen havde en skjult betalt reserve (OpenAI TTS) | Høj | **Rettet** – pris-firewall, betalt AI kræver udtrykkelig tilladelse |
| 5 | En udbyder, der ikke svarede, kunne holde chatten fast, til appens vagthund slog til efter 45 sek. | Middel | **Rettet** – 20 sek. forbindelsesloft pr. udbyder, derefter næste |
| 6 | Ugyldig nøgle (401) hos en udbyder blev prøvet én gang pr. model | Lav | **Rettet** – hele udbyderen springes over |
| 7 | Rate limiting på `jarvis-ai` er pr. edge-instans, ikke global | Middel | Åben – kræver en delt database (fx Upstash) |
| 8 | `api/` udgives med hånden; en merge ændrer ikke den kørende chat-server | Middel | **Rettet** 12/12 (Renés ja): `.github/workflows/deploy-gateway.yml` udgiver efter grønne tests, når `VERCEL_TOKEN` er sat. `image.js` (betalt) udgives aldrig automatisk |
| 9 | Tre gamle åbne pull requests (#25, #26, #34) med konflikter | Lav | **Lukket** 12/12 |
| 10 | Kalenderen er én fælles CalDAV-konto i serverens miljø, ikke pr. bruger | Middel | **Rettet** 12/12 – agenterne bruger brugerens egen kalender (forbindelser); den fælles er reserve |
| 11 | Agenterne på serveren kan højst arbejde ca. 3½ minut ad gangen (Vercel-grænse) og tikker hvert 15. minut | Middel | Åben – kræver en altid-tændt arbejder (lejet server) |
| 12 | Backend-tests kan ikke køres i udviklingssandkassen (ingen pakkeinstallation) – de kører kun i CI | Lav | Vilkår |

## 4. Dubletter og sammenfald

- To chat-veje: appens chat går til `jarvis-ai` (`api/chat.js`); server-agenterne går gennem `backend/app/llm/`. De deler nu samme
  pris-regler, men er stadig to stykker kode. At samle dem (agenterne kalder gatewayen, eller omvendt) er næste skridt i AI-motoren.
- To dashboards: `lite/` (i brug) og `frontend/` (ikke udgivet). **`frontend/` er fjernet 12/12** efter Renés ja; selvhostet drift serverer nu `lite/`.
- Siderne `forbind` og `forbindelser` i appen overlappede – nu forbundet begge veje (12/12): guidekort øverst på Forbindelser, knap fra guiden.

## 5. Sikkerhed

Fundet i orden: ingen hemmeligheder i koden (gitleaks i CI), origin-allowlist på alle `api/`-funktioner, nøgler kun på serveren,
krypteret nøgleboks, dataisolation pr. bruger, godkendelse før handlinger med konsekvens, SSRF-værn, taint-sporing mod prompt-injektion.

Åbne punkter: global rate limiting (pkt. 7), og at pris-firewallen ikke kan se, om der er slået betaling til på selve kontoen hos en
udbyder – den sikrer kun, at Jarvis aldrig selv vælger en udbyder, der er klassificeret som betalt.

## 6. Hvad specifikationen beder om, som ikke findes endnu

Se `JARVIS_MASTER_IMPLEMENTATION_ROADMAP.md` for hele listen med status pr. modul. De største huller: én fælles AI-motor for både chat og
agenter, beskeder gemt på serveren med request-id (i dag gemmes samtaler på enheden og synkroniseres), realtids-opdatering af agent-status
(i dag forespørgsler), selvforbedring afprøvet mod rigtig GitHub, og video-generering.
