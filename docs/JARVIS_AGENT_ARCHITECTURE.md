# Agenter – rollekort

*11. december 2026. Opgjort fra `backend/app/agents/definitions.py` (23 definitioner), `backend/app/orchestration/` og
`backend/app/services/teamwork.py`. Ingen agenter er oprettet, slettet eller omdøbt i denne omgang – dette er kortlægningen.*

## Sådan hænger det sammen i dag

- **Definition:** hver agent er en `AgentDef` med navn, systemtekst, liste af tilladte værktøjer, foretrukken modelklasse og et loft
  på antal trin (6–12).
- **Model:** agenter vælger aldrig selv udbyder. De beder registret om en model i en klasse; registret går gennem pris-firewallen.
- **Værktøjer:** en agent kan kun kalde de værktøjer, der står på dens liste. Handlinger med konsekvens går gennem politik-motoren
  og kan kræve brugerens ja.
- **Opgaver:** hver kørsel er et job i opgave-motoren (kø, genforsøg, tidsgrænse, annullering, QA-runde, genoptagelse efter genstart).
- **Samarbejde:** `team_delegate` (giv en opgave videre), `team_ask` (spørg en kollega), `board_read`/`board_post` (fælles tavle).
- **Værn:** delegering højst 3 led dybt (`MAX_DEPTH`), samme værktøjskald med samme argumenter højst 3 gange (`LOOP_LIMIT`),
  loft på trin pr. agent, forbrug bogføres pr. job.

11 agenter kan vælges direkte fra chatten. 12 hører til agent-firmaet (direktør, afdelinger, sekretær) og vises ikke i chattens
fordeling, så de ikke koster tokens i hver besked.

## Live-overblik (app v208)

Siden **Live** (menuen → Agenter og Jarvis → Live, eller `#live`) viser, hvad agenterne laver lige nu:

- **Hvad vises:** åbne opgaver med agent, tilstand, antal trin, seneste værktøj, seneste model og tid; de 12 senest afsluttede med
  fejltekst; hvor mange der arbejder, står i kø og venter på godkendelse.
- **Opgavegraf:** en opgave, en agent har givet videre, står indrykket under den opgave, den kom fra. Linket (`from_job`) gemmes nu,
  når en agent uddelegerer, og når en rapport sendes tilbage. Ældre opgaver har ikke linket og vises som selvstændige.
- **Realtid uden spild:** appen spørger `GET /api/jobs/live?v=<version>` hvert 2,5 sek., når noget kører (10 sek. i ro, pause når
  appen er skjult, sjældnere hvis serveren ikke svarer). Er intet ændret, svarer serveren kun "uændret", og siden tegnes ikke om.
  Det er forespørgsler og ikke en åben forbindelse (SSE): serveren kører på Vercel, hvor en forbindelse højst lever få minutter.
- **Forbrug (v209):** tokens pr. åben opgave, og modelkald og tokens pr. model det seneste døgn (agenter og baggrundsopgaver på
  serveren; chatten går uden om serveren og tæller ikke med). Hvor mange kald der er tilbage hos udbyderen, vises ikke – det oplyser
  udbyderne ikke på en måde, serveren kan stole på.
- **Styring:** Stop på åbne opgaver, Prøv igen på fejlede, og **Pause / Fortsæt** (v212). Godkendelser, omfordeling og nye
  instrukser sker stadig under Agenter.
- **Pause (v212):** en opgave i kø eller en plan sættes på pause med det samme; en opgave, der arbejder, pauser efter det aktuelle trin.
  Det, der er gjort, bevares, og Fortsæt går videre derfra (med et frisk sæt forsøg). En plan på pause starter ingen nye trin – heller
  ikke fra hjerteslaget – men trin, der allerede arbejder, gør deres trin færdigt. Ny tilstand `paused` (`PAUSABLE` i `states.py`);
  `POST /api/jobs/{id}/pause` og `/continue`. Pause-ønsket gemmes som et mærke i `job.guidance`, så der kræves ingen databasemigration.
- **Data:** kun brugerens egne opgaver fra opgave-motoren. Ingen opdigtede tal.

Filer: `backend/app/orchestration/live.py`, ruten i `backend/app/api/routes/jobs.py`, `lite/live.js`, `lite/live-ui.js`.
Tests: `backend/tests/test_live.py` (7), API-test i `test_jobs_api.py` (privat pr. bruger, "uændret"), `lite/tests/live.test.js` (8),
browsertesten `lite/tests/live_ui.py` (telefon, computer, ældre server).

Ikke med endnu: resterende kvote hos udbyderne og agent-til-agent-beskeder.

## Én indgang: fordeleren og manageren (app v210)

Før skulle man selv vælge "Jarvis Manager" eller skrive `/auto` for at få en plan, og manageren kunne kun bruge værktøjer på enheden.

**Trin 1 – fordeleren (`lite/route.js`).** Hver chat-besked vurderes ét sted, før den sendes:

