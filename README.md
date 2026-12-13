# Jarvis – personlig AI-assistent

## JARVIS 2.0 – sådan hænger det sammen

| Del | Hvor | Status |
|---|---|---|
| **App** (`lite/`) | PWA på GitHub Pages: https://renegardos.github.io/jarvis/ | Live. Chat, Jarvis Manager, CAD, beregnere, virksomhed, brugere, stemme |
| **AI-server** (`api/`) | Vercel-projektet `jarvis-ai` (Groq). Nøglen ligger som miljøvariablen `GROQ_KEY` | Live, hærdet |
| **Fuld server** (`backend/` + appen `lite/`) | Docker Compose på egen Mac/server | Klar, men ikke i drift endnu |

**Test alt:** `npm test` (API + app) og `cd backend && python -m pytest -q`. CI kører det samme ved hvert push.

**Deploy:**
- App: push til `main` → workflowet "Udgiv Jarvis Lite" tester og udgiver `lite/`.
- AI-server: deploy `api/` til Vercel-projektet `jarvis-ai` (preview først, derefter produktion).
- Fuld server: `./scripts/install.sh` (se nedenfor). Browser-agenten kræver denne del.

**Jarvis Manager:** vælg "Jarvis Manager" som assistent i appen, eller skriv `/auto` foran en opgave. Se [CHANGELOG.md](CHANGELOG.md).

## Infrastruktur – 0 kr. om måneden, Mac'en som server

Seks motorer på én fælles, genstartssikker opgavekø (Postgres): **Computer** (Playwright/Chromium i stedet for E2B),
**Telefoner** (iPhone via Genveje, Android via ADB på Mac'en), **Google** (Search Console + Analytics), **Sociale medier**
(officielle API'er, godkendelse før udgivelse), **Medier** (FFmpeg, Piper, Whisper, ComfyUI – lokalt) og **Mac-server/cloud**
(launchd, sundhed, backup). `ZERO_COST_MODE=true` er standard og blokerer alt betalt uden at slette nøgler.
I appen: **Infrastruktur** (+-menuen, kommandopaletten eller System-siden).

- Opsætning: [docs/ZERO_COST_SETUP.md](docs/ZERO_COST_SETUP.md) · Mac-server: [docs/MAC_SERVER.md](docs/MAC_SERVER.md)
- Motorer: [Computer](docs/COMPUTER_ENGINE.md) · [Telefoner](docs/PHONE_BRIDGE.md) · [Google](docs/GOOGLE_ENGINE.md) · [Sociale medier](docs/SOCIAL_ENGINE.md) · [Medier](docs/MEDIA_ENGINE.md)
- Arkitektur og status: [implementering](docs/ZERO_COST_INFRASTRUCTURE_IMPLEMENTATION.md) · [audit](docs/ZERO_COST_INFRASTRUCTURE_AUDIT.md) · [status pr. integration](docs/INTEGRATION_STATUS.md)

---


Din egen AI-assistent, som du ejer og kontrollerer. Den kører lokalt med open source-modeller og bruger cloudmodeller
(Anthropic/OpenAI) som supplement inden for et fast månedsbudget.

**Funktioner**
* Chat med streaming, 8 specialagenter (Personal, Research, Developer, Business, Marketing, Finance, Planning, Document) og en hovedassistent der fordeler opgaver
* Hukommelse med kort- og langtidshukommelse, automatisk udtræk og fuld kontrol over at se, rette, fastgøre og slette
* Kalender med tovejs-synk til Apple iCloud (CalDAV), opgaver med prioritet, deadlines og påmindelser, projekter, dags- og ugeplaner
* Stemme med wake word "Jarvis", løbende samtale, afbrydelse, dansk/engelsk, lokal Whisper og Piper – virker på computer og mobil
* Internet research via lokal SearXNG (Google, Bing, DuckDuckGo m.fl.) med kildehenvisninger og gemte rapporter
* Dokumenter: PDF, Word, Excel, PowerPoint, TXT, CSV, kode og billeder – søgning, resuméer og oprettelse af nye dokumenter
* AI-programmør der arbejder i dine projektmapper med kontrolleret filadgang, godkendelse og automatisk backup
* Automatiseringer (cron): dagsrapporter, agent-prompts, overvågning af websider og påmindelser – med push til mobil
* Model Management: lokale og cloudmodeller, automatisk valg efter kompleksitet, budgetloft, forbrugsoversigt og krypterede nøgler
* Sikkerhed: login, krypterede hemmeligheder, policy-motor, godkendelser, beskyttelse mod prompt injection, aktivitetslog og krypteret natlig backup

**Kom i gang:** `./scripts/install.sh` → http://localhost:3000. Se [docs/INSTALL.md](docs/INSTALL.md).

| Dokument | Indhold |
|---|---|
| [docs/INSTALL.md](docs/INSTALL.md) | Hardware, installation, Apple Kalender, mobil/HTTPS, drift, fejlfinding |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Opbygning, dataflow, modelvalg, hukommelse, udvidelse |
| [docs/API.md](docs/API.md) | Alle endpoints, SSE-hændelser, risikoniveauer |
| [docs/SECURITY.md](docs/SECURITY.md) | Sikkerhedsmodel og anbefalinger |
| [docs/INTELLIGENCE.md](docs/INTELLIGENCE.md) | Intelligence Engine: kilder, research-agent, kildekontrol, vidensbase |
| [docs/STATUS.md](docs/STATUS.md) | Hvad er testet, og næste skridt |

```
jarvis/
├── backend/        FastAPI · SQLAlchemy · Alembic · tests/
├── infra/          Caddyfile · SearXNG-konfiguration
├── scripts/        install · gen_secrets · pull_models · download_voices · backup · restore
├── docs/
└── docker-compose.yml
```
