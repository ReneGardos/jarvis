> **Forældet som samlet status.** Den løbende status står i [JARVIS_IMPLEMENTATION_STATUS.md](JARVIS_IMPLEMENTATION_STATUS.md). Denne fil er kun historik.

# Status – JARVIS 3.0 (4. december 2026)

Udvikling på `feat/jarvis3`; testede dele merges til `main` (PR #1 udgav app-delen).

| Trin | Indhold | Status |
|---|---|---|
| 1 | Audit, roadmap, teknologibeslutninger | ✅ |
| 2a–b | Flere brugere, roller, tenant-isolering, konto-flows | ✅ testet (Postgres i CI) |
| 2c | Backend på Vercel + Neon | ✅ i drift: https://jarvis-backend-gilt-seven.vercel.app (Frankfurt), migrationer 0001–0006 kørt, ejerkonto oprettet |
| 3 | Kommandocentral (dashboard), agent-oversigt, konto i appen | ✅ udgivet 4. dec. (design tilpasses referencebillede når det kommer) |
| 4 | Persistente agent-opgaver: timeout, retry, annullering, QA, genoptagelse, agent-registret, sporing, forbrug pr. opgave, løkkeværn, godkendelser i appen | ✅ i drift – kræver en modelnøgle (GROQ_API_KEY) for at kunne svare |
| 5 | Hukommelse og dokumenter: søgning uden vektordatabase, dubletter, godkendelse, eksport | ✅ i drift |
| 6 | Udvikling/computerstyring i skyen | ⏳ ikke startet (sandkasse findes kun selvhostet) |
| 7 | CAD: interaktiv plan-editor, glTF, BR18-kontroldatoer | ✅ udgivet |
| 8 | Firma/sociale medier/SEO/medier | 🟡 SEO-tjek i drift (app, server, marketing-agent); sociale medier kræver Renés konti (OAuth) |
| 9 | Påmindelser og automationer i serverless (cron) | ✅ i drift 1×/døgn; hvert 15. min når CRON_SECRET er sat |
| 10 | Sikkerhed: afhængighedsscanning, hemmelighedsscanning, opgraderinger | ✅ alle scanninger rene |
| + | Synkronisering mellem enheder (tre-vejs-fletning), notifikationer (Web Push: morgenbrief, påmindelser), fuld dataeksport | ✅ i drift (migration 0007–0008) – se docs/REVIEW-2026-12.md |

Udgivet: appen (GitHub Pages, v53) og serveren (Vercel, Frankfurt). PR #1–#9 merget efter grøn CI. Ejerpanel i appen til AI-nøgler; nødnulstilling af ejerens adgangskode via ADMIN_PASSWORD_RESET.

**Mangler fra René:** `GROQ_API_KEY` på jarvis-backend (ellers kan server-agenterne ikke svare), `CRON_SECRET`
(Vercel + GitHub) og `JARVIS_API_URL` (GitHub) for påmindelser hvert 15. minut, og skift af startadgangskoden.

---

# Tidligere status – version 1.0 (27. november 2026)

## Implementeret (fase 1–10)

| Fase | Indhold | Status |
|---|---|---|
| 1 | Projektstruktur, docker-compose (Postgres, Qdrant, Ollama, SearXNG, Caddy), hemmeligheder | ✅ |
| 2 | Dashboard med 15 sektioner, mørkt tema, mobilvenligt, PWA-manifest | ✅ |
| 3 | FastAPI, 15 tabeller, Alembic-migrationer, login, audit | ✅ |
| 4 | Ollama, OpenAI (+ kompatible), Anthropic, automatisk modelvalg, budgetloft, forbrug | ✅ |
| 5 | Hukommelse: kort/lang, udtræk, erstatning, rangering, fastgørelse, CRUD, fallback | ✅ |
| 6 | Stemme: VAD, wake word, løbende samtale, barge-in, Whisper, Piper, dansk/engelsk | ✅ |
| 7 | 8 agenter, orkestrator (direkte/én/flere), værktøjsloop, værktøjer begrænset pr. agent | ✅ |
| 8 | Dokumenter (8 formater + vision), søgning, resumé, oprettelse; research med kilder | ✅ |
| 9 | Kalender (CalDAV/iCloud), opgaver, påmindelser, automatiseringer, ntfy/e-mail | ✅ |
| 10 | Policy-motor, godkendelser, taint tracking, sandbox, SSRF-værn, backup/gendannelse | ✅ |

## Testet i udviklingsmiljøet

* **31 automatiserede tests består** (`backend/tests/test_core.py`): adgangskoder, JWT, kryptering, policy
  (inkl. at AI'en aldrig kan ændre sikkerhed), detektion af prompt injection, modelrouter og budget, hukommelsesrangering
  og -udtræk, værktøjsprotokol, agent-loop og orkestrator med falsk model, sandbox (udbrud via `..`, symlinks og
  `.env`), kommandotilladelser, kørsel af pytest i sandboxen, parsing af Word/Excel/PowerPoint/CSV, opdeling i tekststykker
  og ledige tidsrum.
* Hele backend kompilerer og er lint-ren (ruff F/E9/B).
* Hele frontend er syntaks- og typetjekket med TypeScript.

## Ikke kørt endnu – kræver din maskine

- **iOS-appen** (`ios/`): bygger i CI med Xcode og xtool (app, widget og Siri-data), men er ikke installeret på en
  rigtig iPhone endnu. Følg `ios/README.md` på din Mac M1 og kør `./install.sh`.
- **Jarvis til Mac** (`mac/`): testet i CI på macOS (Python 3.9 og 3.12, rigtige macOS-kommandoer), men ikke på
  Renés Mac endnu. Første gang skal macOS have tilladelse til skærmoptagelse og tilgængelighed.
- **Rutiner** kører kun når serverens ur tikker: 1×/døgn kl. 6:07 indtil CRON_SECRET er sat (så hvert 15. min).
- **Agent-opgaver og rutiner med agenter/spørgsmål** kræver Groq-nøglen i ejerpanelet. Svar-assistenten, websideovervågning og GitHub-spejderen virker uden.

Udviklingsmiljøet havde ingen netværksadgang til pakkeinstallation og ingen Docker-daemon. Derfor er følgende **skrevet
færdigt, men ikke kørt ende-til-ende**: opstart af FastAPI mod en rigtig Postgres, `next build`, kald til
Ollama/Qdrant/SearXNG, iCloud-synk, Whisper/Piper og stemme i browseren.

**Første skridt hos dig:**
1. `./scripts/install.sh`
2. `docker compose exec backend pytest -q` (samme tests i containeren)
3. Log ind → *Overblik → Systemstatus* skal vise database/ollama/qdrant som "kører"
4. Prøv: chat "Hvad er klokken?" (værktøj), upload en PDF og søg i den, opret en opgave med påmindelse, start Voice
5. Meld fejl tilbage (gerne med `docker compose logs backend`), så retter vi dem i næste iteration

## Forslag til næste iteration

* Integrationstests mod Postgres/Qdrant i Docker (pytest + testcontainers)
* Godkendelse direkte fra ntfy-notifikationen (handlingsknapper)
* E-mail-indbakke som datakilde (IMAP, skrivebeskyttet)
* Ugentlig automatisk "hukommelsesrevision", hvor Jarvis foreslår sammenlægninger
* Native tool calling for cloudmodeller (hurtigere og mere stabilt end JSON-protokollen)
* Git-integration for Developer-agenten (branch + diff i godkendelsen i stedet for hele filen)
