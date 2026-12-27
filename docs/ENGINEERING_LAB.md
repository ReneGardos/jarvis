# Jarvis Labs (Engineering Lab)

Selvstændig ingeniørafdeling i Jarvis (Værktøjer → Jarvis Labs, eller skriv/sig fx "design en gearkasse på 3 kW").
Bygget 26. december 2026 ud fra René's masterprompt "JARVIS ENGINEERING LAB". Backup af main før arbejdet: `backup/foer-engineering-lab-2026-12-25`.

## Beslutninger (fase 1)

- **Geometrien regnes på enheden** af en egen kerne (`lab-geo.js`). Appen er uden byggetrin, skal virke på telefon og koste nul kroner i drift,
  og serveren (Vercel) kan ikke rumme FreeCAD/OpenCascade. Kernen laver rigtige B-rep-legemer med eksakte flader, ikke net.
- **OpenCascade er kontrollanten:** `lab_filer.py` læser alle STEP-filer i CI og kontrollerer gyldighed, rumfang og placering.
- **Huse, garager og værksteder** bliver i Tegning, som allerede har planer, facader, snit, BIM og BR18. Lab sender dem derhen.
- **Tal kommer aldrig fra sprogmodellen.** AI må foreslå former og parametre; de renses til kendte værdier, og koden regner.

## Filer

| Fil | Ansvar |
|---|---|
| `lab-vil.js` | Genkender opgaven i chat og tale (lille, hentes ved opstart) |
| `lab-ord.js` | Ret med ord, specialister, prompts, rensning af AI-svar |
| `lab-geo.js` | Kernen: lag- og drejelegemer, tværhuller, net, kanter, punkt-i-materiale |
| `lab-dele.js` | Normdele: lejer, skruer, bolte, kiler, tætninger, IPE/HEB, tandhjul |
| `lab-mat.js` | Materialer med kilde. Mangler et tal, står der "ikke oplyst" |
| `lab-modeller.js` | Skabeloner. Ny konstruktion = ny post i `SKABELONER` |
| `lab-calc.js`, `lab-fem.js` | Beregningskort og rammeberegning (FEM, bjælkeelementer) |
| `lab-skil.js` | Adskillelse, samlevejledning og kollision ud fra geometrien |
| `lab-byg-selv.js` | Byg selv i træ: terrasse, carport, pergola, hegn, højbed, arbejdsbord. Flettes ind i `SKABELONER` |
| `lab-produktion.js` | Målplan, skæreliste, opskæring på lagerlængder, indkøb, samletrin og delark for træ |
| `lab-tegn.js` | Projektion med skjulte linjer, snit, mål, pasninger, ark, DXF, rapport |
| `lab-eksport.js` | STEP, STL, OBJ, GLB, 3MF, CSV, Excel, ZIP |
| `lab-projekt.js` | Versioner, fortryd, grene, status, projektfil |
| `lab-fem3d.js` | 3D-styrke: kassenet, der følger delens plane flader, delvist fyldte kasser, von Mises, egensvingning |
| `lab-opt.js` | Optimering: prøver alle kandidater, finder den letteste gyldige |
| `lab-arbejder.js` | Kører FEM og optimering i en baggrundstråd (falder tilbage til siden selv) |
| `lab-styrke.js` | Siderne 3D-styrke og Optimering |
| `lab-view.js`, `lab-ui.js`, `lab.css` | 3D-værksted, afdelingens skal og side |

Projekterne ligger i `state.lab` og synkroniseres som samlingen `lab`.

## Status mod masterprompten

✅ virker og er testet · 🟡 delvist · ⬜ ikke bygget

