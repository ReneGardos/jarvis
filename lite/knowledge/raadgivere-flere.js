// Flere store forretningsfolk. Samme regler som i raadgivere.js: vores egne ord, ikke citater.
// [id, navn, år, hvem, kategori, [værker], [[emner, tanke], …], [tankegangens trin], { wp, wq, obs }]
export const FLERE = [
  // ---------------- Service, rengøring og hotel ----------------
  ["andreassen", "Poul Andreassen", "1928–2009", "Gjorde ISS til en international rengøringskoncern", "dansk", ["Omtalt i Dansk Biografisk Leksikon og ISS' historie"], [
    ["drift vaekst", "Gør rengøring til et fag med faste metoder, tider og oplæring. Når arbejdet er beskrevet, kan det måles, forbedres og gentages hos den næste kunde."],
    ["vaekst strategi", "Køb mindre lokale firmaer, der allerede har kunder, og giv dem jeres måde at arbejde på."],
    ["salg kunder", "Sælg flere faste ydelser til den kunde, du allerede kommer hos. Adgangen og tilliden er det dyreste at skaffe."]],
    ["Hvordan udføres opgaven i dag, minut for minut?", "Hvad er den bedste måde, og hvordan oplæres alle i den?", "Hvad kan den samme kunde ellers bruge os til?"], { wq: "" }],
  ["schulze", "Horst Schulze", "f. 1939", "Medstifter af hotelkæden Ritz-Carlton", "bygger", ["Excellence Wins (2019)"], [
    ["kunder kvalitet", "Kunden vil have tre ting: ingen fejl, til tiden, og at nogen er venlig. Det sidste betyder mest."],
    ["ledelse kunder", "Den, der hører klagen, ejer den. Giv hver medarbejder lov til at løse den med det samme uden at spørge om lov."],
    ["ansaet", "Vælg folk ud, i stedet for at tage den næste i køen, og brug den første dag på værdierne, før opgaverne."]],
    ["Hvad forventer kunden uden at sige det?", "Hvor går det oftest galt?", "Hvem må rette det på stedet?"], { wq: "" }],
  ["isharp", "Isadore Sharp", "f. 1931", "Grundlagde Four Seasons", "bygger", ["Four Seasons: The Story of a Business Philosophy (2009)"], [
    ["ledelse kunder", "Behandl de ansatte, som du vil have, at de behandler gæsten. Den gyldne regel er hele styringen."],
    ["strategi kvalitet", "Vælg ét niveau, og bliv der. Den, der både vil være billig og bedst, er ingen af delene."]],
    ["Hvordan har dem i forreste række det?", "Hvad er kunden mest presset på?", "Giv ham netop dét, og drop resten"], { wq: "" }],
  ["hilton", "Conrad Hilton", "1887–1979", "Grundlagde Hilton-hotellerne", "bygger", ["Be My Guest (1957)"], [
    ["drift pris", "Gå bygningen igennem, og find de kvadratmeter, der ikke tjener penge. Giv hvert hjørne en opgave."],
    ["mening start", "Tænk stort, før du har råd til det. Drømmen bestemmer, hvilke muligheder du får øje på."]],
    ["Hvad står ubrugt hen?", "Hvad kunne det tjene?", "Hold fast i den store drøm, mens du retter det små"]],
  ["dmeyer", "Danny Meyer", "f. 1958", "Restauratør, grundlagde Shake Shack", "bygger", ["Setting the Table (2006)"], [
    ["kunder", "Service er det, du gør. Gæstfrihed er, hvordan kunden har det imens. Folk skal mærke, at du er på deres side."],
    ["kunder fejl", "Fejlen kan ikke slettes, men du kan skrive næste kapitel. Gør det rigtigt igen med lidt ekstra, så husker de slutningen."]],
    ["Hvordan føles det at være kunde her?", "Hvem tager vi os af først? De ansatte", "Skriv en god slutning på fejlen"], { wq: "" }],
  ["fsmith", "Frederick W. Smith", "1944–2025", "Grundlagde FedEx", "bygger", ["Bog om firmaet: Roger Frock, Changing How the World Does Business (2006)"], [
    ["drift kunder", "Kunden køber vished lige så meget som varen. Fortæl, hvor sagen er, hele vejen."],
    ["ledelse", "Tag dig af folkene, så leverer de servicen, og så kommer overskuddet. Rækkefølgen kan ikke vendes."]],
    ["Hvad er kunden bange for vil ske?", "Kan vi love det modsatte og måle det?", "Vis kunden status uden at han spørger"], { wq: "" }],

  // ---------------- Byggeri, ejendom og industri ----------------
  ["kaiser", "Henry J. Kaiser", "1882–1967", "Entreprenør på Hoover-dæmningen og skibsbygger", "bygger", ["Biografi: Mark Foster, Henry J. Kaiser (1989)"], [
    ["byg drift", "Byg store dele færdige på jorden, og løft dem på plads. Det, der laves samtidig, forkorter tiden mest."],
    ["kunder start", "Find et behov, og fyld det. Et problem er en mulighed i arbejdstøj."]],
    ["Hvad kan laves færdigt et andet sted?", "Hvad kan ske samtidig?", "Hvem mangler det, og hvor hurtigt?"], { wq: "Henry J. Kaiser" }],
  ["levitt", "William Levitt", "1907–1994", "Byggede parcelhuse på samlebånd", "bygger", ["Biografisk stof: David Kushner, Levittown (2009)"], [
    ["byg drift", "Del husbyggeriet op i faste trin, og lad holdene flytte fra hus til hus. Hver mand gør det samme og bliver hurtig."],
    ["pris byg", "Få varianter giver lav pris. Lad kunden vælge lidt, og køb direkte fra fabrikken."]],
    ["Hvilke trin går igen i hvert hus?", "Hvem kan gøre hvert trin hurtigst?", "Hvad koster hver ekstra variant?"], { wq: "", obs: "Nægtede at sælge til sorte familier. Kun hans tanker om byggemetoden er med her." }],
  ["chung", "Chung Ju-yung", "1915–2001", "Grundlagde Hyundai", "bygger", ["Biografi: Donald Kirk, Korean Dynasty (1994)"], [
    ["byg fejl", "Spørg den, der siger umuligt: har du prøvet? Han begyndte uden uddannelse og byggede motorveje og skibe."],
    ["byg etik", "Gør den tabsgivende opgave ordentligt færdig. Tilliden er mere værd end det, den sag kostede."]],
    ["Er det umuligt, eller bare ikke prøvet?", "Gå selv ud på pladsen", "Hold løftet, også når det koster"], { wq: "" }],
  ["zell", "Sam Zell", "1941–2023", "Ejendomsinvestor", "investor", ["Am I Being Too Subtle? (2017)"], [
    ["invest beslut", "Se først på, hvor meget du kan tabe. Er bunden kendt og til at bære, kan du tage chancen på toppen."],
    ["invest pris", "Køb ejendom under det, den koster at bygge. Så kan en ny konkurrent ikke presse dig."],
    ["strategi", "Når alle løber mod venstre, så kig til højre. Følg udbud og efterspørgsel, ikke stemningen."]],
    ["Hvad er bunden?", "Hvad koster det at bygge nyt?", "Hvem er der, når jeg vil sælge?"], { wq: "" }],
  ["corcoran", "Barbara Corcoran", "f. 1949", "Byggede et ejendomsmæglerfirma i New York", "bygger", ["Shark Tales (2011)"], [
    ["salg marketing", "Lav noget, pressen kan bruge. Hendes lille prisrapport gjorde et ukendt firma til kilden, alle ringede til."],
    ["ansaet ledelse", "Skil dig hurtigt af med dem, der altid klager. De tager energien fra de gode."]],
    ["Hvordan kan vi se større ud, end vi er, uden at lyve?", "Hvem på holdet dræner de andre?", "Rejs dig hurtigt, og prøv igen"], { wq: "" }],
  ["toyoda", "Kiichiro Toyoda", "1894–1952", "Grundlagde Toyota", "bygger", ["Bog om firmaet: Jeffrey Liker, The Toyota Way (2004)"], [
    ["drift", "Lav det, der skal bruges, når det skal bruges, og kun så meget. Lager skjuler problemer."],
    ["drift kvalitet", "Stands arbejdet, når der opstår en fejl, og ret årsagen. En fejl, der sendes videre, bliver dyrere for hvert led."]],
    ["Hvad venter på hvad?", "Hvad ligger på lager uden grund?", "Stop ved fejlen, og fjern årsagen"], { wq: "" }],
  ["ferrari", "Enzo Ferrari", "1898–1988", "Grundlagde Ferrari", "bygger", ["Biografi: Brock Yates, Enzo Ferrari (1991)"], [
    ["pris marketing", "Lever hellere én for lidt end én for meget. Det, der er svært at få, holder prisen."],
    ["kvalitet", "Den bedste er altid den næste. Vær aldrig færdig med at forbedre."]],
    ["Hvad er vi de eneste om?", "Hvor mange kan vi lave uden at blive almindelige?", "Hvad er svagest ved den nyeste?"]],
  ["packard", "David Packard", "1912–1996", "Medstifter af Hewlett-Packard", "bygger", ["The HP Way (1995)"], [
    ["ledelse", "Gå rundt, hvor arbejdet sker, og lyt. Aftal målet, og lad folk selv finde vejen."],
    ["vaekst penge", "Voks for egne penge, når du kan. Flere firmaer kvæles i muligheder end sultes ihjel."]],
    ["Bidrager vi med noget, andre ikke gør?", "Er målet klart for alle?", "Kan vi selv betale for væksten?"], { wq: "" }],
  ["noyce", "Robert Noyce", "1927–1990", "Medstifter af Intel", "bygger", ["Biografi: Leslie Berlin, The Man Behind the Microchip (2005)"], [
    ["innovation", "Lad dig ikke tynge af, hvordan det plejer at være. Gå ud, og lav noget godt."],
    ["ledelse innovation", "Fjern statussymboler og lange veje til beslutning. Den, der ved mest om sagen, skal kunne bestemme."]],
    ["Hvilken regel følger vi kun af vane?", "Hvem ved mest om det her?", "Lad ham eller hende afgøre det"], { wq: "" }],
  ["watson", "Thomas J. Watson", "1874–1956", "Byggede IBM", "bygger", ["Biografi: Kevin Maney, The Maverick and His Machine (2003)"], [
    ["salg fejl", "Vil du lykkes oftere, så skru op for antallet af forsøg, også dem, der går galt."],
    ["salg", "Uddan sælgerne grundigt, og lad dem løse kundens problem i stedet for at sælge en maskine."]],
    ["Tænk, før du handler", "Hvad er kundens egentlige problem?", "Prøv flere gange end konkurrenten"], { wp: "Thomas J. Watson", wq: "Thomas J. Watson" }],
  ["vkr", "Villum Kann Rasmussen", "1909–1993", "Opfandt VELUX-vinduet", "dansk", ["Opfinder og entreprenør (biografi, Gyldendal 2004)"], [
    ["innovation byg", "Prøv det i virkeligheden, før du diskuterer det. Et enkelt forsøg afgør mere end mange kloge gæt."],
    ["produkt byg", "Se værdi, hvor andre ser spildplads. Et mørkt loft blev til boligrum med lys og luft."]],
    ["Hvilket rum eller hvilken ting bliver ikke brugt?", "Byg en prøve", "Lad forsøget afgøre det"], { wq: "" }],
  ["mclausen", "Mads Clausen", "1905–1966", "Grundlagde Danfoss", "dansk", ["Danfoss' historie"], [
    ["start produkt", "Kig efter den lille del, alle er afhængige af, og som er svær at skaffe. Han begyndte med én ventil hjemme på gården."],
    ["vaekst laering", "Brug en del af overskuddet på udvikling, mens det går godt."]],
    ["Hvilken lille del mangler markedet?", "Kan jeg lave den bedre her?", "Byg videre på det, den lærer os"], { wq: "" }],
  ["salling", "Herman Salling", "1919–2006", "Skabte Føtex, Bilka og Netto", "dansk", ["Biografi: Jan Cortzen (1998)"], [
    ["innovation strategi", "Rejs ud, se, hvad der virker i andre lande, og gør det dansk. Du behøver ikke opfinde det selv."],
    ["pris strategi", "Lav hellere selv den billige udgave end at vente på, at en konkurrent gør det."]],
    ["Hvor i verden er det allerede løst?", "Hvad skal ændres, for at det passer her?", "Åbn én, og lær af den"], { wq: "" }],
  ["jcjacobsen", "J.C. Jacobsen", "1811–1887", "Grundlagde Carlsberg", "dansk", ["Carlsbergfondets historie"], [
    ["kvalitet", "Gør varen så god som muligt uden at se på den hurtige gevinst. Han ville sætte standarden for dansk øl."],
    ["laering innovation", "Læg videnskab bag håndværket, og del det, du finder ud af. Hans laboratorium gav den rene gær videre."]],
    ["Hvorfor svinger kvaliteten?", "Undersøg det ordentligt", "Gør svaret til fast metode"], { wp: "J. C. Jacobsen", wq: "" }],
  ["tietgen", "C.F. Tietgen", "1829–1901", "Finansmand bag bl.a. DFDS og Store Nordiske", "dansk", ["Biografi: Ole Lange, Stormogulen (2006)"], [
    ["vaekst strategi", "Saml små konkurrenter til én stærk virksomhed, når de hver for sig er for svage."],
    ["innovation invest", "Invester i det, resten af samfundet kommer til at køre på: forbindelser, transport og energi."]],
    ["Hvem er for små alene?", "Hvad vinder de sammen?", "Hvad skal alle bruge om ti år?"], { wp: "Carl Frederik Tietgen", wq: "" }],

  // ---------------- Software, internet og AI ----------------
  ["leonard", "Mark Leonard", "Grundlagde firmaet i 1995", "Byggede Constellation Software", "investor", ["Breve til aktionærerne"], [
    ["vaekst strategi", "Smal software til ét fag er en god forretning: få konkurrenter, og kunderne bliver i mange år."],
    ["ledelse vaekst", "Hold enhederne små og selvstændige. Små hold kender deres kunder og ser fejl tidligere."],
    ["invest", "Sæt et fast krav til afkastet, og sig nej, når prisen er for høj, også når pengene brænder i lommen."]],
    ["Hvilket smalt fag har et trivielt problem hver dag?", "Bliver kunden, når først det sidder i hverdagen?", "Holder det vores krav til afkast?"], { wp: "Mark Leonard Constellation Software", wq: "" }],
  ["benioff", "Marc Benioff", "f. 1964", "Medstifter af Salesforce", "bygger", ["Behind the Cloud (2009)"], [
    ["salg produkt", "Sælg som abonnement, og lad kunden komme i gang uden installation. Så skal du gøre dig fortjent til pengene hver måned."],
    ["ledelse strategi", "Skriv vision, værdier, metoder, forhindringer og mål på én side, som alle kan se."]],
    ["Hvad vil vi?", "Hvad er vigtigst, og hvad står i vejen?", "Hvordan måler vi det?"], { wq: "" }],
  ["ellison", "Larry Ellison", "f. 1944", "Medstifter af Oracle", "bygger", ["Biografi: Matthew Symonds, Softwar (2003)"], [
    ["strategi innovation", "Når alle siger, du er skør, er du enten på vej til noget stort eller helt galt på den. Find hurtigt ud af hvilket."],
    ["drift", "Brug dit eget produkt til at drive firmaet, før du sælger det. Så ved du, hvor det halter."]],
    ["Hvad tror alle, som måske er forkert?", "Hvilket bevis ville afgøre det?", "Brug det selv først"]],
  ["nadella", "Satya Nadella", "f. 1967", "Topchef i Microsoft", "bygger", ["Hit Refresh (2017)"], [
    ["laering ledelse", "Skift fra at vide alt til at lære alt. Et firma, der spørger, slår et, der har ret."],
    ["ledelse", "Skab klarhed, giv energi, og find en vej til resultatet, også når forholdene ikke er gode."]],
    ["Hvad har vi misforstået?", "Hvilket behov har kunden, som han ikke kan sætte ord på?", "Hvad er vores egen grund til at findes?"], { wq: "Satya Nadella" }],
  ["timcook", "Tim Cook", "f. 1960", "Har ledet Apple", "bygger", ["Biografi: Leander Kahney, Tim Cook (2019)"], [
    ["drift pris", "Varer på lager taber værdi som friske fødevarer. Få færre leverandører, kortere veje og mindre lager."],
    ["ledelse drift", "Stil roligt det næste spørgsmål, til detaljen er på bordet. Forberedelsen hos de andre følger af sig selv."]],
    ["Hvor ligger tingene stille?", "Hvorfor?", "Hvem retter det, og hvornår?"]],
  ["lpage", "Larry Page", "f. 1973", "Medstifter af Google", "bygger", ["Bog om firmaet: Steven Levy, In the Plex (2011)"], [
    ["innovation", "Gå efter ti gange bedre i stedet for ti procent. Så er du tvunget til at tænke forfra."],
    ["produkt", "Er det noget, folk bruger et par gange om dagen, og gør det deres liv bedre? Ellers er det ikke vigtigt nok."]],
    ["Hvordan så det ud, hvis det var ti gange bedre?", "Hvad forhindrer det teknisk?", "Bruges det hver dag?"]],
  ["zuckerberg", "Mark Zuckerberg", "f. 1984", "Medstifter af Facebook", "bygger", ["Bog om firmaet: Steven Levy, Facebook: The Inside Story (2020)"], [
    ["start produkt", "Få det ud, se, hvad folk gør, og ret det. Den største risiko er ikke at tage nogen."],
    ["vaekst fokus", "Sæt ét holds eneste opgave til at få flere til at blive, ikke kun at komme."]],
    ["Hvad er den hurtigste vej til et ægte svar?", "Hvor falder folk fra?", "Ret dét før alt andet"], { obs: "Firmaet er kritiseret for sin håndtering af brugernes data. Hurtigt må ikke betyde ligeglad." }],
  ["altman", "Sam Altman", "f. 1985", "Medstifter af OpenAI, tidligere Y Combinator", "bygger", ["How To Be Successful (essay, 2019)"], [
    ["vaekst fokus", "Lad det lægge sig oven på hinanden. Vælg arbejde, hvor indsatsen i år gør næste år lettere."],
    ["start fokus", "Fokus og tempo sammen er sjældent. Find de få ting, der betyder noget, og gør dem hurtigt færdige."]],
    ["Vokser værdien af det her af sig selv?", "Hvad er de to vigtigste ting i dag?", "Få dem færdige nu"]],
  ["jfried", "Jason Fried", "f. 1974", "Medstifter af Basecamp (37signals)", "raadgiver", ["Rework (2010)", "It Doesn't Have to Be Crazy at Work (2018)"], [
    ["vaekst penge", "Tjen penge fra første dag, og bliv så lille, som du har lyst til. Vækst er ikke et mål i sig selv."],
    ["produkt fokus", "Byg halvdelen, men gør den halvdel rigtig god. Sæt fast tid af, og skær i omfanget."],
    ["fokus ro", "Travlhed er et valg. Færre møder og lange rolige stræk giver mere end lange dage."]],
    ["Hvad kan vi lade være med?", "Hvad kan nås på seks uger?", "Ville nogen betale for det i dag?"], { wq: "" }],
  ["lutke", "Tobi Lütke", "f. 1980", "Medstifter af Shopify", "bygger", ["Interviews og interne breve, som han selv har offentliggjort"], [
    ["ledelse laering", "Tillid er et batteri, der lades op eller af, hver gang I arbejder sammen. Hold øje med ladningen."],
    ["innovation drift", "Vis først, at opgaven ikke kan løses med AI, før du beder om flere hænder."]],
    ["Hvad er den virkelige årsag bag ønsket?", "Kan et værktøj gøre det?", "Hvor meget tillid er der til at prøve?"], { wp: "Tobias Lütke", wq: "" }],
  ["collison", "Patrick Collison", "f. 1988", "Medstifter af Stripe", "bygger", ["Interviews og egen hjemmeside, patrickcollison.com"], [
    ["start salg", "Sæt det op for kunden, mens han kigger på. Et ja uden handling er ikke en kunde."],
    ["fokus", "Tempo er en vane. Spørg, hvorfor det ikke kan være færdigt i dag."]],
    ["Hvad stopper kunden lige nu?", "Gør det for ham med det samme", "Hvorfor tager det så lang tid?"], { wq: "" }],
  ["chesky", "Brian Chesky", "f. 1981", "Medstifter af Airbnb", "bygger", ["Bog om firmaet: Leigh Gallagher, The Airbnb Story (2017)"], [
    ["kunder produkt", "Forestil dig en oplevelse til elleve stjerner, og gå så baglæns til det bedste, der kan lade sig gøre."],
    ["start kunder", "Tag ud til kunderne. De første hundrede viser dig, hvad de næste million vil have."]],
    ["Hvordan ville den perfekte oplevelse se ud?", "Hvilken del kan vi gøre i morgen?", "Se kunden bruge det"], { wq: "" }],
  ["dek", "Daniel Ek", "f. 1983", "Medstifter af Spotify", "bygger", ["Bog om firmaet: Carlsson og Leijonhufvud, The Spotify Play (2021)"], [
    ["strategi produkt", "Vil du slå noget gratis og ulovligt, skal det lovlige være lettere at bruge."],
    ["innovation fejl", "Regn værdien af de problemer, du løser, sammen. Tag de store, også når de tager år."]],
    ["Hvorfor vælger folk den dårlige løsning?", "Gør den gode lettere", "Er problemet stort nok til ti år?"], { wq: "" }],
  ["rhoffman", "Reid Hoffman", "f. 1967", "Medstifter af LinkedIn", "raadgiver", ["The Start-up of You (2012)", "Blitzscaling (2018)"], [
    ["start produkt", "Skammer du dig ikke lidt over første udgave, kom du for sent ud med den."],
    ["laering strategi", "Hav en plan A, en plan B og et sikkert sted at lande. Se dig selv som et firma i evig prøvetid."]],
    ["Hvad er plan A?", "Hvilket tegn får os til at skifte til B?", "Hvad overlever vi på, hvis begge fejler?"]],
  ["bhorowitz", "Ben Horowitz", "f. 1966", "Iværksætter og investor", "raadgiver", ["The Hard Thing About Hard Things (2014)"], [
    ["ledelse fejl", "Fortæl det, som det er. Dårlige nyheder rejser alligevel, og folk kan hjælpe med det, de kender til."],
    ["ledelse ansaet", "Tag dig af folkene, produktet og overskuddet i den rækkefølge. Skal nogen fyres, så gør det hurtigt, ærligt og selv."],
    ["beslut fejl", "Der findes sjældent én redning. Brug kræfterne på det næste træk og ikke på, hvordan I endte der."]],
    ["Hvad er den svære sandhed?", "Hvem skal høre den fra mig?", "Hvad er det bedste træk herfra?"], { wq: "" }],
  ["andreessen", "Marc Andreessen", "f. 1971", "Medstifter af Netscape, investor", "investor", ["Why Software Is Eating the World (2011)", "Blogindlæg om startups (2007)"], [
    ["start produkt", "Markedet er vigtigst. Trækker kunderne varen ud af hænderne på dig, kan resten rettes. Gør de ikke, hjælper intet."],
    ["innovation strategi", "Spørg, hvilken del af faget software vil overtage, og vær den, der gør det."]],
    ["Er der et stort og sultent marked?", "Mærker vi et træk fra kunderne?", "Hvis nej, skift noget nu"]],
  ["mdell", "Michael Dell", "f. 1965", "Grundlagde Dell", "bygger", ["Direct from Dell (1999)", "Play Nice But Win (2021)"], [
    ["strategi pris", "Spring mellemleddet over, tal direkte med kunden, og byg først, når der er bestilt."],
    ["penge drift", "Få pengene ind, før regningerne skal betales. Så betaler kunderne for væksten."]],
    ["Hvem står mellem os og kunden?", "Hvornår får vi pengene, og hvornår skal vi af med dem?", "Vend rækkefølgen om"]],

  // ---------------- Handel og mærker ----------------
  ["penney", "James Cash Penney", "1875–1971", "Grundlagde J.C. Penney", "bygger", ["Fifty Years with the Golden Rule (1950)"], [
    ["ledelse vaekst", "Gør dine bedste folk til medejere af den næste butik. De har oplært deres egen afløser først."],
    ["etik kunder", "Behandl kunden, som du selv vil behandles. En handel er kun god, når begge er glade bagefter."]],
    ["Er det rimeligt for begge?", "Hvem er klar til sin egen afdeling?", "Hvem har han lært op?"], { wp: "James Cash Penney", wq: "James Cash Penney" }],
  ["wanamaker", "John Wanamaker", "1838–1922", "Stormagasin og reklamepioner", "bygger", ["Biografi: Herbert Adams Gibbons, John Wanamaker (1926)"], [
    ["kunder pris", "Én fast pris og pengene tilbage. Fjern kundens risiko, så forsvinder prutningen og tøven."],
    ["marketing", "Skriv sande annoncer, som butikken bagefter lever op til."]],
    ["Hvad tør kunden ikke?", "Kan vi tage risikoen for ham?", "Sig det tydeligt, og hold det"], {}],
  ["hershey", "Milton S. Hershey", "1857–1945", "Gjorde chokolade til hvermandsvare", "bygger", ["Biografi: Michael D'Antonio, Hershey (2006)"], [
    ["fejl fokus", "Han gik ned flere gange, før han fandt én vare, han kunne gøre bedre og billigere end andre. Så solgte han resten fra."],
    ["pris produkt", "Gør luksus til hverdag med én enkel vare i store mængder."]],
    ["Hvilken ene vare er vi bedst til?", "Kan den blive billig nok til alle?", "Sælg resten fra"], { wq: "" }],
  ["gillette", "King C. Gillette", "1855–1932", "Opfandt barberbladet til engangsbrug", "bygger", ["Biografi: Russell Adams, King C. Gillette (1978)"], [
    ["produkt salg", "Find noget, kunden bruger op og køber igen. Den gentagne handel er mere værd end den første."]],
    ["Hvad bruger kunden op?", "Hvor tit køber han igen?", "Gør det let at blive ved"], { wq: "" }],
  ["ortega", "Amancio Ortega", "f. 1936", "Grundlagde Zara", "bygger", ["Biografi: Covadonga O'Shea, The Man from Zara (2008)"], [
    ["drift kunder", "Lad butikken fortælle hver dag, hvad folk spørger efter, og lav lidt ad gangen. Hurtigt svar slår god spådom."],
    ["strategi drift", "Hold produktionen tæt på, også når den er dyrere. Du sparer det, du ellers skulle sælge på udsalg."]],
    ["Hvad spurgte kunderne efter i dag?", "Hvor hurtigt kan vi svare?", "Lav lidt, og se, om det sælger"], { wq: "" }],
  ["arnault", "Bernard Arnault", "f. 1949", "Byggede LVMH", "bygger", ["La passion créative (2000)"], [
    ["marketing kvalitet", "Et mærke skal være tidløst og nutidigt på samme tid. Beskyt det mod hurtige salg."],
    ["kreativ ledelse", "Giv de kreative frihed, og lad driften være stram omkring dem."]],
    ["Hvad skal mærket stå for om ti år?", "Skader det her på kort sigt?", "Skil det kreative fra regnskabet"], { wq: "" }],
  ["albrecht", "Karl Albrecht", "1920–2014", "Medstifter af Aldi", "bygger", ["Bog om firmaet: Dieter Brandes, Konsequent einfach (1998)"], [
    ["pris drift", "Skær sortimentet ned til det, der sælger. Færre varer giver bedre indkøb, mindre spild og færre fejl."],
    ["fokus drift", "Spørg ved hver idé: gør den det enklere eller mere indviklet? Vælg det enkle hver gang."]],
    ["Hvad kan fjernes, uden at kunden savner det?", "Hvad bliver billigere af det?", "Giv det videre i prisen"], { wq: "" }],
  ["roddick", "Anita Roddick", "1942–2007", "Grundlagde The Body Shop", "bygger", ["Body and Soul (1991)", "Business as Unusual (2000)"], [
    ["marketing mening", "En sag, du virkelig mener, kan give mere omtale end en annonce, men kun hvis firmaet lever efter den."],
    ["start pris", "Mangel på penge gør opfindsom. De genbrugte flasker begyndte som nød og blev et kendetegn."]],
    ["Hvad er vi vrede over i branchen?", "Hvad gør vi selv anderledes?", "Fortæl det med handling"]],
  ["nooyi", "Indra Nooyi", "f. 1955", "Ledede PepsiCo", "bygger", ["My Life in Full (2021)"], [
    ["strategi mening", "Gå ud i butikken, og se på hylden som en kunde. Tallene viser i går, hylden viser i morgen."],
    ["ledelse familie", "Skriv til dine folks forældre og tak for dem. Folk bliver, hvor de bliver set som hele mennesker."]],
    ["Hvordan ser det ud fra gulvet?", "Hvad vil folk have om fem år?", "Forklar det enkelt til alle"], { wq: "Indra Nooyi" }],
  ["handler", "Ruth Handler", "1916–2002", "Medstifter af Mattel, skabte Barbie", "bygger", ["Dream Doll (1994)"], [
    ["produkt kunder", "Se på, hvordan brugeren faktisk leger eller arbejder. Hun så noget, alle eksperterne afviste."]],
    ["Hvad gør brugeren, når ingen ser på?", "Hvad mangler hun?", "Lav det, selv om branchen ryster på hovedet"], { wq: "", obs: "Blev i 1978 dømt i en sag om falske regnskaber. Kun hendes tanker om produkter er med her." }],

  // ---------------- Finans, sammenlægninger og ledelse ----------------
  ["jpmorgan", "J.P. Morgan", "1837–1913", "Bankmand", "investor", ["Biografi: Ron Chernow, The House of Morgan (1990)"], [
    ["etik invest", "Karakter kommer før sikkerhed. Lån ikke ud til en, du ikke stoler på, uanset hvad han stiller som pant."],
    ["strategi beslut", "Folk har to grunde: den, der lyder godt, og den rigtige. Find den rigtige."]],
    ["Hvem er det, jeg handler med?", "Hvad er den rigtige grund?", "Skab ro og orden, før pengene kommer ind"], { wp: "J. P. Morgan", wq: "J. P. Morgan" }],
  ["schwab", "Charles R. Schwab", "f. 1937", "Grundlagde børsmæglerfirmaet Charles Schwab", "investor", ["Invested (2019)"], [
    ["strategi kunder", "Se firmaet med kundens øjne, og fjern gebyret, han hader, selv når det gør ondt på indtjeningen nu."],
    ["invest", "Begynd tidligt, spred bredt, og bliv i det gennem uroen."]],
    ["Hvad irriterer kunden mest ved branchen?", "Kan vi undvære den indtægt?", "Fjern det først"], { wp: "Charles R. Schwab", wq: "" }],
  ["singleton", "Henry Singleton", "1916–1999", "Byggede Teledyne", "investor", ["Omtalt i William Thorndike, The Outsiders (2012)"], [
    ["invest beslut", "Hver krone skal hen, hvor den giver mest: driften, et køb, gæld eller dig selv. Skift, når priserne skifter."],
    ["strategi", "Bind dig ikke til en stor plan. Hold muligheden åben, og styr efter dagens forhold."]],
    ["Hvilke steder kan pengene gå hen?", "Hvor giver de mest pr. krone nu?", "Skift uden stolthed"], { wp: "Henry Earl Singleton", wq: "" }],
  ["bjacobs", "Brad Jacobs", "f. 1956", "Har bygget flere store firmaer ved opkøb", "bygger", ["How to Make a Few Billion Dollars (2024)"], [
    ["vaekst strategi", "Find en stor branche med mange små firmaer og gammeldags drift. Køb, saml, og løft dem med teknik."],
    ["ledelse ansaet", "Spørg alle på gulvet, hvad det dummeste er, vi gør. Ret det, og fortæl, at det kom fra dem."]],
    ["Er branchen stor og splittet?", "Hvad gør de alle dårligt?", "Køb ind, og ret det samme sted hver gang"], { wp: "Brad Jacobs businessman", wq: "" }],
  ["welch", "Jack Welch", "1935–2020", "Ledede General Electric", "bygger", ["Jack: Straight from the Gut (2001)", "Winning (2005)"], [
    ["ledelse", "Sig sandheden til folk om, hvor de står. Det er ikke venligt at lade dem tro noget andet i årevis."],
    ["strategi", "Kan du ikke blive en af de bedste på området, så ret det, sælg det, eller luk det."]],
    ["Hvordan er virkeligheden, ikke ønsket?", "Er vi blandt de bedste her?", "Ret, sælg eller luk"], { obs: "Hans store fyringer og jagt på kvartalstal er senere stærkt kritiseret." }],
  ["iacocca", "Lee Iacocca", "1924–2019", "Reddede Chrysler", "bygger", ["Iacocca: An Autobiography (1984)"], [
    ["ledelse fokus", "Spørg hver nøgleperson hvert kvartal: hvad er dine mål, planer og håb, og hvordan når du dem? Skriv svaret ned."],
    ["fejl ledelse", "Skal andre spare, så begynd med dig selv. Han satte sin egen løn ned til en dollar."],
    ["beslut", "Har du 95 procent af oplysningerne, kan de sidste fem tage så lang tid, at chancen er væk."]],
    ["Hvad er de tre vigtigste ting de næste 90 dage?", "Hvem deler byrden?", "Beslut, før det er for sent"]],
  ["inamori", "Kazuo Inamori", "1932–2022", "Grundlagde Kyocera, reddede Japan Airlines", "bygger", ["A Compass to Fulfillment (2009)", "Amoeba Management (2012)"], [
    ["ledelse drift", "Del firmaet i små hold, der hver især kan se deres egen indtægt, udgift og tid. Så tænker alle som ejere."],
    ["etik beslut", "Spørg, hvad der er det rigtige at gøre som menneske, før du spørger, hvad der betaler sig."],
    ["pris", "At sætte prisen er ledelse. Find det højeste, kunden betaler med glæde."]],
    ["Er det rigtigt som menneske?", "Hvad tjener hvert hold i timen?", "Vis dem tallet hver dag"], { wq: "" }],
  ["yanai", "Tadashi Yanai", "f. 1949", "Byggede Uniqlo", "bygger", ["En sejr og ni nederlag (japansk, 2003)"], [
    ["fejl start", "Regn med ni nederlag for hver sejr. Tab hurtigt og småt, og find ud af hvorfor."],
    ["produkt", "Lav hverdagsvaren så god, at den ikke behøver mode."]],
    ["Hvad er den mindste prøve?", "Hvorfor gik det galt?", "Ret, og prøv straks igen"], { wq: "" }],
  ["mson", "Masayoshi Son", "f. 1957", "Grundlagde SoftBank", "investor", ["Biografi: Lionel Barber, Gambling Man (2024)"], [
    ["strategi mening", "Bliver du svimmel af det nære, så se længere ud. Lav en plan for livet i årtier."],
    ["invest beslut", "Hans historie viser begge sider: ét stort træf kan betale alt, og store satsninger kan også koste næsten det hele."]],
    ["Hvor er verden om 30 år?", "Hvad skal jeg eje for at være med?", "Kan jeg overleve at tage fejl?"], { wq: "" }],
  ["likashing", "Li Ka-shing", "f. 1928", "Forretningsmand fra Hongkong", "bygger", ["Biografi: Anthony Chan, Li Ka-shing (1996)"], [
    ["forhandling etik", "Tag lidt mindre, end du kunne få. Så vil folk handle med dig igen, og de kommer til dig først."],
    ["beslut penge", "Tænk på nederlaget først. Brug mest tid på, hvad der sker, hvis det går galt, og hold gælden lav."]],
    ["Hvad sker der, hvis det går galt?", "Er der noget tilbage til den anden?", "Vent på det rigtige tidspunkt, og slå så til"], { wq: "" }],
  ["rtata", "Ratan Tata", "1937–2024", "Ledede Tata-koncernen", "bygger", ["Biografi: Thomas Mathew, Ratan Tata: A Life (2024)"], [
    ["beslut", "Tag beslutningen, og gør den så rigtig med det arbejde, der følger."],
    ["etik mening", "Firmaet findes for dem omkring det. Går det galt, så stil op selv, og hjælp de ramte uden at spørge juristen først."]],
    ["Hvem rammer det her?", "Beslut", "Gør det rigtigt med arbejdet bagefter"]],
  ["murthy", "Narayana Murthy", "f. 1946", "Medstifter af Infosys", "bygger", ["A Better India: A Better World (2009)"], [
    ["etik ledelse", "Er du i tvivl, så fortæl det. Åbenhed om dårlige tal køber mere tillid end gode undskyldninger."],
    ["beslut ledelse", "Lad fakta afgøre uenighed, ikke titel. Alle andre må komme med data."]],
    ["Hvad siger tallene?", "Hvem skal vide det nu?", "Sig det, før de spørger"], { wp: "N. R. Narayana Murthy", wq: "N. R. Narayana Murthy" }],
  ["semler", "Ricardo Semler", "f. 1959", "Ledede Semco i Brasilien", "raadgiver", ["Maverick (1993)", "The Seven-Day Weekend (2003)"], [
    ["ledelse", "Behandl ansatte som voksne: åbne regnskaber, fælles beslutninger og selvvalgte tider. Spørg hvorfor tre gange om hver regel."],
    ["ansaet ledelse", "Lad holdet være med til at vælge den nye, også når det er chefen."]],
    ["Hvorfor har vi den regel?", "Hvad sker der, hvis den forsvinder?", "Prøv det, og stol på folk"], { wq: "Ricardo Semler" }],
  ["fdennis", "Felix Dennis", "1947–2014", "Britisk bladudgiver", "raadgiver", ["How to Get Rich (2006)"], [
    ["start penge", "Ejerskabet er det, der gør forskellen. Hold fast i din andel, og giv den ikke væk for hurtige penge."],
    ["drift ansaet", "Lær at give opgaven fra dig til en, der er bedre end dig, og lad være med at blande dig."],
    ["mening penge", "Han skrev selv, at rigdommen kostede ham år, han ikke fik igen. Beslut på forhånd, hvornår du stopper."]],
    ["Hvor meget ejer jeg?", "Hvem kan gøre det her bedre end mig?", "Hvad koster det i livsår?"], { wq: "" }],
];
