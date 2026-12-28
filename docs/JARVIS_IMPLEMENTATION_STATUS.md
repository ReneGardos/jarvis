# JARVIS 3.0 Ultimate – status

> JARVIS 4.0 (Stabschefen) har sin egen status: `JARVIS_4_IMPLEMENTATION_STATUS.md`.

*Opdateres efter hver fase, så næste arbejdsgang kan fortsætte uden at gentage noget. Sidst opdateret 11. december 2026.*

- **Gren:** `feature/jarvis-3.0-upgrade` (fra `main` `f7c11fc`). **Backup:** `backup/pre-jarvis-3.0-ultimate`.
- **Specifikation:** "JARVIS 3.0 Ultimate – Complete Master Development Prompt" (51 afsnit).
- **Køreplan:** `JARVIS_MASTER_IMPLEMENTATION_ROADMAP.md`. **Audit:** `JARVIS_ARCHITECTURE_AUDIT.md`.

## Afsnit 24 – global mail: færdig og testet (app v242)

Én mailtjeneste på serveren (`email_service.py`) for alt, der sender eller laver kladder; fælles mailfelter og mail-skriver i
appen (`email-kit.js`, `email-ui.js`); én godkendelsesregel. Fuld opgørelse over alle 75 mailsteder: `JARVIS_EMAIL_AUDIT.md`.

## Fase 1 – audit og stabilisering: færdig

- Repo, udgivet app, CI og statusnoter gennemgået. Udgangspunkt: 665 app-tests og 46 API-tests grønne.
- Audit, funktionsopgørelse og køreplan skrevet.

## Fase 4 – AI-motor (første del): færdig og testet

| Leverance | Filer | Bevis |
|---|---|---|
| Udbyder-adaptere, egenskaber, helbred | `api/_providers.js` | `tests/gateway.test.mjs` (23) |
| Automatisk skift mellem modeller og udbydere | `api/chat.js` | samme + `tests/api.test.mjs` (46, uændret adfærd) |
| Pris-firewall i gatewayen | `api/_providers.js` (`eligible`) | samme |
| Pris-firewall på serveren | `backend/app/llm/costpolicy.py`, `registry.py`, `router.py`, `core/config.py`, `services/voice.py` | `backend/tests/test_costpolicy.py` (9; 7 kørt lokalt, alle i CI) |
| Status-endpoint | `api/models.js` | samme gateway-tests |
| AI-modelcenter i appen | `lite/ai-center.js`, `lite/ai-center-ui.js`, `app.js`, `style.css`, `sw.js` (v205) | `lite/tests/aicenter.test.js` (6), `lite/tests/aicenter_ui.py` (telefon, computer, gammel server) |

## Fase 5 – chat-pålidelighed (første del): færdig og testet

Afbrudte svar, tomme svar, hængende udbydere, ugyldige nøgler, dagslofter. Se `JARVIS_CHAT_RELIABILITY.md`.

## Fase 5 – chat-pålidelighed (anden del): færdig og testet

Genindlæsning midt i et svar: `lite/chat-recover.js`, `app.js` (mærke ved afsendelse, mellemresultat hvert 2. sek., genopretning ved
start), `core.js` (`save(key, {local:true})`). Bevis: `lite/tests/chatrecover.test.js` (8), `lite/tests/chatreload_ui.py`.

## Fase 4 – AI-motor (anden del: agenterne): færdig og testet

`backend/app/llm/failover.py` (ny), `ratelimit.py` (`failover_wait`, timer i ventetid), `providers.py` (`ProviderError` med status,
klassiske felter til andre udbydere), `registry.py` (cooldown op til et døgn, fire gratis standardmodeller hos Gemini og Mistral),
`services/assistant.py` (bruger failover), `lite/account.js` (to nye nøglefelter). Bevis: `backend/tests/test_failover.py` (9).

## Fase 6 – live agent-overblik: færdig og testet

Siden Live med opgavegraf og automatisk opdatering. Se `JARVIS_AGENT_ARCHITECTURE.md`. Bevis: `backend/tests/test_live.py` (7),
`test_jobs_api.py` (ny test), `lite/tests/live.test.js` (8), `lite/tests/live_ui.py`.

## Fase 4/6 – én indgang (fordeler + manager med server-agenter): trin 1 og 2 færdige og testet

