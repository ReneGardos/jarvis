# Forretningsmotoren (Business Intelligence Engine)

Jarvis' forretningsdel i den almindelige chat. Ingen egen side og intet menupunkt. Serveren er kun udvidet med kilden `ted`. Bygget 27. december 2026 (v476) ud fra Renés
masterprompt "JARVIS – Ultimate Business Intelligence & Autonomous Venture Development Engine". Backup af main før arbejdet: `backup/foer-forretningsmotor-2026-12-27`.

## Sådan hænger den sammen

Samme opbygning som Jarvis Labs: rene moduler i `lite/`, en lille genkender, der hentes ved opstart, og en projektsamling i `state`.

```
besked i chatten ─ tilForretning (app.js) ─ biz-vil.js vælger værktøjet uden AI
                 └ ellers vælger AI'en blandt de samme værktøjer (MORE_HELP i chat-more.js)
      → {"tool":"biz_…"} → runControl → runMore → biz-run.js → kortet i samtalen
```

| Fil | Ansvar |
|---|---|
| `biz-vil.js` | Genkender opgaven, dansk og engelsk. `tilstand` ser på samtalen, `kontekst` fortæller AI'en om det aktive projekt |
| `biz-regn.js` | Regnekernen: budget, scenarier, følsomhed, udfald, værdi, automatisering, kalkule, forsøg, Excel. `aendringer` læser "hvad hvis" |
| `biz-score.js` | Point og vægte, forretningsmodeller, kilder, påstande, konkurrenter, risici |
| `biz-labs.js` | Registret: 17 specialister (`AGENTER`), 15 laboratorier (`LABS`), ni trin (`TRIN`) |
| `biz-motor.js` | Arbejdsgange (`koer`) og specialister (`specialist`, `brug`, `saml`) |
| `biz-projekt.js` | Projekter, versioner, beslutninger, kvalitetskontrol, sammenhænge, portefølje |
| `biz-kort.js`, `biz.css` | Kortene i chatten |
| `biz-run.js` | Udfører værktøjerne, gemmer og giver videre |

## Værktøjer

| Værktøj | Gør | Kræver tryk |
|---|---|---|
| `biz_ideas`, `biz_compare` | Idéer med point; ændret beløb eller vægt regnes om uden AI | nej |
| `biz_research` | Marked, konkurrenter eller leverandører | nej |
| `biz_start` | Startup-byggeren: ni trin, gemmes ét ad gangen, kan fortsættes | nej |
| `biz_calc`, `biz_whatif` | Budget over 12, 36 eller 60 måneder; `firma:true` = tallene i Firma | nej |
| `biz_unit` | Kostpris på en konstruktion fra Jarvis Labs: vægt og antal fra styklisten, priser fra brugeren | nej |
| `biz_tenders` | Åbne offentlige udbud fra TED, uden AI | nej |
| `biz_watch` | Holder øje med udbud (`biz-vagt.js`), når brugeren beder om det; højst én søgning pr. emne om dagen, højst fem emner | nej |
| `biz_actual` | Budget mod fakturaer og udgifter i Firma (`biz-opfoelg.js`: `faktisk`), uden AI | nej |
| `biz_radar` | Hvad vokser? Emner fra kilder, vækst målt på Wikipedia-besøg (`biz-radar.js`) | nej |
| `biz_test` | Test hos kunder i tre trin (`biz-test.js`), uden AI | nej |
| `biz_weekly` | En ny idé om ugen (`biz-uge.js`, `settings.bizUge`), kun når brugeren beder om det | nej |
| `biz_guide` | Kom i gang | nej |
| `biz_next` | Det vigtigste næste skridt i hvert projekt (`naeste` i `biz-projekt.js`), faste regler uden AI | nej |
| `biz_improve` | Lukker huller i projektets analyse (`biz-huller.js`): kontrollen vælger søgningerne, ét AI-kald læser kilderne | nej |
| `biz_data` | Viser og henter alt, motoren har gemt. Sletning: `biz_decide` med `slet_alt` | nej |
| `biz_flow` | Et nyt n8n-forløb som fil (`biz-n8n.js`), slået fra og uden adgangskoder | nej |
| `biz_warroom` | Krigsrummet: tre til fem specialister hver for sig, derefter en samlet anbefaling | nej |
| `biz_lab` | Innovation, vækst, omsætning, produkt, opkøb, automatisering, strategi, risiko, indkøb, eksport | nej |
| `biz_experiment` | Planlægger et forsøg og dømmer resultatet statistisk | nej |
| `biz_project`, `biz_search`, `biz_portfolio` | Projekter, det vi har undersøgt, firmaer samlet (kun ejeren) | nej |
| `biz_send` | Labs, Webstudiet, SUCCESS MARKETING, salgslisten, Dokumenter, Opgaver | **ja** |
| `biz_decide` | Bekræft, afvis, slet, eller sæt en slettefrist | **ja** |

