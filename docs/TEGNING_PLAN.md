# Tegning – kritisk gennemgang og plan (26. dec. 2026)

René bad om en fuld gennemgang af tegningsdelen, målt mod Revit, AutoCAD, BricsCAD og ArchiCAD, og en plan for at
komme forbi dem – med AI, der selv regner næste skridt ud, bedre brug på telefon, og komplette byggesager til små og
store byggerier. Dette dokument er dommen, planen og status for det, der er bygget.

## 1. Dommen i korte træk

Tegning er i dag stærkere end de store på **hastighed fra idé til ansøgningssæt for et enfamiliehus**: adresse → grund
→ plan → 3D → ansøgningssæt med myndighedskontrol, på en telefon, uden installation. Det kan ingen af de store.

Tegning er svagere end de store på **geometrisk frihed, store bygninger og filudveksling**. Det er de tre ting, der
afgør, om en tegnestue kan bruge det til andet end parcelhuse. De står øverst i planen.

"Bedre end Revit" er altså ikke sandt endnu, og det bliver det ikke af én omgang. Det er sandt på ét område nu
(hurtig, AI-styret boligsag på alle enheder) og kan blive sandt på flere, hvis fase 1–3 herunder bygges.

## 2. Hvor vi står mod de store

| Område | Revit 2027 | AutoCAD / BricsCAD V26 | Jarvis Tegning i dag | Dom |
|---|---|---|---|---|
| Vægge | alle vinkler, buer, facadesystemer | fri 2D-geometri | **kun vandret/lodret** | Største hul |
| Etager | ubegrænset, niveauer | – | 1–3 etager, fælles ydervægge | Hul for store byggerier |
| Bygningstyper | alt | alt | enfamiliehus, tilbygning, carport, udhuse | Hul |
| Bærende dele | bjælker, søjler, dæk, armering | 2D | spærplan, vægtyper med lag | Delvist |
| Lag | visningsskabeloner, filtre, faser | lagstyring med farve, streg, lås, frys, lagtilstande | faste til/fra-lag + egne lag (farve, lås) på frie streger; Enkel / Med mål / Teknisk | Delvist |
| Fang og sporing | ja | ende, midt, skæring, vinkelret, tangent, polar, sporing | ende, midt, nærmeste, gitter · **nyt: skæring, vinkelret, flugt** | Tæt på |
| Bindinger/parametrik | familier, parametre | 2D-bindinger, dynamiske blokke | komponenter med valgbare mål | Delvist |
| Ark og sæt | ark, visninger, revisioner | layouts | A-00…A-7x, detaljer 1:5, revisionssky og -liste | God |
| Myndighedskontrol | nej (tilkøb) | nej | BR18 med paragraf, højdegrænseplan, dagslys, redning | **Foran** |
| AI | Assistant (forhåndsvisning): find, mærk, lav visninger; MCP-server | Assist-panel, AI Predict foreslår kommandoer, Blockify | tegn og ret med ord, plan fra foto, **nyt: næste skridt som færdig handling, frihånd der rettes op** | **Foran** på handling |
| Telefon | nej | visning/let redigering | fuld redigering | **Foran** |
| Filer ind | RVT, IFC, DWG, punktsky | DWG, DXF, IFC, punktsky | DXF (linjer, buer), foto, luftfoto | Hul |
| Filer ud | RVT, IFC, DWG, PDF | DWG, DXF, PDF | DXF, IFC4, OBJ, STL, glTF, PDF | OK – DWG mangler |
| Samarbejde | fælles model, Issues | xrefs, 24/7 | synk pr. bruger, ingen samtidige brugere | Hul |
| Bæredygtighed | Forma Carbon Insights | – | ikke i tegningen | Hul (lovkrav for nybyggeri) |

