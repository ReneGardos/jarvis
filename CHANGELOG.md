# Changelog

## 5.0 – Chat-first: Jarvis gør det selv

Du skal ikke længere udfylde felter. Du skriver eller siger, hvad der skal ske, og Jarvis gør det.

- **Autopilot (mønster fra PersonalClaw/OwnPilot):** Handlinger i chatten udføres selv, fx opret kunde, opgave, fakturakladde, fast aftale, fordel besøg eller rutine. Alt der udføres lokalt kan fortrydes med **Fortryd** på kortet. Mail, fakturaer der sendes ud, n8n og styring af Mac'en kræver stadig dit ja. Jarvis finder selv manglende oplysninger i hukommelsen og firmaets data og spørger højst om én ting. Slå fra under Indstillinger → "Autopilot".
- **Hukommelse efter Mem0-algoritmen:** Efter hver samtale sammenligner Jarvis nye fakta med det, den allerede ved, og vælger tilføj, opdatér eller glem. Ingen dubletter, og en ny pris erstatter den gamle. Dine egne minder slettes aldrig automatisk.
- **Proaktiv motor (mønster fra MIRA/Sentient):** Hvert 15. minut, ved opstart og når appen åbnes, kigger Jarvis selv efter:
  - besøg de næste 3 dage uden medarbejder → fordeler dem
  - udførte besøg fra sidste måned der ikke er faktureret → laver kladder
  - fakturaer over forfald → skriver en venlig rykker, du godkender
  - kladder der ikke er sendt, overskredne opgaver, konflikter i ugeplanen, ruten for i morgen
  - faste aftaler → lægger besøg ind 4 uger frem
  Det samles i samtalen "🛰️ Jarvis holder øje", og samme sag meldes kun én gang. Notifikation, når appen er i baggrunden (hvis tilladt).
- **Dokumenter i chatten (JavaScript-port af microsoft/markitdown):** Vedhæft (📎) eller træk Word, Excel, PowerPoint, PDF, CSV, HTML eller JSON ind i chatten. Det laves om til tekst og tabeller på telefonen, uden upload, og Jarvis kan så handle på det.
- **Agent-løkke (mønster fra PersonalClaw/Dash):** Når Jarvis har læst noget, fx en hjemmeside, kalenderen, mailen, firmaets overblik eller boligdata, arbejder den selv videre med resultatet. Den kan svare, eller tage næste skridt, højst 2 runder pr. besked. Svarer AI'en bare "OK", forsvinder runden igen.
- **Videngraf (mønster fra MIRA):** Kunder, medarbejdere, faste aftaler, besøg, fakturaer og minder er koblet sammen. Nævner du "Hansen", ved Jarvis med det samme kontaktinfo, aftale, timepris, kommende besøg, ubetalte fakturaer og hvad den husker om Hansen. Så den behøver ikke spørge. Fakturanumre slås også op.
- **Kalender i chatten (mønster fra Dash):** "Hvad har jeg i morgen?" og "Book møde med Hansen torsdag kl. 10" virker via serverens kalender (CalDAV: iCloud/Google). Nye aftaler lægges selv ind på autopilot.
- **Læs en hjemmeside:** Giv Jarvis et link, så læser den siden eller PDF'en og bruger indholdet (nyt endpoint `POST /api/web/read`, SSRF-sikret).
- **Serveren holder også øje, når appen er lukket:** Cron-hjerteslaget sender push om de samme sager som appens motor (besøg uden medarbejder, ufakturerede besøg, fakturaer over forfald, ruten for i morgen), én gang pr. sag. Serveren ændrer aldrig dine data. Appen gør arbejdet, når du åbner den. Kræver CRON_SECRET (+ JARVIS_API_URL for hvert 15. min).
- Tests: 11 nye i appen + `backend/tests/test_watch.py`. App v78.

## 4.4 – Agent-virksomhed, regninger, e-Boks og SMS (app v77)

- **Agent-HQ (Mere → Virksomhed):** en kommandocentral for hele agent-firmaet.
  - 21 poster: direktør, forretningsudvikler, salg, marketing, PR, kundeservice, bogholder, økonomichef, driftsleder, indkøb, projektleder, kvalitet, HR, løn, jura, IT, web, data, research, ejendomme og personlig sekretær. Ansæt alle med ét tryk eller én ad gangen. Der kan ansættes flere af samme slags (fx "Sælger Nord") – op til 500 agenter.
  - Live status pr. agent, nøgletal (arbejder nu, venter på dig, opgaver i dag, forbrug), "Venter på dig" med Godkend/Afvis, "Opdaget af Jarvis" og en løbende aktivitetsstrøm. Organisationsdiagrammet (træk og slip) ligger under fanen Organisation.