- Faste regler afgør langt de fleste: kort besked, vedhæftning, research-knappen, kode-assistenten valgt, eller noget chattens egne
  værktøjer er bedre til (mail, dokumenter, kalender, bolig, selvudvikling m.m.) → chatten svarer som altid.
- En besked går kun til manageren, når den tydeligt har flere trin inden for det, manageren kan: mindst to handlinger og enten en
  rækkefølge ("og derefter", "først … så", nummereret liste), flere områder på én gang, eller "klar det hele".
- I et smalt tvivlsbånd (to områder uden rækkefølge) spørges en hurtig model med ét lille kald. Fejler den, eller er svaret uklart,
  gælder chatten.
- Når fordeleren vælger en plan, står grunden på opgavekortet. `/chat` foran beskeden giver altid et almindeligt svar, og hele
  fordeleren kan slås fra under Agenter → Manager.

**Trin 2 – manageren kan bruge server-agenterne.** Ny specialist "Server-agent" med værktøjet `server_task` (`lite/tools.js`):

- Giver et trin videre til en af serverens agenter (research, finance, marketing, business, document, planning, assistant) og får
  resultatet tilbage i planen, så senere trin kan bygge på det.
- Opgaven oprettes i serverens opgave-motor og ses på siden Live. Lukkes appen, stopper planen, men server-opgaven kører færdig.
- Stopper man planen, stoppes server-opgaven også. Venter agenten på en godkendelse, siger trinnet det i stedet for at hænge.
- Tilbydes kun planlæggeren, når man er logget ind. Agenter, der styrer enheder (computer, browser), kan ikke nås ad denne vej.
- Resultatet behandles som ubetroet indhold (det kan stamme fra internettet), så efterfølgende handlinger kræver godkendelse.

**Trin 3 – planer på serveren (app v211).** En flertrinsopgave, der ikke kræver appens egne værktøjer, kører nu på serveren og
bliver færdig, også hvis appen lukkes:

- **Forælder og trin.** `POST /api/plans` opretter en plan-opgave (`agent = "plan"`). Første skub planlægger (én hurtig plan med
  de server-agenter, brugeren har slået til; ugyldig plan → ét genforsøg, ellers ét trin med assistenten). Hvert trin bliver en
  almindelig opgave hos sin agent, koblet til forælderen (`from_job`), med resultaterne af de trin, det bygger på. Trin uden
  indbyrdes afhængighed kan køre samtidig. Forælderen hviler i den nye tilstand `waiting_steps`.
- **Hvem skubber.** Appen, mens den er åben (`POST /api/jobs/{id}/advance` – hvert kald kører højst ét trin, så det holder sig under
  serverens 5-minutters grænse), hjerteslaget hvert 15. minut (højst 3 trin pr. gang), og afslutningen af hvert trin.
- **Ingen dobbelte trin.** Forælderens række låses (`SELECT … FOR UPDATE`), før trin startes, og et trin køres kun af den, der først
  gør krav på det. Testet med fire samtidige skub.
- **Til sidst** skrives det samlede svar ud fra trinresultaterne. Et fejlet trin springer de trin over, der byggede på det, og svaret
  siger ærligt, hvad der mangler. Stop stopper planen og alle dens trin.
- **I chatten** viser et kort trinene og følger med. Genindlæses eller lukkes appen, fortsætter kortet næste gang, og svaret lægges i
  samtalen præcis én gang.
- **Appen eller serveren?** Kræver opgaven CAD, kode, billeder, eller at kunder, fakturaer, medarbejdere eller vagter oprettes eller
  ændres (appens egne data), kører planen i appen som før. Ellers på serveren, når man er logget ind.
- **Hastighed:** med appen åben går planen frem trin for trin med det samme. Med appen lukket kun hvert 15. minut.

Filer: `backend/app/orchestration/plan.py` (ren logik), `plans.py`, `states.py`, `service.py`, `routes/jobs.py`,
`services/automation.py`, `lite/serverplan.js`, `lite/serverplan-ui.js`. Tests: `backend/tests/test_plan.py` (7),
`backend/tests/test_plans_api.py` (6, Postgres), `lite/tests/serverplan.test.js` (6), browsertesten `lite/tests/serverplan_ui.py`.

Ikke lavet: at serveren beder appen om at udføre et trin med appens værktøjer (blandede planer), og at direktøren i agent-firmaet
bruger samme plan-motor. Begge vises dog i samme graf på Live.

Tests: `lite/tests/route.test.js` (8), `lite/tests/managerserver.test.js` (6), browsertesten `lite/tests/route_ui.py`.

Ikke prøvet med en rigtig model: hvor ofte fordeleren rammer rigtigt i daglig brug, er ikke målt.

## De 24 roller i specifikationen → eksisterende agenter