| Fase | Status | Indhold og mangler |
|---|---|---|
| 1 Gennemgang og plan | ✅ | Dette dokument |
| 2 Navigation, oversigt, projekter | ✅ | 14 sektioner i ét fælles layout |
| 3 CAD-kerne, parametrisk | 🟡 | Lag, drejning, tværhuller, faser, samlinger, regenerering. ⬜ frie skitser med bindinger, vilkårlige boolske operationer, runding af vilkårlige kanter, FreeCAD-fil (FCStd) |
| 4 3D-værksted | ✅ | Drej, zoom, flyt, vælg, skjul, farve, snit, afstand, vinkel, hologram/CAD, tre opstillinger. ⬜ WebGPU, frit flytbare paneler, materialeskift pr. del |
| 5 Eksploderet | ✅ | Automatisk rækkefølge og retning, tidslinje, manuel flyt/drej/lås, gemte opstillinger, numre, stykliste, vejledning |
| 6 Tegninger | 🟡 | A0–A4, fire visninger, snit, isometri, eksploderet, delark, mål, pasninger, revisioner, PDF/DXF/SVG. ⬜ form- og positionstolerancer (GD&T), detaljeudsnit, egne mål tegnet i hånden, el-diagrammer |
| 7 Beregninger | ✅ | Gear, aksler, lejer, kiler, stålbjælker, søjler, træ, 8 frie beregnere |
| 8 Specialister | 🟡 | 8 roller med projektets tal som fakta. ⬜ de arbejder ikke selvstændigt sammen om en opgave |
| 9 Simulering | 🟡 | 2D-ramme (lineær), gearing i bevægelse, kollision. ⬜ 3D-FEM, CFD, termisk, vibration |
| 10 Bygninger | 🟡 | Tegning (findes) + gitterspær med sne. ⬜ vindlast, fundament og stabilitet |
| 11 Research og hukommelse | 🟡 | Research går til chatten; noter, versioner og grene. ⬜ CAD-import, Qdrant |
| 12 Enheder | 🟡 | Testet i browser på telefon-, iPad- og computerstørrelse. ⬜ rigtige enheder |
| 13 Integrationstest | 🟡 | Se nedenfor |

Accepttest: gearkasse ✅ · gitterspær ✅ · løftebuk ✅ · produkt (kabinet) ✅ · garage 🟡 (via Tegning) · elektrisk kredsløb ⬜ (kun kabel- og LED-beregning).

## Byg selv i træ (v458)

Skriv fx "byg en terrasse på 4 x 6 m" eller "lav produktionstegninger til en carport på 3,6 x 6 m". Hvert stykke træ er en del med `trae: { b, h, L, snit }`,
og komponenterne har en `gruppe`, som samletrinene (`s.trin`) peger på. Ud over de almindelige ark får konstruktionen:

| Ark | Indhold |
|---|---|
| Målplan | Set ovenfra med centermål (`s.afsaet`, `s.kaeder`), krydsmål og opstalt med koter (`s.koter`) |
| Skæreliste | Pos., antal, tværsnit, kaplængde og tilskæring |
| Opskæring | Stykkerne lagt på lagerlængder (`LAGER`), længste først, 4 mm pr. savsnit |
| Indkøb | Træ pr. lagerlængde og `s.beslag` |
| Samletrin | Seks trin pr. ark; det nye i hvert trin er tegnet med fed streg |
| Delark | Stykket lagt ned: mål til alle knæk, snitvinkler, tværsnit og detaljer af skrå ender og hak |

Regler:
- En ny konstruktion = en post i `BYG_SELV` og en linje i `BYG` og `KRAEVES` i `lab-vil.js`. Den skal bestå `bygselv.test.js`.
- Træ over 5,4 m deles med `stykker()` ved en understøtning. Skrå og udskårne stykker laves med `profil()`, så kaplængden regnes af formen.
- Beregningerne er bøjning og nedbøjning (DS/EN 1995-1-1). Skruer, beslag, fundamenter, vind og forankring er forslag eller advarsler – ikke beregnet.
- Gamle skabeloner med træ (gitterspær) og frie modeller i træ får også skæreliste og opskæring; målene tages da fra delens yderste mål.
- Carport kommer kun i Labs fra chatten, når der står skæreliste, produktionstegning eller lignende. Ellers tegner Tegning den som plan.

### Hvad som helst (fri konstruktion)

"lav produktionstegninger til en grill", "konstruer en robotarm": `vilFri` i `lab-vil.js` sender ønsket til Labs som `{ type: "fri", fri: true }`, og `friMedAI` lader AI'en beskrive delene (`FRI_PROMPT`).
Der skal stå et ord fra `PRODUKTION` eller verbet konstruer/engineer. "Tegn/byg en grill" går stadig til 3D-værkstedet, og huse, rum og plantegninger til Tegning.
- Delene kan have `gruppe` (trin i samlingen), og svaret kan have `beslag` (det, der købes færdigt). Begge renses i `rensFri`. Ens dele får én position.
- `emneliste(s)` deler emnerne i træ, stang (rør, profiler, flad- og rundstål), plade og emne. `opskaering` lægger stang på `STAALLAGER` (6 m) og træ på `LAGER`.
- `trinAf(s)`: konstruktionens egne trin, ellers grupperne i den rækkefølge, de står, ellers nedefra og op – højst 12 trin.
- Eksempler til test: `lite/tests/fri_eksempler.json` (grill og robotarm). De er skrevet i hånden; et rigtigt AI-svar er ikke prøvet.
- Robotarmen er dele, der kan fremstilles – ikke kinematik, motorvalg eller styring.