`lite/route.js`, `app.js` (fordeleren i chatten), `manager.js` (specialisten "server", kun tilgængelige specialister tilbydes),
`tools.js` (`server_task`), `manager-ui.js`, `manager-page.js` (til/fra). Se `JARVIS_AGENT_ARCHITECTURE.md`.
Bevis: `route.test.js` (8), `managerserver.test.js` (6), `route_ui.py`.

Trin 3 – planer på serveren: `backend/app/orchestration/plan.py`, `plans.py`, ny tilstand `waiting_steps`, `POST /api/plans`,
`POST /api/jobs/{id}/advance`, hjerteslaget (`run_waiting`), `lite/serverplan.js`, `lite/serverplan-ui.js`. Bevis: `test_plan.py` (7),
`test_plans_api.py` (6, Postgres i CI), `serverplan.test.js` (6), `serverplan_ui.py`. Også: `flushSaves()` i `core.js` gemmer ventende
ændringer, når appen skjules (før kunne de sidste 250 ms gå tabt).

## Fase 7 – pause og fortsæt: færdig og testet

Ny tilstand `paused`, `JobEngine` pauser i stedet for at annullere, når der er bedt om pause, ruterne `/pause` og `/continue`,
`plans.pause`, knapper på Live og plankortet. Bevis: `test_orchestration.py` (2 nye), `test_plans_api.py` (1 ny, Postgres),
`live.test.js`, `serverplan.test.js`, `live_ui.py`.

## Fase 3 – design og skærme (første del): layout-tjek og rettelser

`lite/tests/layout_audit.py` gennemgår 14 hovedskærme (forside, chat, agenter, Live, indstillinger, forbindelser, opgaver, viden,
dokumenter, firma, bolig, tegning, konto, enheder) på telefon (390 px), iPad (820 px) og computer (1440 px) og fejler ved vandret
scroll eller fejl i appen; små trykflader rapporteres. Fundet og rettet: upload-knappen på Viden løb 79 px ud over skærmen på telefon;
små ikonknapper (ret, slet, slå fra) fik en usynlig trykflade på 40 px på touch-skærme; "Ny/Ret" i tegneværktøjet blev højere;
Live siger "Ingen forbindelse til serveren" i stedet for at stå på "Henter…". Et fuldt redesign efter specifikationens palette er
ikke lavet – appen har allerede et mørkt, ensartet design, og en omlægning af alle skærme bør ske i en egen PR.

## Fase 2 – assistent-identitet: færdig og testet

Ny indstilling **Din assistent** (Indstillinger → Jarvis): navn, personlighed (professionel, venlig, direkte, let humor, formel),
svarstil (kort, grundig, punktform), sprog (dansk/engelsk) og egne instruktioner. Gemmes på enheden og på serveren (tabellen
`assistants`, som allerede fandtes, men kun blev brugt til navnet), hentes på nye enheder, og bruges i chattens systemtekst
(`identity()` i `core.js`), af server-agenterne og i planernes samlede svar. Standardvalgene tilføjer ingen tekst (koster ingen
tokens). Filer: `lite/persona.js`, `lite/settings.js`, `lite/app.js`, `lite/onboarding.js`, `backend/app/services/persona.py`,
`orchestration/service.py`, `plans.py`. Bevis: `persona.test.js` (4), `test_persona.py` (2), `settings.test.js`, `settings_ui.py`.

## Fase 8 – hukommelse: klassificering, sikkerhed og udløb (appen)

Minder har nu type (om dig, firma, projekt, præference, midlertidig), sikkerhed (bekræftet, du sagde det, antagelse) og kilde
(tilføjet af dig, lært i en samtale, gemt af en agent). Modellen, der udtrækker minder, skal angive type og om brugeren sagde det
eller det er sluttet – og kan aldrig selv markere noget som bekræftet. Antagelser mærkes i systemteksten ("antagelse – ikke
bekræftet") og vægtes lavere; midlertidige minder udløber efter 7 dage og bruges ikke derefter (fastgjorte bliver). I listen kan en
antagelse bekræftes med "Passer", og en rettelse gør den bekræftet. Ældre minder får fornuftige standardværdier. Filer:
`lite/memkind.js`, `core.js`, `app.js`. Bevis: `memkind.test.js` (5), `settings_ui.py`.

**Serveren (agenterne) gør nu det samme:** udtrækket skal sige, om brugeren selv sagde det (`said`). Det, modellen slutter sig til,
gemmes med mærket `antagelse` (i den eksisterende `tags`-kolonne – ingen migration), vejer 30 % mindre, mærkes "(antagelse – ikke
bekræftet)" i agenternes systemtekst og må aldrig erstatte noget, brugeren selv har sagt. Ting lært automatisk mærkes "(lært i en
samtale)". Godkendelse, rettelse eller `PATCH {"confirm": true}` fjerner mærket; API'et viser `assumption`. Udløbne minder bruges
ikke længere, heller ikke i tiden før den daglige oprydning. Filer: `backend/app/memory/scoring.py`, `service.py`,
`routes/memory.py`. Bevis: `test_memory_certainty.py` (3), `test_memory_api.py` (nyt Postgres-scenarie, CI).

