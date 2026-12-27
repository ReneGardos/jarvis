# Personlig intelligens

Laget ligger i `backend/app/personal/`. Det samler data, der allerede findes, og opretter ikke nye kopier af dem.

```
opgaver, regninger, firma, ansøgninger (sync_docs)   mail og kalender (hub.py)   minder   agent-opgaver   bank
                                   └──────────── service.load ────────────┘
                                                      │
                context.py (hvad hænger sammen)  →  insights.py (hvad betyder det)  →  attention.py (er det nyt)
                                                      │
                             recommendations (tabel)  →  siden Stabschef, chatten, morgenbriefen, notifikationer
```

Kun `service.py` bruger database og net. Resten er rene funktioner, som kan prøves alene. **AI bruges kun to steder:** når en agent udfører noget, brugeren har sagt ja til, og når en beskrivelse skal gøres til en færdighed. En gennemgang koster derfor ingen tokens.

## API (`/api/personal`, kræver login og adgang til Agenter)

| Kald | Hvad |
|---|---|
| `GET /overview` | Åbne anbefalinger, igangværende og færdige opgaver, niveau, stilletid |
| `POST /refresh?force=` | Gennemgå nu. Højst hvert 3. minut uden `force` |
| `GET /recommendations?status=` | `open`, `snoozed`, `accepted`, `rejected`, `done`, `resolved`, `all` |
| `POST /recommendations/{id}` | `{what: accept, reject, snooze, done, open, days, note, agent}` |
| `GET /context?q=&node=` | Alt, der hænger sammen med en ting |
| `POST /context/unlink` | `{link, undo}`: de to hører ikke sammen |
| `GET /finance`, `GET /report?kind=dag\|uge\|maaned` | Økonomi og rapporter |
| `GET /plan?days=1-7` | Forslag til dagen eller ugen og en tidslinje. Gemmer ikke noget |
| `POST /plan` | Samme, med `{days, minutes: {id: min}, skip: [id]}` |
| `GET /now?minutes=` | Bedste næste skridt, dagens overskrift og kapacitet for ugen |
| `GET /close` | Luk dagen: klaret, ikke nået og en dag med plads |
| `GET /documents/changes?q=` | De to seneste udgaver af et dokument, ordret før og nu |
| `POST /case` | `{ids, note}`: en sag løses af én opgave med ét samlet udkast |
| `GET /finance/afford?amount=&date=` | Er der plads til et køb? Regnestykke på kendte tal |
| `POST /plan/commit` | Læg valgte blokke i kalenderen. Læser kalenderen igen først |
| `POST /prepare` | `{ids}`: gør op til otte anbefalinger klar med ét ja |
| `PUT /settings` | `{level: 0, 1 eller 2, quiet, hours: {from, to, weekend}, budget, balance, base, learn_reset}` |
| `GET, POST /skills`, `POST /skills/draft`, `GET, PUT, PATCH, DELETE /skills/{id}`, `POST /skills/{id}/run` | Færdigheder |

## Tabeller (migration 0028)

`recommendations`, `assistant_skills`, `assistant_skill_versions`, `skill_executions`. Kun tilføjelser. Specifikationen foreslog flere tabeller. De er udeladt, fordi grafen, tidslinjen og rapporterne beregnes af de data, der findes.