Kilder til de stores nyeste funktioner: Autodesk "What's New in Revit 2027" og Bricsys' sider om V26 og AI-værktøjer
(slået op 26-12-2026). Revits Assistant er stadig en forhåndsvisning og oversætter mest sætninger til kommandoer;
BricsCADs AI Predict foreslår *kommandoer*. Jarvis' "Næste skridt" foreslår den *færdige ændring* med mål og viser den
på tegningen, før man trykker – det er et reelt skridt længere.

## 3. Kritiske fund i koden

1. **Akseparallel model.** `cad.js` siger det i første linje, og `detectRooms`, `wallsOnSide`, målkæder, snit, tag og
   BR18-kontrol bygger på det. Skrå og buede vægge er derfor ikke en knap, men en omlægning af kernen.
2. **Én stor fil.** `cad-editor-ui.js` er 116 kB på ca. 1.050 linjer og `cad-ui.js` 243 kB. Enhedstestene fanger ikke
   syntaksfejl i dem (kør `node --check`). Flere samtidige sessioner rammer de samme linjer og giver konflikter.
3. **To lagsystemer.** Bygningens lag er faste knapper i editoren; de frie streger har rigtige lag med farve og lås
   (`detalje.js`). De bør blive ét system.
4. **DXF ud er fattigere end PDF.** Koter, noter og målkæder fra facader og snit kommer ikke med i DXF.
5. **Ingen er afprøvet udenfor.** Ingen kommune, ingen fagperson og ingen rigtig iPhone/iPad har set det; DXF og IFC er
   ikke åbnet i AutoCAD, Revit eller BricsCAD. Det er den billigste og vigtigste kontrol, der mangler.
6. **Store byggerier findes ikke i modellen**: brandceller og flugtveje som geometri, parkering, lejlighedsskel,
   etageareal pr. enhed, elevator, tilgængelighed pr. bolig, konstruktionsklasse over KK1.

## 4. Planen

Rækkefølgen er valgt, så hvert trin kan gå live for sig, og så det dyreste (kernen) kommer, før mere bygges ovenpå.

### Fase 0 – AI og hånd (denne PR) ✅
- **Næste skridt** (`lite/cad-naeste.js`): faste regler, virker uden net. Luk rummet midt i en række vægge (Tab på
  computer), dør til rum uden dør, vindue der dækker 10 % dagslys, luk huller, forlæng løse vægender, midtstil og
  fordel åbninger, "ét mere magen til". "Spørg Jarvis" henter flere fra sprogmodellen; ændringerne udføres af
  `cad-ops.js`, så modellen aldrig selv finder på mål. Forslaget vises stiplet på planen.
- **Frihånd** (`lite/cad-pen.js`, værktøjet Væg → Frihånd, `PE`): streg → væg, knæk → flere vægge, runding → rum,
  kort streg tværs over en væg → dør, streg langs en væg → vindue, kruseduller → slet. En rigtig pen tegner af sig
  selv, mens fingeren flytter planen (kan slås fra under Lag).
- **Fang** (`lite/cad-fang.js`): skæring mellem vægge, vinkelret fra startpunktet, og flugt med hjørner med stiplede
  hjælpelinjer.
- Tre nye kontakter under Lag → Hjælp til at tegne. Valgene huskes (`cadNaeste`, `cadSpor`, `cadPen`).

### Fase 0b – Lagvisninger og forslag der lærer (v446) ✅
- **Lagvisninger** (`lite/cad-lag.js`): Alt, Myndighed, Arbejde, Indretning, Rent + op til 8 egne (`cadLagvis`). Sætter også
  Enkel / Med mål / Teknisk. Det valgte huskes (`cadLagvisNu`); ændrer man et lag i hånden, slippes den faste visning.
  Udefra: `editor.lagvis("myndighed")`.
- **Vaner** (`laer`, `ranger` i `cad-naeste.js`, gemt i `cadVaner`): brugte regler først; en regel afvist tre gange uden at
  være brugt vises ikke. "Luk rummet", huller og løse ender er undtaget.