## Fase 39 – System-siden: færdig og testet

Ny side **System** (Agenter og Jarvis → System, `#system`, eller kommandoen "system"): én række pr. del af Jarvis – appen
(version, offline), serveren, databasen, baggrundskørslen (hjerteslaget), agenter og opgaver, computere, AI-modeller og egen
AI-server – hver med Virker / Bør ses på / Virker ikke / Ikke i brug og en forklaring på, hvad man kan gøre. Hver del tjekkes
for sig, så én del, der er nede, ikke skjuler resten. Hjerteslaget gemmer nu sit tidspunkt og hvilke dele der fejlede
(indstillingen `heartbeat` i den eksisterende `settings`-tabel – ingen ny tabel). Nyt endepunkt `GET /api/system/health` (kræver
login; brugerens egne opgaver og computere). Filer: `backend/app/services/syshealth.py`, `automation.py`, `routes/system.py`,
`lite/system.js`, `lite/system-ui.js`. Bevis: `test_syshealth.py` (3), `test_syshealth_api.py` (Postgres, CI), `system.test.js` (5),
`system_ui.py` (telefon + computer, inkl. fejlscenarie).

## Fase 2 – global rate limiting: lavet, venter på en nøgle

`limit()` i `api/_guard.js` tæller først lokalt (som før) og derefter i en fælles Upstash Redis-store via REST (faste vinduer),
så grænsen gælder på tværs af alle instanser af `jarvis-ai`. Bruges af chat, billeder, tale-til-tekst og oplæsning. Uden
`UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` virker alt som før. Svarer storen ikke inden 0,8 sek., lukkes der op – en
nede store må ikke stoppe chatten. Bevis: `tests/api.test.mjs` (falsk store, to "instanser", nyt vindue, nede store, lokal grænse først).

## Fase 13 – CAD: STEP-eksport lavet

Ny eksport **STEP** på CAD-siden (til Fusion, SolidWorks, Inventor, FreeCAD). Skrevet som AP214 med fuld produktstruktur, mm og
plane flader (FACE_SURFACE på PLANE med POLY_LOOP i en SHELL_BASED_SURFACE_MODEL) – samme form som mesh-til-STEP-konvertere.
Ikke massive legemer: man kan måle, se og bygge videre på fladerne, men ikke lave boolske operationer direkte. Filer: `lite/cad.js`
(`toSTEP`, `faceNormal`), `lite/cad-ui.js`. Bevis: `tests/step.test.js` (3: gyldig fil, alle referencer findes, hver flade plan) og
`tests/step_occ.py`, der indlæser filen i OpenCascade i CI (kunne ikke køres lokalt – biblioteket findes ikke her).

## Fase 14b – selvforbedring: oversigt over forslag

Siden Forbedringer viser nu (for ejeren) Jarvis' åbne forslag til sig selv – hver gren med pull request, nummer og dato – og
"Åbn" fører direkte til forslaget under Udvikler. Uden forbundet GitHub står der, hvad der skal til. Fil: `lite/improve-ui.js`.
Bevis: `tests/improve.test.js`; prøvet i browser med en falsk server. Ikke prøvet mod rigtig GitHub (kræver Renés forbindelse).

## Fase 5 – blandede planer: lavet og testet

