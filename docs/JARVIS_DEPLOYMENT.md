# Jarvis – udgivelse og drift

*12. december 2026. Selvhostet drift (Docker, egen AI-server) står i `INSTALL.md` og `EGEN-AI-SERVER.md`.*

## Tre dele

| Del | Mappe | Hvor | Udgives |
|---|---|---|---|
| App (PWA) | `lite/` | GitHub Pages | Automatisk fra `main` (workflow "Udgiv Jarvis Lite") |
| Server | `backend/` | Vercel-projektet `jarvis-backend` + Neon Postgres | Automatisk fra `main` (Vercel ↔ GitHub) |
| Chat-gateway | `api/` | Vercel-projektet `jarvis-ai` (Edge) | Automatisk fra `main` via GitHub Actions (`deploy-gateway.yml`), når `VERCEL_TOKEN` er sat – ellers med hånden |

## Sådan kommer en ændring live

1. Gren fra `main`, ændring, tests lokalt (`npm test` i `lite/`, browsertests med Playwright).
2. Pull request → CI (`.github/workflows/tests.yml`): JS-tests, browsertests og backend-tests mod Postgres.
3. Fletning til `main` efter grøn CI. Appen og serveren udgives af sig selv.
4. Ændres `lite/`, tælles service workerens version op (`CACHE` i `lite/sw.js`), og nye moduler lægges i `SHELL`.
5. Ændres `api/`, udgiver workflowet "Udgiv chat-gatewayen (jarvis-ai)" filerne efter grønne gateway-tests
   (`scripts/deploy-gateway.mjs`). `image.js` (betalt billedtjeneste) udgives aldrig automatisk. Uden GitHub-hemmeligheden
   `VERCEL_TOKEN` springes trinnet over, og gatewayen udgives med hånden som før.

## Miljøvariabler (navne – værdierne sættes i Vercel af ejeren)

- `jarvis-backend`: `DATABASE_URL` (Neon), `MASTER_KEY`, `CRON_SECRET`, `GROQ_API_KEY`, `GEMINI_API_KEY`,
  valgfrit `MISTRAL_API_KEY`.
- `jarvis-ai`: `GROQ_KEY`, `GEMINI_KEY`, valgfrit Upstash til global rate limiting.

## Selvhostet

`docker-compose.yml` serverer appen (`lite/`) som statiske filer på port 3000 (tjenesten `app`, Caddy) og backenden på 8000.
Det gamle Next.js-dashboard (`frontend/`) er fjernet 12/12 2026 efter Renés ja.

## Hjerteslag

Vercel Cron én gang i døgnet + GitHub Actions hvert 15. minut (`CRON_SECRET`) skubber rutiner, planer og ventende
opgaver frem.

## Database

Kun tilføjende Alembic-migrationer. Ingen tabeller droppes. Migrationer køres ved opstart på serveren.

## Rul tilbage

- App og server: ret fejlen i en ny PR, eller fremhæv en tidligere udgivelse i Vercel.
- Gateway: fremhæv den forrige udgivelse af `jarvis-ai` i Vercel.
