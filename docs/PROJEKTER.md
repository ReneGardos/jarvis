# Projekter: alt samlet, og fælles med andre

## Hvor tingene ligger
- Et projekt er en post i `state.folders`. `ting: [{ k, id }]` peger på tegninger, 3D-modeller, beregninger, dokumenter og hjemmesider, som bliver i deres egne værktøjer. Filer (`state.knowledge`) og opgaver (`state.tasks`) peger selv på projektet med `folder`.
- Ny slags ting: en post i `SLAGS` i `lite/projekt.js` (og i `KINDS` i `backend/app/services/sharing.py`, `DELES` i `lite/deling.js`, hvis den skal kunne deles).
- Originale filer: IndexedDB under `pf:<id>` og på serveren i `project_files` / `project_file_parts` (dele på 2,5 MB, højst 25 MB pr. fil og 250 MB pr. bruger).

## Mapper, budget og skabeloner
- `folder.mapper: [{ id, navn }]`, `folder.plads: { "slags:id": mappe-id }` (også `samtale:<id>`), `folder.budget: [{ id, tekst, beloeb, betalt }]`. Alle tre deles som en del af projektets oplysninger (`info`), og rettes de to steder, lægges de sammen.
- Skabeloner: `mapper` på typen i `TYPES` i `lite/samtaler.js` (`startMapper`). "Tomt projekt" (`andet`) har ingen.
- Flere slags ting: regning, ejendom, møde, juridisk sag forretningsplan og forretningsprojekt står i `SLAGS`. Serveren tager imod enhver slags, der passer på `KIND`.

- En mappe kan have `over` (mappens forælder); `traeMapper` tåler ukendte og cirkulære værdier.
- `state.udsnit` (`projekt-kilder.js`) rummer ting uden egen liste: boligsag, animation, felt fra Bordet, investeringer, Teknik. Er de åbnet fra projektet, skrives rettelser tilbage (`P.aabenNu`, og `ps` på Bordets felter). En anden adresse i Bolig og marked bryder linket.
- `laes: true` (tilbud, fakturaer): vises hos alle, rettes kun i ejerens firma og lægges aldrig ind i andres regnskab.

## Fælles projekter
- `folder.delt = { id, role, ejer }`. `state.delte[id]` er enhedens kopi af serverens indhold og synkroniseres ikke mellem egne enheder.
- Hver ting er én række med `rev`. En skrivning med forældet `base` afvises, og appen henter, fletter og prøver igen (`lite/deling.js`). Er en tegning, model eller beregning rettet to steder, gemmes den ene som "(min udgave)".
- En ting, der er åben på skærmen, skiftes først ud, når siden forlades.
- Sletning sker kun, når man tager tingen ud af projektet. At den mangler på en enhed, tæller aldrig som sletning.

## Sikkerhed
- Adgang afgøres kun i `role_in` og `file_for` i `sharing.py`. Tabellerne er med vilje ikke `Owned`.
- Inviterede ser navnet på projektet, men intet indhold, før de selv siger ja. Kun en administrator får at vide, om en mail har en konto.
- Samtaler i et fælles projekt deles af sig selv. Åbner en deltager en andens samtale, får den samme id og `faelles: true`, og beskeder flettes trevejs (`fletSamtale`, nøgle = tid + rolle). `conv.privat` ("Kun mig") trækker den tilbage; den, der selv har skrevet i den, beholder sin kopi.
- **Beskeder fra andre har `fremmed: true`.** `bubble` i `app.js` må aldrig vise eller køre handlinger fra dem, og `historyOf` skriver til AI'en, hvem der har skrevet dem. Kopieres beskeder fra andre, skal det ske gennem `D.fremmed`. Afsenderen (`af`) sættes af appen og er ikke kontrolleret af serveren.
- Indhold over ca. 1,8 MB sendes som en fil i dele (`$stor`), og nettet bag en hentet 3D-fil følger med som `bilag`. Serveren sletter filer, en ting ikke længere peger på (`file_refs`).
- Hjemmesiders kode og billeder sendes ordret (de vises kun i en lukket ramme). Versionerne (`checkpoints`) bliver på enheden.
- Indhold fra andre renses (`ind`/`rens`), kan ikke overskrive ting uden for projektet og gives til AI'en som data. Filer fra andre åbnes aldrig som side, kun som billede eller download.

