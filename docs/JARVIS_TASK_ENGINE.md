# Jarvis – opgavemotoren

*12. december 2026. Skrevet ud fra koden i `backend/app/orchestration/` og `lite/serverplan*.js`. Agenterne og
rollekortet står i `JARVIS_AGENT_ARCHITECTURE.md`.*

## Hvad en opgave er

En opgave (`Job` i `db/models.py`) er ét mål for én agent, gemt i databasen fra første øjeblik. Den overlever, at
appen lukkes, at serveren genstarter, og at et enkelt modelkald fejler. Alt, hvad agenten gør, skrives i opgavens
`log` og `steps`, så siden **Live** kan vise det i realtid.

## Tilstande

Tilstandsmaskinen er ren Python i `orchestration/states.py` (testet uden database):

```
queued ─► running ─► reviewing ─► succeeded
   ▲         │  │         │  └────► review_failed   (kvalitetstjek fandt fejl, reparationsrunder brugt)
   │         │  │         └───────► running         (reparationsrunde)
   │         │  ├────────► waiting_approval ─► running (godkendt) / cancelled
   │         │  ├────────► retrying ─► running        (fejl/timeout, forsøg tilbage)
   │         │  ├────────► waiting_steps ─► running   (en plan venter på sine trin)
   │         │  ├────────► paused ─► queued           (sat på pause af brugeren)
   │         │  └────────► failed / timed_out / cancelled
   └─────────┴── genoptages efter genstart og ved manuel "Prøv igen"
```

## Én opgave fra start til slut

1. **Oprettes** (`POST /api/jobs`, en rutine, en plan eller chatten) med agent, mål, tidsgrænse og antal forsøg fra
   `limits_for()`.
2. **Køres** af `service.run_job()` som den bruger, der ejer den – aldrig med adgang til andres data.
3. **Værktøjskald** går gennem policy-motoren. Handlinger med konsekvens (sende, betale, slette, udgive) sætter
   opgaven i `waiting_approval`, til brugeren svarer under Godkendelser.
4. **Kvalitetstjek** (`orchestration/qa.py`): en anden agent gennemgår svaret. Fejl giver en reparationsrunde.
5. **Budget og løkkeværn**: egne agenter har månedsbudget (`check_budget`); gentagne ens værktøjskald stoppes.
6. **Afslutning**: resultat, forbrug pr. model (`job_usage`) og varighed gemmes; brugeren får en notifikation.

## Planer (flere trin)

`orchestration/plans.py` og `plan.py`: en forælder-opgave planlægger, starter hvert trin som sin egen opgave og samler
svaret. Fordi Vercel stopper et kald efter få minutter, skubbes planen frem af tre ting: appen (`/advance`, mens den er
åben), hjerteslaget hvert 15. minut og afslutningen af hvert trin. `SELECT … FOR UPDATE` og `claim_child` sikrer, at
et trin aldrig køres to gange.

**Blandede planer**: trin, der handler om appens egne data (kunder, fakturaer, tegninger på telefonen), udføres af
appen (`lite/serverplan.js`, `DEVICE_DOMAINS`) efter brugerens ja på plankortet. Resten kører på serveren.

## Rutiner og webhooks

Rutiner (`Automation`) starter opgaver efter et cron-udtryk eller udefra via en hemmelig webhook-adresse. Data fra en
webhook er altid *ubetroet* (`wrap_untrusted`). Siden 12/12 kan en rutine have betingelser (`config.when`, se
`services/conditions.py`): "kør kun, hvis `ordre.total` er større end 1000 og `kunde` indeholder klinik".
Betingelserne er faste sammenligninger – der køres aldrig kode fra brugeren.

## Kendte grænser

- Lange opgaver (over ca. 5 minutter i ét stræk) kræver en altid-tændt arbejder; på Vercel deles de op i trin.
- Chatten selv kører endnu ikke gennem opgavemotoren (se `JARVIS_CHAT_RELIABILITY.md`).
