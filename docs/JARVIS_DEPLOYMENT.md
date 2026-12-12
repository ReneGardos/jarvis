# Jarvis – udgivelse og drift

*12. december 2026. Selvhostet drift (Docker, egen AI-server) står i `INSTALL.md` og `EGEN-AI-SERVER.md`.*

## Tre dele

| Del | Mappe | Hvor | Udgives |
|---|---|---|---|
| App (PWA) | `lite/` | GitHub Pages | Automatisk fra `main` (workflow "Udgiv Jarvis Lite") |
| Server | `backend/` | Vercel-projektet `jarvis-backend` + Neon Postgres | Automatisk fra `main` (Vercel ↔ GitHub) |
| Chat-gateway | `api/` | Vercel-projektet `jarvis-ai` (Edge) | **Ikke koblet til Git** – udgives som filer |

## Sådan kommer en ændring live

1. Gren fra `main`, ændring, tests lokalt (`npm test` i `lite/`, browsertests med Playwright).
2. Pull request → CI (`.github/workflows/tests.yml`): JS-tests, browsertests, backend-tests mod Postgres, frontend-build.
3. Fletning til `main` efter grøn CI. Appen og serveren udgives af sig selv.
4. Ændres `lite/`, tælles service workerens version op (`CACHE` i `lite/sw.js`), og nye moduler lægges i `SHELL`.
5. Ændres `api/`, udgives `jarvis-ai` særskilt med de ændrede filer.

## Miljøvariabler (navne – værdierne sættes i Vercel af ejeren)

- `jarvis-backend`: `DATABASE_URL` (Neon), `MASTER_KEY`, `CRON_SECRET`, `GROQ_API_KEY`, `GEMINI_API_KEY`,
  valgfrit `MISTRAL_API_KEY`.
- `jarvis-ai`: `GROQ_KEY`, `GEMINI_KEY`, valgfrit Upstash til global rate limiting.

## Hjerteslag

Vercel Cron én gang i døgnet + GitHub Actions hvert 15. minut (`CRON_SECRET`) skubber rutiner, planer og ventende
opgaver frem.

## Database

Kun tilføjende Alembic-migrationer. Ingen tabeller droppes. Migrationer køres ved opstart på serveren.

## Rul tilbage

- App og server: ret fejlen i en ny PR, eller fremhæv en tidligere udgivelse i Vercel.
- Gateway: fremhæv den forrige udgivelse af `jarvis-ai` i Vercel.