## Folk: find og bliv forbundet
- `GET /api/contacts` giver dem, man kan vælge: en administrator ser brugerne (ejeren alle, en organisations-administrator sin egen organisation). Alle andre ser kun dem, de er forbundet med, og dem, de deler projekt med.
- Man bliver forbundet med et link eller en QR-kode (`#folk=<kode>`, 7 dage, kan bruges af flere) eller ved at spørge på mail. Et link forbinder først, når modtageren selv siger ja. Den, der spørger på mail, får samme svar, uanset om mailen har en konto, og ser ikke et nej.
- En forbindelse giver ingen adgang til noget. Den, der inviteres til et projekt, skal stadig selv sige ja. Tabellen er `user_contacts` (migration 0027), reglerne ligger i `app/services/contacts.py`.

## Find, træk og ryd op
- `projekt-find.js` (ingen AI, ingen DOM): `soeg` leder i navne, indhold, opgaver, budget, noter og samtaler. `foreslaa` finder mappen, en løs ting hører til i. `overblik` viser frister og nyt fra de andre siden sidste besøg. Intet flyttes uden et tryk, og det kan fortrydes.
- `projekt-traek.js`: mus trækker med det samme, finger og pen efter et kort hold, så siden stadig kan rulle. Mapperne ligger i en bakke nederst, mens man trækker. Mappe-menuen (tre prikker) gør det samme for tastatur og skærmlæser.

## Det, Jarvis selv finder
- `projekt-viden.js`: `fund` læser filernes tekst med faste regler (ingen AI) og foreslår et samlet beløb til budgettet og frister som opgaver. Kun beløb og datoer med et ord foran, der forklarer dem ("i alt", "gyldig til"). Intet lægges i, før man trykker, det kan fortrydes, og et nej huskes i `f.nejfund`. `kontakter` samler telefonnumre og mails.
- Overblikket skrives af AI'en, når man beder om det, og ligger i `f.overblik`. Det og `f.nejfund` deles ikke med de andre. Svaret vises altid som ren tekst.
- `tidslinje` viser åbne opgaver med frist og ubetalte regninger. `sammenlign` holder 2-4 dokumenter op mod hinanden: prisen læses med faste regler, resten af AI'en, og en celle uden svar står som "Står der ikke".
- Kommentarer ligger i `f.kommentarer` (nøgle = tingen, `af` = bruger-id) og en opgaves person i `opgave.til`. Begge deles. Navnet er det, afsenderens app oplyser, så brug det ikke som bevis for, hvem der skrev. "Kan se" kan læse, men ikke skrive.
- Rækkefølgen, man trækker tingene i, ligger i `f.raekke` og deles med projektet.
- Filer vises i projektet: billeder og PDF side for side (`pdfSider` i `docread.js`).

## Projektets hjerne
- `projekt-hjerne.js` (faste regler, ingen AI): `naeste` sorterer det, der kræver noget, og siger hvorfor. `forloeb` kender faserne for hver projekttype (`FORLOEB`) og krydser af ud fra filnavn, en kort overskrift, slags eller en klaret opgave. Det, man selv siger, ligger i `f.trin` og deles. `ramme` læser "Budget: …" i noterne. `prisskift` finder to udgaver af samme tilbud.
- `spoergHer`: skrevet på projektsiden udføres kendte ønsker med det samme, spørgsmål besvares på siden (kun filer, svaret nævner, vises som kilder), og resten går til chatten. Svaret bliver på enheden, til man fortsætter i chatten.
- `f.auto`: Jarvis ordner de filer, man selv lægger i (mappe, pris, frist). Slået fra fra start, gælder kun på ens egen konto, skrives i `f.jlog`, og alt kan fortrydes samlet. `f.senere` = udsat til i morgen. Ingen af dem deles.

## Tale og chat
`lite/projekt-ord.js` (ren funktion) forstår sætningerne, `udfoer` i `lite/projekt-ui.js` gør det. AI'ens værktøj `project` går samme vej og kræver altid et tryk.

## Test
`lite/tests/projekt.test.js`, `lite/tests/projekt_ui.py` (to personer), `backend/tests/test_sharing_api.py`.