Ikke bygget: skur og legehus som skelet, trapper, møbler med samlinger (tapper, dyvler), tagplader som dele, CSV af skærelisten.
Ikke prøvet: rigtig telefon, og ingen tømrer har set tegningerne.

## Næste skridt: tung CAD-server

3D-FEM (Gmsh + CalculiX), CFD, FCStd og frie boolske operationer kræver en maskine, der altid er tændt. Et arbejdsprogram med FreeCAD i en lukket
container kan modtage `kilde/projekt.json` eller STEP-filen og svare med resultatet. Det er ikke påbegyndt, fordi der ikke er en server til det.

## Regler for videre arbejde

- Nye normdele og materialer skal have kilde. Er et tal usikkert, så skriv `null`.
- En ny skabelon skal bestå `lab.test.js`: lukkede dele, ingen kollision, kan samles, tilfældige mål.
- Statusserne "verificeret" og "godkendt" må kun sættes af et menneske med navn.
- Gevind er vist som glatte cylindre i nominel diameter.

## Test

`cd lite && node --test tests/lab.test.js tests/bygselv.test.js` · `python lite/tests/lab_ui.py [mappe] [computer|ipad|telefon]` · CI: `lab_filer.py`. · `python lite/tests/bygselv_ui.py [mappe] [computer|telefon]` (køres også af `lab_ui.py`).

## Jarvis Labs (v454)

- **Skallen:** `body[data-tab=lab]:has(.lab)` skjuler Jarvis' top og bundlinje. `DOCK` og `NAV` i `lab-ui.js` styrer bundmenu, faner og siden Alt. Under 760 px er 3D-siderne i fuld højde med et ark (`data-ark` = lille, halv, stor).
- **Menuen:** `LAB_IND` i `app.js` oversætter `labny`, `labstyrke` osv. til en side i afdelingen. `pinLabs` samler dem én gang i menuer, brugeren selv har indrettet.
- **Skydere** kalder `proev` (bygger uden at gemme). Først `change` laver en revision.
- **FEM-grænser:** lineært elastisk, ét materiale, én del uden kontakt mellem dele. Træ, gummi og materialer uden E-modul i kilden afvises. For tynde dele afvises i stedet for at give et forkert tal. Skarpe indvendige hjørner giver spændinger, der vokser med finere net.
- **Skitse til 3D:** `lab-form.js` (rensning, konturer, legeme) og `lab-skitse.js` (tegnefladen). Første form er omridset; resten er huller, lommer eller tårne. Former må ikke krydse hinanden eller kanten, fordi kernen ikke har boolske operationer. Skitsen gemmes kun, når den kan bygges.
- **Ikke med:** skitse på skrå flader eller sider, geometriske bindinger, runding af vilkårlige 3D-kanter, kontakt- og bolteforspænding, udmattelse, ulineær beregning, CAM. Det er her, Fusion og SolidWorks stadig er foran.

## Konstruktøren og rørføring (v457)