En plan på serveren kan nu have trin, som appen selv udfører – det, server-agenterne ikke kan nå: at oprette eller rette
kunder, fakturakladder, tilbud, medarbejdere og vagter i appens egne data. Planer startet fra appen sendes med `device: true`;
så må planlæggeren bruge agenten `app`. Når sådan et trin er klar, laver serveren ingen opgave til det, men markerer det
"Udføres i appen" med den fulde opgavetekst (inkl. resultater fra tidligere trin). Appen gør krav på trinnet
(`POST /api/plans/{id}/device-step` med `claim`), kører det med sine egne værktøjer og afleverer resultatet; planen går straks
videre. Kun én enhed kan udføre et trin (kravet udløber efter 10 min.). Er appen ikke åben inden for 24 timer, fejler trinnet med
en forklaring, og det, der bygger på det, springes over. Stoppes planen, springes ventende app-trin over.
Tidligere blev hele planen kørt i appen, når beskeden nævnte kunder eller fakturaer – nu kører resten på serveren.
Handlinger, der kræver brugerens ja (ændre, slette, eksterne), vises på plankortet med Godkend/Afvis (og en notifikation, hvis
appen er i baggrunden og notifikationer er slået til); svarer ingen inden for 8 minutter, afvises de, og trinnet siger hvorfor. Filer: `backend/app/orchestration/plan.py`, `plans.py`, `routes/jobs.py`, `lite/serverplan.js`, `serverplan-ui.js`.
Bevis: `test_plan.py` (+1), `test_plans_api.py` (blandet plan mod Postgres i CI), `serverplan.test.js` (+1),
`serverplan_ui.py` (appen gør krav på og afleverer trinnet).

## Fase 8 – resterende kvote hos udbyderne

Gatewayen husker den kvote, udbyderen selv melder i svarets headers (`x-ratelimit-remaining-requests`/`-limit-requests` –
Groq gør det; Gemini gør ikke), og `/api/models` viser den. Kortet AI-modeller skriver fx "870 af 1.000 kald tilbage
(gpt-oss-120b)" og markerer udbyderen gul under 10 %. Tallet er pr. serverinstans og kun så friskt som seneste svar (vises ikke,
hvis det er over 6 timer gammelt). Filer: `api/_providers.js` (`noteQuota`, `quotaOf`), `api/chat.js`, `lite/ai-center.js`.
Bevis: `tests/gateway.test.mjs` (+1), `lite/tests/aicenter.test.js` (+1).

## Fase 6 – gennemgang mellem agenter

Før en plan på serveren skriver sit samlede svar, gennemgår QA-agenten trinresultaterne som en kritisk kollega (kun når mindst to
trin lykkedes). Indvendingerne (højst 5) sendes med til det samlede svar, som skal tage stilling til hver, og gemmes i
`review.challenge`. Fejler gennemgangen, skrives svaret alligevel. Koster ét ekstra modelkald pr. plan (gratis modeller).
Filer: `backend/app/orchestration/plan.py`, `plans.py`. Bevis: `test_plan.py` (+1), `test_plans_api.py` (indvendingen når frem).

## Fase 17 – webhooks udefra

En rutine kan nu startes udefra: knappen **Webhook** på en rutine laver en hemmelig adresse
(`POST /api/hooks/{rutine}/{hemmelighed}`), som vises én gang – serveren gemmer kun en hash af den (i rutinens eksisterende
`config`; ingen migration), og appen ser den aldrig igen. Det, der sendes med (JSON eller tekst, højst 8.000 tegn), gives til
rutinen som ubetroede data – aldrig som instruktioner. Ny frekvens "Kun når den kaldes udefra" (rutinen planlægges ikke efter tid).
Forkert hemmelighed og slåede-fra rutiner svarer 404; begrænset til 30 kald/min. pr. afsender og 20/min. pr. rutine. "Ny webhook"
gør den gamle adresse ugyldig; "Slå webhook fra" lukker den. Filer: `backend/app/services/webhooks.py`, `routes/hooks.py`,
`routes/system.py`, `services/automation.py`, `lite/routines-ui.js`, `cron.js`, `account.js`. Bevis: `test_webhooks.py` (2),
`test_webhooks_api.py` (Postgres, CI), `lite/tests/cron.test.js` (2); prøvet i browser på telefon og computer.

## Fase 7 – redesign: Skarp Nexus (første runde)

