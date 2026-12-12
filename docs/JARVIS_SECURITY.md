# Jarvis – sikkerhed

*12. december 2026. Grundmodellen (policy, godkendelser, taint tracking, kryptering) står i `SECURITY.md`. Her er det,
der er kommet til med 3.0 og den nuværende drift på Vercel og Neon.*

## Flere brugere

- Alle tabeller med brugerdata arver `Owned` (`user_id`). Sessionen kender den aktuelle bruger, og ORM-hændelser
  lægger ejer-filteret på hver forespørgsel og afviser skrivning til andres data. Uden en aktuel bruger fejler
  forespørgslen (lukket som standard). Testet mod rigtig Postgres i CI (`test_tenant_api.py` m.fl.).
- Roller: `super_admin`, `org_admin`, `user`, `restricted`. Kun `super_admin` kan lægge nøgler ind og se platformen.

## Nøgler og hemmeligheder

- **Aldrig i koden, aldrig i chatten.** Nøgler lægges i Vercel (miljøvariabler) eller i appen (Konto → Nøgler), som
  sender dem direkte til serveren. Serveren krypterer dem (Fernet) i tabellen `secrets` og viser dem kun maskeret.
- Nøgler fra Vercel-miljøet (`GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`) flyttes krypteret ind ved opstart;
  skiftes en nøgle i Vercel, erstatter den den gamle (`llm/registry.seed`).
- Appen (PWA) har ingen private nøgler. Chatten går gennem gatewayen (`api/`), der har sine egne nøgler og kun
  svarer kendte afsendere (origin-allowlist).
- Forbindelser (Google, Microsoft, GitHub, IMAP) gemmes krypteret pr. bruger (`connect:<bruger-id>`), og OAuth-tokens
  fornyes på serveren.

## Gateway og misbrug

- `api/_guard.js`: kendte afsendere, størrelseslofter, rate limiting (global med Upstash, ellers pr. instans).
- Afviste modelkald logges som `[gateway] udbyder:model status` – aldrig nøgler eller indhold.

## Agenter og handlinger udefra

- Webhook-data og indhold fra nettet, mails og dokumenter pakkes ind som ubetroet data og kan ikke give ordrer.
- Rutiners betingelser er faste sammenligninger (`services/conditions.py`); ukendte operatorer smides væk.
- Mail via Googles Gmail-forbindelse kan ikke sendes af Jarvis – den lægges som kladde, og brugeren trykker Send.
- Handlinger med konsekvens kræver altid et ja (godkendelser, plankortets "Ja", bekræftelse før mail/faktura).

## Drift

- Vercel-projekterne: `jarvis-ai` (gateway), `jarvis-backend` (FastAPI). Databasen er Neon Postgres.
- Databaseændringer sker kun som tilføjende Alembic-migrationer – tabeller droppes ikke.
- Main overskrives aldrig uden godkendelse; alt går gennem pull requests med grøn CI.