| # | Rolle | Dækkes af | Dækning |
|---|---|---|---|
| 1 | Main JARVIS Manager | Orkestratoren på serveren + `executive` (Direktør) i agent-firmaet + manageren i appen | Delvis – tre steder, ikke én kerne |
| 2 | Personal Assistant | `personal`, `secretary` | Fuld |
| 3 | Research | `research` | Fuld |
| 4 | Software Developer | `developer` | Fuld (filer og kommandoer i sandkasse) |
| 5 | Frontend Developer | `developer` | Ingen særskilt agent – samme værktøjer; forskellen ville kun være systemteksten |
| 6 | Backend Developer | `developer` | Som ovenfor |
| 7 | DevOps | `it` | Delvis – kan tjekke og dokumentere, men har ingen udgivelses-værktøjer |
| 8 | Security | `it` | Delvis – ingen sikkerhedsscanning som værktøj (scanninger kører i CI) |
| 9 | QA and Testing | `qa` | Fuld |
| 10 | Business | `business`, `executive`, `operations` | Fuld |
| 11 | Financial Analysis | `finance`, `bookkeeping`, `data` | Fuld – flytter aldrig penge |
| 12 | Marketing | `marketing` | Fuld |
| 13 | SEO | `marketing` (har `seo_audit`), `it` | Fuld |
| 14 | Social Media | `marketing` | Delvis – laver indhold; kan ikke udgive (ingen platform-forbindelser) |
| 15 | CAD and Engineering | Ingen på serveren. CAD ligger i appen (`lite/cad*.js`) med sin egen faste arbejdsgang | Mangler som server-agent |
| 16 | Architecture and Construction | Som 15; byggesag og BR18-beregnere ligger i appen | Mangler som server-agent |
| 17 | Image Generation | Ingen. Billeder laves via `api/image.js` fra appen | Mangler som server-agent |
| 18 | Video Production | Ingen | Mangler (kun via betalt forbindelse) |
| 19 | Browser Automation | `browser` | Fuld, hvor en browser er til rådighed (selvhostet eller skycomputer) |
| 20 | Document Intelligence | `document` | Fuld |
| 21 | Phone | `support` og `secretary` (SMS via Mac), Bland-opkald som værktøj, Phone Harness som forbindelse | Delvis |
| 22 | Device Management | `computer` (Mac). Enheder i hjemmet styres fra appen via hjemmebasen, ikke af en agent | Delvis |
| 23 | Memory | Ingen særskilt agent – hukommelse er værktøjer (`memory_search`, `memory_save`), som de fleste agenter har, plus udtræk i baggrunden | Dækket som funktion |
| 24 | Creative | `assistant`, `marketing`, `document` | Delvis – ingen agent med kreativt fokus |

Ud over de 24 findes: `planning`, `sales`, `support`, `hr`, `procurement`, `legal`.

## Vurdering

Specifikationen siger selv, at rollerne er ansvar og ikke 24 processer. De fleste er dækket. Status på de tre huller:

1. **Én manager – lavet.** Fordeleren i chatten sender flertrinsopgaver til én plan på serveren (blandede planer lader appen
   udføre de trin, der kræver dens egne data). Agent-firmaets direktør findes stadig som sin egen indgang.
2. **CAD og billeder som værktøjer på serveren – mangler.** I dag kan kun appen; planer med CAD eller billeder kører derfor i appen.
3. **Gennemgang mellem agenter – lavet for planer.** Når mindst to trin er lykkedes, gennemgår en kritisk kollega (QA-agenten)
   resultaterne for modsigelser, påstande uden belæg og uløste dele, før det samlede svar skrives. Svaret skal tage stilling til
   hver indvending; indvendingerne gemmes i planens `review.challenge`.

Frontend/Backend som to ekstra agenter anbefales ikke: de ville have samme værktøjer som `developer` og kun koste et ekstra valg.

## Kommandocentral, billed-agent og tænke-agent (12. dec. 2026)

- **Kommandocentral** (siden Live, i stil med Renés forlæg): fem nøgletal (aktive agenter, løste opgaver, snit-tid, succesrate,
  modelkald i døgnet), et kort pr. agent (status, opgaver, succes, snit-tid, hvad den laver, Pause/Fortsæt/Detaljer/Stop,
  gitter eller liste) og et sidepanel med Aktivitet (søjler for 24 timer, ressourcer, seneste hændelser), Beskeder (tavlen +
  hvem gav hvem en opgave) og Log (fejl). Alt regnes af serveren ud fra de seneste 100 opgaver i `live.py`
  (`agents_overview`, `kpis`, `hourly`) – ingen opdigtede tal. Opgavegrafen og forbruget står under kortene som før.
- **Billed-agent** (`vision`): værktøjet `image_analyze` henter et billede fra en offentlig adresse (SSRF-værn, højst 5 MB,
  kun billedformater) og sender det til en model, der kan se billeder (Gemini gratis; i privat tilstand kun lokal). Svaret er
  ubetroet. Kode: `backend/app/tools/vision.py`.
- **Tænke-agent** (`reasoning`): ingen værktøjer ud over hukommelse/tid, foretrækker cloud (stærkere model), deler op, afvejer
  og tjekker sit eget resultat. Begge kan bruges i planer.
- Video-agent er bevidst ikke lavet: generering kræver en betalt tjeneste, og prompten forbyder agenter, der kun lader som om.