René valgte "Skarpere Nexus" (behold HUD-identiteten, men strammere) for forside, chat, menu og Firma/Tegning, på telefon og iPad.
Et samlet lag sidst i `lite/style.css` (`[data-look="skarp"]`, standard): tal-fliser på forsiden og i Firma er nu ens (afskårne
hjørner, ét hjørnemærke, mono-tal uden glød, små mono-etiketter), kort og paneler har tynd accentkant og skarpe hjørner uden
sløring, menuen har tydelige sektionsetiketter og en accentstreg på det valgte, knapper er ensfarvede uden gradient-glød, chatbobler,
skrivelinje, genveje og forslag følger samme sprog. Bygger kun på temaets variabler, så alle farvetemaer virker. Kan slås fra under
Udseende → Stil: Klassisk. Bevis: `tests/look_shots.py` (telefon + iPad, ingen vandret scroll, ingen JS-fejl – også i CI),
`layout_audit.py`, `orb.test.js`/`studio.test.js`. Før/efter-billeder er gennemgået. Runde 2 (v227): agentsiderne (faneskift, firmakort, forslag, skrivefelt), Live, System,
rutiner og Tegnings værktøjslinje/faner. Samtidig rettet en opstartsfejl: en side åbnet under opstarten blev overskrevet af
forsiden (`booted`/`earlyTab` i `app.js`) – det var også årsagen til, at `jura_ui.py` og `studio_firma_ui.py` fejlede af og til.
## Fase 13b – tegning på serveren
Ny server-agent **Byggeteknik** (`construction`, også tilladt i planer) med værktøjet `cad_build_project`: AI'en planlægger
bygningen efter samme skema som appen, og mængder og kvalitetstjek beregnes med en Python-port af `lite/cad.js`
(`backend/app/cad/model.py` – giver præcis appens tal for demohuset). Tegningen lægges forrest i brugerens synkroniserede
`cadProjects` (rev + 1), og appen henter den ind i Tegnings projektliste (én gang; slettes den, kommer den ikke igen).
Så kan en plan med tegning køre helt færdig, mens appen er lukket. Facader, snit, 3D og filer (DXF/IFC/STEP) laves i appen
ud fra modellen, når tegningen åbnes. Bevis: `test_cad.py` (3), `test_cad_api.py` (Postgres, CI), `cadprojects.test.js` (+1).

## Chat-hastighed og opstart (12/12, v228)

René: "når jeg skriver noget i chatten tager det lang tid før den viser det". Årsag: `submit` ventede på fordeleren
(`route.js`), før beskeden blev tegnet; i tvivlstilfælde kaldte den en hurtig model uden tidsgrænse og med `max_tokens: 20`
(en tænkende model giver ofte tomt svar dér), i appens fælles kø. Rettet: beskeden tegnes straks (`.msg.user.pending`),
fordelerens kald har højst 2,5 sek. (`DECIDE_TIMEOUT_MS`), 200 tokens og kører som baggrundskald ved siden af køen; med en lokal
model bruges kun reglerne. Samtidig fundet og rettet: `loadAll()` overskrev samtaler startet under opstarten → nu
`mergeConversations` (den åbne samtale bevares, også tom). Bevis: `route.test.js` (+1), `bootmerge.test.js` (2),
browsertests. Kendt, gammel ustabilitet: `jura_ui.py` hænger af og til på "Henter…" (også på main, ca. 3/8) – ikke undersøgt færdigt.

## Fase 14 – Phone Harness (første del): implementeret, ikke bekræftet

Katalogpost i `backend/app/services/connect.py` + navn i `lite/forbind-ui.js`. Se `JARVIS_PHONE_HARNESS.md`.

## Tests kørt 11. december 2026 (aften)

| Suite | Resultat |
|---|---|
| `npm run test:api` (API + billeder + gateway) | 71 af 71 |
| `cd lite && node --test tests/*.test.js` | 731 af 731 |
| Backend mod Postgres i CI (`backend`-jobbet) | 408 af 408 (efter rettelse af ét for snævert tjek i hukommelsestesten) |
| Browsertests i CI (`lite-ui`), inkl. System, blandede planer og STEP i OpenCascade (63 af 63 flader, 11.000 × 9.000 × 5.751 mm) | alle bestået (`81b0122`) |
| Lokalt i browser: `system_ui.py`, `serverplan_ui.py` (4 scenarier), Forbedringer og Rutiner/webhook | bestået |

## Ikke gjort i denne omgang

Alt i køreplanens kolonne "Hvad der mangler". Særligt: chat gemt på serveren med request-id, agenterne gennem gatewayen, realtid i
agent-oversigten, redesign, og alt der kræver konti eller enheder.

## Kendte forhold

