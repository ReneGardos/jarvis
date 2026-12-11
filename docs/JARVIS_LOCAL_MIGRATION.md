# Fra sky til lokal drift

*Køreplan – ikke afprøvet fra ende til anden. Intet her er nødvendigt nu; Jarvis kører i skyen.*

## Tre tilstande

| Tilstand | App | AI | Server og data |
|---|---|---|---|
| Sky (nu) | GitHub Pages | Gratis udbydere via `jarvis-ai` | Vercel + Neon |
| Hybrid | GitHub Pages | Egen AI-server først, gratis udbydere som reserve | Vercel + Neon |
| Lokal | Fra egen maskine | Kun Ollama | `docker compose` (Postgres, Qdrant, SearXNG, Caddy) |

Hybrid findes allerede: appens **Egen AI-server** (Brug først / Kun reserve) og gatewayens `AI_CUSTOM_URL`.

## Hvad der allerede er forberedt

- Agenterne kender ikke udbyderen: de beder registret om en model i en klasse (`local_small`, `local_large`, `local_code`, `cloud`).
- Adresser og nøgler kommer fra miljøvariabler (`OLLAMA_URL`, `DATABASE_URL`, `QDRANT_URL`).
- `docker-compose.yml`, `scripts/install.sh`, `scripts/pull_models.sh`, backup og gendannelse findes.
- Pris-firewallen behandler Ollama som `local`: ingen pris, altid tilladt.

## Trin, når det bliver aktuelt

1. Kør `./scripts/install.sh` på maskinen (se `docs/INSTALL.md`). Den starter database, vektordatabase, søgning og Ollama.
2. Eksportér data fra Neon (`pg_dump`) og indlæs i den lokale Postgres. Kør `alembic upgrade head`.
3. Vælg modeller, der passer til maskinen (se `JARVIS_MODEL_ROUTING.md`), og hent dem med `scripts/pull_models.sh`.
4. Peg appen på den lokale server og sæt AI-tilstanden til egen server (se "Hvad der mangler" herunder).
5. Slå cloud-modellerne fra i modeloversigten. Med `AI_ALLOW_PAID_PROVIDERS=false` og ingen gratis nøgler er alt lokalt.

## Hvad der mangler, før det er en ren konfigurationsændring

- Appens chat taler med `jarvis-ai` på en fast adresse (`CHAT_API` i `lite/core.js`); den skal kunne sættes i indstillingerne.
- Tale-til-tekst bruger Groq Whisper; lokal Whisper findes kun i backend-koden og er ikke koblet til appen.
- Indlejringer (embeddings) til Qdrant kræver en lokal embed-model; i skyen bruges tekstsøgning.
- Hele kæden er ikke kørt på en M1 med 16 GB.
