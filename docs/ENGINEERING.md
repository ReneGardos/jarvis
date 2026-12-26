# Teknik – Universal Engineering Intelligence

Siden **Teknik** i appen og `/api/engineering` på serveren. Bygger på det, der fandtes: `app/intel` (søgning, kildekontrol, vidensgraf),
`app/llm` (modelvalg og pris-firewall), `app/db/tenant.py` (adskilte brugerdata) og `app/core/injection.py`.

## Forløb

`app/engineering/pipeline.py` vælger agenter ud fra opgaven og gemmer efter hvert trin.

| Trin | Agent | Hvad | Hvem bestemmer |
|---|---|---|---|
| vision | Vision | Aflæser op til 8 billeder (4 pr. kald) | AI, der kan se billeder |
| identify | Object Identification | Beviser → sikkerhed | Faste regler (`identify.py`) |
| recall | Knowledge | Hvad ved vi? Kendt produkt med ≥ 8 dokumenterede oplysninger på højst 120 dage søges ikke igen | Database |
| research | Manufacturer + Documentation | 3–5 søgninger parallelt, de bedste originaler læses | `app/intel`, `sourcing.py` |
| components | Component Analysis | Dele og oplysninger med ordret citat | AI + kontrol af citat og tal (`knowledge.py`) |
| system | Mechanical / Electrical / Construction | Forklaring, forbindelser, virkninger | AI – gemmes som antagelse |
| verify | Technical Verification | Særskilt kald, der holder påstande op mod citater | AI, kan kun sænke eller bekræfte |
| repair | Repair Diagnosis | Kun ved en beskrevet fejl eller synlig skade | AI + niveau fra beviser (`diagnose.py`) |
| store | Knowledge | Gemmer, forbinder, versionerer | Faste regler (`store.py`) |

CAD Analysis kører, når filen lægges op (`cadread.py`).

En kørsel har ca. 230 sekunder (Vercel stopper efter 5 min.). Nås det ikke, bliver status `paused`, og næste `run` fortsætter. Hjerteslaget
(`automation.tick`) gør afbrudte undersøgelser færdige. En lås i databasen sikrer én kørsel ad gangen.

## Regler, AI'en ikke kan ændre

- **Genkendelse:** et modelnummer tæller kun, hvis det findes i den læste tekst. Kun udseende giver højst 15 point. Modstrid sætter loft på 45 %.
- **Fabrikanten:** kun det registrerede domænenavn tæller. `bosch-reservedele-billigt.dk` er ikke Bosch.
- **Oplysninger:** citatet skal stå i kilden, og tallene skal passe. Uden kilde: "AI-antagelse". Delnumre, specifikationer og reservedele uden kilde om netop den model gemmes ikke.
- **Opdatering:** en oplysning erstattes kun af en bedre dokumenteret eller lige så god og nyere. Efterprøvet viden erstattes aldrig automatisk. Den gamle beholdes som "Forældet".
- **Fejl:** "Bekræftet" kræver brugerens egen kontrol.
- **Sikkerhed:** trin om fast el, gas, kølemiddel, bærende dele, højspænding, bremser og tryk flyttes til fagmanden. Trin, der slår en sikkerhedsfunktion fra, fjernes. Pakken har ingen værktøjer, der styrer udstyr.

## Nyt fag

Tilføj én post i `DOMAINS` i `domains.py` og evt. en risiko i `RISKS` i `safety.py`. Intet andet skal ændres.

## API (login kræves; data er adskilt pr. bruger)

`POST investigations`, `POST investigations/{id}/run|input|cancel`, `GET investigations/{id}`, `GET research-history`, `GET overview`, `GET files/{id}`,
`POST analyze-image|analyze-video|identify-object|analyze-document|analyze-cad|research`, `GET objects`, `GET|DELETE objects/{id}`, `GET components/{id}`,
`GET knowledge?q=`, `GET knowledge/{id}`, `POST knowledge/verify|update`, `POST diagnose|repair-plan|ask`, `POST diagnoses/{id}/outcome`.
Skemaer: `/api/docs`. Lofter: 40 kald pr. minut, 40 kørsler pr. dag (`ENGINEERING_DAILY_LIMIT`), 5 MB pr. billede, ca. 3 MB pr. fil, 150 MB pr. bruger.

## Data

Migration `0023`: `eng_objects`, `eng_components`, `eng_knowledge`, `eng_investigations`, `eng_files`, `eng_diagnoses`. Kilder ligger i `intel_documents`, relationer i
`intel_entities`/`intel_edges`. Søgning på betydning bruger Gemini-embeddings i Postgres som hukommelsen. Migrationen kører selv, når
serveren starter med `RUN_MIGRATIONS_ON_START=1` (sat i produktion); ellers `python -m alembic upgrade head`.

## Typeskilt og måling

