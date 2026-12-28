# AI-arkitekten i Tegning (app v395)

Bygget oven på den eksisterende CAD-del. Ingen moduler er fjernet. Backup af main før arbejdet: grenen `backup/foer-arkitekt-2026-12-24`.

## Sådan hænger det sammen

Der er én model (JSON i `state.settings.cadModel`). Alt andet regnes ud fra den, så to dele aldrig kan have hver sin geometri.

| Del | Fil |
|---|---|
| Beskrivelse og ændringer med ord, dansk og engelsk, uden AI | `lite/arkitekt-ord.js` (bruger `maal.js`, `cad-ops.js`, `finishes.js`, `ejendom.js`) |
| Tegningssæt på A3: ark, titelfelt, revisioner, skemaer | `lite/tegningssaet.js` |
| SVG → vektor-PDF i målestok | `lite/svg-pdf.js` |
| Spær, gitterspær, fundament, rumfang, laster, beslag | `lite/konstruktion.js` |
| BIM: IFC4 ud og ind | `lite/bim.js` |
| Excel | `lite/xlsx.js` |
| 3D-billeder uden grafikkort (til PDF'en) | `lite/render-soft.js` |
| Fanen Tegningssæt og før/efter-spørgsmålet | `lite/arkitekt-ui.js`, `lite/arkitekt-plan.js` |

Test: `lite/tests/arkitekt.test.js` (accepttest 1–12), `lite/tests/arkitekt_ui.py` (browser), `lite/tests/arkitekt_filer.py` (IfcOpenShell, ezdxf, openpyxl og pypdf – kører i CI-jobbet `arkitekt`).

## Status pr. krav

| Krav | Status |
|---|---|
| 1–2 Hus ud fra beskrivelse, DA/EN | Virker uden AI for almindelige huse. Huse i to etager får egen plan på hver etage med trappe (`lite/etageplan.js`). Et hus, der allerede er tegnet, kan få en 1. sal med trappe og egne rum (`lite/nyetage.js`). På L-, T- og U-huse lægges den over den største del, og fløjene bliver i ét plan med eget tag. Huse med skrå vægge og 2. sal får en kopi uden trappe, og det skrives. Særlige rum og former sendes til AI'en. Jarvis skriver, hvad den selv har valgt |
| 3 Planer, facader, snit, detaljer | Virker: plan pr. etage, 4 facader, 2 snit, fundament, spær, opbygninger 1:5/1:10, detaljer 1:20. **Mangler:** kælderplan, trappedetaljer, stål- og træsamlinger |
| 4 3D-visninger | Virker: plan, 3D, snit i 3D, skilt ad, dag/nat, overskyet, tåge. **Mangler:** trådmodel, regn og sne |
| 5 Visualisering | Virker: 3D i appen og fotorealistiske billeder regnet på telefonen (`lite/foto-gpu.js`, strålemotor i WebGL2; `lite/foto-vis.js`, studiet): otte faste billeder eller din egen vinkel fra 3D, klart, overskyet, regn eller sne. Udhuse, terrasse, solceller, ovenlys, skorsten, carport og trapper kommer med (`lite/foto-grund.js`); udhusenes højde er skønnet. Kan også laves i Blender (`lite/foto-blender.js` + `.py`). Hæk, træer og græs er pynt. **Mangler:** regn og sne i Blender-filen. AI-billeder ligger i Billeder og er ikke målfaste |
| 6 BIM | Virker: etager, vægge med lag, vinduer, døre, dæk, fundament, tag, rum, inventar, mængder, SfB-klasser. Ud og ind uden tab. Fremmede filer: lige vægge og åbninger; buede vægge bliver lige |
| 7 Motorer | Three.js og egne motorer i appen. IfcOpenShell, ezdxf og OpenCascade bruges til kontrol i CI. FreeCAD er **ikke** koblet på |
| 8 Beregninger | Virker. Laster er input til ingeniøren, ikke en eftervisning |
| 9 Ejendomsdata | Fandtes i forvejen (`dossier.py`). Ikke ændret |
| 10 BR18 | Fandtes i forvejen (sagsmappe, tjek). Ikke udvidet. Intet mærkes som godkendt |
| 11 Tegningspakke | Virker, 14 af 15 punkter altid; situationsplan kræver adresse for at få skel |
| 12 Mængder og pris | Virker med Excel. Priser rettes i hånden. Hentning fra leverandører er **ikke** bygget |
| 13 Arbejdsflade | Fandtes i forvejen. Ny fane: Tegninger → Tegningssæt |
| 14 Ændringer med ord | Virker. Store ændringer vises med før/efter og kræver ja – i Tegning. I chatten udføres de med det samme (fortryd under Versioner) |
| 15 Agenter | Alle bruger samme model. Der er **ikke** oprettet otte nye navngivne agenter |
| 16 Formater | Ud: IFC, DXF, STEP, STL, OBJ, glTF, PDF, SVG, PNG, JSON, CSV, XLSX. Ind: IFC, DXF, PDF, foto, JSON. **Mangler:** GLB, JPEG som egen fil, STEP/OBJ ind, DWG |
| 17 Projekt | Virker: navn, adresse, bygherre, fase, revisioner og eksporthistorik gemmes på modellen |
| 18 Pris | 0 kr. Ingen nye betalte tjenester og ingen nye pakker i appen |

## Rettet undervejs

- **Kiphøjden var forskellig** i facade, snit, 3D, DXF og STEP (fx 4,98 m mod 5,28 m). Taget regnes nu ét sted (`roof3d.js`: `roofLift`, `roofOH`; `cad-build.js`: `roofThickness`). Udhæng måles fra murens yderside. Derfor er tagareal og kiphøjde lidt større end før på eksisterende tegninger.
- Huse med tilbygning fik ét stort tag i facader, STEP og STL. Nu har hver del sit eget.
- Bebygget areal på vinklede huse blev regnet som den omskrevne firkant.
- "to bade" gav kun ét bad.

## Kendte grænser

- Kun retvinklede huse får spærplan. Bærende indervægge kendes ikke og vurderes af ingeniør.
- DXF-planen viser stueplan. Øvre etager er med i PDF, IFC og 3D-DXF.
- Beslag og armering er tommelfingerregler og mærket "Skøn".
- Ikke afprøvet på en rigtig iPhone, iPad eller Mac M1, og ikke åbnet i Revit eller ArchiCAD.

## Facade og detaljer (app v440)
- `lite/vinduer.js`: `komponer(m)` sætter vinduer om efter rum, linje og etage. Bruges af `husFraTekst` og handlingen `facade_arkitekt`. Kun vinduer ændres.
- `lite/foto-detaljer.js`: tagrender, nedløb, underbeklædning, murstik, udelampe, gardiner og bede til fotoscenen. Bruges både af strålemotoren og Blender-filen.
- Løv i `foto-gpu.js`: materialenumre med ,5 er løv, hvor bladformen skæres ud i strålemotoren (`blad`).
- `lite/foto-rum.js` laver det faste inventar på fotobillederne: døre, gerigter, fodlister, vinduesplader, kontakter, pendler, rygning og trin. Døre, vinduer og tag følger tegningen; pendler, kontakter og måtte er pynt.
- `friDoere` i `lite/cad-items.js` flytter nyt inventar, der spærrer en dør. `vinduerBag` i `lite/cad-3d-parts.js` fjerner overskabe foran vinduer.
- `lite/foto-stil.js` stiller pynt op på fotobillederne: tæppe, billeder, planter, bøger og vaser. Kun hvor der er plads, aldrig foran døre eller vinduer. Det ændrer ikke tegningen.
- Set fra nord bruges lav aftensol (16°) i stedet for middagssol, fordi nordsiden ellers ligger i skygge.
- Flade tage med højst 60 mm udhæng tegnes med facaden helt op til en mørk kapsel (foto, 3D, facade og snit).

## Udearealer og ingeniør
- `lite/udeareal.js`: `lavUdearealer`, `udeplan` (samme data til alle tegninger), symboler til plan og facade. Elementer lagt af Jarvis har `auto: true` og laves om, når huset ændres (`foelgHuset`). Flyttes de med hånden, bliver de liggende. Materialer: `UDEMAT` i `site-elements.js`.
- `lite/ingenioer.js`: `beregn(m)` → dele med udnyttelse og mellemregninger, `vaegge` med bærende indervægge, `energi`. DS/EN 1990, 1991-1-1, 1991-1-3 og 1995-1-1 med DK NA:2024, vind efter 1991-1-4. Gitterspær løses med knudepunktsligevægt. Skønnede værdier (jordens bæreevne, vægges stivhed, letbetons styrke) er mærket som skøn i teksten.
- Ikke regnet: brand, samlinger, lokale sugzoner, udmattelse, eksisterende huse. Garage og fløje regnes ikke for sig; hovedhusets største del er bestemmende.

## Analyse (app v438)

- `lite/analyse.js` (rene funktioner): `dagslys`, `solplan`, `retninger`, `klima`, `klimaForslag`, `modeltjek`, `retFejl`, `noegle`, `gemVariant`. `lite/analyse-ui.js` er skærmen.
- Dagslys: CIE-overskyet himmel gennem hvert felt i ruderne, skygge fra vægge, udhæng og egne fløje, og reflekteret lys efter BRE's gennemsnitsformel. Nabohuse og møbler er ikke med.
- Klima: BR18 bilag 2 tabel 7 (A1–A3, C3–C4), udskiftning efter levetid, og drift med tabel 8.1. Lag uden tal i tabellen er markeret som skøn. Energien er et overslag og ikke Be18.
- Varianter ligger i `m.varianter` (højst fire) med hele modellen, så man kan skifte tilbage.
- `lite/find-bedste.js`: `findBedste(m, maa)` er en generator (retning × vinduesbredde × materialer). Punkterne er overslag, hvor materialernes virkning lægges til; de tre bedste pr. mål regnes på det færdige hus med `noegle`. Vægtene i `MAAL` er eget valg. Overophedning er ikke regnet med.
- `maalHoejde(g, ring)` i `naboer.js` måler nabohuset i højdemodellen (70 %-fraktilen af taget).
- `lite/naboer.js`: `medNaboer(m, ringe)` lægger kortets andre bygninger (højst 40 inden for 60 m) i `m.site.naboer`; `nabohuse(m)` giver dem og dem fra `m.omg.ting` med højde. Højden er et skøn (`m.analyse.nabohoejde`), for kortet kender den ikke. Gamle tegninger får først naboer, når adressen hentes igen.
- `lite/drej-hus.js`: `drejHus(m, grader, { spejl })`, `vendMod(m, "s")`, `kanDrejes`. Nye huse vendes, så stue og have ligger mod syd. `m.meta.retning` husker, hvordan huset er spejlet og drejet, og `iSkabelon(m, f)` vender det midlertidigt tilbage, så reglerne for garage, 1. sal og indretning virker i alle retninger.
- Omgivelser (`m.analyse.omgivelser`) sætter højden af horisonten hele vejen rundt.
