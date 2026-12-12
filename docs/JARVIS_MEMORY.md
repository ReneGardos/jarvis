# Jarvis – hukommelse

*12. december 2026. Teknikken bag (Postgres som sandhed, vektorindeks, forfremmelse og udløb) står i
`ARCHITECTURE.md` under "Hukommelse" og i `INTELLIGENCE.md`.*

## To lag

| Lag | Hvor | Hvad |
|---|---|---|
| Appens hukommelse | `lite/memkind.js`, synkroniseret med serveren | Det, du fortæller Jarvis i chatten; virker også uden server |
| Serverens hukommelse | `backend/app/memory/` (Postgres + vektorer) | Bruges af agenterne og rutinerne, også når appen er lukket |

## Hvert minde har

- **Type**: præference, fakta, projekt, beslutning, plan, person, opgave.
- **Sikkerhed**: *bekræftet* (du har sagt ja), *sagt* (du har nævnt det), *antaget* (Jarvis har sluttet det).
  Antagelser bruges forsigtigt og kan rettes eller slettes.
- **Kilde**: samtale, dokument, mail, rutine.
- **Udløb**: korttidsminder udløber efter 14 dage, medmindre de bruges ofte eller er vigtige.

## Regler

- Et nyt minde, der modsiger et gammelt, erstatter det (`superseded_by`) i stedet for at hobe sig op.
- Indhold fra nettet, mails og dokumenter bliver aldrig til *bekræftede* minder af sig selv.
- Hver bruger har sin egen hukommelse; agenter ser kun ejerens.
- Du kan se, rette og slette dine minder under Mere → Hukommelse.

## Semantisk søgning i Postgres (12. dec. 2026, migration 0017)

Før: semantisk søgning krævede Qdrant + Ollama-embeddings, som ikke findes på Vercel – i produktion søgte hukommelsen kun på
ord. Nu: hvert minde får en vektor fra Googles gratis embedding-model (`gemini-embedding-001`, 256 dimensioner) med serverens
eksisterende Gemini-nøgle, gemt som JSON i `memories.embedding` (+ `embed_model`). En søgning kombinerer nøgleord (bøjninger,
delord) og betydning (cosinus ≥ 0,62) – den højeste lighed tæller, derefter den normale rangering (vigtighed, alder, fastgjort).
Ingen pgvector-udvidelse kræves, så det virker på enhver Postgres. Ældre minder får en vektor i hjerteslaget (64 pr. bruger pr.
kørsel). Ingen nøgle, loft eller netværksfejl → 5 minutters pause, og søgningen bruger nøgleord som før. Brugerisolation er den
samme som for resten af tabellen (alle forespørgsler går gennem brugerens session). Qdrant er stadig et valgfrit ekstra.
Kode: `backend/app/memory/embedder.py`, `service.py` (`_embed`, `_semantic`, `backfill`). Test: `tests/test_embedder.py`,
`tests/test_memory_api.py::test_semantic_search_in_postgres_without_qdrant` (Postgres, CI).