- **To læsninger** (`plate.py`): billedet gemmes i 2400 px, AI'en ser 1600 px og angiver rammen om skiltet. Udsnittet læses igen alene. `merge` retter kun, når de to numre ligner hinanden (0/O, 8/B, 5/S, eller ét tegn i mindst syv); ellers vises uenigheden. Værdier, der ikke står i den læste tekst, droppes. Når undersøgelsen er færdig, gemmes billederne i 1600 px.
- **Samtidige trin** (`pipeline.TOGETHER`): dele + fejl og virkemåde + efterprøvning. Kun `_together` gemmer, og hver AI-forespørgsel har sin egen databasesession.
- **Første indtryk** er kun det, der kan ses på billedet. På farlige områder (el, gas, bremser …) vises intet hurtigt råd.
- **Måling mod den rigtige AI:** GitHub → Actions → cron-tick → Run workflow → `teknik` = 0 (skilt 1-3) eller 3 (skilt 4-6). Seks tegnede fotos med kendt facit (`selftest.py`); svaret viser `rigtige_foer` og `rigtige_efter`. Det måler aflæsning af skilte, ikke genkendelse af rigtige ting.

## Måltegning og 3D ud fra dokumentationen

- **Mål** (`geometry.py`, trinnet `geometry`, CAD Analysis Agent): et mål gemmes kun, når kilden handler om netop modellen, citatet står i kilden, og tallet står i citatet. Enheder regnes om til mm. Gemmes i `eng_objects.system.geometry`. Egne mål (`PUT objects/{id}/dimensions`) udfylder huller, men erstatter aldrig et mål fra dokumentationen.
- **Tegning og model** (`lite/teknik-model.js`): tre visninger på A3 med Engineering Labs `Ark` (samme streger giver SVG, PDF og DXF), 3D i den eksisterende viser, og STL.
- **Begrænsning:** manualer har sjældent mål på de enkelte dele. Deres plads og størrelse er AI'ens skøn, tegnes stiplet og hedder "skønnet" i 3D. Billeder og sprængskitser inde i en PDF læses ikke; kun teksten. Det er en principtegning, ikke en fremstillingstegning.

## Udtryk og markeringer

- **HUD** ligger kun under `.tk` i `lite/teknik.css` og bruger temaets accentfarve. Bevægelse (scanning, model der drejer) betyder, at noget arbejder, og slås fra ved `data-motion="calm"` og `prefers-reduced-motion`.
- **Markeringer** (`plate.marks`, `K.scanHTML`): kun rammer, billed-AI'en selv har angivet. En del uden ramme står i listen over dele, men ikke på fotoet.
- **Hologram** (`teknik-3d.js`, `holo`): samme geometri som massiv visning. Ravgul = skønnet størrelse.

## Pleje og lyd

- **Vedligehold** (`care.py`, `eng_service`): et interval er kun "Fra fabrikanten", når det står i en kilde. Ellers er det en AI-antagelse, og det vises. Påmindelser går gennem `services/proactive.py`.
- **Logbog** (`eng_log`): service, reparation, notat og lydmåling. Bruges som baggrund ved fejlfinding.
- **Lyd** (`lite/teknik-lyd.js`): spektrum, toner, områder og slag op til cirka 12 pr. sekund regnes på enheden. Kun tallene sendes. En telefonmikrofon er ikke kalibreret, så målinger er kun til sammenligning med samme telefon, samme sted. Den stiller ingen diagnose.
- **Guide** (`lite/teknik-pleje.js`, `nextCause`): "Bekræftet" sættes kun af brugerens svar.
- **Mærkat:** `#teknik=<id>` åbner tingen. Den virker kun for den konto, der ejer tingen.

## Bevidste valg og begrænsninger

- **Ingen Qdrant:** den kører ikke i skyen. Postgres dækker behovet.
- **Ingen FreeCAD, OpenCascade eller IfcOpenShell på serveren:** for store til Vercel. STEP/IFC/FreeCAD giver struktur og mål, ikke 3D-visning. DWG læses ikke.
- **OCR** laves af billed-AI'en. Der er ingen særskilt OCR-motor.
- **Video** er stillbilleder og udskrevet tale. Maskinens lyd måles for sig (se Pleje og lyd).
- **Stregkoder** læses kun i browsere med `BarcodeDetector` (Chrome på Android; ikke Safari på iPhone).
- **CAD fundet på nettet** vises som link og hentes ikke automatisk.
- Adskil virker på filens løse dele. Et enkelt sammenhængende net kan ikke skilles ad.

## Test

`backend/tests/test_engineering.py` (regler og hele forløbet, uden net), `test_engineering_api.py` (rigtig app og Postgres, falsk AI), `lite/tests/teknik.test.js`,
`lite/tests/teknik_ui.py` (telefon, iPad, computer). Produktet i testene er simuleret: de beviser reglerne, **ikke** hvor tit den rigtige AI genkender rigtigt.
