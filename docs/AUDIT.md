# Audit – JARVIS før 3.0

*4. december 2026. Backup: grenen `backup/pre-jarvis-3.0` (commit `0388c35`). Udviklingsgren: `feat/jarvis3`.*
*Grundlag: kørsel af alle testsuiter lokalt og i CI, headless browsertests af appen og gennemlæsning af koden. Dokumentation er ikke brugt som bevis.*

## Inventar

| Del | Teknologi | Omfang | Kører hvor |
|---|---|---|---|
| `lite/` | Vanilla JS-moduler, IndexedDB, service worker | ~5.500 linjer, 64 tests | GitHub Pages (live) |
| `api/` | Vercel Edge-funktioner (chat, tale) → Groq | 3 filer, 15 tests | Vercel `jarvis-ai` (live) |
| `backend/` | FastAPI, SQLAlchemy 2, Alembic, Postgres, Qdrant, Ollama | ~4.000 linjer, 52 tests | Ingen steder |
| `frontend/` | Next.js 15, React 19, Tailwind | 17 sider | Ingen steder – **fjernet 12/12 2026** efter Renés ja (appen er `lite/`) |
| `infra/`, `docker-compose.yml` | Caddy, SearXNG, Postgres, Qdrant, Ollama | — | Ingen steder |
| CI | `tests.yml` (alle suiter), `pages.yml` (udgiv app) | — | GitHub Actions |

## Klassifikation af funktioner

**Fuldt implementeret og verificeret**
- Appen: chat mod Groq, Jarvis Manager (plan → agenter → værktøjer → godkendelse → QA), byggeberegnere, CAD med IFC4/DXF/OBJ/STL-eksport (valideret), virksomhedsmodul, lokale brugerprofiler, proaktiv brief, stemme via server-Whisper.
- API: origin-allowlist, rate limiting, validering, model-niveauer.
- Backend-kerne (enhedstestet): policy-motor, taint, injektionsdetektion, sandkasse, model-router, agent-loop, isoleret browser (testet i Chromium), rate limiting, SSRF.

**Implementeret, men ikke verificeret i drift**
- Hele backenden som kørende tjeneste: login, chat-streaming, hukommelse med Qdrant, dokumenter, CalDAV, automationer, stemme med Whisper/Piper. Koden findes og enhedstests består, men den er aldrig startet mod en rigtig database.
- Frontend: bygger nu i CI, men har aldrig talt med en kørende backend.

**Delvist implementeret**
- Agentsystem i backend: agenter er faste definitioner i kode. Der er ingen registry i databasen, ingen pr.-agent-grænser for tokens/omkostning, og ingen metrikker.
- Opgaveudførelse: ingen persistent tilstandsmaskine. Lange opgaver lever kun i én HTTP-forbindelse.
- Brugere i appen: lokale profiler pr. enhed, ikke rigtige konti.

**Mangler**
- Multi-bruger: backendens data har ingen ejer. Samtaler, hukommelse, projekter, opgaver, dokumenter, kalender, automationer, godkendelser, notifikationer og forbrug er fælles for alle. Kalender-UID'er og hemmelighedsnavne er globalt unikke.
- Registrering, e-mailbekræftelse, nulstilling af adgangskode, roller og organisationer.
- Personlige assistent-identiteter (navn, personlighed, stemme, budget pr. bruger).
- Dashboard adskilt fra chatten. Business-, social media-, SEO- og mediestudie-moduler. Google-integrationer.
- Billed- og videogenerering med rigtige udbydere.

**Brudt (fundet og rettet i 2.0)**
- Åbent AI-API (CORS `*`), IFC4-regelbrud, DXF-tegnsæt, kodeværksted ødelagt af CAD, 3 TypeScript-fejl. Se `CHANGELOG.md`.

**Dokumentation der ikke passede**
- `docs/STATUS.md` (1.0) skrev at frontend var typetjekket; CI fandt 3 typefejl.
- `README.md` beskriver docker-installationen som kørende; den har aldrig været kørt.

## Konfiguration og hemmeligheder
- Ingen hemmeligheder i koden eller git-historikken.
- Vercel `jarvis-ai`: `GROQ_KEY` (bør roteres – den blev indsat i en chat) og en ubrugt `GEMINI_KEY` (bør slettes).
- Backend forventer `.env` med Postgres-, Qdrant-, JWT- og krypteringsnøgler (se `.env.example`).

## Miljøbegrænsninger i udviklingen
- Pakker kan ikke installeres i udviklingsmiljøet, så FastAPI/SQLAlchemy-tests og frontend-build køres i GitHub Actions (med en rigtig Postgres-container).
- Playwright + Chrome er tilgængelige og bruges til browsertests.