- `lab-konstruktoer.js`: `konstruer` (plan → søgning → fakta → byg → `kontrol` → ret, højst 2 runder) og `slaaOp` (tal til en skabelon). Et tal kræver et citat, der står ordret i kilden (`staarI`). Kilder gives til AI'en som ubetroede data. Resultatet ligger i projektets `viden`.
- `lab-roer.js`: `Streng` sætter led i forlængelse af hinanden, så AI'en ikke skal regne koordinater. `udstoedning` er skabelonen. `rensForm`/`formLegeme` er de avancerede former i en fri konstruktion.
- `roerLegeme` i `lab-geo.js`: cylinder- og torusflader, eksakt rumfang, eget tætte net, bukkeliste i `L.buk`.
- Ikke regnet for udstødning: tab i katalysator og potter, lyd, udslip, trykbølger, styrke og vibration. Portafstand og plads under bilen er skøn.
- `lab-bibliotek.js`: `state.labBib` (synkroniseres). `find` genkender tingen på de bærende ord; `praecis` = brug direkte uden AI. Ellers er den gamle model udgangspunkt, og kilder under 180 dage bruges igen. Resultater under 50 point gemmes ikke.
- Chat: `vilLab` giver `fri` for "byg/konstruer en …" og for ordene i `TEKNIK`. `IKKE` holder huse, apps, tekster, mad og figurer ude.
- `seEfter` (v463): `fireSider` i `lab-ui.js` tegner fire sider på ét JPEG-ark, og AI'en svarer med `ser`, `ligner` (0-100) og `fejl`. Point = 40 % kontrol + 60 % øjemål. Færdig ved ligner ≥ 75 og kontrol ≥ 80.
- Moduler: planen giver `moduler` med `boks`. Hvert modul bygges i sit eget AI-kald og får at vide, hvilke færdige dele der ligger omkring. `omModul` vælger højst to moduler at rette pr. runde. `roterer` { akse, om, fart } på en del giver `komp.dreje` med akse `n`.
- `lab-ingenioer.js` (v464): `REGLER` er formlerne, `ING_PROMPT` beder om lasttilfælde uden resultater, `regnAlle` afviser beregninger, hvis tværsnit ikke findes på delen (3 %). Beregningerne gemmes i `model.regn` og vises som almindelige kort. Højst én forstærkning pr. bygning. Normdele i en fri model: `NORM`/`normDele` i `lab-roer.js`.

## Ret en fri konstruktion direkte (v464)