- Nye regler: `navn-` (gæt på rumnavn efter areal) og `indret-` (møblér et tomt, navngivet rum; vises først på planen,
  når man peger på forslaget).
- Mangler stadig af fase 2: farve, stregtykkelse, lås og frys pr. lag, faser, og at editoren deles i moduler.

### Fase 1b – Skrå vægge i frihånd og forslag (v446) ✅
- Frihånd: med "Kun vandret og lodret" slået fra beholder en tydeligt skrå streg sin vinkel (15° ad gangen).
- "Luk rummet" lukker med én væg lige hjem, når skrå vægge er i brug. Skrevne mål (`@4000<37`) bruges præcist.
- Dagslysforslaget tæller vinduer i skrå ydervægge (`aabningerVed` i `cad-naeste.js`).

### Fase 1 – Kernen: fri geometri
> **Status 26. dec. 2026 (app v445+):** skrå og buede vægge er lavet (`lite/fri-form.js`, `lite/bue-vaeg.js`), også på huse i flere etager: omrids, lige skelet til taget, rum som polygoner, gering, mål langs væggen, 15°-lås, DXF ind og IFC. Mangler: bindinger, skrå vægge på huse i flere etager med tilbygning, og at trække en skrå væg parallelt med naboerne.

- Vægge i alle vinkler: `detectRooms` som polygoner (planar graf i stedet for gitter), `wallsOnSide` → kant-opslag,
  målkæder langs vilkårlig retning, hjørnesamlinger med gering.
- Buede vægge som segmenter med én fælles radius: lavet. Mangler: eksport som ARC i DXF og som kurve i IFC (i dag korte, lige stykker).
- Polar sporing (15/30/45°), tangent-fang, og bindinger: parallel, vinkelret, lige lange, fast afstand.
- Test: alle 1.642 enhedstests grønne på de gamle huse, plus et sæt nye huse med 45°-fløj og karnap.

### Fase 1c – Afstande, bindinger og selvtjek ✅
- `lite/afstand.js`: mål mellem to vilkårlige ting (`mellem`, `afstand`), naboerne til det valgte (`naboer`), sæt et mål (`saetMellem`). Nøgler `w3`, `o3:1`, `i:id`, `s2` (skel), `u0` (udhus).
- `lite/bindinger.js`: låse i `m.bindinger` (`afstand`, `mindst`, `lige`, `flugt`, `ens`, `laas`, og `maal` uden lås). Vægge og åbninger får et fast mærke `bid`, når de låses. `hold(foer, efter)` kaldes i editorens `commit`; kan en lås ikke holdes, gemmes ændringen ikke. På øvre etager ligger låsene i `levels[k].bindinger`.
- `lite/plantaenk.js`: `taenk` finder skæve mål og har en afprøvet rettelse til hver; `gennemgaa` retter dem i træk. Ny regel: `add({ id: "regel-sted", vaegt: 1-3, tekst, hvorfor, linjer, dele, brug(m) })`. Vægt 1 vises kun i gennemgangen.
- `lite/afstand-ord.js`: de samme ting med ord. `lite/afstand-ui.js`: værktøjet, panelet og gennemgangen.
- Mangler: låse på skrå og buede vægge, låse på tværs af etager, rum med fast areal. Ændringer uden om editoren (chat, forslag i Design) holdes ikke på stedet, men foreslås rettet.

### Fase 1d – Vælg, funktioner og vægsamlinger ✅
- `lite/cad-valg.js`: `iFlade` (ramme og lasso), `langsStreg`, `iRummet`, `vaeglinje`, med filter (`HVAD`). `lite/cad-funktion.js`: `flyt`, `kopi`, `drej`, `spejl`, `straek`, `parallel`, `ens` → `{ m, valgt, tekst }`. Ny funktion: en post i `FUNK`, i `regn()` og i `felter` i `cad-valg-ui.js`.
- `lite/cad-samling.js`: `samlTo`, `klip`, `forlaeng`, `del`, `hjoerne`, `fejl`, `retAlle`, `samlNy`. Al ændring af en vægs ender går gennem `saetEnder`, så åbninger (også på øvre etager) bliver på deres plads.
- `lite/cad-valg-ui.js` har skærmen; editoren kalder den gennem `VA`. Forhåndsvisningen er `VA.vis().m` og gemmes først ved Udfør.
- Mangler: samling af buede vægge, lag i væggen der flettes i T-samlinger (kernen helt igennem), og valg af det, der ligger under noget andet.