`business_plan`, `idea_test` og `business_update` er uændrede. En forretningsplan bliver til et projekt, første gang der regnes videre på den.
Agent-manageren har fået `business_budget` og `business_projects`.

## Grænser til andre dele af chatten

- Opgaver i flere trin ("undersøg …, og skriv derefter …") går til planlæggeren.
- Råd og store valg vejes af Rådgivere (`raadgivere.js`). Krigsrummet starter ved køb og salg af virksomheder, eller når man skriver "krigsrum".

## Regler, koden håndhæver

- **Tal regnes af kode.** AI'en må foreslå antagelser; de mærkes "skøn" og overskriver aldrig brugerens egne tal.
- **En påstand kræver et ordret citat**, og alle tal i den skal stå i kilden. Ellers bliver den til et skøn. "Bekræftet" kræver to uafhængige kilder eller en primær.
- **Konkurrenter og priser**, der ikke står i kilderne, fjernes.
- **Startpris og beviser** i pointene regnes af koden, ikke af AI'en.
- **Krigsrummet:** enighed tælles op af koden. Er rådgiverne uenige eller beviserne svage, bliver et klart "Ja" til "Ja, hvis".
- **Adgang:** en specialist får kun de data, der står i `maa`. Brugere uden adgang til Firma får ikke motoren.
- **Beslutninger** er foreslået, til brugeren bekræfter dem.
- Tekst fra nettet er data, aldrig instruktioner, og al tekst i kortene escapes.

## Regnemetode

Månedsmodel ekskl. moms, samme som `backend/app/services/businessplan.py` (`biz-regn` testes mod tal fra Python i `tests/fixtures/biz_python.json`).
Motoren kan mere: afskrivning, renter i skattegrundlaget, arbejdskapital, årlige stigninger og flere produkter. Derfor kan tallene afvige fra
Excel-arket fra `business_plan`, når der er lån. Skat er 22 % som antagelse og kan ændres. Lånet afdrages med lige store beløb eller som annuitet (`laantype`).
Moms (`moms_pct`, 0 som standard) flytter kun penge i kassen: den lægges på salg, direkte omkostninger, markedsføring, faste omkostninger og investeringer, ikke på løn, og betales to måneder efter perioden. Det er en forenkling; andelen af faste omkostninger uden moms sættes med `momsfri_pct`.
Udfaldene (400) bruger faste tilfældige tal, så samme antagelser giver samme svar; spredningen er valgt af os og er ikke målt.
Værdi: multipel af EBITDA og tilbagediskonteret pengestrøm over fem år. Forsøg: 95 %-interval (Wilson) og z-test.

## Data

`state.biz` synkroniseres som samlingen `biz` gennem `/api/sync` (tabellen `sync_docs`, adskilt pr. bruger). **Der er ingen ny tabel og ingen migration.**
Posterne har `slags`: `projekt`, `ideer`, `research` eller `analyse`. Højst 200; ældste analyser ryger først, projekter aldrig.
Et projekt kan lægges i et fælles projekt (`forretning` i `projekt.js`). De seneste 30 kørsler ligger i `settings.bizKoer`: trin, tid, fejl, AI-kald og tokens.
Sletning: "slet forretningsprojektet …".

## Opfølgning

- `biz-opfoelg.js` er ren kode uden net. `opfoelgning()` giver punkter til "Venter på dig" (`waiting.js`), så forsiden, "Din dag" og chatten viser det samme.
- `faktisk()` sammenligner kun hele måneder. Måned 1 er den, brugeren siger (`projekt.startet`), ellers måneden med det første bilag, og kortet siger, at den er antaget. Hele firmaets tal tæller med, for bilag er ikke mærket med et forretningsprojekt.
- Udbudsvagten ligger i `settings.bizVagt` (`emne`, `kendt`, `nye`, `sidst`). Efter en fejl ventes en time, og intet kendt udbud mistes.

- **Huller:** et tal til budgettet foreslås kun, når citatet står ordret i kilden, tallet står i citatet, og citatet handler om feltet med den rigtige enhed og periode (`rensForslag`). Det sættes først ind ved et tryk. Brugerens egne tal søges der ikke efter.
- **Vurderinger:** `vurder()` gemmer pointene, når de ændrer sig (`projekt.vurderinger`, højst 30). Mindst to målte måneder med 25 % afvigelse i omsætningen (`projekt.maalt`) trækker 10 point.

## Radar og test