- **Proaktive agenter:** Jarvis læser appens data (fakturaer, besøg, opgaver, regninger, kunder, medarbejdere) og finder ting, der kræver handling: fakturaer over forfald, gamle kladder, udført arbejde der ikke er faktureret, besøg uden medarbejder, opgaver over tid, regninger der forfalder, kunder uden e-mail, medarbejdere uden timeløn og ingen nye kunder i 30 dage. Den rigtige afdeling vågner selv og tager fat. Direktøren ser kun det alvorlige. Hver agent vækkes højst hver 6. time, og samme signal tages først op igen efter 3 dage. Budgetter respekteres. Det kører i serverens hjerteslag, eller med "⚡ Kør runde".
- **Autonomi pr. agent:** Foreslår (du godkender alt), Assisteret (standard: interne ting sker selv, mails/SMS kræver dit ja) og Autonom (sender selv mails og SMS, men kun til kendte kontakter – dine kunder, medarbejdere og dem du selv tilføjer – og højst 20 om dagen). Betalinger, køb, sletning og sikkerhed kræver altid dit ja.
- **Regninger (Mere → Virksomhed):** indsæt en regning, så finder Jarvis kreditor, beløb, FI-kode og forfald. Du får overblik over forfaldne og kommende regninger og kan kopiere betalingen til bankappen. Agenterne kan selv lægge regninger ind fra mail og e-Boks. **Jarvis betaler aldrig selv.** Danske banker kræver MitID ved hver betaling.
- **e-Boks:** e-Boks har ikke et åbent API. Jarvis til Mac læser i stedet e-Boks-mappen, som holdes opdateret af [Postboks](https://github.com/olegam/Postboks) eller [Net-Eboks](https://github.com/dk/Net-Eboks) (PDF-tekst læses med macOS' PDFKit).
- **SMS/iMessage via Mac'en:** læs og send beskeder gennem Beskeder (`./install.sh --messages`, kræver Fuld diskadgang). Hver SMS bekræftes på Mac'en, undtagen til numre i `sms_auto_contacts`.
- **Alle funktioner i chatten:** opgaver (vis, udfør, slet), hukommelse (vis, glem), svarforslag i din stil, møder, genveje, kodeværkstedet, udseende, GitHub-spejder, backup, Mine sider, agent-firmaet (status, ansæt, giv opgave, autonomi), godkendelser, rutiner, agent-opgaver, læs mail, regninger, e-Boks og SMS. Private ting (regninger, SMS, mail, agent-firmaet) kan kun bruges af ejeren.
- **Server:** 11 nye grundagenter, som ikke indgår i chattens fordeling, så den ikke bruger flere tokens. Nye værktøjer: `company_status`, `signals_list`, `business_overview`, `bills_list`, `bill_add`, `sms_read`, `sms_send` og `eboks_list`. Nye endpoints: `/api/company` (katalog, ansæt, overblik, indstillinger, kør runde, kør næste). Migration 0013 (afdeling, autonomi, proaktiv). Hjerteslaget kører op til 3 agent-opgaver ad gangen.
- Mønstre fra GitHub: paperclip (organisation, budgetter, bestyrelse), agencycli (agenter vågner selv, når køen er tom) og SynthOrg (autonomi-spektrum).
- Tests: 194 app, 8 nye backend-tests (+1 Postgres-test i CI) og 4 nye Mac-tests. Browsertest af Agent-HQ og Regninger på mobil og computer.
## 4.3 – Apps: byg, udgiv og ret rigtige apps (app v75)

- **Byg en rigtig app:** Beskriv den (på Apps-siden eller i chatten: "byg en booking-app til vinduespudsning"). Jarvis skriver alle filer, opretter et nyt repo på din GitHub (emne `jarvis-app`) og udgiver det – på Vercel hvis der er en Vercel-nøgle (privat repo, også React/Next.js), ellers på GitHub Pages (offentligt repo, statisk).
- **Ret og forbedr:** "Gør knapperne guld og tilføj en kontaktformular" → Jarvis læser repoets kode, ændrer kun de nødvendige filer i ét commit, og ændringen går live af sig selv.
- **Fortryd:** genskaber forrige version som et nyt commit (historikken bevares).
- **Eksisterende repos:** Tilføj fx din hjemmeside, så Jarvis også kan rette i den.
- **Kodeværksted → "Udgiv på GitHub":** projektet lægges i et repo og udgives uden AI.
- **Sikkerhed:** kun ejeren; kun egne repos med emnet `jarvis-app`; ingen skrivning til `.git` eller `.github/workflows`; størrelsesgrænser; alle handlinger i audit-loggen. I chatten kræver byg/ret et tryk på Udfør.
- **Server:** `/api/apps` (liste, opret, status, ret, fortryd, tilføj); funktionens tidsgrænse hævet til 300 s, så AI'en kan nå at skrive hele appen.

## 4.2 – Ny chat (app v74)

**Færre fejl**
- **Serveren skifter selv model**, når en model er travl eller har brugt sin minutkvote (429/413) – før gav det fejl, fordi chatten kun havde én model at falde tilbage på.
- **Tænkende model styres:** gpt-oss får et fast tænkeniveau, så tankerne ikke spiser hele svaret (afkortede eller tomme svar).
- **Prøver automatisk igen** ved netværksfejl og travl server, før du ser en fejl. Fejl vises som et kort med **Prøv igen** – og fejlbeskeder sendes ikke længere med i samtalen til AI'en.
- **Stop-knappen** beholder det, der allerede er skrevet (før blev det til en fejlbesked).
- **Hukommelse og læring kører i baggrunden** og blokerer ikke længere næste besked eller send-knappen (send kunne før blive til "stop").

**Nyt look og mere avanceret**
- Svar i fuld bredde med afsender, model og tid; rolige brugerbobler; skrivefelt som ét kort med værktøjslinje.
- **Tankegang** vises live og kan foldes ud. **Fortsæt** når et svar er afkortet eller stoppet.
- **Tænk grundigt**-knap (dybere svar) og **Søg**-knap (svar med kilder) direkte i skrivefeltet.
- **Vedhæft filer** (tekst, CSV, kode m.m.) og billeder – også med træk og slip eller indsæt.
- Kodeblokke med farver, sprog og **Kopiér**; rigtige tabeller, citater og opgavelister; klikbare kilder.
- Følger kun med ned, når du er i bunden (så du kan læse i ro), og en knap bringer dig tilbage.

## 4.1 – Rengøringsfirma, agent-team, GitHub-funktioner og menu du selv indretter

- **Rengøring (Firma):**
  - Nye faner: Ugeplan, Faste aftaler, Løn & DB.
  - Faste aftaler (hver uge, hver 14. dag eller hver måned, timepris eller fast månedspris, nøgle- og adgangsnoter) lægger selv besøgene ind uden dubletter.
  - Ugeplanen viser besøg pr. medarbejder og advarer om over 8 timer på en dag, over 37 timer på en uge, overlap og besøg uden medarbejder. Den kan fordele besøg automatisk.
  - Dagens rute med Google Maps.
  - Start/stop-tidsregistrering på besøg (faktiske timer).
  - Løn (timer × timeløn + 12,5 % feriepenge) og dækningsbidrag pr. kunde med advarsel under 30 %.
  - Fakturér hele måneden med ét tryk. Faste aftaler bliver én månedslinje.
  - Det hele kan også bruges fra chatten.
- **Agent-team (mønster fra paperclip):** Agenter → Team.
  - Roller, mål og leder. Træk et kort over på et andet for at ændre leder.
  - Månedsbudget, der stopper agenten, når det er brugt.
  - Fast tjek-ind via rutiner og skabeloner (Direktør, Boligjæger, Rengøringsplanlægger, Bogholder, Marketing, Researcher).
  - Lederen kan uddelegere med `team_delegate`, og serveren kører de uddelegerede opgaver.
- **Smartere agenter:** De laver en plan før de går i gang, og planen vises som missionsliste (mønster fra AFlow). De husker også, hvordan lignende opgaver blev løst, og bruger det næste gang (mønster fra agent-zero).
- **n8n:** Rutiner → n8n-workflows. Webhooks gemmes krypteret og vises forkortet. Workflows kan startes fra chatten eller af agenter efter godkendelse.
- **browser-use på Mac'en:** `browser_task` lader en AI klare en opgave i en separat browser med lokal model. Den er slået fra som standard (`mac/install.sh --browser`), spørger altid på Mac'en og afviser køb og adgangskoder.
- **Rettet: "Rate limit reached …" fra Groq.**
  - Hver gratis Groq-model har sit eget loft på 8.000 tokens i minuttet. Chatten skifter nu automatisk mellem GPT-OSS 120B, Qwen 3.8 27B og GPT-OSS 20B og husker, hvilke modeller der lige har travlt.
  - Er alle travle, venter den op til 8 sekunder og prøver igen. Ellers vises en kort dansk besked med ventetid i stedet for den rå fejl.
  - Gemini kan sættes ind som gratis reserve (`GEMINI_KEY` på Vercel).
  - Serverens agenter skifter også model ved 429.
  - Værktøjsteksten sendes nu kun med for de emner, samtalen handler om. Det sparer op til ca. 840 tokens pr. besked.
- **Menuen "Mere" og bundlinjen:** Tryk "Tilpas menu". Træk værktøjer rundt og mellem kategorier, skjul og gendan dem, og lav egne genveje (spørg Jarvis, åbn et link eller en af dine sider). Vælg selv de 3 knapper i bundlinjen. Indretningen huskes.

## 4.0 – Levende Jarvis (5. december 2026, app v68)

- **Siden kommer op, mens du skriver:** Bed Jarvis i chatten om en side, et overblik, en plan eller et dashboard. Siden bygger sig op blok for blok i **Studio**, mens svaret streamer: ved siden af chatten på computer og iPad, som et panel der glider op på telefonen. Samme titel opdaterer siden.
- **Blokke:** nøgletal (tæller op), tabeller, søjle- og linjegrafer (animerede SVG), tjeklister med fremdrift, tidslinjer, fremdriftsbjælker, links og fremhævede bokse. AI'en beskriver kun data; appen tegner det hele, så der aldrig kommer HTML eller script ind udefra.
- **Træk og slip:** Træk blokke rundt med fingeren eller musen, skift mellem halv og fuld bredde, redigér og slet. Slip en CSV-fil på en side, så bliver den til en tabel og en graf. Slip billeder eller tekstfiler i chatten for at vedhæfte dem.
- **Bed Jarvis ændre siden** direkte fra Studio, fx "tilføj en graf over omsætning". Siden kan fastgøres til forsiden.
- **Jarvis' puls:** én fælles tilstand (klar, tænker, skriver, lytter, taler, arbejder, venter på dig), som hele appen følger.
- **Levende kerne:** Impulser løber gennem netværket, mens Jarvis tænker og skriver. Kernen bølger med stemmen, agenter lyser op som knuder, og succes, fejl og nye sider sender en chokbølge ud. Træk for at dreje den, og hold fingeren på den for at tale. Kernen sidder nu også i stemmekuglen.
- **Nexus-tema (standard):** levende perspektiv-gitter, glaspaneler med lysende kanter og en statuslinje med ur, agenter og forbindelse. Precision (det rolige tema) og Gold (Success Cleaning) kan vælges under Indstillinger → Udseende.
- **Bevægelse:** glidende sideskift, og kort der toner ind. Under Udseende kan du vælge Rolig, Standard eller Fuld bevægelse. "Reducer bevægelse" i iOS respekteres altid.
- Rettet: automatiske handlinger i chatten kunne hænge på "Henter…", hvis AI'en lavede efterarbejde (forslag eller hukommelse), da svaret blev vist.
- 12 nye tests (161 app-tests i alt) og en browsertest af live-bygning og træk og slip på mobil og computer.

## 3.9 – Tegning i chatten og boliganalyse

- **Ny planmotor:** Bed Jarvis om en plantegning, så vises den direkte i chatten. AI'en beskriver kun rummene. Motoren laver selv planløsningen med lukkede ydervægge, en gang, døre med slagbuer, vinduer (ca. 10 % glas i beboelsesrum), terrassedøre, kædemål, m² pr. rum og møbler. Tryk på tegningen for fuld skærm. Hent den som SVG eller DXF, eller åbn den i Tegning med 3D, facader og IFC.
- **Tegning:** Ny rumliste, hvor du kan rette navn, type og m², tilføje og slette rum, trække rummene i ny rækkefølge og sætte husets bredde, dybde og tag. "Ret med ord" ændrer rumlisten, og planen tegnes om.
- **Bolig & marked (ny side + chat):**
  - Find områder med gode købscases. Kommunerne rangeres efter pris i forhold til regionen, prisudvikling, salgstid, afslag og omsætning. Data kommer fra Finans Danmarks Boligmarkedsstatistik via Danmarks Statistiks åbne API.
  - Analysér en adresse: lokalplan og kommuneplanramme fra Plandata.dk, bebyggelsesprocent, etager og højde, og hvor mange m² der må bygges til. Uden lokalplan bruges BR18's standardregler. Markedet i kommunen vises også.
  - Indsæt en boligannonce, så udfylder Jarvis felterne. Indsæt en liste over solgte boliger, så beregnes naboernes kr/m².
  - Købscase (køb → tilbygning/renovering → salg): tinglysning 2026, lån, renter, ejerudgifter, salgsomkostninger, fortjeneste, afkast, break-even, følsomhed, om tilbygningen betaler sig, og en note om skat.
- Boliga og Boligsiden blokerer automatisk adgang, så Jarvis henter ikke derfra. Du får i stedet links til solgte og til salg i postnummeret.

## 3.8 – Som de store AI-assistenter

- **Rigtig websøgning med kilder:** Research-tilstanden og chatten bruger nu serverens websøgning (Groq Compound) med links til kilderne, i stedet for kun Wikipedia. Jarvis kan også selv søge, når svaret kræver aktuelle oplysninger (`web_search`). Wikipedia bruges som reserve. Nyt endpoint: `GET /api/search`.
- **Forslag til næste spørgsmål:** Efter hvert svar viser Jarvis tre forslag som knapper.
- **Redigér din besked:** Ret din sidste besked og send den igen.
- **Åbn som dokument:** Gør et svar til en side, du kan redigere. Markér tekst og bed Jarvis omskrive netop den del (fx "kortere" eller "mere professionelt").
- **Midlertidig chat:** Gemmes ikke, synkroniseres ikke, og Jarvis husker intet fra den.

## Jarvis 3.7 (5. december 2026, app v65)

- **Fakturaer som PDF** (egen PDF-generator, virker offline, korrekte æøå): pæn faktura med firmaoplysninger,
  linjer, moms, betalingsfrist og bankoplysninger. Hent fra Firma-siden (⬇) eller send (✉).
- **Send faktura fra chatten:** “send faktura 1003 til kunden” bygger PDF'en, finder kundens e-mail (eller spørger),
  beder om bekræftelse, sender den fra din egen mailkonto og markerer fakturaen som sendt.
- **Firmaoplysninger via chatten:** “mit CVR er …, bank reg. … konto …, betalingsfrist 14 dage”.
- **Server:** vedhæftninger på mail (PDF/billeder/tekst, maks. 8 MB, typer og filnavne kontrolleres).
- **Drift:** adgangskode-nulstillingen på serveren er slået fra, og server-agenterne har fået AI-nøgle.

## Jarvis 3.6 (5. december 2026, app v64)

- **Firma fra chatten:** “opret kunden Lone Jensen, tlf …”, “faktura til Byg ApS: 12 timer á 450 kr.”, “fakturér de
  udførte opgaver for Byg ApS á 400 kr.”, “faktura 1003 er betalt”, “hvem skylder mig penge?”. Moms regnes,
  fakturanumre kan ikke gå igen, ukendte kunder oprettes, og kunder findes selvom navnet staves lidt anderledes.
  Firma-siden har fået et felt øverst, hvor du bare skriver til Jarvis.
- **Tegning fra chatten:** “tegn et hus på 10×8 m med stue, køkken, 2 værelser og bad” laver tegningen og viser
  mål, bebygget areal og tagflade – med knap til at åbne den.

## Jarvis 3.5 (5. december 2026, app v63)

- **Jarvis spørger – du udfylder ikke:** trykker du på en beregner under Mere (trappe, dagslys, ventilation,
  materialer, CO₂, U-værdi, tag, rengøringstilbud, tjekliste, adresse, vejr), starter en samtale, hvor Jarvis spørger
  om det, den mangler – ét spørgsmål ad gangen – og regner så eksakt. Formularerne findes stadig i chattens +-menu.
- **Alle assistenter kan nu regne** (ikke kun Bygningskonstruktør) og gætter aldrig mål eller priser.
- **Nye AI-værktøjer:** U-værdi ud fra materialenavne med BR18-krav, sadeltag, rengøringstilbud, tjekliste,
  adresseopslag, vejr på et sted, og SEO-tjek af en hjemmeside direkte i chatten.

## Jarvis 3.4 (5. december 2026, app v61)

- **Styr alt fra chatten:** skriv fx “send mig et overblik hver hverdag kl. 7”, “tjek min mail”, “lav en agent der
  skriver tilbud”, “åbn Spotify på min Mac” eller “læg et kort på forsiden med mine tilbudsopgaver”. Jarvis laver
  handlingen som et kort i chatten. Læsning (mail, Mac-skærm) sker automatisk; alt der ændrer eller sender, kræver tryk
  på Udfør – mail kræver også bekræftelse.
- **Egne kort på forsiden:** note, tjekliste, links, live opgavefilter og nøgletal – lavet fra chatten, kan fjernes.
- **Mine sider:** Jarvis kan lave hele sider (markdown, sikkert vist), som kan redigeres eller opdateres via chatten.
- **Redigerbar forside:** træk og slip kort (mus og finger), skift bredde (S/M/L), fold sammen/ud, tag af og
  tilføj igen, nye kort direkte fra menuen ▦ i topbjælken. **Symmetrisk** gitter eller **fri placering** hvor du vil
  (med 8 px-net og bredde i hjørnet) – "Symmetrisk" rydder op igen. Egen opsætning for **mobil, iPad og computer**,
  og du kan redigere de andre skærme med forhåndsvisning.
- **Mobil:** ingen zoom ved indtastning på iPhone, docken skjules når tastaturet er oppe, søgefelt og
  stryg-ned-for-at-lukke i Mere, større knapper, vandret rulning af genveje og brede tabeller.

## Jarvis 3.3 (4. december 2026, app v60, migration 0011)

- **Mail:** forbind Gmail, iCloud, one.com, Simply eller anden udbyder med en app-adgangskode (krypteret, testes før
  den gemmes). Læs indbakken, søg, og tryk "Svar med Jarvis" for tre svarforslag i din stil; "Send svar" sender som
  rigtigt svar i tråden efter bekræftelse. Personal Agent kan læse mail og foreslå afsendelse – altid med godkendelse.
- **Home Assistant** via Jarvis til Mac: se status (uden godkendelse) og styr lys/varme/stik (med godkendelse).

## Jarvis 3.2 (4. december 2026, app v59, migration 0010)

- **Computerstyring:** par en computer med en kode på 8 tegn; computeren får sin egen nøgle. Handlinger har
  risikoniveauer, agenter skal have godkendelse til at skrive, taste og køre kommandoer, og alt logges.
- **Jarvis til Mac (`mac/`):** se skærmen (app, vinduer, tekst via Apples Vision, skærmbillede), åbne apps og sider,
  lyd og musik, filer i tilladte mapper, udklipsholder, indtastning, tastegenveje, Genveje-appen, billeder via
  ComfyUI, terminal (slået fra som standard, kræver også "Tillad" på Mac'en), "Hey Jarvis" offline.
- **Computer Agent** på serveren og **Computer**-siden i appen.
- **Neural kerne** på forsiden med statusringe (opgaver, agent-trin, Mac online).
- **docs/INTEGRATIONS.md:** hvilke open source-projekter der bruges, og hvorfor/hvorfor ikke.

## Jarvis 3.1 (4. december 2026, app v58, migration 0009)

- **Egne agenter:** en indbygget agent + faste instruktioner + model-tilstand (fx "Tilbudsskriver").
- **Tilstande:** Billigst / Balanceret / Mest kapabel – vælges i Agenter eller pr. agent.
- **Styring undervejs:** send en ny instruks til en kørende opgave; agenten får den før næste trin.
- **Rutiner:** agent-opgaver efter tidsplan, overvågning af websider (ignorerer klokkeslæt/datoer), GitHub-spejder.
- **Svar-assistent:** del eller indsæt en besked → tre svar i din stil; lærer af de svar du bruger. Åbner i Beskeder/Mail.
- **Mønstergenkendelse (lokalt):** foreslår overblik før du plejer at tjekke opgaver, automatiske svar på spørgsmål du stiller
  igen og igen, og ugentlige påmindelser for opgaver der går igen. Kan slås fra og slettes.
- **Forbedringer:** GitHub-spejderen viser aktive projekter der kan gøre Jarvis bedre, med licens og formål.
- **Mobil:** Android Del-menu (share_target) og app-genveje; iOS "Svar med Jarvis", låseskærms-widgets, `install.sh`
  der lægger Siri-data i appen (verificeret i CI, ikke på iPhone endnu).

## iOS-app + Atticus-funktioner (4. december 2026, app v57)

- **Atticus-niveau:** lynkommandoer uden AI med dansk tidsforståelse, egne og lærte genveje, stemmebekræftelse
  med nedtælling, møde-assistent (transskript, resumé, handlingspunkter; lyden gemmes ikke).
- **iOS-app (`ios/`, xtool):** Jarvis i en native app med talegenkendelse på enheden, dansk oplæsning, lokale
  påmindelser for opgaver med frist, hjemmeskærms-widget og jarvis://-links. Guide til Mac M1 i `ios/README.md`.
  Bygget og verificeret i CI (Xcode 16.4 + xtool). Ikke installeret på en rigtig iPhone endnu.
- **Kendt begrænsning:** xtool udtrækker ikke App Intents-metadata, så Siri-fraserne registreres ikke.
  Alternativ: Genveje-appen med jarvis://ask?q=…
- **Rettet:** opentelemetry-api 1.46.0 knækkede FastAPIs indbyggede telemetri; låst til 1.45.3.

## JARVIS 3.0 – trin 3–10 (4. december 2026)

- **App (udgivet):** Hjem/kommandocentral, Agenter i docken, Konto mod serveren, interaktiv CAD-plan-editor
  (snap, lag, fortryd, døre/vinduer, mål), glTF-eksport, iPad med desktop-layout, BR18-kontroldatoer.
- **Rettet:** 3D-visningen lækkede en WebGL-kontekst ved hver opdatering; hukommelsessøgning i skyen fandt næsten
  aldrig noget; MissingGreenlet ved læsning af minder efter commit; piper-tts kunne ikke installeres på Python 3.12.
- **Server (klar, ikke aktiv):** persistente agent-opgaver med QA og genoptagelse, agent-registret med grænser og
  rigtige metrikker, hukommelse med dubletter og godkendelse, /api/cron/tick til påmindelser og automationer.
- **Sikkerhed:** pyjwt, cryptography, python-multipart, pypdf, pillow, starlette, fastapi opgraderet; postcss-override;
  pip-audit, npm audit og gitleaks i CI – alle rene.

## JARVIS 3.0 – trin 1–2

Backup før arbejdet: grenen `backup/pre-jarvis-3.0`. Intet er merget til `main` endnu.

### Dokumentation
- `docs/AUDIT.md`, `docs/ROADMAP.md`, `docs/TECHNOLOGY-DECISIONS.md`, 3.0-afsnit i `docs/ARCHITECTURE.md`.

### Flere brugere (backend)
- Brugere, organisationer og roller (super_admin, org_admin, user, restricted); én assistent pr. bruger.
- Tenant-isolering i ORM-laget: alle forespørgsler på brugerdata filtreres automatisk; skrivninger til andres data,
  overdragelse af ejerskab og krydsreferencer til andres rækker afvises; uden bruger afvises forespørgslen (fail-closed).
- Rettet to reelle huller: dokumentsøgning returnerede alle brugeres tekststykker; `count()` uden tenant blev ikke afvist.
- Registrering (godkendelse som standard), e-mailbekræftelse, nulstilling af adgangskode, sletning af egen konto,
  admin-API, platformsendepunkter kun for super_admin, login uden e-mail-enumerering.
- Migration 0002: idempotent; eksisterende data tilskrives den første bruger.

### Cloud (Vercel + Neon)
- Serverless-tilstand: NullPool og pooler-sikre forbindelser; Neon-URL'er omsættes automatisk til asyncpg.
- Migrationer ved opstart med advisory lock, så samtidige instanser ikke kolliderer.
- Groq-modeller i modelregistret (slået fra indtil nøgle er sat).

### Test
- 76 backend-tests består i CI mod rigtig Postgres 16, herunder tenant-isolering over HTTP, migration af ny database,
  tre samtidige opstarter som separate processer og opgradering af en 1.0-database med data.

## JARVIS 2.0 – 4. december 2026

Backup af tilstanden før arbejdet: grenen `backup/pre-jarvis-2.0`. Arbejdet er lavet på `feat/jarvis2-security` og merget til `main`.

### Sikkerhed (API på Vercel – deployet til produktion)
- Origin-allowlist i stedet for CORS `*`: andre hjemmesider kan ikke længere bruge Groq-kvoten.
- Rate limiting pr. IP: chat 30/min og 600/døgn, tale 40/min og 1500/døgn.
- Klienten vælger model-niveau (`reasoning`, `fast`, `code`), aldrig et frit modelnavn; lofter på `max_tokens` og temperatur.
- Validering af roller, antal beskeder, tekstlængde, billeder og lydfiler; grænser tilpasset Vercels 4,5 MB pr. request.
- 15 tests (`tests/api.test.mjs`) kører de rigtige handlere mod en falsk Groq.

### JARVIS-manager (app)
- `lite/manager.js`: plan → model-niveau pr. agent → delegering → værktøjer i et agent-loop → politik og godkendelse (samme regler som backendens policy-motor, inkl. taint ved internetdata) → fejl sendes tilbage, så agenten retter sig → QA-agent med én reparationsrunde → ærligt slutsvar. Annullering og hårde grænser.
- 8 specialister: research, virksomhed, CAD/ingeniør, udvikler, billede, video, browser, generel.
- `lite/tools.js`: 29 rigtige værktøjer (CVR, DAWA, Wikipedia, vejr, kunder, vagter, fakturakladder, BR18-beregnere, CAD-projekter, kodeprojekter, SVG, storyboard). Serverkrævende værktøjer siger det ærligt.
- `lite/manager-ui.js`: live opgavekort med trin, agent, model-niveau, værktøjskald, Godkend/Afvis, kvalitetstjek og resultater. Brug "Jarvis Manager" eller `/auto` foran en opgave.

### CAD
- IFC4 omskrevet efter IFC4 ADD2 TC1: REAL med decimalpunktum, 2D-punkter i 2D-placeringer, `\X2\`-kodning af æ/ø/å, korrekte 128-bit GlobalId'er, Body-subkontekst. Før 69 regelbrud på demohuset, nu 0.
- Nyt: vinduer og døre i IFC som `IfcOpeningElement` + `IfcRelVoidsElement`, udfyldt af `IfcWindow`/`IfcDoor` via `IfcRelFillsElement`.
- DXF: æ/ø/å kodes `\U+XXXX` med `$DWGCODEPAGE`; dørslag som R12 `POLYLINE` (LWPOLYLINE findes ikke i R12).
- Validatorer i testsuiten: `lite/tests/step.js` (STEP/IFC4) og `lite/tests/dxfcheck.js` (DXF R12), plus en uafhængig test der regner hvert vindues placering til verdenskoordinater.

### Backend (fase 4 og 5)
- Isoleret browser (`backend/app/tools/browser.py`, Playwright): ny tom kontekst pr. opgave, kun https, alle forespørgsler mod interne adresser stoppes, udfylder aldrig adgangskoder eller kort, handlinger kræver altid godkendelse. Browser Agent og QA Agent.
- SSRF-tjek samlet i `backend/app/core/netsafe.py` (nu også IPv4-mappede IPv6-adresser og indlejret login).
- Rate limiting som ASGI-middleware (`backend/app/core/ratelimit.py`): login 10/min og 50/t pr. IP, chat 60/min, generelt 300/min.

### Rettede fejl
- CAD "Byg projekt" gemte i kodeværkstedets projektliste og ødelagde kodeværkstedet. Nu adskilt, med automatisk migrering af gamle data.
- Den automatiske vurdering under beregnerne gentog teksten (streamingen sender hele teksten, ikke enkelte tokens).
- Knappen "Byg projekt" i Værktøjer åbnede beregnersiden; den hedder nu "Alle beregnere".
- 3 TypeScript-fejl i frontendens hukommelsesside (fundet af den nye CI-typecheck).

### Test og CI
- `.github/workflows/tests.yml` kører ved hvert push: API (15), app (64), backend (52, inkl. browsertests i Chromium) og frontend (`tsc` + `next build`).
- Udgivelsen af appen til GitHub Pages kræver nu at alle app-tests består.