- **`api/` udgives ikke automatisk.** Gatewayen virker først for den kørende chat, når `api/` er udgivet til Vercel-projektet `jarvis-ai`.
  Indtil da viser kortet AI-modeller "Serveren er ikke opdateret" – chatten virker som før.
- **Groq strammer gratis-planen 14. december 2026** (10 kald/min., 100 kald/døgn pr. model ifølge to kilder).
- **Ændret standard på serveren:** betalte modeller (Anthropic, OpenAI) bruges ikke længere, selv om der ligger en nøgle, medmindre
  `AI_ALLOW_PAID_PROVIDERS=true` og `AI_MONTHLY_BUDGET_DKK` er over 0. I produktion ligger der kun en Groq-nøgle, så intet ændrer sig dér.
- Service worker er v238. Andre grene, der flettes først, skal have et højere nummer.

## Automatiske handlinger hænger ikke (12/12, v229)

- app.js `setSending(false)` tegner chatten igen, hvis det sidste svar har `"tool"`-blokke uden `ctl`/`_running` – før blev svaret tegnet, mens `sending` stadig var sand, og handlingen startede aldrig.
- `runCtl` finder den nye boble (`el._msg === m`), hvis den gamle er taget ud af siden.
- jura_ui: 9/10 grønne mod ca. 5/8 før.

## Eksterne blokeringer (kræver René)

1. Udgiv `api/` til `jarvis-ai` (preview først, så produktion).
2. Gratis nøgler på `jarvis-ai`: `GEMINI_KEY` (aistudio.google.com) og `MISTRAL_KEY` (console.mistral.ai). Valgfrit `OPENROUTER_KEY`.
   De samme to nøgler lægges også ind i appen under Konto → Nøgler, så agenterne får dem.
3. Phone Harness-konto, hvis telefonstyring ønskes.
3a. Agenternes reserver: `GEMINI_API_KEY` og `MISTRAL_API_KEY` på `jarvis-backend` i Vercel (eller i appen under Konto → Nøgler).
3b. Valgfrit: gratis Upstash Redis-store → `UPSTASH_REDIS_REST_URL` og `UPSTASH_REDIS_REST_TOKEN` på `jarvis-ai` (fælles rate limiting).
4. Fra tidligere: Forbind GitHub (selvforbedring), E2B-nøgle (skycomputer), `CRON_SECRET`.

## Næste trin

1. Designsystem og gennemgang af hovedskærmene (telefon, iPad, computer) – bør aftales med René først, da det ændrer udseendet.
2. (Lavet 11/12: tegning på serveren via Byggeteknik-agenten.) Næste: geometri-eksport (DXF/IFC/STEP) direkte fra serveren.
4. Chat på serveren med request-id (lav værdi alene – appen genopretter allerede afbrudte svar).

Bemærk: Vercel-tjekket på PR'en fejler ("Resource provisioning failed") for preview-builds af `jarvis-backend`. Det gør det på alle
arbejdsgrene (også `feat/indstillinger`); produktions-builds fra `main` lykkes. Det skyldes ikke koden i PR'en.

## Skarp Nexus, runde 3 (12/12, v230)

- Kun CSS sidst i style.css (`[data-look="skarp"]`): `.fk` som flex-kolonne, `.card > .row > h3`, `.sysbar` på én linje med fade, `.plan-card` (hjørnemærke, `.run-tier`, `.run-step.running`, `.plan-approve`).
- `tests/look_shots.py` kan nu tage undersider: `firma:invoices,firma:jobs`.

## Nøglestatus og forbrug pr. udbyder (12/12, v231)

- `registry.seed`: en nøgle fra miljøet, der afviger fra den gemte, erstatter den (rotation); helbredscachen ryddes. Test: `test_env_keys.py`.
- Modelcentret (`ai-center-ui.js`) henter `GET /api/models` og `/api/models/usage?days=30` fra backenden, når man er logget ind: `agentKeyRows` (klar/mangler nøgle pr. udbyder) og `usageRows` (forbrug pr. udbyder). Køreplanens punkt "forbrug pr. udbyder i modelcentret" er dermed lavet for agenterne.

## Google-opsætning på én side (12/12, v232)

- `connections-ui.js` `GOOGLE_PERSONAL` = `console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=web&isAgent=true` (Googles "Quick setup for personal use"). Virker kun for ejerens egen Google-konto; flere brugere kræver en almindelig app (link til Googles vejledning). Redirect: `/api/connect/callback`.
- Status i Neon (kun navne): `composio_api_key` og `github_app` findes → GitHub og Google (via Composio) er allerede ét tryk; egen Google-klient vinder over Composio, når den er lagt ind.

