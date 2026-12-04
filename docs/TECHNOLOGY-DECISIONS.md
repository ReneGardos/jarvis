# Teknologibeslutninger

Hver beslutning: hvad, hvorfor, alternativer, og hvad der skal til for at ændre den.

## TD-1 Cloud-drift af backend: Vercel (FastAPI) + Neon Postgres
*Besluttet 4. dec. 2026 af René: "cloud nu, Mac senere".*
- **Hvorfor:** Vercel kører FastAPI uden ekstra konfiguration som Vercel Functions (Python-runtime, grænse 500 MB pr. funktion, cron jobs og streaming). Neon har en gratis plan og en indbygget PgBouncer til serverless. Begge findes allerede på Renés konti. Ingen Mac skal være tændt.
- **Begrænsninger:** serverless har kolde starter og tidsgrænser, så lange opgaver kræver en jobkø (TD-5). Lokale modeller (Ollama), Whisper/Piper og den isolerede browser kører ikke på Vercel; de hører til i den selvhostede udgave.
- **Neon-forbindelse:** appen bruger den poolede forbindelse (`-pooler` i værtsnavnet). Den kører PgBouncer i transaction mode, så asyncpg skal have `statement_cache_size=0` og unikke navne på prepared statements. Migrationer kører over den direkte forbindelse.
- **Alternativer:** Fly.io/Render (fuld container, men ny leverandør og konto); kun Mac (kræver tændt maskine).

## TD-2 Multi-tenant-isolation i datalaget (SQLAlchemy ORM-hændelser)
- Alle tabeller med brugerdata får `user_id` (via `Owned`-mixin).
- En `do_orm_execute`-hændelse lægger automatisk `user_id = <aktuel bruger>` på alle SELECT/UPDATE/DELETE, der rammer ejede tabeller (`with_loader_criteria`).
- En `before_flush`-hændelse sætter ejer på nye rækker og afviser ændring eller sletning af andres rækker.
- **Lukket som standard:** en forespørgsel mod ejede tabeller uden aktuel bruger fejler i stedet for at returnere alt. Systemjob (planlægger, bootstrap) skal eksplicit køre som en bestemt bruger eller med `tenant_bypass`.
- **Hvorfor:** isolationen afhænger ikke af, at hver eneste route husker et filter. Ruterne filtrerer stadig selv (forsvar i dybden), og cross-tenant-tests verificerer begge lag.
- **Alternativ:** Postgres Row Level Security. Det er stærkt, men kræver `SET` pr. transaktion, som ikke spiller pænt med PgBouncer i transaction mode. Det kan tilføjes senere som ekstra lag.

## TD-3 Migrationer
`0001` opretter skemaet direkte fra modellerne. Derfor er `0002` og senere skrevet **idempotent** (tjekker om kolonner og tabeller findes), så de virker både på en ny database og på en database fra 1.0.

## TD-4 Vektorsøgning
- Selvhostet: Qdrant som i dag (med `user_id` i payload og filter på hver søgning).
- Cloud: Postgres-tekstsøgning i første omgang (ingen ekstra tjeneste). `pgvector` på Neon er næste skridt, når embeddings kan laves i skyen.

## TD-5 Lange opgaver
Opgaver gemmes som en persistent tilstandsmaskine i Postgres (`CREATED → PLANNING → … → COMPLETED/FAILED/CANCELLED`) og drives i små skridt. På Vercel trigges skridtene af Vercel Cron og af klientens polling. Selvhostet kører en APScheduler-worker. Redis indføres ikke, før der er et konkret behov.

## TD-6 Browserautomation
Playwright/Chromium i backenden (selvhostet). Ikke på Vercel Functions på grund af størrelse og tidsgrænser. Valgt frem for browser-scraping-tjenester for at holde data hos brugeren.

## TD-7 LLM-udbydere
Standardiseret adapter-interface i `backend/app/llm/providers.py`. Groq bruges via det OpenAI-kompatible endpoint. Anthropic, OpenAI og Gemini tilføjes som adaptere med samme interface. Lokal-only-tilstand blokerer cloud-udbydere i routeren.
