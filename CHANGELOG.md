# Changelog

## App v496 – Jarvis husker dit login
- **Ikke længere login hver dag:** et login udløb altid efter 12 timer, også når Jarvis var i brug. Nu gælder det i 90 dage og fornys af sig selv, når appen åbnes (højst én gang i døgnet).
- **Stadig sikkert:** "Log ud", "Log ud overalt", ny adgangskode og en spærret konto stopper login med det samme. Et udløbet login kan ikke fornys, og et fjernsyn beholder sine 30 dage.
- **Rettet:** et sent svar på et gammelt login kan ikke længere logge et nyt ud.
- **Rettet:** sidemenuen på computer var væk, og menuen gav en fejl ved start, fordi en fletning (#471) kun kom halvt med. Fillisten havde også en dublet og manglede `sundhed-bevaegelse.js`, så nye versioner ikke kunne udgives.
- API: `POST /api/auth/renew`. `JWT_TTL_MINUTES` er nu 129600 som standard. Ingen migration.

## App v465 – Del en hjemmeside, app eller et spil med et link
- **Udgiv → "Lav linket":** siden ligger med det samme på Jarvis-serveren på `/s/navn/`, uden GitHub-nøgle. Kopiér, del eller scan QR-koden. Opdateres eller lukkes med ét tryk.
- **Lukket boks:** hvert svar har `Content-Security-Policy: sandbox` uden `allow-same-origin`, så koden på siden ikke kan nå Jarvis eller dit login. Derfor husker programmer ikke noget på linket; det gør de, når de udgives på GitHub.
- **Rettet:** projekter med pakker (fx 3D-spillet med `three`) virkede i Webstudiet, men ville være døde, når de blev udgivet. Nu får siden en import map.
- API: `/api/weblinks` (kun ejer) og offentlig `GET /s/{navn}/…`. Ingen migration.
## App v494 – Tegning: chat med Jarvis overalt, tag kun over bygninger og et 3D, der er til at læse
- **Chat med Jarvis på alle flader:** tryk på **Jarvis** øverst i Tegning (eller på chat-ikonet i linjen "Ret"). På iPad og computer står chatten ved siden af tegningen, på telefon under den, så du ser ændringen ske.
- **Skriv, som du taler:** flere ændringer i samme besked, spørgsmål om huset og opfølgninger som "gør det lidt større". Hver ændring kan fortrydes med ét tryk, og samtalen gemmes i projektet.
- **"Gør den bredere":** tryk på et vindue, en dør, en væg, et møbel eller taget, og skriv, hvad der skal ske med det. Chatten viser, hvad du har valgt.
- **Ret direkte i 3D:** tryk på taget og skift hældning og form. Tryk på en ydervæg og sæt vindue eller terrassedør i, dér hvor du trykkede. Vinduer og døre gøres bredere og smallere med − og +.
- **Tag kun, hvor der er bygning:** hus, carport og tilbygning får hver sit tag og gulv, også når en væg mangler eller står forskudt. Z- og vinkelhuse med brede fløje får ét samlet tag, hvor fladerne mødes rigtigt.
- **Nemmere at læse:** tages taget af, viser hvert rum navn og areal, og gavlene spærrer ikke længere for udsigten ind.
- **Mere som et fotografi:** nyt lys, hvor farverne holder i stærk sol, og skygger ikke bliver sorte.

## App v494 – Jobagenten tænker selv: undersøger, tilpasser CV, sender på det rigtige tidspunkt og følger op
- **Jarvis arbejder i trin for hvert job:** læser opslaget, finder krav, nøgleord, kontaktperson, frist og "løbende samtaler", læser virksomhedens egen side, skriver en personlig ansøgning og **et CV tilpasset netop det job** (samme fakta, ny vægtning).
- **Selvkontrol:** for kort/lang, mangler virksomhedens navn eller opslagets ord, floskler, pladsholdere – og tal eller årstal, der ikke står i dit CV. Jarvis retter selv; finder den på noget, sendes ansøgningen ikke automatisk.
- **Rigtige tidspunkter:** hverdagsmorgener (ikke helligdage), senest dagen før fristen, straks ved løbende samtaler, spredt ud. Sendes af serveren, også når appen er lukket. Ny boks *Planlagt* med Send nu og Stop.
- **Kør selv hver hverdagsmorgen** (valgfrit), **opfølgning** efter 7 hverdage uden svar, og **svar i indbakken** registreres (samtale, afslag, svar) med besked på telefonen.
- Under hver ansøgning: *Sådan tænkte jeg* (vinkel, det der matcher, det du ikke dækker, selvkontrol) og det tilpassede CV.
- **Prioriterer selv:** de opslag, der passer bedst på titel, sted, CV og niveau, læses først – før der bruges AI på dem.
- **Lærer af resultaterne:** hvad der gav samtaler (vinkel og styrker), bruges i de næste ansøgninger. Se *Hvad virker?* på siden eller spørg "hvad virker i mine ansøgninger".
- **Når en virksomhed svarer:** samtaleforberedelse (om virksomheden, sandsynlige spørgsmål med svar ud fra dit CV, svære spørgsmål, dine egne spørgsmål) og et svarudkast i din mail – sendes aldrig af sig selv. "Forbered mig til samtalen hos …" i chatten.
- **Løber søgningen tør,** foreslår Jarvis lignende stillinger ud fra dit CV – tilføj dem med ét tryk.
- **Mandagsstatus** på telefonen: sendt, samtaler, afslag, planlagt og det, der venter på dig.
- **Læs mit CV:** upload dit CV som PDF eller Word – Jarvis udfylder CV-tekst, kontaktoplysninger og kørekort og foreslår stillinger (CPR fjernes altid, og kun oplysninger, der står i filen, bruges).
- **Dine fakta til opslagskrav:** lønforventning, kørekort, startdato og referencer. Beder et opslag om dem, skrives de med, og ansøgningen kan sendes i stedet for at vente på dig.
- **Samtalen i kalenderen:** står dato og klokkeslæt i invitationen, lægger Jarvis samtalen i din kalender med forberedelsen.
- **Frist-påmindelser** på telefonen for ansøgninger, der venter på dig, dagen før og på dagen.
- **Aldrig to gange:** en ansøgning reserveres og gemmes, før mailen går. Ryger forbindelsen midt i, sendes den ikke igen – du får besked om at se i Sendt-mappen. Stop og Send nu afgøres af serveren.
- **Faktakontrol af alle påstande, ikke kun tal:** et særskilt AI-kald holder ansøgning og CV op mod dine egne oplysninger. Står noget ikke i dit CV, rettes det – ellers venter ansøgningen på dig. Kan kontrollen ikke gennemføres, sendes der ikke automatisk.
- **Kør selv arbejder hele dagen:** søger om morgenen og skriver derefter én ansøgning ad gangen op til dit antal. Dårlige match koster kun ét AI-kald og læses ikke igen de næste 30 dage.
- **Autosvar tælles ikke som svar:** "tak for din ansøgning, vi indkalder løbende til samtaler" vises som kvittering, ikke som en samtale.
- **Flere og friskere job:** Jarvis læser Jobindex' åbne feed med de nyeste opslag, før den søger på nettet – kun hvis portalens regler (robots.txt) tillader det.
- **Stedet tæller:** ligger jobbet uden for dine områder og rimelig pendlerafstand, springes det over. Sender du selv et link, gælder grænsen ikke.
- **Job med formular:** hent ansøgning og CV som PDF med ét tryk, og tryk *Jeg har sendt den*, så holder Jarvis øje med svar og søger den ikke igen.
## Firmatjek er en rigtig firmarapport · finder firmaet, overvåger det og ser anmeldelser · svindeltjek læser selve siden

- **Firmarapport med regnskaber (nyt):** Jarvis henter firmaets offentliggjorte årsrapporter fra Erhvervsstyrelsen (op til 5 år) og læser nøgletallene. Det er bruttofortjeneste eller omsætning, resultat, egenkapital, aktiver og ansatte.
  - Du får en graf over årene, soliditet og vækst, og et link til seneste årsrapport som PDF.
  - Faresignaler vises tydeligt: negativ egenkapital, underskud to år i træk, faldende egenkapital, lav soliditet og manglende nye regnskaber.
- **Min vurdering:** øverst skriver Jarvis en samlet vurdering som en revisor ud fra CVR, regnskaber, anmeldelser og omtale. Kan man trygt handle med dem, hvad laver de, styrker, svagheder og konkrete råd (fx betalingsvilkår). Regnskabet tæller også med i tillidsscoren.
- Kortet er delt op i afsnit (vurdering, tillid, økonomi, CVR-oplysninger, omdømme). Der er en knap til at lave hele rapporten som dokument.

- **Rettet: Firmatjek fandt ikke firmaet i CVR**, selvom nettet kendte det (René: "1-2-3 rent" → "ikke fundet i CVR"):
  - Fejler CVR-opslaget fra telefonen (kvote, netværk), spørger Jarvis i stedet via sin server.
  - Han prøver også "123 rent" og firmanavne med ApS/A/S fra søgeresultaterne.
  - Til sidst finder han firmaets egen hjemmeside og læser CVR-nummeret der.
  - Kortet siger, hvor CVR-nummeret blev fundet.
- **Anmeldelser:** Trustpilot- og anmeldelsesscore fra søgeresultaterne vises på kortet og tæller med i tillidsscoren. Firmaets hjemmeside vises med link.
- **Overvåg et firma (nyt):** tryk "Overvåg" på et firmatjek. Jarvis tjekker så CVR én gang i døgnet og siger til i chatten, hvis status (fx konkurs/ophørt), ejere, navn eller adresse ændrer sig. Du kan også sige "hvilke firmaer overvåger du?" eller "stop overvågning af …".
- **Svindeltjek læser selve siden:** er der et link i beskeden, henter Jarvis sidens tekst via serveren (uden at du klikker). Han ser selv, om siden beder om kortoplysninger, MitID eller et lille pakkegebyr, eller udgiver sig for at være et kendt firma på et forkert domæne.
- Svindeltjek slår også et CVR-nummer op via serveren, hvis opslaget fra telefonen fejler.
- Tests: flere i `tests/tjek-smart.test.js`. `tjek_smart_ui.py` har et nyt forløb, hvor CVR-opslaget fejler som på telefonen, plus overvågning og svindelside.
## App v495 – Beskeder man kan læse, og en ny side til opgaver
- **Notifikationer på dansk:** ingen koder, værktøjsnavne eller stjerner. Beskeden begynder med det vigtigste og siger, hvilken agent der venter på dig.
- **Én besked i stedet for to:** når en agent venter på dit ja, får du kun beskeden om det.
- **Tryk på beskeden** åbner den rigtige side, også når appen allerede er åben.
- **Opgaver:** det, der venter på dit ja, står øverst med Godkend og Afvis. Ny opgave har hurtige valg til frist og prioritet, og felterne overlapper ikke længere på telefonen.
- **Færre godkendelser:** agenterne gentager ikke længere deres svar på tavlen, hvor det i forvejen bliver lagt.

## App v495 – Tegning: vælg som i AutoCAD, og vægge der mødes rigtigt
- **Vælg, hvordan du vælger:** ramme, lasso, en streg hen over tingene eller et helt rum. Vælg også, hvad der må komme med: ydervægge, indervægge, døre, vinduer, møbler eller streger. Mens du trækker, kan du se, hvad der bliver valgt. Mod højre tager kun det, der er helt inde, mod venstre alt det, du rører.
- **Vælg så funktionen:** flyt, kopiér (også i række), drej, spejl, stræk, parallel, gør ens, eller saml vægge. Resultatet vises på planen, før du trykker Udfør. Målet kan trækkes, trykkes eller skrives.
- **Stræk:** træk en ramme om enden af huset, og gør det en meter længere. Vinduer og møbler uden for rammen bliver stående.
- **Vægge (Ret):** Saml to vægge finder selv ud af, om det er et hjørne, en T-samling eller én lang væg. Trim fjerner netop det stykke, du trykker på, også midt i en væg. Forlæng virker nu på vægge. Hjørner kan være skarpe, runde eller skårne. Del en væg, hvor du trykker.
- **Ret alle samlinger:** Jarvis finder huller, vægge der stikker forbi, åbne hjørner og vægge oven i hinanden, og retter dem på én gang.
- **Nye vægge samler sig selv:** en væg, der næsten når en anden, går selv det sidste stykke. Slås fra under Lag.
- **Computer:** træk på et tomt sted for at vælge, midterste museknap eller mellemrum flytter planen. Kommandoer: M, CO, RO, MI, ST, O, MATCH, J, BR, LA og F.

## App v494 – Health & Performance
- **Eget modul** øverst under Mere og i sidemenuen: overblik, mad, træning, krop og viden.
- **Mad:** kaloriebehov efter dagens træning og arbejde, ugeplan med opskrifter i gram, dagbog, stregkode, foto (skøn, du retter), egne opskrifter, budget og indkøbsliste.
- **Træning:** program efter mål, dage, tid, udstyr og skader, 59 øvelser med figur, live pas med pauseur, rekorder og forslag til næste vægt.
- **Krop:** vægt, mål, billeder (kun på enheden), søvn, restitution som skøn og dine egne sammenhænge.
- **Viden:** kosttilskud med evidens og kilder, tjek af overlap og doser, og forskning fra PubMed med vurdering af hvert studie. Kan holde øje hver dag og lave rapport hver uge.
- **I chatten:** "lav en kostplan", "jeg vejer 70 kg", "analyser min træning", "jeg har kun 30 minutter" virker uden AI.
- **Sikkerhed:** data krypteres på serveren, nye planer kræver dit ja, og modulet viser ingen tal ved spiseforstyrrelse, graviditet eller alder under 18.

## App v493 – Tegning: én møbelvælger, og plads på alle skærme
- **＋ og Møbler er nu det samme:** "Møbler" i værktøjerne åbnede en gammel, kort liste. Nu åbner den samme vælger som ＋: søgning, alle kategorier, "Indret hele huset", "Fyld et område", "Lav et rum" og dine egne komponenter.
- **Plads til listen:** på telefon er vælgeren et ark i næsten hele skærmens højde, og på tværs ligger den i siden. Før kunne man på en lille telefon slet ikke se møblerne.
- **Hurtigere:** kategorierne er knapper, man skubber til side, og det, du sidst brugte, ligger først.
- **Drej og Sæt flere:** drej møblet, før det sættes, og sæt flere af samme slags uden at åbne menuen igen.
- **Telefon på tværs:** ＋ lå oven på værktøjerne. Nu ligger den i hjørnet, og huset vises omtrent dobbelt så stort.
- **iPad:** 3D-billedet i hjørnet dækkede krydset på forslagene. Det gør det ikke mere.

## Tegning – møblerne lever med, når du ændrer huset
- **Flyt en væg, en dør eller et vindue:** møblerne følger med, mens du trækker. Sofaen bliver ved sin væg, stolene ved bordet, gardinet ved vinduet, og et skab fra væg til væg bliver længere eller kortere. Ét tryk på Fortryd tager det hele tilbage. Kan slås fra under Design → Indretning.
- **Er der ikke plads længere:** Jarvis skubber tingen langs væggen, vælger en mindre bredde eller prøver en anden opstilling, hvis han selv har møbleret rummet. Dine egne møbler fjerner han aldrig.
- **Flyt med ord:** "flyt sofaen hen til vinduet", "vend lænestolen mod sofaen", "ryk sengen 30 cm til højre", "byt plads på sofaen og reolen", "gør sofaen større". Sofabord og tæppe følger med sofaen.
- **⌖ Bedste plads:** Jarvis prøver tingen langs alle vægge og vælger det sted, der er bedst for rummet. Også med ord: "find en bedre plads til sofaen".
- **"Giv mere plads i stuen":** Jarvis tager det væk, der betyder mindst.
- **Rummets karakter ved den valgte ting:** du ser med det samme, om det blev bedre (▲) eller dårligere (▼), og hvad der er galt.

## Tegning – Jarvis tænker med i indretningen
- **Skriv, hvordan I vil bo:** "Et roligt hjem til to børn og en hund, mørkegrønt køkken, og vi elsker film". Tryk "✦ Byg mit hjem", så vælger Jarvis stil, farver og møbler til hele huset og fortæller, hvad han forstod.
- **Karakter til hvert rum (0-100):** ud fra lys, plads, opbevaring og om man kan komme frem. Tryk på et rum for at se, hvad der mangler.
- **✦ Gør rummet bedre / Gør hele huset bedre:** Jarvis prøver andre opstillinger og sætter det ind, der mangler. Dine egne møbler bliver stående.
- **⟲ Byt og forslag, mens du arbejder:** tryk på en ting i Plan eller 3D. Byt den til en anden udgave, eller sæt det ind, der passer til, med ét tryk.
- **♥ Til dig:** Jarvis husker, hvilke stilarter du vælger, og viser dem, der ligner. Det kan glemmes igen.
- **Med ord:** "hvad mangler der i stuen?", "gør soveværelset bedre", "indret et hyggeligt hjem til en familie med to børn".

## App v491 – Tegning: afstande til alting, låse der holder, og Jarvis går planen igennem
- **Afstand og lås** (Plan → Mål): tryk på to ting – væg, dør, vindue, møbel, skel eller udhus – og se afstanden. Skriv et nyt mål, så flytter Jarvis den, der er lettest at flytte. Vælg selv kant eller midte, og hvem der flytter sig.
- **Låse:** hold et mål fast, hold mindst så meget plads, hold to ting på linje, lige langt mellem flere, samme bredde – eller lad en ting blive stående. Flytter du den ene, følger den anden med. Kan det ikke lade sig gøre, sker der ikke noget, og Jarvis siger hvorfor.
- **Afstande ved alt, du vælger:** et felt og en lås ud for hver nabo. For døre og vinduer måles der til den rigtige vægflade i rummet, ikke til enden af ydervæggen.
- **Jarvis går planen igennem:** skæve vægge, smalle gange, døre der slår ind i noget, døre uden plads til karm, vinduer i forskellig højde eller næsten midt i. Se før og efter, fjern fluebenet ved det, du ikke vil have, og ret resten på én gang.
- **Med ord:** "hvor langt er der fra sofaen til væggen mod syd", "sæt vinduet i stuen 90 cm fra væggen mod øst", "hold mindst 80 cm mellem spisebordet og væggen mod nord", "fordel vinduerne i stuen jævnt", "gå planen igennem".

## App v490 – Stabschefen (JARVIS 4.0)
- **Lige nu:** ét bedste næste skridt med grunden, der passer til tiden før næste aftale. Skriv "jeg har 20 minutter". Start måler tiden, og næste gang ved Jarvis, hvor lang tid sådan en opgave tager. Om aftenen siger han, at det kan vente, når det kan det.
- **Går ugen ikke op, kommer løsningen med:** Jarvis finder det mindste, der skal flyttes, for at den gør, og du flytter det med ét tryk. Det mindst vigtige først, og kun til en dag med plads.
- **Familiens uge:** faste ting som fodbold og svømning. Skriv "Emma har fodbold hver tirsdag kl. 17-18, og jeg kører". Kører du, holder planen tiden fri og siger til, hvis en aftale rammer.
- **Med stemmen:** alt det, Stabschefen forstår i chatten, forstår han også, når du taler til ham.
- **Læs op:** få dagen eller planen læst højt. Skriv "læs min plan op" eller "giv mig en briefing".
- **Nye udgaver af dokumenter:** lægger du en ny udgave ind, viser Jarvis, hvad der er ændret, med beløb og datoer først. Skriv "hvad er ændret i lejekontrakten".
- **Luk dagen:** se, hvad du klarede, og giv resten en dag, hvor der er plads. Skriv "luk dagen".
- **Overblikket følger selv med:** uret på den opgave, du er i gang med, agenternes trin og det næste skridt opdateres, mens siden er åben. Agenternes svar kan læses direkte.
- **Køretid:** skriv under Regler, hvor du kører fra, så regner planen med den rigtige tid til dine aftaler.
- **Din bedste tid:** når nok opgaver er målt, lægges de lange dér, hvor du plejer at få dem lavet.
- **Samlede sager:** en ubetalt faktura, en ubesvaret mail og et møde med samme kunde står sammen, og "Løs det samlet" giver ét udkast.
- **Går ugen op?** Jarvis holder arbejdet med frist op mod den ledige tid i to uger og siger til, før det brænder på.
- **Pengene fremad:** saldoen dag for dag i 60 dage og det laveste punkt. "Har jeg råd til 5.000 kr den 15/1?" Fra banken eller en saldo, du selv skriver.
- **Du venter på:** skriv "jeg venter på svar fra Anna om prisen inden fredag". Jarvis holder øje med mailen og foreslår en opfølgning.
- **Én ad gangen:** tag anbefalingerne ét kort ad gangen og slut med at lægge dagen.
- **Plan:** Jarvis lægger dine opgaver i kalenderens huller, med tid til transport, frokost og pauser. Se dagen eller ugen, vælg hvad der skal med, og læg det i kalenderen med ét tryk. Aftaler, der står der, bliver aldrig flyttet. Ret tiden på en opgave, eller lav planen om uden det, der må vente. Det, der allerede står i kalenderen, foreslås ikke igen, og en frist, der ikke kan nås, bliver sagt.
- **Gør det hele klar:** ét ja til alle de udkast og undersøgelser, Jarvis foreslår. Intet bliver sendt.
- **Et større mål:** skriv, hvad du vil opnå. Jarvis deler det op, fordeler det til agenterne og viser, hvor langt han er.
- **Lærer af dine svar:** det, du bliver ved med at sige nej tak til, kommer længere ned og forsvinder til sidst. Det, der haster, bliver ikke skjult.
- **Frister fra dokumenter:** udløb, opsigelse, fornyelse og betaling, med citatet fra dokumentet.
- **Budget:** forbrug efter kategori og en grænse for hver.
- **Hjem:** indkøbsliste, faste pligter og rejser med pakkeliste. Skriv "sæt mælk og brød på indkøbslisten".
- **På forsiden:** det vigtigste fra Stabschefen er med i Din dag.
- **Anbefalinger med begrundelse:** Jarvis gennemgår mail, kalender, regninger, firma, ansøgninger og agenternes arbejde og finder det, du bør se på: ubesvarede mails, aftaler på samme tid, regninger, der er kommet to gange, faste betalinger, der er steget, kunder, der er blevet stille. Hver ting siger hvorfor, hvor han ved det fra, og om det er et faktum, noget han har sluttet sig til, eller en forudsigelse. Du svarer med gør det, senere, klaret eller nej tak.
- **Slå op:** se alt, der hænger sammen med en person, et firma eller en sag, med kilde på hver ting. Hører to ting ikke sammen, så sig det én gang.
- **Økonomi og rapporter:** forfaldne, kommende og faste betalinger, og dags-, uge- og månedsrapport.
- **Færdigheder:** beskriv noget, du gør igen og igen. Jarvis laver trinene, du prøver den, og først derefter kan den slås til. Den må kun bruge de værktøjer, der står på dens liste.
- **Regler:** vælg, hvor meget Jarvis må selv, og hvornår han skal vente med beskeder. Sletning kræver altid dit ja, og Jarvis kan hverken betale eller røre sikkerheden.
- **I chatten uden ventetid på AI:** "organisér min dag", "hvad har jeg glemt", "hvem mangler jeg at svare", "gennemgå min økonomi", "hvad skal jeg nå denne uge".

## App v489 – Jarvis Labs: Fremstilling, belastningsprøve og nyt design
- **Ny side, Fremstilling:** Jarvis siger for hver del, hvordan den bedst laves: laserskæres, fræses, drejes, saves, bukkes eller printes, og hvorfor.
- **Fræseprogram:** for plader og blokke vælger Jarvis fræser og bor, lægger banen og skriver G-kode til en bordfræser (GRBL) eller et CNC-center (ISO). Små broer holder delen fast til sidst.
- **Prøvekørsel i 3D:** se fræseren skære delen ud af emnet, spol frem og tilbage, og tryk på et trin. Programmet køres først i computeren og sammenlignes med delen. Skærer det for dybt, udleveres det ikke.
- **Det skal du vide:** huller tæt på kanten, tynde vægge, dybe huller, runde hjørner og opspænding fra flere sider nævnes, før du går i gang.
- Ikke med endnu: skrå flader, dele der skal fræses fra to sider, huller fra siden og program til drejebænk. Omdrejninger og tilspænding er startværdier; kør altid i luften først.
- **Belast den i 3D:** træk i skyderen, eller tryk afspil. Lasten vokser, delene går fra grøn til rød, og Labs viser, hvilken del der giver efter først. Farverne følger de samme beregninger som prøvestanden.
- **Se den blive bygget:** modellen samler sig i 3D, mens Jarvis arbejder, modul for modul.
- **Jarvis ser:** hver konstruktion har et overblik med tal og det vigtigste først: for svage dele, dele der ikke passer, om den vælter, om den er for tung at løfte, og om den er stærkere end nødvendigt. De fleste kan løses med ét tryk.
- **Vælter den?** Labs regner ud, hvor langt den kan vippes, og hvor stort et skub øverst den tåler, når den står frit på et gulv.
- **Nyt design:** forsiden begynder med "Hvad skal vi bygge?", dine projekter ligger højere oppe, 3D fylder mere på telefonen, og den lange Viden-side er delt op i grupper.

## App v488 – Ejendomscenter: Jarvis finder den bedste plan, og alle ejendomme er samlet
- **Skriv en adresse, så udfylder Jarvis resten:** areal, byggeår, grund, byggeret, naboernes priser og udbudspris, hvis den er til salg. Hvert tal viser sin kilde. Vælg så køb, "jeg ejer den" eller "jeg vil bygge". Feltet forstår også annoncer og spørgsmål.
- **Hvad hvis du køber?** Skriv, hvor mange penge du har, og slå casene til og fra. Så ser du, om pengene rækker, og hvilken måned der er strammest.
- **Sammenlign casene** side om side med risiko, egne penge og gevinst pr. måned.
- **Mappe til banken:** casen eller byggesagen som et færdigt dokument, der kan rettes, printes og gemmes som PDF.
- **Budget fra handlingsplanen** direkte ind i byggesagen, post for post.
- **Din dag** på forsiden viser nu også det vigtigste fra ejendommene.
- **Rettet:** skyderen for tilbygning stod midt på, når tallet var 0.
- **Ejendomscenter:** friværdi, det vigtigste nu på tværs, hver ejendom fra køb til drift, pengene måned for måned det næste år og alle datoer. Findes under Mere → Byggeri og bolig, eller sig "åbn ejendomscenter".
- **Jarvis' plan i købscasen:** finder selv den bedste vej og det højeste bud. Læg den ind med ét tryk, og fortryd, hvis du ikke er enig.
- **Det flytter mest:** hvad hvert greb er værd i kroner.
- **Hvor sikker er casen?** 2.000 regnede forløb viser risikoen for tab og det mest typiske udfald.
- **Eller lej den ud:** hvad der er tilbage om måneden, og hvilken leje det går op ved.
- **Huset er tegnet ud fra tallene:** det vokser med arealet, og tilbygningen følger skyderen.
- **Mine ejendomme:** behold, byg til eller sælg, regnet på dine egne tal.
- **Byggesag:** tilbud fra håndværkere side om side. Det valgte bliver budgettet.
- **Én linje øverst på alle tre sider:** dine ejendomme side om side, og for den valgte fire stop: Køb, Tegning, Byggesag, Drift. Skift ejendom ét sted, så følger siderne med. Under linjen står næste skridt.
- **Byggesag er blevet en rigtig side:** før var den kun et spørgsmål til chatten og gemte intet. Nu har hver sag faser fra grundlag til ibrugtagning, krav, datoer, tidsplan, frister, budget mod forbrug og logbog.
- **Kræver det byggetilladelse?** Svaret kommer, mens du udfylder, med begrundelse. Garage og carport regnes sammen med det, der står i forvejen (50 m²-reglen).
- **Tegningens regeltjek er med i sagen.** En fejl i tegningen kan ikke krydses væk, den skal rettes.
- **Købscase:** gem flere på én gang, sammenlign dem, og træk i pris, m²-pris, renovering, tilbygning, tid og rente. Gevinst og højeste bud regnes med det samme.
- **Ingen dobbelt indtastning:** *Købt* lægger casen i Mine ejendomme. En afsluttet byggesag kan opdatere areal, værdi og udgifter, når du har sagt ja.
- **Chatten kan det samme:** "hvordan går det med byggesagen", "kommunen har godkendt i dag", "læg 12.500 på ingeniør", "giv mig overblik over mine ejendomme".
- **Rettet:** en ny købscase slettede den forrige.

## App v482 – Rettelser, der ikke forsvinder, huller i styrken og V-motorer
- **Synkronisering:** rettede du noget, lige mens appen hentede eller sendte ændringer til en anden enhed, kunne rettelsen forsvinde. Nu lægges den oven på det hentede og sendes med det samme bagefter. Gælder alle lister i Jarvis.
- **Labs, V-motor og boxer:** udstødningen kan bygges til to rækker med 2, 4, 6 eller 8 cylindre: en manifold på hver side og et Y-stykke, der samler dem. Skriv "udstødning til en V8 på 5,0 l", eller nævn bilen, så aflæser Jarvis motorformen i kilderne.
- Er der ikke plads til bukkene, siger Labs, hvor stort målet mindst skal være.
- **Huller svækker nu delen i beregningen.** Før blev de kun nævnt som en antagelse, så en del med store huller kunne se stærkere ud, end den er. Det gælder bøjning, tryk og gentaget last på plader og firkantede dele.
- **Se den svageste i 3D-styrke:** en genvej fra prøvestanden.

## App v481 – Projekter: Jarvis læser filerne og finder det vigtige
- **Beløb og frister fra filerne:** læg et tilbud, en regning eller en aftale i projektet, så foreslår Jarvis prisen til budgettet og fristen som opgave. Du trykker for at tilføje, og det kan fortrydes.
- **Kontakter:** telefonnumre og mails fra filerne samles ét sted, klar til at ringe op eller skrive til.
- **Overblik:** ét tryk, eller "hvad er status på projektet", viser hvor projektet står, hvad der mangler, og de næste skridt. Hvert skridt kan blive til en opgave.
- **Se filen med det samme:** PDF og billeder vises inde i projektet. Bladr mellem filerne, og zoom ved at trykke. Fra en søgning er ordet markeret.
- **Egen rækkefølge:** træk en ting op eller ned mellem de andre. Alle i projektet ser den samme rækkefølge.
- **Sammenlign tilbud:** vælg to til fire filer, og få pris, indhold, tid og forbehold side om side. Kan gemmes i projektet. Også med ord: "sammenlign tilbuddene i projektet".
- **Tidslinje:** alle frister og ubetalte regninger på én linje.
- **Opgaver til hinanden:** giv en opgave en frist og en person, også med ord: "giv opgaven ring til kommunen til Lars". Han får besked på projektsiden.
- **Kommentarer** på filer, tegninger og opgaver, så alle i projektet kan skrive om den samme ting.
- **Telefon:** en linje øverst hopper direkte til indhold, opgaver, budget, samtaler og noter.

## Universer, fortsat – Forretning (business developer), Jarvis løser selv, nyt design uden emojis

## App v487 – Forretning: scenarier, projektvalg og sammenligning
- **Økonomi live:** vælg projekt øverst (det bliver også det aktive projekt i chatten), og skift mellem Forsigtig, Forventet og Optimistisk med forretningsmotorens egne scenarier.
- **Sammenlign projekter:** projekterne med budget står side om side med point fra kvalitetskontrollen, hvornår de giver overskud, hvor mange penge der mangler, og kassen efter 3 år. Det bedste tal i hver kolonne er markeret, og Jarvis siger, hvilket projekt der står stærkest. Tryk på et navn for at åbne projektets cockpit, eller spørg krigsrummet, hvilket I skal satse på.

## App v486 – Navigatoren: tilbage, frem og "Gå til" i Jarvis Labs og alle universer
- **Tilbage og frem:** pile øverst går den vej, du selv kom: projekt, side, del, beregner og univers. Telefonens egen tilbage-knap og strøg fra kanten gør det samme.
- **Du lander, hvor du slap:** den valgte del, kameraet i 3D og hvor langt du havde rullet, huskes.
- **Gå til:** tryk på projektets navn eller søgeknappen (Ctrl + K), og hop til en side, en del, et projekt eller et andet univers.
- **Toppen bliver stående,** når du ruller, med vejen hertil på computeren: Jarvis › Jarvis Labs › Gearkasse › 3D-model › Bagdæksel.
- **Når du laver en del:** Forrige og Næste del og "Alle dele" i delens panel. Nederst på projektets sider står det forrige og næste skridt, fra 3D-model til filer.
- **Universer:** tilbage lukker et beregnervindue, før det forlader universet. Jarvis Labs ligger i rækken af universer.
- Går du fra Labs til fx Tegning, er der en knap tilbage til projektet.
- **Tastatur:** Alt + pil er tilbage og frem. Shift + pil skifter univers (før Alt + pil).
- **Rettet:** kommandolinjen i universerne rullede med op og var for smal på computeren. En løs firkant nederst i Labs er væk.

## App v485 – Forretning: Økonomi live og projektets cockpit
- **Økonomi live** i universet Forretning viser budgettet for det aktive projekt: break-even, kapitalbehov, kassen efter 3 år, LTV/CAC og en kurve over kassen måned for måned.
- Træk i skyderne for pris, nye kunder, kunder der stopper, pris for at få en kunde og løn, så regnes det hele om med det samme med forretningsmotorens egen regnekerne.
- **Gem i projektet** sender ændringen som "Hvad hvis …" til forretningsmotoren, så den kommer med i projektets budget. **Krigsrum om økonomien** er ét tryk væk.
- **Projektets cockpit:** tryk på et projekt, så åbner et vindue med de ni trin (klar, næste og resten), point fra kvalitetskontrollen, hullerne Jarvis har fundet med en "Luk hullet"-knap ved hvert, og beslutninger der venter. Derudover genveje til chatten, budget og krigsrum.

## App v484 – Fra adresse: Jarvis finder det hele, og din tegning lægges på det rigtige hus
- **Din plan passer på huset:** Jarvis prøver alle fire retninger og sammenligner med husets form og kanterne på fotoet. Du ser planen oven på taget, kan flytte og dreje den og trykker "Det passer".
- **Finder selv:** garage og udhuse, træer, buske, hæk i skel, terrasse, indkørsel og tagets farve. Slå det fra, der er forkert, eller tryk på en ting og ret den.
- **Sæt selv ind:** under "Jeg vælger" kan du sætte træ, busk, hæk, terrasse, indkørsel og sti ind med et tryk eller et træk.
- **Grunden:** uden skel foreslår Jarvis en grund. Den er mærket som skøn, også på situationsplan og i byggeansøgningen. Træk i sider og hjørner, og tryk for at sætte et hjørne til eller fjerne et. En lup viser det, fingeren dækker.
- **Rettet:** fejltryk gav spidser og kryds i grunden, og en grund tegnet i hånden blev kaldt matriklens skel.
- **I Plan og 3D:** bygninger, træer, hæk og belægning kan vælges, flyttes, rettes og slettes i Plan. Garage og anneks har rigtigt tag i 3D, og luftfotoet ligger på jorden.

## App v483 – Universer: Forretning (business developer), Jarvis løser selv, nyt design uden emojis
- **Nyt design:** alle emojis er skiftet ud med Jarvis' egne streg-ikoner i universets farve, så det ser ens ud på alle enheder.
  - Rolige glasfelter med tynde kanter og ikonet i en lille farvet firkant.
  - Store felter har stort ikon og titel nederst, brede felter har ikonet til venstre.
  - Jarvis' overblik viser farvede markører: rød for frister om under tre dage, gul for snart, grøn for færdigt.
  - Nye ikonknapper til Chat, Dock, Indret, mikrofon og send.
  - Når du laver et nyt univers, vælger du ikon fra en ikonvælger i stedet for at skrive en emoji.
- **Forretning i Mere:** på telefon og iPad har Forretning sin egen del under Mere → Værktøjer: Business developer (hele universet), Byg en startup, Find idéer, Fortsæt projektet, Markedsanalyse, Konkurrenter, Budget og prognose, Hvad hvis, Krigsrum, Planlæg et forsøg, Strategi, Tjen mere og Mine projekter. Hver knap åbner universet med handlingen klar.
- **Forretning – din business developer:** et nyt univers øverst, bygget på forretningsmotoren fra masterprompten "Ultimate Business Intelligence & Autonomous Venture Development Engine". Alt kører stadig i den almindelige chat.
  - **Felter:** Byg en startup (ni trin), Find idéer med point, Fortsæt projektet, Markedsanalyse, Konkurrenter, Test en idé, Budget og prognose, Hvad hvis, Er firmaet rentabelt?, Planlæg et forsøg.
  - **Laboratorier:** Krigsrum, Strategi, Tjen mere, Automatisering, Nyt produkt, Opkøb, Leverandører og Offentlige udbud.
  - **Videre:** Forretningsplan, Mine projekter, Portefølje, Firma, SUCCESS MARKETING, Find kunder og Venter på dig.
  - Hver handling åbner et lille felt med eksempler, og sætningen sendes, så forretningsmotoren genkender den.
  - **Live-felter:** Forretningsprojekter (status, trin x/9 og kvalitetskontrol), Seneste idéer med point og Beslutninger, der venter.
  - **Jarvis' overblik tænker selv over projekterne:** huller fra kvalitetskontrollen (fx ingen kilder eller ikke regnet på økonomien) står øverst med den handling, der lukker dem. Derefter næste trin og beslutninger, der venter.
  - **Løs** sender problemet til den rette del af motoren: en beslutning går til krigsrummet, markedet til markedsanalysen, økonomi til budgettet og idéer til idélisten.
- **Jarvis løser det selv:** tryk **Løs** eller skriv "løs: …" og beskriv opgaven, fx "Jeg skal bygge et anneks på 6 x 4 m med 35 graders tag og 12 cm betonplade".
  - Jarvis forstår opgaven, vælger selv beregnerne og regner dem ét trin ad gangen med dine tal.
  - Mangler der et tal, vælger han et fornuftigt standardvalg og skriver, hvad han har antaget.
  - Han finder problemer i resultaterne og foreslår næste skridt og andre værktøjer.
  - Bagefter kan du fastgøre alle beregnerne, samle dem til et overslag eller spørge Jarvis om resten.
  - Uden AI bruger han tallene fra din tekst.
  - Du kan også bede om det i chatten.
- **Beregnerne arbejder sammen (fælles mål):** længde, bredde, højde, areal, hældning, lån og rente deles mellem beregnerne i et univers. Ret længden i Beton, så følger Tag og Gulv med og regner igen. U-værdien fra U-værdi-beregneren bliver brugt som "U efter" i Varmetab.
- **Jarvis opdager problemer:** når et resultat ikke holder, fx en U-værdi over BR18-kravet eller for lidt dagslys, står det øverst i Jarvis' overblik med "lad Jarvis løse det".
- **Find mens du skriver:** skriv i kommandolinjen, så lyser de felter op, der passer, og resten dæmpes. Står der præcis navnet på et værktøj, fx "Trappe", åbner Enter det.
- **Tæt eller luftig:** under Indret kan du vælge en tæt visning med flere og mindre felter, fx 4 kolonner på telefonen og 8-10 på computeren.
- **Universer på forsiden:** et nyt kort på Hjem viser dine universer med det vigtigste lige nu fra Jarvis' overblik. Ét tryk åbner universet.
- **▦ Fri placering** (computer og iPad): under ✎ Indret kan felterne placeres præcis, hvor du vil på fladen, også med huller imellem, ligesom ikonerne på et skrivebord. Lægger du et felt oven på andre, rykker de ned. Pladserne huskes for hver skærmbredde.
- **Egne farver:** vælg en farve til hvert univers, også de indbyggede.
- **⇪ Del og ⇩ importér:** send et univers som fil til en anden, eller hent et ind under *Nyt univers*. Felter, noter og links kommer med, men ikke dine beregninger og din historik.

## App v482 – Rettelser, der ikke forsvinder, huller i styrken og V-motorer
- **Synkronisering:** rettede du noget, lige mens appen hentede eller sendte ændringer til en anden enhed, kunne rettelsen forsvinde. Nu lægges den oven på det hentede og sendes med det samme bagefter. Gælder alle lister i Jarvis.
- **Labs, V-motor og boxer:** udstødningen kan bygges til to rækker med 2, 4, 6 eller 8 cylindre: en manifold på hver side og et Y-stykke, der samler dem. Skriv "udstødning til en V8 på 5,0 l", eller nævn bilen, så aflæser Jarvis motorformen i kilderne.
- Er der ikke plads til bukkene, siger Labs, hvor stort målet mindst skal være.
- **Huller svækker nu delen i beregningen.** Før blev de kun nævnt som en antagelse, så en del med store huller kunne se stærkere ud, end den er. Det gælder bøjning, tryk og gentaget last på plader og firkantede dele.
- **Se den svageste i 3D-styrke:** en genvej fra prøvestanden.

## App v481 – Projekter: Jarvis læser filerne og finder det vigtige
- **Beløb og frister fra filerne:** læg et tilbud, en regning eller en aftale i projektet, så foreslår Jarvis prisen til budgettet og fristen som opgave. Du trykker for at tilføje, og det kan fortrydes.
- **Kontakter:** telefonnumre og mails fra filerne samles ét sted, klar til at ringe op eller skrive til.
- **Overblik:** ét tryk, eller "hvad er status på projektet", viser hvor projektet står, hvad der mangler, og de næste skridt. Hvert skridt kan blive til en opgave.
- **Se filen med det samme:** PDF og billeder vises inde i projektet. Bladr mellem filerne, og zoom ved at trykke. Fra en søgning er ordet markeret.
- **Egen rækkefølge:** træk en ting op eller ned mellem de andre. Alle i projektet ser den samme rækkefølge.
- **Sammenlign tilbud:** vælg to til fire filer, og få pris, indhold, tid og forbehold side om side. Kan gemmes i projektet. Også med ord: "sammenlign tilbuddene i projektet".
- **Tidslinje:** alle frister og ubetalte regninger på én linje.
- **Opgaver til hinanden:** giv en opgave en frist og en person, også med ord: "giv opgaven ring til kommunen til Lars". Han får besked på projektsiden.
- **Kommentarer** på filer, tegninger og opgaver, så alle i projektet kan skrive om den samme ting.
- **Telefon:** en linje øverst hopper direkte til indhold, opgaver, budget, samtaler og noter.

## App v480 – Universer: holografiske arbejdsflader til alt – Jura, tjek og penge, Beregnere, alle områder og dine egne
- **Universer øverst i Mere:** Hjælp og tjek og Investering er samlet i *Jura, tjek og penge*, og alle beregnere i *Beregnere*. Hvert område i Mere har også **◎ Univers**, så det kan åbnes som en arbejdsflade.
- **Beregnerne regner inde i universet:** tryk på en beregner med ⚡, så åbner den som et vindue på fladen. På computer og iPad kan vinduet trækkes rundt. 📌 Fastgør lægger beregneren fast på fladen, hvor den regner live. Resultaterne samles i feltet *Mine beregninger*, hvor du kan spørge Jarvis om dem.
- **Chatten står ved siden af** på computer og iPad på langs: svar og kort fra Jarvis kommer i chatten til højre, mens universet bliver stående. På telefonen fører "◂ Universet" tilbage.
- **Indret frit:**
  - Hold fingeren på et felt, eller tryk ✎ Indret.
  - Træk felterne rundt.
  - Træk i hjørnet ◢ for at gøre et felt 1-4 felter bredt og højt.
  - Fjern eller tilføj alt fra Mere, live-felter, spørg-felter og beregnere, der regner direkte på fladen.
- **Kommandolinjen:** skriv "tilføj beton", "gør firmatjek større", "flyt kursalarmer først" eller "fjern trader". Alt andet går til Jarvis. Jarvis kan også selv åbne, lave og ændre universer fra chatten.
- **Nyt univers:** start fra en skabelon (Byggeprojekt, Boligkøb, Tvist eller klage, Start firma, Investering, Renovering), eller beskriv projektet og tryk **✨ Lad Jarvis designe det**.
- **Jarvis' overblik:** et live-felt i hvert univers med det vigtigste lige nu. Det viser frister de næste tre uger med farve efter hvor tæt de er, dagens opgaver og næste skridt (fx "Sæt en kursalarm", "Tjek og overvåg de firmaer, du handler med" eller "Saml mine beregninger til et overslag"). Ét tryk udfører det.
- **Sig det:** 🎙 i kommandolinjen. Fx "gør firmatjek større", "skift til beregnere" eller et spørgsmål til Jarvis.
- **Skift hurtigt:**
  - Swipe til siden på telefon og iPad.
  - "skift til …" i kommandolinjen.
  - På computer: Alt+1…9, / for kommandolinjen og Esc for at lukke vindue, indret eller univers.
- **Jarvis kender universet:** når du spørger fra et univers, får Jarvis universets formål, dine noter og beregninger med. I chatten står kun dit spørgsmål og "◉ Navn".
- **📄 Rapport:** skriv "lav en rapport", eller tryk forslaget i overblikket. Så laver Jarvis et dokument med status, beregninger, frister, risici og næste skridt.
- **Live kurser:** feltet *Kurser* viser de aktier, du følger, med kurs, ændring og en lille graf. Det opdateres hvert minut.
- **🔗 Links:** træk en adresse ind på fladen, eller tilføj et link, så ligger siden ét tryk væk.
- **Historik:** feltet husker, hvad du har lavet i universet: åbnede værktøjer, beregninger, ændringer og spørgsmål.
- **📌 Dock:** læg et univers i bundlinjen, så det er ét tryk væk.
- **Live-felter:** næste frister med dage tilbage, mine sager, overvågede firmaer, kursalarmer, papirkonto, mine beregninger, opgaver, senest brugt og note.

## App v479 – Rådgiverne er en del af chatten
- **Ingen side og intet at vælge:** Mere → Rådgivere, indstillingen og navneknapperne under svarene er væk. Tankegangene ligger bare i chatten.
- **Også uden at spørge om råd:** fortæller du, hvad du står med ("jeg har lige mistet en stor kunde"), tænker Jarvis med. Almindelige opgaver og opslag er uændrede.
- **Over dobbelt så mange:** nu 234 i alt. 62 flere forretningsfolk (service og rengøring, byggeri, software og AI, handel, investering, flere danske) og 66 tænkere, hærførere og opdagere, fra Hannibal, Napoleon og Tordenskjold til Platon, Kant, Newton og H.C. Andersen.
- Fra hærførerne bruges måden at tænke på: overblik, forberedelse, forsyning, mod og ro.
- **Husker jeres store valg:** vender du tilbage til en sag, I har vejet før (ansættelse, lån, køb, job), bygger Jarvis videre på den, spørger hvad du valgte, og siger ærligt, hvis han tog fejl. Aldrig i fælles eller midlertidige samtaler.
- **Bruger det, han ved om dig,** når et stort valg vejes for og imod.
- "Sådan blev det vejet" kan stadig foldes ud under store valg.

## App v478 – Fra adresse: skarpt luftfoto
- **Uskarpt foto forklares:** uden nøgle til statens luftfoto bruges et satellitfoto. Nu siger vinduet det og viser, hvordan man får det skarpt. Nøglen (gratis) sættes ind på stedet, og fotoet hentes igen med det samme.
- **Jarvis leder selv:** kan statens foto ikke hentes, prøver han årgangene i det åbne luftfotoarkiv og bruger en skarpere, hvis den findes. Årgangen står ved fotoet.
- **Uden nøgle:** tag et skærmbillede af et skarpt kort, læg det oven på satellitfotoet med fingrene, og tegn efter det. Fotoet ligger kun på den enhed, man bruger.
- **Ekstra vej:** svarer Datafordelerens korttjeneste ikke, hentes de samme skarpe fotos som fliser.
- **3D:** et strøg hen over et møbel flytter det heller ikke, når billedet hakker flere gange i træk.
- **Rettet:** en nøgle indsat med mellemrum virkede ikke, når den erstattede en gammel. Nøglen kunne stå i en fejltekst i kildetjekket.

## App v477 – Jarvis Labs: en hel ingeniørafdeling bag hver ting
- **Overingeniøren** gennemgår alt, Jarvis selv finder på: krav, svageste steder, kritik og fremstilling. Han vælger lasttilfældene, og Labs regner bøjning, udknækning, aksler, bolte, tryk, lejer og vælt med kendte formler. Et mål, der ikke findes på delen i modellen, afvises.
- **Holder den ikke, bliver den forstærket** og regnet igen, før du får den. Du kan se, hvad der blev rettet.
- **Flere løsninger:** Jarvis overvejer to-tre måder at løse opgaven på og forklarer sit valg.
- **Rigtige normdele** i frie konstruktioner: boltsamlinger med skiver og møtrik, skruer, kuglelejer og tandhjul.
- **Næste skridt:** tre forslag, der udføres med ét tryk, og eksempler at begynde med.
- **Moduler:** har en ting mange dele, deler Jarvis den op og bygger ét modul ad gangen i samme koordinatsystem. Det giver plads til op til 160 dele i stedet for 60. Er noget galt, bygges kun det modul om, som fejlen handler om.
- **Bevægelse:** hjul, rotorer, aksler og vinger i Jarvis' egne konstruktioner kan dreje. Tryk på Kør i 3D.
- En del, der hænger i luften, bliver altid rettet eller nævnt; før kunne én enkelt slippe igennem.
- **Beregningerne følger med:** retter du en del med skyder, pile eller ord, regnes den om med det samme, så du ser, om den stadig holder.
- **Svejsning og udmattelse:** Labs regner kantsømme (EN 1993-1-8) og ting, der rystes eller belastes igen og igen (EN 1993-1-9). Det gælder S235, S275 og S355.
- **Næste skridt retter kun det, der skal ændres,** i stedet for at bygge hele tingen om. Normdele kan også rettes direkte.
- En del, der måtte flyttes langt for at hænge sammen, bliver bygget om af Jarvis i stedet for bare at blive rykket på plads.
- **Ser efter:** når Jarvis har bygget en ting, tegner han den fra fire sider, ser på billedet og vurderer, om den ligner. Gør den ikke, retter han og ser igen, højst tre gange. Vurderingen står i fanen Viden.
- **Gør den bedre:** en knap i Viden, der lader Jarvis arbejde videre på modellen med det, han selv fandt forkert. Det bliver en ny revision, som kan fortrydes.
- Kan AI'en ikke se billeder, bruges den gamle kontrol alene.
- **Prøvestand:** Labs viser, hvor mange gange lasten tingen kan tåle, og hvad der giver efter først. Den prøves også med det, den ikke er tegnet efter: 25 % mere last, last fra siden og dobbelt levetid.
- **Find mål, der holder / Gør den lettere:** koden finder selv de mindste standardmål, der klarer prøverne. Ingen AI og ingen gæt.
- **Det valgte Jarvis for dig:** han bygger med det samme og viser bagefter de vigtigste valg. Tryk på et andet svar, så retter han modellen.
- **Jarvis lærer:** skriv "husk, at …" i chatten, så følger han det altid. Han lægger mærke til materialer og dele, du retter to gange, og husker de fejl, han selv har rettet. Se og slet det hele i biblioteket. Det følger med til dine andre enheder.

## Forretningsmotoren 4: Jarvis følger op og retter sine egne analyser
- **Budget mod virkelighed:** "hvordan går det i forhold til budgettet?" holder projektets budget op mod fakturaer og udgifter i Firma, måned for måned. Den måned, I er midt i, tæller ikke med i summen.
- **Hold øje med udbud:** "hold øje med udbud om rengøring" kigger én gang om dagen, når appen er åben, og viser kun de nye. Stop det med "stop med at holde øje med udbud om rengøring".
- **Venter på dig** viser også milepæle over tiden, forsøg uden resultat, beslutninger uden svar og nye udbud. Skriv "milepælen første kunde er nået", når den er klaret.
- **Luk hullerne i analysen:** Jarvis finder selv de svage steder, søger kun efter dem og viser pointene før og efter. Tal fra nettet vises med citat og sættes først ind i budgettet, når du trykker.
- **Lærer af de rigtige tal:** rammer budgettet langt ved siden af, trækker det ned i kvalitetskontrollen og står under "hvilke antagelser var forkerte".
- **Næste skridt:** "hvad er det vigtigste i mine forretningsprojekter?" giver ét klart skridt pr. projekt og hvorfor. Uden AI.
- **Gamle tal:** tal i budgettet, der er over et år gamle, bliver nævnt i kvalitetskontrollen.
- **Dine data:** "hent alle mine forretningsdata" giver en fil, og "slet alle mine forretningsdata" sletter det hele efter et tryk på Udfør. Firma røres ikke.
- Rettet: hverdagssætninger som "hvad skal jeg gøre nu?" og "fortsæt med historien" starter ikke længere forretningsmotoren.
- Rettet: udbud viser ikke længere afgjorte udbud, og den sidste måned i "Interesse over tid" tæller hele måneden.

## Forretningsmotoren 3: udbud, valuta, interesse over tid og n8n-forløb
- **Offentlige udbud:** "find offentlige udbud om rengøring" søger i TED, EU's officielle database, med køber og frist. Mindre danske udbud står kun på udbud.dk.
- **Fremmed valuta:** "sæt prisen til 50 euro" regnes om med kursen fra Jarvis' kurstjeneste. Kan den ikke hentes, spørger Jarvis.
- **Interesse over tid:** en markedsundersøgelse viser, om flere læser om emnet på Wikipedia end sidste år.
- **n8n-forløb:** "lav et n8n-forløb, der sender en velkomstmail" giver en fil til n8n. Den er slået fra, og intet startes.
- **Momsfri udgifter:** "40 % af de faste omkostninger er momsfri".
- Ny kilde i Intelligence Engine: `ted` (gratis, uden nøgle).

## Forretningsmotoren 2: moms, kostpris fra Labs og tale
- **Moms i kassen:** "regn med moms i kassen" viser, hvornår momsen skal betales. Resultatet ændres ikke, kun likviditeten.
- **Annuitetslån:** "skift til annuitetslån" giver fast ydelse.
- **Kostpris fra Jarvis Labs:** "kostpris med stål 25 kr/kg, indkøbte dele 300 kr, 90 minutter og salgspris 2.400 kr". Vægt og antal hentes fra styklisten. Priser, der mangler, bliver nævnt og ikke gættet.
- **Tale:** forretningsopgaver virker nu også, når du taler. Sletning og afsendelse kræver stadig et tryk.
- **Slettefrist:** "slet forretningsdata automatisk efter 12 måneder". Aktive projekter bliver.

## App v476 – Forretningsmotoren: Jarvis som forretningsrådgiver i chatten
- **Skriv det bare:** "find en forretning, jeg kan starte for 10.000 kr", "undersøg markedet for tagrenderens", "skal vi købe et rengøringsfirma?". Jarvis vælger selv værktøjet, og alt vises i samtalen.
- **Idéer med point:** 12 kriterier, du kan vægte om. Startpris og beviser regnes af koden. Sammenlign, ændr beløbet, og udvikl den, du vælger.
- **Fra idé til virksomhed i ni trin:** hvert trin gemmes, så "fortsæt projektet" virker dagen efter.
- **Budget, der regner rigtigt:** 12, 36 eller 60 måneder, tre scenarier, det der betyder mest, og 400 udfald. Skriv "hvad hvis churn når 8 %", eller træk i skyderne. Hent som Excel.
- **Krigsrum** (skriv "krigsrum: …", eller spørg om at købe et firma): økonomi, marked, risiko og de relevante roller svarer hver for sig. Uenighed vises, og svage beviser giver aldrig et klart ja.
- **Intet opdigtet:** påstande uden ordret citat bliver til skøn, og firmaer, der ikke står i kilderne, fjernes.
- **Videre herfra:** til Jarvis Labs, Webstudiet, SUCCESS MARKETING, salgslisten, Dokumenter og Opgaver. Det kræver et tryk på Udfør.
- Også: opkøbsværdi, automatisering, produktkalkule, forsøg med statistik, egne firmaers rentabilitet og et samlet overblik.
- Beskrivelse: `docs/FORRETNINGSMOTOR.md`. Tests: `forretningsmotor.test.js` og `forretningsmotor_ui.py`.

## App v475 – 3D: et strøg flytter ikke møblet, når telefonen hakker
- **Rettet:** hakkede billedet, mens man drejede huset med fingeren på et møbel, kunne møblet rykke med. Nu ventes der på næste billede, før der gribes fat.

## App v474 – Tegning: færdige rum indvendigt, og taget er tæt på vinkelhuse
- **Rettet:** på huse med to gavle på samme linje kom der tagrender op ad gavlen og nedløb midt på muren. En tagfod er nu altid vandret.
- **Rettet:** tagstenene skæres til i skotrender, ved grater og på skæve gavle. Før var der sorte huller.
- **Væggene passer sammen:** alle rum har færdige vægge, også på ydervæggenes inderside, som før var rå grå. Uden tag ses væggene med én samlet overkant uden synlige lag.
- **Loft:** hvidt loft med lister, og spots i køkken, bad, bryggers, entré og gang (pynt – står ikke på tegningerne).
- **Gulve:** trægulve har årer, knaster og forskel fra bræt til bræt. Øvre etager får deres egne gulve og vægge.
- **Lys:** dagslyset kommer ind ad vinduerne, og der er bløde skygger i hjørner, under møbler og under tagudhæng.

## v473 – 3D-værksted: modellerne lever

- **Få liv i modellen:** "få den til at løbe", "lad den flyve", "gør den levende", eller tryk på løberen under modellen. Dyr går, løber og logrer, fugle slår vingerne ud og flyver, fisk svømmer, mennesker vinker og danser, biler kører. Alt andet kan danse og hoppe. Skelettet findes ud fra delene, så det virker også på det, Jarvis selv bygger.
- **Frys og print:** stop midt i et spring, og print den sådan, med farver. "Lav en hund, der løber" virker også.
- **Leddelte modeller:** "gør den leddelt" giver kugleled, der printes i ét hug og kan vrikkes bagefter. Leddene lægges mellem benene, følger med, når størrelsen ændres, og ligger som adskilte dele i filen.
- **Gem en video** af modellen, der drejer en omgang.
- Et tryk på modellen stopper bevægelsen. Bevæger telefonen sig roligere efter dine indstillinger, hilser figurerne ikke af sig selv.
- Kode: `lite/print3d-liv.js`, og leddene i `lite/form3d.js`.

## v473 – 3D-værksted: fra billeder, nettet og ingeniøren

- **Op til 6 billeder af den samme ting:** sig, hvilken side hvert billede viser. Jarvis ser på dem alle, bygger tingen og sammenligner bagefter sin model med billederne. Du får at vide, hvor godt omridset passer.
- **Nøjagtig form uden AI:** "Skær ud efter omridset" finder tingen på billederne og skærer formen ud fra alle sider på én gang, med farverne fra billedet. Ét billede kan pustes op til en figur, eller dybden kan regnes ud på din enhed. Runding, farver og detaljer justeres under Mål.
- **Sæt mål på billedet:** læg en streg på noget, du kender (et betalingskort, et A4-ark, en mønt eller dit eget mål), så får modellen den rigtige størrelse.
- **Finder selv målene på nettet:** "lav en holder til min iPhone 16 Pro" slår op, læser siderne og viser målene med kilde. Et tal, der ikke står i kilden, bliver ikke brugt. Ret et mål, og byg igen. Færdige modeller fra Printables, MakerWorld og Thingiverse vises med link.
- **Pladsen passer:** det sted, tingen skal sidde, får de fundne mål plus 0,4 mm luft, uanset hvad AI'en skrev.
- **Fra ingeniøren:** hent dele eller hele konstruktioner fra Jarvis Labs i nøjagtige mål, også alle printbare dele på én plade. Ting fra Teknik kan bruges med deres dokumenterede mål. Skruehuller, møtriklommer, gevindindsatser, kuglelejer og batterier har faste mål.
- **"Kan den holde til 5 kg?"** regner styrken ud med vægge, fyld, materiale og lagenes retning og viser, hvor den er hårdest belastet. Et skøn, ikke en godkendelse.
- Server: `GET /api/search/page` læser teksten på én offentlig side.
- Kode: `lite/print3d-foto.js`, `lite/print3d-viden.js`, `lite/print3d-styrke.js`, `lite/print3d-byg.js`.

## App v472 – Tegning: 3D styres rigtigt med fingrene
- **Huset følger fingeren:** det sted, du rører ved, bliver under fingeren, når du zoomer, flytter og vrider. Tæt på drejer kameraet om det, du rører ved, i stedet for husets midte.
- **To fingre:** flyt, zoom og vrid i samme greb. Sætter eller løfter du en finger undervejs, hopper huset ikke.
- **Et strøg flytter ikke længere møbler ved et uheld.** Hold et øjeblik på et møbel, eller tryk først på det, så kan du trække det. Sætter du en finger mere på, slippes møblet, og du zoomer.
- **Dobbelttryk** går tættere på stedet. Dobbelttryk igen viser hele huset.
- **Gå ind:** tryk på gulvet, og du går derhen. Træk i billedet for at se dig om, og hold på pilene for at blive ved.
- **Mere flydende:** går billedet for langsomt, tegnes det grovere, mens du drejer, og bliver skarpt, når du slipper. Knapperne træder tilbage imens.
- **iPhone og iPad:** siden selv zoomer og ruller ikke længere med, når du bruger 3D.
- **Mus:** hjulet zoomer ind mod det, du peger på.
## App v471 – Chatten tænker sig om: den læser det, den finder, og svarer dig
- **Rigtige svar efter en søgning:** før viste Jarvis bare det, den fandt. Nu læser den det, svarer på dit spørgsmål og siger, hvad den selv ville vælge. Det fundne ligger foldet sammen, så du kan tjekke det.
- **Slår selv mere op,** når det første ikke er nok (højst tre opslag). Mail, SMS og andet privat kan aldrig få Jarvis til at søge videre.
- **Siger ikke nej til det, den kan:** spørger du fx om Chromecast, enheder derhjemme eller en PDF, viser den vejen med en knap.
- **Skriv videre, mens Jarvis svarer:** beskeden venter i skrivefeltet og sendes, når svaret er færdigt.
- **Bedre forslag under svaret:** de er nu altid noget, du kan sige. Før kunne de være spørgsmål til dig, som forvirrede Jarvis, når du trykkede.
- **“I nærheden af mig”** bruger din by, hvis du giver lov. Ellers spørger Jarvis, hvilken by det gælder.
- **Ingen opdigtede billeder og filer:** lover AI'en et billede, bliver det lavet rigtigt.
- **Færre ikoner under svaret:** Kopiér, Læs op, Nyt svar og Tilpas. Resten ligger med tekst bag “…”.


## Bedre gratis billeder: Nano Banana via Puter + FLUX via Cloudflare (app v469) – 27. december 2026

- Pollinations' gratis adresse er blevet svag (dec. 2026: modellen sana, højst 768 px, logo i billedet, 1 pr. 45 sek.)
  → bruges nu kun som sidste udvej og kaldes "gratis prøve".
- **Nano Banana 2 gratis**: "Forbind Puter" på Billeder-siden → billeder laves og redigeres med Googles Nano Banana 2 på
  René's egen gratis Puter-konto (Puters månedlige gratis kvote). Puters script hentes kun, når kontoen er forbundet.
- **Cloudflare Workers AI** (nyt `api/image-free.js`, udgives automatisk – gratis): FLUX.1 schnell / Leonardo Lucid Origin,
  10.000 gratis neurons pr. døgn. Kræver `CF_ACCOUNT_ID` + `CF_AI_TOKEN` på `jarvis-ai` (vejledning `docs/BILLEDER.md`).
- Rækkefølge: Nano Banana → Cloudflare → AI Horde → Pollinations. Redigering: Nano Banana → AI Horde (img2img).
- Chatten foreslår at forbinde Puter, når billedet ikke kom fra Nano Banana.
## App v470 – Rådgivere: Jarvis tænker med over 100 store forretningsfolk og tænkere
- **Tankegange, ikke efterligninger:** hver af de 106 personer har en tankegang i trin og nogle hovedtanker. Jarvis bruger trinnene på din egen sag og svarer som sig selv.
- **I chatten:** beder du om et råd, vælger Jarvis de tre tankegange, der passer bedst. Spørger du videre, holder han fast i dem.
- **Store valg:** gælder det job, lån, ansættelse, køb eller "Spørg rådgiverne: …", gennemtænker Jarvis sagen først (fakta, antagelser, for og imod, hvad der kan gå galt) og svarer bagefter. Se det under "Sådan blev det vejet".
- **Spørg om en bestemt:** "Hvad ville Warren Buffett sige til …" henter også udsagn med kilde fra Wikiquote. Udsagn uden kilde bruges ikke.
- **Ny side, Mere → Rådgivere:** søg på navn, bog eller emne, og vælg favoritter. Kan slås fra under Indstillinger → Chatten.

## App v468 – Projekter: find folk, træk filer rundt, og skriv sammen
- **Folk:** vælg dem, du vil have med, på en liste, og inviter flere på én gang. Som administrator ser du alle brugere. Andre ser dem, de er forbundet med eller deler projekt med. Bliv forbundet med et link, en QR-kode eller en e-mail.
- **Træk og slip:** træk filer, tegninger, samtaler og mapper rundt med mus eller finger (hold et øjeblik). Mapperne ligger klar nederst, mens du trækker, og alt kan fortrydes. Vælg flere, og flyt dem samlet. Filer fra computeren kan slippes direkte på en mappe.
- **Find i alt:** skriv i feltet øverst, så leder Jarvis i navne, indhold, opgaver, budget, noter og samtaler og viser stedet i teksten. Tryk Enter for at spørge i stedet.
- **Jarvis tænker med:** foreslår, hvilken mappe løse ting hører til i, viser frister og nyt fra de andre og foreslår spørgsmål til projektet.
- **Nyt udseende:** plantegninger og billeder vises på listen, hver filtype har sin farve, og du kan skifte mellem liste og kort.
- **Tale og chat:** "find kontrakten i projektet", "ryd op i projektet", "vis mine folk".
- **Rettet:** projekter med navne som "Sommerhus" kan nu oprettes med ord.
- **Fælles samtaler:** alle i projektet kan skrive med i de samme samtaler, ikke kun læse dem. Man ser, hvem der har skrevet hvad, og skriver to på én gang, kommer begge beskeder med.
- **Sikkerhed:** handlinger i beskeder, som en anden har skrevet eller fået, udføres og tilbydes aldrig på din konto.
- **Teknik og investeringer** i et projekt opdaterer sig selv, når du ændrer dem.
- **CAD-filer** (STEP, STL, OBJ, DXF, IFC, FreeCAD op til 3 MB) får mål og dele læst ud som tekst, så alle og Jarvis kan bruge dem.
- Stopper du delingen, beholder du også de andres samtaler i projektet.

## App v467 – Tegning: tagetagen med rum, trappe, tagvinduer og kviste
- **Tagetagen har sin egen plan.** Er loftet i brug, står "Tagetage" ved siden af etagerne. Tegn vægge og rum som på de andre etager. En blå linje viser, hvor der er 1,5 m til taget, og en grøn, hvor der er 2,3 m under skråvæggen.
- **Lav forslag til rum:** Jarvis sætter skunkvægge, trappe, gang, bad og værelser, og vinduer nok til dagslys og redning. Skriv "indret tagetagen", eller brug knappen i Byggeansøgning.
- **Tagvinduer og kviste:** "sæt to tagvinduer i badet mod syd" eller "lav en kvist på værelse 1". De ses på facader, i 3D og i vinduesskemaet, og kvisten regnes med i areal og højde.
- **Kontrol:** ståhøjde i hvert rum, redningsåbninger, dagslys og plads over trappen.

## App v465 – Jarvis Labs: en makker, du kan skrive med, og vend og drej alt
- **Chat, der svæver over arbejdet:** skriv, tal eller vis et billede, og Jarvis retter modellen, mens du ser på. Flyt vinduet, gør det større, fold det sammen til en boble, eller fjern det helt og hent det igen øverst.
- **Arbejd videre imens:** du kan ændre modellen og skrive flere ting i træk. Jarvis lægger sine rettelser oven på dine.
- **Hvert svar har Fortryd** og knapper til de dele, der blev ændret. Er noget uklart, spørger Jarvis og giver svar at vælge imellem.
- **Styr visningen med ord:** "vis den bagfra", "skil den ad", "skjul grillristen", "vis tegningerne".
- **Vend og drej:** ringe i 3D drejer den valgte del om alle tre akser. Knapper til 90°, på hovedet, spejl, kopi på modsat side, i ring, sæt ned og midt på – også for hele tingen.
## App v464 – Jarvis Labs: ret direkte, mens du står i 3D
- **Tryk på en del og ret den:** skydere og felter til alle mål, materiale, navn, antal og placering. Modellen bygges om, mens du trækker.
- **Træk i 3D:** pile flytter delen, klodser gør den større. Naboerne følger med, så bordpladen løftes, når benene bliver længere.
- **Hele tingen:** ret længde, bredde og højde samlet, og tilføj, kopiér eller slet dele. Alt kan fortrydes.
- **Skriv ændringen:** "gør hylden 400 mm lang" og "flyt hanen 50 mm op" sker med det samme uden AI. Andre ønsker retter AI'en oven på modellen, mens den bliver stående, og kun det nævnte ændres.
- **Bedre frie ting:** ny form til vaske, skuffer og kasser i ét stykke. Dobbelte dele fjernes, og svævende dele rykkes på plads. Ting bygget på den gamle måde bygges forfra i stedet for at blive genbrugt.
- **Rettet:** rør mistede deres retning, når modellen blev gemt. Kilder har rigtige navne. Bundmenuen dækker ikke længere knapperne på iPad.
## App v463 – Teknik: nyt hologram-udtryk, markeringer på dit foto og flere detaljer
- **Nyt udseende:** Teknik har fået sit eget udtryk med lysende linjer, hjørnemarkeringer og måler-tal. Det gælder i alle temaer. Vælger du rolig bevægelse, står alt stille.
- **Jarvis peger på dit foto:** typeskilt, dele og skader bliver rammet ind på billedet med numre og en liste under. Mens der undersøges, kører en scanning hen over billedet.
- **Nøgletal øverst på hver ting:** hvor sikker genkendelsen er, antal dele, oplysninger med kilde, antagelser og dokumenter.
- **3D som hologram:** gennemsigtig model med lysende kanter og gulvnet, som drejer selv, til du rører den. Skønnede dele er ravgule. Du kan skifte til massiv.
- **Måltegningen** har fået en isometrisk visning og en tabel med data, og den vises som lysende streger på skærmen. PDF og DXF er stadig sort på hvidt.
- **Flere detaljer:** op til 16 dele og 36 oplysninger pr. ting (før 12 og 26).
- **Mere robust:** afviser billed-AI'en et kald, venter Jarvis kort og prøver én gang til.

## App v461 – Feedback: alle kan melde, og du får én liste over, hvad der skal forbedres
- **Alle kan give feedback:** Mere → Feedback → Meld noget. Vælg “Noget virker ikke”, “Det kunne være bedre” eller “Det her er godt”, og vedhæft evt. et skærmbillede. Siden, man kom fra, enheden og app-versionen følger selv med.
- **Fra chatten:** Skriv “Feedback: …” eller “Meld en fejl: …”, så sendes det uden AI. Kan en side ikke åbne, er der en knap: Meld fejlen.
- **Din arbejdsliste:** Alt står samlet efter side. Fejl og det, flest har meldt, står øverst, og ens meldinger er lagt sammen. Du kan skrive en note, svare, markere som i gang eller løst, kopiere hele listen eller lade Jarvis bygge et forslag.
- **Folk uden login:** Lav et link under Feedback og del det. De kan kun sende, ikke se noget. Du kan slukke linket igen.
- **Besked:** Du får besked, når andre melder noget. De får besked, når du svarer eller har løst det, og kan se deres egne meldinger.

## App v460 – Juridisk hjælp, tjek og investering tænker selv

- **Rettet: Firmatjek gik i stå.** Svarede du "1-2-3 rent" på "Hvad er firmaets navn?", blev det tolket som småsnak og sendt uden Jarvis' værktøjer, så han spurgte igen efter CVR-nummeret. Nu er et kort svar på Jarvis' eget spørgsmål altid indhold, og værktøjerne følger med. Det gælder alle de guidede hjælpere.
- **Firmatjek finder selv firmaet:**
  - prøver flere stavemåder ("1-2-3 rent", "123rent", "… ApS")
  - finder om nødvendigt CVR-nummeret i søgeresultater
  - siger til, hvis det fundne firma ikke ligner navnet helt
- **Tillidsscore 0–100 med begrundelser:** alder, status, konkurs, selskabsform, ansatte og klager. Kortet viser også ejere, telefon og mail fra CVR.
- **Svindeltjek ser selv faresignaler:** links, domæner der efterligner PostNord, banker, MitID osv., forkortede links, usædvanlige domæneendelser, pres, betaling, koder og "hej mor". Det sker før AI'en vurderer. Er AI'en for mild, hæver Jarvis risikoen og forklarer hvorfor. Et CVR-nummer i beskeden slås op af sig selv.
- **Næste skridt som knapper** under firmatjek, svindeltjek, juridisk vurdering, aftalegennemgang, lovopslag, Jarvis' bud, for/imod og beholdningstjek. Eksempler: "Skriv klagen", "Hvad mangler der i aftalen?", "Simulér det øverste bud".
- **Klage eller brev bruger sagen:** skriver du "skriv klagen i sagen" eller om noget fra en sag i Mine sager, tager Jarvis selv sagens fakta, frister og regler med i brevet og noterer brevet på sagen.
- **Mine sager:** sagen med den nærmeste frist står øverst og viser antal dage til fristen og breve, der er skrevet. Under listen er der knapper til "Næste skridt", "Skriv brevet" og "Luk sagen" (`case_list` med `luk`).
- **Trader-scan:** under resultatet er der knapper til at teste den bedste opsætning i tidsmaskinen, sætte en alarm ved stop eller udbrud og lave en øvelseshandel på papir med 1 % risiko.
- **Kursalarmer:** har du ingen eller få alarmer, foreslår Jarvis selv alarmer for papirerne på din liste (over 20-dages toppen og under et fornuftigt stop), så du kan sætte dem med ét tryk.
- **Papirkonto:** knapper til "Hvad har jeg lært af mine handler?", "Mod at købe og holde?" og stop til åbne positioner (eller en øvelseshandel og et dagsbudget, hvis kontoen er tom).
- **Tidsmaskinen vælger selv** det øverste af Jarvis' seneste bud (eller det første på din liste), hvis du ikke nævner et papir, og siger hvilket den valgte.
- Juridisk hjælp, Svindeltjek og Firmatjek svarer som den personlige assistent (ikke bygningskonstruktøren), og chatten viser dem med deres eget ikon.
- **Rettet:** et tryk i menuen lige efter opstart kunne fejle med "U.tab is not a function" (projekter var ikke klar endnu).
- Tests: `tests/tjek-smart.test.js`, `tests/trader-next.test.js` og browsertesten `tjek_smart_ui.py` (telefon og computer, i CI).
## App v459 – Tegning: nabohusene rejser sig på luftfotoet
- **Nabohuse i 3D:** vælg Sted → Luftfoto, så står naboernes huse om dit hus med det rigtige omrids. Tagfarven måles på fotoet; højde og tagform er et skøn, når kortet ikke kender dem.
- **Skygger fra naboen** tæller med i soltimer og ses i 3D.
- **Arkitektmodel med luftfoto:** fotoet bliver en svag grå tegning under den hvide model.
- **Endnu mere virkelighed i 3D:** rigtige græsstrå i plænen, marker og levende hegn ud mod horisonten, blå himmel med skyer, og ruder, der spejler haven.
- **Murværk og dør:** fuger ses også på gavle set skråt, stenene har mere spil og er mørkere ved jorden.
- **Rigtige tagsten:** hver sten ligger for sig – buede tegl, dobbeltbølgede betonsten, skifer eller bølgeplader – med rygningssten, vindskeder og åben tagrende. Stråtag ligner nu strå og har ingen tagrende.
- **Hjørner og lysninger:** rigtige sten i lysningen om vinduer og døre, og formuren er lukket i hjørnerne.
- **Ved huset:** kant af rullesten langs soklen, dørmåtte og krukke ved hoveddøren, rørholdere på nedløbene og mindre, tættere blade på træerne.
- **Haven:** bellis og mælkebøtter i plænen, tættere hække og løvskygge fra to træer mod sydvest.
- **Farver:** beton, zink og sokkel er ikke længere blålige.
- **Telefoner** får færre strå, så det bliver ved med at være hurtigt.
- Omridsene kommer fra OpenStreetMap og gemmes på enheden. Kan slås fra under Sted.

## App v458 – Jarvis Labs: Jarvis undersøger selv, hvad tingen er, før han bygger
- **Konstruktøren:** beder du om noget uden skabelon, finder Jarvis ud af, hvilke dele tingen har, søger på nettet, læser kilderne, bygger, kontrollerer (dele der hænger i luften, mangler eller går ind i hinanden, forkert størrelse) og retter op til to gange. Du ser hvert trin.
- **Hvilken som helst ting:** skriv "byg en …" i chatten eller i Labs. Huse, rum, hjemmesider, tekster og figurer går stadig deres egen vej.
- **Biblioteket** gemmer alt, Jarvis lærer at bygge, med kilder, og deler det mellem dine enheder. Beder du om samme ting igen, står den der straks; vil du have den anderledes, bygger han videre på den.
- **Fanen Viden** viser opbygning, tal og links til kilderne. Et tal kommer kun med, hvis det står i kilden; resten er mærket som skøn.
- **Slår data op:** "udstødning til BMW E46 330i" finder selv slagvolumen og cylindre og viser kilden, før der bygges.
- **Ny skabelon: Udstødning.** Manifold, samler, lambdamuffe, flex, katalysator, flanger med bolte, forpotte, rør over bagaksel, bagpotte og ophæng til 1-6 cylindre. Rørene vælges efter motoren. Gasmængde, fart, trykfald og varmeudvidelse er regnet, og hvert rør har skærelængde og bukkeliste.
- **Rigtige bukkede rør** i 3D-kernen og i STEP, plus kegler, potter, bælge og drejede former til alt det, Jarvis selv finder på.
## App v458 – Jarvis Labs: byg selv i træ med produktionstegninger
- **Seks ting, du selv kan bygge:** træterrasse, carport, pergola, plankehegn, højbed og arbejdsbord. Skriv fx "byg en terrasse på 4 x 6 m", så står den i 3D med hvert stykke træ som sin egen del.
- **Målplan:** fundamenter og stolper sat af med centermål, krydsmål til at kontrollere vinklerne og koter fra terræn.
- **Skæreliste og opskæring:** alle stykker med tværsnit og kaplængde, lagt ud på lagerlængder (2,4–5,4 m) med 4 mm til savsnittet, så du ser, hvor mange planker der skal købes, og hvad der bliver til rest.
- **Indkøbsliste** med træ, skruer, beslag og beton.
- **Samletrin** tegnet ét for ét, og **delark** for hvert stykke med snitvinkler, hak og detaljer i stor målestok.
- **Regnet efter Eurocode 5:** strøer, dragere, spær og remme vælges, så bøjning og nedbøjning holder med sne eller nyttelast. Vind, forankring, skruer og fundamenter er ikke regnet.
- **Hvad som helst:** "lav produktionstegninger til en grill" eller "konstruer en robotarm" lader AI'en beskrive hver del, og Labs bygger den i 3D med emneliste (rør, profiler, plader og drejede emner med materiale, råmål og vægt), opskæring af rør og profiler på 6 m, indkøbsliste og samletrin. Skruer, lejer og motorer står på indkøbslisten og tegnes ikke.
- Carporten kommer i Labs, når du beder om skæreliste eller produktionstegninger. "Tegn en carport" er stadig en plantegning i Tegning.
## App v457 – Byggeansøgning: skrå grund, tagetage, vejskel og lokalplan
- **Skrå grund:** skriv terrænets højde ved husets fire hjørner, i cm under gulvet eller som koter i DVR90. Facader, snit, fundament, situationsplan, kloakforslag og højdekontrol følger med.
- **Vej, nabo eller sti:** vælg, hvad der er på den anden side af hvert skel. Den skrå højdegrænse gælder mod nabo og sti, men ikke mod vej. Gætter Jarvis på vejen, siger tjeklisten det.
- **Lokalplanen:** skriv dens egne grænser for procent, højde, etager, afstand og byggelinje. Så bruges de i kontrollen og på tegningerne.
- **Tagetage (1½ plan):** sig, om loftet bruges til beboelse. Arealet regnes efter 1,5 m-reglen, tæller med i bebyggelsesprocenten og får sit eget ark med ståhøjder.
- **Rettet:** en højde på 8,54 m blev rundet ned og godkendt som 8,5 m, og valmtage blev regnet som sadeltage i højder, snit og rumfang.

## Tegning – Møbellag, flere forslag, 22 stilarter og 384 ting at sætte ind
- **Møbellag:** Lag → Møbellag, eller Design → Indretning. Hvert møbel ligger på et lag (fast inventar, møbler, opbevaring, lamper, tekstiler, pynt, fritid, have og garage). Skjul, lås, vis kun ét, eller farv planen efter lag. Lav dine egne, fx "Skal købes". Skjulte lag er heller ikke med i 3D, på ark og på fotobilleder.
- **Låste møbler** kan ikke flyttes ved en fejl og bliver stående, når Jarvis indretter om.
- **Forslag A, B, C:** gem op til seks indretninger af samme hus og skift imellem dem med ét tryk, også på 1. sal.
- **＋ Indsæt med søgning:** 384 ting i kategorier. Nyt er bl.a. pejse, hjemmebar, billard, sauna, spabad, himmelseng, lamper, billeder, planter, højskabsvæg, walk-in brus, mødebord, hjemmebiograf, flygel, udekøkken, pergola, drivhus, legeplads, værksted, biler og cykler.
- **Byt ud:** tryk på et møbel, og vælg noget andet af samme slags. Plads, retning og farve følger med.
- **14 nye stilarter:** rå industri, New Yorker, landkøkken, middelhav, boheme, minimalistisk, art deco, engelsk herregård, wabi-sabi, alpehytte, farveglad, roligt hotel, skovhus og blød pastel. Find dem under Lyst, Mørkt, Roligt og flere, eller tryk "✦ Overrask mig".
- **Bland din egen stil:** vælg selv blandt 22 køkkenfarver, 8 slags træ og 30 betræk.
- **Nye gulve, vægge, lofter og bordplader** og 65 flere hele opstillinger, bl.a. bibliotek, billardrum, vinrum, walk-in brus, pergola og garage.
- **Skriv eller sig:** "skjul lamperne", "vis forslag B", "sæt en pejs i stuen", "sæt et drivhus i haven", "indret huset i art deco".

## Tegning – Indretning: hele huset med ét tryk, nordisk stil, Troldtekt og nemmere ruminddeling
- **Indret hele huset:** Design → Indretning. Vælg stil, og hvem der bor her (voksne, børn, baby, hund, hjemmekontor), og tryk én gang. Jarvis giver hvert rum en opgave, vælger møbler, sørger for at man kan komme frem til døre og senge, og viser flere bud.
- **Forslag til hvert rum:** tryk på et rum og bladr i forslag med små tegninger. Skift, hvad rummet bruges til, uden at flytte en væg.
- **Fire nordiske stilarter mere:** lyst træ, japandi, kyst og nordisk retro, i alt otte. Stilen følger med på gulv, vægge, loft og møbler.
- **Lofter:** Troldtekt i natur, hvid, grå og sort, trælameller, brædder, fyr og synlige bjælker. De ses i 3D og på fotobilleder og kommer med i materialelisten. Jarvis siger til, hvis lofthøjden kommer under 2,3 m.
- **Flere møbler:** 19 nye slags, bl.a. ovalt bord, vægreol, tv-væg, entrémøbel, børneseng, tremmeseng, hævebord, vasketårn, gardiner, lamper, spejle, rumdeler, klaver, udemøbler og motion. Og cirka 20 flere færdige opstillinger.
- **Nemmere ruminddeling:** del et rum med en væg, skil af med en reol eller lameller uden at bygge, eller læg to rum sammen. Hvert forslag vises som en lille tegning først. Du kan også skrive eller sige det: "del stuen", "læg køkken og stue sammen", "Troldtekt i stuen".

## Tegning – Indret hele huset, og styr rummene med ord
- **Hele huset i ét tryk:** tryk ＋ Indsæt → "✦ Indret hele huset". Jarvis møblerer alle rum og holder dørene fri. Har et rum intet navn, gætter han et ud fra størrelsen. Bagefter kan du bede om et andet forslag eller skifte stil, udseende og betræk. Møbler, du selv har sat, bliver stående. Knappen i Design → Indretning bruger samme motor.
- **Skriv eller sig det:** "indret hele huset i eg", "lav stuen om til U-sofa i petrol", "sæt et vinkelkøkken med ø i køkkenet", "gør sofaen rust", "vis et andet forslag til soveværelset". Det virker uden AI.
- **Nye rum med ord:** "lav et soveværelse på 14 m² mod nordvest". Væggene rettes ind efter husets døre og vinduer, så målet kan afvige lidt. Det rigtige mål står i svaret.
- **Smalle bade og små wc'er** har fået deres egne opstillinger.
- **Fortryd:** uanset hvor mange forslag du ser, er hele valget ét tryk på Fortryd.

## Tegning – Vælg et område, og Jarvis fylder det ud
- **Fyld et område:** tryk ＋ Indsæt → "Vælg et område, og fyld det ud". Træk et felt, tegn rundt om et sted, eller tryk i et rum – med finger, Apple Pencil eller mus, i Plan og i 3D. Feltet griber selv fat i væggene.
- **Flere sofaer:** lige, chaiselong, hjørnesofa, U-sofa, daybed og sovesofa i frie mål, med valg af armlæn, polstring, ben og pyntepuder. Dertil seks lænestole, spisebords-, bar- og kontorstole, pufer og sofaborde. 16 slags betræk i uld, velour, bouclé og læder.
- **Skriv det:** "U-sofa i petrol" eller "vinkelkøkken med ø i eg". ✦ Nyt forslag viser det næste, der passer.
- **60 færdige opstillinger:** 21 til stue og salon, 11 køkkener (med barstole ved øen, når der er plads), 9 med skabe og reoler, 5 til terrassen og resten til spiseplads, soveværelse, bad og kontor. De tilpasser sig feltet, viger for døre, og høje skabe stilles ikke foran et vindue. Seks udseender.
- **Skift med det samme:** prøv en anden opstilling, en anden væg, spejl den, eller træk i feltets hjørner.
- **Lav et rum:** træk cirka, hvor stuen eller soveværelset skal være. Jarvis retter feltet ind efter huset, sætter vægge, dør, vindue og navn og møblerer rummet. Han gætter selv, hvilket rum huset mangler.

## Tegning – Plantegninger med dobbeltstregede vægge
- **Byggesagstegninger:** vægge tegnet som to tynde streger, med eller uden skravering, bliver nu læst og målt lige så præcist som fyldte vægge. Før blev huset forkert.
- **Målkæder og møbler** tæt på en væg bliver ikke længere forvekslet med væggen.

## App v457 – Tegning: lagvisninger, forslag der lærer, og skrå vægge i frihånd
- **Skrå vægge i frihånd og forslag:** med "Kun vandret og lodret" slået fra beholder en skrå frihåndsstreg sin vinkel, "Luk rummet" lukker med én væg lige hjem, og dagslysforslaget tæller vinduer i skrå vægge. Et skrevet mål som `@4000<37` bruges præcist.
- **Lagvisninger** (Lag → Visning): Alt, Myndighed, Arbejde, Indretning og Rent sætter lagene med ét tryk. Gem dine egne med "＋ Gem" (fx El-plan). Det valgte huskes.
- **Forslagene lærer:** det, du plejer at bruge, kommer først. Afviser du samme slags forslag tre gange uden at bruge det, kommer det ikke igen (slå "Forslag til næste skridt" fra og til for at begynde forfra).
- **Nye forslag:** "Kald rummet Bad/Værelse/Stue …" til rum uden navn (gættet ud fra størrelsen), og "Indret Stue" til navngivne rum uden møbler.
- Med et tegneværktøj i hånden vises kun de forslag, der hører til det, du er i gang med, så de ikke ligger i vejen for planen på telefonen.
- Fang på skæringer regnes kun om, når tegningen ændres (hurtigere på store huse).

## Tegning – Find den bedste løsning, og nabohusenes rigtige højde
- **Find den bedste løsning** (Projekt → Analyse → Varianter, eller skriv "find den bedste løsning"): Jarvis prøver husets retning, vinduernes bredde og materialerne mod hinanden og viser den bedste samlet, den med mest lys og sol, den med mindst klimaaftryk og den billigste. Du bestemmer, hvad der må ændres. Brug en med ét tryk, eller gem den som variant.
- **Nabohusenes højde** måles nu i Danmarks Højdemodel (laser fra fly) 60 m ud. Kun huse uden måling får et skøn.

## Tegning – Døre, garage og 1. sal passer, når huset er vendt
- Når et hus vendes, så stuen ligger mod syd, slår dørene stadig ind i de samme rum. Garage og 1. sal lægges rigtigt, også på huse, der er vendt fra start.

## App v457 – Webstudiet er let at finde på telefon og iPad
- **Stort kort øverst i Værktøjer (Mere) og i chattens +-menu** med direkte valg: Hjemmeside, App, Spil og Program. Det kan ikke forsvinde, når man indretter menuen selv.
- **iPad på tværs og computer:** Webstudie står fast øverst i sidemenuen.
- **Søgning:** "hjemmeside", "spil", "program" og "github" finder Webstudiet.
- **Funktioner på siden** (Tilføj): webshop med kurv, book en tid, prisberegner, nyheder, galleri med filter og nedtælling. Priser, dage og tider rettes ved at trykke på teksten. Bestillinger kommer som beskeder i Jarvis eller som mail.
- **Tre nye udseender:** Avis, Tegnestue og Plakat.
- **Fire nye spil:** Rumskib, Platformspil (tegn selv banerne), Vendespil og Quiz.
- **Nye programmer og app:** Timeseddel, Kundekartotek, Materialeberegner og Budget-app.
- En ny sektion ruller selv frem, når den er sat ind.
- **Skru på spillet uden kode:** skydere til fart, liv og hop, farver, tegn baner med fingeren (Jarvis prøver, om banen kan gennemføres), og ret quizspørgsmål.
- **Varelisten** rettes på én skærm med navn, pris, tekst og billede. Tomme billedfelter kan fyldes med egne billeder.
- **Klare ønsker i chatten klares med det samme uden AI:** "tilføj en webshop", "gør spillet nemmere", "skift udseende til Avis", "fortryd".
- **Guiden spørger, hvad siden skal kunne**, og foreslår det ud fra branchen. Der kan laves en side om privatliv.

## App v457 – Analyse: dagslys, sol, klima, modeltjek og varianter

- **Projekt → Analyse** viser fire svar om huset: om rummene har nok dagslys, hvor meget sol der er, hvor stort klimaaftrykket er, og om der er fejl i modellen.
- **Dagslys** som farvekort over planen, rum for rum, mod kravet i BR18 § 379.
- **Sol** på terrassen og i haven i marts, juni og december, hvornår solen når ind i hvert rum, og hvilken vej huset helst skal vende.
- **Drej huset** 90, 180 eller 270 grader med ét tryk, eller skriv "vend stuen mod syd". Møbler, etager og have følger med. Jarvis siger til, hvis huset kommer for tæt på skel.
- **Nabohuse fra kortet:** tegnes huset fra en adresse, kommer nabohusene med på situationsplanen og kaster skygge i Dagslys og Sol. Vælg selv, hvor høje de er. Nabohuse, du sætter ind under Omgivelser, tæller også med.
- **Nye huse vender rigtigt:** stue og have ligger mod syd fra start. Garage og 1. sal virker, uanset hvordan huset er drejet.
- **Omgivelser:** vælg åbent land, villakvarter eller tæt by, så naboer tæller med i lys og sol.
- **Tre nye ark** i det fulde tegningssæt: E-01 Dagslys, E-02 Soltimer og E-03 Klimaaftryk.
- **Klimaaftryk** over 50 år med bygningsreglementets egne tal, og forslag der kan sænke det og bruges på huset med ét tryk.
- **Modeltjek** finder møbler foran døre og vinduer, vægge der rammer et vindue, og rum uden dør. Jarvis retter det, der kan rettes.
- **Varianter:** gem op til fire løsninger, sammenlign dem og skift imellem dem.
- Skriv også "er der nok dagslys?" eller "hvad er klimaaftrykket?" i Tegning.

## App v456 – Teknik: måltegning og 3D ud fra manualen, typeskiltet læses to gange, og siden er enklere
- **Måltegning og 3D-model ud fra manualen:** Jarvis leder selv efter tingens mål i manualer og datablade og tegner den set forfra, fra siden og oppefra med mål og kilde. Hent den som PDF, DXF eller STL, eller se den i 3D og skil den ad. Mangler der et mål, kan du måle selv. Delenes plads er et skøn og er tegnet stiplet.
- **Finder flere manualer:** der søges nu også målrettet efter måltegninger og installationsvejledninger.
- **Typeskiltet læses to gange:** Jarvis finder skiltet på billedet, klipper det ud i fuld størrelse og læser det igen forstørret. Ligner de to læsninger hinanden, bruges den skarpe. Er de uenige, står det der.
- **Data fra skiltet** (effekt, spænding, serienummer) gemmes med dit eget billede som kilde.
- **Direkte svar:** stiller du et spørgsmål, står svaret øverst med det, det bygger på. Et første indtryk vises, så snart billedet er set.
- **Hurtigere:** trin, der ikke afhænger af hinanden, kører samtidig.
- **Ved ikke, hvor skiltet sidder?** Jarvis siger, hvor det plejer at være på netop den slags ting.
- **Enklere side:** én knap til kamera og én til alt andet, fire faner i stedet for syv, og "Den virker ikke", "Åbn manualen" og næste vedligehold øverst.
- Rettet: mange store billeder på én gang blev afvist af serveren. De gøres nu mindre, før de sendes.

## App v455 – Projekter: alt samlet, og andre kan være med
- **Indhold i projektet:** tegninger, 3D-modeller, beregninger, dokumenter, hjemmesider og alle slags filer på én liste. Tryk på en ting for at åbne den i sit værktøj.
- **Med ord, i tale og chat:** "opret et projekt der hedder Danmarksgade", "læg tegningen i projektet", "skriv i projektet, at taget skal være sort", "tilføj opgaven bestil vinduer til projektet", "hvad ligger der i projektet?". Uden AI.
- **Af sig selv:** det, du laver fra en samtale i et projekt, og de filer, du vedhæfter dér, lægges i projektet.
- **Originale filer gemmes** (op til 25 MB) og kan hentes igen. DXF, IFC og PDF kan åbnes i Tegning, og STL, 3MF og OBJ i 3D-værkstedet.
- **Tilføj andre:** inviter så mange, du vil (op til 50), på e-mail, og vælg "Kan rette" eller "Kan se". Alle ser præcis det samme: indhold, opgaver, hjemmesider og samtalerne i projektet. En samtale kan sættes til "Kun mig".
- **Mapper:** del projektet op i mapper, flyt ting og samtaler ind i dem, og se mapperne i samtalemenuen. "Lav en mappe der hedder Økonomi", "læg tegningen i mappen Tegninger".
- **Skabeloner:** vælg Boligkøb, Byggesag, Web og app, Ejendom, Kunde eller Firma, og start med færdige mapper – eller vælg Tomt projekt og byg det op undervejs.
- **Budget:** poster med beløb, betalt og sum på projektsiden. "Tilføj 25.000 kr. til advokat i budgettet". Jarvis bruger tallene i svarene.
- **Resten af Jarvis:** regninger, ejendomme, boligsager, møder, juridiske sager, forretningsplaner, tilbud, fakturaer, investeringer, designs, animationer, billeder, felter fra Bordet og ting fra Teknik kan lægges i et projekt og deles. Tilbud og fakturaer kan kun rettes i firmaet.
- **Mapper i mapper:** lav undermapper, og flyt en mappe med alt i.
- **Intet falder ud:** stort indhold sendes i dele, 3D-filen bag en hentet model følger med, og uden forbindelse venter ændringerne og sendes af sig selv. Linjen under projektets navn siger, om alle ser det samme.
- **Rettes den samme ting af to på én gang,** gemmes begge udgaver.
- **Jarvis kender hele projektet** og bruger det i svarene. Det, andre har skrevet, behandles som data, aldrig som instruktioner.
- **Rettet:** chatten bliver nu stående ved en besked, du har fundet i søgningen, i stedet for at hoppe til bunden.
- Server: migration `0026` (fem nye tabeller), `/api/shared-projects` og `/api/project-files`.

## App v454 – Jarvis Labs: ingeniørafdelingen får sin egen plads
- **Egen afdeling:** Engineering Lab hedder nu Jarvis Labs og fylder hele skærmen med egen top og egen bundmenu (Hjem, Værksted, Ny, Analyse, Alt). I Værktøjer har den sin egen del, "Ingeniørafdeling", lige under Teknik, med otte indgange og 3D-print, også hvis du selv har indrettet menuen.
- **3D fylder skærmen på telefonen.** Målene ligger i et ark, der trækkes op og ned. Terningen i hjørnet viser og skifter synsvinkel.
- **Skydere på målene:** modellen bygges om og regnes igen, mens du trækker. Når du slipper, bliver det én revision, som kan fortrydes.
- **3D-styrke (FEM):** tryk på de flader, der holdes fast, og dem, kraften virker på. Resultatet er et farvekort over spænding eller flytning, sikkerhed mod flydning og laveste egensvingning. Regnes i baggrunden på enheden. Prøvet mod teorien for udkraget bjælke (0,3 %), egensvingning (0,2 %), rør i træk (2 % på længden) og plade med hul (3-20 % på spændingen, efter hvor fint nettet er).
- **Optimering:** Jarvis bygger og regner alle kombinationer af de mål, du slipper fri, og finder den letteste, der opfylder alle krav. Priser er ikke med.
- **Tegn en del:** skitse med finger eller mus, der straks bliver til en rigtig 3D-del. Linjer, firkanter og cirkler med fang på net, hjørner og flugt. Huller, lommer og tårne, i rækker eller i ring, runde hjørner og dele, der drejes rundt. Tegninger, 3D-styrke, STEP og print følger med. Kan formen ikke lade sig gøre, står grunden på skærmen.
- **Nye konstruktioner:** planetgear med tre planeter (tænderne er kontrolleret for sammenstød, mens gearet drejer), rørsamling med PN16-flanger og vægkonsol i ét stykke.
- **Forsiden** viser din seneste konstruktion som levende hologram, og projekter og skabeloner har rigtige 3D-billeder.
- Status er stadig foreløbig: en fagperson skal kontrollere og godkende, før noget bygges.

## v453 – Jarvis gør det, du siger, i Tegning
- **Find din tegning:** Sig “find den sidste byggetegning, jeg bad om” – fra alle sider, også Lærredet og Bordet. Den åbner i Tegning. Du kan også sige “åbn tegningen af carporten” eller skrive det i chatten.
- **Ret tegningen, mens du ser på den:** Når Tegning er åben, går det, du siger til Jarvis, direkte til tegningen. Før gik det til chatten. Sig “fortryd”, hvis det blev forkert.
- **Hop derhen, du siger:** “Kast mig ind på …”, “gå ind under 3D-tegning”, “vis facaderne”, “åbn ingeniørberegningerne” og “lav arkitekttegninger” virker nu, og flere sider kan åbnes ved navn.
- **Ordrer om huset fra andre sider:** “Flyt døren i stuen” åbner Tegning og gør det dér.

## Tegning – en uploadet plantegning bliver målt på billedet
- **Præcis:** væggene lægges midt i de vægge, der er tegnet, og ydervægge og indervægge får den tykkelse, de har på tegningen. Før blev alle ydervægge 350 mm og huset lidt for lille.
- **Alle rum findes** – også når ydervæggene er tykke og indervæggene tynde. Før kunne hele huset blive til ét rum. En smal gang deles ikke længere i stykker.
- **Døre:** bredden måles, og hængselside og slag følger tegningen – også når dørblad og bue er tegnet med tynde streger. **Vinduer:** bredden måles, også små vinduer og vinduer tegnet som tynde streger.
- **Målestok:** fra de trykte mål eller de trykte arealer (“27,8 m²”). Står der ingen mål, sættes den efter dørenes bredde – så står der, at målene er et skøn.
- **Skæve og grå tegninger:** en scanning, der ligger skævt, rettes op først, og grå vægge læses også.
- **Hurtigt:** væggene vises med det samme (under et sekund på en telefon i testen), mens Jarvis læser rumnavne og mål.
- Kun det, der står på tegningen, tegnes: ingen gættede vinduer, når vinduerne er aflæst.

## App v452 – Fjernsyn: cast med ét tryk, udvidet skærm, og fjernsynet starter selv
- **Cast-knappen** står nu altid i topbjælken. Ét tryk viser den side, du står på, på fjernsynet og åbner fjernbetjeningen. Har du flere fjernsyn, vælger du på en liste, og en grøn prik viser, hvilke der er tændt.
- **Fjernsynet starter selv – uden kode:** cast-listen viser også de fjernsyn, hjemmebasen har fundet (Chromecast/Google TV, LG og Samsung), og de computere, du har forbundet under Styring. Vælg et, så åbner det Jarvis og er forbundet med det samme – også fra iPhone. I Chrome på Android og computer kan du desuden vælge en Chromecast direkte i Chromes egen liste. Kræver Jarvis til Mac 1.7.2 på hjemmebasen (den opdaterer sig selv).
- **Udvidet skærm:** træk et billede, en fil, et link eller markeret tekst ud til kanten af skærmen, og slip – så vises det på fjernsynet. Virker på telefon, iPad og computer.
- **Mus og tastatur fra computeren:** musen glider over kanten og ind på fjernsynet, og tastaturet følger med. Før musen tilbage over kanten, eller tryk Esc. Første gang klikker du på den smalle kant; under Fjernsyn vælger du, om fjernsynet står til højre, til venstre eller over.
- **Flere kan styre samtidig:** telefonen, iPad'en og computeren kan være forbundet til det samme fjernsyn på én gang.
- **Fjernsynet husker sit login i 30 dage** i stedet for 12 timer. Gem Jarvis-siden som bogmærke eller startside på fjernsynet: så skal koden kun skrives første gang.

## v451 – Chatten på iPad: ingen blank side, sidste svar står lige over skrivefeltet

- **Rettet:** Rapporterne fra iPad'en viste ca. 1.400 px tom plads under sidste svar. Pladsen blev målt mod skærmen, og Safari melder skrivefeltet en hel skærmhøjde for højt oppe, lige når chatten åbner. Nu måles den inde i skrivefeltet selv.
- Browsertesten efterligner Safaris fejlmåling: 861 px tomt med den gamle kode, 17 px med den nye.
## App v450 – Tegning: flere detaljer ude, inde og i planen
- **Huset udefra:** vinduer med rammer, fuger, greb og sålbænk med fald, døre efter den dørtype og farve, du har valgt i Design, rendejern, rørbærere og rygningssten.
- **Indenfor:** fyldningsdøre med gerigter og greb, vinduesplader, gardiner, rullegardin i badet, afbrydere og billeder på væggen.
- **Møblerne:** køkken med ovn, kogeplade, vask, hane og emhætte, rigtige spisestole, bruser med glas og armatur, puder, bøger og skåle. Stof er vævet, og træ har årer.
- **Planen:** hynder, dyner, stole med ryg, kogezoner, haner og vaske er tegnet med.
- Gardiner, billeder og småting er pynt i 3D. De er ikke med på tegninger, i mængder eller i pris.
## Server – Jarvis' egne forbedringer bliver hurtigere færdige
- Selvkørslen tager nu flere skridt i samme omgang (bygger, gennemgår og retter), i stedet for ét skridt hver halve time.

## App v448 – Tegning: buede vægge og karnap i flere etager
- **Buet væg** (Væg → Buet væg): tre tryk, og radius vises, mens du tegner. En lige væg kan bøjes med knappen "Bøj", og en bue rettes ved at trække i den eller gøres lige igen.
- **Med ord:** "gør væggen mod øst buet med 1,5 m", "sæt en rund karnap på stuen mod syd", "rund hjørnet mod nordøst af med 2 m".
- **Flere etager:** karnap, afskåret hjørne og buede vægge virker nu på huse med flere etager, og vinduerne ovenpå bliver, hvor de er.
- **Rund tagflade:** taget følger buen uden grater og sprækker, og tagplanen viser den som én flade med ét areal.
- **DXF:** to buer med samme centrum på væglaget læses som en buet væg.
- **Rettet:** rum ved en karnap fik gulv uden for muren, dækket på 1. sal blev lidt for lille ved skrå vægge, og små karnapper kunne give en forkert skotrende tværs over huset.

## App v447 – Design: egne materialer, nye idéer, udstyr, vurdering og designark
- **Forslag og facade** (Tegning → Design): ni designs tegnet på dit eget hus, flere materialer på samme hus, RAL-farver, sokkel, murstik, skodder, gesims og ønsker skrevet med ord.
- **Nye idéer:** vælg fx Mørkt, Billigst eller Mindst vedligehold, lås det, du vil beholde, og få seks designs ad gangen.
- **Udstyr på facaden:** felter mellem vinduer, altankasser, markiser, espalier, lamper, baldakin, husnummer, værn og bånd mellem etagerne. Ses på facader, i 3D og på fotobilleder.
- **Vurdering:** point for ro og balance, rettelser i ét tryk og prisen over 50 år med vedligehold.
- **Sammenlign:** to designs med en skyder og en tabel. **Designark:** ét A3-ark som PDF med facader, prøver, m² og farvekoder.
- Facaden kan ses om aftenen, og vinduer på 1. sal kan rettes ved at trykke på dem.

## v445 – 3D-værksted: naturtro dyr, mennesker og biler

- **48 naturtro figurer uden ventetid:** skriv "lav en tiger", "en sort hest på 15 cm" eller "en rød sportsvogn". 24 firbenede dyr, 9 fugle, 7 havdyr, 4 mennesker og 4 biler med rigtige kroppe, øjne, poter, hove, fjer og fælge. Også under Samling.
- **Rigtige mønstre i farven:** striber, pletter, giraf, prikker, leopard, lys mave, overgang og melering. "Giv den hvide striber", eller vælg under Dele. Mønstret er farve, så det kommer med i 3MF, men ikke i STL.
- **Bygger videre på figuren:** "tiger med hat på" starter med den naturtro tiger. AI'en kan selv bruge figurerne, når du beder om fx en politihund.
- **Se den som printet:** vælg "Som printet, med lag" under udseendet, så ses lagene i den højde, du har valgt.
- Pels og skæl følger nu med hen over bløde samlinger, og slanger har ingen synlige ringe tæt på.
- Kode: `lite/form3d-figur.js` (figurerne), `lite/form3d-flade.js` (mønstre).

## App v443 – Tegning: skrå vægge i alle vinkler
- **Skrå væg** (Væg → Skrå væg): låser hver 15° og viser vinklen, mens du tegner. Vinklen kan også skrives på en valgt væg.
- **Karnap og afskåret hjørne** med ord ("sæt en karnap på stuen mod syd, 3 m bred", "skær hjørnet mod nordøst af med 2 m") eller med knapper på en valgt ydervæg.
- **Taget følger huset:** rygninger, grater, skotrender og gavle beregnes for alle former – også fløje i 45° og karnapper. Sadeltag, valmtag, ensidigt og fladt.
- **Rigtige tal:** bebygget areal, gulvplade, tagflade, spær og rumarealer regnes på den skrå form. Mål langs de skrå vægge på plan og ark.
- **Hjørner i gering** i plan, 3D, facader og alle murens lag.
- **DXF og BIM:** skrå vægge læses fra AutoCAD-filer, og IFC får gulv og rum i den rigtige form.

## v442 – 3D-værksted: 3D-print bygget om fra bunden

- **Chat, der bygger:** beskriv en ting, så vokser den frem på printpladen, mens Jarvis bygger. Ret bagefter med ord: "gør finnerne blå", "lav to skruehuller på 4 mm", "flyt hjulene 5 mm op". Det meste sker uden AI og med det samme. Du kan også spørge: "hvad koster den?", "skal den have støtte?".
- **Tryk på en del og ret kun den:** træk den på plads med fingeren, skift farve, størrelse og runde kanter, kopiér, eller brug den som hul. "Den" i chatten betyder den valgte del.
- **Din egen printer:** vælg model eller egne mål. Pladen vises i rigtig størrelse, og tjekket siger til, hvis modellen er for stor, kan vælte, er i løse stykker eller skal støttes – med en knap, der retter det.
- **Lag for lag:** se printet blive afspillet, og se med rødt, hvor der skal støtte til. "Find bedste side" vender modellen, så den er nemmest at printe.
- **Pris, vægt og tid** efter materiale, fyld, lag og din egen kilopris.
- **Billeder i chatten:** byg tingen på billedet, eller lav relief, lysbillede eller silhuet.
- **Samling:** gem modeller med billede (følger med til dine andre enheder), 14 skabeloner med dine mål og over 30 færdige ting.
- **Åbn STL, 3MF og OBJ** og arbejd videre: bor huller, skriv på dem, læg dele til og del dem. Er filen urørt, bruges de originale trekanter.
- **Jarvis ser sin egen model efter:** nye modeller vises for AI'en fra fire sider, så den kan se og rette det, der er skævt.
- **"Vis tre bud på en lampe"** giver flere forslag med billede at vælge imellem.
- **Plade:** flere eksemplarer stilles op på pladen, og en for stor model deles i to med huller og løse stifter.
- **Tjek for tynde vægge** (lilla) sammen med støtte (rød). Vægt og tid regnes nu lag for lag efter printerens fart, og fyldet vises i laget.
- **Let gitter** (gyroid og bikube), **gevind** og nye skabeloner: tandhjul med evolvent-tænder, bolt, møtrik, lampeskærm, rist og pasprøve.
- **18 overflader med rigtig dybde:** pels, skæl, fjer, mursten, tagsten, strik, træ, sten … De er en del af formen og kommer med i printet. "Giv kroppen skæl", eller vælg under Dele.
- **"Gør den mere detaljeret":** Jarvis går modellen efter område for område med nærbilleder og lægger detaljer til. Hver omgang kan fortrydes. Vælg under + hvor grundigt nye modeller bygges.
- **Form med fingeren:** tegn direkte på modellen for at bygge på eller grave, evt. på begge sider.
- **Nye former:** æg, tilspidsede kasser, slanger med skiftende tykkelse og rækker. Op til 260 dele (før 90).
- **Finere filer** (tilpasset en 0,4 mm dyse), skygger i fuger og kroge, og plasten kan vises mat, i silke, metal eller gennemsigtig.
- **Se den på bordet** i rigtig størrelse gennem kameraet på iPhone og iPad.
- **Fortryd og gendan,** og "Gå tilbage hertil" ved hvert svar. 3MF med farver og STL.
- Den gamle model fra "Med ord" er flyttet med. `print3d-words.js` er fjernet.
- Kode: `lite/print3d-core.js` (regler), `lite/form3d-flade.js` (overflader), `lite/print3d-pro.js` (filer, deling, plade, tjek, AR), `lite/print3d-view.js` (scenen), `lite/print3d.js`, `lite/print3d.css`.

## App v440 – Stærkere hjerne til Jarvis' selvudvikling (NVIDIA)
- Læg en gratis NVIDIA-nøgle ind under Konto → Nøgler, så skriver Jarvis sin egen kode med NVIDIAs store åbne kodemodeller i stedet for den lille Gemini-model. Jarvis vælger selv de bedste modeller i NVIDIAs katalog og falder tilbage til Gemini, hvis de er optaget.
- NVIDIA bruges kun til selvudvikling (tjenesten er gratis, men kun til udvikling og afprøvning), ikke til chat og agenter.
- Selvtesten kan måle én udbyder ad gangen på de samme opgaver, og har fået en sværere logik-opgave.

## App v439 – Tegning: næste skridt, frihånd, bedre fang og mørkt udseende
- **Næste skridt:** Jarvis ser på tegningen og foreslår det næste – ét tryk udfører det, og forslaget vises stiplet på planen først. Luk rummet midt i en række vægge (Tab på computer), dør til et rum uden dør, vindue der giver nok dagslys, luk et hul, forlæng en løs væg, sæt vinduet midt i væggen eller ét mere magen til. "Spørg Jarvis" henter flere forslag fra AI'en. Virker uden net.
- **Frihånd** (Væg → Frihånd, eller bare en pen): tegn en streg, og den bliver en lige væg. Runding = rum, kort streg over en væg = dør, streg langs en væg = vindue, kruseduller = slet. Med en pen tegner du; fingeren flytter planen.
- **Fang:** skæring mellem vægge, vinkelret fra startpunktet, og stiplede hjælpelinjer, når du står i flugt med et hjørne.
- **Mørk som resten af appen:** Tegning er ikke længere lys, når resten af Jarvis er mørk. Det lyse udseende kan slås til under Lag → Lyst udseende, og valget huskes.
- Alt tre kan slås fra under Lag. Plan for resten af tegningsdelen: `docs/TEGNING_PLAN.md`.
## v440 – Mere virkelighedstro billeder, haver og tegninger

- **Bedre lys på fotobillederne:** varmere sol, klarere farver og tættere på huset. Haver mod nord får lav aftensol i stedet for skygge.
- **Rene ruder:** man ser spejling og rum uden prikker, også om aftenen.
- **Indretning som i et boligmagasin:** bløde sofaer og senge med puder, tæppe, billeder på væggen, planter, bøger og vaser. Puder og planter er også med i 3D. Tæppe, billeder og vaser er pynt på fotobillederne og står ikke på tegningerne.
- **Flere detaljer i rummene:** køkken med skuffer, ovn, kogeplade og forsænket vask, køkkenø med fronter, nyt bad, skabe med greb og nye spisebordsstole – også i 3D. På fotobillederne også indvendige døre med karm og greb, fodlister, vinduesplader, kontakter og pendler.
- **Køkkenet fotograferes forfra**, og der hænger ikke længere overskabe foran et vindue.
- **Rettet:** håndvask, toilet og skabe bliver flyttet, hvis de ville stå foran en dør, når Jarvis indretter – så længe der er plads i rummet.
- **Hække** har finere løv på fotobillederne.
- **Nyt ark V-02** i det fulde tegningssæt: facaderne med have, træer og en person.
- **Plænen** har klipperetning, kløver og bellis. Skrå tage har rygning, og hoveddøren har trin og måtte.
- **Funkis med rigtig tagkant:** facaden går helt op til en tynd, mørk kapsel – på billeder, i 3D, på facader og i snit.
- **Træer og bede i 3D har rigtigt løv.** Om natten er der måneskin, så huset kan ses.
- **Situationsplanen til byggeansøgning** viser nu også træer, bede, terrasse og belægning, med signaturer og arealer.
- **Snittet** har større tekst og viser et træ og en person på 1,75 m.

## v440 – Udearealer i rigtige materialer og en bygningsingeniør

- **Udearealerne er en del af tegningen:** terrasse ud for stuen, indkørsel til garagen, sti til hoveddøren, bede og træer. De står samme sted på situationsplan, stueplan, facader, 3D og fotobilleder. Nye huse får dem med det samme. På et hus, du har tegnet: ⋯ → Tegn udearealerne, eller skriv "Tegn haven".
- **Rigtige materialer:** lærk, hårdttræ, betonfliser, skifer, teglklinker, belægningssten, perlegrus og asfalt. Skriv fx "Lav terrassen i skifer" eller "Indkørsel med grus". Mønster, farve og pris følger med.
- **Tegningerne ligner en arkitekts:** situationsplanen viser tagflader, skygger, planter og materialer. Facaderne har skygge under taget og i vinduerne, træer og en person på 1,75 m til at vise størrelsen.
- **Bygningsingeniør (Projekt → Ingeniør):** laster, spær, bjælkelag, bjælker over vinduer, ydervæg, fundament, forankring, stabilitet mod vind, varmetab og varmepumpe. Svaret står først, og alle mellemregninger kan foldes ud. Den viser også, hvilke vægge der bærer, og hvilken bjælke det cirka kræver at åbne dem. To nye ark i tegningssættet: K-30 og K-31.
- Regnet med de danske nationale annekser fra 2024. Det er et overslag og ikke en statisk dokumentation. En ingeniør skal regne det efter.

## v440 – Huse og fotobilleder som fra en rigtig arkitekt

- **Fotobillederne har fået rigtige byggedetaljer:** tagrender og nedløb, underbeklædning, murstik over vinduerne, dybere vinduesfalse, udelampe ved døren og gardiner i stue og værelser. Mursten er brændt forskelligt, og facaden er mørkere nederst, hvor regnen sprøjter op.
- **Nyt lys og ny have:** lavere sol, klarere himmel, blå time om aftenen, bede med planter, tætte træer med udskårne blade og et skel af træer i stedet for en flad horisont. Kameraet vælger den side af huset, der har dør og vinduer.
- **Vinduerne sættes som af en arkitekt:** nye huse får store glaspartier i stuen, vinduer på linje og over hinanden, og ingen lange tomme mure ud for opholdsrum. På et hus, du har tegnet, kan du skrive "Gør facaden flottere" eller trykke på knappen under Fotorealistiske billeder. Du ser før og efter.
- Billederne tager cirka dobbelt så lang tid at regne som før. Træer, bede og gardiner er pynt og står ikke på tegningerne.

## App v437 – Tegning: detaljerede komponenter, komponentark i tegningssættet og rigtige AutoCAD-filer
- **Frontstile:** glat, ramme (shaker), kassette, lameller eller glas på skabe, skydeskabe, kommoder, køkkener og vaskemøbler. Ses i 3D, vægopslag, arbejdstegning, foto og BIM.
- **Bordplader:** mørk eller hvid laminat, massiv eg, lys eller mørk sten og rustfrit stål.
- **Mere indhold:** bøjlestang og hylder i skydeskabe, sarg og runde ben på borde, skillevægge og rigtige skuffekasser i kommoder. Det hele står i skærelisten.
- **Med ord:** "sæt et køkken på 3 m med rammelåger og bordplade i sten", "giv skabet glaslåger".
- **Tegningssættet (PDF):** et ark pr. komponent med arbejdstegning og skæreliste (M-01 …), opskæringsplan (M-90) og beslag (M-99).
- **DXF fra AutoCAD/BricsCAD:** blokke (også i hinanden, drejet, skaleret og spejlet), polylinjer med buer, splines, ellipser og tekst læses nu. Slukkede lag og layout-faner springes over. DWG giver en forklaring i stedet for en fejl.

## App v435 – Tegning: priser, arbejdstegninger og komponenter i BIM
- **Pris på komponenterne** (Projekt → Skemaer → Stykliste): hele plader fra opskæringsplanen, massivt træ, kantbånd, beslag og hvidevarer. Priserne er vejledende, inkl. moms og uden arbejdsløn. Ret en pris, så gemmes den.
- **Arbejdstegning af hver komponent:** set forfra, uden låger med positionsnumre, fra siden og i isometri, med mål. Numrene passer til skærelisten. Kommer med på udskriften.
- **BIM-filen (IFC4):** komponenter har alle dele med form, farve og materiale i stedet for én kasse. Ens ting deler én type, og mål og valg står som egenskaber.
- Store bagplader deles, så de kan skæres af en standardplade.
- Hemmeligheds-scanningen er grøn igen: en falsk alarm på ordet "kampagnegruppe" er undtaget.

## App v438 – Tegning: hele projektet på ark, samlinger i 1:5 og kontrol mod BR18

- **Planer til håndværkerne**, en til hver opgave: *Målplan* (rummenes mål, dørenes plads i væggene, højder på åbninger og kontroldiagonaler), *Indretningsplan* (møbler med gangafstand og liste), *Gulvplan* (materiale, læggeretning, fald i vådrum og mængder med spild), *Loftplan* (lamper, røgalarmer, luft, forskalling og antal gipsplader) og *Afsætningsplan* (hjørner med koordinater og diagonaler). For hver etage.
- **Stuen vender mod syd** i nye huse, også i to etager. Før lå den mod nord. Huse, der allerede er tegnet, bliver ikke vendt.
- **Møblerne står frit for dørene:** køkken og senge blev før sat foran en dør i nogle huse.
- **Samlinger i 1:5** tegnet ud fra husets egne lag: sokkel og gulv, niveaufri yderdør, tagfod (også fladt tag), kip, vindue (bund, top og side), hjørne, indervæg mod ydervæg, vådrum og etagedæk. Hvert lag, hver membran og hver fuge har et nummer med forklaring.
- **Ét samlet sæt:** forside med nøgletal og tegningsliste. Cirkler på plan og snit har nummeret på det ark, hvor samlingen er tegnet.
- **Kontrol mod bygningsreglementet** med paragraf: døre, gange, dagslys pr. rum, varmetab, højde og skel måles på tegningen. Det, en tegning ikke kan afgøre (energiramme, tæthed, radon, statik m.m.), står som "Afklares".
- **Ret det for mig** gør for smalle døre og for små vinduer større. Kan fortrydes.
- **Nye huse overholder målene fra start:** gang 1,30 m, 900 mm døre til bad og toilet, entré over 1,0 m og vinduer nok til dagslyset. Beder man om mange rum på lidt plads, kan et rum stadig få for lidt lys; så siger kontrollen det.
- **Rettet:** soklen havde forskellig højde i facade, snit og 3D. Nu slutter den i gulvhøjde, 150 mm over terræn, overalt. Snittet viser sokkelblokke med isoleringskerne.
- **AutoCAD-filen (DXF) har hele projektet:** facader og snit med mål, koter og noter, tagplan, alle fagplaner og detaljer i 1:1 på egne lag, med tekster der kan rettes. Før var facader og snit kun omrids, målt fra midten af væggen.
- Kode: `lite/detaljer.js`, `lite/br18-tjek.js`, `lite/alle-sider.js`, tests `detaljer.test.js`.

## App v434 – Teknik: vedligehold, lydmåling og guidet fejlfinding
- **Vedligehold:** ny fane på hver ting. Jarvis foreslår opgaver ud fra manualen, du kan tilføje dine egne, og du får en påmindelse på dagen, hvis notifikationer er slået til. Det forfaldne står øverst i Teknik.
- **Logbog:** hvad der er lavet hvornår, og hvad det har kostet i alt.
- **Mål lyden:** hold telefonen til maskinen i 8 sekunder. Jarvis finder toner og rytme og sammenligner med, da den kørte normalt. Lyden bliver på enheden; kun målingen gemmes. Den viser en forskel, ikke en diagnose.
- **Led mig igennem:** fejlfinding én kontrol ad gangen, til fejlen er fundet eller udelukket. Så kan Jarvis lave planen.
- **Min ting:** kaldenavn, placering, serienummer, købsdato og garanti.
- **Rapport som PDF** og **QR-mærkat**, der åbner tingen i Jarvis, når du scanner den.

## App v433 – Tegning: stykliste med opskæringsplan, og 3D åbner hurtigere
- **Stykliste for komponenter** (Projekt → Skemaer → Stykliste, eller fra komponentens panel): hver del med antal, længde, bredde, tykkelse og materiale. Samlingerne er trukket fra, så målene kan saves efter.
- **Opskæringsplan** på plader på 2440 × 1220 mm med savsnit, kantbånd og udnyttelse. Træ drejes ikke på tværs af årerne.
- Beslag, hvidevarer og færdige dele tælles for hele huset. Hentes som CSV eller udskrives.
- **3D åbner hurtigere**: delene samles før første billede, grafikprogrammerne gøres klar i baggrunden, og "rejs dig"-bevægelsen varer højst 2 sekunder.
- Fotobilleder: valnød og eg i komponenter får årer som træ.

## App v432 – Tegningerne til byggeansøgningen er gået efter, ark for ark
- **Samme højder overalt:** på vinkelhuse og huse med tilbygning viste snit, facader og ansøgning forskellige højder. Nu er de ens, og snittet lægges aldrig midt i en væg.
- **Nyt ark A-02:** huset set mod skel med det skrå højdegrænseplan, arealer før og efter og regnestykket for bebyggelsesprocenten. Hele taget kontrolleres punkt for punkt.
- **Nyt ark A-50:** redningsåbninger, udgange, røgalarmer og dagslys for hvert rum. Mangler noget, siger tjeklisten det.
- **Læsbare tegninger:** større mål og rumnavne i 1:100, tagplan i ansøgningssættet, koter for fundament og åbninger, og højder målt fra terræn.
- **Tilbygninger:** nyt og eksisterende er tydeligt markeret på situationsplan og facader. Vinduer, der ville sidde bag tilbygningens væg, rykkes eller mures til, og Jarvis siger det.
- **Rettet:** vinduer oven i hinanden, ydermål som 15.999 mm, indervægge der gik ind i isoleringen, spær uden for taget på vinkelhuse, og nye huse fik ventilation som i 1975.

## App v431 – Tegning: vælg stedet om huset, og tegn som en arkitekt
- **Sted (ny knap i 3D):** vælg omgivelserne: Have, Luftfoto eller Frit. Luftfotoet lægges på jorden i rigtig størrelse, og træer sættes ind som et skøn.
- **Kun grunden:** huset vises på sin egen udskårne grund, skåret efter skellet.
- **Frit:** færdige steder (have, skov, mark, villavej, by og kyst), eller sæt selv træer, hæk, vej, sø, nabohuse, biler og personer ind. Tryk for at vælge, træk for at flytte.
- **Tegningens udtryk:** Virkelig, Arkitektmodel i hvidt eller Streg med blyant og let farve.
- **Dybde i materialerne:** fuger, tagsten, brædder og gulve har relief, og solen skinner ind gennem ruderne.
- **Rettet:** de bløde skygger i 3D var blevet hårde, efter at 3D blev gjort hurtigere.

## App v430 – Tegning: hurtigere 3D, og bestil komponenter med ord
- **Hurtigere 3D:** samme billede med cirka en femtedel af tegnekaldene (1.488 → 262 pr. billede på et testhus), og skyggerne regnes kun om, når noget er ændret.
- **Bestil med ord eller tale, uden AI:** "sæt et skab på 120 cm med 3 låger ind i entréen", "sæt en reol på hele væggen i stuen", "sæt to kommoder ind i værelset". Jarvis finder selv en plads, der ikke spærrer for døre og vinduer – og siger til, hvis der ikke er plads.
- **Ret med ord:** "gør skabet 80 cm bredt og sort", "giv reolen 6 hylder", "alle skabe skal være i eg", "fjern skabet i entréen".
- **Seks nye komponenter:** vinkelkøkken, skydeskab, vaskemøbel, modulsofa med chaiselong, seng og højbed.
- **Flere detaljer:** vask, armatur, kogeplade, ovn og emhætte i køkkenet, valg af greb, spejle, hynder og puder – i plan, 3D og vægopslag.

## Server – Jarvis udvikler sig selv bedre
- **Tænker sig om:** den gratis model, der skriver koden, får nu lov at tænke grundigt, før den svarer. Den stærkere Gemini Flash (ca. 20 gratis kald i døgnet) gemmes til selve koden og gennemgangen, og Jarvis bygger sine egne idéer om formiddagen, når kvoten er frisk. Loggen viser, hvilken model der skrev ændringen.
- **Finder selv rundt i koden:** søger efter de rigtige steder, før den retter, i stedet for at gætte på filnavne.
- **Bedre idéer:** finder fem, lader et ekstra par øjne vælge den bedste (eller sige nej til dem alle), ved hvad der allerede findes, og husker, hvad du har udgivet og afvist.
- **Lærer af sine fejl:** det, gennemgangen finder, følger med til næste forsøg.
- En model, der svarer for langsomt, prøves ikke igen i samme omgang (før kunne det bruge al tiden).

## App v429 – Tegning: komponenter med valgbare mål, og vælg flere i 3D
- **Komponenter med valgbare mål** (Indret → Egne komponenter): skab, reol, skuffemøbel, køkkenrække, køkkenø, bord, bænk og brændeovn. Ret bredde, dybde, højde, låger, hylder, skuffer, sokkel, bordplade og farve, eller vælg en færdig størrelse. De tegnes rigtigt i plan, 3D og vægopslag.
- **Ret alle af samme slags** på én gang, som en type i Revit. Gem din egen udgave under Egne komponenter.
- **Vælg flere i 3D:** tryk på ＋ ved det valgte (eller Shift + klik). Træk hele flokken, kopiér, drej, slet, eller tryk "Ens" for alle, der ligner.
- Rettet: en egen ting blev altid vist 90 cm høj i 3D, uanset den højde man havde skrevet.

## v428 – Teknik har fået sin egen del i menuen
- **Teknik og reparation** ligger nu for sig selv øverst under Værktøjer på telefon, iPad og computer: "Undersøg ting", "Find en fejl" og "Mine ting". Har du selv indrettet menuen, flyttes den én gang.
- "Find en fejl" går direkte til fejlfindingen på en ting, Jarvis kender. Teknik kan også vælges til bundlinjen (Tilpas menu).

## App v426 – Engineering Lab

- **Ny afdeling:** "Design en gearkasse på 3 kW, 1450 o/min, udveksling 5:1" i chatten, med tale eller på siden. Mangler der tal, spørger Jarvis. Gearkasse, stålbjælke, gitterspær, løftebuk og kabinet konstrueres uden AI; andre ting kan beskrives frit med AI.
- **Rigtig 3D:** eksakte flader, ikke billeder. Vælg, skjul, farv, mål afstand og vinkel, skær igennem, se som hologram eller CAD, og lad gearet køre.
- **Skil ad:** rækkefølgen findes ud fra geometrien og styres på en tidslinje. Giver også samlevejledning, og kollisioner findes.
- **Tegninger i målestok** (A0–A4): visninger, snit, eksploderet med numre, delark med mål og pasninger. De følger parametrene. PDF, DXF og SVG.
- **Beregninger med inddata, formel og kilde**, rammesimulering, materialer med kilde og otte frie beregnere.
- **Filer:** STEP, STL, OBJ, GLB, 3MF, Excel, CSV og hele projektet som ZIP. Versioner, fortryd, grene og noter.
- Alt er foreløbigt, til en fagperson sætter navn på. Hvad der mangler, står i `docs/ENGINEERING_LAB.md`.

## v425 – Jarvis husker, hvad I har talt om

- **Spørg til fortiden:** "Hvad sagde du om taget sidst?", "Hvad talte vi om i går?", "Find samtalen om hjemmesiden". Jarvis leder i alle samtaler, svarer ud fra dem og viser "Fra tidligere" under svaret. Et tryk åbner den gamle samtale ved selve beskeden.
- **Af sig selv:** er det samme projekt eller samme adresse, får Jarvis de uddrag med, der passer. Ellers sendes intet gammelt med.
- **Gætter ikke:** findes der intet, siger Jarvis det.
- **Den store søgning** (forstørrelsesglasset) finder nu selve beskederne, projekter, opgaver, dokumenter, filer og minder, kan styres med piletaster og Enter og kan spørge Jarvis direkte. Menuens søgning hopper også til beskeden.
- **Rettet:** den gamle samtalemenus udseende var kommet med tilbage ved en sammenlægning og blandede sig med den nye.
- Alt søges på enheden. Midlertidige samtaler er aldrig med. Kan slås fra under Indstillinger, Chatten.
- Kode: `lite/husk.js`, tests `husk.test.js` og `husk_ui.py`.
## App v424 – Tegning: byggetegninger fra alle sider
- **Ny side: Tegninger → Byggetegninger.** Plan, alle fire facader, tag og snit samlet ét sted. Skriv "vis huset i 2D fra alle sider" eller "lav byggetegninger" i Tegning.
- **Facader som i et rigtigt projekt:** modullinjer, målkæder for åbninger, moduler og ydermål, koter for terræn, sokkel, gulv, murkrone, kip og under- og overkant af hver åbning, mærker V1/D1 og nummererede materialenoter.
- **1:50 på rigtigt papir:** Jarvis vælger selv A3, A2 eller A1, så skriften kan læses. Taget er i 1:100.
- **Vindues- og dørtyper** tegnet i 1:20 med mål, antal, ramme og glas, og ark med vægtyper, signaturer og noter.
- **Hent** alt som PDF, én tegning ad gangen, eller én DXF til AutoCAD og BricsCAD, hvor tegningerne ligger ved siden af hinanden.
- **Kontrol:** Jarvis viser, hvad der er i orden, hvad der mangler, og hvad en fagperson skal gøre.
- Vinduerne til vægtyper følger det nye lyse udseende, og advarsler kan læses.
- Rettet: dørmærker lå oven på rumnavne, og rumhøjden stod oven i en væg på snittet.

## App v423 – Tegning: vægtyper lag for lag, som i Revit
- **52 færdige vægge** med materialer, isolering, tykkelse, U-værdi, vægt og cirkapris: hulmur, træskelet, beton, kælder, ældre mure, skillevægge, vådrum, lydvægge, lejlighedsskel og bærende vægge.
- **Hver væg kan have sin egen type.** Tryk på væggen → Vægtype. Ret materialer og mål lag for lag, og brug den på én væg, alle eller i andre tegninger.
- **Skriv det i stedet:** "108 tegl, 250 isolering, 100 letbeton", "skift alle ydervægge til træskelet med 245 mm isolering", "gør væggen mellem værelse 1 og bad til vådrumsvæg" eller "byg en lydvæg i stuen 3 m fra vest". Det virker uden AI, og AI'en kender også typerne.
- **Jarvis vælger selv:** Tegninger → Vægtyper → "Vælg selv" sætter vådrumsvægge, lyddæmpende vægge og vægge mod garage efter rummene.
- **Tegn med en type**, og vælg om målene på et rektangel er udvendige, indvendige eller midt i væggen.
- **Følger med overalt:** plan med mærker (Y1, I1), snit, 3D, varmetab, materialeliste, tegningssæt (ark D-03), hologram og BIM-fil.
- **Standardmål** på døre og vinduer. Kommandoen `VT` åbner vægtyperne.

## Webstudie 3: helt nyt udseende, og beskeder fra dine hjemmesider lander i Jarvis (app v420)

- **Siden fylder skærmen:** på telefonen er menuer og rammer væk, værktøjerne ligger nederst, og man retter ved at trykke på siden. "Redigér" og "Prøv" skifter mellem at rette og at bruge den.
- **Ny hjemmeside på et par minutter:** fortæl, hvad I laver, vælg mellem fem gennemførte udseender med dit eget navn på, og Jarvis skriver teksterne og laver billeder. Egne rettelser overskrives aldrig, og hele udseendet kan skiftes bagefter.
- **Forsiden** har billeder af alle skabeloner og dine projekter og er delt i Hjemmeside, App, Spil og Program.
- **Nye spil og programmer:** 3D-løber, Murbryder, Tilbudsprogram (moms, rabat, print) og Opgavetavle (træk kort). Jarvis bygger videre på dem i stedet for at starte fra en tom side.
- **Rettet:** effekten "Afslør" viste aldrig billedet, tegninger (.svg) kunne ikke ses i forhåndsvisningen, og kurven i webshoppen stod altid åben.

- **Beskeder fra siden:** kontaktformularen kan sende direkte til Jarvis. Du får en notifikation og kan svare på mail eller ringe med ét tryk. Robotter og misbrug stoppes, og kun ejeren kan læse beskederne.
- **Tal til Webstudiet:** mikrofon på forsiden og i chatten.
- **Fire nye animerede sektioner:** Stor forside, Rulle-historie, Rullebånd og Holdet.
- **Øverst i Værktøjer, også i en tilpasset menu:** Webstudiet sættes øverst én gang, selv om du har skjult eller flyttet "Kode". Det kan også vælges til bundlinjen.
- **Rettet:** store billeder i et projekt kunne forsvinde, når projektet blev delt mellem telefon og computer. Versionerne sendes ikke længere med, så projekter ikke bliver for store til at blive delt.

## v418 – Teknik: genkend, forstå og reparér ting

- **Ny side: Teknik.** Tag et billede, optag en video, eller tilføj en manual eller CAD-fil. Jarvis genkender tingen, finder dokumentation, beskriver delene, forklarer hvordan den virker, og husker det hele.
- **Ærlig genkendelse:** sikkerheden regnes ud fra beviser (læst typeskilt, mærke, dokumentation). Et gæt ud fra udseendet bliver aldrig til "Genkendt". Mangler der noget, siger Jarvis, hvilket billede der hjælper.
- **Hver oplysning har status og kilde:** efterprøvet, fra fabrikanten, flere kilder, én kilde, oplyst af dig, AI-antagelse eller forældet. Delnumre og specifikationer uden kilde vises ikke.
- **Fejlfinding:** mulige årsager, hvordan de skelnes, og en reparationsplan. Kun en kontrol, du selv har udført, kan gøre en fejl "Bekræftet". El, gas, kølemiddel, bærende dele og bremser henvises til en fagmand.
- **3D og CAD:** STL og OBJ kan drejes, skilles ad og måles. STEP, DXF, IFC og FreeCAD læses for dele, samling og mål.
- **Genbrug:** et kendt produkt søges ikke igen, tidligere reparationer tæller med, og chatten kan slå den tekniske viden op. Virker på alle dine enheder.

## Boligcases: tryk ind på hver case, hurtig eller detaljeret søgning, tabscases for sig (app v417)

- **Tryk på en bolig** for at se hele regnestykket: udbudspris, værdi i dag, renovering, handelsomkostninger, salgspris, fortjeneste, margin og maks. bud. Derunder fakta, byggeret, link til annoncen og knapperne Regn casen, Handlingsplan og Ejendomsdata.
- **Cases med fortjeneste står øverst.** Boliger uden fortjeneste ved udbudsprisen er samlet for sig og viser, hvor meget afslag de kræver.
- **Kort eller Detaljeret visning** med ét tryk (huskes).
- **Hurtig eller detaljeret søgning:** hurtig gennemgår de 30 billigste uden lokalplaner, detaljeret de 60 billigste med lokalplaner. Sig "hurtigt overblik over cases i …", eller vælg det på Bolig → Kort.
- Rettet: knappen Handlingsplan blev opfanget som en rettelse til en åben byggesag ("Kunne ikke rette sagen"). "Regn casen" virker nu også i chatten.

## App v416 – Tegning: vælg flere, som det skal være – og noter og mål på snit og facader
- **Vælg flere:** hold fingeren nede på en ting, eller tryk på ＋ ved det valgte. Tryk så på resten, eller træk en ramme. På computer: Shift + klik og Ctrl + A.
- Panelet er nu en smal bjælke, så planen kan ses, mens man vælger. Før dækkede det halvdelen.
- **Døre og vinduer** kan vælges, flyttes, slettes og rettes sammen. Et tryk på et møbel vælger møblet og ikke væggen ved siden af.
- **Træk det valgte** direkte. Vægge, der støder op, strækkes med, så rummene bliver ved med at være lukkede.
- Under Mere: alle ydervægge, indervægge, døre, vinduer eller møbler, "Alle som disse", stil på linje, fordel jævnt, og ret mål på alle valgte på én gang.
- **Snit og facader:** Note, Mål, Linje, Firkant og Sky direkte på arket. Punkterne fanger hjørnerne. Kommer med på udskrift og i tegningssættet, og for facader også i DXF.
- Rettet: et tal, man var ved at skrive i panelet, kunne forsvinde, når planen blev tegnet igen.

## Server – Selvudvikling: strengere og kommer i mål
- Jarvis gennemgår nu sine egne forbedringer kritisk, før de sendes til test, og kasserer dem, der ikke bliver gode nok.
- "Ret fejlene" læser den rigtige del af testloggen, og links i loggen forveksles ikke med kode, der skal hentes.
- Udgiv virker i ét tryk, også når andre ændringer er udgivet imens. Går en forbedring i stå flere gange, opgives den, så den næste kan komme til.

## v415 – Samtalemenu og projekter, tegnet om fra bunden

- **Projekter oprettes i en rigtig formular** inde i menuen: navn, type (byggesag, kunde, ejendom, firma, web og app, andet), det Jarvis skal vide, assistent og farve. Jarvis foreslår selv de samtaler, der hører til. Projekter kan rettes, fastgøres og slettes med Fortryd; samtalerne bevares.
- **Projektets filer bruges nu i samtalerne:** de afsnit, der passer til spørgsmålet, sendes med. Før lå filerne kun i den fælles viden.
- **Jarvis finder selv sammenhængen:** ligger flere samtaler om samme adresse spredt, tilbyder menuen at samle dem i et projekt med ét tryk. Nej tak huskes.
- **Udfyld ud fra samtalerne:** Jarvis læser samtalerne og udfylder kun de tomme felter. Det, du selv har skrevet, ændres aldrig.
- **Projektsiden** har spørgefelt og opgaver. Opgaver, der oprettes fra en samtale i projektet, lægges der også, og Jarvis kender de åbne.
- **Søgning med flere ord** finder samtaler, selv om ordene ikke står ved siden af hinanden. Farve og assistent er foldet sammen i formularen.
- **Faner:** Samtaler, Projekter og Arkiv, med én søgning på tværs. Projektets farve følger samtalerne i listen.
- **Om samtalen:** resumé, assistent, projekt, datoer, antal beskeder og filer.
- **Nyt i listen:** kladder, "Jarvis svarer", antal filer, arkivér, filtre for kladder og filer, piletaster og højreklik. Listen springer ikke længere til toppen, når den opdateres.
- **iPad på tværs og computer:** menuen kan låses fast ved siden af chatten.
- **Ny projektside.** Fejl ved fil-upload bliver stående (de blev slettet med det samme før).
- Kode: `lite/samtaler.js` (logik), `lite/samtaler-ui.js`, `lite/samtaler.css`.

## v414 – Styring virker på flere enheder
- **iPhone, iPad og Android:** Styring er prøvet i rigtig Safari og Chrome med rigtige tryk. På nogle Android-enheder kunne skærmen blive sort – det er rettet.
- **Mac:** Dobbeltklik fra telefonen virker nu. Mangler Mac'en en tilladelse, siger appen præcis, hvad du skal slå til.
- **Bedre besked:** Kan skærmen ikke vises, får du grunden i stedet for at vente. På en liggende tablet fylder skærmen ikke mere end vinduet.

## App v413 – Tegning: trim, forlæng og hjørne på frie streger, og hele DXF-filen kommer med
- **Trim** (Ret): tryk på det stykke af en streg eller firkant, der skal væk. Det klippes ved de nærmeste kryds med andre streger og vægge.
- **Forlæng** (Ret, ny): tryk på enden af en streg, så går den lige ud til det første, den rammer.
- **Hjørne** (Ret): tryk på to streger, så mødes de i ét punkt.
- **DXF-import:** før kom kun væggene med. Nu kommer inventar, installationer, skrå streger, cirkler og buer med som frie streger på lag med samme navne som i filen. Mål og skravering springes over, og meget store filer skæres ved 1.500 dele.

## SUCCESS MARKETING: hele LinkedIn med, og beskrivelser til Google

- **Hele LinkedIn-annoncer:** JARVIS opretter kampagnen og én annonce pr. variant på pause, i det dagsbudget du har godkendt. Målene Trafik og Kendskab.
- **LinkedIn-kommentarer i indbakken:** holdet foreslår svar, og du sender dem selv. Det kræver en ekstra app hos LinkedIn; guiden viser trinene.
- **Billeder og links på LinkedIn:** opslag kan få et billede, og et link vises med sidens titel og beskrivelse.
- **Del artiklen:** en artikel på hjemmesiden bliver til et LinkedIn-opslag med ét tryk. LinkedIn lader ikke andre programmer udgive LinkedIn-artikler.
- **Beskrivelser til Google:** en godkendt rettelse lægges på WordPress gennem SEOPress eller Rank Math. Bagefter tjekkes siden, og du får at vide, om den kan ses.
- **Rettet:** LinkedIn-opslag med parenteser, stjerner eller understreger kunne blive klippet over.
- **Rettet:** opslag til LinkedIn brugte en version af LinkedIns API fra november 2025. LinkedIn lukker en version efter cirka et år.
- **Rettet:** en annoncekonto, der ikke afregner i DKK, kan ikke længere starte annoncer, når testen har vist det.

## v412 – SUCCESS MARKETING: nyt design fra bunden

- **Nyt logo:** et S af ét blankt guldrør, tegnet i 3D. Det ligger i appen, på hjemmesiden og som ikon.
- **Bureauet står forrest:** øverst navn, logo og en guldmegafon med feltet, hvor du skriver dit mål. Derunder resultaterne. Kunden vælges i et lille felt.
- **Telefonen først:** bureauet fylder hele skærmen med sin egen menu i bunden: Forside, Kalender, Opgave, Indbakke og Mere. Pilen øverst går tilbage til JARVIS.
- **Forsiden viser det, der venter på dit ja,** som det rigtige opslag med knapperne under. Derefter: det, der mangler et skub, og de næste syv dage.
- **Danske navne** på alle sektioner, og formularer fylder først, når du åbner dem.
- **Ny hjemmeside** i samme stil.
- **Rettet:** begyndte man på næste opslag i kalenderen, mens det forrige blev gemt, kunne teksten forsvinde.

## v422 – Tegning: levende 3D, forside og fremvisning

- **Lyst udseende:** Tegning er nu hvid og lys hele vejen rundt – også top, menu og dok, mens du er i Tegning.
- **3D som et arkitektbillede:** når billedet står stille, bliver lyset regnet færdigt med bløde skygger og dybde i hjørner, under tagudhæng og under møbler. En langsom enhed beholder det almindelige billede.
- **Huset står i en have:** rigtige træer, hæk, bede langs murene, himmel med skyer og horisont. Det er kun pynt og er aldrig med i tegninger eller mængder. Er der hentet en rigtig grund, bruges den i stedet.
- **Indenfor:** møbler med runde hynder og kanter, fodlister, hvide døre med greb og blødt lys fra loftet.
- **Huset rejser sig fra planen**, når du går fra Plan til 3D.
- **3D i hjørnet af Plan:** følger med, mens du tegner. Slået til på iPad; på telefon trykker du på terningen.
- **Plan: Enkel, Med mål eller Teknisk.** Møbler har farver, og væggene kaster skygge. Telefonen starter i Enkel, hvor huset fylder skærmen.
- **Projekt har fået en forside:** stort billede af huset, ring med hvor meget der er på plads, næste skridt og m² fordelt på slags rum.
- **Vis frem:** fremvisning i fuld skærm med billeder ude og inde, plan, facader og tal. Billederne kan gemmes.
- **Stilarter i Design** vises på dit eget hus.
- **Studie** i 3D (under Vis): huset på en ren, lys flade uden have.

## v412 – SUCCESS MARKETING: ét login og levende kalender

- **Forbind konti med ét login:** tryk Forbind ved Facebook og Instagram, LinkedIn, Meta Ads eller WordPress, log ind, og vælg side. Første gang hos Meta og LinkedIn registreres en app; guiden viser trinene. Appen advarer, før et login udløber.
- **Kalender:** træk opslag til en ny dag eller et nyt tidspunkt med mus eller finger, skift mellem måned og uge, og opret på dagen. Holdet kan skrive opslaget eller planlægge ugen.
- **Indbakke:** kommentarer fra Facebook og Instagram samles ét sted. Holdet foreslår svar, og du sender dem selv.
- **Hele annoncer:** er felterne udfyldt, opretter JARVIS hele annoncen hos Meta eller Google på pause. Penge bruges først, når du trykker Start, og aldrig over dine lofter.
- **Forhåndsvisning:** se opslaget, som det cirka ser ud på Facebook, Instagram og LinkedIn, mens du skriver.
- **Genveje:** skriv fx "kalender" i feltet øverst for at hoppe derhen. Overblikket har fået en graf.
- **Dynamisk flade:** kun det ændrede tegnes om, tal tæller op, og du ser, hvem der arbejder. Leads trækkes mellem trin i CRM.
- **Klar til eget domæne:** siden kan udgives alene med appen under `/app/`. Se `docs/SUCCESS_MARKETING.md`.
- **Sikkerhed:** serverens log skriver ikke længere adresser med nøgler i.

## App v410 – Jarvis udvikler sig selv
- **Selvkørende udvikling** (System → Udvikling, øverst): Jarvis finder selv forbedringer på din ønskeliste, på GitHub og på nettet, bygger dem, retter testfejl og giver besked, når de er klar. Højst én ny i døgnet og højst tre, der venter på dig. Skriv et mål, tilføj ønsker (også GitHub-links), eller tryk "Find og byg en forbedring nu".
- **"Udgiv selv"** er slået fra. Slår du det til, udgives dine egne ønsker uden dit tryk, når alle tests er grønne. Idéer og kode fra GitHub og nettet og ændringer i sikkerhedsfiler venter altid på dig.
- **Selvændring virker nu med de gratis modeller:** Jarvis vælger en model, der kan rumme opgaven, og skifter selv til den næste, når ét loft er nået. Store filer (style.css er over 700 kB) vises som uddrag, og Jarvis kan bede om at se mere.
- "Hent nyeste fra main" klarer, at andre ændringer også har hævet app-versionen.
- Fejl vises med årsag og gemmes i loggen. Ryger forbindelsen undervejs, venter appen på, at serveren bliver færdig.
- `/api/cron/selftest-selfdev` prøver hele vejen mod rigtig GitHub og AI og lukker prøven igen.

## App v409 – Tegning: flere professionelle værktøjer, L-formede rum og carport på stolper
- **Bue** gennem tre punkter, **vinkelmål** i grader og **revisionssky** (Tegn-menuen). Kommandoer: BU, VM, SKY.
- **Revisioner som i Revit:** giv skyen et bogstav og skriv, hvad der er ændret. Listen med bogstav, dato og tekst kommer over titelfeltet på tegningen.
- **Parallel, række og spejl** på det, du har tegnet: knapper i panelet, eller skriv `o 300`, `ar 4x500`, `mi`, `ro`, `co 500` med delen valgt.
- Skravering viser arealet, og en bue viser radius og længde.
- **L-formede rum:** "tegn en L-formet stue på 6 x 5 m med hak på 2 x 2 i nordøst". Uden hjørne vælger Jarvis det, der koster færrest døre, vinduer og møbler, og flytter et vindue, der sad i hakket.
- **Carport på stolper:** åbne fag i fuld højde hele vejen rundt, også i 3D. "…med skur" giver et lukket skur bagest med dør.
- Frie streger og noter kan ses på både lyst og mørkt papir.
- Rettet: på iPad nåede Tegn-menuen ned under skrivefeltet.

## Boligcases bliver færdige, også når Plandata ikke svarer (app v408)

- Gennemgangen ventede på lokalplan-opslag hos Plandata for hver bolig og løb tør for tid ("Serveren svarer ikke"). Nu laver den ét prøveopslag: svarer Plandata ikke, regnes byggeretten efter BR18's standard. Ellers bruges højst 8 sek. pr. opslag og 60 sek. i alt.
- Resultatet fortæller, hvad der måtte undværes (markedstal, lokalplaner).
- Når Jarvis selv henter boligerne for et postnummer, dækker området hele postnummeret (12 km) i stedet for 3 km fra midten.

## v407 – Leads i stor skala

- **Direkte fra CVR-registret:** med et gratis login henter Jarvis firmaer ud fra branche, område, antal ansatte og startdato, fx nystartede firmaer den sidste måned. Reklamebeskyttede hentes slet ikke.
- **Op til 100 firmaer ad gangen**, i en by, et postnummer, en landsdel eller hele landet. CVR, kort og websøgning slås sammen uden dubletter.
- **Daglige søgninger:** sæt hak ved "Søg igen hver dag", eller sig "find tandlæger i Viborg hver dag". Jarvis finder kun nye og undersøger de bedste.
- **Alle dine firmaer på én liste** med søgning, filtre og "Hent til Excel".
- **Mailudkast** skrives sammen med undersøgelsen, og sælger du hjemmesider, sammenlignes firmaets side med andre i samme branche.
- **Rettet:** overskrifter fra jobopslag og artikler kunne ende som firmaer.

## App v406 – Tegning: tegn frit, egne lag og komponenter – og adressen virker for carport og skur
- **Tegn** (ny knap): linje, firkant, cirkel, note med pil, skravering og "Skravér et rum" med ét tryk. Farve, stregtype, tykkelse, mønster og afstand kan rettes, og punkterne kan trækkes. Kommandolinjen kender LI, FR, CI, NO, SK, SR og KO.
- **Egne lag** (Lag): opret, farv, skjul og lås. Hver etage har sine egne streger; lagene er fælles.
- **Egne komponenter** (Indret): markér vægge, møbler og streger og gem dem, eller lav en ting med egne mål. Ligger klar i alle tegninger.
- Det hele kommer med på papir og i DXF på egne lag.
- **Adresse på carport, skur og anneks:** det rigtige hus hentes fra kortet, og bygningen stilles ved siden af. Vælg side med ét tryk. Før læste Jarvis carporten som huset og gav op.
- Mangler skellet, siges den rigtige årsag (fx at Datafordeler-nøglen ikke er sat ind).
- Rettet: værktøjsmenuen på telefon lå bag panelet, så "Rumtekst" ikke kunne trykkes.

## Forsiden på telefonen

- Hovedknappen står altid over menulinjen, også på korte skærme: kuglen giver plads.
- Får telefonen ny kode, men gammelt udseende fra sit mellemlager, henter Jarvis selv udseendet frisk i stedet for at vise en ødelagt forside.
- Skrivefeltet på forsiden er stort nok til, at iPhone ikke zoomer ind på siden.
- Kuglen skifter farve med det samme, når "Reducer bevægelse" er slået til, og den tegnes ikke forfra, hver gang adresselinjen glider væk.

## Forsiden i stationer, dine steder og svar til agenter ved kernen

- **Stationer:** kortene er delt i Overblik, Penge, Agenter, Indbakke og Mine kort. Du ser én ad gangen, og "Alt" viser dem alle. En rød prik viser, hvor noget kræver dig. Forsiden er blevet omkring halvt så lang.
- **Dine steder:** Jarvis lægger mærke til, hvad du bruger, og stiller dine mest brugte sider og værktøjer forrest i genvejene, øverst i menuen og i søgningen. Gemmes kun på enheden og kan slås fra under Rutiner.
- **Søgningen finder alt:** alle værktøjer i menuen kan nu findes og åbnes fra søgningen øverst. Emojis er skiftet ud med streg-ikoner.
- **Svar agenten ved kernen:** venter en agent på dit ja til noget med lav risiko, kan du godkende eller afvise direkte på forsiden. Høj risiko skal stadig ses igennem først.
- Gælder telefon, iPad og computer.

## Forsiden er et cockpit

- **Kernen i 3D:** ringene ligger i hver sin vinkel og drejer om en lysende midte. Træk med fingeren for at dreje den.
- **Rigtige tal ved kernen:** omsætning, udestående, opgaver, agenter, mail og vagter. Tryk på et tal for at åbne siden bag det. Findes et tal ikke, vises det ikke.
- **Tal med Jarvis på forsiden:** tryk på kernen og tal. Det, du siger, og Jarvis' svar står lige under kernen. Skriver du i feltet, kommer svaret samme sted.
- **Jarvis gør mere selv:** mangler en vagt folk, foreslår Jarvis en, der er fri den dag – ét tryk sætter vedkommende på, og du kan fortryde. Forfaldne fakturaer: Jarvis skriver rykkerne som udkast og sender intet.
- **Kortene** er blevet til instrumentpaneler, og genvejene er én række i stedet for ni fliser. Nøgletal-kortet er væk fra forsiden, fordi tallene nu står ved kernen.

## Din dag og ny forside

- **Reaktoren:** kuglen på forsiden har fået en ring med ét segment for hver ting i din dag. Det, du har klaret, er tændt. Tryk på et segment for at se tingen.
- **Ny kerne:** kuglen er nu en linse af glas med ringe i flere dybder og en lysende midte. Ringene åbner sig, når Jarvis lytter, løber hurtigere, når den tænker, og sender bølger ud, når den taler. Den er også det nye logo i toppen.
- **Én ting ad gangen:** det vigtigste står stort med ét tydeligt svar, fx Færdig, Se regningen eller Sæt en på. Stryg til siden for den næste.
- **Lyset følger dagen:** cyan, når der er ro, guld, når noget skal ske nu, og rødt, når noget er for sent.
- **Siden "Din dag":** Vigtigst nu, Længere fremme og Klaret i dag. Find den i menuen, eller skriv "åbn min dag".
- **Læs op** og **Læg min dag**, hvor Jarvis lægger en plan ud fra det, der står i overblikket.
- Flyt en opgave til i morgen, skjul en ting for i dag, eller vis mindre af den slags. Du kan fortryde lige bagefter.
- Bygget af rigtige data og faste regler. Ingen AI gætter, og et tryk sender aldrig noget.

## App v405 – Tegning: skriv adressen, og tegn på den rigtige grund
- **Fra adresse** (nålen øverst i Tegning): skriv adressen, så kommer luftfotoet. "Find selv" lader Jarvis finde bygningerne; under "Jeg vælger" trykker du på taget eller trækker en kasse om det. Vælg gerne flere, og sæt om det er hus, garage, carport eller skur.
- **Markeringen rettes ind:** en løs kasse drejes og flyttes, til den følger tagets kanter. Hjørner og sider kan trækkes bagefter, og alt kan fortrydes.
- **Tegn på grunden:** arket er grunden i stedet for et uendeligt lærred. Slå det og luftfotoet til og fra under Lag. Mangler skellet, tegner du grunden på luftfotoet.
- Tegn huset, start en tom tegning på grunden, eller læg grunden om den tegning, du har. Den gamle tegning bliver liggende under Alle projekter.
- **Rettet:** på telefon dækkede "+" for Lag-knappen i Plan.

## v404 – Styring: se og styr dine computere fra telefon, tablet og computer
- **Ét kontrolcenter:** Siden Computer er blevet til Styring. Se computerens skærm live, tryk, skriv, rul og zoom – og giv ordrer med stemmen.
- **Fortsæt overalt:** Start på telefonen, følg med på tabletten, og tag styringen på computeren. Opgaver, agenter og godkendelser er de samme alle steder.
- **Windows og Linux:** Hjælperen virker nu også dér, og en server i skyen kan få sin egen virtuelle skærm.
- **Nødstop, pause og rettigheder:** Stop alt med ét tryk, sæt opgaver på pause, og vælg pr. computer, hvad Jarvis må.
- **Filer:** Hent, læg op, omdøb og ryd op i de mapper, computeren deler.

## v403 – Ny samtalemenu: overskuelig, hurtig at finde rundt i, og flere funktioner

- **Nyt udseende:** Hver samtale viser nu, hvilken assistent den er med (ikon), titel, et kort uddrag af det seneste svar og tidspunktet. Den samtale, du er i, er markeret med en streg. Værktøjskald og tabelstreger vises ikke længere som uddrag.
- **iPad og computer:** Menuen er bredere (380–400 px i stedet for 304), og baggrunden bag den er ikke længere sløret, så man kan se, hvor man er. Stryg til venstre eller tryk Esc for at lukke den.
- **Find ting:** Søg i både titler og selve beskederne – resultatet viser et uddrag med søgeordet fremhævet. Enter åbner den første. Filtrér efter assistent (fx Bygningskonstruktør eller Programmør). Projekter kan foldes sammen, og den tomme projekt-boks fylder ikke længere.
- **Nye funktioner:** Omdøb direkte i rækken, "Gem som tekst" (download samtalen), "Vælg" for at fastgøre, flytte eller slette flere på én gang, og slet med **Fortryd** i stedet for "Er du sikker?". Hold fingeren på en samtale for at få menuen.
- Ny browsertest (`drawer_ui.py`) på iPad, telefon og computer.

## Boligcases: Jarvis henter selv alle boligerne til salg fra Boliga (app v401)

- Boligsidens og Boligas hjemmesider spærrer robotter ude (Cloudflare). Det respekterer Jarvis. Deres åbne data virker derimod: Jarvis henter nu selv alle boligerne til salg i postnummeret fra Boliga, med Boligsiden som reserve og EDC's søgeside i serverbrowseren til sidst.
- Ved mange boliger gennemgås de 60 billigste pr. m² grundigt (lokalplan, byggeret, renovering, maks. bud). Koordinaterne følger med, så adresseopslagene springes over.
- Er Danmarks Statistik nede, beregnes områdets m²-pris ud fra udbudspriserne (median −4 %), og det står på kortet.
- Kortet centreres på det fundne sted (før kunne det ende over Kiel).

## v411 – Tegning: ny navigation og nyt udseende

- **Én bjælke i stedet for tre rækker menu** på telefonen. Titlen er en menu: tryk på den for at skifte side, og på ‹ for oversigten.
- **Tegninger** åbner som et galleri med rigtige miniaturer af plan, snit, facader, tag, el, kloak og vægopslag. **Projekt** åbner med nøgletal for huset.
- **Find eller spørg** (Ctrl/⌘ K): ét felt, der finder alle funktioner, tegninger, værktøjer, møbler, filer og projekter – også med stavefejl. Skriver man en sætning, får Jarvis den som besked. Menuen ⋯ med 17 linjer er væk; alt ligger her i grupper.
- **Lyst papir i Plan**, så vægge, gulve og møbler er nemme at se. Slås fra under Lag.
- På telefonen sidder ＋ Indsæt nede ved tommelfingeren (den dækkede før knappen Lag).
- Roligere sider: nøgletal i én stribe, ens knapper, og cm-mærker ved trange steder vises først, når man zoomer ind.

## App v400 – Tegning: ikke kun huse, og meget mere at rette i
- **Tegn hvad du vil:** badeværelse, toilet, køkken, værelse, kontor, butik, lager, lejlighed, skur, garage, carport, anneks, drivhus, sauna m.m. "Tegn et badeværelse på 2,4 x 2,5 m med badekar og to vaske" virker i chatten, med tale og i Tegning, uden AI. Eller vælg under ⋯ → Tegn noget nyt.
- **Præcise mål:** rum får de indvendige mål, du siger, og små bygninger de udvendige. Før blev et bad på 2,4 x 2,5 m til 2,4 x 3,6 m med sadeltag. Et rum inde i en bygning har nu hverken tag, facader eller have.
- **Vægopslag** (Tegninger): hver væg i rummet set lige på med fliser, inventar, døre, vinduer og mål, og hvor brede kantfliserne bliver. Kan udskrives.
- **Skemaer** (Projekt): alle vægge, døre og vinduer, rum og inventar i tabeller. Ret et felt, eller sæt flueben ved flere og ret dem på én gang. Kan hentes til Excel.
- **Markér flere** (Vælg): ramme som i AutoCAD – mod højre det, der er helt inde, mod venstre alt, den rører. Flyt, kopiér, drej, slet, og ret tykkelse og højde samlet.
- **Døre:** vend hængsel og åbningsretning, og vælg dobbeltdør, skydedør eller foldedør. **Vægge:** egen højde (halvvæg) og bærende/ikke bærende.
- Den tegning, du har åben, bliver liggende under Projekter, når du tegner noget nyt.
- Firkantede rum måles nu præcist til væggens inderside i hele Tegning (før op til 5 cm for lidt).

## v399 – Bed Jarvis ringe: mad, bord, tid eller hvad som helst

- Sig eller skriv det bare: "bestil to pizzaer hos Napoli i Viborg til kl. 18", "book en tid hos frisøren på fredag".
- Jarvis finder selv nummeret, siger hvad den vil gøre, og ringer af sig selv. Du har 8 sekunder til at sige "stop". Er noget usikkert, spørger den først.
- Ved du ikke hvor, finder Jarvis nogle steder i byen, du kan vælge imellem.
- Svaret kommer ind i samtalen, når opkaldet er slut.
- Overtakserede 90-numre ringes aldrig op.

## v399 – Jarvis undersøger firmaerne til bunds

- Finder du firmaer, undersøger Jarvis selv hvert enkelt bagefter, ud fra **hvad du sælger**. Den siger til, når den er færdig.
- **Sælger du hjemmesider:** deres side måles (mobil, fart, Google, alder, booking), læses og ses på et skærmbillede.
- **Sælger du rengøring:** lokaler, afdelinger, åbningstider, ansatte, hygiejnekrav, og om de søger rengøringshjælp.
- **Alt andet:** tegn på behov, og hvem der bestemmer.
- Hvert fund har et link til, hvor det står. Påstande, der ikke kan findes i kilden, bliver smidt ud.
- Fundene bruges i score, talemanus og mailudkast. Sig "undersøg <firma>" eller "undersøg alle mine leads".

## Boligcases: ingen ventetid på Danmarks Statistik, og Jarvis henter selv boligerne (app v398)

- Gennemgangen af et område ventede for længe på markedstallene fra Danmarks Statistik, så appen sagde "Serveren svarer ikke". Nu venter den højst 15 sekunder og fortsætter uden markedstal.
- En gammel boligliste fra et andet område forhindrede Jarvis i at hente boligerne selv. Nu henter den, når området er nyt, og bruger aldrig et andet områdes boliger.

## v397 – SUCCESS MARKETING: et marketingbureau inde i JARVIS

- **Sig målet:** "Jarvis, start en kampagne i Midtjylland, der skaffer 20 erhvervskunder". Det virker i chatten, i tale og på siden SUCCESS MARKETING. Marketing Director laver planen og deler den ud til 15 medarbejdere.
- **17 sektioner i sort og guld:** overblik, kampagner i ti faser, opslag, kalender, billeder, SEO, annoncer, leads, CRM, mail, analyse, konkurrenter, dagsplan og regler.
- **Flere virksomheder:** hver virksomhed har egne data, konti, regler og lofter. Serveren holder dem adskilt og afviser forespørgsler på tværs.
- **Du bestemmer:** nye virksomheder starter på niveau 1, hvor alt godkendes. Annoncekroner kræver altid dit ja. Nødstop virker for én eller alle virksomheder.
- **Mail kræver samtykke**, og hver mail har et afmeldingslink. Fundne leads får aldrig mail automatisk.
- **Egen hjemmeside og logo:** `success-marketing/`.
- **Godt at vide:** udgivelse og tal kræver, at du forbinder virksomhedens egne konti under Settings. Mangler et tal, står der "Ingen data". Status for hver integration står i `docs/SUCCESS_MARKETING.md`.

## Webstudie 2: peg på siden og ret den, animationer, sektioner og stil (app v396)

- **Let at finde på telefonen:** før hed det "Kode" og lå langt nede. Nu hedder det Webstudie, ligger øverst i Mere i gruppen "Web og apps" og har en genvej på forsiden.
- **Sektion:** 12 færdige sektioner (bl.a. før/efter, priser, galleri, tidslinje, spørgsmål og svar, kontakt), der sættes ind uden AI og bruger sidens egne farver. Alle tekster er tydelige pladsholdere.
- **Stil:** 10 farvetemaer, 6 skrifter og 3 slags hjørner skifter hele siden med ét tryk og kan altid tages af igen.
- **Byg efter et billede:** vælg et skærmbillede eller en skitse; farverne måles i billedet, og opbygningen læses af billed-AI'en.
- **Sider:** ny side med samme top og bund, automatisk i menuen; titel og Google-beskrivelse pr. side.
- **Fortryd og gentag**, forskelle linje for linje mellem versioner, søg og erstat i alle filer, fart og ventetid på animationer og en vejledning til eget domæne.
- **Rettet:** "Fortryd denne ændring" kunne gå tilbage til en forkert version, når der var mere end 20 versioner.

- **Peg og ret:** tryk på en tekst, et billede eller en knap i forhåndsvisningen, og ret tekst, farve, størrelse, link, billede eller rækkefølge med det samme. Det kræver ingen AI. Du kan også bede Jarvis ændre netop dét element.
- **Animér:** 21 effekter og en knap, der sætter bevægelse på hele siden. Virker uden AI og på GitHub Pages, og følger telefonens "Reducér bevægelse".
- **Tjek:** siden åbnes som en telefon og får en karakter for mobil, søgemaskiner, tilgængelighed og fart. Simple mangler rettes med ét tryk.
- **Browserlinje** med adresse, frem, tilbage og fuld skærm. Siden bliver stående samme sted, når den opdateres.
- **Tre nye skabeloner:** Premium med animationer, 3D-side og Mobilapp.
- **AI-udvikleren retter store filer med små udskiftninger** i stedet for at skrive hele filen igen. Det er hurtigere, og andet indhold går ikke tabt.
- **Billeder fra telefonen** gøres selv mindre i stedet for at blive afvist over 600 KB.
- **Rettet:** en ny opgave fra chatten kunne overskrive det projekt, der sidst var åbent.
- **Rettet:** forhåndsvisningen kunne blive ved med at være blank på telefon i nye Chrome-udgaver, og kodefeltet viste ingen kode.
- Webstudiet står nu øverst under Web, apps og kode, og forsiden siger tydeligt til, når GitHub-nøglen mangler.

## v395 – Ny etage på vinkelhuse

- **L-, T- og U-huse kan få en 1. sal med trappe og egne rum.** Etagen lægges over husets største del. Fløjene bliver i ét plan og beholder deres egen tagform, som slutter mod husets mur.
- **Alle tegninger følger med:** planer, facader, snit, tagplan, spær, 3D og fotobilleder.
- **Siger ærligt nej**, når fløjens tag ville ramme taget på 1. sal, når et vindue sidder lige dér, hvor etagen skal slutte, og når huset har skrå vægge.
- **Rettet:** etageareal og rumfang talte garage, udestue og fløj med på alle etager. Bebygget areal i sagsmappen kunne være for stort på vinkelhuse (hele firkanten om huset) og for lille på huse med udestue. Muren over en udestue eller garage blev hvid på fotobilleder.
- Rettet: efter v391 blev sideskiftets klasse hængende, når chatten åbnede uden animation. Nu ryddes den altid.

## v394 – Bordet, tegninger og huse følger med mellem telefon, iPad og computer

- **Bordet deles:** Det, du har fået frem på Bordet (tegninger, grafer, dokumenter, huse, billeder), lå kun på den enhed, hvor du sagde det. Nu følger felterne med til dine andre enheder, og Bordet tegner sig selv om, når der kommer nyt.
- **Tegninger og 3D-huse deles:** Husprojekter fra Tegning og Bordet blev kun gemt på enheden. Nu følger de med, så et hus tegnet på telefonen kan åbnes på iPad'en.
- **Mere robust deling:** Fejlede én samling (fx opgaverne), stoppede delingen af alt det efterfølgende – også samtalerne. Nu fortsætter resten, og linjen nederst i samtalemenuen siger, hvad der fejlede.
- **Fejlsøgning:** Når appen åbnes, sender den (højst hvert 10. minut) en lille rapport til din egen server om, hvor mange samtaler, felter på Bordet og tegninger enheden har, og om noget fejlede. Kun tal, aldrig indhold – så kan vi se, om en enhed halter bagefter.

## "Find de bedste cases i 8600 Silkeborg" virker (app v393)

- Chatten valgte markedstal (Boligmarked) i stedet for at gennemgå boligerne. Nu går "cases" + by/postnummer altid til områdegennemgangen, som selv henter boligerne til salg. Det gælder, også når AI'en vælger forkert.
- Markedstal fra Danmarks Statistik prøves op til tre gange, når forbindelsen fejler, og fejlbeskeden er forståelig.

## Serverbrowser: Jarvis læser sider med JavaScript uden E2B (app v392)

- **Ny serverbrowser (Obscura, open source):** sider, der kræver JavaScript, eller som afviser en almindelig hentning, vises nu automatisk på serveren, når Jarvis læser dem (alle agenter, research, jobannoncer, overvågning). Det kræver hverken E2B eller din Mac.
- **Browser-agenten** kan læse sider og tage skærmbilleder på serveren. Klik og udfyldning kører stadig på skycomputeren eller Mac'en.
- **Boliganalysen:** "find de bedste cases i 8800 Viborg" henter nu selv boligerne til salg (Boligsiden, så Boliga), uden at du skal bruge bogmærket. Opfølgninger genbruger listen. Afviser siden, siger Jarvis det.
- **System-siden** viser serverbrowserens status.
- Kun læsning og ærlig: robots.txt respekteres, ingen stealth, ingen login og ingen kontooprettelse.

## v391 – Ingen blank side, når en samtale åbnes på iPad og Mac

- **Rettet:** Når en samtale blev åbnet eller tegnet om, gled ALLE beskeder ind på én gang, og hele siden tonede frem, samtidig med at chatten sprang ned til sidste svar. Det kan Safari (iPad og Mac) ikke følge med til, så siden stod blank, til man selv rullede. Nu står de gamle beskeder stille, og kun nye beskeder glider ind. Chatten tones heller ikke frem, når man skifter til den.
- **Fejlsøgning:** 3 sekunder efter at en samtale er åbnet, sender appen (højst hvert 10. minut) en lille rapport til din egen server om, hvor chatten står: skærmstørrelse, rulleposition og om sidste besked er synlig. Den indeholder kun tal, aldrig hvad der står i samtalen.

## v390 – Telefon: ring for mig, svar for mig og dit eget call center

- **Ny side: Telefon** (Menu → Dig, eller sig "åbn call center").
- **Ring for mig:** bestil bord, bestil tid, flyt eller afbestil. Du ser opkaldet, før der ringes, og får svaret på dansk med en knap til kalenderen. Er tiden optaget, siger Jarvis kun ja til en anden, hvis du har givet lov.
- **Svar for mig:** Jarvis tager telefonen, når du ikke kan, tager imod besked og sender den som notifikation.
- **Call center:** ringeliste med de bedste firmaer øverst, ét tryk for at ringe, talemanus, og "Hvordan gik det?". Dem, du ikke fik fat i, kommer igen på et andet tidspunkt.
- **Bedre leads:** op til 25 ad gangen, flere brancher på én gang og større omkreds. Jarvis læser firmaernes hjemmesider og vurderer, hvem der har brug for det, du sælger. Fjernede firmaer kommer ikke igen.
- **Rettet:** et lead kunne få telefon, mail og reklamebeskyttelse fra et helt andet firma, når CVR kun fandt et navn, der lignede. Dine egne konkurrenter kunne også få høj score.
- **Rettet:** leads fulgte ikke med mellem telefon, iPad og computer.
- **Eget dansk nummer via Twilio** virker nu ved opkald (nøglen blev ikke sendt med før).
- **Godt at vide:** Jarvis' AI-stemme ringer ikke op og sælger uden samtykke (markedsføringslovens § 10). Nye firmaer ringer du selv til.

## v389 – Ny etage på et hus, du allerede har tegnet

- **"Læg en etage ovenpå med tre værelser og et bad":** Jarvis finder selv en plads til trappen i stueplanet, hvor døre og gangplads bliver fri, og lægger 1. sal rundt om den med gang, bad og værelser. Stueplanet bliver stående. Menuen Etager gør det samme.
- **Du ser før og efter**, før det udføres. Siger du "fjern 1. sal", gemmes planen, så den kan komme igen. "Lav en ny plan til 1. sal med fire værelser" lægger rummene om.
- **Garage og udestue** bliver i ét plan.
- **Trappehullet er stiplet på planen af 1. sal.**
- **Rettet:** en trappe, der var drejet 90 eller 180 grader, gik den modsatte vej i 3D af pilen på tegningen.
- **Godt at vide:** virker på rektangulære huse. Vinkelhuse og 2. sal får stadig en kopi, og det siges. Om huset kan bære en etage mere, skal en ingeniør vurdere.

## 388 – Bordet laver alt om til alt, af sig selv

- **Sig det, som du vil:** "jeg vil gerne have den i 3D", "lav en plakat ud af den", "vis det som en tabel", "den skal kunne printes". Før virkede kun bestemte sætninger.
- **Alt kan blive til alt:** tegning, 3D-model, hologram, film, PDF, plakat, præsentation, graf, tabel og punktliste. Indholdet følger med.
- **Den skifter selv:** får en tegning et mål ("den skal være 10 cm høj"), eller vil du se den bagfra, bliver den til en rigtig 3D-model.
- **Hologram af alle 3D-modeller:** "vis den som hologram".
- **Lærredet:** 3D giver nu den rigtige model og ikke længere den tykke tegning.
- **Færre "sig det igen":** kan AI'ens svar ikke bruges, prøver Jarvis selv en gang til.

## v386 – Huse i to etager med trappe, og fotobilleder med sne og regn

- **Beskriv et hus i to etager, og hver etage får sin egen plan:** entré, køkken, stue og toilet nede, værelser og bad ovenpå. Før var 1. sal en kopi af stueplanen med et ekstra køkken og ingen trappe.
- **Trappen passer sammen:** den starter i entréen, har trin på højst 20 cm, hul i etagedækket og ender ved gangen ovenpå.
- **Garage på et hus i to etager** er kun én etage høj.
- **Indret** møblerer begge etager og lader trappen stå.
- **Rettet:** væggen manglede mellem vinduer, der står forskudt over hinanden. Garage og udestue fik mure i to etagers højde i 3D. På iPad og computer dækkede Indsæt-knappen etageknapperne. "To plan med to bade" blev læst som engelsk.
- **Alt på tegningen kommer med på billedet:** udhuse, garager, carporte og drivhuse fra kortet, terrasse og indkørsel, solceller, ovenlys, skorsten, overdækning, varmepumpe og trapper.
- **Nyt vejr: Regn og Sne.** Sneen ligger kun dér, hvor der er åbent op til himlen, og træerne står uden blade. Regn giver våde flader og vandpytter.
- **Står et udhus i vejen**, vælger Jarvis en anden vinkel på samme side af huset.
- **Solceller, der ikke kan ligge fladt på taget**, tegnes ikke. Jarvis skriver, hvor mange der ikke var plads til.
- **Godt at vide:** udhusenes højde er skønnet, for den står ikke på kortet. Regn og sne laves på enheden, ikke i Blender.

## App v383 – Plantegning i chatten virker hele vejen
- **"Tegn den op" kommer nu rigtigt frem.** Rettelsen i v381 målte på en formindsket udgave af billedet, hvor væggene flød sammen, og fandt derfor ikke plantegningen.
- **"Tegn den", "ja tak", "lav plantegningen", "kan du tegne den i 3D?"** i beskeden efter billedet gælder nu billedet. Før blev billedet glemt, og var der en adresse i samtalen, tegnede Jarvis huset fra adressen i stedet.
- Tilbuddet kommer med det samme, uden at vente på AI'en.
- **Er AI'en travl,** tegnes huset alligevel efter væggene på billedet. Rummene hedder så Rum 1, 2, 3, og mangler målene, skønnes de ud fra dørene (det står i svaret).

## v387 – Tegning: 2D kan nu styres med fingeren på iPhone og iPad

- **Rettet:** i Plan rullede siden, eller trækket stoppede, når man trak i møbler, vægge, døre og vinduer på iPhone og iPad. Det skyldes to fejl i Safari med SVG-tegninger. Berøring går nu gennem en fast flade oven på planen.

## v385 – Tegning: greb, skrivbare mål og hjælpelinjer i 2D og 3D

- **Mål, man kan trykke på:** vælg et møbel, en dør, et vindue, en væg eller et rum, tryk på et mål, og skriv det nye ("60" eller "2,4 m"). Tegningen retter sig.
- **Greb på møblet:** træk i hjørnerne for at ændre størrelse, og i ⟳ for at dreje frit i trin på 15° (et tryk drejer 90°). Kopi laver et magen til. Døre og vinduer gøres bredere ved at trække i kanterne.
- **Hjælpelinjer:** møblet griber fat, når det står midt i rummet, på linje med et andet møbel eller midt for et vindue eller en dør.
- **Vægge:** kan trækkes direkte, også ydervægge og også i 3D. Nabovægge følger med, møbler op ad væggen flytter med, og m² vises undervejs.
- **Rum:** tryk på gulvet for at se mål og m². Dobbelttryk på planen zoomer ind på rummet og ud igen.
- **Plan glider:** ændringer og Fortryd springer ikke, planen ruller med ved kanten og glider videre, når man slipper den i fart.
- **Telefon:** det valgte vises i en smal bjælke i stedet for et panel, der dækkede halvdelen af tegningen ("Mere" folder ud).
- **Rettet:** i Plan stod nabovægge tilbage, når en væg blev flyttet, hvis de stødte til midt på den. På telefonen kunne et tryk ramme Slet, fordi panelet dukkede op under fingeren.

## v382 – Tegning: alt følger fingeren

- **Du ser møblet, før du slipper:** i både Plan og 3D står det i rigtig størrelse under fingeren, med afstande til vægge og andre møbler. Orange betyder, at der står noget i forvejen.
- **Indervægge kan trækkes i 3D:** hold på en væg og træk den. Rummenes nye m² vises undervejs, og vægge, der støder til, følger med. Den kan også slettes.
- **Døre og vinduer:** hold et øjeblik og træk – man skal ikke længere vælge dem først.
- **3D bygger ikke huset om**, når du flytter, drejer, sletter eller fortryder møbler. De glider på plads.
- **Indsæt i 3D vipper kameraet op**, så du kan se ned i rummene. Fortryd-knap ↶ i 3D.
- **Rettet:** Plan zoomede tilbage, hver gang noget blev sat ind. Møbler bag en væg kunne vælges. Møbler med ændrede mål stillede sig forkert ved væggen.

## App v381 – Plantegning i chatten: tilbuddet om at tegne den op kommer igen
- Sender du et billede af en plantegning, måler Jarvis nu på selve billedet (lys baggrund, lukkede rum mellem tykke vægge), om det er en plantegning. Før afhang det af, at AI'en brugte netop ordet "plantegning" – ellers kom der bare en beskrivelse.
- Knappen **Tegn den op** står nu også under svaret, når du sender plantegningen sammen med et spørgsmål.
- Flere navne genkendes: grundrids, arkitekttegning, "tegning af et hus", planløsning m.fl.

## App v380 – Fotorealistiske billeder direkte på telefonen
- **Tegninger → Tegningssæt → Fotorealistiske billeder:** vælg billeder (indgang, have, luft, aften, stue, køkken, soveværelse, bad), vejr og kvalitet, og tryk Lav billederne. De regnes på telefonens egen grafikchip – uden computer, uden betaling, og tegningen bliver på enheden.
- **Foto i 3D:** drej huset, eller gå ind, og tryk Foto. Så regnes billedet fra netop den vinkel.
- **Gem billedet** i Fotos, eller læg det i tegningssættet. Filen til Blender (gratis, på computer) er stadig et tilvalg.
- Huset, materialerne, gulvene og møblerne er dem fra tegningen, i rigtige mål. Hæk, træer og græs er pynt.

## 379 – Rigtige 3D-modeller, du kan printe, og bedre tegninger

- **3D er nu rigtig 3D.** Før fik den flade tegning bare tykkelse. Nu formes tingen som ét massivt legeme, der ligner fra alle sider. Sig "lav en 3D-model af en drage", "tegn en raket i 3D" eller "lav den om til 3D".
- **Klar til 3D-printeren.** Sig "print den" (3MF med farver) eller "gem som STL". Du får mål, vægt, printtid, og om den skal have støtte.
- **33 færdige modeller uden ventetid:** raket, bil, hund, dinosaur, borg, vase, telefonholder, knage, æske med låg og flere. Alt andet former AI'en, mens du ser på – og finpudser det bagefter.
- **Ret med ord:** "gør den 12 cm høj", "gør hjulene sorte", "sæt en fod på", "skriv René på den", "giv den en øsken til nøglering".
- **Bedre tegninger:** bløde former, lys og skygge, og langt flere detaljer. Dyr, huse og biler er tegnet om.
- **Ingen bogstaver**, medmindre du beder om tekst.

## App v378 – Skure i husets omrids: vælg selv fløj for fløj, og ét stort rum deles rigtigt
- **Ejendom → Husets fløje på kortet:** hver fløj i kortets omrids vises med mål og retning ("Fløj mod øst, 10,5 × 4,7 m"). Vælg "Skur / udhus / garage", så tegnes den som udhus – også når Jarvis ikke kender husets areal. Valget huskes, når huset bygges igen.
- **"Stuen er et skur" på ét stort rum:** går rummet både ind i huset og ud i en fløj, sættes der en væg i husets facadelinje, og kun fløjen tages ud. Resten af rummet bliver i boligen.
- Mangler BBR, bruges bygningernes areal fra Boligsiden, hvis de er med i svaret – så kan skurene skilles fra af sig selv.
- Når kortets omrids har fløje, og intet er skilt fra, står det nu i teksten efter "byg hus", sammen med hvad man kan gøre.
## v377 – Skjulte fejl bliver synlige

- Når et tryk “ikke gør noget”, er der næsten altid en fejl bag, som man ikke kan se på iPad og telefon. Nu viser Jarvis en kort besked, når det sker, og gemmer fejlen på enheden.
- **Indstillinger → Avanceret → Fejl på denne enhed:** listen over de seneste fejl med side og tidspunkt. “Kopiér fejlliste” lægger den klar til at sende. Intet sendes automatisk.

## App v375 – "Stue/alrum er et skur": tag et rum ud af huset med ord
- Er et skur, et udhus eller en garage tegnet som et rum i huset, så sig eller skriv det: "Stue/alrum er et skur", "depotet er ikke en del af huset" eller "gør værelse 5 til en garage". Rummet tages ud af boligen og står som bygning på grunden; væggen ind mod huset bliver ydervæg, og taget dækker kun huset.
- Virker på den tegning, du allerede har åben – uden at hente adressen igen, og uden AI.
- Hus fra adresse: en dør eller et vindue, der ikke kunne være på sin væg i husets rigtige form, gav en ugyldig tegning. De tages nu væk.

## App v374 – Jarvis hører dig rigtigt oftere
- **Tabte sætninger:** talegenkendelsen svarede nogle gange med en opdigtet undertekst-linje oven i rigtig tale (6 af 35 målte optagelser). Den blev smidt væk, og Jarvis troede, der ikke blev sagt noget. Nu høres lyden igen.
- **To modeller hører med:** hver sætning høres af begge Groq-talemodeller. Jarvis tager den udgave, der giver mening, og AI'en ser begge, når den er i tvivl.
- **"Mente du …?"** Lyder det som to ting, kan den anden vælges med ét tryk. Det forkerte tages tilbage.
- **Ret og husk:** på Bordet står der, hvad der blev hørt. Tryk Ret, så huskes rettelsen til næste gang, på alle dine enheder. "Glem det, du har lært" sletter det igen.
- Ord som "flyver", "grav", "plagat" og "pde" lige efter en ordre bliver til flyer, graf, plakat og pdf.
- Ordrer, der også står i ordlisten, bliver ikke længere forvekslet med et ekko.

## v378 – Træk og slip: døre og vinduer følger med i 3D, og en kort væg

- **Døre og vinduer i 3D:** den valgte lyser op, og markeringen følger fingeren langs væggen, mens du trækker. Du kan ikke længere komme til at vælge et vindue gennem taget eller en væg, der står foran.
- **Kort væg** i menuen Indsæt → Vægge: 1,5 m vinkelret ud fra den nærmeste væg – til en niche, en garderobe eller en køkkenhalvø.

## v376 – Træk og slip: finger, vægge, døre og vinduer i 3D

- **Fingertræk fra menuen virker nu på telefon og iPad:** hold et øjeblik på et element og træk det ud (et lodret strøg ruller stadig listen). Før blev trækket afbrudt.
- **Skillevæg** i menuen Indsæt: slip den i et rum, så deler den rummet fra væg til væg på den korte led. Træk en dør ind i den bagefter.
- **Døre og vinduer i 3D:** tryk på en dør eller et vindue for at vælge den, træk den så langs væggen – eller slet den.
- **Ikke oven i hinanden:** et møbel, der slippes oven i et andet, rykkes til nærmeste frie plads (aldrig gennem en væg). Tæpper og lamper må gerne ligge under og hænge over.
## v373 – Hologram-knap på iPad

- På iPad lå hologrammet kun gemt under ⋯ i Tegning. Nu står knappen (sekskanten) i toplinjen på iPad og computer, og den åbner hologrammet til at se: tryk på en del for mål, og byg huset op i trin. “✎ Rediger” findes inde i hologrammet.

## v372 – Samtaler kan ikke længere forsvinde mellem enhederne, og du kan se, om de deles

- **Sikrere deling:** En samtale bliver kun fjernet fra dine andre enheder, når du selv har slettet den. Før kunne en samtale, der af en eller anden grund manglede på én enhed (fx fordi lageret på iPad'en ikke kunne gemme), blive slettet fra serveren og dermed også fra telefonen.
- **Ny linje nederst i samtalemenuen:** "Delt med dine enheder · opdateret kl. 15.12". Er du ikke logget ind, eller kan serveren ikke nås, står der det i stedet – tryk på linjen for at logge ind eller prøve igen.
- Åbner du samtalemenuen, henter Jarvis samtidig det nyeste fra dine andre enheder.
## App v371 – Bordet forstår, hvad du vil have – også når det er noget helt andet
- **"Gå ind og skriv et dokument i stedet"** laver nu et dokument og lægger raketten væk. Før blev sætningen sendt til tegneren, som malede et dokument oven på raketten (Renés iPhone 24/12 kl. 14.58).
- Kun det, der tydeligt handler om tegningen, går til tegneren. Alt andet vurderes ud fra hele bordet og det, der blev sagt lige før.
- **Protest virker:** "nej, ikke det" tager det sidste tilbage. "Nej, jeg vil have en graf …" gør det og laver grafen.
- "Gå ind og …", "hop over og …", "jeg sagde …", "jeg vil hellere have …", "kom med …" og "lav den om til en pdf" forstås.
- Et tomt dokument spørger, hvad der skal stå, og næste sætning bliver skrevet. Afsnittene kommer frem, mens de skrives.
- Bordet viser tydeligt, hvad der blev hørt og gjort, og foreslår næste skridt, der kan siges eller trykkes. Lyttebjælken dækker ikke længere knapperne.
- Talegenkendelsen får ordrer med, der passer til det, der ligger fremme.

## App v370 – Skure og garager bliver ikke længere en del af huset
- **Hus fra adresse:** er et skur eller en garage bygget sammen med huset, tegner kortet dem ofte som ét omrids. Kender Jarvis husets eget areal (BBR eller boligareal), skilles de fløje fra, der gør omridset for stort, og tegnes som udhuse på grunden – ikke som stue og værelser.
- En bygning, der står op ad huset, regnes kun som "del af huset", når husets areal ellers ikke passer. Før blev den lagt sammen med boligen.
- Under Ejendom → Bygninger på grunden står der, hvad der er skilt fra. Knappen "Det hele er huset" fortryder det.

## v369 – Samtaler fra telefonen dukker op på iPad'en med det samme

- **Rettet:** Når iPad'en hentede samtaler fra telefonen, blev chatten ikke tegnet om. Man så den gamle udgave (uden telefonens seneste beskeder), og telefonens nye samtaler kom først i menuen, når man gik ud og ind af chatten. Nu vises de med det samme, og chatten står ved sidste svar.
- **Rettet:** Skrev man videre i den gamle udgave, kunne beskeden havne i en kopi, der ikke blev gemt. Nu flettes de, så intet går tabt – heller ikke et svar, der blev færdigt, mens synkroniseringen kørte.
- **Nyt:** Åbner du appen (eller kommer tilbage efter mere end 5 minutter) i en tom "Ny samtale", åbner Jarvis den samtale, du sidst skrev i – også hvis det var på telefonen. Har du selv lige trykket "Ny samtale" eller er i gang med at skrive, bliver du, hvor du er.
- Ny browsertest (`sync_chat_ui.py`) med en iPad: fejlen kan genskabes med den gamle kode og er væk med den nye.
## App v368 – AI-arkitekt: tegningssæt, BIM og ændringer med før/efter
- **Tegningssæt som PDF:** 16–18 ark i A3 og rigtig målestok med titelfelt, tegningsnumre og revisioner: forside, situationsplan, planer, facader, snit, fundament, spær, opbygninger, detaljer, skemaer, materialer og 3D. Findes under Tegninger → Tegningssæt.
- **BIM:** IFC med etager, vægge med lag, rum, tag, fundament og mængder. IFC kan læses ind igen, også fra andre programmer.
- **Beskriv et hus på dansk eller engelsk** uden AI, også med garage og stil. Jarvis skriver, hvad den selv har valgt.
- **Ret med ord:** tilbygning, garage, facade, køkkenø og engelske sætninger. Store ændringer vises med før og efter, og du siger ja først.
- **Excel** med formler, spærliste, last-input, "Skil huset ad" og vejr i 3D.
- **Rettet:** kiphøjden er nu ens i facade, snit, 3D, DXF, STEP og IFC. Udhæng måles fra murens yderside, så tagareal og kip kan være lidt større end før. Tilbygninger får deres eget tag i facader og CAD-filer. Bebygget areal passer på vinklede huse.
- Status og mangler pr. krav: `docs/AI_ARKITEKT.md`.

## v367 – Træk og slip i Plan og 3D

- **＋ Indsæt** øverst til venstre i både Plan og 3D: en menu med alle møbler og inventar efter slags – og døre og vinduer.
- **Træk og slip:** træk et element ud på tegningen og slip det, hvor det skal være. Eller tryk på det, og tryk så dér, hvor det skal stå.
- **Stiller sig selv:** møbler, der hører til ved en væg (sofa, seng, køkken, skabe …), stiller sig op ad væggen med ryggen til, når de slippes tæt på den. Døre og vinduer sætter sig i den nærmeste væg, hvor der er plads.
- **I 3D:** træk i et møbel for at flytte det. Et tryk vælger det – så kan det drejes eller slettes. Taget tages af, mens du indretter.

## v366 – Planløsning: sæt forslaget ind i Plan og 3D

- **Sæt ind i Plan (2D)** og **Sæt ind i 3D:** forslaget lægges ind i den rigtige tegning med møbler, så du kan gå rundt og måle. I 3D tages taget af. En bjælke øverst følger med: Plan · 3D · **Tilbage** (dit hus, som det var) · **Behold**.
- **Hvor meget plads er der?** Hvert forslag viser rummenes indvendige mål (fx 3,9 × 3,2 m) og det trangeste sted omkring møblerne. På tegningen står målene i rummene, og smalle steder er markeret med cm.
- Mens du prøver et forslag, er de andre forslag stadig regnet ud fra dit hus, som det var.

## App v365 – Design med rigtige mål på Bordet, 2D og 3D, med stemmen
- **Huse:** "Tegn et hus på 120 kvadratmeter med tre værelser", "tegn et rum på 4 gange 5 meter", "byg en carport på 6 gange 4 meter". Planen kommer frem med rum, m² og mål. Arealet og ydermålene passer med det, der blev sagt. Uden AI.
- **Ret med ord:** "gør stuen 5 meter bred", "sæt en dør mellem køkkenet og stuen", "tilføj et værelse", "fladt tag", "to etager", "indret stuen".
- **Se det:** Plan, Facade, 3D med målpile og **hologram** ("vis det som hologram", "tag taget af", "vis facaden mod nord").
- **Samme tegning som siden Tegning:** huset gemmes som et projekt. "Vis mit hus" henter den tegning, der er i gang, og "ret huset selv" åbner den i Tegning.
- **Møbler og ting:** reol, skab, kommode, bord, skrivebord, bænk, stol, seng, hylde, kasse, højbed – "tegn en reol på 80 gange 30 gange 200 i eg", så "gør den 90 cm bred" og "en hylde mere". Arbejdstegning i mm, 3D og "lav en stykliste". Andre ting ("et hundehus på 100 gange 70 gange 80") bygger AI'en af dele i mm.
- "Saml det hele i en pdf" tager tegninger, 3D og stykliste med. Huse kan også gemmes som DXF, STEP og STL, ting som STL.
- Kendte grænser: rumfordelingen er et forslag, ikke et projekt fra en arkitekt; konstruktioner og styrke er ikke regnet ud.

## v364 – Planløsning: flere muligheder

- **Flere forslag:** op til seks varianter pr. idé (før fire) og en ny idé, **Rum for sig**: væggene mellem stue og spisestue fjernes, køkkenet beholder sin dør.
- **Dine ønsker:** vælg mindste antal værelser, kontor, to bade, soveværelse med eget bad, om køkkenet må flyttes, og en prisgrænse. De forslag, der passer bedst, samles i en fane for sig med ✓ og ✕.
- **Ret forslaget:** slå hvert greb til og fra (alrum-størrelse, flyt køkken, walk-in, større soveværelse, nyt værelse, ekstra bad …). Huset bygges om med det samme og lægges i fanen “Dit eget”. Det, der ikke kan lade sig gøre i huset, står øverst.
- **Flere greb:** del et stort værelse i to, vinkelkøkken (når køkkenet står ved et hjørne), én stor stue.
- **Din stil:** Nordisk, Klassisk eller Familie. De forslag, der passer bedst, står først, og hvert forslag siger hvorfor. Nordisk giver mere glas i opholdsrummene. Stilen gættes ud fra husets design, hvis du har valgt et.
- **Det gør danske husejere typisk:** Bolius’ typiske ombygninger med kilder – og hvor de findes i fanen.

## App v363 – Indretning: gulve, vægge og møbler i rigtige mål – i plan og 3D
- **Ny fane Indretning** (Tegning → Design → Indretning): vælg stil (Dansk design, Nordisk lys, Mørk og moderne, Klassisk), og gulv og vægge rum for rum.
- **Gulve i rigtigt mål**: egeplanker, douglas, sildeben, parket, klinker 60 × 60 / 30 × 60 / 120 × 60, tern, terrazzo, beton m.fl. – tegnet i målestok både på plantegningen og i 3D.
- **Vægge**: maling i farver, fliser (10 × 20, 60 × 60 …) og egelameller. Døre og vinduer er skåret fri. Badet får fliser og klinker som standard.
- **"Indret hele huset"**: køkken, sofa, spisebord, senge, bad – plus tæppe, lamper, skænk, pendel og planter. 18 nye møbler i typiske handelsmål. Intet stilles foran en dør.
- **Hvor trangt bliver det?** Fri plads omkring møblerne måles (fx 80 cm bag en spisestol, 110 cm foran køkkenet). Smalle og trange steder vises med mål på tegningen og i en liste.
- **Mål inde i huset**: i 3D viser ét tryk den fri bredde og længde dér og højden til loftet; to tryk giver afstanden imellem. Virker også, mens man går rundt. Måletallene har nu fast størrelse på skærmen.
- **Sig det**: "klinker i badet", "sildeben i stuen", "mal værelse 1 grøn", "indret huset i dansk design" – forstås uden AI, så det virker med det samme, også i chatten og med 🎙.
- **Materialeliste**: m² gulv og vægfliser pr. materiale, med spild og antal klinker.
- Gulve og vægflader følger nu rummets rigtige form i vinklede rum (før: en firkant, der kunne stikke ud gennem væggen i 3D).

## v362 – Plantegning fra billede: vinduer bliver ikke til døre, og hoveddøren kommer med

Fundet ved at køre aflæsningen på Renés egen plantegning:
- **Vinduer blev til døre.** Et vindue tegnet som et gråt bånd blev aflæst både som vindue (kanterne) og som dørhul (midten), og døren vandt. Nu slås de sammen til ét vindue.
- **Falske døre** opstod mellem en væg og fed tekst (“VÆRELSE”) eller et dørblad. De tæller ikke længere som vægge.
- **Hoveddøren blev et vindue.** En entré uden yderdør får nu sin dør dér, hvor “vinduet” i entréens ydervæg stod (mærket “sat af Jarvis”). En åbning med dørblad er en dør, også når den har tærskel-streger.
- **Åben passage** (fx gang → entré uden dør) tegnes som en åbning uden dørblad i stedet for en dør. Et hul uden dørblad i en ydervæg er et vindue.
- På Renés plantegning giver det nu de 10 døre, der er tegnet (hoveddør, bryggers, bad, wc, tre værelser, to til spisestuen, køkken/bryggers) + passagen gang/entré. Udhusets dør i glasvæggen findes ikke endnu.
- Gælder tegninger, der tegnes op fra nu af – upload plantegningen igen.

## App v361 – Jarvis forstår, når talegenkendelsen staver forkert (fra Renés iPhone)
- "Læv en PDF-fil", "Tejn Reket" og "Tegnet billede af en raket" bliver til "lav en PDF-fil" og "tegn en raket".
- Talegenkendelsen får nu eksempler på de almindelige ordrer med, også uden for Lærredet og Bordet, så den lettere staver dem rigtigt.
- **Tolken:** er en kort sætning ikke til at genkende ("Læv et billede, Henrik Hedt"), gætter en hurtig AI på, hvad der blev sagt, ud fra lyden og det, der blev sagt før. Jarvis viser "Jeg forstod: …". Den kan kun tegne, vise og åbne – aldrig sende, slette eller betale.
- "Tegn raket" uden "en" virker.

## App v360 – Ét samlet Bord: sig det, og det sker dér
- **Alt samles på Bordet.** "Tegn en raket", "lav en flyer til julefrokosten", "skriv et brev til udlejeren", "vis mine opgaver" og "hvor mange liter er en kubikmeter?" kommer frem som paneler på samme side. Man bliver ikke sendt rundt.
- Nye paneler: **Design** (flyer, plakat, opslag, invitation, præsentation), **Lister** (egne opgaver, regninger, fakturaer, kunder, besøg) og **Svar** på spørgsmål.
- "Saml det hele i en pdf" tager også svar og lister med som rigtig tekst. "Gør pdf'en grøn" skifter farver.
- ✎ eller "ret tegningen selv" åbner tegningen på Lærredet og designet i Design-studiet. "← Bordet" tager ændringerne med tilbage.
- Dokumenter, som Jarvis skriver på Bordet, ligger også under Dokumenter.
- "Åbn design-studiet" og "åbn skrivesiden" åbner bare siden; før begyndte AI'en at lave noget.
- Lærredet, Design-studiet og Skriv findes stadig, når man åbner dem selv. Diktat sker i Skriv.

## App v359 – Bordet på telefonen: panelet er altid synligt
- Panelets top lander ikke længere bag topbjælken, heller ikke i ældre browsere eller på langsomme telefoner.

## v358 – Planløsning tænker som en arkitekt

- **Nye væglinjer:** en væg må stå, hvor der ingen væg er i dag. Et stort rum kan deles ca. 60/40, og en væg kan rykkes 0,5–1,5 m (fx et større soveværelse eller to lige store børneværelser).
- **Køkkenet kan flyttes:** til det største opholdsrum, helst mod haven. Det gamle køkken bliver værelse eller kontor. Tegningen viser rørføringen, og prisen har egne poster for vand, afløb, el og genopsætning (Handyhand-bud + skøn, mærket).
- **Køkken-alrummet møbleres om:** køkkenø når der er bredt nok, ellers halvø; spisebord og sofagruppe i hver sin zone – ikke foran døre og glaspartier.
- **Vinduer og døre i ydervæg:** nyt hul og "eksisterende hul gøres større" prissættes hver for sig, og teksten siger, hvilket rum der får hvad.
- **Gangen:** forlænges eller drejes, så nye værelser får dør fra gangen. Kan det ikke lade sig gøre, står det på varianten.
- **Havesiden:** vælg Nord/Syd/Øst/Vest i fanen (gemmes i tegningen). Uden valg gættes den ud fra grunden eller de største vinduer. Terrassedør og sofagruppe lægges mod haven.
- **Varianter:** dem, der ligner hinanden (under 2 m væg til forskel), sorteres fra – højst fire pr. idé.
- **Moderne-tjek pr. variant:** viser, hvad der vindes og tabes, og hvorfor "Flest værelser" kan ende lavere. Børnebad/gæstebad tæller nu som bad.
- Idéen "Køkkenet flytter" bruger den nye motor.

## v357 – Dørtjek: se og fjern døre, der ikke er på din plantegning

- **Projekt → Rum** har fået en liste over alle døre med de rum, de forbinder (fx “Gang ↔ Bad”). “Vis” zoomer ind på døren i planen med en gul ring, ✕ fjerner den.
- Døre, Jarvis selv har sat, og to døre mellem de samme rum er mærket, og gættede døre kan fjernes med ét tryk. Rum uden dør nævnes nederst.

## v356 – Snit gennem udestuen

- Det detaljerede snit (med lag og koter) viser nu huset for sig i huse med flere etager, og udestuen tegnes som et lavt omrids med glasvæg og fladt tag ved siden af, når snittet går igennem den. Før blev ydervæg og etagedæk tegnet helt ud over udestuen.

## App v355 – Jarvis forstår, som man taler (fra Renés iPad)
- "Jeg vil gerne have, at du tegner en raket" åbner nu Lærredet og tegner. Før endte den i billedtjenesten. Det samme med "kan du lave …", "du skal …", "jeg kunne godt tænke mig …" og "jeg vil gerne have en graf over …".
- "Åben lærede" og "Åben lader" (lærredet hørt forkert) åbner Lærredet. "Åben" tæller som "åbn", og sidenavne, der er hørt lidt forkert, genkendes, når ét navn ligner klart mest.
- Talegenkendelsen får navnene Lærredet, Bordet og Design-studiet med, så de lettere høres rigtigt.
- Når de gratis billedtjenester har travlt, siger Jarvis det på dansk og foreslår at tegne selv.
- Bordet: på telefonen retter siden selv efter, hvis et panel rullede for langt; på iPad er luk-knappen ikke længere klippet af.

## v354 – Udestuen i ét plan også på facadetegningerne

- **Facader:** i huse med flere etager tegnes udestuen nu lav med sit eget flade tag, og husets facade ses ovenover.
- **Mængder:** ydervægsarealet regner udestuen i én etage (før blev den talt i fuld højde).
- **Snit:** væggene har rigtig højde i det enkle snit og i DXF. Det detaljerede snit (med lag og koter) viser stadig forkert, hvis det skærer gennem udestuen i et hus med flere etager.

## v352 – Udestuen bliver i ét plan

- Har huset flere etager, blev udestuen før stablet i fuld højde. Nu bliver den i ét plan med sit eget lave, flade tag og glas, husets facade fortsætter ovenover, og der er intet etagedæk over den. Gælder 3D, hologram og 3D-eksport. Facade- og snittegningerne viser den stadig i fuld højde.

## App v351 – Bordet: sig det, og det kommer frem
- Ny side **Bordet**: ét arbejdsbord, hvor tegninger, 3D, grafer, billeder og PDF-dokumenter kommer frem som paneler, når man siger det – og mikrofonen lytter videre imens.
- "Lav en graf med januar 10, februar 20 og marts 35", "lav en 3D-tegning af en bil", "lav en pdf", "vis mig et billede af en ørn", "lav en graf over min omsætning" (egne tal fra appen).
- "Sæt grafen og tegningen ind i pdf'en" – eller træk panelet over på dokumentet. Dokumentet er levende: ret grafen, og siden retter sig. Lukkes grafen, bliver billedet stående.
- Grafer: søjler, linje, lagkage, tabel og 3D. "Tilføj april 50", "sæt januar til 12", "lav grafen om til en lagkage". Tal fra AI er mærket "tjek dem".
- "Gør grafen større", "flyt den til venstre", "luk tegningen", "vis det hele", "ryd op", "fortryd", "gem pdf'en".
- Virker fra chatten, stemmen på enhver side og Lærredet (tegningen følger med over). Bordet huskes til næste gang.
- Rettet: sætninger, der slutter på "pdf'en", blev opfattet som halve ("… en"), så Jarvis ventede og blandede dem sammen med den næste. Det gjaldt også Skriv og Design-studiet.
- Lærredets maler og 3D-visning er delt ud i egne filer, så de kan bruges begge steder.
- Kendt begrænsning: ikke afprøvet på en rigtig iPhone eller med den rigtige AI endnu – kun i testbrowser med falske svar.

## v350 – Ret grund og udhuse med ord
- **Sig eller skriv:** “spejlvend grunden”, “drej grunden 90 grader”, “fjern skur 2”, “omdøb udhuset til carport” – når kortets grund og bygninger ligger forkert om det tegnede hus.
- **Adresseforslag:** et tomt svar (fx ved dårlig forbindelse) huskes ikke længere, så forslagene kommer, når man skriver videre.

## v349 – Hologram i flere etager, flyt terrassen med fingeren

- **Hologram:** døre er gule og vinduer lyseblå, så de kan kendes fra hinanden. Huse i flere etager vises med etagedæk (med trappehul), og højde, mål og tryk-felter følger alle etager.
- **Plantegning fra billede: kun de døre, der står på tegningen.** Før fik hvert rum uden aflæst dør en ekstra, gættet dør – derfor kom der flere døre end på den rigtige plantegning. Nu gættes der kun, hvis der slet ingen døre kan aflæses, og gættede døre nævnes i opsummeringen. Gælder tegninger, der tegnes op fra nu af.
- **Terrasse og indkørsel** kan trækkes rundt i planen med værktøjet Vælg (de bliver på grunden) og slettes med Ret → viskelæder. De er med i “Pris for valgene” under Design (vejledende: terrasse 1.600 kr/m², indkørsel 900 kr/m² ekskl. moms).

## v348 – Huset bliver stående stort, og udhusene får rigtige navne
- **Plan:** ligger udhusene langt fra huset, vises huset stadig stort med lidt luft omkring – zoom selv ud for at se resten. Før blev huset bittelille.
- **Navne:** bygninger på grunden kaldes Skur, Udhus, Garage eller Anneks efter størrelse og form, og nummereres, når flere hedder det samme.

## Lærred 16: gem 3D som film, og hjul, vinger og ben lever i 3D (app v347)

- **3D som film:** sig "gem den", mens noget bevæger sig i 3D, så får du en film. Står alt stille, giver "gem den som video" en tur hele vejen rundt om tegningen. "Gem billedet" giver altid et billede. På telefonen kommer knappen **Del film**, så den kan lægges i Fotos.
- **Levende dele i 3D:** hjulene drejer, fuglens og sommerfuglens vinger slår, og hunden og mennesket går.
- Hakker 3D på en telefon, skruer den selv ned for opløsning og skygger.

## v346 – Adresse på tegningen: kun egne udhuse, forslag til adressen, og boksen kan lukkes
- **Naboernes bygninger** blev talt med som anekser. Nu tages kun bygninger inden for skellet med – eller højst tre tæt på huset, når skellet ikke kan hentes. Jarvis skriver, hvor mange der er udeladt.
- **Adressefeltet** har forslag, mens du skriver (samme som i Ejendomsmappen), i stedet for en tom boks.
- **Beskedboksen** over tegningen lukkes med et tryk, og resultatet vises i et vindue med luk-knap.

## v345 – Tegning: møbler ovenpå, trappehul og terrasse/indkørsel

- **Øvre etager i 3D:** etagedæk med trægulv mellem etagerne, møblerne på 1. og 2. sal vises, og trappen laver hul i dækket og når helt op til næste gulv.
- **Terrasse og indkørsel på grunden:** ⋯ → “Terrasse på grunden” / “Indkørsel på grunden” (fx “syd 6x4”), eller sig “læg en terrasse ud for stuen mod syd”. De vises i plan, 3D, situationsplan og hologram. Indkørslen går fra huset ud til skel og sigter mod garagen, hvis der er en.

## v344 – Hologrammet: tryk for mål, byg op i fem trin, før/efter

- **Tryk på en del af huset** – væg, vindue, dør, møbel, udestue eller udhus – og se en boks med mål, materiale/type og hvilket rum det hører til.
- **Byg op i fem trin:** gulv → ydervægge → indervægge → tag → inventar (skyder eller knapper).
- **Møblerne er med i hologrammet**, også på øvre etager; trapper vises som trin.
- **Udestue** med lysende glas og eget fladt tag. **Grund, udhuse, terrasse og indkørsel** vises omkring huset – ny vinkel “Hele grunden”.
- **Før/efter i hologram** på hvert forslag under Planløsning: det, der fjernes, er rødt; nye døre, glas og møbler lyser op. “Brug forslaget” kan trykkes direkte i hologrammet.

## Lærred 15: landskab og bevægelse i 3D (app v343)

- **Landskabet er med i 3D:** himmel, græs, strand med hav, nat med stjerner, sne, ørken og by hele vejen rundt om tegningen, med skygger på jorden. Sol, måne og stjerner lyser.
- **Tingene bevæger sig i 3D:** sig "bilen kører og solen står op", mens du ser 3D. Det, der kører, går, flyver eller sejler, tager en rundtur på jorden og kigger den vej, det bevæger sig. Jarvis bliver i 3D i stedet for at skifte til video.
- Kameraet kan ikke længere komme ned under jorden.

## v342 – Forslagene viser nu, hvad der ændres
- **Stor forslagstegning med markeringer:** nye vægge grønne, fjernede røde og stiplede, nye døre gule, nyt glas blåt, nye møbler lilla og nye rumnavne fremhævet – med forklaring under tegningen. Før så “Nu” og “Forslag” ens ud.
- **“Brug forslaget”** åbner planen bagefter, så ændringen ses med det samme.

## v341 – Adresse på en optegnet tegning, og udhuse som egne tegninger
- **📍 Sæt adresse på tegningen** (⋯ i Tegning): grunden og udhuse/garage hentes fra kortet og lægges om det hus, der er tegnet op fra et billede. Væggene røres ikke.
- **🏚 Åbn et udhus som egen tegning:** udhusets omrids bliver til en lille plantegning med vægge, dør/port og tag.
- Jarvis siger ligeud, når grunden er drejet, eller kortets hus ikke passer med tegningen.

## Lærred 14: flere ønsker i én sætning, og hjul, vinger og ben der bevæger sig (app v339)

- **Flere ønsker på én gang, uden AI:** "tegn en strand med en palme og en båd", "tegn et hus, et træ og en sol", "tegn en bil og en sol, bilen kører og solen står op", "tegn et hus og gør det rødt". Fortryd tager det hele på én gang. Forstår Jarvis ikke alle led, får AI'en hele sætningen.
- **Levende dele:** hjulene drejer, når bilen, bussen eller lastbilen kører, fuglens og sommerfuglens vinger slår, og hunden og mennesket bevæger benene.
- Når der er mange ting, står de på række på jorden i stedet for at svæve, og sol, måne og skyer bliver på himlen.
- På telefonen vises det, du sagde, på én linje, så det dækker mindre af tegningen.
## v340 – Ret tegningen fra chatten og med tale
- **Chat og tale:** når der ligger en tegning i Tegning, kan du skrive eller sige ændringen direkte i chatten – “flyt badets østvæg 50 cm”, “del stuen”, “gør stuen til en udestue”, “lav huset i to etager”. Jarvis udfører den og svarer med, hvad der blev ændret.
- Almindelige spørgsmål, adresser og nye huse går stadig til den normale chat.

## Lærred 13: sæt tegningen i bevægelse med stemmen (app v336)

- **Bevægelse uden AI:** "få bilen til at køre", "lad raketten lette", "solen står op og fuglene flyver", "få den til at hoppe". Tingene kan køre, gå, flyve, svømme, sejle, lette, lande, stå op, gå ned, falde, svæve, hoppe, danse, snurre, ryste, banke og blinke. Også "mod venstre", "hurtigt" og "langsomt".
- **Tegn og sæt i gang på én gang:** "tegn en blå bil der kører".
- **Video:** bevægelsen vises med det samme og kører i ring; "gem" gemmer den som video. "Stop bilen" eller "stop bevægelserne" stopper igen. Solen står op bag horisonten, når der er en baggrund.
- En fugl eller en ballon "til venstre" er nu i luften i stedet for på jorden.
## v337 – Udestue findes selv, moderne-tjek og forslag som hele indretningsgreb
- **Udhus/udestue:** findes nu direkte på billedet ud fra glas og stolper – også når AI'en ikke peger på det. Får glasvægge og eget fladt tag. Et stiplet overdækket areal tegnes ikke.
- **Døre og vinduer fra billedet:** sættes dér, hvor de er tegnet (hullerne i væggene), i stedet for et gæt.
- **Planløsning bygget om:** moderne-tjek med otte punkter og point, og forslag som hele greb – køkken-alrum, forældreafdeling, hjemmekontor, bryggers som praktisk indgang, glas fra gulv til loft, bad med bruseniche, gæstebad, terrassedør. Kategorier, “Brug alle” og liste over, hvad der ændres.
- **Nye ting at sige:** “del stuen” (væg dér, hvor et åbent rum knækker) og “gør stuen til en udestue”.

## Lærred 12: baggrunde og del gruppen op (app v335)

- **Baggrunde uden AI:** "sæt himmel og græs", "gør det til nat", "skift baggrunden til en strand". Der er ni: himmel og græs, nat, solnedgang, strand, hav, sne, rummet, ørken og by. "Gør baggrunden blå" giver en ren farve, og "fjern baggrunden" tager den væk. De er med i video og gemte billeder; 3D får himlens farve.
- **Del op:** "del gruppen op" giver tingene tilbage, hvor de står nu, også efter at gruppen er flyttet, gjort større eller drejet.
- Rammen om valgte ting kan nu ses på lyse baggrunde, og "2 valgt" står rigtigt i sin boks.

## Lærred 11: vælg flere, "det hele", gruppér og 10 nye ting (app v334)

- **Vælg flere:** tryk på ☑︎ (eller hold Shift) og tryk på de ting, der skal med. De får gul ramme og kan trækkes samlet. Sig så fx "gør dem større", "flyt dem til venstre", "gør dem røde", "drej dem" eller "slet dem". Afstanden mellem dem skalerer med.
- **Det hele:** "flyt det hele til venstre", "gør det hele større", "farv det hele blåt", "spejlvend alt".
- **Gruppér:** "gruppér huset og træet" eller "gruppér dem" gør flere ting til én ting, der hedder "gruppen". Billedet ser ud præcis som før.
- **10 nye ting** (31 i alt): fugl, sommerfugl, ballon, slot, lastbil, bus, palme, busk, hegn og stol, også i flertal ("tegn tre fugle").
- På telefonen står knapperne på én linje, og teksten med det, du sagde, fylder mindre over tegningen.

## v333 – Tydeligere plantegning og udestue med glas
- **Plan:** rummene er tonet efter type (bad, wc og bryggers blå; stue og køkken varm; værelser neutral; udhus grøn) og følger rummets rigtige form. Dør- og vinduesmærker skjules, når hele huset vises, og kommer frem ved zoom.
- **Udestue/udhus:** lette rum fra billedet får glas fra gulv til tag mellem stolperne og tynde vægge – i plan og 3D.
- **Sig det:** “gør stuen til en udestue” giver glasvægge og markerer rummet som tilbygning.

## Lærred 10: flere på én gang, kopi, lag og drej med fingeren (app v331)

- **Flere på én gang:** "tegn tre træer", "tegn fem gule stjerner på himlen", "tegn to røde biler til venstre" (højst 10). De står pænt på række, og ting på himlen svæver lidt i forskellig højde.
- **Kopi:** "lav en til", "kopiér huset" eller "kopiér den" laver en kopi på nærmeste ledige plads ved siden af.
- **Lag:** "læg den forrest", "læg træet bagerst", "send den bagud".
- **Drej-håndtag:** den valgte ting har en blå prik over sig. Træk i den for at dreje, og den klikker fast på hver 15. grad.
- "I midten" og andre steder, du siger, bliver nu overholdt, også hvis der står noget i forvejen.
## v332 – Ny fane: Planløsning, og udhus/udestue kommer med
- **Planløsning (under Projekt):** Jarvis foreslår forbedringer af huset – åbent køkken-alrum, større bad, mere dagslys, to små værelser til ét soveværelse, bad direkte fra soveværelset, dør til bryggers, terrassedør. Hvert forslag vises før/efter med tal og forbehold, og tegnes ind med ét tryk.
- **Lette rum fra billedet:** udhus, udestue og vinterhave med glas og stolper i stedet for tykke vægge findes nu også og markeres som tilbygning.

## Lærred 9: færdige ting, farv med et ord, tryk og træk (app v329)

- **21 færdige ting** tegnes med det samme og pænt, uden at vente på AI: raket, hus, træ, juletræ, sol, måne, sky, bil, båd, fly, stjerne, hjerte, blomst, kat, hund, fisk, menneske, snemand, bjerg, regnbue og gave. Sig fx "tegn en rød bil til venstre", "sæt et træ ved siden af huset", "tilføj en lille sol på himlen" eller "tegn en kæmpe stjerne".
- **Farv uden AI:** "gør huset blåt", "farv bilen grøn", "mal den lilla".
- **Tryk for at vælge:** tryk på en ting, så får den en blå ramme, og "den" er nu den ting, når du taler. **Træk** for at flytte den, og **træk i det blå hjørne** for at gøre den større eller mindre. Fortryd virker.
- Større og mindre: tingen bliver stående på jorden i stedet for at vokse ned under den.
- AI'en bruger også de færdige ting ("tegn en blå bil der kører" → bilen fra biblioteket plus det, AI'en selv tilføjer).

## "Nogle vigtige mails?" virker i chatten (app v328) – 23. december 2026

- **Fejlen "Ingen mailkonto forbundet"**, selvom Gmail er forbundet: modellen sendte en skabelon (`{{last_unread_uid}}`) som mail-id, og uden kontonavn i id'et ledte serveren efter en gammel IMAP-konto. Nu genkendes skabeloner: chatten viser i stedet dine vigtige ulæste mails, serveren svarer "ugyldigt mail-id", og agent-værktøjet beder modellen hente indbakken først.
- **Vigtige mails = mails fra mennesker:** "vigtige mails" sorterer notifikationer (fx GitHub), nyhedsbreve og no-reply fra og viser ulæste først – både i chatten (`mail_check` med `important`) og for agenterne (`mail_inbox` med `important`).

## Tale & tegning 8: Jarvis hører hele sætningen og tegner præcis det, du siger (app v327)

- **Hele sætninger:** holder du en tænkepause midt i en sætning ("tegn en raket med … røde finner"), venter Jarvis på resten og sender det hele som ét ønske. Pausen, før en sætning sendes på sider, der lytter med, er 1,4 sek. i stedet for 1 sek.
- **Talegenkendelsen kender siden:** på Lærred, Skriv og Design-studie får den sidens ord ("tegn", "spejlvend", "raket", "gem som PDF" …) i stedet for firma-ord som "rengøring" og "faktura", så den gætter rigtigt. Korte kommandoer bliver ikke længere smidt væk, fordi de ligner ordlisten.
- **Tegningen hænger sammen:** hver ting (raket, hus, træ …) har sin egen ramme, og delene tegnes inde i den, så vinduer, døre og finner sidder, hvor de skal, og cirkler forbliver runde.
- **Præcist og med det samme, uden AI:** "flyt raketten til venstre", "lidt op", "læg den i midten", "øverst til højre", "gør den større/mindre/bredere/dobbelt så stor", "drej den 45 grader", "spejlvend huset", "slet træet". "Den" er den ting, du sidst talte om.
- **AI'en gør præcis det, du beder om:** den ser tingene med deres placering og bruger dem til "ved siden af", "under" og "på", flytter og skalerer hele ting i stedet for hver del for sig, og sætninger, der kommer, mens den tegner, slås sammen til ét ønske.
- Gamle tegninger virker som før.

## v325 – Roligere top på forsiden

- **Rettet:** med kontrolcenteret foldet sammen lå kuglen oven på "Tilpas", og "Dine kort" stod over hilsenen. Nu kommer dato, hilsen og kugle i den rækkefølge.
- **Kontrolcenter-linjen** følger det nye udseende og siger, hvad der ikke virker, i stedet for bare "Noget virker ikke".
- **Fortsæt hvor du slap** er én række på telefonen, som du skubber til siden.
- **Nyt i Jarvis, Kom i gang og Gør forsiden din** er én smal linje. Tryk for at folde teksten ud.
- **Jarvis har lagt mærke til** står nu under dine kort.
## v326 – Jarvis finder selv rummene på billedet
- **Ny hovedmetode:** Jarvis finder væggene på selve billedet (de tykke, mørke streger), lukker dør- og vinduesåbninger og måler hvert rum direkte. AI'en skal kun sætte navne på og læse de trykte mål – ikke tegne rummene.
- **Afprøvet på en rigtig plantegning:** alle rum findes med de rigtige kanter, også når AI'en peger 2,5 % ved siden af. Åbne rum (køkken + spisestue) bliver ét rum med begge navne.
- **Reserve – anden gennemgang:** når rummene er aflæst, får AI'en listen og skal finde dem, der mangler på billedet (gang, wc, bryggers og det tredje værelse bliver oftest overset).
- **📋 Kopiér aflæsning af billede** (under ⋯ i Tegning): kopierer, hvad AI'en så, hvad der blev rettet, og hvad resultatet blev – til fejlsøgning. Selve billedet er ikke med.

## Design-studie 3: video, fjern baggrund, links og søgbar tekst i PDF – og Skriv-dokumenter i Design-studiet (app v324)

- **🎬 Video:** giv hver side en animation (tone frem, glid op, pop, skub ind, skrivemaskine) og et antal sekunder, se den med ▶ Afspil, og gem hele designet som video (MP4, eller WebM i browsere uden MP4). Sig også "gem den som video".
- **✂️ Fjern baggrund** på et foto med ensfarvet baggrund (en vare på et bord, en person foran en væg), helt på telefonen, med en styrke du kan skrue på.
- **Links:** giv en tekst, figur eller et billede et link (hjemmeside, mail eller telefon). Det kan klikkes i PDF'en, og det kan QR-koder også.
- **Søgbar PDF:** teksten ligger nu som rigtig tekst i PDF'en, så du kan søge i den og kopiere fra den, og designet ser stadig ud præcis som på skærmen.
- **Skriv → Design-studie:** knappen 🎨 Design i Skriv (eller "åbn i design-studiet") laver dokumentet om til et design på A4-sider med forside, overskrifter, punkter, tabeller, citater og faktabokse og sidetal, så du kan rette det frit som i Canva.
- Escape fravælger det valgte element.

## Investering: mere avanceret – varmekort, score del for del, efterprøvning og risiko

- **Rettet:** Bitcoin, Ethereum og Solana manglede i Jarvis' bud, fordi CoinGecko afviste den lange historik. Kurserne hentes nu fra Yahoo (CoinGecko er reserve).
- **Sådan er scoren regnet:** hvert bud kan foldes ud, så du ser, hvad der trækker op og ned.
- **Filtre** på Jarvis' bud: danske, USA, krypto – og lav, middel eller høj risiko.
- **Varmekort** over alle målte papirer, farvet efter seneste dags bevægelse.
- **Efterprøvning måned for måned:** slog de højeste score gennemsnittet de seneste op til 12 måneder? Vises også, når svaret er nej.
- **Risiko i min beholdning:** udsving, en dårlig dag, største fald, beta mod S&P 500, hvem der står for risikoen, og hvilke papirer der følges ad.
- MarketWatch-nyheder hentes fra den nye adresse.
- **Stresstest** i risikokortet: hvad koster en dårlig dag eller et markedsfald på 10, 20 og 30 % i kroner.
- **Jarvis' måling** på papirsiden: score, plads på listen og hvad der trækker op og ned.
- **Score i bevægelse:** hvilke papirer er på vej op og ned i scoren i forhold til for en uge siden – og en lille pil på hvert bud.
- **Hvad nu hvis?** i risikokortet: skriv et papir og et beløb og se, hvordan udsving, en dårlig dag, beta og spredning ville ændre sig. Intet købes, og intet gemmes.
- **Markedsklima:** medvind, blandet eller modvind – ud fra hvor mange af de målte papirer der ligger i optrend og nedtrend.
- **For og imod** på papirsiden: AI skriver argumenter for og imod ud fra de målte tal og dagens overskrifter, med link til den overskrift, punktet bygger på. Siger aldrig køb eller sælg.
- **Jarvis' tjek af min beholdning:** faste regler finder skæve vægte, papirer der følges ad, store udsving, høj beta og papirer med lav score.
- **Værdi over tid:** Jarvis gemmer beholdningens værdi hver dag og viser kurven, bedste og værste dag.
- **I chatten:** "hvad taler for og imod Novo?" giver For og imod-kortet, og "tjek min beholdning" giver tjekket og risikoen direkte i chatten.
- **Nyt siden sidst** på Jarvis' bud: hvem er kommet ind blandt de fem øverste, og hvem er røget ud, siden du sidst kiggede.
- **Score på Min liste:** hvert papir, Jarvis har målt, viser sin score ved navnet.
- **Mere præcis risiko:** kurserne parres nu på dato, før udsving, beta og sammenhæng regnes – før kunne mønter (der handles i weekenden) og aktier fra forskellige børser komme skævt for hinanden. Mønter måles på hverdage ligesom aktier.
- **Rettet i nyheder og analyse:** nyheder om amerikanske aktier og mønter findes nu på navnet (Nvidia, Bitcoin) i stedet for forkortelsen, og delord tæller ikke længere med ("Costs" er ikke Costco, "konkurrenter" er ikke renter). For og imod får igen 12-måneders afkastet, og sætninger, der ligner købs- eller salgsråd, fjernes. Kun det seneste døgns overskrifter flytter scoren.
- **Rettet i Min beholdning:** gevinst "siden køb" regnes kun på papirer med købskurs (før talte de andre som gratis). Med mange papirer på listen hentes beholdning og valuta altid. Samme papir købt ad to gange lægges sammen i risikoen.
- **Rettet i beskeder:** fredagens store bevægelser sendes ikke igen lørdag, søndag og på helligdage.
- **Rettet for mønter:** 5-års grafen virker nu (Yahoo i stedet for CoinGecko, der kun giver et år), og afviser CoinGecko os, hentes møntkurserne fra Yahoo, så de ikke mangler i beholdningen.
- **Ny fane: Plan.** *Min målfordeling:* skriv, hvor mange procent hvert papir skal fylde, og se afstanden i kroner – og hvordan nye penge kan fordeles uden at sælge noget. *Opsparing:* se et dårligt, et middel og et godt forløb, risikoen for tab og hvad omkostningerne koster. Alle antagelser er dine egne.
- **Gennemsnitslinjer på grafen:** 50- og 200-dages snit på 1M, 6M og 1Å, med afstand og seneste krydsning.
- **Vigtig rettelse i synkroniseringen:** en ny enhed (eller en telefon, hvor browserens lager er ryddet) kunne tømme beholdning, liste, profil og jobprofil på serveren og på dine andre enheder. Nu hentes det gemte altid først, og to enheders rettelser lægges sammen.
- **Sikkerhedskopi:** forsvinder meget på én gang, gemmer serveren den forrige udgave i ca. 30 dage. Under Konto → Synkronisering kan du gendanne det eller slette kopien helt.
- **Vigtig rettelse i synkroniseringen (2):** kunne telefonens lager ikke læses ved start, så det ud, som om alt var slettet – og minder, opgaver og samtaler blev slettet på serveren. Nu slettes intet, medmindre lageret er læst uden fejl; det gemte hentes ned igen.
- **Målfordeling, opsparing, værdi over tid og Jarvis' tidligere bud** følger nu med til dine andre enheder.
- **Dagens temaer** på Nyheder: overskrifterne samlet efter emne (renter, AI, regnskaber, energi, krypto …) med en kort dansk sætning pr. tema.

## Design-studie 2: elementer, ikoner, QR-koder, brandkit, vælg flere, lag og flere formater – endnu mere som Canva (app v322)

- **✨ Elementer:** 8 figurer (stjerne, hjerte, pil, taleboble, sekskant, badge, diamant, kryds), 30 ikoner, QR-koder til et link og dit eget logo med ét tryk.
- **Brandkit:** gem dine farver, skrifter og logo én gang ("Dit brand" i galleriet). "🎨 Brug dit brand" farver et helt design om og sørger for, at tekst og figurer stadig kan ses.
- **☑︎ Vælg flere** (eller Shift-klik): justér venstre/midt/højre/top/bund, fordel jævnt, gruppér (Ctrl/Cmd+G), træk og slet flere på én gang.
- **☰ Lag:** se alle elementer, flyt op/ned, skjul og lås.
- **Fotos:** filtre (lysstyrke, kontrast, mætning, varme, sort/hvid). **Tekst:** kontur og skygge.
- **Lav i flere formater:** én knap laver en kopi i fx Instagram, story, A4 eller YouTube-miniature. Nye formater: A6, YouTube-miniature, LinkedIn og Pinterest.
- **8 nye skabeloner** (nu 22): YouTube-miniature, LinkedIn-opslag, Pinterest, kupon med QR, takkekort, julekort, prisliste og ugeplan.
- Jarvis kan også bruge figurer, ikoner og QR-koder, når han designer med stemmen.
## v323 – Væggene måles på selve billedet
- **Præcisere optegning:** når AI'en har peget rummene ud, finder Jarvis de sorte vægstreger på billedet og lægger hver rumkant midt i væggen. Tynde streger fra møbler og skabe tæller ikke som vægge.
- **Afprøvet på en rigtig plantegning** med bevidst skæve firkanter (op til 1,8 % ved siden af): fejlen på rummenes areal faldt fra ca. 22 % til ca. 10 %, og alle 13 rum kom med hver gang.
- **To rum med samme navn** smelter ikke længere sammen, når der er en væg imellem dem.

## Investering som sin egen app: faner, Jarvis' bud og flere nyheder (app v321)

- **Fire faner:** Overblik, Jarvis' bud, Mine papirer og Nyheder. Siden husker, hvilken fane du stod på.
- **Jarvis' bud:** Jarvis måler selv ca. 30 store danske og amerikanske aktier og de største mønter plus din egen liste, og viser en rangliste med score 0–100, grunde, advarsler og risiko for hvert papir. Scoren bygger på momentum, trend, afstand til årets top, overophedning og udsving; dagens overskrifter kan flytte den højst 6 point.
- **Ærligt regnskab:** Jarvis gemmer dagens fem øverste bud og viser fra dagen efter, hvordan de er gået – også når de går dårligt. "Holdt opskriften sidst?" viser, hvordan toppen for tre måneder siden har klaret sig mod alle papirer. "Svagest lige nu" viser bunden af listen.
- **I chatten:** spørg "hvad er dine bedste bud?" og få ranglisten som kort.
- **Nyheder:** egen fane med op til 30 overskrifter og filtre for danske, internationale og nyheder om dine egne papirer.
- Ranglisten er en måling, ikke en anbefaling. Jarvis kender ikke din økonomi og lægger ingen ordrer.
- **Egen kategori i menuen:** Investering står nu for sig selv i Værktøjer (ikke under Salg og marked) med Investering, Jarvis' bud, Spørg om et papir, Kursalarmer, Trader: scan, Tidsmaskine og Papirkonto.

## v320 – Mere detaljeret optegning og flere ting at bede Jarvis om
- **Inventar fra tegningen:** badekar, toilet, håndvask, bruser, køkken, køleskab, komfur, skabe, senge m.m. aflæses fra billedet og sættes samme sted. Rum uden aflæst inventar møbleres efter rumtype.
- **Nye ting du kan sige:** “gør badet 3 meter bredt”, “flyt vinduet i stuen 40 cm mod øst”, “gør døren 1 meter bred”, “indret værelse 1”, “ryd møblerne i stuen”, “flyt sofaen mod nord”, “drej sengen”.
- **Jarvis kender tegningen bedre:** han får nu at vide, hvilke døre, vinduer og møbler der er i hvert rum, så han kan forstå “vinduet” og “sofaen”.

## Design-studie: flyers, plakater, opslag, invitationer, CV og præsentationer – som Canva (app v319)

- **Ny side: Design-studie** (Skab og undersøg → Design-studie). 14 skabeloner (flyer, plakat, Instagram-opslag og -citat, story, invitation, CV, visitkort, menukort, præsentation, gavekort/diplom, Facebook-cover, nyhedsbrev, tomt) i 6 farvepaletter, og 10 formater fra A4/A5/A3 til Instagram, story, 16:9 og visitkort.
- **Ret som i Canva:** tryk for at vælge, træk for at flytte (klikker på sidens midte og kanter), træk i hjørnet for at skalere, drej med håndtaget, dobbelttryk på en tekst for at skrive i den. Panel med skrift (6 skrifttyper), størrelse, fed/kursiv/versaler, justering, farver, kant, runde hjørner, gennemsigtighed, forrest/bagerst, kopiér, lås og slet. Baggrund med farve eller forløb, hele paletter med ét tryk, flere sider, fortryd/gentag (også Ctrl/Cmd+Z), piletaster.
- **Billeder:** dine egne (skaleres ned på telefonen) eller gratis fotos (Wikimedia) ud fra et søgeord.
- **Jarvis designer med stemmen:** "lav en plakat til julefrokosten" → studiet åbner, og designet bygger sig op, mens AI'en skriver. Bliv ved: "gør titlen guld og større", "tilføj et billede af en kop kaffe", "lav en side mere", "skift til Instagram-opslag".
- **Gem som rigtig PDF** (i papirstørrelsen, fx A3 = 297 × 420 mm, ca. 200 dpi) og **PNG** – uden udskriftsvindue; på telefonen via Del-arket. PDF-biblioteket (pdf-lib, MIT) ligger i appen, så det virker uden net.
- Dine designs gemmes på enheden under "Mine designs".
- "Skriv" tager stadig breve, rapporter, artikler m.m.; flyers, plakater, invitationer, foldere og CV går nu til Design-studiet.

## v318 – Tal med Jarvis om tegningen, og billede i chatten virker igen
- **🎙 i Tegning:** tryk på mikrofonen øverst og sig, hvad der skal ændres. Jarvis udfører det, siger hvad han gjorde, og lytter videre, til du siger "stop".
- **Ændringer i små skridt:** flyt en væg, sæt/fjern dør og vindue, fjern en væg mellem to rum, omdøb rum, sæt møbler, skift tag, etager og væghøjde. Før skulle AI'en skrive hele huset om for hver ændring og ødelagde resten.
- **Chat:** et billede af en plantegning tegnes nu op med den nye metode. Fejlen "null is not an object (id.kategori)" er rettet.

## Skriv: Jarvis skriver og designer et dokument, mens du taler – og gemmer det som PDF (app v316)

- **Sig "skriv et brev til udlejeren om varmen"** (eller "lav en pdf til kunderne", "design en folder", "diktér") → siden **Skriv** åbner, og Jarvis begynder at skrive. Nye afsnit kommer frem, mens AI'en skriver.
- **Tal videre:** "tilføj et afsnit om priser", "gør indledningen kortere", "fjern afsnit 3" – Jarvis bygger videre på dokumentet, mens mikrofonen lytter.
- **Diktat:** sig "diktér", så skrives det, du siger, ordret. "Ny overskrift Priser", "punkt gratis fragt", "nyt afsnit", "slet sidste sætning", "stop diktat".
- **Design:** fem temaer (Klassisk, Moderne, Elegant, Farverig, Minimal), egen farve og en forside – med stemmen ("gør det elegant") eller knapperne. Gratis billeder, når Jarvis foreslår dem.
- **"Gem som PDF"** åbner udskriften, hvor du vælger Gem som PDF. Dokumentet gemmes løbende under Dokumenter. Fortryd og nyt dokument.
- Findes i menuen (Skab og undersøg → Skriv), i søgningen og med "åbn skriveren".
## v317 – Plantegning fra billede tegnes rigtigt op
- **Ny metode:** AI'en peger rummene ud på billedet og læser de trykte mål; vægge, målestok, døre og vinduer regnes derefter ud i Jarvis. Før skrev AI'en selv alle vægge og digtede et andet hus.
- **Alle rum med:** også gang, entré, wc, bryggers og udhus – og husets rigtige form med fremspring.
- **Målestok fra de trykte mål** (fx "3,46m"); uden mål bruges et anslået areal.
- **Besked bagefter:** hvor mange rum, m², døre og vinduer der blev fundet, og hvad der blev udeladt (fx overdækket terrasse).

## v315 – Billeder i chatten virker igen, og plantegninger kan tegnes op

- **Fejlen:** "billedforståelse kræver en vision-model". Groq har kun én åben billedmodel tilbage (qwen3.8), og beskeden var 292 tokens for lang til dens loft på 7.000 pr. minut. AI-serveren holder nu billedkald på højst 4.000 tokens, så to kald kan nås i samme minut, og de døde modeller er fjernet.
- **Plantegning som billede:** Jarvis genkender den og tilbyder at tegne den op. "Tegn den op" laver et nyt projekt i Tegning. Man kan også skrive "tegn den" sammen med billedet.
- Tests: `tests/api.test.mjs`, `lite/tests/image_plan_ui.py`.

## v314 – Tegning: fuld skærm er nu et valg

- Tegning ligger inde i appen igen, så topbjælke, menu og dok er synlige. Knappen ⤢ øverst til højre slår fuld skærm til; ⤢, ‹ eller Esc slår den fra. Tegning starter altid inde i appen.
- Layoutet følger fladens egen bredde og ikke skærmens, så det passer, når sidemenuen foldes ud eller ind. På telefon står de fem flader øverst som faner, når dokken er synlig.

## Jarvis lytter hele tiden – og flere sider bygger sig op, mens du taler (app v312)

- **Lyt hele tiden (overalt):** du kan tale videre, mens Jarvis tænker. Næste sætning bliver hørt og vist med det samme, og Jarvis svarer på dem i rækkefølge. Jarvis venter med at tale, til du er færdig med din sætning. Mikrofonen slukker ikke længere efter et par tavse runder – kun når du siger stop eller trykker. Kan slås fra under Tale og stemme ("Lyt hele tiden").
- **Lærredet** lytter, så længe det er åbent.
- **Sider der lytter med:** på Animationer, 3D-print og Studio går hver sætning direkte til siden, og den ændrer sig med det samme – uden chat og uden oplæsning:
  - Animationer: "titlen skal være Sommerudsalg", "tilføj gratis fragt", "skift til klaptavle", "gem videoen".
  - 3D-print: ny måde **Med ord** – "en knage til badeværelset, 6 cm høj", "gør den 1 cm bredere", "tilføj to skruehuller". Også med tekstfelt og fortryd.
  - Studio: siden bygges, mens du taler ("lav en overskrift", "tilføj en graf over omsætningen").
- Rettet: en optagelse kunne hænge, hvis Jarvis begyndte at tale, mens mikrofonen stadig var åben.
- **Lærredets 3D** bruger nu 3D-biblioteket, der ligger i appen (virker uden net), og den flade tegning skjules rigtigt i 3D.
## v313 – Egen plantegning for hver etage
- **Etagevælger** oven på planen (Stue / 1. sal / 2. sal), når huset har flere etager.
- **Øvre etager** har egne indervægge, rumnavne, inventar og vinduer. Ydervæggene følger stueplanet.
- **3D, snit og mængder** bruger etagens egen plan; hver etage har sin egen fortryd-historik.

## Nyt udseende i hele appen: Studio (app v311) – 22. december 2026

- **Studio** er det nye standardtema: rolig grafit, tydelig skrift og én farve til det vigtige – samme stil som den nye Tegning. Det gælder alle sider: forside, chat, Firma, Bolig, agenter, opgaver og indstillinger.
- **Forsiden** starter med hilsen og ét stort spørg-felt. Uret, scanlinjen, den store kugle og det tomme live-felt er væk, så dine kort kommer op på første skærm.
- Større skrift og knapper, almindelige overskrifter i stedet for spærret "computer-skrift", og de seks nøgletal i Firma står på én række.
- Alle skiftes én gang fra Holo til Studio. Holo og de andre temaer findes stadig under Indstillinger → Udseende, og har man selv valgt Azur, Guld, Arktis eller Nova, beholder man det.

## Tegning (CAD) bygget om fra bunden (app v310) – 22. december 2026

Opbygget efter de store tegneapps (Shapr3D, SketchUp til iPad, AutoCAD mobil, magicplan) – på telefon, iPad og computer.

- **Tegningen er hele skærmen.** Topbjælke, sidemenu og dok er væk herinde; ‹ fører tilbage, hvor du kom fra. Knapperne ligger som få øer i kanten.
- **Fem arbejdsflader i stedet for 11 faner:** Plan, 3D, Design, Tegninger (plan 1:100, snit, facader, tag, el og ventilation, kloak) og Projekt (rum, tilbygning, eksport).
- **15 værktøjer samlet i 6 grupper:** Vælg, Væg, Åbning, Indret, Mål, Ret. Vejledningen står på selve tegningen med en Færdig-knap, og egenskaber kommer frem, når man vælger noget.
- **Design foregår på huset i 3D:** vælg tegl, tag eller vinduer, og se huset skifte. Kameraet bliver, hvor du satte det, og taghældningen følger fingeren. Ét afsnit ad gangen i stedet for en side på 3.300–5.000 px.
- **3D er ny:** himmel, sol og bløde skygger, græs, træer, spejling i glas og zink, trægulv og fliser, rigtige møbler i stedet for klodser, lysninger i vindueshuller, blød drejning, dobbelttryk for at zoome ind, og visning fra alle fire verdenshjørner. "Gå ind" starter med det bedste kig i det største rum.
- **3D virker uden net:** motoren (three.js r160, MIT) ligger nu i appen i stedet for at blive hentet fra en fremmed server. Gælder også hologram og 3D-print.
- Rettet: siden hoppede til toppen ved hvert valg i Design; 3D glemte kamera og til/fra-valg ved hver ændring; hvert valg byggede 3D-programmerne forfra; gul isolering kunne ses i vindueshullerne.
- Erstatter navigationen og 3D-visningen fra v289 og v290. Beholdt derfra: rumnavne, der tilpasser sig rummet, tagsten og false med struktur, og plan og 3D side om side på brede skærme (v297) og nøgletallene i Rum, Snit og Facader (v300 og v302).
- Ny test: `lite/tests/tegning_ui.py` (syv skærme, rigtig WebGL).

## v305 – Rigtige sider bag arbejdskortene

- **Mål:** fremdrift dag for dag mod et jævnt tempo, hvad du mangler pr. dag, og hvilke fakturaer, opgaver, kunder eller vagter der tæller med.
- **Omsætning:** 12 måneder, betalt og ikke betalt, og dine største kunder. Kortet åbner nu sin egen side i stedet for Firma.
- **Leads:** fra fundet til møde, og en liste du kan filtrere på opfølgning, udkast og svar. Et tryk åbner firmaet i chatten.
- **Tilbud → ordre, Papirkonto og Venter på dig** har også fået deres egne sider.
- **Hjemmeside-status:** Jarvis husker målingerne på enheden og viser svartiden over tid, og hvornår siden ikke svarede.
- **Rettet:** ugen på Mål-kortet begyndte om søndagen i dansk tid. Nu går den fra mandag til søndag.
- **Rettet:** et spørgsmål sendt fra en anden side gik tabt, hvis man gik videre, lige før chatten nåede at sende det. Nu venter det og bliver sendt, når du åbner chatten igen. Bolig-siden fejlede også, hvis man forlod den, mens kortet blev hentet.

## v303 – Hurtigere test, sikrere udgivelse og en rettelse på Enheder

- **Enheder:** søgte man, mens siden stadig hentede, kunne et gammelt svar lægge sig oven på de nye tal. Nu tegnes kun det nyeste. (Det var også grunden til, at testen fejlede en gang imellem.)
- **Udgivelse:** ændringer tæt på hinanden annullerer ikke længere hinandens udgivelse af appen. Den, der er i gang, bliver færdig, og derefter udgives den nyeste.
- **Test:** hver ændring testes én gang i stedet for to, og en ny ændring til samme PR stopper den gamle test, så køen bliver kortere.
## v304 – Huse i to og tre etager
- **Etager:** ⋯ → Etager skifter mellem 1, 2 og 3. Facaderne får fuld højde, stueplanets vinduer gentages ovenpå (døre bliver til vinduer), og taget løftes.
- **Følger med overalt:** 3D, hologram, facader, snit (med etagedæk og kote pr. etage), arealer og mængder.
- **Fra adresse:** siger BBR to etager, tegnes huset nu i to etager i stedet for kun stueplanet.
- **Rettet:** vinduer over hinanden blev dækket af væggen i 3D.

## Backend: sikkerhedsopdatering af Pillow og wcmatch

- Pillow (GHSA-rr9w-vmjp-9cg9): der findes endnu ingen rettet udgave. Fejlen sidder i `ImageMath`, som hverken Jarvis eller dens pakker bruger, så den kan ikke ramme Jarvis. Sikkerhedstjekket springer netop den fejl over, indtil Pillow 13.1.0 udkommer – så skal Pillow opdateres og undtagelsen fjernes.
- wcmatch (hentes med af e2b) skal være mindst 13.0: ældre udgaver kan låse processoren med særlige filnavnsmønstre (GHSA-5fhc-4v76-7q52).
- Sikkerhedstjekket på GitHub bliver grønt igen.

## Investering: reserve, når kurskilden ikke svarer (app v301)

- Svarer Yahoo ikke serveren, viser Investering nu **seneste lukkekurs fra Stooq** i stedet for "ingen kurs" – for amerikanske aktier, S&P 500, Nasdaq, DAX, guld og dollar/euro i kroner. Papirerne mærkes "lukkekurs", og siden siger det øverst.
- Grafen (1 uge til 5 år) falder tilbage til daglige kurser fra Stooq på samme måde. Dagens forløb kan ikke vises uden Yahoo.
- Danske aktier, C25, VIX, renten og olie har ingen reserve endnu.
- **Markedsnyheder på dansk:** nyhederne på Investering kommer nu fra DR Penge, Børsen og MarketWatch (udgivernes egne RSS-feeds) i stedet for GDELT, som afviste serveren med "for mange forespørgsler". Danske aktier viser de overskrifter fra DR og Børsen, der nævner dem. Stemningsprikken forstår nu også danske ord (stiger, dykker, opjusterer, underskud …).
## v302 – Rum og Design
- **Rum:** nøgletal øverst (antal rum, nettoareal, opholdsrum, rum der mangler dagslys) og hvor meget glas der mangler i hvert rum.
- **Design:** stilarterne står i to kolonner med farvebånd, så der skal rulles halvt så meget.

## v300 – Nøgletal i Snit og Facader, roligt 3D-kamera
- **Snit:** væghøjde, kiphøjde, taghældning og husdybde står over tegningen.
- **Facader:** antal vinduer, glasareal, glas i forhold til gulv (advarer under 10 %) og kiphøjde.
- **Side om side:** 3D beholder synsvinklen, når du retter i planen.

## Gratis billeder i chatten og på Billeder (app v298) – 22. december 2026

- **Chatten laver selv billeder**: "lav et billede af …" → nyt chatværktøj `image_make` kører med det samme (ingen Udfør)
  og viser billedet med Gem, Del og Redigér. Den gratis chat-AI skriver en detaljeret engelsk fotobeskrivelse først.
- **Gratis, direkte fra telefonen** (`lite/imagegen.js`) – ingen server, nøgle eller betaling: Pollinations (FLUX, 5–20 sek.)
  først; svarer den ikke eller kræver nøgle, overtager AI Horde (frivilliges grafikkort, Juggernaut XL og andre
  fotorealistiske SDXL-modeller, typisk 1–5 min. i kø). Status vises mens der ventes.
- **Redigér med AI gratis**: Billeder-siden og chatten ("gør himlen mere orange" + vedhæftet billede) bruger AI Hordes
  img2img. "Forrige version" fortryder.
- **Billeder gemmes kun på enheden** (`lite/gallery.js`, IndexedDB), ikke i samtalen – så de sendes ikke med synkroniseringen.
- Billeder-siden brugte før `/api/image`, som aldrig er udgivet (betalt, holdt ude af `deploy-gateway.mjs`) → gav fejl. Den
  bruger nu den gratis motor. `api/image.js` ligger der stadig til en evt. betalt opgradering.
- Manager-agenten "billede" har fået `image_photo_create`. Test: `lite/tests/imagegen.test.js`, browsertest `lite/tests/imagegen_ui.py` (i CI).
## v296 – Kortene på forsiden og siderne bag dem er lavet om

- **Når du trykker på et kort**, får du nu en rigtig side i stedet for det samme lille kort på en tom flade:
  - **Vejr:** time for time i et døgn, 7 dage, vind, nedbør, UV og solopgang – og én sætning om, hvornår det regner.
  - **Krypto:** graf for døgn, uge, måned og år, højeste og laveste pris, markedsværdi og rekord. Tryk på en mønt for at skifte.
  - **Elpris:** hele døgnet i søjler, i dag og i morgen, og hvornår de tre billigste timer i træk er.
  - **Valuta, luftkvalitet, nedtælling, helligdage og ur** har også fået deres egne sider.
- **Kortene på forsiden:** ens, afrundede kort med almindelig skrift. Væk er "01 //"-numrene, skrivemaskineskriften, de stiplede linjer og de sekskantede ikoner. Hver korttype har sit eget ikon, krypto har små grafer, og elpris viser timen nu og den billigste.
- **Rettet:** elpris-kortet kunne pege på en billig time, der ikke var med i grafen. "−0,0 %" vises ikke mere.
- Alle tal kommer fra de samme gratis kilder som før. Ingen nye nøgler og ingen udgifter.

## Intelligence Engine 1.1 – prøvet mod de rigtige kilder (app v295)

- **Søgeplan:** spørgsmålet laves om til søgeord på dansk og engelsk, og hver kilde får dem, den forstår. Før fik engelske databaser den danske sætning og svarede ofte intet.
- **Relevans før pålidelighed:** kilder, der ikke handler om emnet, ryger ud. Før kunne en fin, men irrelevant artikel ligge øverst.
- **Rapporten bliver skrevet:** store undersøgelser var for store til Groqs minutloft og endte som en linkliste. Nu holdes størrelsen, og for store opgaver går videre til en model med mere plads – også for de andre server-agenter.
- **Ærlig påstandskontrol:** en kildehenvisning er ikke længere nok til "Verificeret". Tal og indhold holdes op mod kildens tekst, og en AI-sammenfatning tæller aldrig som kilde.
- **Reparerede kilder:** data.gov (nyt API), Marginalia (nyt API), Common Crawl (ældre indeks som reserve), PubMed (resuméer og relevans), GitHub (relevans i stedet for flest stjerner).
- **Test alle kilder** i Intelligence Center, og en ugentlig live-prøve i GitHub Actions.

## Investering: ny side med marked, liste, beholdning, signaler og nyheder (app v294)

- **Ny side Investering** (Mere → Salg og marked, kommandopaletten, eller `#invest`). Den opdaterer selv hvert minut, mens den er åben.
- **Markedet nu:** C25, S&P 500, Nasdaq, Europa, DAX, VIX, renten, dollaren, guld, olie, Bitcoin og Ethereum med dagens ændring.
- **Sådan bevæger markedet sig:** et kort AI-overblik, der kun bygger på de viste kurser og dagens overskrifter (gemmes i 20 minutter).
- **Min liste** og **Største bevægelser i dag**; tryk på et papir for graf (1 dag til 5 år), nøgletal, det testede signal, nyheder med stemning, kursalarm og "Test en handel".
- **Min beholdning:** skriv hvad du ejer, og se værdi i kroner, dagens bevægelse og gevinst siden køb. Advarer, når ét papir fylder over 40 %.
- **Signaler på min liste:** udbrud, oversolgt og tæt-på-udbrud med forslag til stop og mål (samme måling som Trader).
- **Besked i løbet af dagen:** serveren tjekker listen og beholdningen og sender en notifikation, når en aktie flytter sig 3 % eller en mønt 6 % (én gang pr. papir pr. retning pr. dag).
- Kurser: krypto fra CoinGecko, aktier fra Yahoo Finance (kan være 15 minutter forsinkede). Med en gratis Finnhub-nøgle (Konto → Nøgler) bliver amerikanske aktier realtid, og P/E, vækst og næste regnskab vises.
- Siden lægger ingen ordrer og er ikke investeringsrådgivning.

## Trader i chatten: tidsmaskine, signaler og papirkonto som kort

- **Tidsmaskinen** viser nu, hvor ofte handlen rammer målet, som ét stort tal med en bjælke over udfaldene (mål, ingen af delene, stop), en tydelig vurdering og indgang, stop og mål samlet. Knapperne "Hvor mange må jeg købe?" og "Prøv på papir" fører videre.
- **Signaler på din liste** står som ét felt pr. papir med mærke (Udbrud, Oversolgt, Tæt på) og knappen "Test i tidsmaskinen".
- **Positionsstørrelse, papirkonto, nyheder og kursalarmer** har fået samme kort i stedet for tabeller og lange tekster.

## Aktier i chatten: analysen som ét kort

- **Kort i stedet for tekstvæg:** Spørger du Jarvis om en aktie eller kryptovaluta, får du ét kort med kurs, afkast (1 uge til 1 år), graf, det målte signal, nøgletal og de vigtigste nyheder – ikke en lang tekst efterfulgt af de samme tal.
- **Ærligt signal:** Kortet siger tydeligt, når signalet ikke har nogen målt fordel, og at det så ikke skal bruges som købssignal.
- **Knapper:** "Åbn med graf" går direkte til papiret under Investering, "Følg" lægger det på din liste, og "Test en handel" prøver det i tidsmaskinen.
- **Største bevægelser** viser ikke længere samme papir to gange.

## Investering: sammenlign, hent beholdning ind, fordeling og regnskabsdatoer

- **Sammenlign papirer:** Vælg op til fire fra din liste og se, hvem der har klaret sig bedst over 1 måned, 6 måneder, 1 år eller 5 år – alle regnet i procent fra samme startdag.
- **Hent din beholdning ind på én gang:** Eksportér fra Nordnet eller Saxo (eller et regneark), vælg filen, og Jarvis læser navn, antal og købskurs. Du kan også bare skrive "10 NVDA 100". Symboler, Jarvis kun har gættet ud fra navnet, er markeret, så du kan rette dem først. Filen bliver på din enhed.
- **Fordeling:** Se, hvor meget hvert papir og hver valuta fylder – med besked, hvis tre papirer er næsten det hele, eller hvis det meste ligger i dollar.
- **Kommende regnskaber:** Hvornår selskaberne på din liste aflægger regnskab, nærmeste først. Kræver den gratis Finnhub-nøgle og dækker kun amerikanske aktier.

## Bolig: Jarvis søger selv på DBA (app v293)

- Når du beder om en handlingsplan, **søger Jarvis nu selv på DBA** efter de ting, hvor brugt sparer mest (højst 6 søgninger), og sætter de billigste annoncer ind i planen med link til annoncen. Ingen bogmærke nødvendig. Ny knap **Søg på DBA nu** på planen.
- Samme søgeord slås højst op hver 6. time, og serveren gemmer hvert svar i en time, så DBA ikke belastes.
- "Gives væk" læses som gratis.
- **Ikke automatisk:** Facebook Marketplace (kræver dit login) og Boliga (deres robots.txt forbyder automatiske postnummer-søgninger og AI-robotter). De virker fortsat med "Send til Jarvis"-bogmærket fra din egen browser.

## Lærred: Jarvis tegner, mens du taler (app v292)

- **Sig "tegn en raket"** (eller skriv det i chatten) → lærredet åbner, og Jarvis begynder at tegne med det samme. Figurerne kommer frem én ad gangen, mens AI'en skriver.
- **Bliv ved med at tale:** på lærredet lytter Jarvis hele tiden. Hver sætning tegnes for sig, mens mikrofonen allerede hører den næste – den venter ikke på et svar og læser ikke op. "Giv den røde finner", "flere vinduer", "gør flammerne større" bygger videre på tegningen.
- **"Lav det om til 3D"** → samme tegning som 3D-model (drej med fingeren). **"Lav det om til en video"** → Jarvis finder på en bevægelse (raketten letter) og afspiller den. **"Gem"** gemmer billede eller video. Også: "fortryd", "start forfra", "tilbage til 2D", "stop".
- Tegn selv med fingeren (✏️). Kortere pause (1 sek.) før en sætning sendes på lærredet, og Jarvis stopper ikke efter få sekunders stilhed.
- Byggetegninger ("tegn plantegningen", "carport", "tilbygning") går stadig til Tegning/CAD.
- Findes under Mere → Værktøjer → Lærred, i søgningen og med "åbn lærredet".

## AI: Mistral (open source) som hovedmodel, NVIDIA som reserve

- **Mistral først:** Når `MISTRAL_KEY` ligger på Vercel-projektet `jarvis-ai`, svarer Jarvis med Mistrals open source-modeller (Mistral Large 3 og Small 3.2, Apache 2.0). Gratisplanen har ca. 500.000 tokens i minuttet mod Groqs 8.000, så lange samtaler giver ikke længere "for stor"-fejl. Mistral kan også se billeder. Uden nøglen kører alt som før med Groq forrest.
- **Groq er reserve:** De to Llama-modeller, der svarede "findes ikke" (404), er fjernet fra listerne (samme rettelse som PR #233).
- **NVIDIA som ekstra reserve:** Ny udbyder med open source-modeller fra build.nvidia.com (`NVIDIA_KEY`). Det er en prøvetjeneste, så den bruges kun, når `AI_ALLOW_UNVERIFIED_FREE_PROVIDERS=true` også er sat.
## v291 – Chatten: intet dækker skrivefeltet eller svarene

- **iPad:** Tale-knappen i bundmenuen stak et par millimeter op over skrivefeltets kant. Skrivefeltet sidder nu lidt højere, så de ikke rører hinanden.
- **Computer:** Den runde "Tal"-knap nederst til højre lå oven på svarene og forslagene i chatten. Den er skjult i chatten, fordi skrivefeltet har sin egen mikrofon. På de andre sider er den der stadig.
- Browsertesten tjekker nu på mobil, iPad og computer, at intet ligger oven på skrivefeltet.
## v297 – Tag med struktur og plan + 3D side om side
- **3D:** tagsten i rækker (skygge under hver række, små farveforskelle) og stående false på metaltag.
- **Brede skærme:** plan og 3D står side om side på iPad på langs og computer; 3D følger med, når du retter i planen.

## v289 – Rettet: Live hoppede tilbage, når man gik til en anden side

- **Fejlen:** Live-siden spørger serveren hvert par sekunder og tjekkede kun, om pladsen på skærmen stadig fandtes, ikke om man stadig var på Live. Pladsen (#view) genbruges af alle sider, så Live tegnede sig selv oven på Opgaver, Chat og de andre sider, når næste svar kom. Kontrolcenteret, System og flere andre sider havde samme svaghed.
- **Rettelsen:** Hver side får sit eget, friske #view. Den forrige sides opdateringer stopper derfor af sig selv. Dermed er det rettet for alle sider på én gang. Sider, der stadig er ved at blive hentet, når man går videre, startes heller ikke længere. Gamle klik-håndterere på #view (fx fra Opgaver og Viden) følger heller ikke længere med til næste side.
- Afprøvet: Live → Opgaver, Chat, Forside, Kontrolcenter og Mere. Ingen Live-indhold og ingen Live-kald efter skiftet. Den gamle version tegnede Live oven på siden 6 gange på 15 sekunder.
## Rettet i v310: spørgsmålet gik tabt, når man skiftede side med det samme

- Skiftede man side lige efter at have spurgt Jarvis, blev spørgsmålet hverken gemt eller besvaret. Nu gemmes det, og svaret laves færdigt. Test: `reno_ui.py`.
- Bolig: et svar, der kommer efter et sideskift, giver ikke længere en fejl.

## v290 – 3D-modellen og fanerne i Tegning
- **3D:** himlen lyser huset op og spejler sig i ruderne, græs og terræn har struktur og fortsætter til horisonten, blød kontaktskygge under huset, træer i haven, blødere skygger.
- **Fanerne:** handlingsknapper i én rullebar linje, nøgletal i ét samlet felt, rolige noter og tegningsark med ramme – mere tegning på skærmen.

## Rettet: "AI-udbyderen svarede med en fejl"

- **Årsag:** Groqs gratis niveau tillader kun ca. 8.000 tokens pr. minut pr. model, og én forespørgsel tæller både samtalen og den plads, der er sat af til svaret. Jarvis' forespørgsler var vokset til 8.300–8.600 tokens, så alle modeller afviste dem, og reserve-udbyderen (Gemini) kræver nu betaling.
- **Rettelse på serveren:** Forespørgslen gøres nu så lille, at den passer, før den sendes – først ved at sætte lidt mindre plads af til svaret, og om nødvendigt ved at lade de ældste beskeder i en lang samtale ude (systemprompten og din nyeste besked bevares altid). Afviser en model den alligevel, prøves samme model igen med en mindre forespørgsel.
- Fejlbeskeden viser nu den rigtige årsag i stedet for den sidste udbyders fejl.

## v288 – Chatten starter i bunden på iPad og computer; gadesøgningen vises med det samme

- **iPad og computer:** Safari har ikke den funktion, der holder siden fast, når noget indlæses sent (billeder, tegninger, sagskort). Derfor kunne chatten ende et stykke oppe, så man selv skulle rulle. Nu følger chatten med, så længe du står i bunden – også senere end de første sekunder. Ruller du selv op, slipper den.
- **Søgning på en adresse (sagskortet):** Kortet opdaterede den udgave, der blev tegnet først. Blev chatten tegnet om undervejs (fx når svaret var færdigt), kom resultatet først frem, når man gik ud og ind af chatten. Nu opdateres altid det kort, du ser.
- Browsertesten kører nu også på iPad og stor skærm og efterligner Safari.
## v289 – Tegning: ny navigation og 3D-visning
- **Fire faste grupper** (Model · Tegninger · Teknik · Projekt) med fanerne som piller – alle 11 faner nås med to tryk uden at rulle sidelæns.
- **3D:** visningsterning (Top/Syd/Øst/3D) oven på modellen, 2D/3D-genvej begge veje, himmel med overgang, værktøjer i fast gitter der ikke gemmer sig bag bundmenuen.
- **Plan:** rumnavne tilpasser sig rummet (skrumper/forkortes) i stedet for at ligge oven i hinanden.

## v287 – Husanalysen rettet ud fra de rigtige serverlogs
- **Fejl fundet:** sagskortet gik ned ("draw is not defined"), når det blev startet fra chatten – kortet kom først frem efter genstart. Rettet.
- **Bygningsomrids:** hentes nu fra OpenStreetMaps eget API først; Overpass-spejlene svarede "200 OK" med en fejlside og gav intet hus.
- **Luftfoto:** Esri hentes i Web Mercator først (UTM-kaldet gav fejl 500 hver gang).
- **Adresse:** "Danmarksgade 31, 7430 Ikast" i stedet for "31, Danmarksgade, Marienlund …" – salgsopslag søgte før kun på "31".
- **Sagskortet:** nyt udseende (nøgletal i én linje, tjekliste, store knapper) og tydelig besked når Datafordeler-nøglen mangler.

## Mail i Jarvis' tema – og ingen hakken (app v286) – 21. december 2026

- **Mail følger nu Jarvis' tema** (mørk, dine farver og skrift) i stedet for Gmails hvide flade. Opbygningen er stadig som Gmail: søgefelt, chips, rækker med bogstav-avatarer, "til mig ▾", Svar-knapper og Skriv-knap.
- **Siden blev ved med at blive længere og hakkede:** nyhedsbreve med "100 % høj"-layout fik rammen om mailen til at vokse i ring (390 → 3.000+ px). Nu fryses højden, og mailen bliver præcis så høj som indholdet.
- **Computer:** mail er nu en fast side som Gmail – kun listen og mailen ruller, ikke hele siden. Topbjælken dækker ikke længere emnet, og Send-knappen bliver ikke skåret af.
- Temaets bevægende scanlinje er slået fra på mailsiden, så den ikke tegnes om hele tiden.
- Skriveren: bundlinjen er ikke længere gennemsigtig (Gem kladde lå oven i Vedhæft).

## Mail ser ud som Gmail (app v285) – 21. december 2026

- **Indbakken** som i Gmail: lys flade, søgefelt øverst, filtre som chips (Alle, Ulæste, konti, Jarvis svarer), runde farvede bogstav-avatarer, fed skrift for ulæste, afsender og tid på samme linje, emne og uddrag under.
- **"Skriv"-knappen** nederst til højre på telefonen og øverst til højre på computeren.
- **Læsevisningen** som i Gmail: emne med "Indbakke"-mærke, afsender med "til mig ▾" (tryk for Fra/Til/Cc/Dato), svar-pil ved den nyeste besked, og knapperne **Svar · Svar til alle · Videresend** under mailen. Mere (⋮): Svar til alle, Videresend, Opgaver, Åbn i Gmail, Kopiér.
- **Skriveren** som Gmails: Fra, Til, Cc/Bcc og Emne som linjer, stor skriveflade og blå Send-knap. Jarvis-hjælpen ligger i en diskret boks.
- **Billeder inde i mailen** (logoer og billeder sendt med mailen) vises nu.
- Bilag vises som Gmails bilagskort med filtype.

## Mail: svar som i Gmail – og Jarvis skriver svaret (app v284)

- **Svar direkte under mailen:** "Svar" og "Svar alle" åbner et svarfelt lige under tråden, ligesom i Gmail, i stedet for et stort vindue. Den store skriver (modtagere, emne, bilag) er ét tryk væk.
- **Lad Jarvis svare:** Ét tryk, så læser Jarvis hele tråden og skriver svaret. Du kan også skrive et par stikord ("ja tak, torsdag kl. 10"), så laver den resten. Ret med Kortere, Venligere, Mere formel eller Prøv igen.
- **Jarvis gætter ikke:** Mangler den en pris, en dato eller en beslutning, står der [UDFYLD: …] i teksten, og mailen kan ikke sendes, før du har rettet det.
- **Send med fortryd:** Du har 5 sekunder til at fortryde, og det sendte svar vises med det samme i tråden.
- **Kladder bliver liggende:** Det, du har skrevet, står der stadig, når du kommer tilbage til mailen. Har "Jarvis svarer" allerede lavet et udkast, ligger det klar i svarfeltet.
- Hurtigsvar lægges i svarfeltet, så du kan rette før du sender.

## Ejendomme i chatten: Jarvis finder selv og viser det pænt (app v283)

- **"Find alt" sker nu i chatten:** Bed Jarvis finde udgifter, lån eller husleje, så søger den selv i bank, mail og regninger og viser fundene som et kort i chatten. Før blev du sendt væk til en anden side. Tryk "Læg alle ind" eller "Vælg selv". Uden ejendomsnavn søger den i alle ejendomme.
- **Ærlig besked, når noget mangler:** Kortet viser, hvad banken og mailen gav, og tilbyder at forbinde dem, hvis de ikke kunne læses.
- **Pæne kort i stedet for tekstvægge:** Overblik, regnskab, udgiftstjek og salgsberegning vises som kort med store tal og knapper – ikke som en lang tekst efterfulgt af de samme tal igen.
- **Jarvis forstår flere måder at spørge på:** "Har lejeren betalt?", "Hvad er min friværdi?", "Hvad koster huset om måneden?" og lignende gav før chatten ingen adgang til ejendommene.
- Skrivefeltet har ikke længere dobbelt ramme, når du skriver.

## Ny plantype, tegningstjek og versioner (app v282)

- **Ny plantype – indgang midt på langsiden:** entréen ligger i soverumssiden med hoveddør mod vejen, mens stue og terrasse vender mod haven. Planforslagene viser nu op til seks forslag fordelt på to plantyper.
- **🩺 Tjek tegningen for fejl** (menuen ••• under Tegning): finder vægge uden længde, dobbelte vægge, hjørner der ikke mødes, skæve vægge og åbninger uden for væggen eller oven i hinanden – og retter dem med ét tryk. Løse ender i ydervæggen, manglende yderdør og skrå vægge meldes.
- **🕘 Versioner:** de seneste 8 versioner af tegningen gemmes automatisk med en log over, hvad der er ændret (fx "+1 vindue · tag 30° → 40°"). Gendan en tidligere version med ét tryk.

## Planforslag: flere måder at lægge rummene på (app v281)

- **🧩 Planforslag på sagskortet:** Jarvis lægger de samme rum ud på op til fire måder i husets omrids, giver hvert forslag point og en kort begrundelse, og viser dem som små plantegninger. Tryk for at vælge et andet.
- **Point gives for** stue og terrassedør mod sol (syd/vest ud fra husets rigtige nordretning), indgang mod vejen, terrasse mod haven, soverum mod den kølige side og et rent rumtjek.
- **Det bedste forslag vælges automatisk**, når en adresse tegnes – så stuen ikke længere tilfældigt havner mod nord. Dit eget valg huskes.

## Bolig: ret handlingsplanen, samme tal i score og plan, rigtige søgesider (app v280)

- **Ret planen selv:** sæt flueben ved de arbejder, der skal med, ret mængderne, og skift mellem "Jeg laver selv arbejdet" og "Håndværkere". Planen gemmes på boligen og opdaterer købscasen med det samme. Ny knap **Hent indkøbsliste (regneark)**.
- **Samme renoveringstal overalt:** scoren på boligkortet bruger nu handlingsplanens tal i stedet for et groft skøn pr. m². Vælg på kortet, om du selv laver arbejdet eller bruger håndværkere. Hver bolig viser renoveringsbeløbet.
- **Nyrenoveret sælges lidt dyrere:** købscasen og scoren regner med 1–8 % over områdets gennemsnit, afhængigt af hvor meget der renoveres. Det er en antagelse, den står i svaret, og du kan rette den i "Standard efter".
- **Boliga-søgesider læses rigtigt:** prisen står før adressen på Boliga, så hver bolig fik naboens pris. Rettet og tjekket mod en rigtig søgning i 8800 Viborg. Adresser med stednavn ("Østervang 19, Sparkær") og liggetid ("12 dg.", "8 md.") læses nu, og byggegrunde sorteres fra.
- **DBA-søgninger læses rigtigt:** titlen står før prisen på DBA. Rettet og tjekket mod en rigtig søgning. Betalte placeringer, "1 kr."-annoncer, legetøj og reservedele tæller ikke som billigste fund.
- **Hurtigere gennemgang:** adresser slås op fire ad gangen, og koordinater huskes, så næste gennemgang af de samme boliger ikke slår dem op igen.
- Browsertesten af handlingsplanen kører nu automatisk ved hver ændring.

## Mails vises som de er lavet (app v279) – 20. december 2026

- **Gmail-mails hentes nu i originalform** direkte fra Gmail: nyhedsbreve, ordrer, notifikationer og alt med layout vises med billeder, tabeller og links – ikke som en klump tekst med lange links (eller rå data, når teksten manglede).
- Mailen vises på en hvid flade i en lukket ramme: ingen scripts, ingen formularer, links åbner i en ny fane. Brede nyhedsbreve skaleres ned, så de passer på telefonen. Citeret tekst er skjult bag "···".
- **Bilag** vises under mailen med navn og størrelse og kan åbnes med ét tryk.
- Indbakken: afsender, dato og uddrag kommer fra trådens nyeste besked, og uddrag med "&#39;" og "&amp;" vises som almindelig tekst.
- Rigtige Til/Cc og Message-ID fra Gmail, så svar havner i den rigtige tråd.
## El, ventilation og åbent køkken (app v278)

- **Ny fane "El & vent." under Tegning:** el-plan med stikkontakter, lampeudtag og afbrydere pr. rum, faste tilslutninger (komfur 400 V, ovn, opvask, vask, tumbler), gruppeliste til eltavlen og HPFI. Ventilation med luftmængder (grundluftskifte 0,3 l/s pr. m², udsugning i køkken, bad, toilet og bryggers), anlægstype efter byggeår, indblæsning/udsugning pr. rum og skønnet kanallængde. Udskrift og SVG.
- **Åbent køkken:** ligger køkkenet inde i huset uden vindue, åbnes væggen mod stuen/alrummet, så det får dagslys.
- **Sammenhængstjek:** yderdør, bad/toilet, og om køkkenet ligger ved stue eller spiseplads.
- Garderobeskab i entréen og loftslem i gangen.

## Boliganalyse: handlingsplan med billigste materialer og maskiner (app v277)

- **Ny handlingsplan for renovering** (chat: "lav en handlingsplan for renoveringen", knappen **Handlingsplan** på hver bolig på kortet og på Bolig-siden): hvilke arbejder der skal laves og i hvilken rækkefølge (riv ned → tag/vinduer/isolering → el/VVS/varme → bad/køkken → gulve/maling), materialer med mængder og pris nyt og brugt, maskiner med anbefaling (lej, eller køb brugt og sælg igen), budget for gør-det-selv nyt, gør-det-selv brugt og håndværkere, buffer (15 %, 20 % før 1960) og timer/uger.
- Hvert materiale og hver maskine har links til **Facebook Marketplace, DBA, genbrug, byggemarkeder og udlejning i nærheden**.
- **Billigste fund:** Tryk på "Send til Jarvis"-bogmærket på en søgning på Facebook Marketplace eller DBA. Jarvis læser annoncerne på telefonen (ingen AI-kvote), kobler dem til planens materialer og maskiner og viser de tre billigste med besparelsen i forhold til ny pris. Jarvis henter aldrig selv fra Facebook eller DBA.
- **Bogmærket rettet:** "Send til Jarvis" sender nu siden efter `#` i stedet for `?`, så lange søgesider ikke bliver afvist af serveren. Kopiér bogmærke-/genvejskoden igen under Bolig → Købscase → "Send en bolig …" (det gamle bogmærke virker stadig på korte sider).
- Boligkortet på telefon: kortet er lavere, så resultaterne kan ses, knapperne står på én række, og der er et link til, hvordan bogmærket laves. "Regn casen" tager nu byggeår og energimærke med.
- Planen sætter renoveringsbeløbet i købscasen, så margin og maks. bud regnes med det.
- Autoriserede dele (el, vand/afløb, varmepumpe), asbest før 1986, vådrumsregler, tilskud og håndværkerfradrag står i planen. Priserne er vejledende 2026-niveau inkl. moms.

## Huset er færdigt indeni (app v276)

- **Inventar sættes ind automatisk** i huse tegnet fra en adresse: køkken, køleskab, bad (bruser, toilet, håndvask – også i smalle badeværelser), senge, sofa, vaskemaskiner.
- **Radiatorer under vinduerne** i huse før 2005 med vandbåren varme (nyere huse regnes med gulvvarme), og **varmeunit/teknikskab** i bryggers efter BBR's varmekilde (fjernvarme, varmepumpe, gas/olie).
- **Vindue i alle opholdsrum** med ydervæg, **terrassedøren er en rigtig dør** (skyde-/terrassedør i stedet for et vindue fra gulv til loft), og **bryggerset får en bagdør**.
- **Rumtjek:** dagslys (glasareal i % af gulvareal) og redningsåbning pr. rum; rum uden ydervæg eller med for lidt lys vises på sagskortet.

## Roligere forside og oprydning (app v275) – 20. december 2026

- **Forsiden er ca. 30 % kortere på telefon:** kernen er mindre, dine kort kommer lige efter live-strømmen, og agenterne står under dine kort. AI-kerne, systemmonitor, hukommelse og AI-modeller er skjult som standard (de står på Live og System, og kan hentes ind igen med ✎). Gamle gemte opstillinger skiftes én gang til den nye standard.
- **En fejl står ét sted:** er serveren, AI-motoren eller nettet nede, står det i én statuslinje øverst med "Prøv igen". Live-strømmen, kernen ("Offline" i stedet for røde "FEJL") og kortet Server-opgaver gentager det ikke længere, og "Intet presser sig på" vises ikke samtidig.
- **Højst ét kom-i-gang-kort ad gangen:** Kom i gang → Nyt i Jarvis (kun det nyeste) → Gør forsiden din.
- **Samme navne overalt:** siden bag fanen Agenter hedder nu Agenter (ikke Bots), "Ny agent", Live hedder ikke også "Kommandocentralen", og Indstillinger → Forbindelser.
- Større trykflader på "Alle →" og luk-krydser. Content-Security-Policy (`object-src 'none'; base-uri 'self'`).
- **Repo:** 117 testskærmbilleder (115 MB) fjernet fra roden og spærret i `.gitignore`. README beskriver, hvordan Jarvis faktisk kører i dag. Gamle statusfiler peger på `docs/JARVIS_IMPLEMENTATION_STATUS.md`.

## Tagrapport som de professionelle tagmålinger (app v274)

- **Ny fane "Tag" under Tegning:** tagplan set oppefra med nummererede flader (areal, hældning, hvilken vej de vender), og alle kanter farvet efter type med længde: rygning, grat, skotrende, tagfod, vindskede og inddækning.
- **Spild og materialer:** foreslået spildprocent efter tagets kompleksitet, spildtabel, og mængder for tagsten, undertag, lægter, rygningssten, skotrende, tagrender, nedløb, rendejern, sternbrædder og tagfodsblik.
- **Udskriv** som tagrapport, eller hent tagplan (SVG) og mængder (CSV). Er taget målt i Danmarks Højdemodel, bygger rapporten på den målte hældning.
- Hvor en fløj skærer ind i hovedtaget, tælles arealet ikke dobbelt.

## Rum-guide på sagskortet (app v273)

- **🛏 Ret rummene:** vælg antal soveværelser og badeværelser, og slå køkken-alrum, bryggers, gæstetoilet og kontor til eller fra. Jarvis tegner planen om inde i husets rigtige omrids med det samme – som guiderne i de store plantegningsprogrammer.

## Officielle omrids, højdemodel og ortofoto – som de professionelle tagmålere (app v272)

- **GeoDanmarks officielle bygningsomrids** (dem kommunerne selv bruger) hentes nu og vinder over OpenStreetMap.
- **Danmarks Højdemodel** (laserscanning, 0,4 m): tagtype (sadel, valm, pult, fladt), rygningens retning, taghældning i grader, tagfodens højde og husets højeste punkt måles i højdedata i stedet for at blive gættet ud fra farver på et foto. Murhøjden sættes efter målingen.
- **Huset findes i højdemodellen**, når kortet ikke har omridset: plane flader over 2 m ved adressen (træer sorteres fra).
- **GeoDanmarks forårs-ortofoto** (10-12,5 cm, lodret) bruges som luftfoto; Esri er reserve.
- **🔌 Datakilder** på sagskortet tester hver kilde for adressen og viser, hvad der virker. Alle de nye kilder kræver den gratis Datafordeler API-nøgle under Konto → Nøgler.

## Diagnose-knap på sagskortet (app v271)

- **🩺 Diagnose** på sagskortet kopierer en kort teknisk rapport: hvad BBR, kortet og luftfoto-målingen sagde, hvilket omrids der blev brugt, tagmålingen, fejl undervejs og hvad der blev tegnet. Ingen billeder. Bruges til at finde ud af, hvorfor et bestemt hus bliver tegnet forkert.

## Mine ejendomme: nyt, mere præmium udseende (app v270)

- Blødere hjørner, mere luft mellem kortene, større tal og en tydeligere forside med lys glød.
- Roligere overskrifter, pænere knapper og felter, og fundene i "Find alt" er nemmere at læse.
- På computer står en ejendom nu i en smallere, centreret kolonne i stedet for at strække sig over hele skærmen.
- Ejendomskortene løfter sig, når du peger på dem.

## Mail ser ud som en rigtig mail-app (app v269) – 13. december 2026

- Læsevisningen er lavet om: én slank bjælke med ikoner (tilbage, svar, svar alle, videresend og ⋯ for Opgaver, Åbn i Gmail, Kopiér), mindre emne, og Jarvis som tre små knapper (Opsummér, Hurtigsvar, Løs det) i stedet for syv store knapper i fire rækker.
- Afsender og tid står pænt på én linje (ingen overlap), "til mig" i stedet for din egen adresse, og automatiske afsendere vises med navn (notifications@github.com → GitHub).
- Svar-bjælken ligger nu over bundmenuen på telefonen: stor "Svar"-knap + ikoner for svar alle og videresend.
- Ingen emoji-ikoner længere (pilene blev vist som emoji på iPhone) – rigtige ikoner i mailen og mail-skriveren.
- **Rettet:** en side, der fejlede efter man var gået videre, kunne lægge sin fejlboks på den nye side.
## Bedre rækkefølge på forsiden (især telefonen)

- **Dine kort kommer meget tidligere:** Før stod alle syv paneler i kontrolcenteret først, og dine egne kort (genveje, nøgletal, I dag, Indbakke) begyndte på 4.-5. skærm. Nu er rækkefølgen kernen, live-strømmen, agenterne, **dine kort**, og nederst AI-kerne, systemmonitor, hukommelse og AI-modeller.
- **Du bestemmer selv:** Under ✎ står "Her kommer dine kort" som et skille. Paneler kan flyttes forbi det med ↑ ↓, både op over kortene og ned under dem. Gamle gemte opstillinger får skillet sat ind efter kernen, live-strømmen og agenterne.
- **Intet står to gange:** Agenter-kortet blandt dine kort skjules, når kontrolcenteret viser agenterne, og kommer tilbage, hvis du skjuler panelet eller folder kontrolcenteret sammen.
- På telefonen viser agent-panelet højst 4 agenter, de arbejdende først. Resten ligger under "Alle →".

## Mine ejendomme: ugentligt tjek, prisstigninger, skat og frister i Opgaver (app v267)

- **Jarvis tjekker selv bank og mail hver uge**, når du åbner Mine ejendomme. Nye fund vises øverst ("6 nye fund") og som mærke på ejendommen. Tryk "Tjek nu" for at tjekke med det samme. Baggrundstjekket bruger ikke AI-kvote.
- **Prisstigninger:** banken viser, når en fast udgift er ændret (fx forsikringen er steget fra 1.450 til 1.610 kr. i kvartalet), og du kan opdatere beløbet med ét tryk.
- **Flere ejendomme:** et fund i banken eller mailen foreslås kun på én ejendom (den, hvis adresse står i teksten, eller den, der mangler den slags udgift). Mails og regninger, der nævner en anden af dine ejendomme, springes over.
- **Skat (overslag)** under Regnskab: anslået skatteværdi af rentefradraget (ca. 33 % op til 50.000 kr./100.000 kr. for ægtepar, ca. 25 % derover), sommerhus med bundfradrag (13.800 kr. privat / 50.200 kr. via bureau i 2026, 60 % af resten beskattes) og overskud ved udlejning før og efter renter. Også i chatten (årsregnskab).
- **Frister → Opgaver:** betalinger, rentetilpasning og lejekontrakter kan lægges i Opgaver med påmindelse – én ad gangen eller alle på én gang.
- Renter i årsregnskabet tæller nu også bidragssatsen med.
## Mail: skarpere opsummering, klikbare links og "Løs det" (app v266) – 12. december 2026

- **Opsummér** giver nu et fast, kort format – *Kort*, *Du skal*, *Frist*, *Vigtigt* – med mailens egne navne, tal, datoer og fejltekster, og uden almindelige råd som "tjek loggene" eller "kontakt support".
- **✦ Løs det**: Jarvis tager mailen med i chatten, undersøger og løser det med sine værktøjer – eller siger præcis, hvad du skal gøre, med de rigtige links.
- Links i mails og opsummeringer kan klikkes (åbner i ny fane).
- **Rettet (server):** jarvis-backend bygger kun fra `main`. Hver preview-build bad Neon om en ny databasegren, og gratisplanens 10 grene var brugt (9 gamle preview-grene), så alle preview-builds fejlede med "Resource provisioning failed". Produktionen var ikke ramt.
## Agent-panelet: rigtige ikoner og kortere opgavetekst

- **Rettet:** Agenternes ikoner blev vist som tekst ("calendar", "briefcase", "megaphone") oven i agentens navn. Serveren sender ikonets navn, og det tegnes nu som et rigtigt ikon.
- Tjek-ind-opgaver forkortes: "Tjek-ind som Sekretær. Dit mål: Hold …" bliver til "Tjek-ind: Hold …".

## Kontrolcenteret: flyt og skjul paneler, svar ja/nej i live-strømmen, roligere opdatering

- **Panelerne kan flyttes og skjules:** Tryk ✎ øverst i kontrolcenteret, eller hold fingeren på et panel. Hvert panel får ↑ ↓ og et rødt −. Skjulte paneler står nederst som "+ Navn" og kan hentes igen. Dagens tidslinje og Hurtige kommandoer kan nu også lægges på. Opstillingen huskes pr. bruger.
- **Ja/nej direkte i live-strømmen:** Når en agent venter på dit ja, står handlingen med knapperne "Ja, gør det" og "Nej". Du behøver ikke skifte side.
- **Kun det ændrede panel tegnes om:** Før blev hele kontrolcenteret bygget op, når ét tal ændrede sig. Nu skiftes kun det panel, hvis indhold er ændret. Kernen og de andre paneler står stille.
- **Agent-panelet tilpasser sig skærmen:** Agenterne fylder pladsen ud (to pr. række på telefon, arbejdende agenter i fuld bredde), navne og opgaver brydes i stedet for at blive skåret af, og kortet reagerer straks på tryk. Tryk på en ledig agent udfylder "Spørg Jarvis" med agentens navn, så du kan skrive opgaven med det samme.
- **Rettet:** Forsiden kunne rulles sidelæns på telefonen, fordi kontrolcenterets baggrund stak ud over skærmen.
- 2 nye tests.
## Soltimer på grunden + nordpil i 3D (app v263)

- **Soltimer:** "🌤 Soltimer på grunden" i Sol-panelet regner for hver kvadratmeter af haven, hvor mange timer med direkte sol den får på den valgte dag – med skygge fra huset, taget, udhuse og hækken. Vises som farvekort på græsset (0–16 timer) med tal for terrassen og haven i gennemsnit. Skifter du dato, regnes det igen.
- **Nordpil** på jorden ved huset, så solstudie og skygger kan læses.

## Infrastruktur: 0 kr.-drift med Mac'en som server (gren feature/zero-cost-infrastructure-upgrade)

- **Fælles opgavekø** for alt, der ikke er en AI-agent: overlever genstart og nedbrud (checkpoints i Postgres), ingen dobbeltkørsel (idempotensnøgler), nye forsøg med stigende ventetid, og ærlig "uvist"-status, hvis noget måske allerede er sket.
- **0 kr.-tilstand** (`ZERO_COST_MODE=true`, standard): betalt AI, E2B og betalte forbindelser (OpenArt, Phone Harness, Bland) er blokeret. Intet slettes.
- **Computer:** browser på din egen server i stedet for E2B – læs, udtræk, skærmbilleder, forløb med godkendelse før alt, der sender, køber eller udgiver.
- **Telefoner:** iPhone via Genveje ("Hey Siri, Spørg Jarvis", Del-arket, notifikationer) og Android via ADB på Mac'en (status, skærmbillede, apps, tryk – med tilladelser pr. telefon). Fjern adgang virker med det samme.
- **Google:** Search Console og Analytics med rigtige tal, faldende søgninger, sider med lav klikrate, ugerapport og opfølgning på anbefalinger.
- **Sociale medier:** udkast, kalender, godkendelse og udgivelse til Facebook, Instagram, LinkedIn, YouTube, TikTok, Pinterest og Google Business Profile via deres officielle API'er – med deres begrænsninger vist ærligt.
- **Medier:** videoer med titelkort, billeder i bevægelse, dansk speak (Piper), undertekster og overgange – lokalt med FFmpeg, tilpasset Mac'ens hukommelse.
- **Mac-server:** worker i docker-compose, healthchecks, logrotation, ressourcegrænser, launchd-autostart og scripts til start/stop/status/backup/gendannelse.
- **Ny side Infrastruktur** i appen med alle seks motorer.

## Facader som rigtige opstalter + tagrender og lukket udhæng i 3D (app v251)

## Jarvis forbinder dine apparater uden nogen computer tændt (app v262)

- **"Lad Jarvis gøre det" virker nu også uden Mac:** er Jarvis til Mac ikke tændt, gør Jarvis det på sin skycomputer (Chrome i skyen). Du ser skærmen i appen, logger ind på "Åbn skærmen", når den beder om det, og trykker Fortsæt. Resten klarer Jarvis selv: den laver nøglen, registrerer appen eller trykker Tillad, og serveren forbinder.
- Mac'en bruges stadig først, når den er tændt, fordi du ofte allerede er logget ind i din egen browser.
- Skycomputeren kræver ejerens E2B-nøgle (Konto → Nøgler). Den slukker selv efter højst 1 time. Nøgler fjernes fra dens historik, og Jarvis skriver aldrig i adgangskodefelter.
- Rettet: Jarvis' egne krypterede apparat-forbindelser vises ikke længere i ejerens nøgleliste.

## Forsiden hakker ikke længere på telefonen

- **Ingen sløring bag panelerne:** De syv glaspaneler i kontrolcenteret slørede hver især det, der lå bag dem. Det er noget af det tungeste, en telefon kan tegne, især mens man ruller. Panelerne har nu en fast mørk baggrund og ser næsten ens ud.
- **Kernen er lettere:** 520 punkter på telefon i stedet for 1.400 (1.100 på computer), og gløden tegnes ikke længere som et filter oven på animationen.
- **Tegner kun om, når noget er ændret:** Før blev hele kontrolcenteret bygget op forfra hvert 10. sekund. Nu sker det kun, når tallene faktisk har ændret sig.
- Baggrunden følger siden i stedet for at stå fast, og de små bølger og blink animeres uden at flytte på resten af siden.
## Mail som en rigtig mailklient, med Jarvis indbygget (app v259) – 12. december 2026

- **Ny Mail-side**: alle konti i én indbakke med avatarer, ulæste og filtre pr. konto; på computer liste til venstre og mail til højre. Hele samtalen vises (ældre beskeder kan foldes ud, citeret tekst er foldet sammen).
- **Svar, Svar alle, Videresend** – svar alle udfylder CC (uden dig selv), videresend tager hele mailen med; svar citerer den oprindelige mail.
- **Jarvis skriver i mail-skriveren**: skriv kort hvad du vil sige ("ja tak, torsdag kl. 10") → Jarvis laver mailen i din tone. Knapper til Forbedr, Kortere, Længere, Venligere, Professionel, Ret stavning, Engelsk/Dansk – med Fortryd.
- **Hurtigsvar** (tre færdige svar at vælge imellem) og **Opsummér** på hver mail; **＋ Opgave** lægger mailen i Opgaver.
- **Vedhæft filer** (PDF, billeder, tekst, CSV – op til 8 MB), **signatur**, større skrivevindue, Ctrl/⌘+Enter, og **5 sekunders fortryd** efter "Ja, send". En ny mail, du lukker uden at sende, gemmes på enheden.
- **✦ Jarvis svarer**: går ulæste mails igennem, springer reklamer, nyhedsbreve og notifikationer over og skriver svar. Svarene lægges som kladder – eller sendes selv til dine **kendte kontakter**, hvis du slår det til (serveren tjekker modtagerne, at det er et svar, og dagsloftet). Kører også af sig selv hvert kvarter, mens appen er åben. Mails, du selv har åbnet, røres ikke. Kan også startes fra chatten.
## Mine ejendomme finder selv udgifter, lån og leje (app v258)

- **Find alt automatisk:** én knap øverst på hver ejendom gennemgår banken (op til et år), mailen inkl. PDF-bilag og Regninger-siden på én gang. Du ser, hvad hver kilde gav (og en knap til at forbinde den, hvis den mangler), og vælger selv, hvad der lægges ind.
- **Leje fra banken:** lejernes indbetalinger markerer måneder som betalt, og nye faste lejeindbetalinger foreslås som lejeindtægt.
- **Mail læser nu PDF-bilag** (regninger, policer, terminsopkrævninger) for mailkonti forbundet med IMAP. Mailene søges parallelt, og Jarvis siger tydeligt fra, hvis mailen ikke svarer, i stedet for "fandt intet".
- **Banken henter hele året** (før kun de nyeste 200 posteringer) og falder tilbage til 90 dage, hvis banken ikke giver mere. Udløbet samtykke siges tydeligt.
- **Filer:** scannede PDF'er læses af billed-AI'en, Word-filer og Excel-bankudtog virker også.
- **Flere ejendomme:** udgifter, der allerede står på en anden af dine ejendomme, foreslås ikke igen. Lån fundet i et dokument slås sammen med ydelsen fra banken.
- **Chatten:** "find mine udgifter til Vestergade" åbner ejendommen og starter søgningen (estate_find).
## Jarvis forbinder selv dine apparater (app v257, Jarvis til Mac 1.4.1)

- **"Lad Jarvis gøre det"** ved LG ThinQ, Samsung SmartThings, Home Connect og Sonos (Enheder → Broer). Jarvis åbner producentens side i din egen browser på Mac'en, laver nøglen eller trykker Godkend, og serveren forbinder bagefter selv. Du logger kun ind, når den beder om det.
- Ejeren kan lade Jarvis registrere Home Connect- og Sonos-appen. Jarvis gemmer nøglerne krypteret og går straks videre til godkendelsen.
- Jarvis skriver aldrig adgangskoder og godkender aldrig login. Nøgler fjernes fra loggen og vises aldrig i notifikationer.

## 3D: solstudie, dag/nat, rigtige mursten og have (app v256)

- **Solstudie:** "☀ Sol" i 3D – vælg dato og klokkeslæt, eller afspil en hel dag. Solen står rigtigt for husets placering (bredde/længde fra adressen) og nordretning, med dansk sommertid, og skyggerne følger med. Genveje: Nu, 21. juni og 21. december.
- **Dag og nat:** himmel og lys skifter med solhøjden, med tusmørke; om aftenen lyser vinduerne varmt.
- **Facader med rigtigt materiale:** mursten i halvstensforbandt med fuger og farvespil (normalsten 228×54 mm), langformat tegl, lodrette/vandrette brædder, plader, zink med falser eller puds – efter det valgte facadedesign.
- **Have:** græsplæne på grunden, hæk langs skellet (ikke mod vejen), terrasse ved havedøren og sti med trappesten til hoveddøren. Kan slås fra under Lag → Have.

## YouTube-studie: videoer der laves af sig selv – du siger bare ja (app v254)

- **Ny side YouTube-studie** (Værktøjer → YouTube-studie, eller skriv "lav en YouTube-video om …" i chatten). Du beskriver kanalen én gang: navn, emne, tone, format (Shorts eller almindelig video), sprog og hvor tit der skal udgives.
- **Manus:** din valgte AI skriver titel, beskrivelse, tags og 5–16 scener. "Fyld ugen" laver manus til de næste planlagte udgivelser.
- **Video uden betaling:** gratis AI-billeder (Pollinations, højst ét hvert 15. sek.) med langsom zoom, Jarvis' egen stemme på enheden og gule undertekster → én videofil, lavet på telefonen. Fejler et billede, bruges en farvebaggrund; er stemmen ikke klar, laves videoen uden tale, og det står på kortet.
- **Godkendelseskø:** færdige videoer venter på dit **Ja**. Ja kopierer titel, beskrivelse og hashtags og deler videoen til YouTube-appen (eller henter den og åbner YouTube Studio). Intet lægges op uden dit ja.
- Videoer gemmes på enheden og markeres som AI-lavet. Direkte upload uden at åbne YouTube kræver, at Google godkender appen (YouTube API-audit).
## Detaljesnit gennem flere husdele + tagsten i 3D (app v253)

- **Detaljesnittet** (med spær, lægter, tagsten og isolering) følger nu tagets rigtige profil, når snittet går gennem både hovedhus og fløj. Gavlvægge føres op under taget, hvor taget er højt.
- **3D-taget** har tagstensrækker, så tagfladen ikke ser ud som en glat plade.

## Kontrolcenteret er nu selve forsiden

- **Forsiden åbner med kontrolcenteret øverst:** 3D-kernen, AI-kerne, live-strøm, agenter, systemmonitor, hukommelse og AI-modeller. Før lå det gemt bag en lille knap, så forsiden så ud som før.
- Dine egne kort (genveje, nøgletal, I dag, Indbakke …) ligger lige under og kan stadig flyttes, ændres og fjernes.
- Kontrolcenteret kan foldes sammen med ▴ øverst til højre og foldes ud igen. Valget huskes.
- **Hilsen og det, der haster, står i kernen:** "Godaften, René", hvad der kræver dig, og feltet "Spørg Jarvis". Feltet kan også lægge kort på forsiden ("læg vejret på forsiden"). Den gamle top med hilsen og søgefelt er væk, så intet står to gange.
- **Tættere på telefonen:** AI-kernen er en strimmel, man stryger i, agenterne er en karrusel, og de fire målere står på én række.
- **Mere liv:** en scan-linje glider over kernen, og panelerne glider ind, når forsiden åbnes.
## Facader som rigtige opstalter + tagrender og lukket udhæng i 3D (app v254)

- **Facaderne tegnes ud fra 3D-modellen:** hver ydervæg, gavl og tagflade projiceres ind på facaden og tegnes bagfra og frem. På et L-hus står fløjens gavl foran hovedtaget, hovedhusets gavl står ved siden af fløjen, og tage bagved skjules. Tagrender og nedløb sidder hvor tagfoden er.
- **Snit** gennem et sammensat hus viser tagets rigtige profil, der hvor snittet ligger (fx hovedhusets gavl, der går over i fløjens lavere rygning).
- **3D:** tagrender langs alle tagfødder, nedløbsrør ned ad muren, rygningssten og grater, og lukket udhæng (underbræt), så man ikke ser ind i murkronen.
- Udhænget fjernes kun, hvor hele siden støder op til en anden del – en delvist fri side får sit udhæng.

## Skyforbindelser gjort færdige (app v250)

- **Jarvis holder selv sky-apparaterne opdateret:** LG, Home Connect, SmartThings og Sonos hentes igen hver time i baggrunden (interval kan vælges under broen). Nye apparater dukker op, og apparater uden forbindelse markeres offline – uden en computer derhjemme.
- **Som ejer slår du Home Connect, SmartThings og Sonos til direkte i appen:** Enheder → Broer viser trinene, redirect-adressen og felterne til nøglerne. Tryk "Gem og slå til" – så kan alle forbinde.

## Rigtige tage og rigtig husform i 3D og hologram (app v249)

- **Tag pr. del af huset:** et L-, T- eller U-hus får ikke længere ét stort tag over hele den omsluttende firkant. Hovedhuset får sit eget tag, og fløje og tilbygninger får egne tage, hvis rygning løber væk fra huset og møder hovedtaget i en skotrende.
- **Små fremspring** (karnap, bryggers) får et ensidigt tag. Valmtag, pulttag og fladt tag virker også på sammensatte huse.
- **Gavlene lukkes** i facadens plan, og sokkel og gulv følger husets rigtige form – ingen plade i det tomme hjørne.
- **Hologrammet** viser tagsten, rygning, tagfod og skotrender som lysende linjer, og arealet er husets rigtige areal (ikke rammens).
- **Husformen fra luftfotoet** bliver ikke længere rundet af til en perfekt firkant: manglende hjørner (L-hus, karnap) genkendes og tegnes som rene hak.
- Målte rygninger fra luftfotoet (eller dit eget valg) bruges stadig pr. tagdel.

## Enheder uden en computer derhjemme (app v250)

- **Ovn, vaskemaskine, opvasker, aircondition, Samsung-TV og Sonos styres nu gennem producentens egen sky** – ligesom Google Home og Alexa gør. Ingen computer, ingen bro derhjemme, og det virker også, når du er ude.
- **LG ThinQ** virker med det samme: lav en personlig nøgle på connect-pat.lgthinq.com og indsæt den under Mere → Enheder → Broer → Uden computer derhjemme.
- **Home Connect** (Bosch, Siemens, Neff, Gaggenau …), **Samsung SmartThings** og **Sonos**: log ind direkte fra Jarvis, når ejeren har slået dem til én gang (se docs/DEVICE_CLOUDS.md). SmartThings kan også bruges med en personlig nøgle (Samsung lader den virke i 24 timer).
- Apparaterne lægges i det samme register med samme tilladelser og godkendelser. **At tænde eller starte en ovn eller maskine på afstand kræver altid din godkendelse**; slukke og stoppe gør ikke. Låse og alarmer kan kun ses.
- Jarvis kan kun det, apparatet selv tillader gennem producentens sky, og fjernstart skal være slået til på selve apparatet.

## Appen opdaterer sig selv på iPhone – og en synlig Tilpas-knap

- **Selvopdatering uden service worker:** iPhone-appen kører ingen service worker og kunne blive hængende på gamle filer. Nu tjekker appen ved start, og når den kommer frem igen, om der er udgivet en ny version. Er der det, henter den alle filer frisk uden om telefonens mellemlager og genindlæser én gang ("Opdaterer Jarvis til v…"). Aldrig midt i et svar.
- **Versionsnummer nederst på forsiden** ("Jarvis v246"), så man kan se, hvilken udgave enheden kører.
- **Synlige knapper:** "✎ Tilpas" ved datoen øverst og "✎ Tilpas forsiden" / "+ Tilføj kort" nederst. På telefonen var de gamle knapper skjult, så hold inde var eneste vej.
- **iPhone-appen (kræver ny installation):** spørger altid serveren om en ny udgave ved start, og link-forhåndsvisning ved hold inde er slået fra i alle bygninger.
## Universal Device Manager 2.0: alle dine netværk, ét register (app v245, broen 1.4.0)

- **Enheder er nu et rigtigt register i skyen.** Hver enhed huskes på tværs af søgninger med en fast identitet (ikke IP-adressen), så en ny IP ikke giver en dublet. Du ser, hvornår den sidst var online, hvad den er (med en sikkerhed i %), og præcis hvad Jarvis kan gøre med den.
- **Flere netværk på én konto:** hjem, kontor, værksted, sommerhus – én **bro** pr. netværk. Broen kan være en Raspberry Pi, en Linux-boks, en Windows-pc, Docker eller din Mac. Du behøver ikke en Mac, der altid er tændt.
- **Ny side Enheder** med Overblik (antal, online/offline, helbred), Kort (hver bro med sine enheder), Enheder (søg og filtrér på type, status og netværk), detaljer pr. enhed og Godkendelser.
- **Tilladelser i fem niveauer:** søgning, læse, styre, følsom (kamera, skærmdeling, computere – du godkender hver gang) og kritisk (låse op, slå alarm fra – altid spærret). Du sætter loftet pr. enhed. AI'en kan aldrig godkende selv.
- **Finder mere:** værtsnavne, ARP-værter, valgfri nmap-ping, flere typer (telefon, tablet, computer, kamera, router, NAS, konsol …) og Home Assistant-entiteter (lys, stik, termostater, sensorer, kameraer, låse og alarmer kan kun ses).
- **Overvåger selv:** broen søger med det interval, du vælger i appen, og straks hvis den skifter netværk. Nye, forsvundne og flyttede enheder registreres.
- **I chatten:** "hvad er offline?", "find printere", "søg på kontornetværket", "skru ned for tv'et". Jarvis siger først, at noget er gjort, når broen har bekræftet det.
- **Agenterne** har fået `network_devices`, `network_scan` og `network_control`.
- Ingen åbne porte i routeren; broen forbinder sig selv udad. Se `docs/NETWORK_SECURITY.md`.

## Hele forsiden kan holdes og flyttes – også toppen

- **Genveje og Nøgletal er nu kort:** Før var genvejsknapperne (Ny chat, Tegning …) og de fire nøgletal (Omsætning, Udestående, Åbne opgaver, Ulæst mail) faste felter øverst. Kun kortene længere nede kunne holdes og flyttes, så på telefonen skete der intet der, hvor man først holdt. Nu er de to almindelige kort øverst på forsiden. De ser ud som før, men kan holdes, trækkes, gøres større eller mindre og fjernes med −. Begge kan findes igen under ▦ → På forsiden.
- **Hold hvor som helst:** Holder du på hilsenen, datoen eller et tomt sted på forsiden, går den også i redigering.
- Eksisterende forsider får de to nye kort øverst én gang. Resten af rækkefølgen bevares.

## Én samlet mail i hele Jarvis (app v242) – 12. december 2026

- **Ny mail-skriver overalt** (Mail, Indbakke, svar, opgaver, kunder, lejere, jobansøgninger og chatten): vælg afsenderkonto, flere modtagere, CC og BCC, emne, tekst og bilag. Forslag fra dine kunder, medarbejdere, lejere, leads og senest brugte modtagere; piletaster, Enter og indsæt af flere adresser på én gang virker. Dubletter og ugyldige adresser fanges, før noget sendes.
- **Send kræver altid et ekstra "Ja, send"**. Kladder kan gemmes uden. Agenter kan ikke sende selv – de går gennem Godkendelser (eller autonom tilstand til kendte kontakter med dagsloft, som før). Jobsøgningens "Send uden at spørge" er nu en tilladelse, serveren gemmer og håndhæver med dagsloftet.
- **Gmail sender nu rigtigt** (i samme tråd) i stedet for kun at lægge en kladde. Har Google ikke givet lov til at sende, bliver det en kladde, og Jarvis siger det. **Outlook / Microsoft 365 kan sende** (log ind med Microsoft igen én gang for at give lov).
- Agenterne bruger alle dine mailkonti (før kun IMAP-hovedkontoen) og kan lave kladder.
- **Alle mailfelter** (login, brugere, profil, kunder, firma, lejere, jobsøgning, forbindelser) får samme kontrol med en klar fejltekst; kundefelter advarer, hvis adressen allerede findes hos en anden kontakt. Opgaver med en mailadresse får en ✉-knap.
- Mail-siden virker nu også med kun Google forbundet.
- Gennemgang og status for hvert eneste mailsted: `docs/JARVIS_EMAIL_AUDIT.md`.
## Oprydning og automatisk udgivelse af chatten – 12. december 2026

- **Det gamle Next.js-dashboard (`frontend/`) er fjernet** (Renés ja). Det blev ikke brugt – appen er `lite/`. Selvhostet drift (Docker) serverer nu den samme app som telefonen.
- **Chat-gatewayen udgives automatisk** (Renés ja), når der flettes til main og gatewayens tests er grønne – så snart GitHub-hemmeligheden `VERCEL_TOKEN` er lagt ind. Den betalte billedfunktion (`image.js`) udgives aldrig automatisk.
- Gamle chatbeskeder på serveren slettes ikke automatisk (Renés valg).

## Kontrolcenter ◈ – hele Jarvis på én skærm

- **Ny side "Kontrolcenter":** Den åbnes med ◈ på forsiden, fra menuen eller ved at skrive "kontrolcenter". Siden er holografisk, med mørk navy, cyan glaspaneler og hjørnemarkeringer, og den samler:
  - AI-kernen
  - 3D-kernen, der følger Jarvis' rigtige tilstand (Klar, Tænker, Svarer, Lytter, Taler, Udfører, Venter på dig og Fejl)
  - et felt til at give Jarvis en opgave
  - live-strømmen
  - agenterne med deres aktuelle opgave
  - dagens tidslinje (kalender og frister)
  - hurtige kommandoer
  - systemmonitoren
  - hukommelsen
  - AI-modellerne
- **Kun rigtige tal:** Alt kommer fra serveren, AI-motoren, enheden og appens data. Det, en browser ikke kan måle (CPU-belastning, GPU, temperatur), vises som ikke tilgængeligt.
- Hvert felt fører videre til siden, der styrer det. Opstillingen tilpasser sig til computer (3 kolonner), iPad (2) og iPhone (1).
- Nye filer: `command.js`, `command-ui.js`, `docs/JARVIS_COMMAND_CENTER.md`. 6 nye tests.
## Hullerne fra gennemgangen af master-prompten (app v238) – 12. december 2026

- **STEP:** også gulv og tag er nu massive legemer (gulvplade 100 mm under gulvniveau, tagplader 250 mm under tagfladen, pulttagets gavle 300 mm). Hele huset kan måles som rumfang i FreeCAD, Fusion, SolidWorks m.fl.
- **Forbindelser og Kom i gang hænger sammen:** Forbindelser viser guiden øverst (x af 8 klaret, næste trin), og guiden har en knap til alle konti og forbindelser.
- **Agenternes kalender er din egen:** når agenterne ser på kalenderen, finder ledige tider eller opretter aftaler, bruger de din forbundne Google-kalender (før: kun Jarvis' egne aftaler på serveren, som ikke dukkede op i Google).

## STEP med massive vægge (app v237) – 12. december 2026

- STEP-filen fra Tegning har nu **væggene som massive legemer** (lukkede kasser, én pr. vægstykke mellem døre og vinduer, plus brystning og overligger). De kan måles, skæres og bruges som rumfang i FreeCAD, Fusion, SolidWorks m.fl. Gulv og tag er stadig flader.

## Chat på serveren (app v236) – 12. december 2026

- Hver chatbesked får et id og gemmes på serveren, før AI'en svarer; svaret meldes undervejs og når det er færdigt. Sendes samme besked to gange (dobbelttryk, dårligt net), bliver det kun én på serveren.
- Blev et svar afbrudt på én enhed (appen lukket), dukker det op på den næste enhed, du åbner Jarvis på, med **Fortsæt**.
- Det gør ikke chatten langsommere: alt sker i baggrunden, og er serveren nede, virker chatten som før.

## Resten af master-prompten, runde 1 (app v235) – 12. december 2026

- **Tegning → Importér tegning** tager nu også **DXF** fra andre CAD-programmer (AutoCAD, BricsCAD, LibreCAD …) og **PDF**. DXF læses præcist uden AI: vægge som parallelle streger (tykkelse aflæses), huller i væggene bliver døre og vinduer (efter dør-/vindueslag, ellers vindue i ydervæg og dør i indervæg), rumnavne kommer med, og meter/cm/mm genkendes. PDF læses via billed-AI (første side, der ligner en plantegning).
- **Rutiner: "kør kun, hvis …"** – rutiner, der startes udefra (webhook fra fx Shopify, Zapier, en formular), kan have betingelser: større/mindre end, er, indeholder, findes. Danske tal ("1.499,00 kr") forstås. Opfyldes betingelserne ikke, springes kørslen over uden besked.
- Dokumenterne fra specifikationen er skrevet: opgavemotor, sikkerhed, hukommelse, udgivelse, enheder og test.
- Gamle pull requests #25, #26 og #34 er lukket (kan genåbnes).

## Rettelse: åbne en Gmail-mail (12. december 2026)

- **Rettet:** at åbne en mail fra Gmail gav "Invalid JSON payload received. Unknown name "id"". Jarvis sendte trådens id under et navn, Googles Gmail-forbindelse ikke kender – nu `threadId` (og ren tekst). Indbakken viser også emne og uddrag rigtigt, da Google lægger dem på hver besked i tråden.

## Mail via Google-forbindelsen (app v234) – 12. december 2026

- Composio er fjernet (nøglen slettet efter Renés ja).
- **Mail virker nu overalt med din Google-forbindelse**, også uden en separat mailkonto: chatten ("hvad er der i min indbakke?"), forsiden, Mail-siden, leads, ansøgninger og boligsøgningen læser fra Gmail (og ekstra IMAP/Outlook-konti).
- Svar og nye mails via Gmail lægges som **kladde i Gmail** (Googles Gmail-forbindelse kan ikke sende) – Jarvis siger det og giver linket, så du trykker Send i Gmail. Fakturaer markeres først som sendt, når du siger til. Har du en ekstra IMAP-konto, sendes der direkte fra den.

## Død Composio-nøgle opdages (app v233) – 12. december 2026

- Afviser Composio nøglen, tilbyder Jarvis ikke længere tjenesterne via Composio (Notion, Slack, Dropbox …), som ellers ville fejle ved tryk. Ejeren får en tydelig besked under Forbindelser. Google, Microsoft og GitHub med egne apps virker uændret. Tjekket huskes i 10 minutter, og et kort netværksudfald skjuler ikke noget.

## Google på én side (app v232) – 12. december 2026

- Vejledningen "slå Google-login til" (Forbindelser → Google) bruger nu Googles personlige opsætning: én side, hvor Google selv opretter projektet, slår Gmail, Kalender, Drive og Kontakter (inkl. deres MCP-tjenester) til og laver en klient til en AI-agent. Den gamle vejledning manglede MCP-tjenesterne og "AI-powered agent", som Googles Gmail-forbindelse kræver i dag.
- **Rettet:** var Composio slået til, kunne ejeren ikke finde stedet at lægge sin egen Google-app ind. Nu står "Brug din egen Google-app i stedet for Composio" altid under Google for ejeren.

## Nøgler og forbrug (app v231) – 12. december 2026

- **Indstillinger → AI-hjerne → AI-modeller** viser nu også *Agenterne på serveren*: om Groq, Gemini og Mistral har en brugbar nøgle (Klar / Mangler nøgle / Ikke sat op) – uden at nøglen selv vises – og hvor meget hver udbyder er brugt de sidste 30 dage.
- Lægger du en ny nøgle i Vercel (fx en ny `GEMINI_API_KEY`), tager serveren den nye i brug ved næste udgivelse. Før blev den første nøgle hængende.

## Skarp Nexus, runde 3 (app v230) – 12. december 2026

- Firma: tal-fliserne flugter nu, også når en etiket fylder to linjer, og listeoverskrifter (Opgaver, Kunder …) står i samme stil som kortenes etiketter.
- Forsiden på iPad: statuslinjen (Jarvis, agenter, online, ur) holder sig på én linje i stedet for at lægge uret alene på næste linje.
- Plankortet: hjørnemærke som panelerne, skarpe statusmærker, og det trin, der kører, er markeret med en streg.

## Rettelse (app v229) – 12. december 2026

- **Rettet:** en juridisk vurdering (og andre automatiske handlinger i et svar) kunne blive hængende på "Henter…". Svaret blev tegnet et øjeblik før chatten var færdig med at sende, og så startede handlingen aldrig. Nu tegnes svaret igen, så snart chatten er færdig, hvis der ligger handlinger, der ikke er startet – og et kort, der er tegnet om undervejs, får stadig resultatet.

## Rettelser efter udgivelsen (app v228) – 11. december 2026

- **Luftfoto målte nogle gange det forkerte hus.** Målingen startede ved adressepunktet, som ofte ligger ved vejen – så Jarvis kunne ramme naboens hus eller garagen, især når de var lige store. Nu bruges BBR's eget punkt for huset (`byg404Koordinat`), og et omrids, hvis midte ligger uden for ejendommens egen grund, afvises. Det gælder både kortets bygningsomrids, målingen på pixels og AI-omridset.
- Blandede planer: et trin i appen, der vil ændre eller slette noget, spørger nu om dit ja på plankortet i stedet for at blive afvist.
- Agenternes Gemini- og Mistral-nøgler kan nu også lægges i Vercel (`GEMINI_API_KEY`/`MISTRAL_API_KEY` på `jarvis-backend`), ligesom Groq-nøglen.
- **Chatten viser din besked med det samme.** Før ventede den på fordeleren (som i tvivlstilfælde spørger en hurtig AI-model, uden tidsgrænse) – med en travl udbyder kunne det tage mange sekunder. Nu vises beskeden straks, fordeleren har højst 2,5 sek., og dens kald kører ved siden af køen, så svaret aldrig venter på den.
- **Rettet:** skrev man, mens appen stadig startede op, kunne samtalen forsvinde (opstarten overskrev den med de gemte samtaler). Nu flettes de, og den åbne samtale bliver.
- Skarp Nexus, runde 2: agentsiderne, Live, System, rutiner og Tegnings værktøjslinje i samme stil.
- **Rettet:** åbnede man en side (fx Chat), mens appen stadig startede op, blev man sendt tilbage til forsiden. Nu bliver den side, du åbnede, stående.
- **Nyt udseende: Skarp Nexus.** Samme high-tech-stil overalt, men strammere – ens tal-fliser på forsiden og i Firma, skarpe kort, tydelige etiketter, mindre glød. Kan slås fra under Udseende → Stil: Klassisk.
- **Tegninger laves nu på serveren:** en ny Byggeteknik-agent tegner bygningen (samme model og beregninger som appen) og lægger den i dine synkroniserede tegninger – den dukker op under Tegning → Alle projekter, også selv om appen var lukket, mens planen kørte.
- Planer med tegning (CAD) eller billeder kører nu på serveren som blandede planer: research, beregninger og tekst på serveren, selve tegningen/billedet som et trin i appen (med appens tegneprogram). Før kørte hele planen i appen, og et app-trin kunne ikke tegne.
- Chat-serveren logger nu, hvorfor en AI-udbyder afviser et kald (udbyder, model, status, fejltekst – aldrig nøgler).

## AI-gateway: flere gratis udbydere, 0 kr.-firewall og chat der ikke går i stå (app v215) – 11. december 2026

- Rutiner kan startes udefra med en hemmelig webhook-adresse (fx fra Zapier, Make, n8n eller en webshop).
- Planer: en kritisk kollega gennemgår agenternes resultater for modsigelser og huller, før svaret skrives.
- AI-modeller viser, hvor mange kald der er tilbage hos udbyderen (når udbyderen selv melder det, fx Groq).
- Blandede planer: serveren klarer research og tekst, mens appen selv udfører trinnene i dine egne data (kunder, fakturaer, vagter).
- Forbedringer: oversigt over Jarvis' åbne forslag til ændringer af sig selv.
- CAD: eksport til STEP (Fusion, SolidWorks, Inventor, FreeCAD).
- Fælles rate limiting på chat-serveren på tværs af alle instanser, når en gratis Upstash-store er sat op.
- Agenternes hukommelse på serveren skelner nu mellem det, du har sagt, og det, Jarvis har sluttet sig til – og bruger aldrig udløbne minder.
- System-siden: om alle dele af Jarvis virker (app, server, database, hjerteslag, agenter, computere, AI) – `GET /api/system/health`.
- **Chatten hænger ikke længere på én udbyder.** Serveren vælger selv mellem flere gratis AI-udbydere (Groq, Google Gemini, Mistral, OpenRouters gratis-modeller og din egen server) og skifter stille, når én har nået sit loft eller fejler. Hele samtalen følger med ved skiftet. Hver udbyder virker, så snart dens gratis nøgle ligger på serveren.
- **Svar, der dør undervejs:** dør et svar, før der er kommet tekst, fortsætter Jarvis hos næste model uden at du mærker det. Dør det efter, får du det halve svar og en Prøv igen-knap – det bliver aldrig vist som færdigt. En udbyder, der ikke svarer, opgives efter 20 sekunder.
- **0 kr.-firewall:** Jarvis bruger kun gratis AI og din egen server. Betalt AI (fx Claude eller OpenAI) bruges ikke, selv om der ligger en nøgle, medmindre ejeren slår det til med både `AI_ALLOW_PAID_PROVIDERS=true` og et månedsbudget. Den skjulte betalte stemme-reserve er lukket.
- **Genindlæsning midt i et svar (v206):** lukker eller genindlæser du appen, mens Jarvis svarer, står der ikke længere en tom boble bagefter. Din besked er gemt, og svaret viser "Svaret blev afbrudt" med Prøv igen – eller Fortsæt, hvis noget af svaret nåede at blive skrevet (det gemmes nu hvert 2. sekund undervejs).
- **Agenterne står ikke stille, når Groq er brugt op (v207):** agenter og rutiner på serveren skifter nu model og udbyder ved loft, serverfejl, netværksfejl og ugyldig nøgle – ikke kun ved "travl". Et dagsloft huskes, så der ikke spildes kald. Læg en gratis Gemini- og Mistral-nøgle ind under Konto → Nøgler, så har agenterne to udbydere mere at skifte til.
- **Jarvis laver selv en plan, når opgaven har flere trin (v210).** Du behøver ikke længere vælge Jarvis Manager eller skrive `/auto`. Skriver du fx "undersøg konkurrenternes priser, og opret derefter kunden …", laver Jarvis en plan og fordeler trinene – og siger på opgavekortet, hvorfor. Almindelige spørgsmål svares på som altid. Skriv `/chat` foran for at få et almindeligt svar, eller slå det fra under Agenter → Manager.
- **Planer kører færdige på serveren (v211).** En opgave med flere trin, der ikke kræver tegning, kode, billeder eller ændringer i dine kunder og fakturaer, kører nu på serveren. Du kan lukke appen; planen går videre (hurtigt, mens appen er åben, ellers hvert 15. minut), og svaret står i chatten næste gang. Kortet viser trinene, og Stop stopper hele planen.
- **Hukommelsen skelner mellem det, du har sagt, og det, Jarvis gætter (v215).** Hvert minde har en type, en kilde og en sikkerhed. Antagelser bruges varsomt og kan bekræftes med "Passer" under Om dig og hukommelse. Midlertidige ting (fx "ferie i næste uge") glemmes af sig selv efter en uge.
- **Din assistent (v214).** Giv din assistent et navn (fx FRIDAY), en personlighed, en svarstil, et sprog og dine egne faste instruktioner under Indstillinger → Din assistent. Det gælder i chatten, for agenterne på serveren og i planernes svar – og følger med til dine andre enheder, når du er logget ind.
- **Skærmene tjekket på telefon, iPad og computer (v213).** Upload-knappen på Viden gik ud over skærmen på telefonen, og de små ret/slet-knapper var svære at ramme med en finger – begge rettet. Et automatisk tjek af 14 hovedskærme i alle tre størrelser kører nu ved hver ændring.
- **Pause og fortsæt (v212).** Opgaver og planer kan sættes på pause fra Live-siden eller plankortet og fortsættes senere, hvor de slap. En opgave, der arbejder, pauser efter det trin, den er i gang med.
- **Intet går tabt, når du skifter app:** ændringer, der lige var ved at blive gemt, gemmes nu med det samme, når appen skjules.
- **Planen kan bruge agenterne på serveren (v210).** Et trin kan gives til en server-agent (fx research med kilder), og resultatet kommer tilbage i planen. Opgaven kan følges på siden Live og kører færdig, selv om du lukker appen.
- **Ny side: Live (v208).** Se hvad agenterne laver lige nu: hvem arbejder, på hvad, med hvilket værktøj og hvilken model, og hvor længe. Opgaver, en agent har givet videre, står under den opgave, de kom fra. Siden følger selv med hvert par sekunder, og du kan stoppe en opgave eller prøve en fejlet igen. Find den i menuen under Agenter og Jarvis. Fra v209 viser den også forbruget: tokens pr. opgave og modelkald pr. model det seneste døgn.
- **Nyt kort: Indstillinger → AI-hjerne → AI-modeller.** Viser hvilke udbydere der er klar, hvem der hviler og hvor længe, og hvem der svarer lige nu. Du skal ikke vælge noget.
- **Phone Harness** er lagt ind som forbindelse (styr en telefon gennem deres tjeneste). Ikke prøvet mod en rigtig konto endnu.
- **Skal udgives med hånden:** ændringerne i `api/` virker først, når de er udgivet til Vercel-projektet `jarvis-ai`.
- Dokumentation: `docs/JARVIS_ARCHITECTURE_AUDIT.md`, `JARVIS_AI_ENGINE.md`, `JARVIS_MODEL_ROUTING.md`, `JARVIS_CHAT_RELIABILITY.md`, `JARVIS_MASTER_IMPLEMENTATION_ROADMAP.md`, `JARVIS_IMPLEMENTATION_STATUS.md` m.fl.
- Tests: 23 gateway-tests, 9 firewall-tests på serveren, 6 modelcenter-tests og en browsertest på telefon og computer.

## Ny indstillingsside og samlede konti for Google, Microsoft og GitHub (app v204)

- **Indstillinger er nu en oversigt** med 7 emner (Konti, Om dig, AI-hjerne, Stemme, Udseende, Data og backup, Avanceret). Hvert emne har en kort status og en søgning øverst. På telefonen åbnes ét emne ad gangen med en "tilbage"-knap; på computeren står listen til venstre og emnet til højre.
- **Konti:** ét kort pr. tjeneste (Google, Microsoft, GitHub) med tydelig status – forbundet, klar til login, skal slås til eller fejl. Opsætningsvejledningen ligger i selve kortet.
- **GitHub samlet ét sted:** login og "Jarvis' egen kode" (Udvikling) står i samme kort, ikke længere som to rækker.
- Vejledningerne siger nu, at Google viser "ikke bekræftet app" første gang (tryk Avanceret → Gå til Jarvis), og at Microsoft siden 2024 kræver en arbejdskonto eller en gratis Azure-konto for at oprette appen.
- Lokale AI-modeller hentes først, når man åbner dem (sparer data i server-tilstand). Backup husker, hvornår den sidst blev taget. Privatlivsteksten passer nu til server-tilstand; den forældede boks "Hvad kan den lokale app" er fjernet.
## Alt kan findes (app v198) – 8. december 2026

- **Rettet: blanke sider efter Bolig.** Havde man åbnet Bolig & marked (fanen Kort), blev indholdet på alle andre sider skjult, indtil appen blev genstartet. Sidens fane-valg ryddes nu ved hvert sideskift.
- **Flettet ind (lå færdige på grene, men var aldrig kommet i appen):** Jobsøgning (#114), artefakter/analyse-værktøj/selv-søgning/svarversioner (#124), Intelligence Center (#83, migration omdøbt til 0015), redigér dokumenter + video + hjemmet (#84), siden Billeder (#19).
- **Ny menu-opdeling:** Dig (Status, Indbakke, Mail, Svar, Opgaver, Regninger, Møde, Jobsøgning) · Virksomhed · Byggeri og bolig · Beregnere · Hjælp og tjek · Salg og marked · Rengøring · Skab og undersøg · Jarvis og agenter · Indstillinger og konto (Indstillinger, Forbindelser, Bank/kalender, Konto, Brugere samlet).
- **Nye menupunkter** til det, der kun kunne nås ved at skrive det rigtige: Lav et dokument, Forretningsplan, Byggesag, Slå op i loven, Gennemgå aftale, Klage eller brev, Mine sager, Aktier og krypto, Skycomputer, Hjemmet.
- **+-menuen i chatten:** Indbakke, Min dag, Aktier og krypto, Kursalarmer, Animation, Mine sager, gruppen Job og ansøgninger, Byg en side live, Billeder, gruppen Research, Skycomputer, Hjemmet, Forbindelser.
- **Indstillinger:** genveje øverst (Forbindelser, Konto og nøgler, Brugere, Bank og kalender + hop til afsnit) og nyt afsnit Chatten med kontakter til selv-søgning, analyse-værktøj og grundig tænkning (kunne før kun ændres i koden).
- **Forbindelser:** "Flere forbindelser" peger videre til bank/kalender, nøgler, egen AI-server og Jarvis til Mac.
- Rettet: en video i chatten blev sendt gennem billedhjælpen ("hvad er det her?"); "Gennemgå denne aftale" gav ikke kontrakt-værktøjet.
- Tests: `tests/findalt.test.js` (hver genvej giver chatten det rigtige værktøj) og browsertesten `tests/findalt_ui.py` (alle 76 menupunkter åbner og viser synligt indhold).
## Enheder: Jarvis finder og styrer TV, radio og højttalere derhjemme (app v201, Jarvis til Mac 1.3.0)

- **Ny side: Mere → Enheder.** Jarvis søger selv på dit hjemmenetværk og viser, hvad der er: TV, streamingbokse, radioer, højttalere, hvidevarer, printere m.m. – uanset mærke. Det, der kan styres, får knapper: tænd, sluk, afspil, pause, lyd op/ned, lydløs.
- **Afspil og stream:** skriv en radiokanal (fx "P3") eller en adresse, så afspilles den på TV'et eller højttaleren (Chromecast/Google TV, DLNA-enheder som Sonos og de fleste TV og netradioer).
- **Samsung- og LG-TV** styres med TV'ets egen netværks-fjernbetjening. Første gang spørger TV'et, om Jarvis må – det er dig, der trykker Tillad.
- **Del skærm:** Mac'ens skærm kan deles til Apple TV og TV med AirPlay.
- **Også når du er ude:** en computer derhjemme er *hjemmebase* og taler med enhederne; appen når den over nettet. Hjemmebasen kan være din Mac eller en lille boks, der altid er tændt (Raspberry Pi/Linux) – én kommando under "Tilføj hjemmebase".
- **I chatten:** "sluk tv'et", "skru ned i køkkenet", "sæt P3 på i stuen", "hvilke enheder er der derhjemme?". Du trykker stadig Udfør, før noget ændres.
- **Ærligt om grænserne:** ovne og andre hvidevarer har ingen åben styring på netværket – de bliver fundet og vist, men styres gennem Home Assistant med producentens konto. Jarvis taler kun med enheder på dit eget netværk og gætter aldrig koder.

## Samtalelisten som i Claude (app v200)

- **Bjælken med titel og "ny samtale" i toppen af chatten er væk** – chatten har nu hele skærmen.
- **Samtalelisten (☰) er lavet om:** "Ny samtale" øverst (og en knap til midlertidig chat), søgning i både titler og indhold, **Fastgjort** øverst, **Projekter** med antal samtaler og "+" for en ny samtale direkte i projektet, og **seneste samtaler** grupperet efter I dag, I går, Seneste 7 dage, Seneste 30 dage og måned – med tidspunkt under hver.
- **⋯ ved hver samtale:** fastgør, omdøb, flyt til projekt og slet.

## Hold inde virker overalt på kortet – og det mærkes (app v198)

- **Hold inde overalt:** Før virkede "hold inde" kun på kortets kant og tomme steder. På telefonen består kortene mest af knapper og rækker, og der skete intet. Nu kan du holde hvor som helst på kortet. Kun tekstfelter er undtaget. Knappen under fingeren trykkes ikke, når du holder.
- **Du kan se det ske:** Efter 0,1 sek. trykkes kortet blødt ned og lyser op, og en ring fyldes op under fingeren. Efter 0,42 sek. løftes kortet, og iPhone-appen giver et lille bank i hånden (haptik).
- **Dynamisk træk:** Det løftede kort bliver lidt større og vipper en anelse. Pladsen, hvor det lander, pulserer, og de andre kort glider blødt på plads i stedet for at hoppe.
- **iPhone-appen:** Link-forhåndsvisning ved hold inde er slået fra. Haptik er tilføjet som ny native-kommando `haptic`. Det kræver, at iOS-appen bygges og installeres igen, men resten virker uden.
## Hologram Pro + bevisbillede af husmålingen (app v197)

- **Hele vejen rundt:** hologrammet kan nu drejes frit – også helt oppefra og nedefra. Nyt panel "Vinkel" med Skråt, Oppefra, Forfra, Bagfra, Venstre, Højre, Nedefra, Tæt på, en 360°-tur, auto-drej til/fra og "Gem billede".
- **Bedre adskillelse:** skyder for hvor meget huset skilles ad, og tre måder: Lodret (tag op, fundament ned), Vægge ud (hver væg trækkes ud for sig med sine vinduer og døre) og Alt. Skilte viser Tag, Vægge og Fundament.
- **Lag:** tænd og sluk Fundament, Vægge, Tag, Vinduer og døre, Rumnavne, Mål, Tilbygning, Kloak, Spejling, Gulvgitter, Lyseffekter og Skilte. Genveje: Alt, Råhus og Ren. Skyder for gennemsigtighed.
- **Snit i tre retninger:** på langs, på tværs og i højden (se ned i huset som en plantegning).
- **Sagskortet viser, hvordan Jarvis så huset:** luftfotoet med det brugte omrids (grønt, med mål på siderne), kortets bygning (blå) og adressepunktet (rødt).

## Tale 7.3: Jarvis hører hele sætningen (app v195)

- **Fejlen:** før lyden blev sendt til talegenkendelsen, blev "stilhed" skåret af – men stilhed var målt som "under 8 % af det højeste punkt". Var ét ord (eller et smæld mod telefonen) meget højere end resten, blev resten af sætningen skåret væk. Talegenkendelsen fik en stump på 1–2 sekunder og gættede sig til resten. Fejlrapporterne fra telefonen viste netop det: 5 sek. optaget, 2 sek. sendt, 58 tegn skrevet.
- **Nu:** stilhed måles ud fra baggrundsstøjen i optagelsen, og der skrues op efter det normale tale-niveau – ikke efter ét højt punkt. Høje ord dæmpes blødt i stedet for at blive klippet.
- **Renere lyd:** nedsamplingen til 16 kHz har fået et rigtigt filter, så s, f og t ikke flyder sammen (virker også ved 44,1 kHz).
- **Server (`api/stt.js`, skal udgives på Vercel):** er udskriften usikker, eller står der mere tekst, end man kan nå at sige på den tid, høres lyden én gang til uden ordlisten, og den bedste udskrift beholdes. Er begge umulige, beder Jarvis dig gentage i stedet for at skrive noget forkert.
- Fejlrapporten viser nu, hvor meget lyd der blev optaget, og hvor meget der blev sendt.

## Kursalarmer i baggrunden og agenter på din egen AI-server (app v194)

- **Kursalarmer, også når appen er lukket:** dine alarmer synkroniseres, og serveren sender en besked, når dagens lukkekurs rammer grænsen (kræver, at du er logget ind og har sagt ja til notifikationer). Én besked pr. alarm.
- **Agenterne kan bruge din egen AI-server:** Indstillinger → Egen AI-server → "Brug også til agenterne". Nøglen gemmes krypteret på Jarvis-serveren, og modellen koster 0 kr. i regnskabet. Kan slås fra igen.

## Forsiden virker på telefonen: hold, træk og rul (app v193)

- **Rul i redigering:** Mens forsiden redigeres, kan du rulle med fingeren igen. Før var alle kort låst for berøring, så du ikke kunne nå "Færdig" på telefonen. Kun titellinjen og håndtaget i hjørnet tager fat i kortet.
- **Kortet følger fingeren på iPhone:** Når kortet løftes, tegner forsiden sig selv om. Safari sendte fingerens bevægelser til det gamle kort, som ikke længere var på skærmen. Nu sendes de videre, og siden ruller, så kortet bliver under fingeren.
- **Ingen tekstmarkering eller iOS-menu,** når man holder på et kort. Felter som noter kan stadig markeres.
- **Hold igen i redigering:** Du kan også holde på et kort, mens du allerede redigerer, og flytte det.
- **Huller mellem kortene:** Slipper du kortet i et hul, flyttes det til det nærmeste kort. Hold-tiden er sat ned til 0,45 sek.
## Selvtræning i baggrunden (app v192)

- **Karakterbog for hele appen:** hvert værktøj, chatsvar, sagskort og husmåling noteres som lykkedes/fejlede – sammen med "nyt svar", dine rettelser og 👍. Se den under Indstillinger → 🧠 Selvtræning.
- **Lærer regler af fejl:** når et område har 3+ nye fejl, finder AI'en mønsteret og skriver højst 3 korte regler, som Jarvis får med næste gang. Regler om adgangskoder, betaling, sikkerhed og godkendelser kan ikke læres.
- **Selvkontrol:** efter 12 nye hændelser måles, om området klarer sig bedre. Regler, der gør det værre, fjernes automatisk. Du kan selv slette en regel.
- **Øver husmåling:** måler i baggrunden de adresser, du har slået op, og lærer af dem, hvor to kilder er enige.
- **Selvtest** en gang i døgnet. Træningen kører kun når appen er åben og ledig; kan slås fra.

## Flere og bedre værktøjer (app v191)

- **9 nye beregnere**, der regner eksakt: Beton (m³ og sække), Maling (liter og spande), Gulv og fliser, Træterrasse (brædder, strøer, skruer), Fald (‰, %, mm/m), Varmetab og besparelse ved efterisolering (kWh og kr.), Moms, Timepris og Lån og ydelse. Tag-beregneren er også kommet i menuerne.
- **Jarvis kan selv bruge dem i chatten**: spørg fx "hvor meget beton til en plade på 6×4 m?" – Jarvis spørger om det, der mangler, og regner aldrig selv.
- **Alle beregnere**-siden har formularer til de nye beregnere med resultat med det samme og "Gem i Viden".
- **Mere-menuen** er ryddet op: Byggeri (tegning, bolig, ejendomme, 3D-print, viden), en samlet **Beregnere**-gruppe og en ny **Hjælp og tjek**-gruppe (juridisk hjælp, svindeltjek, firmatjek).
- **+ i chatten** har fået de nyere funktioner med: Bolig og ejendomme (mine ejendomme, tilføj ejendom, tjek udgifter, hent byggesag), Jura og tjek (slå op i loven, gennemgå aftale, klagebrev, svindeltjek, firmatjek), Lav et dokument, 3D-print og Viden – samt alle nye beregnere.

## Chatten: blødere tekst, renere svar og spørgsmål videre (app v160)

- **Teksten toner blødt frem** ord for ord (som i ChatGPT og Claude) i stedet for at dukke op i hak. Tabeller bygges op én række ad gangen.
- **Rettet:** Når serveren var hurtig, kunne hele svaret komme på én gang – nu vises det altid i roligt tempo.
- **Ingen små noter under svarene** (BR18, Tømrer: …). Kun rigtige web-kilder vises – samlet i én lille "Kilder"-knap.
- **Jarvis spørger videre:** svar slutter med ét naturligt spørgsmål, der fører samtalen videre (fx om den skal gå i dybden eller tage næste skridt).
- **Ny topbjælke i chatten:** samtalens titel i midten (tryk for alle samtaler), assistenten til venstre og ny samtale til højre – uden rod og uden at dække for teksten. ↓-knappen sidder nu over skrivefeltet.

## En tidligere samtale åbner ved sidste svar (app v190)

- Når du åbner en samtale, du har været i før, står den nu ved det sidste svar – ikke på en blank side. Chatten holder fast i bunden de første sekunder, mens billeder, skrift og tastatur falder på plads (indtil du selv rører skærmen), og ruller på en måde, der også virker på iPhone.
- Chatten toner blødt frem i stedet for at glide sidelæns ind (det fik skrivefeltet til at flytte sig midt i rulningen).
- Browsertesten åbner nu en tidligere samtale fra listen og tjekker, at sidste svar står lige over skrivefeltet.

## Jarvis' egne tjenester: firmasøger på åbne kortdata og mødebooking (app v189)

- **Egen firmasøger (ingen konto, ingen betaling):** "find tømrere i Viborg" slår nu først op på åbne kortdata (OpenStreetMap) og får navn, telefon, mail, hjemmeside og adresse derfra – derefter CVR. Websøgning bruges kun som reserve. Kender ca. 40 brancher.
- **Book møde:** "møde med Hansen Byg tirsdag kl. 10" sætter leadet til "Møde aftalt", laver en opgave og giver en kalenderfil (.ics) med påmindelse. Der sendes ingen invitation.
- Firmaer, der ikke findes i CVR, markeres, så du selv tjekker reklamebeskyttelse, før du skriver.

## Sagskortet bliver altid færdigt (app v188)

- Huset tegnes og kortet er færdigt, så snart adresse, BBR og luftfoto-målingen er klar. Salgsopstilling, plantegning og arkiv hentes bagefter i baggrunden og forbedrer tegningen (kortet viser "⏳ … huset er allerede tegnet").
- Tidsgrænser på hvert trin (server 60 s, måling 30 s, plantegning 90 s) – et langsomt trin springes over i stedet for at hænge.
- Højst 8 annoncebilleder gennemgås for en plantegning.

## Tryk på et kort → dets side; fjern kort med ét tryk (app v187)

- **Tryk på et kort for at åbne det.** Har kortet sin egen side, kommer du dertil (Fakturaer → Firma, Indbakke → Mail, Agenter → Agenter …). Har kortet ingen side, laver Jarvis selv en **kortside** med:
  - kortet i stort format, hentet på ny
  - knapperne Redigér, ✨ Spørg Jarvis om det og Slet
  - størrelsen på forsiden (halv/hel bredde eller kolonner)
  - fakta om kortet (type, by/område, kilde, hvornår det blev hentet)
  - lignende kort, der lægges på med ét tryk
  Tilbage-knappen, telefonens tilbage-greb og Esc lukker siden. Under ⋯ kan du vælge "⤢ Vis stort" for at få kortsiden på alle kort.
- **Fjern med ét tryk:** Hold fingeren på et kort, så viser alle kort et rødt − i hjørnet som på iPhone. Tryk på det, så glider kortet væk, og "Fortryd" står klar.
- **Hurtig redigering:** Mens du redigerer, står "+ Tilføj" og "✓ Færdig" lige over menulinjen nederst, hvor tommelfingeren kan nå dem.
- Ny fil `card-page.js`. 2 nye tests.

## Ny menu til forsiden: "På forsiden" og "Tilføj nyt" (app v187)

- **Én menu til forsiden:** ▦ i topbjælken og "+ Tilføj kort" åbner nu den samme menu med to faner.
- **På forsiden:** Alle dine kort med ikon og en tænd/sluk-knap. Du kan flytte dem op og ned med ↑↓, og dine egne kort kan redigeres og slettes (med Fortryd). Tælleren viser fx 8/9 kort vist. I bunden finder du Redigér forsiden, Symmetrisk/Fri, Fold og Nulstil.
- **Tilføj nyt:** Ikon på alle kort, og kortene er grupperet under overskrifter (Fra nettet, Dine projekter …). Kategorierne har tal (fx "Fra nettet 9"), og kort, du allerede har, er mærket "✓ På forsiden". Søgningen tåler store bogstaver og flere ord og finder også på kategori. "Tilpas først" er blevet en lille ✎.
- **Forslag med live-tal** står i en vandret række på telefonen, som du kan stryge igennem.
- **På telefonen:** Menuen er et bundark, der fylder skærmen og har et greb øverst. Søgefeltet og kategorierne står fast, mens listen ruller. Tastaturet springer ikke op af sig selv.
- 2 nye tests.

## Dynamisk forside – hold, træk, tilpas, og én forside pr. bruger (app v187)

- **Hold og træk i ét greb:** Hold fingeren (eller musen) på et kort i ½ sekund, så løftes det, og du trækker det direkte hen, hvor det skal stå – uden først at trykke Tilpas. Slipper du, står forsiden i redigering med ✓ Færdig.
- **Fylder skærmen:** Kortene pakkes tæt som murværk (hvert kort fylder præcis sin egen højde), så der ikke er store huller mellem kortene.
- **Størrelse med håndtaget i hjørnet:** I redigering trækker du i kortets hjørne: vandret = bredde (1–3 kolonner, på telefon halv/hel), lodret = Lav/Normal/Høj. En lille mærkat viser størrelsen, mens du trækker.
- **Højde i ⋯-menuen:** Lav (kortet ruller indeni), Normal eller Høj (større grafer).
- **Halv bredde på telefonen:** To små kort kan stå side om side (fx vejr og ur). Kort er i fuld bredde som standard.
- **Én forside pr. bruger:** Layout og egne kort følger den, der er logget ind. Nye brugere starter med standardforsiden; René beholder sin forside fra før. Slet og Fortryd rører kun ens egne kort. Nye kort lægges øverst – også for en ny bruger.
- Ny fil `who.js`. 3 nye tests.
## Egen AI-server i skyen – uden Terminal (app v187)
## Hologram: tilbage til det skarpe, mørke look (app v187)
## Jarvis træner sig selv i at måle huse (app v186)

- **Krydstjek:** BBR, kortets omrids, luftfoto-målingen, salgsopstillingen og dit eget omrids sættes op mod hinanden (bebygget areal, boligareal, værelser, etager, byggeår). Kilden der stikker ud markeres – på sagskortet og i Ejendomsmappen.
- **Salgsopstilling:** tallene fra salgsannoncen (boligareal, værelser, etager, byggeår …) og links til salgsopstilling/tilstandsrapport hentes sammen med plantegningen – også når AI'en ikke er slået til.
- **Selvlæring:** når to uafhængige kilder er enige, eller du selv retter omridset, gemmer Jarvis afvigelsen på sin luftfoto-måling. Næste hus måles med den lærte korrektion (fx tagudhæng) og de indstillinger, der har ramt bedst. Læringen følger din konto.
- Luftfoto-målingen prøver nu flere indstillinger pr. hus og vælger selv den bedste.

## Manglerne fra reelsene: svar fra leads, nyheder, dagsbudget og agent-godkendelser (app v185)

- **Leads:** "har de svaret?" tjekker indbakken og flytter dem, der har svaret, til "Har svaret" (samme adresse eller firmadomæne – aldrig fælles domæner som gmail).
- **Trader:** "nyheder om novo" (overskrifter, kilde og stemning) og **dagsbudget** for papirkontoen (højst X handler og stop ved Y % tab på en dag – salg er altid tilladt).
- **Kursalarmer** tjekkes automatisk, når du åbner Jarvis (højst hver halve time). Der er stadig ingen baggrundstjeneste.
- **Venter på dig** viser nu også agenternes handlinger, der venter på dit ja.
- Tallene i konverteringskortet under Firma → Tilbud tæller op.

## Husanalysen genoptager sig selv (app v184)

- "Afbrudt – prøv igen" er væk: blev sagskortet afbrudt, fordi appen opdaterede eller genindlæste, fortsætter Jarvis selv analysen (op til 3 gange).
- Appen genindlæser ikke længere til en ny version midt i et svar eller en husanalyse – den venter, til Jarvis er færdig.

## Animationer: 30 skabeloner til korte videoer + liv i forsidekortene (app v183)

- **Ny side: Animationer** (Mere → Salg og marked, eller sig "lav en animation med …"). 30 lodrette skabeloner – rute på kort, klaptavle, graf, søjleby, globus, før/efter, blåtryk, hologram, neonskilt, tæller, pengestak, kvittering, isbjerg, tjekliste, terminal m.fl.
- Skriv din egen titel, undertekst, punkter og tal. **Gem video** (optages på enheden) eller **Gem billede**.
- **Forsidekortene lever:** tal tæller op, rækker glider ind, og advarsler pulserer roligt. Slås fra af "reducér bevægelse" på enheden.

## Aldrig mere "mål det selv i Google Earth" (app v182)

- "lav plantegningen" / "tegn huset" uden adresse bruger adressen fra tidligere i samtalen og starter sagskortet.
- Sikkerhedsnet: svarer AI'en alligevel, at den ikke kan måle huset eller beder om mål fra Google Earth, erstattes svaret, og Jarvis henter og tegner selv huset.

## Chatten tegner selv huset på en adresse (app v181)

- Adressen genkendes nu også med små bogstaver, uden komma og med ord foran: "lav plantegning af danmarksgade 31 ikast", "Tegn huset på Danmarksgade 31, 7430 Ikast".
- Nyt værktøj `house_draw`: når AI'en bliver bedt om plantegning, 3D, snit eller kloak for et eksisterende hus, starter den sagskortet, der selv finder husets form og plantegning. Den beder aldrig om mål fra Google Earth.

## Jarvis finder selv huset (app v187)

- Serveren vælger nu huset blandt kortets bygninger ud fra BBR's areal, boligtype og om adressepunktet ligger i bygningen – ikke bare den nærmeste (adressepunktet kan ligge ude ved vejen).
- Appen måler altid taget på luftfotoet fra både adressepunktet og kortets bygning og sammenligner med BBR. Passer kortets omrids ikke, bruges målingen fra luftfotoet automatisk – med en kort begrundelse ("kortets bygning var ikke huset").
- Ingen tryk nødvendige: sagskortet og Ejendomsmappen viser, hvad Jarvis valgte og hvorfor.

## 📏 Mål huset på luftfotoet – som i Google Earth (app v187)

- Nyt måleværktøj i Ejendomsmappen: skarpt luftfoto (ca. 6,5 cm pr. pixel) i fuld skærm, zoom med ＋/− eller to fingre, tryk på hjørnerne – længden af hver side vises i meter, plus areal, omkreds og længde × bredde (og sammenligning med BBR).
- Vinkler rettes til 90° (kan slås fra), hjørner kan trækkes på plads, fortryd/ryd, og "📐 Find taget" måler taget automatisk ud fra ét tryk.
- Starter med det omrids Jarvis selv har fundet, så du kun retter det, der er forkert. Gem som husets omrids eller som garage, carport, udhus eller anneks.
- Ejendomsmappen viser nu husets mål (længde × bredde, areal og hver side).

## Tryk på et kort → dets side; fjern kort med ét tryk (app v180)

- **Tryk på et kort for at åbne det.** Har kortet sin egen side, kommer du dertil (Fakturaer → Firma, Indbakke → Mail, Agenter → Agenter …). Har kortet ingen side, laver Jarvis selv en **kortside** med:
  - kortet i stort format, hentet på ny
  - knapperne Redigér, ✨ Spørg Jarvis om det og Slet
  - størrelsen på forsiden (halv/hel bredde eller kolonner)
  - fakta om kortet (type, by/område, kilde, hvornår det blev hentet)
  - lignende kort, der lægges på med ét tryk
  Tilbage-knappen, telefonens tilbage-greb og Esc lukker siden. Under ⋯ kan du vælge "⤢ Vis stort" for at få kortsiden på alle kort.
- **Fjern med ét tryk:** Hold fingeren på et kort, så viser alle kort et rødt − i hjørnet som på iPhone. Tryk på det, så glider kortet væk, og "Fortryd" står klar.
- **Hurtig redigering:** Mens du redigerer, står "+ Tilføj" og "✓ Færdig" lige over menulinjen nederst, hvor tommelfingeren kan nå dem.
- Ny fil `card-page.js`. 2 nye tests.

## Ny menu til forsiden: "På forsiden" og "Tilføj nyt" (app v179)

- **Én menu til forsiden:** ▦ i topbjælken og "+ Tilføj kort" åbner nu den samme menu med to faner.
- **På forsiden:** Alle dine kort med ikon og en tænd/sluk-knap. Du kan flytte dem op og ned med ↑↓, og dine egne kort kan redigeres og slettes (med Fortryd). Tælleren viser fx 8/9 kort vist. I bunden finder du Redigér forsiden, Symmetrisk/Fri, Fold og Nulstil.
- **Tilføj nyt:** Ikon på alle kort, og kortene er grupperet under overskrifter (Fra nettet, Dine projekter …). Kategorierne har tal (fx "Fra nettet 9"), og kort, du allerede har, er mærket "✓ På forsiden". Søgningen tåler store bogstaver og flere ord og finder også på kategori. "Tilpas først" er blevet en lille ✎.
- **Forslag med live-tal** står i en vandret række på telefonen, som du kan stryge igennem.
- **På telefonen:** Menuen er et bundark, der fylder skærmen og har et greb øverst. Søgefeltet og kategorierne står fast, mens listen ruller. Tastaturet springer ikke op af sig selv.
- 2 nye tests.

## Dynamisk forside – hold, træk, tilpas, og én forside pr. bruger (app v179)

- **Hold og træk i ét greb:** Hold fingeren (eller musen) på et kort i ½ sekund, så løftes det, og du trækker det direkte hen, hvor det skal stå – uden først at trykke Tilpas. Slipper du, står forsiden i redigering med ✓ Færdig.
- **Fylder skærmen:** Kortene pakkes tæt som murværk (hvert kort fylder præcis sin egen højde), så der ikke er store huller mellem kortene.
- **Størrelse med håndtaget i hjørnet:** I redigering trækker du i kortets hjørne: vandret = bredde (1–3 kolonner, på telefon halv/hel), lodret = Lav/Normal/Høj. En lille mærkat viser størrelsen, mens du trækker.
- **Højde i ⋯-menuen:** Lav (kortet ruller indeni), Normal eller Høj (større grafer).
- **Halv bredde på telefonen:** To små kort kan stå side om side (fx vejr og ur). Kort er i fuld bredde som standard.
- **Én forside pr. bruger:** Layout og egne kort følger den, der er logget ind. Nye brugere starter med standardforsiden; René beholder sin forside fra før. Slet og Fortryd rører kun ens egne kort. Nye kort lægges øverst – også for en ny bruger.
- Ny fil `who.js`. 3 nye tests.
## Egen AI-server i skyen – uden Terminal (app v179)
## Hologram: tilbage til det skarpe, mørke look (app v179)
## Plantegning fra salgsannoncer + tryk på huset (app v178)

- **Offentlige plantegninger fra salg:** Jarvis henter billederne fra adressens salgsannoncer på Boligsiden (nuværende og tidligere salg), finder plantegningen (markeret i annoncen, ellers fundet af AI'en blandt billederne), aflæser den og tegner huset med de rigtige rum og vægge – skaleret til husets omrids. Sker automatisk i byggesagen i chatten og med knappen "🏷 Plantegning fra salgsannonce" i arkivkortet.
- **👆 Tryk på huset:** rammer målingen ikke huset, trykker du på taget på luftfotoet, og omridset måles ud fra dit tryk.
- Sagskortet siger nu til, hvis husnummeret ikke blev fundet præcist, og om rummene kommer fra en plantegning eller er et gæt.

## Husets form tegnes ud fra luftfotoet (app v177)

- Jarvis måler nu husets omrids direkte på luftfotoets pixels (uden AI): taget ved adressen findes ud fra farven (begge tagflader), græs, træer og vej sorteres fra, husets retning findes, og omridset gøres retvinklet – også L- og T-huse. Arealet tjekkes mod BBR.
- Bruges automatisk, når kortet ikke har bygningsomridset (i chatten og i Ejendomsmappen), og med knappen "📐 Mål husets form" kan du altid lade luftfotoet bestemme formen. AI'en bruges kun som sidste udvej.
- Luftfotoet ligger ikke længere under tegningen som standard – det bruges til at tegne modellen (laget "Luftfoto" kan stadig slås til).

## Luftfotoet hentes, selv når kortserveren fejler

- Fejler Esri's billedeksport (fx "500"), prøver Jarvis nu automatisk Web Mercator-udgaven på to servere og til sidst at sætte luftfotoet sammen af kortfliser. Billedet passer stadig præcist med bygningsomridset.

## Adresser findes igen – også med stavefejl (app v176)

- DAWA kræver nu en nøgle (401) – opslaget springer det over og bruger OpenStreetMap (fri tekst og struktureret) og Photon.
- Stavefejl i vejnavnet ("Denmarksgade 31, 7430 Ikast") rettes automatisk: Jarvis finder den rigtige vej i byen og søger igen.
- Findes husnummeret ikke, bruges vejen frem for at give op. Adresseforslagene i appen stopper med at spørge DAWA efter første afvisning.

## Taget og bygningerne måles på luftfotoet (app v175)

- **Rygningens retning måles** for hver bygningsdel ud fra luftfotoet – lysforskellen mellem tagfladerne, springet ved kippen og retningen af tagstensrækkerne. Tagform (saddel, valm, fladt) og sikkerhed vises; rygningen tegnes som en gul linje på luftfotoet, og "↻ Vend" retter den, hvis den er forkert.
- **Bygningerne på grunden måles og bestemmes:** areal, længde × bredde, afstand til huset, om de er bygget sammen med huset, og BBR/OpenStreetMap. Typen (del af huset, garage, carport, udhus/skur, drivhus, anneks, overdækning, nabo) kan rettes med ét tryk – "Del af huset" lægges sammen med husets omrids i Tegning.
- Byggesagen i chatten måler automatisk og viser tag og bygninger på sagskortet.

## Salg og marked i Værktøjer + fem nye forsidekort (app v174)

- **Værktøjer-menuen:** ny kategori "Salg og marked" med Venter på dig, Find kunder, Mine leads, Konkurrentens annoncer, Skriv annonce om, Tilbud → ordre, Trader: scan, Tidsmaskine, Papirkonto og Kursalarmer.
- **Forsidekort** (Tilføj kort → Salg og marked): Venter på dig, Leads, Tilbud → ordre, Papirkonto og Kursalarmer. Kortene bruger kun data på enheden og har en knap, der åbner emnet i chatten.
- Papirkontoen husker de seneste kurser, så kortet kan vise værdi og afkast uden at hente noget.

## Adresseforslag mens du skriver (app v173)

- Ejendomsmappen, boligkortet, købscasen og firmaets adresse foreslår nu adresser, mens du skriver (Danmarks Adresseregister, med OpenStreetMap som reserve). Pil op/ned og Enter virker; vælger du en hel adresse i Ejendomsmappen, hentes alt med det samme.
- I chatten dukker adresse-chips op over feltet, når du skriver et vejnavn – tryk for at sætte den fulde adresse ind.

## Forbind uden mellemmand: Google, Microsoft og GitHub direkte (app v172)

- **Outlook / Microsoft direkte:** log ind hos Microsoft → mail og kalender hentes direkte fra Microsoft Graph med din egen adgang (fornyes automatisk). Ingen mellemmand.
- **Egne apps først:** når ejeren har sat Google-, Microsoft- eller GitHub-login op, bruges det altid. Composio er kun et valgfrit alternativ.
- **Nemmere opsætning (én gang, kun ejeren):** Google – vælg den hentede JSON-fil, så udfyldes og gemmes resten. Microsoft – trin-for-trin med kopiérbar omdirigerings-adresse. GitHub – ét tryk opretter Jarvis' egen GitHub-app automatisk.
- **Ikke testet mod de rigtige tjenester endnu** – kun mod simulerede Google/Microsoft/GitHub.

## Ét tryk = log ind på tjenestens egen side = forbundet (Google, Outlook, GitHub, Notion, Slack, Dropbox) (app v168)

- **Tilføj Google-konto / Tilføj Outlook / Log ind med GitHub:** tryk, log ind på Googles, Microsofts eller GitHubs egen side, og så er der forbindelse. Ingen Google Cloud-opsætning, ingen koder at kopiere. Google-kontoen viser først Gmail-samtykke og derefter Kalender-samtykke.
- Forbindelserne kommer straks med i **Indbakke**, **Kalender**, **Status**, påmindelserne og chatten. Outlook giver både mail og kalender.
- **Notion, Slack og Dropbox** kan forbindes på samme måde, og chatten kan bruge dem (alt der ændrer noget kræver dit ja).
- **Ejeren slår det til én gang:** opret en gratis konto hos Composio og indsæt én API-nøgle under Forbindelser. Composio har de godkendte login-apps hos Google, Microsoft og GitHub og holder adgangen; **Composio kan derfor se de data, Jarvis henter**. Vil du undgå det, kan du stadig bruge din egen Google-app (Avanceret).
- Fjerner du en konto i Jarvis, slettes adgangen også hos Composio.
- Rettet: formularen "Tilføj anden mail" stod åben hele tiden, og konto-knapperne var svære at læse.

Afprøvet med en efterlignet Composio (serverens tests: login → Gmail → Kalender → indbakke og kalender, en andens konto kan ikke bindes til dig, sletning) og i browseren. **Ikke afprøvet mod den rigtige Composio, Google eller Microsoft.**

## Personlig assistent: samlet indbakke, samlet kalender, flere mailkonti og påmindelser (app v168)

- **Indbakke** (Menu → Dig → Indbakke, og fra Status): mails fra alle dine konti på ét sted – Google-konti, din hovedmail og ekstra mailkonti – nyeste først. Filtrér pr. konto eller på ulæste, søg på tværs af alle konti, åbn en mail, og tryk **Lav et svar** (Jarvis laver et udkast; den sender intet).
- **Kalender**-fanen: aftaler fra alle Google-kalendere og din iCloud/CalDAV-kalender samlet pr. dag. **Planlæg min dag** spørger Jarvis.
- **Flere mailkonti:** Forbindelser → **Tilføj anden mail** (iCloud, Outlook/Hotmail, one.com, Simply eller anden udbyder). Login testes, før noget gemmes; adgangskoden gemmes krypteret. Outlook virker kun, hvis Microsoft tillader adgangskode-login på kontoen.
- **Påmindelser (notifikationer på telefonen):** ca. 45 minutter før en aftale i en hvilken som helst af dine kalendere, og når en ubetalt regning forfalder i morgen, i dag eller er forfalden (én gang om dagen pr. regning). Morgenbriefen nævner nu dagens aftaler og regninger, der skal betales. Kræver at notifikationer er slået til på telefonen.
- **Chatten** kan nu svare på "hvad skal jeg i dag?", "har jeg nye mails?" og "er jeg ledig i morgen?" ud fra alle konti.
- **Status** bruger den samlede indbakke og kalender.

Afprøvet i browseren med efterlignede konti (telefon og computer) og i serverens tests. **Ikke afprøvet mod rigtig Gmail, Google Kalender, iCloud eller Outlook**, og påmindelserne er ikke prøvet på en rigtig telefon. Svar sendes stadig kun fra hovedmailen (under Mail); ekstra mailkonti kan læses, ikke sendes fra.

## Konti med ét login: Google, GitHub og flere konti ad gangen (app v168)

Under **Mere → System → Forbindelser** (og øverst i Indstillinger og på Konto) kan du nu tilføje dine konti uden at udfylde noget:

- **Tilføj Google-konto:** ét tryk → log ind hos Google → Gmail, Kalender, Drive og Kontakter er forbundet på én gang. Tryk igen for at tilføje endnu en Google-konto (fx privat og firma) – de står hver for sig med deres mailadresse.
- **Log ind med GitHub:** ét tryk → godkend hos GitHub → forbundet med dit brugernavn.
- **Fjern** en konto med ét tryk – Jarvis mister adgangen til alle kontoens tjenester med det samme.
- Chatten kender dine konti ved navn ("Gmail – rene@gmail.com") og kan læse i dem; alt, der ændrer noget, kræver dit ja. Jarvis sender ikke mails – den laver kladder.
- Logger du ind på en konto, der allerede er forbundet, fornyes den i stedet for at blive dobbelt.
- **Første gang (kun ejeren):** Google kræver, at Jarvis er registreret hos dem. Forbindelser viser en kort vejledning med adressen, der skal kopieres, og to felter til klient-id og hemmelighed. GitHub-login virker, når "Forbind GitHub" er gjort én gang.
- Med i samme udgivelse: **Kom i gang**, **Status** og **Hele samtalen** (telefonen først) samt bank via MitID (kræver Enable Banking-nøgler).
- Sikkerhed: forbindelsernes adgangsnøgler vises ikke længere i ejerens nøgleliste og kan ikke overskrives derfra.

Afprøvet med efterlignet Google/GitHub i browseren (telefon, computer, almindelig bruger) og i serverens tests. **Ikke afprøvet mod rigtig Google eller GitHub.** Andre mailudbydere (iCloud, Outlook) forbindes stadig med adgangskode under Mail – kun én ad gangen.
## Resten fra reelsene: overblik, annoncer, tilbud, tæller og nye forbindelser (app v171)

- **Venter på dig:** "hvad venter på mig" samler udkast, opfølgninger, tilbud, forfaldne fakturaer og kursalarmer – plus ugens tal.
- **Annoncer:** "undersøg annoncerne fra konkurrenten X" (hvad de siger, hvad de ikke taler om, link til Metas annoncebibliotek) og "skriv min annonce om" (3 varianter med længde- og påstandstjek). Jarvis opretter aldrig annoncer.
- **Tilbud:** konverteringsoverblik (tilbud → ordre, følg op) og knappen "skjul tal", så kunden kun ser linjerne og den samlede pris i PDF'en.
- **Egen AI-server:** tæller for svar og tokens uden om gratis-loftet, og en besked når Jarvis skifter til din egen server.
- **Nye forbindelser i kataloget:** OpenArt (video), Composio (1.000+ apps) og Bland (telefonopkald). Kræver egne konti; alt der ændrer noget, kræver dit ja.

## Husets form, luftfoto og kloak (app v170)

- **Finder det rigtige hus:** adressen slås nu op i DAWA (officielt adgangspunkt) før OpenStreetMap, bygningsomrids hentes fra flere Overpass-servere, og huset med samme vej og husnummer vælges først.
- **Omrids fra luftfoto med AI:** finder kortet ikke omridset, tegner AI'en (billedmodel) husets form ud fra luftfotoet – med sigtekorn på adressen og areal-tjek mod BBR. Sagskortet viser, hvor formen kommer fra.
- **Luftfoto under tegningen:** planen viser luftfotoet som underlægning (lag "Luftfoto"), så du kan se og rette husets form.
- **Kloak altid med:** nyt kloakforslag (separatsystem) ud fra de våde rum og grunden: spildevand med rensebrønd, skelbrønd og stik mod vejen, regnvand fra 4 tagbrønde til faskine eller vej. Ny fane **Tegning → Kloak** med kloakplan 1:100 (dimension, fald, længder, brøndliste), mængder og pris. Kommunens kloaktegning erstatter forslaget, når den er hentet.
- Uden bygningsomrids placeres huset alligevel på grunden (matrikel og adressepunkt), så skel og afstande kommer med.
- Sagsmappen (ZIP) har nu også kloakplan og detaljerne 1:20.
## Lead-maskinen: find kunder, score dem og skriv korte udkast (app v169)

- **Find kunder:** "find 6 tømrere i Viborg" søger, slår firmaerne op i CVR og giver hver en score 0-10 med begrundelse.
- **Udkast under 75 ord** i din egen skrivestil – uden opdigtede fakta. Opfølgning efter 5 dage uden svar.
- **Du sender selv:** ét firma ad gangen, kun efter Udfør og et ja. Ingen masseudsendelse.
- **Reklamebeskyttede firmaer** (CVR) markeres og kan ikke få en mail fra Jarvis.
- Overblik: nye, udkast, sendt, svar, møder og svarprocent.

## Trader-pakken: scan, tidsmaskine, risiko, kursalarmer og papirhandel (app v168)

- **Scan** overvågningslisten for udbrud over 20-dages toppen og oversolgte papirer – med forslag til stop og mål.
- **Tidsmaskinen:** afspiller en handel 10.000 gange ud fra papirets egne dagsudsving og viser, hvor tit den rammer mål, stop eller ingen af delene.
- **Risiko:** hvor mange stk. du højst kan købe, når du vil risikere fx 1 % af kontoen (loft på 25 % i én position).
- **Kursalarmer** (tjekkes, når du beder om scan eller "tjek alarmer") og **papirkonto** med 100.000 i legepenge.
- Jarvis lægger aldrig rigtige ordrer. Alt regnes på enheden ud fra dagskurser. Ikke rådgivning.

## Adresser i chatten virker bedre (app v167)

- "Find plantegning over Danmarksgade 31 i Ikast og byg huset" starter nu byggesagen (også uden postnummer og med "i <by>").
- Når en AI-model skriver en handling som rå tekst (`{"tool": …}`), udføres den nu i stedet for at blive vist i chatten.

## Tilvalg på huset og flere tegneværktøjer (app v166)

- **Tilvalg i Design:** solceller (kWp), ovenlysvinduer, skorsten/brændeovn, terrasse, overdækket terrasse, carport, varmepumpe og ladestander – med ét tryk. De vises i 3D (solceller og ovenlys på den sydvendte tagflade), som omrids i planen og med pris.
- **Plan:** nye værktøjer Trim (TR), Hjørne/fillet (FI), faste mållinjer (DIM – kommer med på tegningsarket, DC sletter dem) og Areal (AA) til at måle et areal ved at trykke hjørnerne af.

## Design-fanen: design huset med ét tryk (app v164)

- **Ny fane "Design"** (erstatter Konstruktion) med en levende facade øverst, U-værdier, pris og advarsler.
- **Stilpakker:** murermestervilla, funkis, nordisk træhus, bæredygtigt, sommerhus, moderne tegl og landhus med stråtag – sætter tag, facade, vinduer, døre, opbygning og isolering på én gang.
- **Tag:** fladt, ensidigt, saddel og valm med hældning og udhæng; 11 tagdækninger (tegl, beton, fibercement, skifer, zink, stål, strå, tagpap, sedum, solceller) med tjek af hældning.
- **Facade og vægge:** 16 facader (tegl i 5 farver, puds, vandskuret, træ lodret/vandret/brændt, fibercement, zink, corten, skifer); nye vægtyper (betonsandwich, CLT/massivtræ) og indervægge.
- **Isolering:** 8 materialer (mineraluld, stenuld, glasuld 32, EPS, PIR, træfiber, papiruld, hamp) med λ og CO₂; tykkelse pr. bygningsdel – U-værdien følger med.
- **Vinduer og døre:** 9 vinduestyper (1/2/3-fag, dannebrog, sprosser, tophængt, fast, gulv-til-loft, vinduesbånd), ramme, farve og glas; 6 dørtyper. Typen kan også sættes pr. vindue/dør i planen.
- **Gulv:** også terrændæk med gulvvarme og klinker.
- Facadetegninger og 3D viser de valgte materialer, farver, sprosser og poster.
- **Plan (BricsCAD-kommandoer):** Parallel (O), Kopiér (CO), Række (AR 4x600), Drej (RO), Spejl (MI), Del i to (BR), Saml (J) og Forlæng (EX) – i egenskabspanelet og på kommandolinjen.
- Appen tjekker nu for ny version, hver gang den kommer frem igen.

## Flere og bedre værktøjer (app v163)

- **9 nye beregnere**, der regner eksakt: Beton (m³ og sække), Maling (liter og spande), Gulv og fliser, Træterrasse (brædder, strøer, skruer), Fald (‰, %, mm/m), Varmetab og besparelse ved efterisolering (kWh og kr.), Moms, Timepris og Lån og ydelse. Tag-beregneren er også kommet i menuerne.
- **Jarvis kan selv bruge dem i chatten**: spørg fx "hvor meget beton til en plade på 6×4 m?" – Jarvis spørger om det, der mangler, og regner aldrig selv.
- **Alle beregnere**-siden har formularer til de nye beregnere med resultat med det samme og "Gem i Viden".
- **Mere-menuen** er ryddet op: Byggeri (tegning, bolig, ejendomme, 3D-print, viden), en samlet **Beregnere**-gruppe og en ny **Hjælp og tjek**-gruppe (juridisk hjælp, svindeltjek, firmatjek).
- **+ i chatten** har fået de nyere funktioner med: Bolig og ejendomme (mine ejendomme, tilføj ejendom, tjek udgifter, hent byggesag), Jura og tjek (slå op i loven, gennemgå aftale, klagebrev, svindeltjek, firmatjek), Lav et dokument, 3D-print og Viden – samt alle nye beregnere.

## Chatten: blødere tekst, renere svar og spørgsmål videre (app v160)

- **Teksten toner blødt frem** ord for ord (som i ChatGPT og Claude) i stedet for at dukke op i hak. Tabeller bygges op én række ad gangen.
- **Rettet:** Når serveren var hurtig, kunne hele svaret komme på én gang – nu vises det altid i roligt tempo.
- **Ingen små noter under svarene** (BR18, Tømrer: …). Kun rigtige web-kilder vises – samlet i én lille "Kilder"-knap.
- **Jarvis spørger videre:** svar slutter med ét naturligt spørgsmål, der fører samtalen videre (fx om den skal gå i dybden eller tage næste skridt).
- **Ny topbjælke i chatten:** samtalens titel i midten (tryk for alle samtaler), assistenten til venstre og ny samtale til højre – uden rod og uden at dække for teksten. ↓-knappen sidder nu over skrivefeltet.

## Tegning på arkitektniveau: plan, snit, 3D, hologram og tilbygning (app v161)

- **Plan (som i BricsCAD):** modullinjer 1-2-3 / A-B-C, dør- og vinduesmærker (V1, D1 …), lag-menu med farver, signatur for eksisterende/ny. Tegningsarket har rumstempler (nr., areal, rumhøjde), dør- og vinduesliste og signaturforklaring; nye vægge er røde.
- **Snit:** Snit C-C går gennem tilbygningen og viser den med fundament, gulv, ny ydervæg, tag og gennembrydning i rød signatur. Detalje 1 (fundament og sokkel) og Detalje 2 (tagfod) i 1:20 med opbygningsliste; detaljerne er markeret i snittet.
- **3D:** Lag-menu med røntgen (gennemsigtige vægge), løft tag, møbler og ny (rød); mål mellem to punkter direkte i modellen.
- **Hologram:** snit-plan der skærer huset over (skyder), ydermål og højde, og tilbygningen pulserer i rødt med areal.
- **Tilbygning:** vælg antal vinduer, bredde på gennembruddet og terrassedør i gavlen. Nyt regeltjek: bebyggelsesprocent, afstand til skel, højdegrænseplan, bygningshøjde, dagslys og byggetilladelse. Genveje til plan, 3D, snit C-C og hologram.
- Rettet: grundens skel blev tegnet som en sort flade i planen.
## 5.7 – Jarvis redigerer dokumenter, ser video og forbinder hjemmet (app v130)

- **Redigér dokumenter:** "ret stavefejlene", "skriv det mere formelt", "oversæt til engelsk", "erstat Byg ApS med …" på et vedhæftet dokument → Jarvis ændrer hele teksten (i dele, så den gratis AI's minut-loft holdes; venter selv, hvis AI'en er travl) og giver en **ny Word-fil** (`lite/docwrite.js`, egen .docx-skriver). Svaret viser, hvor mange afsnit der er ændret; flere ændringer laves i den nye version, og spørgsmål bruger den nye version.
- **Video:** vedhæft en video → 9 stillbilleder fra hele videoen samles i ét billede med tidsstempler, og lyden skrives ud (op til 2 min) → billed-AI'en beskriver hvad der sker hvornår (`lite/media.js`). Alt udtræk sker på enheden.
- **Hjemmet – alle mærker via Home Assistant** (Jarvis til Mac): `ha_overview` (kameraer, alarm, låse, døre, bevægelse, røg/vand, TV og højttalere, lys, klima …) og `ha_camera` (billede fra et kamera nu, som Jarvis beskriver). TV og højttalere styres med de eksisterende Home Assistant-handlinger.
- **Sikkerhed:** Jarvis slår aldrig alarmen fra og låser aldrig op – afvises både på serveren og på Mac'en. Kamerabilleder gemmes ikke i samtalen.
- Rettet: korte spørgsmål som "Hvem er bygherre?" blev regnet som småsnak, så dokumentet ikke kom med.
- Guides: `docs/SMARTHJEM.md` (opsætning, Denver/Tuya, ONVIF), `docs/META-BRILLER.md` (plan for brillerne).
- Tests: app 325, Mac 21, nye browsertrin for redigering og video i `docs_ui.py`.

## 5.6 – Jarvis læser og analyserer dokumenter (app v127)

- **Vedhæft PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), OpenDocument (.odt/.ods/.odp) og RTF** i chatten – med knappen, træk og slip eller indsæt. Office-filer pakkes ud direkte på enheden (`lite/docread.js`, ingen nye biblioteker); PDF bruger pdf.js som før.
- **Send uden tekst = analyse:** hvad det er · hovedpunkter · vigtige tal, datoer, frister og beløb · risici og uklarheder · næste skridt. Svaret henviser til side/dias, fx (s. 4). Kontrakter, tilbud og regninger: pris, betaling, frister, bindinger, ansvar og forbehold fremhæves.
- **Regneark:** sum, gennemsnit, min og maks for talkolonner regnes præcist i kode og gives til AI'en (også for .csv), så den ikke skal regne selv. Excel-datoer vises som datoer, skjulte ark springes over.
- **Lange dokumenter** (op til ca. 150.000 tegn gemmes): korte sendes helt; lange får begyndelsen + de afsnit, der passer til spørgsmålet – eller dele fra hele dokumentet ved en analyse. "Hvad står der på side 17?" / "dias tre" går direkte til siden. Beskeden holdes under den gratis AI's minut-loft (`docBudget` i `lite/budget.js`).
- **Spørg videre:** dokumentet huskes i samtalen – hvert nyt spørgsmål henter de relevante dele igen, uden at hele teksten sendes i historikken hver gang.
- **Scannede PDF-sider** (uden tekst) læses af billed-AI'en (højst 4 sider pr. fil).
- Gamle formater (.doc/.xls/.ppt) og kodeordsbeskyttede filer giver en forståelig besked. Viden og projekter bruger samme læser (nu også Excel/PowerPoint).
- Rettet: vedhæftninger og halvskrevet tekst forsvandt, hvis chatten blev tegnet om (fx når AI'en blev klar lige efter opstart).
- Tests: 314 app-tests (13 nye) + browsertest `lite/tests/docs_ui.py` (mobil og computer).
## Arkivknappen er nemmere at finde (app v159)

- "🤖 Hent og læs tegningerne automatisk" står nu øverst i arkivkortet i Ejendomsmappen; den manuelle vej er foldet ind under "Eller hent dem selv".
- Sagskortet i chatten har sin egen knap "🤖 Hent tegninger fra arkivet".

## 6.3.4 – Forbindelser kan ikke overses (app v157)

- René: "Kan ikke se det". Kortet lå i Indstillinger, men serveren fik aldrig et kald fra det. Telefonen kørte sandsynligvis en ældre version, eller René kiggede under en anden "Indstillinger" (agenternes ⚙ eller Konto).
- Nu: eget menupunkt **Forbindelser** (Mere → System, øverst), egen side `#forbindelser`, kortet også øverst på **Konto**-siden og i kommandopaletten.
- **App-version** vises i Indstillinger og på Forbindelser (navnet på service workerens cache, fx v155) + knappen **Søg efter ny version** (`reg.update()` → genstart).
- `settings_conn.py` tester menupunktet, siden, Konto-kortet og versionsvisningen.

## Jarvis henter selv tegningerne fra byggesagsarkivet (app v156)

- **Helt automatisk:** Når du skriver en adresse i chatten, starter Jarvis sin skycomputer (en Chrome i skyen), åbner kommunens byggesagsarkiv, søger adressen, åbner byggesagerne og henter plantegninger, kloaktegninger, situationsplaner, snit og facader.
- **Læser og bygger:** Siderne laves om til billeder, AI'en genkender hvad de viser, huset tegnes efter den nyeste plantegning (skaleret til det rigtige omrids), og kloakken lægges ind. Sagskortet viser fremdriften og et link, så du kan se skycomputeren arbejde.
- **Knap i Ejendomsmappen:** "🤖 Hent og læs tegningerne automatisk" i arkivkortet. De hentede tegninger kommer med i sagsmappen (ZIP).
- Kræver skycomputeren (ejer + E2B-nøgle under Konto → Nøgler). Kræver arkivet login, eller er sagen lukket, siger Jarvis det og linker til skycomputeren, så du kan hjælpe den videre. Upload virker stadig som før.
## Chatten: roligere svar, tabeller der passer og mere hukommelse (app v155)

- **Svar i læsbart tempo:** Teksten vises jævnt (ca. 55 tegn/s, hele ord ad gangen, samme tempo på 60 og 120 Hz-skærme) i stedet for i store bidder, der springer frem. Lange svar indhentes hurtigere, så du ikke venter unødigt.
- **Dit spørgsmål lægges øverst**, og svaret skrives nedad. Siden ruller ikke med under skrivningen, så du kan læse i dit eget tempo – tryk ↓ for at hoppe ned.
- **Husker hele samtalen:** Lange samtaler får et løbende resumé i baggrunden, så Jarvis husker beslutninger, tal og navne fra tidligere – ikke kun de seneste ~10 beskeder.
- **Rigtige titler:** Nye samtaler får automatisk en kort titel (fx "U-værdier ved tilbygning") i stedet for de første ord af spørgsmålet.
- **Indtal din besked:** Mikrofon i skrivefeltet – tal, tryk igen, og teksten står klar til at rette, før du sender.
- **Kladder gemmes:** En halvskrevet besked forsvinder ikke, når du skifter side.
- **Redigér ældre beskeder** (svarene efter fjernes, efter bekræftelse) og **Del** et svar direkte fra telefonen.
- Stop-knappen viser resten af svaret med det samme, mens det skrives frem. Pladsen under sidste svar følger nu også tastaturet.
- **Tabeller:** Ord deles ikke længere bogstav for bogstav. Kolonnerne får plads, brede tabeller kan skubbes sidelæns (med hjælpetekst), og en tabel vises først, når dens første række er klar.

## 6.3.3 – Forbindelser samlet i Indstillinger (app v153)

- Øverst i Indstillinger står nu kortet **Forbindelser** med **Mail**, **GitHub** og **Mac** – hver med status (grøn/gul/grå) og én knap: Forbind mail, Forbind GitHub, Forbind Mac, eller Åbn, når den er forbundet.
- **Forbind GitHub** virker direkte fra Indstillinger (samme ét-tryks-flow som i Udvikling: Create GitHub App → Install). Kortet opdaterer sig selv, når man kommer tilbage fra GitHub, eller med "Jeg er færdig". Når GitHub er forbundet, åbner knappen Udvikling. Kun ejeren ser GitHub-rækken.
- Nye filer: `lite/connections.js` (rene funktioner, `tests/connections.test.js`), `lite/connections-ui.js`, `lite/github-connect.js` (deles med Udvikling). Browsertest `settings_conn.py` (telefon, computer, almindelig bruger) i CI.

## Byggesag fra en adresse – i chatten, Ejendomsmappen og Tegning (app v151)

- **Skriv en adresse i chatten** ("lav en byggesag / ansøgning / et tilbud for Skovvej 4, 8800 Viborg"): Jarvis henter matrikel, BBR, lokalplan, byggeret, jord, støj, forurening, omrids, salg og dokumenter, tegner huset som det er og viser et sagskort med nøgletal, advarsler og knapper (tegning, hologram, ejendomsmappe, arkivtegninger, sagsmappe).
- **Ret sagen med ord:** "lav en tilbygning på 25 m² mod syd", "gør stuen 1 meter længere" – tegning, pris og kort opdateres.
- **Tegninger og kloak fra byggesagsarkivet:** Jarvis finder kommunens arkiv (Weblager, Filarkiv eller kommunens eget). Læg PDF'er eller fotos af arkivtegningerne ind – Jarvis genkender plantegning og kloaktegning, tegner huset efter plantegningen (skaleret til det rigtige omrids) og lægger kloakledninger og brønde ind på situationsplanen, i planen og under huset i hologrammet.
- **Sagsmappe (ZIP)** til tre formål – eget projekt, ansøgning til kommunen eller tilbud: rapport klar til PDF (forside, ejendom, rum, konstruktion og energi, alle tegninger, økonomi, tidsplan, BR18-tjek), situationsplan, plan, snit og facader som SVG, DXF og IFC, materialer og tidsplan som CSV, projektfil og ejendomsdata, ansøgningstekst til Byg og Miljø, og de originale arkivtegninger.
- **Situationsplanen** viser kloakken (spildevand, regnvand, dræn, brønde, stik). Bebygget areal regnes nu med ydermål pr. bygningsdel.

## 6.3.2 – Jarvis kan igen ændre sig selv fra chatten (app v148)

- Fejl: "rediger dig selv", "ændr dig selv …", "kan du opdatere dig selv" fik Jarvis til at svare, at den ikke kan ændre sin kode. Sparefunktionen fra 6/12 (`needsActions`/`isSmallTalk` i `lite/budget.js`) afgør, om værktøjerne sendes med, og (a) `\b` som ordgrænse virker ikke foran æ/ø/å i JavaScript, så "ændr", "åbn", "ønsk" … blev aldrig genkendt, og (b) "rediger", "opdater dig", "dig selv", "github", "ny funktion" stod ikke på listen. "rediger dig selv" blev endda regnet som småsnak.
- Nu: Unicode-ordgrænse (`(?<![\p{L}\p{N}])` med `u`-flaget) + ordene for selvudvikling. Jarvis viser kortet "Jarvis ændrer sig selv – Udfør", og et tryk åbner Udvikling og går i gang.
- Tests: ny regressionstest i `budget.test.js` og browsertest `selfedit_chat.py` (tre formuleringer: chat → værktøj i prompten → Udfør → udviklingsvinduet starter med opgaven) i CI.

## Hologram: tilbage til det skarpe, mørke look (app v147)

- Standardudseendet er igen de skarpe, lysende linjer på mørk baggrund. Lys og skygge på fladerne er nu noget man slår til med "Dybde".
- Projektorstråle, partikler, rumgulve og spejling er gjort meget svagere, og tågen ligger længere væk, så linjerne står klart.
- Alle funktioner er bevaret: Adskil, Rum, Vip, mål på valgt væg og redigering.

- **Beregnere (U-værdi, trappe, CO₂ …):** hver får sin egen samtale med et kort navn, din besked vises som "🧮 U-værdi" i stedet for hele instruksen, og åbner du en ny, mens Jarvis svarer, bliver den ikke hængende i tekstfeltet.
- **Links til beregnere** åbner dem korrekt i chatten i stedet for en fejlside.
- **Rutiner:** afkrydsningsfeltet sad forkert på mobil. **Firma:** tom omsætningsgraf er erstattet af knapper til at komme i gang (første kunde, faktura, tilbud).

## Egen AI-server i skyen – uden Terminal (app v146)

Har du ikke en computer, der kan køre modellen? Nu kan en lejet server sætte sig selv op.

- **Indstillinger → Egen AI-server → Opret sky-server:** Jarvis laver en hemmelig nøgle og en kort tekst. Du indsætter teksten i feltet "Cloud config", når du opretter serveren hos udbyderen (fx Hetzner), og skriver bagefter serverens IP-adresse i Jarvis. Færdig.
- **`selfhost/cloud.sh`:** kører ved serverens første start – installerer Docker, henter Jarvis, finder IP'en og starter AI-serveren på `https://<ip>.sslip.io` med rigtigt HTTPS.
- **Kopiér kode til anden enhed:** forbind telefon og computer til samme server uden at skrive noget.
- Private IP-adresser afvises, og opstartsteksten kan kun indeholde en gyldig nøgle.

Afprøvet: hele serveropsætningen med efterlignet Docker og rigtig adgangsvagt, guiden i browseren (tekst → IP → forbundet → svar fra egen model) og 391 tests. **Ikke afprøvet:** en rigtig lejet server, certifikatet på sslip.io-adressen og den rigtige model. Serveren koster penge hos udbyderen, og uden grafikkort er svarene langsomme.

## Egen AI-server: din egen sprogmodel uden tokenloft (app v145)

Jarvis kan nu bruge din egen sprogmodel (Gemma 4 via Ollama) på din Mac eller en server i stedet for gratis-AI'en med loft.

- **`selfhost/`** – "Jarvis AI-server" i én mappe: `./install.sh` vælger model efter maskinens hukommelse, laver en hemmelig nøgle, starter Ollama + adgangsvagt og giver en sikker HTTPS-adresse (Tailscale Funnel, Cloudflare-tunnel eller eget domæne med Caddy). Til sidst får du en forbindelseskode.
- **Flytning:** kør samme kommando på den nye maskine og indsæt den nye kode. Virker på Mac (Ollama-appen bruger Apple-chippen), Linux og lejede servere (NVIDIA-kort bruges automatisk).
- **Adgangsvagt** (`selfhost/gate/server.mjs`, ingen afhængigheder): kun med nøglen, kun fra Jarvis' adresser, kun chat og modelliste, hastighedsgrænse, stop-knappen stopper modellen.
- **I appen:** Indstillinger → *Egen AI-server* – indsæt koden, test, og vælg "Brug først", "Kun reserve" eller "Fra". Er din maskine slukket, bruges gratis-AI'en automatisk (din server prøves igen efter 3 minutter). Billeder går kun til din model, hvis den kan se billeder.
- Adresse og nøgle gemmes kun på enheden og synkroniseres ikke.
- Vejledning: `docs/EGEN-AI-SERVER.md`.

Afprøvet: adgangsvagten mod en falsk Ollama (7 tests), app-delen (8 tests) og hele vejen i browseren (forbind → svar fra egen model → server slukket → gratis-AI svarer). Install-scriptet er prøvet i prøvekørsel. **Ikke afprøvet:** en rigtig Ollama/Gemma 4, Docker-opstarten, Tailscale/Cloudflare-adresserne og Renés Mac. Agenterne på serveren bruger stadig deres egne AI-nøgler.

## Hologram i 3D (app v144)

- **Mere dybde:** fladerne får lys og skygge (kan slås fra med "Dybde"), det fjerne toner ud i tåge, og huset spejler sig i gulvet.
- **Projektor-look:** en svag lyskegle fra gulvet og svævende lyspartikler omkring huset.
- **Rum i 3D:** rumnavn og areal svæver inde i huset, og rektangulære rum får farvet gulv ("Rum" slår det til/fra).
- **Adskil:** tag, vægge og fundament glider fra hinanden, så du kan se ind i huset – og samles igen.
- **Vip telefonen:** med "Vip" kigger du rundt om huset ved at vippe telefonen (på computer følger huset musen lidt).
- **Redigering:** den valgte væg viser sin længde over sig.

## Rediger i hologrammet (app v143)

- **Ret huset direkte i hologrammet:** tryk "✎ Rediger" (eller "◈ Hologram" øverst i Tegning), tryk på en væg, et vindue, en dør eller taget – det lyser orange – og ret det:
  - **Væg:** træk den ud eller ind med fingeren (snapper til 5 cm, tilstødende vægge strækkes med), eller brug Ud/Ind 10 og 50 cm, sæt vindue eller dør i, slet væggen.
  - **Vindue/dør:** flyt til siden, gør bredere/smallere, fjern.
  - **Tag:** skift mellem saddeltag, valmtag, ensidigt og fladt, gør det stejlere/fladere, hæv eller sænk væggene.
  - **Med ord eller stemme:** "gør stuen en meter længere" – AI'en retter modellen.
  - **Med hænderne (kamera):** knib midt på en væg for at vælge den, og knib-og-træk for at flytte den.
- Fortryd (op til 40 trin), og alle ændringer gemmes straks i tegningen og projektet.

## Mobil 2.1 – roligere forside (app v141)

- **"Fortsæt hvor du slap"** på forsiden: seneste tegning (med miniature), seneste ejendomsadresse og seneste samtale – ét tryk åbner dem.
- **Nøgletal vises kun, når der er noget at vise** – ikke fire nuller, hvis du ikke bruger firma-delen.
- **Mindre støj på telefonen:** statusrækken ("Jarvis · Klar", "0 agenter", "Online") er skjult (den grønne prik viser status), "Intet presserende" vises ikke, kuglen og overskriften er mindre, og "Tilpas forsiden"-knappen vises kun på forsiden.

## Mobil 2.0 (app v140)

- **Forsiden:** nye genveje under søgefeltet (Ny chat, Tegning, Ejendom, 3D-print, Opgaver), mindre nøgletal-kort, statuslinjerne ruller vandret i stedet for at blive skåret af, og søgefeltet bruger almindelig skrift, så mere af teksten kan ses.
- **Topbjælken:** "Server · klar" er erstattet af en lille grøn statusprik på telefonen (tryk på den for at skifte AI).
- **Chat:** linjen med agent, samtale og "+ Ny" bliver liggende under topbjælken, når du ruller.
- **Mere-menuen:** tættere fliser med højst to linjers forklaring, så flere værktøjer kan ses ad gangen; 3D-print har sit eget ikon.

## Overhaling af alle faner i Tegning + Bolig og 3D-print (app v139)

- **Projekter:** Tegning har nu flere projekter. Tegningen gemmes automatisk i det åbne projekt; tryk på projektnavnet øverst for at åbne, omdøbe, kopiere eller slette (miniature, dato, antal vægge). Huse fra Ejendomsmappen og chatten bliver automatisk til nye projekter.
- **Topfeltet:** ét inputfelt med et "Ret/Ny"-mærke (vælges automatisk) og en send-knap i stedet for fire knapper; Hologram ligger i •••-menuen.
- **Plan:** fortryd, gentag, zoom og fuld skærm flyder på tegnefladen; værktøjerne har navne på mobil; LAG/MÅL/RUM/MØBLER/GITTER er samlet i én "VIS"-menu; kommandolinjen kan slås til på mobil (altid på computer).
- **3D:** kameraet passer huset ind på smalle skærme, knapperne ligger under billedet på mobil, og til/fra-knapper (Tag, Snit A, Gå ind) ser tydeligt tændt/slukket ud i stedet for grå. "Snit" hedder nu "Højde".
- **Konstruktion:** nyt varmetab for klimaskærmen (W/K, kWh/år, kWh/m², kr/år) med fordeling på vægge, loft, gulv, vinduer, døre og fundament – følger isoleringen live. Opbygningerne står i to kolonner på computer.
- **Tilbygning:** hurtigvalg (soveværelse, bad, udestue, køkken-alrum, stue), forhåndsvisning af placeringen mens du retter, og mål med dansk komma.
- **Bolig:** vælg Ejendomsmappe eller Købscase og marked – kun ét værktøj ad gangen; seneste adresser som genveje.
- **3D-print:** metoderne på én linje, billedfelt man kan trykke på eller trække et billede ind i, rettet afkrydsningsfelt, mindre tom forhåndsvisning.

## Forbindelser med ét tryk (MCP): Gmail, Google Kalender, Drive, Kontakter, bank og egne MCP-servere (app v139)

- **Ét tryk:** Kom i gang har nu "Forbind Gmail", "Forbind Google Kalender" og "Forbind banken – log ind med MitID". Man logger ind hos Google/banken og lander tilbage i guiden med trinnet klaret.
- **MCP-hub (`/api/connect`, `backend/app/services/connect.py`):** Jarvis er MCP-klient (Streamable HTTP: initialize → tools/list → tools/call, JSON og SSE). Googles egne MCP-servere til Gmail, Kalender, Drive og Kontakter; GitHub med token; **enhver MCP-server** via adresse (nøgle, ingen nøgle, eller OAuth med automatisk klientregistrering + PKCE). Ny tjeneste = én post i `CATALOG` eller en adresse – ingen ny kode.
- **Bank:** Enable Banking (PSD2) – vælg din bank, log ind med MitID i banken, kun læsning (konti, saldo, posteringer). Gratis "restricted mode" til egne konti.
- **Chatten** får værktøjerne fra de forbundne tjenester (kun når man taler om dem): `connect_read` kører straks og koger data ned til et svar; `connect_do` (opretter/ændrer noget) kræver Udfør. Data fra tjenesterne behandles som utroværdig tekst.
- **Sikkerhed:** tokens krypteres pr. bruger og forlader aldrig serveren; kun offentlige https-adresser; login-state udløber efter 15 min og kan kun bruges én gang; skrive-værktøjer kræver ja også på serveren.
- **Til ejeren (én gang):** `google_oauth_client_id` + `google_oauth_client_secret` (Google Cloud → Personal mode onboarding) og `enablebanking_app_id` + `enablebanking_private_key` under Konto → Nøgler. Redirect-adressen står i Kom i gang → Flere forbindelser.

## Telefonen først: Kom i gang, Status og hele samtaler (app v139)

- **Kom i gang (første start på telefonen, og Menu → Dig → Kom i gang):** syv trin med fremdrift – Dig, E-mail, Digital Post og e-Boks, Bank og regninger, Kalender, SMS og beskeder, iPhone. Man kan springe over og komme tilbage; forsiden viser et kort med "Næste: …", indtil alt er forbundet.
- **Find mig:** navn + firma/CVR + adresse slås op i CVR og Danmarks Adresseregister. Man fjerner det, der ikke er en selv, og kun det bekræftede gemmes i profilen. CPR og MitID bruges aldrig.
- **Mail** forbindes inde i guiden (samme formular som Mail-siden). **Digital Post:** besked på mail (anbefalet) – Jarvis genkender mails fra Digital Post, e-Boks og mit.dk – eller Postboks på Mac'en (test-knap) eller del selv. **Bank:** regninger fra mail/e-Boks nu; kontoudtog som fil; direkte PSD2-forbindelse kræver en aftale med en godkendt udbyder. **Kalender:** viser dagens og morgendagens aftaler, når iCloud/Google er sat op på serveren. **iPhone:** hjemmeskærm, notifikationer, genveje.
- **Status (Menu → Dig → Status):** ét overblik – aftaler i dag, opgaver, ulæste mails, ny Digital Post, ubetalte og forfaldne regninger – samlet i én sætning øverst og "Jarvis, giv mig overblikket" til chatten.
- **Svar → Hele samtalen:** indsæt en hel samtale (eller en WhatsApp-eksport som .txt), vælg hvem der er dig, og få resumé, hvad der mangler svar på, stemning og tre svar i din stil. Med Jarvis til Mac hentes samtalen direkte fra Beskeder. Dine egne beskeder i samtalen bruges som stil-eksempler. En delt tekst med flere afsendere åbner automatisk samtale-visningen.
- Nye moduler `forbind.js` (rene funktioner, 13 tests) og `forbind-ui.js`; browsertest `forbind_ui.py` (telefon + computer) i CI.
## Jura: retsbog, jurist og advokat-hjælp i chatten (app v138)

- **Lovopslag** (`law_lookup`): Jarvis finder den gældende lov i Retsinformation (LexDania-XML), plukker de paragraffer der passer til spørgsmålet og forklarer dem i almindeligt dansk – med paragrafferne ordret og links til kilden. Ny route `GET /api/legal/lookup?q=&love=` + `GET /api/legal/laws` (23 kerne-love: leje, køb, forbrugeraftaler, aftaler, funktionærer, ferie, inkasso, renter, forvaltning, aktindsigt, persondata, straf, færdsel, retspleje, erstatning, familie, arv, skat, selskaber).
- **Sagsvurdering** (`case_analyze`): rettigheder, frister (med dato og dage tilbage), muligheder med fordele/ulemper, hvad modparten sandsynligvis gør, beviser, næste skridt og hvornår man skal have en advokat (med gratis hjælp). Frister med dato lægges i Opgaver med påmindelse; sagen gemmes under "Mine sager" (`case_list`) og synkes mellem enheder.
- **Kontraktgennemgang** (`contract_review`): læser den vedhæftede aftale og markerer urimelige vilkår (høj/middel/lav), frister, hvad der mangler og hvad man skal spørge om før underskrift.
- **Juridiske breve** (`legal_letter`): klage, indsigelse, anke, brev til modparten og GDPR-indsigt som færdige dokumenter i mappen "Jura" – kun med paragraffer fra opslaget.
- **Svindeltjek** (`scam_check`) og **firmatjek** (`company_check`): SMS, mail, annoncer, webshops og håndværkere – CVR, alder, status og omtale.
- **Ingen opfundne paragraffer:** en henvisning, der ikke findes i de hentede kilder, vises som "ikke verificeret". Jarvis hjælper med alle lovlige mål, aldrig med at bryde loven. Personopslag på privatpersoner og ansigtsgenkendelse laves ikke.
## Tegning: nyt design og manglende funktioner (app v137)

- **Eksport gjort om:** grupperet i Tegningssæt, CAD og BIM, Lister og billeder og Projektfil – hver med formatmærke og forklaring i stedet for en mur af knapper. Nøgletal øverst (bebygget, materialepris, antal ark, afstand til skel).
- **Nyt: komplet tegningssæt** (situationsplan, plan 1:100, snit A og B, fire facader) som ét print/PDF – én side pr. ark.
- **Nyt: situationsplan 1:200** med grund, hus, tilbygning (rød), udhuse, de tre korteste afstande til skel (rød under 2,5 m), nordpil drejet efter husets retning og bebyggelsesprocent.
- **Nyt: gem og åbn projekt** (.jarvis.json) med alt – konstruktion, priser, tilbygning og grund.
- **Materialer og pris** virker på mobil: hver post som kort (navn, mængde, pris, beløb) og samlet pris øverst; listen foldes ud efter behov.
- **Fuld skærm med zoom** på alle tegninger (tryk på arket; knib eller +/−).
- **Facader:** vælg Alle/Syd/Øst/Nord/Vest, to kolonner på computer, ingen afskårne tegninger. **Snit og facader:** én "Hent"-menu (SVG, DXF, print).
- **Rum-fanen** viser altid rummene fundet ud fra væggene med areal, glasareal og dagslys-tjek (10 %), og rum kan omdøbes direkte.
- Fanerne følger arbejdsgangen (Plan → 3D → Snit → Facader → Rum → Konstruktion → Tilbygning → Eksport), den valgte fane rulles frem, og kanterne toner ud, så man kan se der er flere. Mindre topfelt; tal med dansk komma.

## Billedhjælp: hvad er det, hvordan bruges det, og hvordan fikses det (app v136)

Send et billede af en ting – med eller uden tekst ("hvad er det?", "hvordan bruger jeg den?", "den er gået i stykker", "den blinker E24") – så:

1. **Ser Jarvis på billedet** og finder ud af, hvad det er: mærke og model (kun hvis det kan læses), tekst og fejlkoder, og om noget ser ødelagt ud.
2. **Slår det op:** er du logget ind, søger den efter brugsanvisning eller reparationsvejledning til netop den ting og bruger kilderne i svaret.
3. **Svarer i en fast rækkefølge:** *Det er* → *Sådan bruger du den* eller *Hvad er der galt* → *Sådan fikser du det* (først hvad der skal slukkes, så værktøj, reservedele og trin) → *Stop og få en fagmand, hvis …*.

- Er den ikke sikker, siger den det og fortæller, hvilket billede der afgør det (fx typeskiltet).
- Fast el, gas, kloak og bærende dele: den følger de danske regler og giver ikke trin-for-trin-vejledning til arbejde, der kræver en autoriseret fagmand. Den fortæller i stedet, hvad du selv sikkert kan tjekke.
- Opfølgende spørgsmål ("hvor køber jeg delen?") ved stadig, hvad billedet viste.
- "Lav det som en guide" giver et færdigt dokument med dit billede som forside.
- Billeder til andet (salgsopstilling, plantegning, "læs teksten") går den almindelige vej som før.

Afprøvet i browser med en test-AI. Ikke afprøvet med den rigtige billed-AI eller på iPhone, så hvor god genkendelsen er, er ikke målt.

## Luftfoto og husets rigtige form (app v135)

- **Bygningsomrids fra kortet:** Ejendomsmappen henter husets og udhusenes præcise omrids (OpenStreetMap, i Danmark mest fra GeoDanmark). Huset er den bygning, adressen ligger i; garager, carporte og skure på grunden matches med BBR på areal.
- **Luftfoto af grunden** (80 × 80 m) med huset (1), udhuse (2, 3 …) og skel tegnet ovenpå. Ny route `GET /api/property/luftfoto?x=&y=` (UTM32).
- **AI-analyse af luftfotoet:** tagtype, hældning, rygningens retning og materiale, hvad hver bygning er, terrasse/pool/solceller/træer/indkørsel, fri have og hvilken side en tilbygning passer bedst på. Mangler omridset, tegner AI'en det – eller du trykker selv husets hjørner ind på billedet ("Tegn omrids").
- **Byg huset bruger den rigtige form:** omridset rettes op (retvinklet, drejet så den lange facade ligger vandret), vægge sættes på vægmidte, L-, T- og U-huse deles i bygningsdele med skillevæg og dør, eget tag pr. del i 3D, rum i hovedhuset og fløjene, vinduer på alle facader. Udhuse og skel vises i planen og i 3D, AI'ens tag og bedste tilbygningsside bruges automatisk.
- **3D-print af huset** har nu tag pr. bygningsdel og udhusene med.
- Rettet: ydervæggenes lag vendte forkert i indadgående hjørner på L-formede huse.

## Holo-rum, hologram og håndstyring (app v133)

- **Holo-rum (◈ i søgefeltet, eller skriv "holo-rum"):** Forsidens kort svæver i en 3D-ring. Træk for at dreje (med inerti og fang-ind), knib for at zoome, tryk for at hente et kort frem, tryk igen for at åbne det, **swipe op for at kaste det væk** (tages af forsiden med Fortryd). Piletaster og Delete virker også.
- **Tal eller skriv i rummet:** hold 🎙 og sig fx "vis fakturaer", "fjern vejret", "læg bitcoin på forsiden", "næste", "vis huset i 3D" eller "luk". Alt andet sendes til Jarvis i chatten.
- **Hologram af tegninger (◈ Hologram på Tegning, eller "vis huset i 3D"):** Bygningen som turkis lys-model med kanter, lysende vinduer/døre og en scanner-ring. Drej med fingeren, knib for at zoome. **Tidslinje (4D):** "Byg op" viser fundament → vægge → tag → vinduer og døre, eller vælg en fase. Mål, areal, vægge og åbninger i hjørnet. Uden tegning vises et eksempelhus.
- **✋ Hænder (i rummet og hologrammet):** styr med hånden foran kameraet – knib og flyt = drej, to hænder = zoom, hurtigt knib = vælg, åben hånd der svipper op = kast væk/luk. Kører på enheden (MediaPipe); billedet forlader aldrig telefonen/computeren. Første gang hentes ca. 8 MB.
- Nye moduler `holo-room.js`, `holo-cad.js`, `holo-hands.js`. 6 nye tests (ring, kommandoer, gestus, faser).

## Ejendomsmappe, tilbygning og 3D-print (app v132)

- **Ejendomsmappe under Bolig:** skriv en adresse → matrikel (matr.nr., ejerlav, BFE, grundareal og grundens omrids), BBR-bygninger (anvendelse, opført, arealer, etager, tag, ydervæg, varme, asbest-flag), lokalplan og byggeret (ledig m²), jordart og funderingsvurdering (GEUS), vejstøj (Miljøstyrelsen), jordforurening V1/V2 (Miljøportalen), handler på adressen, aktuel salgsopstilling, salg og annoncer i området (Boligsiden, uofficielt) – plus links til lokalplan-PDF, jordforureningsattest, BBR-meddelelse, tinglysning, energimærke, LER (kloak og ledninger), kommunens byggesagsarkiv (tegninger og kloaktegninger) og skråfotos. Røde flag og muligheder samles øverst. Ny route `GET /api/property/dossier?adresse=`.
- **Byg huset i Tegning** ud fra BBR: grundplan med rumprogram skaleret til boligarealet, tagtype og hældning fra tagmaterialet, ydervæg fra facadematerialet og isoleringstykkelser efter opførelsesår (BR61 → BR18).
- **Tilbygning (ny fane i Tegning):** vælg facade, bredde, dybde, placering og tag. Nye vægge tegnes røde, der laves gennembrydning med dør ind til huset, vinduer efter 10 %-reglen og eget tag i 3D. Tjek mod ledig byggeret, materialer og pris kun for tilbygningen.
- **Opførelse:** ni faser fra byggetilladelse til færdigmelding med materialer pr. fase, arbejdstimer, dage, timepris og antal håndværkere, total ekskl./inkl. moms, tjeklister der kan krydses af, CSV og print.
- **3D-print (ny side):** foto → relief eller lithophane, foto → silhuet (logo/tegning ekstruderes), foto → AI-model af genstanden (primitiver i mm), skabeloner (æske med låg, vinkelbeslag med skruehul, afstandsstykke, vægkrog, skilt) og huset fra Tegning i skala 1:N med bundplade. Binær STL, mål, volumen, gram, printtid og 3D-forhåndsvisning. Alle meshes testes for vandtæthed.

## Dokumenter: guides, opskrifter, bøger, tilbud, salgsopstillinger, oplæg og analyser (app v131)

Bed om det i chatten – "lav en guide til …", "en opskrift på …", "skriv en bog om …", "lav en salgsopstilling", "et tilbud til …", "en analyse af …" – og Jarvis laver et færdigt, opsat dokument i stedet for en lang chatbesked.

- **Rigtig opsætning pr. type:** opskrift med ingredienser, fremgangsmåde og tider; guide med trin; bog med forside, indholdsfortegnelse og kapitler (skrives ét kapitel ad gangen); tilbud med linjer, moms og total; salgsopstilling med nøgletal; oplæg side for side; analyse med fakta, tabeller og kilder.
- **Kort i chatten + preview:** dokumentet vises som et kort i svaret. Tryk for at åbne det i et lag oven på appen – lukkes med "Luk ✕", Esc eller et tryk udenfor.
- **Print / PDF:** knappen åbner printdialogen (A4-opsætning). På iPhone åbnes dokumentet som en side, hvor Del → Udskriv bruges.
- **Billeder:** vedhæfter du selv et billede, bruges det først, og du kan tilføje flere i preview'et. Ellers finder Jarvis gratis fotos på Wikimedia Commons med fotograf og licens under billedet. Jarvis tegner/genererer ikke nye billeder.
- **Mapper:** ny side "Dokumenter" i menuen med mapper, søgning og alle dokumenter.
- **Ret og lær:** skriv i preview'et, hvad der skal være anderledes. Med "Husk det til næste gang" gemmes rettelsen som læring og bruges, næste gang samme slags dokument laves. "Godt" gemmer opbygningen som forbillede.
- **Find en bedre måde:** beder du Jarvis finde en ny eller smartere måde at gøre noget på, finder den selv flere forskellige løsninger, lader en kritisk gennemgang vælge den bedste og laver en plan med afprøvning i det små, måling og plan B. Anbefalingen huskes, og når du fortæller, hvordan det gik, skrives erfaringen ind.
- **Ingen opfundne tal:** priser, adresser og fakta, du ikke har oplyst, står som "[udfyld: …]", og kildelisten indeholder kun kilder, der faktisk er hentet.

Ikke med endnu: læring på tværs af brugere (læringen gemmes pr. konto), og dokumenterne ligger på enheden – de følger ikke med til en anden enhed. Afprøvet i browser på mobil- og computerstørrelse med en test-AI; ikke afprøvet på en rigtig iPhone eller med den rigtige AI's svar.

## Holo – holografisk HUD-tema (app v127)

- **Nyt standardtema "Holo"** i stil med film-HUD'er: turkis glas med afskårne hjørner og lysende hjørnebeslag, svagt sekskantgitter og scanlinjer i baggrunden, monospace-tal med glød, kort nummereret "01 // I DAG", sekskantede ikoner, statuslinjen (JARVIS · Klar, agenter, online, ur) i toppen og kantede status-mærker. Slås til én gang; de andre temaer findes stadig under Indstillinger → Udseende. Scanlinjen står stille med "Rolig" bevægelse og "Reducer bevægelse".
- **Tryk på et korts titel eller ikon** åbner menuen (redigér, bredde, flyt, slet med Fortryd) – ingen grund til at ramme den lille ⋯.
- Telefon: status-mærker og statuslinje på én linje, man kan swipe i; "Tilføj kort/Tilpas" er flyttet til "+"-feltet og langt tryk.

## Overblik 4 – nyt, roligt design (app v127)

- **Søgefelt øverst:** "Spørg Jarvis – eller skriv fx 'læg vejret på forsiden'". Kort-bestillinger udføres direkte på forsiden; alt andet går til chatten. Mikrofon-knap ved siden af.
- **Ikon på hvert kort** (stregtegnet, følger temaet) i stedet for fold-pile; fold findes i ⋯-menuen og i redigering.
- **Roligere kort:** større runding, hårfine rammer, let lys kant, større titler og tal, mere luft. Firma-kortet uden kasser i kasserne; agenter som rene rækker; Hurtige handlinger med rigtige ikoner i stedet for emojis.
- **Toppen:** stor hilsen, knapper for det der haster, søgefeltet – småtekst (status, ur, agent-linjer) og de fire knapper er væk.
- Tomme faste kort (Samtaler, Seneste kørsler, Server-opgaver uden login) skjules, til der er noget i dem.

## Overblik 3.0 – redigér direkte på kortene, og kort fra chatten virker (app v127)

- **Rettet: "lav et kort / læg … på forsiden" i chatten gjorde ingenting.** Ordene tilføj, læg, sæt, kort, widget, dashboard og forside manglede i listen, der giver AI'en værktøjerne, og AI'en blev bedt om at lave en *side* når man sagde "dashboard". Nu genkender Jarvis selv bestillingen ("læg vejret i Aarhus på forsiden", "lav et kort med mine fakturaer", "kan du sætte bitcoin på min forside?", "fjern elpris fra forsiden") og udfører den med det samme uden AI – med Vis/Fortryd. Det AI'en selv laver, kræver ikke længere et tryk på Udfør.
- **⋯ på hvert kort:** redigér, bredde (S/M/L), flyt øverst/op/ned, opdatér, fold, træk og slip, slet/tag af – uden at gå i redigering. Slet sker med det samme med **Fortryd** i stedet for "er du sikker?".
- **Hold fingeren på et kort** (½ sekund) → redigering med træk og slip, som på iPhone; kortene vipper let, og en stor **✓ Færdig** står nederst.
- **"+ Tilføj kort"** sidst i gitteret. Nye kort lægges øverst.
- **Nye korttyper (34 i alt):** *Mål* (fremdrift og prognose, fx 60.000 kr. i omsætning denne måned, løste opgaver, nye kunder, vagter), *Hurtige handlinger*, *Mine sider*, *Hjemmeside-status* (oppe/nede + svartid).
- Analyse af de bedste dashboards (Apple, Home Assistant, Notion, Linear, Stripe) ligger som dokument. 4 nye tests.

## Overblik 2.0 – professionel forside med grafer og mail (app v125)

- **Kompakt top på telefonen:** Hilsen og en lille kerne ved siden af i stedet for en kugle, der fyldte hele skærmen. Det der haster, vises som farvede knapper ("1 overskredet", "3 ubetalte"), der åbner den rigtige side.
- **Nøgletal øverst** med små grafer: omsætning denne måned (med ændring i forhold til sidste måned), udestående (og hvor mange er over betalingsfristen), åbne opgaver (løste pr. dag de sidste 14 dage) og ulæst mail – eller ugens vagter, hvis mail ikke er forbundet. 2×2 på telefon, 4 på række på computer.
- **Nye kort:** *Indbakke* (afsender med initialer, emne, uddrag, tid, ulæst-prik), *Omsætning* (graf over 6 måneder, faktureret og betalt, med akser) og *Fakturaer* (donut betalt/sendt/kladde + de ubetalte med dage over frist). De lægges lige efter "I dag" én gang; flyt dem som alle andre kort.
- Graferne tegnes i deres rigtige bredde, så tekst og streger har samme størrelse på telefon og computer.
- Agentkortet viser kun de agenter, der har arbejdet (med træfsikkerhed), og resten på én linje. Tomme kort er lave.
- Ny fil `lite/dash-pro.js`. 5 nye tests.

## Kort 4.0 – Mine nyheder (app v125)

- **Mine nyheder (nyt kort):** Nyheder kun til dig. Jarvis finder selv emnerne ud fra din profil, dit firma og det den husker om dig (fx Success Cleaning, rengøringsbranchen, erhvervsrengøring, BR18, byggebranchen, kunstig intelligens). Nyheder fra danske medier de sidste 7 dage. En artikel der rammer flere af dine emner, kommer øverst; dubletter fjernes.
- Filtrér med ét tryk pr. emne (med antal), **✨ Opsummér for mig**: Jarvis læser overskrifterne og siger, hvad de betyder for dig og dit firma.
- **Dine egne emner:** Tilføj fx "tagrenovering" eller "Aarhus Kommune", eller tryk på Jarvis' forslag. Uden emner vælger Jarvis selv.
- "Nyheder" i søgefeltet giver Mine nyheder; "nyheder om rengøring og byggeri" giver et kort med netop de emner; "nyt om elbiler" giver ét emne. "Nyt om et emne" kræver ikke længere login.
- **Ny nyhedstjeneste `api/news.js`** (Vercel edge): henter Google News RSS på dansk med Bing News som reserve, kun fra Jarvis' egne adresser, rate limiting, 15 min. cache. Uden den falder appen tilbage til serverens websøgning.
- 5 nye tests (3 app, 2 API).

## Kort 3.0 – Jarvis finder selv

- **Ét felt til det hele:** Skriv hvad du vil se i almindeligt dansk ("vejret i Aarhus", "strøm i Jylland", "euro og dollar", "dage til jul", "klokken i New York", "nyt om robotstøvsugere", "ReneGardos/jarvis commits", "hvilke kunder skylder penge?"). Jarvis viser det bedste bud med det samme, og Enter lægger det på. Forstår den det ikke, designer AI'en kortet.
- **Ét tryk:** Tryk på et kort i galleriet eller et forslag, så finder Jarvis selv det manglende: hvor du er (din placering, et husket sted eller firmaadressen), elområde (DK1/DK2), dit senest aktive GitHub-repo og en titel ("Vejr · Odense C"). "Tilpas først" findes stadig.
- **✨ Byg min forside:** Jarvis vælger og udfylder op til 6 kort til dig. Vises også som velkomst på en tom forside.
- **Forslag med levende tal:** "3° og let regn i Odense C", "0,77 kr./kWh lige nu", "Bygger grønt · 1 åbne", "Juleaften om 18 dage".
- **Fortryd og Tilpas** lige efter et kort er lagt på. Forsiden ruller hen til det nye kort.
- **Fejl med en løsning:** "Prøv igen", "Ret kortet" eller "Log ind" direkte på kortet.
- 2 nye tests.

## Kort 2.0 – kortene er nemmere at sætte op

- **Forslag mens du skriver:** Skriv "Aar" i vejr- eller luftkortet, og Jarvis foreslår Aarhus, Aars m.fl. med region (danske byer først). Piletaster og Enter virker. Skriver du en by uden at vælge, bruges første forslag.
- **📍 Her:** Brug din placering med ét tryk (bynavn fra Danmarks Adressers Web API). Elpris-kortet finder selv dit område (DK1/DK2) ud fra placeringen. Jarvis husker stedet til næste kort.
- **Hurtigvalg overalt:** de store byer, dine GitHub-repos, tidszoner med danske bynavne ("Tokyo", "Nuuk"), de næste helligdage og "om 1 uge" til nedtælling, emner til nyhedskortet, spørgsmål til Jarvis-analysen og færdige eksempler til "Data fra en adresse".
- **Levende forhåndsvisning:** Kortet vises med rigtige data, mens du sætter det op, både når du opretter og redigerer. Titlen følger stedet ("Vejr · Aarhus").
- **Forslag til dig** øverst i galleriet ud fra dine data (fakturaer, vagter, opgaver, agenter, mail). Kort du allerede har, foreslås ikke igen.
- Kalender til datoer, valg som knapper i stedet for afkrydsningsfelter, og galleriets søgning skjules mens du sætter et kort op. 3 nye tests.
## 6.0 – JARVIS Intelligence Engine (app v129, server-migration 0014)

- **Intelligence Center** (Mere → Web & kode): én søgning på tværs af web, Wikipedia/Wikidata, arkiver (Wayback, Internet Archive, Common Crawl), forskning (OpenAlex, Crossref, Semantic Scholar, arXiv, PubMed, Europe PMC, DOAJ, CORE, Zenodo), OSINT (GDELT, NVD, CISA, MITRE ATT&CK, OpenStreetMap, CVR, data.gov, data.europa.eu, RSS), GitHub og – kun når du vælger det – Ahmias indeks over onion-tjenester.
- **Jarvis vælger selv kilderne** ud fra spørgsmålet, søger parallelt, fjerner dubletter og viser live, hvilke kilder der svarer.
- **Fire dybder** (hurtig, standard, dyb, avanceret) med lofter for tid, kilder og kald. Dyb deler spørgsmålet op; avanceret følger også artiklernes referencer.
- **Kildekontrol:** hver kilde får URL, udgivelses- og hentedato, kategori, status (primær, bekræftet, enkelt, ubekræftet) og tillid. Rapporten adskiller fakta, antagelser og spekulation, og hver påstand tjekkes mod kilderne.
- **Vidensbase og vidensgraf:** rapporter og kilder gemmes (dubletter opdateres), kan søges i senere og eksporteres (Markdown/JSON). Grafen skelner bekræftede relationer fra udledte. Du bestemmer opbevaringstiden.
- **GitHub-analyse:** opbygning, afhængigheder, licens og forslag til brug i Jarvis – uden at køre kode.
- **Chatten:** "undersøg …" bruger værktøjet `intel_research`.
- Se [docs/INTELLIGENCE.md](docs/INTELLIGENCE.md). Tests: 13 nye server-tests, 3 nye API-tests (Postgres), 5 nye app-tests.

## Chatten løber ikke tør så hurtigt (app v126)

Målt: hver besked, selv "Hej", sendte ca. 2.700 tokens instrukser og bad om plads til 4.096 tokens svar. Den gratis AI tillader 8.000 tokens i minuttet pr. model, så der var reelt plads til én besked i minuttet.

- **Småsnak** ("hej", "tak", "kan du høre mig?") sender ikke længere værktøjskassen med og beder om et lille svar: ca. 6.800 → 1.350 tokens.
- **Almindelige spørgsmål** uden handlinger sender ikke beskrivelsen af appens handlinger: ca. 6.800 → 3.000 tokens. Handlingerne kommer med, så snart du beder om noget (opret, find, vis, send …), eller I er midt i en handling.
- **Svar-budget efter opgave:** 500 til småsnak, 700 i tale, 1.600 til spørgsmål, 4.096 kun til skriveopgaver, filer og "tænk grundigt". Bliver et svar tomt, fordi budgettet var for lille, prøves én gang med mere plads. Afkortede svar har stadig "Fortsæt".
- **Historik:** de seneste to beskeder sendes fuldt ud, ældre forkortes, og der er et samlet loft (`lite/budget.js`).
- Tests: 298 app-tests (4 nye).
## 4.20 – Alle funktioner i chattens +-menu (app v125)

- **+ i chatten** viser nu alt, Jarvis kan – ikke kun byggeri: Mail og beskeder, Planlægning, Firma og økonomi, Forretning og marked, Byggeri, Rengøring, Web/apps/kode og Agenter og Jarvis (ca. 55 funktioner).
- **Søg** i funktionerne (fx "faktura"), og hop mellem kategorierne.
- Funktioner, der mangler oplysninger, skriver **starten på beskeden** (fx "Lav en faktura til "), så du bare skriver resten. Andre sendes med det samme (fx "Tjek min mail") eller åbner beregneren/siden.
- Brugere ser kun de funktioner, de har adgang til.

## 4.19 – Agenter: seks faner som i de store agent-apps (app v124)

Efter at have set på, hvad ChatGPT og Manus tilbyder (research, browser/computer, kode og faste opgaver), har Agenter nu seks faner:

- **Virksomhed** og **Assistent** som før.
- **Research:** en agent, der søger flere steder, læser kilderne og svarer som en kort rapport med konklusion, fund og links.
- **Kode:** en kode-agent til scripts, formler, fejl og små hjemmesider. Genveje til Studio og Udvikling.
- **Computer:** en agent, der åbner hjemmesider, læser og klikker for dig. Du kan også vælge din Mac. Den indtaster aldrig adgangskoder eller kort, og køb venter på dit ja.
- **Automatik:** opgaver, der kører af sig selv. Skriv hvad der skal ske, vælg hvem, hvor tit og klokkeslæt. Tre færdige forslag (Morgenoverblik, Rykkere om mandagen, Ugens tal). Hver opgave kan slås til og fra, køres nu eller slettes, og du kan se det seneste resultat.
- Hver fane har sine egne samtaler og sin egen historik. På telefonen ruller fanerne vandret.

## CAD 2.2 – møbler med træk-og-slip, rigtige facader, materialer og pris, gå rundt i 3D (app v123)

- **Møbler og inventar:** nyt værktøj "Møbler" med 20 elementer (senge, sofa, køkken, ø, toilet, bruser, badekar, vaskemaskine, garderobe, skrivebord, trappe …). Træk dem ind fra listen eller tryk og placér; træk for at flytte, R eller "Drej 90°" for at dreje, ret bredde/dybde, Delete sletter. "Møblér automatisk" møblerer alle rum ud fra deres navne. Møblerne kommer med på tegningsarket og i 3D.
- **Facader som på et projekt:** murværk med skifter (eller træ/puds efter konstruktionen), sokkel, terræn, vinduer med karm, rammer, glas og sålbænk, døre, tag med tagsten, udhæng, tagrende og nedløb, koter og mål. Hent som SVG eller print.
- **Materialer og pris:** mængder ud fra tegningen og konstruktionen (mursten, isolering, gips, tagsten, lægter, spær, beton, vinduer, døre …) med spild, vejledende priser du selv kan rette, total ekskl./inkl. moms og CSV.
- **Gå rundt i 3D:** "Gå ind" sætter kameraet i øjenhøjde i et rum; træk for at se dig om, pilene/hjulet/knib for at gå.
- Rettet: Tegning-siden kunne blive bredere end skærmen på mobil.
- Tests: 4 nye (møbler, automatisk møblering, facader for alle tagtyper, materialeudtræk).

## 4.18 – Agenter på telefonen: gennemgået skærm for skærm (app v122)

Alle 18 agent-skærme er set igennem i telefonstørrelse og rettet:

- **Firmalinjen** viser nu hele navnet og det vigtigste lige nu, fx "1 venter på dit ja" eller "2 agenter arbejder". Ét tryk åbner overblikket, hvor du også skifter virksomhed. Før blev navnet klippet af ("Success Cleaning …").
- **Skrivefeltet står altid helt nede ved menuen**, også når samtalen er kort. Før svævede det midt på skærmen, mens agenten arbejdede.
- **Når tastaturet er åbent**, ligger skrivefeltet lige over tastaturet uden et tomt felt under sig.
- **Forslagene er kortere og klarere:** "1 faktura er over forfald · 5.000 kr" med kunden nedenunder i stedet for én lang linje med parenteser.
- **Kopiér og Prøv igen** er rigtige knapper, der er til at ramme med en finger.
- **Dine agenter:** mærkerne "Assisteret/Autonom" blev klippet over i kanten, og teksten løb ud. Rettet. Næste tjek-ind står med agentens navn i stedet for en emoji.
- Agentens plan vises kun, mens den arbejder. Bagefter står der kun de trin, den faktisk udførte.
## CAD 2.1 – tegningsark, snit på langs og tværs, 3D med lag (app v118)

- **Plantegning som et rigtigt tegningsark (1:100):** rum findes automatisk ud fra væggene og får navn og areal (også når du flytter en væg), tre målkæder på hver facade (åbninger, indervægge, ydermål), snitlinjer A og B, nordpil, målestok og titelfelt. Print i A3 eller hent som SVG i ægte 1:100. Rumliste som CSV.
- **I tegnefladen:** rumarealer, målkæder og snitlinjer vises live; knapperne RUM og MÅL slår dem til og fra.
- **Snit A-A (på tværs) og B-B (på langs):** vælg snit og træk i placeringen. På langs skæres spærene over (c/c 900), gavlene går op under taget, og valmtage falder mod enderne. Koter (terræn, gulv, rem, kip) og rumhøjde på alle snit.
- **3D:** ydervæggene bygges lag for lag (tegl, isolering, bagmur), så du ser isoleringen, når du skærer. Nyt "Snit A" skærer huset lodret langs snitlinjen. Taget har tykkelse med underside og sternbræt, sokkel, gulve pr. rum (træ/fliser), vinduer med karm, glas og sålbænk, døre med karm. Gem 3D som billede (PNG).
- Tests: 4 nye (rum, målkæder der summer til ydermålet, tegningsark, snit på langs inkl. valm).

## CAD 2.0 – isolering, tag, rigtig tegneflade og bedre 3D (app v115)

- **Konstruktioner med isolering:** ydervæg (hulmur, let træskelet, letbeton), tag (koldt loft, isoleret tag, fladt tag), terrændæk og indervæg med alle lag. Vælg opbygning og træk i isoleringstykkelsen – U-værdien regnes med det samme (DS/EN ISO 6946, forenklet) og holdes op mod BR18's mindstekrav. Ydervæggenes tykkelse i planen følger opbygningen.
- **Detaljesnit:** fundament med kantisolering, terrændæk, vægge med lag og isoleringssignatur, loft, spær, lægter, undertag, tagsten, udhæng og sternbræt – med henvisninger, isoleringstykkelser, højder og U-værdier. Hent som SVG/DXF eller print i A3.
- **Tegn selv som i AutoCAD:** værktøjslinje, kommandolinje (`4500`, `4,5`, `@3000,0`, `@4000<90`, `R`, `C` for luk, `F 300` flyt, `L 4200` længde), objektsnap (ende, midte, nærmeste), ORTHO, rektangel, kopiér, fuld skærm.
- **Ret tegningerne med træk:** vælg en væg og træk i grebene – midtgrebet flytter væggen, endegrebene strækker den, og forbundne vægge følger med, så planen forbliver lukket og retvinklet. Træk døre og vinduer langs væggen, og flyt rumtekster.
- **Mobil:** knib for at zoome, to fingre panorerer, store trykflader, fuld skærm.
- **3D:** tegl/træ/puds efter konstruktionen, glas i vinduerne, gavle, skygger, kanter, terræn; drej/zoom/panorér med fingrene, faste visninger (3D, top, syd, øst), skjul taget og en vandret snit-skive.
- **Tegning-siden** er samlet i faner (Plan, 3D, Snit, Konstruktion, Facader, Rum, Eksport) i stedet for én lang side.
- Tests: 6 nye (opbygning og U-værdier, lag i plan, snit for alle tagtyper, stræk og kommandolinje). Browsertest på mobil og computer uden fejl.

## Tale 7.1 – rarere stemme og en rigtig samtale (app v114)

- **Rarere at høre på:** stemmen taler roligere og mere jævnt (nyt standard-tempo "Rolig"), har ens lydstyrke, blød start og slut uden klik og en lille pause mellem sætningerne. Tempoet kan vælges under "Indstillinger og test": Rolig, Normal eller Hurtig.
- **Siger tingene rigtigt:** forkortelser, enheder og tegn skrives ud, før de siges ("kl. 8.30" → "klokken 8 30", "2.500 kr." → "2500 kroner", "ca.", "fx", "m²", "%", "ApS").
- **En rigtig samtale:** Jarvis svarer i 1-3 sætninger, bygger videre på det, I lige har talt om, og slutter som regel med ét kort opfølgende spørgsmål eller et forslag til næste skridt. Mangler den noget, spørger den om netop det. Lød det, du sagde, mærkeligt, siger den, hvad den forstod, og spørger, om det er rigtigt.
- **Farvel:** siger du "tak, det var det", "farvel" eller "tak for nu", siger Jarvis pænt farvel og afslutter samtalen.
- Tests: 258 app-tests (3 nye).

## 4.17 – Agenter: nyt design til telefon og computer (app v113)

- **Computer:** Samtalen står i en læsbar kolonne i midten i stedet for at være strakt ud over hele skærmen. Til højre er der et fast overblik: virksomheden, nøgletal, det der venter på dit ja, hvad der er i gang, og dine agenter med status. Under Assistent viser panelet dine samtaler.
- **Telefon:** Mindre fyld øverst. Én linje med virksomheden og et mærke, der viser "1 venter" eller "2 arbejder". Tryk på mærket for hele overblikket.
- **Ingen emojis.** Agenterne har streg-ikoner på farvede fliser, hvor farven følger afdelingen. Virksomheder og idéer har et mærke med forbogstaver.
- **Svarene ser ordentlige ud:** tabeller med rammer og tal på linje, tydelige overskrifter og lister.
- **Skrivefeltet** ligger på en sløret flade, så teksten ikke skinner igennem bag det eller bag menuen. Send-knappen lyser først op, når du har skrevet noget.
- Forslagene er rækker med ikon og pil (to kolonner på computer).
- Menupunktet hedder nu **Agenter** (før "Agent-HQ"). Tal-knappen dækker ikke længere skrivefeltet på computer.
- Rettet: godkendelser viste agentens tekniske navn ("operations") – nu "Driftsleder".
## 5.2.1 – Forbind GitHub med ét tryk fra appen (app v111)

- Udvikling viser nu **Forbind GitHub** i stedet for en vejledning om tokens. Jarvis opretter sin egen GitHub-app (GitHubs manifest-flow): du trykker på knappen og godkender to gange på GitHub ("Create GitHub App" og "Install" på `ReneGardos/jarvis`). Så kan Jarvis gemme ændringer i sin egen kode.
- Serveren gemmer appens nøgle krypteret og laver selv adgangsnøgler, der kun gælder 1 time. Appen har adgang til kode, pull requests, kommentarer og testresultater, men **ikke** til workflows eller indstillinger. Et personligt token virker stadig som reserve.
- `GET/POST /api/github/{start,status,disconnect}` (kun ejeren). GitHubs tilbagekald `/api/github/created` (engangskode, udløber efter 1 time) og `/api/github/installed` (installationen tjekkes mod appens egen nøgle).
- Tests: 5 nye servertests (manifest, JWT, hele flowet, genbrug af engangskode, fremmed installation, udløb). Browsertesten af Udvikling dækker nu Forbind GitHub, og Send er spærret, indtil GitHub er forbundet.

## Tale 7.0 – opkalds-tilstand som ChatGPT's stemmesamtale (app v111)

- **Mikrofonen holdes åben under hele samtalen**, og Jarvis' svar spilles som lyd imens, på samme måde som stemmesamtaler i browseren normalt virker. Før blev mikrofonen lukket og åbnet for hvert svar, og iPhone nåede ikke at skifte lyd-tilstand, så svaret "blev afspillet" uden at kunne høres. Kan slås fra under "Indstillinger og test" (Opkalds-tilstand).
- **Første svar var altid stumt:** Jarvis' egen stemme ligger på enheden, men skal læses ind ved hver opstart (ca. 3 sekunder). Den blev først læst ind ved det første svar, som derfor faldt tilbage til iPhones egen oplæsning, der ikke virker i hjemmeskærms-appen. Nu læses stemmen ind, så snart du trykker på mikrofonen, og Jarvis venter på den i stedet for at bruge den døde reserve.
- **Jarvis taler, mens svaret skrives**, også med sin egen stemme: første sætning siges, så snart den er klar.
- **Talegenkendelsen finder ikke længere på ord:** meget korte eller meget svage optagelser sendes ikke. Svar, der kun gentager ordlisten (det gør Whisper ved stilhed), smides væk.
- Tests: 256 app-tests. Browsertest med efterlignet tale-motor og fejl-forløb.

## 4.16 – Agenterne virker nu, prøvet mod den rigtige AI (app v110)

Fundet ved at læse, hvad der skete med Renés egne opgaver på serveren, og rettet indtil en selvtest på den rigtige server gik igennem:

- **Agenten gik i stå, når den ville bruge et værktøj.** AI-tjenesten afviste svaret ("Tool choice is none, but model called a tool"). Nu får modellen værktøjerne på den måde, den selv forventer, og agentens trin kører.
- **Websøgning gav aldrig noget.** Den søgetjeneste, agenterne brugte, har kontoen ikke adgang til. Nu bruges den søgning, der følger med den model, kontoen allerede bruger. Selvtesten fandt Danmarks indbyggertal med kilde fra dst.dk.
- **Opgaver blev afbrudt efter 45 sekunder.** En enkelt søgning tager 10–15 sekunder, så der var kun tid til to–tre trin. Nu har en opgave ca. 3½ minut.
- **Fejl står på almindeligt dansk** i stedet for tekniske fejlkoder.
- **Selvtest:** serveren kan prøve en agent med værktøjer, websøgning og en firma-agent med hele sin værktøjskasse mod de rigtige tjenester. Den læser kun og gemmer ingen brugerdata.

## Tale 6.1 – Jarvis' egen stemme kan høres i samtalen (app v109)

- Rapporten fra iPhonen viste, at Jarvis' egen stemme virker (en sætning laves på ca. 0,7 sekund og afspilles), men at der i en samtale ikke kom lyd ud: lige efter mikrofonen er lukket, spiller iPhone stadig i "opkalds-tilstand". Nu sættes lyden til ren afspilning, når mikrofonen er lukket, og tilbage til automatisk, før mikrofonen åbnes igen. Der ventes et kvart sekund, så lyd-vejen når at skifte.
- Talegenkendelsen sender nu kvalitetstal med i fejlrapporten (varighed, antal ord, hvor sikker den var, og hvor meget der blev sorteret fra), stadig uden selve teksten. Kræver ny `api/stt.js` på `jarvis-ai`.

## Tale 6.0 – Jarvis' egen stemme på enheden (app v106)

- **Egen stemme uden nøgle og uden tjeneste:** Jarvis kan nu selv lave sin stemme på enheden med en åben dansk stemmemodel (Piper "talesyntese", `lite/tts-worker.js`). Første gang hentes modellen (ca. 63 MB) og tale-motoren. Derefter ligger de på enheden. Ingen kvote, ingen betaling, og den afspilles som almindelig lyd (også på lydløs).
- Den er nu standard. Mens den hentes første gang, bruger Jarvis enhedens stemme og siger det på skærmen.
- **Én stemmevælger** på tale-siden og under Mere → Indstillinger: Jarvis' egen stemme, Googles stemmer (kræver betalt Gemini-nøgle) og enhedens egne. "Hør stemmen" viser fremdrift under hentning og siger bagefter, hvilken stemme du hørte.
- Fejl og tider for den lokale stemme kommer med i den tekniske fejlrapport.
- Ikke afprøvet med den rigtige model fra byggemiljøet (ingen adgang til CDN/Hugging Face derfra). Afprøvet med en efterlignet tale-motor og med fejl-forløbet.
## 4.15 – Agenter: Virksomhed og Assistent, og agenterne virker nu (app v105)

- **Agenterne gjorde ikke noget.** Den eneste opgave, serveren havde kørt, fik et tomt svar og derefter fejlen "400 Bad Request". Årsagen: den gratis model (gpt-oss-120b) tænker, før den svarer. Den brugte hele pladsen på at tænke, så der ikke var noget svar tilbage. Det tomme svar blev så sendt tilbage til Groq, som afviste det.
  - Nu får tænkningen plads og et fast niveau.
  - Får agenten alligevel et tomt svar, prøver den igen automatisk.
  - Tomme beskeder bliver aldrig sendt.
  - Fejl viser udbyderens egen forklaring.
- **Agenter har to dele:**
  - **Virksomhed** (det første, du ser): øverst vælger du virksomhed eller idé. Kortet viser branche, kunder og fakturaer over forfald. Du skriver direkte til direktøren, der fordeler arbejdet. Hver virksomhed og idé har sine egne samtaler. Under kortet ser du kun det vigtige: "venter på dig", "arbejder" og dine agenter. Hver af dem åbner et ark.
  - **Ny virksomhed** og **ny idé** opretter du direkte her. Til en idé researcher agenterne markedet, regner økonomien og laver en plan.
  - **Assistent:** én agent til alt andet.
- **Knappen Agenter åbner altid det nye**, også fra menuen og sidemenuen. Ejer genkendes nu også ud fra din serverkonto, så du ikke afvises, hvis en anden lokal profil er valgt. Den gamle side ligger under ⚙ → Avanceret.
- Opgaver fra chatten springer kvalitetskontrol-runden over. Den gav før "Kontrol fejlede" uden noget svar.

## Tale 5.3 – samme stemme overalt, også på computeren (app v101)

- **Rettet:** "Læs op" i chatten og stemmevalget under Mere → Indstillinger brugte stadig enhedens egen robotstemme. Nu bruger hele appen Jarvis' naturlige stemme fra serveren (`sayAloud`).
- **Stemmevalget i Indstillinger** viser nu de naturlige stemmer øverst og enhedens egne (robotagtige) nedenunder. Når du vælger en, afspilles en prøve, og der står, om det var den naturlige stemme eller hvorfor den ikke kunne hentes.
- Kan den naturlige stemme ikke hentes, siger appen det nu tydeligt (besked på skærmen) i stedet for stille at skifte til robotstemmen.
- Stop-knappen stopper også serverens stemme.
- Server: `GET /api/tts` er en selvtest, der kun svarer med status (ingen lyd, ingen nøgle, højst 4 gange i timen).
## 4.14 – Agenter: Chat og Firma hver for sig (app v102)

- **Agenter er delt i to:** **Chat** og **Firma**. Du skifter øverst, og appen husker dit valg.
- **Chat:** Skriv med en agent, ligesom du skriver med Claude. Agenten søger på nettet, læser mails, kalender og dokumenter, spørger firmaets agenter og skriver udkast. Mens den arbejder, ser du planen og hvert trin. Når den er færdig, foldes trinene sammen til "Arbejdede i 4 trin", og svaret står tydeligt med tabeller og overskrifter.
  - Agenten husker samtalen, så du kan svare: "send den til nr. 2".
  - Stop-knap, mens den arbejder. Skriver du imens, retter du kursen.
  - Godkend og Afvis direkte i svaret. Kopiér og Prøv igen under hvert svar.
  - Vælg agent: **Auto** (vælger selv), Jarvis-agent, Research, Kode, Browser, Din Mac, Dokumenter, Planlægning, Økonomi, Marketing, Forretning – eller en af firmaets agenter.
  - Tidligere samtaler (I dag / I går / Tidligere) og Ny samtale øverst til højre. Samtalerne gemmes på enheden.
- **Ny server-agent "Jarvis-agent"** til chatten. Den har den bredeste værktøjskasse: nettet, browser, hukommelse, dokumenter, mail, kalender, opgaver, firmaets tal, regninger, e-Boks, SMS og kollegerne. Den har op til 12 trin. Alt der sendes, købes eller slettes følger stadig dine regler for godkendelse.
- **Firma:** virksomhedens agenter med Opgaver · Team · Tavle som i 4.13.
## 5.1.1 – Sidemenuen kan skjules, og du kan tale med Jarvis fra kernen overalt (app v101)

- **Ét Agent-HQ i sidemenuen:** "Agenter" og "Agent-HQ" var to punkter til samme side. Nu er der kun Agent-HQ.
- **Skjul sidemenuen** på computer med « øverst i menuen. » i toppen viser den igen, og appen husker dit valg.
- **Jarvis-kernen** i toppen og i sidemenuen er nu den nye partikel-kerne (ikke den gamle kugle), og den reagerer, når Jarvis lytter og taler.
  - **Computer:** tryk på kernen, så taler du med Jarvis, uanset hvilken side du er på.
  - **Telefon:** tryk på kernen eller "Jarvis" i toppen, så kommer du hjem.
- **"Tal"-knap nederst til højre på computer**, så du altid kan trykke og snakke. Den er skjult på tale-siden og når en side er åben i Studio, og på chatsiden ligger den over skrivefeltet.
- Ny browsertest `cores_ui.py` (computer og telefon) og ny app-test.

## 5.2 – Selvudvikling: Jarvis ændrer sin egen kode, med chat, træk-og-slip og preview (app v112)

- **Udviklingsvinduet** (Mere → System → Udvikling, eller sig "ændr dig selv …" i chatten): chat med Jarvis om ændringer i Jarvis selv. På computer/iPad står chat og preview side om side; på telefonen som faner (Chat · Preview · Ændringer).
- **Sådan arbejder Jarvis, som Claude gør:** den ser hele filtræet, planlægger og vælger de filer den skal læse, laver præcise søg/erstat-rettelser (eller nye filer), og retter sig selv, hvis en rettelse ikke passer i koden. Python og JSON syntakstjekkes før commit. Cache-versionen i `sw.js` hæves automatisk, og nye filer kommer med i appen. Med en Claude-nøgle bruges Claude Sonnet til koden, ellers den stærkeste Groq-model.
- **Sikkert:** hver session er en gren `jarvis/selv-…` med en pull request. main røres aldrig, før du trykker **Udgiv**, og Udgiv er låst, til alle tests i CI er grønne. Fejler en test, læser **Ret fejlene** testens fejl og log og retter koden. Ændringer i sikkerhedsfiler (login, nøgler, roller, migrationer, workflows og selvudviklingen selv) kræver et ekstra ja. `.github/workflows` kan Jarvis slet ikke skrive i.
- **Funktioner fra GitHub:** indsæt eller træk et github.com-link ind. Jarvis læser projektet og bygger de relevante dele ind, men kun ved en tilladende licens (MIT, Apache-2.0, BSD …). GPL eller manglende licens afvises med en forklaring. Kilden skrives i `THIRD_PARTY_NOTICES.md`.
- **Træk og slip:** filer, billeder (lægges i `lite/assets/uploads/`) og links ind i chatten. **Peg**: tryk på et element i preview'et, så får Jarvis dets placering, tekst og HTML (på computer kan det også trækkes over i chatten). **Flyt**: træk et element til en ny plads i preview'et; Jarvis laver flytningen i koden.
- **Preview af grenen:** service workeren henter grenens filer fra commit'en (`__preview__/…`), så du ser ændringen før udgivelse, i mobil-, iPad- eller fuld størrelse. Preview'et kører med sin egen kopi af dine data og kan kun læse fra serveren (intet sendes, oprettes eller slettes), og der er ingen synk og ingen påmindelser.
- Sessionen huskes i GitHub (pull request og kommentarer), så du kan fortsætte på en anden enhed. Fortryd sidste, Hent nyeste fra main og Luk session.
- GitHub-nøglen skal have **Contents** og **Pull requests** (læs/skriv) og **Actions** (læs) til Jarvis-repoet.
- Tests: 15 nye server-tests (rettelser, licenser, links, hele flowet gren → PR → CI-fejl → ret → udgiv mod et simuleret GitHub, spørgsmål, oprydning, sikkerhedsfiler, binære filer), API-adgang kun for ejeren, 5 nye app-tests og to nye browsertests: udviklingsvinduet (Peg, Flyt, vedhæft, test-status, udgiv på mobil og computer) og preview med en rigtig service worker (66 filer fra grenen, egen datakopi, spærrede server-handlinger).

## Tale 5.2 – naturlig stemme, også på lydløs (app v97)

- **Jarvis' stemme kommer nu fra serveren** (`api/tts.js`, Gemini tekst-til-tale på dansk) og afspilles som almindelig lyd. Det lyder ikke som telefonens robotstemme, og det spiller også, når lydløs-knappen er slået til.
- **Vælg stemme** under "Indstillinger og test" på tale-siden: tre mandlige og tre kvindelige, eller telefonens egen stemme. "Hør stemmen" afspiller en prøve.
- **Reserve:** kan stemmen ikke hentes (fx hvis den gratis kvote er brugt), bruger Jarvis telefonens egen stemme og prøver serveren igen senere (10 min efter kvote-fejl, ellers 2 min).
- Med serverens stemme læses hele svaret i ét stykke. Dagens overblik læses også i ét stykke.
- AI-fejl i en samtale ("AI-udbyderen svarede med en fejl") prøves nu én gang til, før Jarvis giver op.
- `api/tts.js` skal udgives på `jarvis-ai` med hånden. Tests: 242 app-tests, 29 server-tests (3 nye for stemmen). Browsertest: serverens stemme bruges, og ved kvote-fejl tager telefonens stemme over.

## 4.13 – Agenter som en rigtig agent-app på telefonen (app v96)

- **Opgaver som tråde.** Hver opgave har agentens ikon og viser live, hvad den laver lige nu, fx "Hentede tal fra Firma…". En lysende streg i bunden viser, at den arbejder. Rækkefølgen er: I gang, Venter på dig, Forslag og Tidligere.
- **Opgaven i fuld skærm** som en samtale. Din opgave står øverst. Derunder kommer agentens plan som en tjekliste, der bliver krydset af, og hvert trin på en tidslinje. Til sidst kommer resultatet. Du kan godkende direkte i tråden.
- Nederst kan du **rette kursen**, mens agenten arbejder, eller **følge op**, når den er færdig. Det sidste starter en ny opgave, der kender den forrige.
- **Skrivefelt i bunden** som i ChatGPT og Claude. I hvile er det én linje. Trykker du i det, kommer forslag frem og en "Til"-vælger, så du kan sende til direktøren eller direkte til en agent.
- Tre faner: **Opgaver · Team · Tavle**. "Venter på dit ja" ligger øverst under Opgaver, og mærket ved overskriften fører derhen. Under Team kan du se rytmen: grafen og næste tjek-ind.
- **Responsivt:** Toplinjen gjorde siden bredere end skærmen på smalle telefoner, så knappen til højre blev skåret af. Det er rettet i hele appen. Forslagene ligger i en vandret karrusel, der ikke flyder ud. Testet ved 360, 390, 412 og 1280 px.
- Værktøjsnavne uden dansk tekst vises ikke længere rå, fx "mail_draft" → "Skrev udkast til mail".

## Tale 5.1 – virker overalt i appen, lytter med det samme og kan finde ting frem (app v95)

- **Første rigtige fejlrapport fra iPhonen (iOS 18.7, hjemmeskærms-app) viste:** mikrofonen gav ren stilhed (0 KB), og oplæsningen startede aldrig. Årsagen var mine egne ændringer i 4.7.1–4.10: lyd-motoren blev oprettet før mikrofonen, og iPhones lyd-session blev sat i hånden. Begge dele er fjernet. Mikrofonen bedes nu om helt almindeligt, lyd-motoren oprettes bagefter, og optageren leverer lyd i små bidder.
- **Lytter med det samme:** et tryk åbner mikrofonen i selve trykket. Dagens overblik læses kun op ved første tryk om dagen (eller når du siger "dagens overblik"), ikke hver gang.
- **Virker overalt i appen:** mikrofon-knappen i menuen starter samtalen på den side, du står på. En lille bjælke over menuen viser, hvad Jarvis hører og svarer. Samtalen fortsætter, når du skifter side.
- **Find ting frem:** "åbn fakturaer", "vis mine opgaver", "gå til regningerne", "find Byg ApS frem", "find Mette", "find opgaven gips" åbner siden med det samme uden AI. For kunder læses adresse, telefon, åbne fakturaer og næste besøg op.
- **Handlinger i AI'ens svar:** det sikre (åbn side, find, vis, søg) udføres nu også i talefunktionen. Alt, der ændrer eller sender noget, skal stadig godkendes i chatten.
- Tests: 241 app-tests. Browsertest: mikrofonen bedes om 5 ms efter trykket fra forsiden, "Find Byg ApS frem" åbner Firma, "åbn opgaver" åbner Opgaver, og samtalen kører videre.

## 4.12 – Agenter samlet ét sted, bygget til telefonen (app v94)

- **Ét sted til agenterne.** Fanen Agenter åbner Agent-HQ med fire faste faner: **I dag · Team · Opgaver · Tavle**. Fanerne bliver hængende øverst, når du scroller. Før var agenterne spredt på fem steder (Agent-HQ, På enheden, På serveren, Team og Manager), og Team fandtes to gange.
- **Opgaver:** alt hvad agenterne laver, delt i "Arbejder nu", "Venter på dig" og "Færdige og stoppede". Tryk for at se trin og resultat, ret kursen undervejs, eller tryk Stop eller Prøv igen. Fanen viser, hvor mange der arbejder lige nu.
- **⚙ Indstillinger** samler alt andet i ét ark: hvor klog Jarvis skal være (Billigst/Balanceret/Mest kapabel), pause, kendte kontakter og betalingsfrist. Under Avanceret ligger organisationsdiagram og budgetter, serverens grænser, Manager og assistenter i chatten.
- Den gamle agentside hedder nu "Avancerede agent-indstillinger" og har en knap tilbage til Agent-HQ.
- **Telefon:** strammere afstande, kortere overskrift og signaler, der ikke klemmes sammen.
- Rettet: en afvist opdatering af offline-delen gav en fejl i konsollen.
## Tale 5.0 – ny opbygning: en rigtig samtale (app v93)

- **Mikrofonen slippes helt, før Jarvis taler.** Så længe mikrofonen er åben, står iPhone i "opkalds-tilstand", hvor oplæsning kommer meget lavt eller i ørehøjttaleren. Nu åbnes mikrofonen kun, mens Jarvis lytter, og oplæsningen bruger den store højttaler.
- **Jarvis taler, mens svaret bliver skrevet:** første sætning læses op, så snart den er klar, i stedet for at vente på hele svaret.
- **Samtalen står på skærmen** som bobler (Du / Jarvis), så du kan se, hvad den hørte og svarede, også hvis lyden driller. Dagens overblik står som første boble.
- **Kuglen er knappen:** tryk for at starte, tryk mens du taler for at sende nu, tryk mens Jarvis taler for at afbryde og sige noget nyt. "Afslut samtalen" stopper.
- **Håndfri kan slås fra** (Indstillinger og test): så venter Jarvis på et tryk efter hvert svar i stedet for selv at lytte videre.
- Tests: 240 app-tests. Browsertest: mikrofonen er lukket hver gang Jarvis taler, samtalen vises, uden håndfri sendes intet før næste tryk.

## 4.11 – Tale: teknisk fejlrapport og første sætning tabes ikke (app v92)

- **Fejlrapport fra talefunktionen:** hver samtale og selvtest sender et teknisk forløb til din egen Jarvis-server (`POST /api/diag/voice` → revisionsloggen): om oplæsningen startede, om mikrofonen åbnede, hvor længe og hvor højt der blev optaget, om talegenkendelsen og AI'en svarede, og hvor lang tid det tog. Ingen lyd og intet af det, der blev sagt. Sendes kun, når du er logget ind.
- **Rettet:** oplæsningen blev annulleret lige før første sætning (en stille "oplåsning" var stadig i kø), og iPhone taber sætninger, der sendes lige efter en annullering. Talefunktionen lægger nu sætninger i kø i stedet.
- Tale-siden viser "Tale-version 4.11 (app v92)".

## 4.10.1 – "Agenter" åbner Agent-HQ (app v92)
## 5.1 – Sider med træk og slip og chat · Firma med flere firmaer og menu fra venstre (app v91)

- **Ny side = arbejdsflade:** "＋ Ny side" under Mine sider åbner en tom side med en palet af blokke til venstre, siden i midten og en chat med Jarvis til højre (på telefonen: blokke øverst, chat nederst).
  - **Træk og slip:** træk overskrift, tekst, fremhævet, billede, skillelinje, links, nøgletal, tabel, graf, fremdrift, tjekliste, tidslinje og live-blokke ind præcis hvor de skal stå. Et tryk lægger blokken nederst. Blokke kan flyttes, kopieres, gøres halv/fuld bredde, redigeres og slettes.
  - **Fortryd** (↶ eller Cmd/Ctrl+Z) for flytninger, sletninger, redigeringer og Jarvis' ændringer.
  - **Slip billeder** fra enheden på siden (skaleres ned automatisk) ud over CSV- og tekstfiler.
- **Chat på siden:** skriv hvad siden skal vise, og Jarvis svarer og bygger den live, blok for blok, mens du ser på. Samtalen gemmes med siden, så du kan fortsætte senere ("gør tabellen kortere", "tilføj en graf").
- **Live-blokke:** firma-nøgletal, omsætning pr. måned, ubetalte fakturaer, største kunder, kommende besøg, åbne tilbud og dine åbne opgaver. Tallene hentes fra appen, hver gang siden vises. Hak en opgave af på siden, og den bliver klaret i Opgaver.
- **Firma – flere firmaer:** opret så mange firmaer du vil, hver med egne kunder, medarbejdere, opgaver, tilbud, fakturaer (egen nummerering), udgifter og aftaler. Success Cleaning bliver automatisk hovedfirmaet med alle dine nuværende data.
- **Menu fra venstre:** ☰ eller stryg fra venstre kant. Her skifter du firma, ser udestående og forfald pr. firma, åbner alle funktioner og har hurtige knapper (＋ faktura, tilbud, kunde, udgift, "lav en side over firmaet"). På store skærme står menuen fast i siden.
- **Nyt i Firma:**
  - **Tilbud** med PDF og ét tryk til faktura.
  - **Udgifter** med moms og kategori. Overblik viser resultat pr. måned.
  - **Overblik** med nøgletal, omsætning og resultat for 6 måneder, "kræver handling" og største kunder.
  - **Redigér** kunder og medarbejdere, søg, filtrér opgaver efter status.
  - **Firmaindstillinger** pr. firma: navn, CVR, adresse, bank, betalingsfrist, farve, ikon og hvilke funktioner menuen viser (ugeplan og faste aftaler kun for rengøring som standard).
  - **Alle firmaer:** samlet overblik.
- **Chatten kender dine firmaer:** firma-handlinger lægges i det aktive firma. Nye værktøjer `firma_skift` og `firma_create` ("skift til Rasmus Byg", "opret et firma til webopgaver").
- Synkronisering: firmaer, tilbud og udgifter følger med mellem enheder.
- Rettet: sideskift-animationen efterlod en transform på siden, så faste paneler blev placeret forkert.
- **Rettet: Firma/Administration åbnede ikke** (tom side), hvis firmadata havde en uventet form, fx en liste der manglede eller var et objekt, tomme poster eller fakturaer uden linjer/dato. Data renses nu, når siden åbner, uden at noget slettes.
- Fejler en side alligevel, vises fejlen med en "Prøv igen"-knap i stedet for en tom skærm.
- Rettet: en løs `=======` i style.css. `n8n-ui.js` kom med i offline-kopien. SW v91.
- Tests: 12 nye app-tests (firmaer, udsnit/tilbageskrivning, tilbud, udgifter, nøgletal, live-blokke, Studio-chat, nye blokke) og en ny browsertest (`studio_firma_ui.py`) på telefon og computer.
## 4.10.1 – "Agenter" åbner Agent-HQ (app v90)

- Fanen **Agenter** i docken på telefonen åbner nu Agent-HQ med kommandofeltet, "Venter på dit ja", I dag, Team og Tavle. Før gik den til den gamle agentside, så det nye kun kunne findes under "Mere".
- Team, Manager og de detaljerede agentvisninger ligger under **Avanceret** øverst i Agent-HQ. Der er en knap tilbage til Agent-HQ.
## 4.10 – Tale bygget om til iPhone-hjemmeskærms-appen + service worker rettet (app v89)

- **Akut rettelse:** Service workeren manglede en hel linje (listen over appens filer) efter en sammenfletning kl. 10.59. Den var dermed ugyldig, og telefonerne kunne ikke hente nye versioner. Linjen er sat ind igen. En ny test (`tests/sw.test.js`) fejler, hvis service workeren nogensinde bliver ugyldig, eller hvis en fil mangler.
- **Ny lyddel (`lite/mic.js`), bygget til iPhone-hjemmeskærms-appen:**
  - Optager selv den rå lyd gennem Web Audio og laver en WAV-fil (16 kHz). `MediaRecorder` virker ofte kun én gang i hjemmeskærms-apps og kører nu kun som reserve.
  - Mikrofonen holdes åben, mens appen er åben (lukkes efter 5 min uden brug, eller når appen lægges væk). Så skal den kun godkendes én gang pr. opstart. iPhone husker ikke mikrofon-tilladelsen mellem opstarter for hjemmeskærms-apps, kun for Safari.
  - Ingen ekko-dæmpning: Jarvis lytter aldrig, mens den taler, og dæmpningen gjorde højttaleren meget lavere.
  - `navigator.audioSession = "play-and-record"`, så oplæsningen kan høres, selv om lydløs-knappen er slået til (Safari 16.4+).
- **Oplæsning:**
  - Læses i korte sætninger, fordi iPhone ofte stopper midt i lange tekster.
  - Annullerer ikke længere lige før hver sætning, fordi iPhone så taber sætningen.
  - Hvis telefonen ikke siger noget, står der et tip om lydløs-knappen, og svaret står på skærmen.
- **"Test mikrofon og lyd"** på tale-siden: tester oplæsning, mikrofon, optagelse (med niveau) og talegenkendelse trin for trin. Den viser præcis, hvad der fejler, og har detaljer til fejlfinding.
- Stopper selv efter 3 runder uden tale. Tale-siden viser "Tale-version 4.8 (app v89)".
- Tests: 226 app-tests (VAD-forløb med pause, klik og død måler, sætningsdeling, nedsampling/WAV, service worker). Browsertest med falsk mikrofon: egen WAV-optagelse sendes, reserve-optager når lyd-motoren intet hører, selvtesten kører alle 4 trin.

## 4.9 – Nyt design, agenterne arbejder sammen, og Agent-HQ er gjort enkelt (app v87)

- **Ny app-skal på computer** (inspireret af OwnPilot og OpenClaw' kontrolpanel): en fast sidemenu med Hjem, Chat, Tale, Agent-HQ og Agenter øverst, og alle værktøjer grupperet nedenunder. Grupperne kan foldes sammen, og dit valg huskes. Menuen følger din egen opsætning. Docken bruges stadig på telefon.
- **Roligere typografi i hele appen:** skrifttypen er nu Geist (Geist Mono til kode). Overskrifter og feltnavne står ikke længere med versaler, og der er tydeligt fokus til tastatur.
- **Rettet:** chatfeltet sad skævt efter et sideskift, fordi animationen blev hængende på siden.

- **Nyt Agent-HQ:** øverst står ét felt, "Hvad skal firmaet klare?", med forslag, der passer til det, som sker i firmaet. Direktøren tager imod opgaven og fordeler den, og du følger hvert trin lige under feltet.
  - En almindelig statussætning erstatter feltet med nøgletal ("2 ting venter på dit ja, 1 agent arbejder lige nu …").
  - "Venter på dit ja" står altid øverst.
  - Faner: **I dag** (klaret for nylig, det bør tages hånd om, næste tjek-ind og 14-dages graf), **Team** (overskuelig holdliste) og **Tavle**.
  - "Klar det" på et signal går direkte til den rette afdeling.
  - Agent-panelet viser opgave, live trin, "Hvor meget må den selv?" og historik.
- **Klogere agenter:** direktøren, forretningsudvikleren, økonomichefen, jura, data og sekretæren bruger nu den stærkeste model. Med en Claude-nøgle (`ANTHROPIC_API_KEY` på serveren eller i ejerpanelet) bliver det Claude Sonnet. Siden viser, hvilken model de tænker med.

- **Kolleger spørger hinanden:** med `team_ask` kan en agent spørge op til 4 kolleger på én gang. De arbejder parallelt, hver med deres egne værktøjer og deres egen frihed, og svarer straks tilbage. Det er samme mønster som Claudes underagenter.
- **Rapporter går tilbage:** når en uddelegeret opgave er færdig, får den, der gav opgaven, rapporten og arbejder videre. Der er værn mod lange kæder (højst 3 led), og en agent kan ikke uddelegere til sig selv.
- **Fælles tavle:** alle afdelinger skriver resultater, beslutninger, problemer og spørgsmål på tavlen, og den synkroniseres til appen. Du kan selv skrive beslutninger på den.
- **Agenterne kender firmaet:** hver agent får at vide, hvem den er, hvem dens leder og kolleger er, og hvad der står på tavlen. Den får også en fast arbejdsmetode: forstå målet, hent fakta, gør arbejdet færdigt, spørg kolleger, tjek resultatet og rapportér. Firma-agenterne kan tage op til 10 trin.
- **Agent-HQ:** grafen "Firmaets puls" viser opgaver pr. dag i 14 dage, og "▶ Start morgenmøde" lader direktøren samle status, beslutte og uddelegere. Tryk på en agent for at åbne dens panel med profil og autonomi, give en opgave og følge hvert trin live, styre undervejs og se historik og tavle-indlæg.
- **Tests:** en ny end-to-end-test mod Postgres viser hele kæden: direktøren spørger bogholderen, der henter rigtige tal fra Firma, skriver en beslutning på tavlen og uddelegerer. Bogholderen løser opgaven, og rapporten går tilbage til direktøren. Der er også nye app-tests og en browsertest af morgenmøde og agent-panel.
## 4.7.1 – Tale virker på iPhone (app v84)

- **Rettet:** På iPhone startede lydmåleren "sovende", fordi den blev oprettet efter mikrofon-tilladelsen og ikke i selve trykket. Den hørte kun stilhed og vidste aldrig, hvornår du talte færdig. I 4.7 blev lyden så slet ikke sendt. Nu oprettes måleren og oplæsningen i selve trykket.
- Hvis måleren alligevel ikke virker, sender Jarvis efter højst 8 sekunder, og siden siger "Tal nu – tryk på kuglen, når du er færdig".
- **Tryk på kuglen, mens Jarvis lytter = send nu.** Stop-knappen stopper samtalen.
- Fejl fra talegenkendelsen står nu på skærmen, fx "Talegenkendelsen fejlede: …" eller "Jeg hørte ikke noget", i stedet for at forsvinde.
- Tale-siden viser versionen (4.7.1 / app v84), så du kan se, om telefonen har den nye version.

## 4.7 – Tale: forstår dansk langt bedre og starter med dagens overblik (app v82)

- **Dagens overblik, når du starter talefunktionen:** Jarvis læser op, hvad du skal forholde dig til i dag:
  - dagens besøg (første tid, kunde og hvem der er på) og besøg uden medarbejder i dag og i morgen
  - udførte opgaver, der ikke er faktureret, opgaver over tid og opgaver der skal klares i dag
  - fakturaer over forfald og kladder der ikke er sendt
  - regninger der forfalder inden for 3 dage
  - agent-opgaver der venter på din godkendelse, og et kig på i morgen
  - Overblikket bygges kun af appens egne data, ingen AI og intet gæt, så det er øjeblikkeligt. Det vises også som en liste på skærmen.
- Fuldt overblik første gang om dagen, derefter en kort velkomst ("du har stadig 3 ting i dag"). Sig "dagens overblik" eller "hvad skal jeg i dag?" for at høre det igen, eller tryk på knappen. Kan slås fra på tale-siden.
- **Bedre talegenkendelse på dansk:**
  - Den fulde `whisper-large-v3` i stedet for turbo-modellen, som er markant dårligere til dansk. Turbo bruges kun som reserve ved hastighedsgrænse.
  - En ordliste med dine kunders og medarbejderes navne, firmanavnet og fagord (BR18, faktura, tilbygning …), så navne staves rigtigt.
  - Filter mod Whispers kendte danske "spøgelsestekster" ved stilhed ("Undertekster af …", "Tak fordi du så med").
  - Venter 1,5 sekund i stedet for 1,1 før den stopper. Små pauser midt i en sætning klipper dig ikke længere af. Lange beskeder op til 30 sekunder.
  - Grænsen for tale følger baggrundsstøjen i rummet, og korte klik tæller ikke som tale (sparer serverkald).
- **Svar, der lyder som tale:** I talefunktionen svarer Jarvis kort (3-4 sætninger), uden lister og overskrifter, og spørger ind, hvis den ikke forstod dig, i stedet for at gætte.
- Tests: 5 nye app-tests (overblik, kort velkomst, genkendelse af "dagens overblik", ordliste, lyttegrænser) og 2 nye server-tests (reservemodel, ordliste, filter). Browsertest med falsk mikrofon: oplæsning ved start, tale med pause sendes som ét klip, og "dagens overblik" virker.
## 4.6.1 – Chatten åbner ved det seneste svar (app v81)

- Når du går ind i chatten, står den nu ved det seneste svar i stedet for i toppen. Sideskiftet rullede før op til toppen, efter chatten havde rullet ned. Chatten ruller også ned igen, når billeder og kodeblokke først får deres højde lidt senere.
- Ikke mere stort tomrum under sidste svar: siden lagde både chattens og menulinjens plads i bunden (ca. 200 px ekstra). Nu svarer pladsen præcis til skrivefeltets højde, også når feltet vokser eller tastaturet åbner.
- Browsertesten tjekker det nu (Hjem → Chat skal åbne ved bunden, med sidste svar lige over skrivefeltet).

## 4.6 – Kortbibliotek på forsiden (app v80)

- **+ Tilføj kort:** Et galleri med 29 korttyper i fem kategorier, med søgning: *Fra nettet* (vejr, luftkvalitet og pollen, elpris time for time, valutakurser, krypto, tech-nyheder, dagens Wikipedia-artikel, nyt om et emne), *Dine projekter* (GitHub-repo med byggestatus, commits og issues; Mac-status; ulæst mail; kode- og CAD-projekter), *Analyser* (omsætning pr. måned, største kunder, ugens vagter, løste opgaver, agenternes træfsikkerhed, Jarvis-analyse), *Værktøjer* (ur, nedtælling, helligdage, hurtig note, fokus-timer) og *Byg selv* (data fra et åbent JSON-API som tal, liste eller graf).
- **Beskriv dit eget kort:** Skriv hvad du vil se, og Jarvis vælger og udfylder den rigtige korttype. Passer ingen type, laves et analysekort, der svarer på præcis det, du bad om.
- **Chatten laver kort:** `widget_create` kan nu lave alle korttyper med opsætning (fx et GitHub-kort for et bestemt repo eller et analysekort over opgaver, firma, agenter, hukommelse, GitHub og nettet).
- Net-kort caches og opdaterer sig selv (hver korttype har sin egen friskhed), har en ↻-knap og viser seneste data med en besked, hvis kilden fejler. Kort kan redigeres (✎) og slettes (🗑) under Tilpas.
- Nye moduler: `lite/widget-lib.js` (kortene, rene parsere) og `lite/widget-ui.js` (hentning, galleri, AI-designer). 10 nye tests.

## 4.5 – Team og Manager på niveau med server-agenterne (app v79)

- **Team (Agenter → Team):** nøgletal øverst (agenter, i gang, venter på dig, løst og forbrug denne måned) og tre visninger:
  - **Organisation:** organisationsdiagrammet med succesrate, aktive opgaver og budget pr. agent. Træk et kort over på et andet for at skifte leder (som før).
  - **Opgavetavle:** kanban med I kø, Arbejder, Venter på dig, Færdig og Fejlet. Træk en opgave fra "I kø" over på en anden agent for at flytte den (`POST /api/jobs/{id}/assign`, kun opgaver i kø, budgettet tjekkes).
  - **Aktivitet:** hvad hver agent har gjort, nyeste først.
- **Agentpanel:** klik "Åbn" for nøgletal (opgaver, succes, gns. tid, budget), en opgaveformular med "Start nu" og "Sæt i kø" (i stedet for en pop-up) og "Tjek ind nu", der kører præcis det samme som det faste tjek-ind. Agentens opgaver kan foldes ud med hele forløbet fra server-agenterne: plan, sporing, styring undervejs, godkendelser, kvalitetstjek, forbrug, Annullér/Prøv igen/Fortsæt.
- Teamet opdaterer sig selv hvert 5. sekund, mens noget arbejder (pause mens du skriver eller har en opgave åben). Godkendelser, der venter, vises som badge.
- **Manager (Agenter → Manager):** ny side. Start opgaver direkte (de gemmes også i samtalen "Manager-opgaver"), følg dem live, og se historik med svar, "Kør igen", "Åbn i chat" og "Fjern". Nøgletal: antal, andel løst helt, gns. tid og specialister brugt, samt mest brugte værktøjer.
- **Manager-indstillinger:** højst antal trin (2–10), værktøjskald pr. trin (1–8), rettelsesrunder (0–2), kvalitetstjek til/fra og hvad den må uden at spørge (læse / oprette / ændre). Eksterne handlinger kræver altid godkendelse – det kan ikke slås fra.
- Server: `GET /api/jobs?custom_agent_id=…&team=1`, `/api/team` giver nu nøgletal pr. agent, opgavetavle, aktivitet og totaler. Tidsstempler på log-linjer fra uddelegering.
- Rettet: en løs `=======` i style.css slog `.plan-box`-reglen fra. Agent-fanerne kan rulles på smal skærm.
- Tests: 202 app-tests (8 nye), nye backend-tests for nøgletal og flyt opgave. Browsertest af Team (organisation, panel, tavle med træk-og-slip, aktivitet) og Manager-siden på mobil og computer.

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
## 3.9 – Billeder: AI-generering og redigering (5. december 2026, app v68)

- **Realistiske AI-billeder** (nyt endpoint `api/image.js` på Vercel, via Vercel AI Gateway – ingen ny nøgle, bruger
  projektets OIDC eller `AI_GATEWAY_API_KEY`). Niveauer: *Hurtig* (FLUX 3.1), *Foto* (GPT Image 2.6 Sunburst, nr. 1 på
  Artificial Analysis' billedliste), *Bedst* (samme i høj kvalitet), *Nano Banana 2* og *Nano Banana Pro* (Google).
  Hvert niveau har reservemodeller. Klienten kan ikke vælge frie modelnavne.
- **Prompt-forbedring:** dansk beskrivelse → detaljeret engelsk fotobeskrivelse (kamera, objektiv, lys, materialer)
  via Groq, før billedet laves. Kan slås fra.
- **Redigér med AI** som Nano Banana: "gør himlen til solnedgang", "fjern bilen" – det aktuelle billede sendes med, og
  resultatet kan justeres videre lokalt. "Forrige version" fortryder en AI-ændring.
- Sikkerhed og pris: kun Jarvis' egne adresser, 15 billeder/time og 60/døgn pr. IP, tydelig besked når kreditten er brugt.

- **Ny side: Billeder** (Værktøjer → Web & kode, eller sig "billeder"). Redigér fotos på telefonen – offline, intet uploades:
  beskær til 1:1, 4:5, 16:9, 9:16, 3:2 og A4, drej/spejl, auto-forbedring (niveauer + gamma), eksponering, lys, kontrast,
  mætning, varme, skarphed, slør, vignet, filtre (levende, film, sort-hvid, sepia), tekst/vandmærke (hvid, sort, Success
  Cleaning-guld), fortryd/gentag og "hold for før".
- **Ret med ord:** "lysere, kvadratisk og under 300 kb" forstås øjeblikkeligt uden AI. Det den ikke forstår, sendes til
  AI'en, som kun må vælge indstillinger (aldrig kode). Ønsker der kræver generativ AI, henvises til ComfyUI på Mac'en.
- **Gem til en bestemt filstørrelse:** JPEG/WebP/PNG, maks bredde (4K, 1920, 1080 …) og maks KB – kvaliteten findes med
  binær søgning, og billedet skaleres kun ned, hvis det er nødvendigt. Del direkte fra telefonen.
- **Hurtig:** forhåndsvisningen regnes på en 1080 px-kopi (≈10–20 ms); det fulde billede behandles først ved gem.
- **Chat:** "Redigér" på et vedhæftet billede åbner det i Billeder.
- **ComfyUI på Mac'en:** indstillinger efter model (SD 1.5, SDXL, SDXL Turbo/Lightning, SD3, Flux – fx cfg 1 og 4 trin på
  Flux Schnell), format i modellens egen opløsning, negativ prompt, seed, **redigér seneste billede med ord** (img2img med
  styrke), **opskalering 2–4×** (med opskaleringsmodel hvis du har en, ellers Lanczos) og tydelige fejl fra ComfyUI.
  Kun billeder i billedmappen kan bruges som kilde.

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
