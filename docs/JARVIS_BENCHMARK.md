# Jarvis benchmark (master-prompt §15)

*12. december 2026.* Formål: måle, om Jarvis bliver bedre – ikke påstå det. Samme opgaver kan stilles til Grok (eller
andre assistenter) med hånden, og svarene vurderes med de samme regler.

## Sådan køres den
- `POST /api/bench/run` (kun ejeren) med `{"tasks": [], "full": false, "label": "…"}`: hurtig runde (7 opgaver). `full: true`
  tager også research og planlægning med. Vercel stopper en kørsel efter ca. 5 min. – opgaver, der ikke når at køre, står som
  "sprunget over" (kør dem for sig med `tasks`).
- `GET /api/bench`: opgaverne og de sidste 20 kørsler.
- Hver opgave køres gennem den rigtige opgavemotor (samme agenter, modelvalg, skift ved fejl, forsøg). Testopgaven og et
  eventuelt testminde slettes bagefter, så de ikke fylder i Live eller hukommelsen.

## Opgaver og kontrol
| id | Kategori | Bestået når |
|---|---|---|
| reason-speed | ræsonnement | svaret indeholder 120 (km/t) |
| reason-order | ræsonnement | "Carl" |
| reason-trap | ræsonnement | 5 (kr.) – klassisk fælde, 10 er forkert |
| code-read | kode | 285 |
| code-bug | kode | den rettede linje `sum(xs) / len(xs)` |
| tool-time | værktøjsbrug | agenten brugte værktøjet `current_time` (et gæt tæller ikke) |
| memory-recall | hukommelse | finder testkoden fra et minde, der lægges ind lige før |
| research-fact | research | "Canberra" + kilde som URL |
| research-compare | research | Danmark + Sverige + kilde som URL |
| team-plan | samarbejde/plan | tre nummererede trin |

## Målt pr. opgave og samlet
bestået, tid (sek.), forsøg (gendannelse efter fejl), modelkald, tokens, pris i kr. (0 kr. på gratis modeller).
Samlet: succesrate, fejlrate, gendannelsesrate (opgaver der lykkedes efter mere end ét forsøg), gennemsnitstid, tokens,
pris, og bestået pr. kategori.

## Ikke dækket endnu
Lange opgaver (> 5 min.) kræver en altid-tændt arbejder. Fejl-gendannelse måles kun, når der faktisk sker fejl (ingen kunstig
fejlinjektion mod produktion). Grok kan ikke kaldes automatisk (ingen gratis API) – sammenligning sker med hånden.

Kode: `backend/app/bench/suite.py` (opgaver, kontrol, opsummering), `runner.py`, `api/routes/bench.py`.
Test: `backend/tests/test_bench.py`.

**I appen (12/12):** System-siden har kortet *Benchmark* (kun ejeren): "Kør hurtig runde" (7 opgaver) og "Med research"
(research + planlægning), resultat pr. opgave og udviklingen i succesrate over de seneste kørsler. Benchmark-opgaver kører i et
"rent rum": de hverken læser eller gemmer løsningshukommelse (ellers ville en tidligere kørsels svar hjælpe den næste).
