# Health & Performance

Et modul i JARVIS (ikke en egen app). Ligger under Mere og i sidemenuen, åbnes med `#sundhed` eller `#sundhed=<side>`.
Alt, der kan regnes, regnes med faste regler i appen. AI bruges til at læse billeder, frie spørgsmål og én dansk sætning pr. studie. Når brugeren har slået sundhedsdata til i profilen, kan Big AI bruge et kort sundhedsresumé i private, ikke-midlertidige chats om sundhed. Det sendes ikke i fælles chats eller uden samtykke.

## Filer
| Fil | Hvad |
|---|---|
| `lite/sundhed-regn.js` | Energi, mål, vægttrend, målt forbrug, 1RM, rekorder, restitution, sammenhænge, `indsigter`, `graenser`, `kontekst` |
| `lite/sundhed-mad.js` | 104 fødevarer, søgning, tolkning af tekst, stregkode (Open Food Facts), billedprompt |
| `lite/sundhed-opskrifter.js`, `sundhed-kostplan.js` | Opskrifter, bytter og ugeplan, skift, flyt, indkøb |
| `lite/sundhed-oevelser.js`, `sundhed-program.js` | Øvelser, figur, programmer, korte pas, næste vægt |
| `lite/sundhed-bevaegelse.js` | Pædagogiske 2D-øvelsesanimationer og regelbaserede boksning/MMA-simulationer |
| `lite/sundhed-tilskud.js` | Kosttilskud med kilder, analyse af listen, produkttjek |
| `lite/sundhed-data.js` | Fælles adgang til `state.health` for side og chat |
| `lite/sundhed-vil.js`, `sundhed-chat.js` | Genkender og værktøjerne `health_*` |
| `lite/sundhed-ui.js`, `sundhed-ui2.js`, `sundhed-dele.js`, `sundhed.css` | Siden |
| `backend/app/sundhed/` | `evidence` (vurdering), `research` (PubMed, ClinicalTrials.gov), `service` (overvågning, rapporter), `coach` (påmindelser, målinger udefra), `seal` (kryptering) |
| `backend/app/api/routes/sundhed.py` | `/api/sundhed/*` (`/api/health` er serverens livstegn) |

## Data
`state.health` er én liste af poster med `id` og `slags`: `profil`, `krop` (`k:dato`), `soevn` (`s:dato`), `mad`, `vand`, `kostplan`, `program`, `traening`, `aktiv`, `tilskud`, `opskrift`, `foedevare`, `vurdering`, `fav`, `indkoeb`, `forslag`, `gammel_*`.
`kilde` siger, hvor tallet kommer fra: oplyst, database, stregkode, billede (skøn), opskrift eller navnet på uret. `auto` nævner felter, der er kommet udefra.
Samlingen `health` synkroniseres som resten og er krypteret i databasen (`seal.py`). Forskning ligger i Intelligence Engines tabeller med `kind = sundhed:*`. Ingen migration.
Billeder af kroppen ligger kun i enhedens lager (`sundhedFoto`).

## Agenterne i opgaven
Health Orchestrator = `sundhed-vil.js` og `sundhed-chat.js`. Nutrition og Meal Planning = `sundhed-mad`/`sundhed-kostplan`. Training = `sundhed-program`. Supplement = `sundhed-tilskud`. Research = `backend/app/sundhed`. Recovery og Progress = `sundhed-regn`. De er faste moduler og ikke AI-agenter: det koster intet, svarer med det samme og kan testes.

## Regler for videre arbejde
- `graenser(p)` afgør, om der må regnes. Spørg den, før du viser tal om mad, vægt eller træning.
- Sundhedskontekst må kun føjes til private chats efter profilens eksplicitte AI-samtykke. Ingen sundhedskontekst i delte eller midlertidige samtaler; særlige situationer må ikke give AI'en tal eller planer.
- En ny plan må aldrig erstatte en gammel uden et ja: brug `foreslaa` og `godkend`.
- Et studie må aldrig ændre en plan. Tilskud må aldrig foreslås i højere dosis.
- En ny påstand om et tilskud kræver en kilde i `SRC`, som er læst.
- Ny sætning i genkenderen: tilføj også en, der ikke må ramme, i `sundhed.test.js`.

## Health Intelligence (ugeoverblik)
`GET /api/sundhed/analyse` samler de seneste syv dages registrerede søvn-, trænings- og kostdata. Modulet `backend/app/sundhed/intelligence.py` er deterministisk og forklarligt: det returnerer datadækning, observationer, kilde og sikkerhedstype. Det diagnosticerer ikke, foreskriver ikke behandling og ændrer aldrig kost- eller træningsplaner. Det skjuler målinger ved manglende profil eller sikkerhedsbegrænsninger (under 18, graviditet/amning eller spiseforstyrrelseshistorik). Manglende data bliver ikke gættet. Når begge uger har mindst tre søvndage, kan overblikket sammenligne søvngennemsnit; træning sammenlignes kun, når begge uger har registrerede pas. Det giver beskrivende ændringer – ikke årsagsforklaringer eller automatiske planændringer. API'et kan også returnere højst tre prioriterede næste skridt med direkte links til relevante sider.

## Baggrund
Hjerteslaget (`automation.tick`) kalder `sundhed.service.run_all`: højst én gang i døgnet pr. bruger, kun når brugeren har slået det til. Uge- og månedsrapport efter 7 og 30 dage. Hvor præcist det sker, afhænger af, hvor tit hjerteslaget kører.

## Ikke lavet
- Direkte adgang til Apple Sundhed og Apple Watch kræver HealthKit i iOS-appen. Indtil da sender Genveje målinger til `POST /api/sundhed/ind/{bruger}/{nøgle}` (felter: `vaegt`, `fedt`, `muskel`, `soevn`, `hvilepuls`, `skridt`, `aktivkcal`, `dato`, `kilde`).
- Garmin, Fitbit og Health Connect har ingen egen integration. De kan bruge samme adresse.
- AI-analyse af kropsbilleder er fravalgt. Billederne ligger side om side med vægten.
- Cochrane søges gennem PubMed. EFSA, WHO, NIH og danske myndigheder følges som sider, der er ændret eller ej.
- Butikspriser og opskriftsbilleder. Priserne er skøn, som kan rettes.


## Bevægelse, boksning og MMA
Øvelsesdetaljer kan vise en langsom 2D-bevægelsesillustration med pauseknap. Siden `kampsport` ligger under Træning og indeholder separate boksning- og MMA-drills med valgbaserede situationer og trænerfeedback. Simulationerne er regelbaserede læringsøvelser – ikke en AI-modstander, videoanalyse eller biomekanisk vurdering. Videre fase: riggede 3D-figurer, flere teknikker/kombinationer, kamerabaseret feedback med eksplicit samtykke og en AI-coach, der forklarer teknik uden at diagnosticere skader.