## Afvist Composio-nøgle (12/12, v233)

- `composio.key_ok(key)`: ét `GET /auth_configs` (samme kald som login-flowet), husket 10 min i `_key_cache`; 401/403 → falsk, netværksfejl → sand. `_ready()` i `routes/connect.py` bruger det; kataloget får `composio_bad`.
- Tests: conftest-fixture erstatter `key_ok` (nøgler der starter med "bad" er afvist), `test_composio.py` tester den rigtige funktion via `CP._real_key_ok`; `accounts_ui.py` scenarie "composio-afvist".
- Live 12/12: Renés `composio_api_key` giver 401 hos Composio.

## Mail via forbindelserne (12/12, v234)

- `/api/mail/inbox`, `/message/{uid:path}` og `/send`: uden hovedkonto (`mail_accounts`) bruges `hub.inbox/read` på brugerens forbindelser; uid er `kilde|id`. `/send` uden hovedkonto → `hub.draft_or_send`: IMAP-forbindelse sender, Gmail-MCP laver `create_draft` (med `replyToMessageId` fra `get_thread`) og svarer `{draft: true, url}`.
- App: `mail_send`, faktura-mail, leads og ansøgninger skelner kladde/sendt (`sent?.draft`).
- Test: `test_hub_api.py::test_mail_api_uses_gmail_connection_when_no_main_account`, `leads.test.js`.
- `composio_api_key` slettet i Neon 12/12 efter Renés besked "Composio fjern".

## Master-prompten, runde 1 (12/12, v235)

- `lite/dxf-import.js` (+ `tests/dxfimport.test.js`, `tests/dxf_ui.py`): `parseDXF`, `mergeRuns`, `pairWalls`, `dxfToModel`. `cad-ui.js` `importDrawing()` sender DXF hertil, PDF til `drawing-import.js` (`classifyPage` + `readPlan`), fotos til `photoToCad`.
- `backend/app/services/conditions.py` + `config.when` på rutiner; `system.py` `_clean_config` renser, `_auto` giver `when_text`; `automation.run_automation` springer over, når webhook-data ikke opfylder. App: `lite/when.js`, editor i `routines-ui.js`.
- Nye dokumenter: `JARVIS_TASK_ENGINE.md`, `JARVIS_SECURITY.md`, `JARVIS_MEMORY.md`, `JARVIS_DEPLOYMENT.md`, `JARVIS_UNIVERSAL_DEVICE_MANAGER.md`, `JARVIS_TESTING.md`.

## Chat på serveren (12/12, v236)

- Backend: `ChatTurn` (`chat_turns`, migration `0016`), `routes/turns.py` (`POST /api/chat/turns`, `PATCH /{rid}`, `GET /open`, `GET /{rid}`).
- App: `chat-turns.js` (`createTurn`, `applyServerTurns`); `app.js` `sendMessage` starter turnen før modelkaldet, `checkpoint` melder fremskridt, `finishBot` melder slut; ved opstart hentes `/open`.
- Detaljer i `JARVIS_CHAT_RELIABILITY.md`.

## STEP med massive vægge (12/12, v237)

- `cad.js` `wallBoxes(m)` (kasser mellem åbninger + brystning/overligger) → `toSTEP` skriver `FACETED_BREP` med `CLOSED_SHELL` i en `FACETED_BREP_SHAPE_REPRESENTATION`; gulv og tag forbliver `SHELL_BASED_SURFACE_MODEL`.
- Tests: `step.test.js` (lukkede kasser, udadvendte sider, rumfang = vægge minus huller), `step_occ.py` i CI (OpenCascade: antal legemer, `BRepCheck_Analyzer`, rumfang).

## Huller fra gennemgangen (12/12, v238)

- `cad.js`: `plateSolids` (gulv/tag/gavl som prismer), `stepSolids` (alle legemer); `toSTEP` skriver kun `FACETED_BREP` (løse flader kun, hvis der ingen legemer er). `step_occ.py` tjekker alle legemer mod OpenCascade.
- `forbind-ui.js` `guideCardHTML()` øverst på Forbindelser; guidens fod har "Alle konti og forbindelser". Test i `forbind_ui.py`.
- `tools/builtin.py`: `calendar_list` / `calendar_free_slots` læser `hub.agenda` (brugerens forbindelser + egne aftaler); `calendar_create` opretter i Google (`hub.create_calendar_event`, MCP `create_event`), når der ikke er en fælles CalDAV-konto. Den fælles CalDAV bevares som reserve. Test i `test_hub_api.py`.