- `lab-ret.js` er rene funktioner over modellen: `felter`/`saetFelt`, `straek`/`flytDel` (træk i 3D), `folgMed` (naboer, der rører den flyttede flade, følger med), `skaler`, `kopier`/`slet`/`nyDel`, `retMedOrd` (uden AI; `null`, hvis noget ikke forstås), `brugRet` (AI'ens ændringer oven på modellen) og `reparer` (dobbelte og svævende dele).
- Hver komponent har `src: [delens nummer, kopi]` og i en rørføring `led`. En ny form skal have felter i `FELTER` og akser i `AKSE`.
- `lab-view.js`: `greb("flyt" | "maal", kan)` viser grebene; `cb.traek(slags, akse, mm, slut)` melder trækket. `friProev` viser foreløbigt, `friGem` gemmer én revision.
- `data-greb` hører til håndtaget på arket. Brug det ikke på 3D-feltet.
- `rensFri` køres flere gange på samme model, så en form skal kunne renses igen uden at miste noget (`labret.test.js`).
- Bibliotekets poster har `v: UDG`. Hæv `UDG`, når gamle frie modeller skal bygges forfra.
- Ikke prøvet med rigtig AI. Naboer følger flader, ikke skrå samlinger eller bukkede rør, der skal ende et bestemt sted.

## Makkeren og vend og drej (v465)

- `lab-makker.js`: øverst rene funktioner (`visning`, `svarPaa`, `ideer`, `aendrede`, `indenfor`), nederst vinduet. Det ligger ved siden af `#labRod`, så det bliver stående, når siden tegnes om. Sted og størrelse gemmes i browseren (`jarvis_lab_chat`), samtalen i projektet (`p.chat`, højst 40 beskeder, uden billeder).
- `chatKoer` i `lab-ui.js` prøver i rækkefølge: visning, regnede svar, `retMedOrd` og til sidst AI (`MAKKER_PROMPT`). Skabeloner går gennem `retOrd` og `laesRet`.
- Beskeder står i kø og laves på den nyeste model. AI'ens rettelser lægges oven på det, brugeren har ændret imens. Er delene skiftet, spørges der én gang til.
- Feltet "Ret" bruger samme samtale.
- Stilling: `vend: [x, y, z]` i grader om verdens akser, oven på `akse` og `drej`. Rør (`streng`, `bukketroer`) drejes i deres punkter. `drejDel`, `drejAlt`, `spejlDel`, `modsat`, `ring`, `saetNed`, `centrer` i `lab-ret.js`.
- Ikke prøvet: rigtig AI, rigtig mikrofon og et rigtigt billede.

## Prøvestand og læring (v477)
- `lab-stress.js`: `stresstest(model)` regner hver beregning igen med skjulte prøver og finder, hvor mange gange lasten kan vokse. `dimensioner(model, { let, kontrol })` finder de mindste standardmål, der består; en ændring, som giver løse dele eller nye sammenstød, bruges ikke.
- `lab-laering.js`: `state.labLaert` (synkroniseres). Regler kommer kun fra brugerens egne ord, vaner bruges først efter to ens rettelser, og erfaringer gælder kun den samme slags ting. `huskTekst` lægges i plan, byg og ret.
- `viden.spoerg`: valg, Jarvis traf for brugeren. Han venter ikke på svar.

## Udstødning til to rækker (v482)
`raekker: 2` i skabelonen `udstoedning` (`toRaekker` i `lab-roer.js`). Portene sidder langs x og vender ud til siderne; det forreste rør ligger nederst i samleren. Afstanden mellem rækkerne (`bred`) er et skøn og skal måles. Trykfaldet før Y-stykket regnes med hele gasmængden i én side og er derfor lidt for højt.

## Huller i beregningerne (v482)
`hulSvaek` i `lab-ingenioer.js` finder det snit, hvor der er boret mest væk, og regner modstanden der, som om hullet sad, hvor delen er hårdest belastet. Gælder `kasse` og `plade` uden godstykkelse. Nedbøjningen regnes med hele tværsnittet. Spidsspændingen ved hulkanten er ikke med; den ses i 3D-styrke.

## Navigatoren (v486) – gælder også universerne

- `lite/nav.js` er reglerne (rene funktioner), `lite/nav-ui.js` knapperne, "Gå til" og browserens historik, `lite/nav.css` udseendet.
- Et sted er `{ k: "side", t }`, `{ k: "lab", sek, pid?, del? }` eller `{ k: "univ", id, win? }`. Siden kalder `Nav.her(sted)`, **når den har tegnet sig**. Samme sted to gange er ét trin. Skift fra del til del er ikke et nyt trin.
- Hvert trin er en post i browserens historik (`history.state.jnav`). Brug derfor aldrig `history.pushState` uden at tage `...history.state` med. Et kort, der lukker sig selv (`cardPage`), ventes der på.
- `Nav.uden(f)` skifter side bagved uden at lave et trin (chatten ved siden af et univers).
- Et nyt rum: kald `Nav.saetRum(k, { giver, op })`, meld steder med `her`, og lav `visSted(s)`, der åbner et sted igen.
- Test: `nav.test.js` og `navigator_ui.py` (telefon, iPad, computer). Ikke prøvet på rigtig iPhone.

## Overblik, belastning og levende byggeri (v487)
- `lab-indsigt.js`: `balance(s)` (tyngdepunkt mod omridset af det, der rører gulvet), `maalere`, `indsigter` (sorteret efter alvor) og `lastFarve`. Alt er regnet; ingen AI.
- `udnytVed` i `lab-stress.js` giver udnyttelsen ved f gange lasten. `view.belast` farver delene, `view.ind` lader dem falde på plads.
- `konstruer` kalder `deps.delvis(model)` undervejs. En fejl dér stopper ikke byggeriet.

## Fremstilling (v487)
- `lab-cam.js` er rene funktioner: `metode(del)`, `raad(del)`, `program(del, valg)`, `proevekoer(P)`, `lavProgram` (program + prøvekørsel, siger nej ved mere end 0,05 mm for dybt eller et hurtigt træk nede i emnet) og `gkode(P)`. `lab-cam-ui.js` er siden og 3D-prøvekørslen. Regnes i `lab-arbejder.js` (`slags: "cam"`).
- **Banen** er kurver, hvor afstanden til materialet er præcis fræserens radius + 0,006 mm. Afstanden regnes på de rigtige linjer og buer (`naer`); gitteret bruges kun til at finde kurverne. En kurve, der løber ud af gitteret, er åben og må ikke lukkes med en streg.
- **Rækkefølge:** lommer oppefra og ned, bor, store huller, og til sidst skæres delen fri. Der dykkes skråt langs banen, aldrig lige ned med en pindfræser.
- **Nulpunkt:** delens nederste venstre hjørne, Z0 på toppen.
- `SKAER` er forsigtige startværdier uden kilde. Det står på siden. Skriv ikke, at de er fra en norm.
- **Afvises med en grund:** begge sider, skrå flader over 3 mm, over 60 mm høj, over 1.200 mm, tandhjul.
- **Mangler:** 3-akset overfladebane, to opspændinger, tværhuller, drejebænk, fræsning med G2/G3, spændejern i prøvekørslen. Koden er ikke prøvet på en rigtig maskine.
- Test: `labcam.test.js` (læser G-koden igen) og `fremstil_ui.py`.