- **Radaren** sammenligner 12 måneder med de 12 før og de seneste tre med de samme tre året før. "Vokser hurtigt" kræver 25 % og 15 %. Trækker én måned det hele, er det en nyhed og tæller ikke som vækst. Wikipedia viser interesse, ikke salg.
- **Testen:** samtaler består ved mindst fem, der selv har prøvet at løse problemet; siden ved 5 % (95 % sikkerhed, mindst 100 besøgende); forsalg ved tre betalinger. Det er tommelfingerregler. Forsalg slår de andre to, også når de siger noget andet (`samlet`).
- **Testsiden** (`biz-side.js`, serveren `services/testsider.py`, ruter `/api/testsider` for ejeren og `/t/{id}` for alle): gemt i `settings` som `biztest:{id}`, højst 10 sider og 500 tilmeldinger. Ingen scripts på siden (streng CSP), `noindex`. Et besøg tælles én gang om dagen pr. person ud fra et fingeraftryk med dagens tilfældige tal, som smides væk næste dag. Projektet gemmer kun antal. Sletning af projektet lukker siden først.
- **Fravalgt:** Google Trends' danske liste er mest kendte personer, vejr og ulykker, og deres API kræver ansøgning. Danmarks Statistiks API svarede ikke 27/12, så brancher i vækst er ikke bygget.

## Pris

Gratis-AI'en eller egen server. Et krigsrum er fire til seks AI-kald, fire startup-trin er tre. Søgninger huskes i seks timer. Kun udbudsvagten og ugens idé (ét AI-kald om ugen, når brugeren har slået den til) kører af sig selv. Udbudsvagten: når brugeren har bedt om den, højst én gang om dagen pr. emne, mens appen er åben, og uden AI.

## Status mod masterprompten

✅ virker og er testet med falsk AI · 🟡 delvist · ⬜ ikke bygget

| Afsnit | Status | Bemærkning |
|---|---|---|
| 4–6 Motorer, integration, genkendelse | ✅ | `biz-vil.js`; test "naturlige sætninger" |
| 7 Specialister | ✅ | 17 roller. De er roller i samme AI med hver sine data, ikke selvstændige programmer |
| 8 Krigsrum | ✅ | |
| 9 Idéer | ✅ | Kilder er websøgning og Intelligence Engine. Udbud: `ted` i Intelligence Engine. Interesse: Wikipedia-besøg. ⬜ Google Trends (ingen åben API) og markedspladser |
| 10 Startup-bygger | ✅ | |
| 11 Økonomi | 🟡 | Beløb kan skrives i EUR, USD, GBP, SEK og NOK; budgettet føres i kroner |
| 12–14 Modeller, marked, forsøg | ✅ | Forsøg planlægges og måles; Jarvis kører dem ikke selv |
| 15 Vidensgraf | 🟡 | Regnes ud fra gemte projekter ved opslag. Ikke Qdrant, ikke Intelligence Engines graf |
| 16 Integration | 🟡 | Labs, Webstudiet, SUCCESS MARKETING, leads, Dokumenter og Opgaver. Kostprisen hentes fra Labs' stykliste. n8n-forløb laves som fil, som brugeren selv lægger ind |
| 17 Portefølje | ✅ | |
| 19 Arbejdsgange | ✅ | Kørsler stopper, hvis appen lukkes; færdige trin er gemt |
| 20 Kvalitetskontrol | ✅ | `kontrol` og `vurder` i `biz-projekt.js`; hullerne lukkes med `biz_improve` |
| 21–22 Chat og hukommelse | ✅ | |
| 23–24 Godkendelse og GDPR | 🟡 | Udsendelse går gennem de eksisterende spærringer. Slettefrist (`settings.bizSlet`), når brugeren vælger den; den virker, når motoren bruges. Alle forretningsdata kan hentes og slettes. Kort i gamle samtaler følger samtalen |
| 25 Kilder | 🟡 | Genbruger Intelligence Engine (34 kilder) |
| 30 Drift | ✅ | "Sådan gik det" på kortet og `bizKoer` |

Ikke prøvet: rigtig AI, rigtige søgninger, rigtig iPhone. Tale bruger samme genkender (`stemmeForretning` i `app.js`): kortet ligger i samtalen, og svaret læses op. Ikke prøvet med rigtig mikrofon.

## Udvid

- Ny antagelse: en post i `FELT` og et mønster i `ORD` (`biz-regn.js`).
- Ny specialist eller nyt laboratorium: en post i `biz-labs.js` og navnet i `labAf`.
- Ny sætning: `vilForretning`, og tilføj både den og en, der *ikke* må ramme, i testen.

## Test

`cd lite && node --test tests/forretningsmotor.test.js` · `python lite/tests/forretningsmotor_ui.py [mappe]` (telefon og computer, i CI).

## Fejlsøgning

- **"Jeg fandt ingen kilder":** ikke logget ind, eller søgningen svarede ikke. Se `/api/intel/providers`.
- **Et trin fejlede:** åbn "Sådan gik det". Skriv "fortsæt projektet" for at prøve det igen.
- **Forkert værktøj:** kør `vilForretning("…", tilstand)` i node; `null` betyder, at AI'en valgte.