## Renés svar 12/12 aften

- `frontend/` fjernet (ja). CI-jobbet `frontend` og `npm-deps` (npm audit af frontend) fjernet; `docker-compose.yml` har tjenesten `app` (Caddy file-server af `lite/` på :3000), `infra/Caddyfile` peger på `app:3000`.
- Automatisk udgivelse af `jarvis-ai` (ja): `.github/workflows/deploy-gateway.yml` + `scripts/deploy-gateway.mjs` (filvalg testet i `tests/deploygateway.test.mjs`). Kræver GitHub-hemmeligheden `VERCEL_TOKEN`. Første udgivelse sender `stt.js`/`tts.js` fra main (kun skift til fælles `limit()`), resten er identisk med det, der kører.
- `chat_turns` slettes ikke automatisk (nej).
## "Ultimate Autonomous Multi-Agent"-prompten (12. december 2026, aften)

René sendte en ny master-prompt (18 afsnit, 8 faser). Fase 1-audit: næsten alt fandtes allerede; 8 reelle huller blev lukket,
hver i sin egen PR med test, merget efter grøn CI. Audit: projektdokumentet `jarvis-multiagent-audit`.

| Hul | PR | Hvad | Test |
|---|---|---|---|
| 1 Semantisk hukommelse | #178, #189 | Gratis embeddings (gemini-embedding-001, 256 dim.) i `memories.embedding` (migration 0017, kørt live), søgning = nøgleord + betydning, opfyldning i hjerteslag og ved søgning | `test_embedder.py`, `test_memory_api.py` |
| 2 Egen AI-server for agenterne | #179 | Udbyder `own_ai` (adgangsvagten, Bearer, `/health`), `OWN_AI_URL`/`OWN_AI_KEY` eller Konto → Nøgler | `test_router_private.py` |
| 3 Benchmark | #180, #188 | 10 opgaver i 7 kategorier gennem de rigtige agenter, maskinel kontrol, succes/fejl/gendannelse/tid/pris; "rent rum"; kort på System-siden | `test_bench.py`, `bench.test.js`, `system_ui.py` |
| 4 Router | #179 | Privat tilstand (kun egen AI, aldrig cloud), målt svartid flytter langsomme modeller bagerst | `test_router_private.py` |
| 5 Genplanlægning | #181 | Fejlet plantrin → ny vej for resten (højst én gang) | `test_plan.py`, `test_plans_api.py` |
| 6 Rettigheder ved uddelegering | #181 | Strengeste autonomi + arvet "tainted" i `team_ask`/`team_delegate` (to reelle huller lukket) | `test_policy_delegation.py`, `test_teamwork.py` |
| 7 Kommandocentral | #184 | Live i stil med Renés forlæg: nøgletal, agentkort, aktivitet, beskeder, log | `test_live.py`, `commandcenter.test.js`, `live_ui.py` |
| 8 Agenter | #184 | Billed-agent (`image_analyze`) og tænke-agent; video bevidst ikke (kræver betalt tjeneste) | `test_vision.py` |

**Fundet undervejs:** GitHubs planlagte hjerteslag (`cron-tick.yml`, hvert 15. min.) kører i praksis kun 1–3 gange i døgnet
(GitHub nedprioriterer gratis planlagte kørsler). Alt i baggrunden (planer, uddelegerede opgaver, rutiner, oprydning) venter
derfor i timevis. Gratis løsning: en ekstern cron-tjeneste (fx cron-job.org) der kalder `/api/cron/tick` hvert 5.–15. minut med headeren `Authorization: Bearer <CRON_SECRET>` –
kræver at René opretter kontoen og sætter `CRON_SECRET` (mindst 24 tegn) på Vercel.

## Forretningsmotoren (v476)

Idéer, startup-bygger, budget, krigsrum og portefølje i chatten. Status punkt for punkt: `docs/FORRETNINGSMOTOR.md`.

## SUCCESS MARKETING (v394)

Modul med 17 sektioner, 15 medarbejdere og adskilte virksomheder. Status for hver del og hver integration: `docs/SUCCESS_MARKETING.md`.