### Fase 2 – Lag og redigering som de store
- Ét lagsystem: hvert lag har navn, farve, stregtykkelse, stregtype, vis, lås, frys og "udskrives ikke".
- Lagtilstande (gemte sæt): Myndighed, Arbejdstegning, Indretning, El, VVS, Konstruktion – ét tryk.
- Egenskabspanel med alt for det valgte, filtrér-og-vælg ("alle indervægge under 100 mm"), match egenskaber.
- Faser som i Revit: eksisterende, nedrives, nyt – med farver og mængder pr. fase.
- Dynamiske blokke: komponenter med greb, der strækker efter regler.
- Del `cad-editor-ui.js` i moduler (værktøjer, pegeflade, paneler), så sessioner ikke kolliderer.

### Fase 3 – Store byggerier
- Niveauer uden loft (kælder, n etager, tagetage), etagehøjder pr. niveau, typeetage der gentages.
- Bygningstyper: rækkehuse, etageboliger, erhverv, hal. Enheder (lejligheder/lejemål) med areal og adgang.
- Bærende system: søjler, bjælker, dæk, akser som styrende net; huller i dæk; trapper og elevatorskakt.
- Brand: brandceller og -sektioner som områder, flugtvejslængder målt i planen, redningsåbninger, brandklasse.
- Parkering og friareal efter lokalplan, tilgængelighed pr. bolig, affald, cykler.
- Ansøgningssæt for BK2+/KK2+: tegningsliste, starterklæringer som skabeloner, hvem der skal certificeres.

### Fase 4 – Filer og samarbejde
- DXF ind: blokke, splines, ellipser, tekst, farver. DXF ud med alt, hvad PDF har.
- IFC ind (IfcOpenShell/web-ifc) og IFC ud med komponenter, rum og egenskabssæt. DWG via server (ODA/LibreDWG).
- PDF som underlag med målestok. Punktsky kun som billede i første omgang.
- Flere brugere i samme tegning, kommentarer på ark, BCF ind/ud, versionshistorik man kan gå tilbage i.

### Fase 5 – Det, de store ikke har
- **Byggesag fra ende til anden**: adresse → lokalplan og servitutter læst → volumenstudie → plan → ansøgningssæt →
  udfyldt Byg og Miljø (indsendes af René med MitID).
- **AI-arkitekt i løkke**: generér 3 planer, kontrollér mod BR18 og lokalplan, ret selv, vis forskellene.
- **Næste skridt, der lærer**: hvilke forslag René bruger og afviser, gemt pr. projekt.
- **LCA (CO₂ pr. m² pr. år)** direkte fra vægtyper og mængder, med grænseværdien for nybyggeri.
- **Telefon på pladsen**: opmåling med kamera/LiDAR ind i planen, foto hæftet på rum, tale mens man går.

## 5. Det, mennesker stadig skal
Konstruktionsklasse, brandklasse, statik og energiramme (Be18); kloakmester; landinspektør tæt på skel; lokalplan og
servitutter; indsendelse med MitID. Jarvis' kontrol er en hjælp og ikke en godkendelse.

## 6. Ikke afprøvet (denne PR)
Rigtig pen på rigtig iPad (kun mus og berøring i Chrome), rigtig AI-svar på "Spørg Jarvis" (kun enhedstest med
efterlignet svar), og huse med over ca. 150 vægge (skæringsfang regnes om ved hver bevægelse).
