// Over 200 store forretningsfolk og tænkere: hvad de har skrevet, og hvordan de tænkte.
// Hver tanke er gengivet kort med VORES egne ord ud fra deres udgivne bøger, breve og taler – det er ikke citater og må aldrig vises som citater.
// Felter: [id, navn, år, hvem, kategori, [værker], [[emner, tanke], …], { wq, wp, læs, obs }]
//   wq = side på Wikiquote (udsagn med kilde) · wp = side på Wikipedia, hvis den ikke hedder som navnet · laes = frit tilgængelig tekst · obs = forbehold
import { FLERE } from "./raadgivere-flere.js";
import { TAENKERE } from "./raadgivere-taenkere.js";
const G = (id) => `https://www.gutenberg.org/ebooks/${id}`, S = (q) => `https://www.gutenberg.org/ebooks/search/?query=${encodeURIComponent(q)}`;

const RAW = [
  // ---------------- Byggede store virksomheder ----------------
  ["rockefeller", "John D. Rockefeller", "1839–1937", "Grundlagde Standard Oil", "bygger", ["Random Reminiscences of Men and Events (1909)"], [
    ["drift pris", "Kend dine omkostninger ned til mindste del. Små besparelser, der gentages tusindvis af gange, afgør, hvem der tjener penge."],
    ["ledelse ansaet", "Evnen til at arbejde med mennesker er den mest værdifulde af alle. Betal for den, og bevar roen, når andre bliver hidsige."],
    ["penge invest", "Lad overskuddet arbejde i forretningen, før du bruger det på dig selv, og hold en reserve, så du kan købe, når andre er nødt til at sælge."]], { laes: G(17090) }],
  ["acarnegie", "Andrew Carnegie", "1835–1919", "Stålmagnat og filantrop", "bygger", ["The Gospel of Wealth (1889)", "Autobiography (1920)"], [
    ["fokus strategi", "Saml kræfterne om én ting, og bliv den bedste til den, i stedet for at sprede penge og opmærksomhed."],
    ["pris drift", "Hold øje med omkostningerne, så passer overskuddet sig selv. Priser svinger, men en lav omkostning er din egen."],
    ["ledelse ansaet", "Omgiv dig med folk, der er dygtigere end dig på hver deres felt, og lad dem få en del af gevinsten."]], { laes: S("Andrew Carnegie") }],
  ["ford", "Henry Ford", "1863–1947", "Gjorde bilen til hvermandseje", "bygger", ["My Life and Work (1922)"], [
    ["drift", "Spild er den største udgift. Gå hvert trin igennem, og fjern bevægelser, ventetid og materiale, som kunden ikke får noget ud af."],
    ["pris vaekst", "Sæt prisen ned, så flere kan være med, og tving så dig selv til at finde den billigere måde at producere på."],
    ["fejl", "En fiasko er en mulighed for at begynde igen med mere viden. Det eneste skammelige er at være bange for at prøve."]], { laes: G(7213), obs: "Udgav også antisemitiske skrifter. Kun hans tanker om produktion og drift er med her." }],
  ["barnum", "P.T. Barnum", "1810–1891", "Showmand og reklamepioner", "bygger", ["The Art of Money Getting (1880)"], [
    ["marketing", "Gør dit produkt kendt vedholdende. Reklame, der stopper efter ét forsøg, er næsten spildt, for folk skal se den mange gange."],
    ["penge", "Lev for mindre, end du tjener, og hold dig fra gæld til forbrug. Penge er en god tjener og en dårlig herre."],
    ["kunder", "Vær høflig og giv folk lidt mere, end de betalte for. En tilfreds kunde er den billigste reklame."]], { laes: G(8581) }],
  ["walton", "Sam Walton", "1918–1992", "Grundlagde Walmart", "bygger", ["Made in America (1992)"], [
    ["ledelse", "Del tallene og overskuddet med de ansatte. Folk, der ved, hvordan det går, og får del i det, opfører sig som ejere."],
    ["kunder", "Giv kunden lidt mere, end de venter, og stå ved fejl uden undskyldninger. Så kommer de igen."],
    ["pris drift", "Styr udgifterne bedre end konkurrenten. Så kan du begå mange fejl og stadig overleve."],
    ["strategi", "Besøg konkurrenterne, og lær af det, de gør godt. Brug ikke tid på det, de gør dårligt."]]],
  ["kroc", "Ray Kroc", "1902–1984", "Gjorde McDonald's til en kæde", "bygger", ["Grinding It Out (1977)"], [
    ["drift vaekst", "Gør opgaven så enkel og ens, at alle kan levere samme kvalitet hver gang. Først da kan den gentages mange steder."],
    ["fejl", "Det er aldrig for sent. Vedholdenhed slår talent, der giver op, og han var selv over 50, da det lykkedes."]], { wq: "Ray Kroc" }],
  ["disney", "Walt Disney", "1901–1966", "Skabte Disney", "bygger", ["Biografi: Neal Gabler, Walt Disney (2006)"], [
    ["kvalitet produkt", "Gør det så godt, at folk vil vise det til andre. Kvalitet i detaljer, kunden kun lige aner, skaber oplevelsen."],
    ["kreativ", "Skil drømmeren, realisten og kritikeren ad: først idéen uden bremser, så planen, og til sidst den hårde vurdering."]]],
  ["kamprad", "Ingvar Kamprad", "1926–2018", "Grundlagde IKEA", "bygger", ["En møbelhandlers testamente (1976)"], [
    ["pris produkt", "Begynd med prisen, almindelige mennesker kan betale, og design varen baglæns derfra."],
    ["drift penge", "Spild af ressourcer er en af de største fejl. En dyr løsning er som regel tegn på, at man ikke har tænkt nok."],
    ["fejl beslut", "Kun den, der sover, begår ingen fejl. Frygten for at tage fejl er bureaukratiets vugge, så beslut og ret til undervejs."]]],
  ["honda", "Soichiro Honda", "1906–1991", "Grundlagde Honda", "bygger", ["Biografi: Tetsuo Sakiya, Honda Motor (1982)"], [
    ["fejl innovation", "Succes er den lille del af arbejdet, der bliver tilbage efter mange forsøg, der slog fejl. Regn fejlene med i planen."],
    ["byg kvalitet", "Gå selv ned på gulvet, rør ved delen, og se problemet. Man kan ikke løse det fra et skrivebord."]]],
  ["morita", "Akio Morita", "1921–1999", "Medstifter af Sony", "bygger", ["Made in Japan (1986)"], [
    ["produkt innovation", "Spørg ikke altid markedet, hvad det vil have. Vis folk noget brugbart, de ikke vidste var muligt."],
    ["strategi marketing", "Byg dit eget navn, også når det koster ordrer nu. Den, der kun leverer til andres mærke, ejer ikke sin fremtid."]]],
  ["matsushita", "Konosuke Matsushita", "1894–1989", "Grundlagde Panasonic", "bygger", ["Not for Bread Alone (1984)"], [
    ["mening ledelse", "Et firma skal have en opgave, der er større end overskud. Overskuddet er samfundets kvittering for, at du er nyttig."],
    ["ledelse laering", "Lyt med et åbent sind, og spørg også dem med den laveste titel. De ser tit problemet først."]]],
  ["jobs", "Steve Jobs", "1955–2011", "Medstifter af Apple", "bygger", ["Stanford-talen (2005)", "Biografi: Walter Isaacson, Steve Jobs (2011)"], [
    ["fokus strategi", "Fokus er at sige nej til mange gode idéer, så de få vigtigste kan blive fremragende."],
    ["produkt", "Begynd med kundens oplevelse, og arbejd baglæns til teknikken. Enkelhed kræver mere arbejde end det indviklede."],
    ["mening", "Tiden er begrænset, så lev ikke efter andres forventninger. Punkterne kan først forbindes, når man ser tilbage."]]],
  ["gates", "Bill Gates", "f. 1955", "Medstifter af Microsoft", "bygger", ["Business @ the Speed of Thought (1999)", "The Road Ahead (1995)"], [
    ["kunder laering", "De mest utilfredse kunder er din bedste kilde til læring. Lad dårlige nyheder nå hurtigt frem til toppen."],
    ["drift innovation", "Automatisering af en god proces gør den bedre. Automatisering af en dårlig proces gør den bare hurtigere dårlig."],
    ["laering", "Læs bredt, og sæt faste perioder af til kun at tænke og læse."]]],
  ["bezos", "Jeff Bezos", "f. 1964", "Grundlagde Amazon", "bygger", ["Invent & Wander (2020)", "Aktionærbreve 1997–2020"], [
    ["kunder strategi", "Byg på det, der ikke ændrer sig: kunder vil altid have lavere pris, hurtigere levering og større udvalg."],
    ["beslut", "Skeln mellem døre, der kan åbnes igen, og døre, der ikke kan. Dem, der kan laves om, skal besluttes hurtigt med cirka 70 % af den viden, du ønsker dig."],
    ["beslut mening", "Forestil dig dig selv som 80-årig, og vælg det, du ville fortryde mindst."]]],
  ["musk", "Elon Musk", "f. 1971", "Tesla og SpaceX", "bygger", ["Biografi: Walter Isaacson, Elon Musk (2023)"], [
    ["innovation pris", "Tænk fra grunden: hvad koster råvarerne, og hvorfor koster det færdige så meget mere? Forskellen er det, der kan løses."],
    ["drift produkt", "Stil spørgsmål ved hvert krav, slet det unødvendige, forenkl, gør det hurtigere, og automatisér til sidst. Rækkefølgen er vigtig."]]],
  ["grove", "Andy Grove", "1936–2016", "Leder af Intel", "bygger", ["High Output Management (1983)", "Only the Paranoid Survive (1996)"], [
    ["ledelse drift", "En leders resultat er holdets resultat. Brug tiden dér, hvor én times indsats løfter mange andres arbejde."],
    ["strategi beslut", "Spørg: hvis vi blev skiftet ud i dag, hvad ville de nye ledere gøre? Gør det så selv."],
    ["ledelse", "Når nogen ikke leverer, er det enten evner eller motivation. Oplæring og opmuntring er lederens opgave, og de løser hver sit problem."]]],
  ["sloan", "Alfred P. Sloan", "1875–1966", "Leder af General Motors", "bygger", ["My Years with General Motors (1963)"], [
    ["beslut", "Er alle enige med det samme, så udsæt beslutningen, til nogen har fundet indvendingerne. Uenighed viser, hvad der er på spil."],
    ["ledelse vaekst", "Lad afdelinger styre sig selv i det daglige, men hold økonomi og retning samlet."]]],
  ["kelleher", "Herb Kelleher", "1931–2019", "Medstifter af Southwest Airlines", "bygger", ["Bog om firmaet: Freiberg, Nuts! (1996)"], [
    ["ansaet ledelse", "Ansæt efter holdning, og træn færdigheder. Behandl de ansatte godt, så behandler de kunderne godt."],
    ["strategi", "Vælg én enkel ting, du vil være kendt for, og mål hver idé på, om den støtter den."]]],
  ["branson", "Richard Branson", "f. 1950", "Grundlagde Virgin", "bygger", ["Losing My Virginity (1998)"], [
    ["start beslut", "Prøv det, men begræns tabet på forhånd. Han fik aftalt, at det første fly kunne leveres tilbage."],
    ["start kunder", "De bedste virksomheder begynder med noget, der irriterer dig selv som kunde."]]],
  ["dyson", "James Dyson", "f. 1947", "Opfinder af den poseløse støvsuger", "bygger", ["Against the Odds (1997)", "Invention: A Life (2021)"], [
    ["innovation fejl", "Lav én ændring ad gangen, og mål den. Han byggede over 5.000 prototyper, før den rigtige virkede."],
    ["produkt byg", "Den, der har konstrueret tingen, skal selv bruge den. Så opdager man det, tegningen skjuler."]]],
  ["lauder", "Estée Lauder", "1908–2004", "Grundlagde Estée Lauder", "bygger", ["Estée: A Success Story (1985)"], [
    ["salg marketing", "Lad kunden prøve. En vareprøve i hånden sælger bedre end en annonce, og begejstrede kunder fortæller det videre."],
    ["salg", "Vær selv til stede, hvor der sælges. Man lærer sine kunder at kende ved disken."]], { wp: "Estée_Lauder_(businesswoman)" }],
  ["marykay", "Mary Kay Ash", "1918–2001", "Grundlagde Mary Kay", "bygger", ["The Mary Kay Way (1984)"], [
    ["ledelse", "Behandl alle, som om de bar et usynligt skilt med ordene: få mig til at føle mig vigtig. Ros højt, og ret i enrum."],
    ["fokus", "Skriv hver aften de seks vigtigste ting til i morgen, og tag dem i rækkefølge."]]],
  ["walker", "Madam C.J. Walker", "1867–1919", "En af USA's første selvskabte kvindelige millionærer", "bygger", ["Biografi: A'Lelia Bundles, On Her Own Ground (2001)"], [
    ["start fejl", "Vent ikke på, at muligheden kommer. Rejs dig, og skab den, også når du starter uden penge og netværk."],
    ["salg vaekst", "Oplær dine sælgere, og giv dem deres egen indtægt. Så vokser firmaet gennem deres succes."]], { wp: "Madam_C._J._Walker", wq: "" }],
  ["blakely", "Sara Blakely", "f. 1971", "Grundlagde Spanx", "bygger", ["Interviews, bl.a. How I Built This (NPR, 2016)"], [
    ["fejl start", "Spørg hver uge: hvad mislykkedes for mig? Er svaret ingenting, har du ikke prøvet nok."],
    ["start produkt", "Hold idéen for dig selv, til du selv tror på den, og bed så om hjælp til at udføre den, ikke om lov."]], { wq: "" }],
  ["oprah", "Oprah Winfrey", "f. 1954", "Tv-vært og medieejer", "bygger", ["What I Know for Sure (2014)"], [
    ["kommunikation", "Alle, du taler med, vil vide: hørte du mig, og betød det, jeg sagde, noget? Svar på det først."],
    ["mening beslut", "Gør dig din hensigt klar, før du siger ja. Hvorfor gør du det?"]]],
  ["knight", "Phil Knight", "f. 1938", "Medstifter af Nike", "bygger", ["Shoe Dog (2016)"], [
    ["start fejl", "Sæt i gang, før du har alle svar, og bliv ved. Opgiv gerne en metode, men stop ikke op."],
    ["ledelse", "Sig til folk, hvad der skal nås, ikke hvordan. Så overrasker de dig."],
    ["vaekst penge", "Vækst sluger kontanter. Et firma kan sælge mere og mere og stadig være en uge fra at gå ned."]]],
  ["schultz", "Howard Schultz", "f. 1953", "Byggede Starbucks", "bygger", ["Pour Your Heart Into It (1997)"], [
    ["kunder produkt", "Sælg oplevelsen og fællesskabet, ikke kun varen. Det er sværere at kopiere."],
    ["ledelse", "Invester i medarbejderne først. Kunden får aldrig en bedre oplevelse, end de ansatte selv har."]]],
  ["chouinard", "Yvon Chouinard", "f. 1938", "Grundlagde Patagonia", "bygger", ["Let My People Go Surfing (2005)"], [
    ["kvalitet produkt", "Lav færre ting, der holder længere og kan repareres. Det bedste produkt er det, der er nyttigt og enkelt."],
    ["vaekst mening", "Voks ikke hurtigere, end at firmaet stadig er sig selv om hundrede år."]]],
  ["huang", "Jensen Huang", "f. 1963", "Medstifter af Nvidia", "bygger", ["Bog om firmaet: Stephen Witt, The Thinking Machine (2025)"], [
    ["strategi innovation", "Gå efter markeder, der endnu ikke findes, men hvor netop du er godt rustet, og vær der, før de bliver store."],
    ["fejl", "Modgang bygger karakter. Høje forventninger uden robusthed giver korte karrierer."]]],
  ["jackma", "Jack Ma", "f. 1964", "Grundlagde Alibaba", "bygger", ["Bog om firmaet: Duncan Clark, Alibaba (2016)"], [
    ["fejl", "Bliv ved, når det er sværest. De fleste giver op lige før, det vender, og han blev selv afvist igen og igen."],
    ["kunder ledelse", "Prioritér kunder først, medarbejdere som nummer to og ejere som nummer tre."]]],
  ["hastings", "Reed Hastings", "f. 1960", "Medstifter af Netflix", "bygger", ["No Rules Rules (2020)"], [
    ["ansaet ledelse", "Spørg: ville jeg kæmpe for at beholde denne medarbejder? Et mindre hold af dygtige slår et stort og blandet hold."],
    ["ledelse", "Giv ærlig tilbagemelding tit, og fjern regler i takt med, at du kan stole på folk."]]],
  ["catmull", "Ed Catmull", "f. 1945", "Medstifter af Pixar", "bygger", ["Creativity, Inc. (2014)"], [
    ["kreativ ledelse", "Alle første udkast er dårlige. Hold møder, hvor kritikken er ærlig, men hvor den, der ejer opgaven, selv bestemmer."],
    ["ansaet", "Giv en middelmådig idé til et godt hold, og de redder den. Omvendt går det galt, så vælg holdet først."]]],
  ["sinegal", "Jim Sinegal", "f. 1936", "Medstifter af Costco", "bygger", ["Omtalt i Harvard Business Review og årsrapporter"], [
    ["pris kunder", "Sæt et loft over din egen avance, og giv resten til kunden. Tillid til prisen er mere værd end en hurtig gevinst."],
    ["ansaet", "Betal over markedet. Lav udskiftning og dygtige folk er billigere end lave lønninger."]], { wp: "James_Sinegal", wq: "" }],
  ["kgraham", "Katharine Graham", "1917–2001", "Leder af The Washington Post", "bygger", ["Personal History (1997)"], [
    ["ledelse fejl", "Man vokser ind i rollen ved at tage den på sig. Spørg om hjælp, sig højt, hvad du ikke ved, og tag så beslutningen."],
    ["etik beslut", "Stå fast på princippet, også når det kan koste firmaet dyrt. Omdømmet bygges på netop de dage."]]],

  // ---------------- Danske ----------------
  ["larslarsen", "Lars Larsen", "1948–2019", "Grundlagde JYSK", "dansk", ["Go' daw, jeg hedder Lars Larsen (2004)"], [
    ["salg marketing", "Vær dig selv i reklamen, og giv et tilbud, folk forstår på et øjeblik. Jævnt sprog sælger."],
    ["vaekst drift", "Find en enkel model, der virker i én butik, og gentag den. Køb stort ind, og hold udgifterne nede."],
    ["ledelse", "Ordentlighed og en aftale, der holder, er grundlaget. Vis dine folk tillid, og ryk dem op indefra."]], { wq: "" }],
  ["apmoller", "A.P. Møller", "1876–1965", "Grundlagde rederiet Mærsk", "dansk", ["Biografi: Ove Hornby, Ved rettidig Omhu (1988)"], [
    ["beslut drift", "Rettidig omhu: forbered i dag det, du ved kan ramme i morgen. Tab, der kan undgås med omtanke, skal ikke ramme os."],
    ["etik", "Et ord er et ord. Et godt navn tager årtier at bygge og kan mistes på en eftermiddag."]], { wp: "A._P._Møller", wq: "" }],
  ["olekirk", "Ole Kirk Kristiansen", "1891–1958", "Snedker, der grundlagde LEGO", "dansk", ["LEGO-historien på lego.com"], [
    ["kvalitet byg", "Kun det bedste er godt nok. Han fik sin søn til at hente en ordre hjem igen, fordi den manglede et lag lak."],
    ["fejl start", "Da byggearbejdet forsvandt i krisen, brugte han håndværket til noget andet. Se på, hvad du kan, ikke på titlen."]], { wp: "Ole_Kirk_Christiansen", wq: "" }],
  ["kierkegaard", "Søren Kierkegaard", "1813–1855", "Filosof", "dansk", ["Enten – Eller (1843)", "Begrebet Angest (1844)", "Sygdommen til Døden (1849)"], [
    ["beslut mening", "Livet forstås baglæns, men må leves forlæns. Du får aldrig fuld vished før valget, så valget er selv en handling."],
    ["ro fejl", "Angst er frihedens svimmelhed: den viser, at der er en mulighed. Den er ikke et bevis på, at noget er galt."],
    ["ledelse kommunikation", "Vil du hjælpe et menneske, så find først ud af, hvor det er, og begynd der."]], {}],
  ["bohr", "Niels Bohr", "1885–1962", "Fysiker, Nobelpris 1922", "dansk", ["Atomfysik og menneskelig erkendelse (1957)"], [
    ["laering ledelse", "Skab et sted, hvor de yngste tør sige dig imod. Han tænkte ved at tale, spørge og lade sig rette."],
    ["beslut", "To beskrivelser, der ser ud til at modsige hinanden, kan begge være nødvendige for at forstå helheden."]]],
  ["piethein", "Piet Hein", "1905–1996", "Digter, matematiker og designer", "dansk", ["Gruk (fra 1940)"], [
    ["kreativ produkt", "Kunst og teknik er samme sag: at løse en opgave, der ikke kan formuleres klart, før den er løst."],
    ["fejl", "Fejl er vejen til klogskab. Tag fejl igen, men mindre og mindre hver gang."],
    ["produkt byg", "Når to parter vil have hver sin form, så find den tredje. Superellipsen løste striden mellem det runde og det firkantede."]], { wp: "Piet_Hein_(scientist)", wq: "Piet Hein" }],
  ["utzon", "Jørn Utzon", "1918–2008", "Arkitekt bag operahuset i Sydney", "dansk", ["Richard Weston: Utzon (2002)"], [
    ["byg", "Byg med gentagne dele, der kan sættes sammen på mange måder. Så får man både økonomi og variation."],
    ["byg kreativ", "Lær af naturen, stedet og håndværket. Se, hvordan lyset falder, før du tegner væggen."]], { wq: "" }],
  ["ajacobsen", "Arne Jacobsen", "1902–1971", "Arkitekt og designer", "dansk", ["Carsten Thau og Kjeld Vindum: Arne Jacobsen (1998)"], [
    ["byg produkt", "Proportionerne er det vigtigste. Få dem på plads først, så behøver huset ingen pynt."],
    ["byg kvalitet", "Tegn helheden: hus, trappe, håndtag og ske. Kvaliteten afgøres dér, hvor hånden rører."]], { wq: "" }],
  ["grundtvig", "N.F.S. Grundtvig", "1783–1872", "Digter, præst og folkeoplyser", "dansk", ["Skolen for Livet (1838)"], [
    ["laering", "Læring sker i levende samtale mellem mennesker, ikke ved udenadslære. Den skal kunne bruges i livet."],
    ["ledelse mening", "Oplys og myndiggør almindelige mennesker. Et samfund står stærkt, når få har for meget og færre for lidt."]], { wp: "N._F._S._Grundtvig", wq: "" }],
  ["blixen", "Karen Blixen", "1885–1962", "Forfatter", "dansk", ["Den afrikanske Farm (1937)", "Syv fantastiske Fortællinger (1935)"], [
    ["fejl", "Sorg og modgang bliver til at bære, når man kan gøre dem til en fortælling. Hun mistede farmen og begyndte forfra med at skrive."],
    ["kommunikation", "Vær tro mod historien. Lad fortællingen sige det, og undlad at forklare pointen."]], {}],

  // ---------------- Investorer ----------------
  ["buffett", "Warren Buffett", "f. 1930", "Investor, byggede Berkshire Hathaway", "investor", ["Breve til Berkshires aktionærer (1965–2024)"], [
    ["invest", "Køb en del af en god virksomhed, du forstår, til en fornuftig pris, og behold den længe. Aktien er et ejerskab, ikke en kurs."],
    ["invest beslut", "Hold dig inden for din kompetencecirkel. Det vigtige er ikke, hvor stor den er, men at du ved, hvor kanten går."],
    ["strategi", "Led efter en voldgrav: noget, der gør det svært for andre at tage dine kunder. Gør den bredere hvert år."],
    ["invest ro", "Vær forsigtig, når andre er grådige, og modig, når andre er bange. Lån aldrig til at spekulere for."],
    ["pris strategi", "Evnen til at hæve prisen uden at miste kunderne er det bedste tegn på en god forretning. Er du bange for ti procent mere, så gør først tilbuddet bedre."],
    ["etik", "Omdømmet tager 20 år at bygge og fem minutter at ødelægge. Tænker man på det, handler man anderledes."]], { laes: "https://www.berkshirehathaway.com/letters/letters.html" }],
  ["munger", "Charlie Munger", "1924–2023", "Buffetts partner i Berkshire", "investor", ["Poor Charlie's Almanack (2005)"], [
    ["beslut", "Vend problemet om. Spørg, hvad der med sikkerhed ville ødelægge det, og undgå så det."],
    ["laering beslut", "Saml tankemodeller fra mange fag. Har man kun en hammer, ligner alting et søm."],
    ["ledelse salg", "Se på, hvad folk får ud af det. Belønningen styrer adfærden mere end de pæne ord."],
    ["invest ro", "De store penge ligger i at vente, ikke i at handle. Få gode beslutninger er nok til et helt liv."]], { laes: "https://www.berkshirehathaway.com/" }],
  ["bgraham", "Benjamin Graham", "1894–1976", "Grundlagde værdiinvestering", "investor", ["The Intelligent Investor (1949)", "Security Analysis (1934)"], [
    ["invest", "Kræv en sikkerhedsmargin: køb så meget under værdien, at du kan tage fejl og stadig klare dig."],
    ["invest ro", "Markedet er en humørsyg makker, der hver dag tilbyder en pris. Brug hans tilbud, men lad ham ikke bestemme, hvad noget er værd."]]],
  ["lynch", "Peter Lynch", "f. 1944", "Forvaltede Magellan-fonden", "investor", ["One Up on Wall Street (1989)"], [
    ["invest", "Kan du ikke forklare på to minutter, hvorfor du ejer papiret, bør du ikke eje det."],
    ["invest", "Læg mærke til gode produkter i din egen hverdag, men regn på firmaet, før du køber."]]],
  ["bogle", "John C. Bogle", "1929–2019", "Grundlagde Vanguard", "investor", ["The Little Book of Common Sense Investing (2007)"], [
    ["invest penge", "Omkostninger æder afkastet. En bred og billig indeksfond, der får lov at ligge, slår de fleste aktive valg over tid."],
    ["mening penge", "Vid, hvornår du har nok. Den, der ikke ved det, risikerer det vigtige for det ligegyldige."]]],
  ["dalio", "Ray Dalio", "f. 1949", "Grundlagde Bridgewater", "investor", ["Principles (2017)"], [
    ["fejl laering", "Smerte plus eftertanke giver fremskridt. Skriv ned, hvad fejlen lærte dig, og gør det til en regel til næste gang."],
    ["beslut", "Find de klogeste, der er uenige med dig, og forstå deres grunde, før du beslutter."],
    ["invest", "Spred på ting, der ikke følges ad. Det sænker risikoen uden at koste afkast i samme grad."]]],
  ["marks", "Howard Marks", "f. 1946", "Medstifter af Oaktree", "investor", ["The Most Important Thing (2011)"], [
    ["invest", "En god vare til en for høj pris er en dårlig investering. Prisen afgør risikoen, ikke kun kvaliteten."],
    ["invest beslut", "Du kan ikke forudsige, men du kan forberede dig. Find ud af, hvor i svinget vi er, og tilpas risikoen."]], { wp: "Howard_Marks_(investor)", wq: "" }],
  ["naval", "Naval Ravikant", "f. 1974", "Medstifter af AngelList", "investor", ["The Almanack of Naval Ravikant (2020)"], [
    ["penge vaekst", "Man bliver ikke rig af at leje sin tid ud. Ej en del af noget, der tjener penge, mens du sover: et firma, kode eller indhold."],
    ["strategi laering", "Byg på din særlige viden, dét der føles som leg for dig og ligner arbejde for andre."],
    ["ro mening", "Et begær er en aftale med dig selv om at være utilfreds, til du får det. Vælg få."]], { wq: "", laes: "https://www.navalmanack.com/" }],
  ["taleb", "Nassim Nicholas Taleb", "f. 1960", "Risikoforsker og forfatter", "investor", ["The Black Swan (2007)", "Antifragile (2012)", "Skin in the Game (2018)"], [
    ["beslut invest", "Undgå ruin først. Et spil, der kan slå dig helt ud, er ikke værd at spille, uanset gennemsnittet."],
    ["fejl innovation", "Tag mange små chancer, hvor du kan tabe lidt og vinde meget. Så bliver uro en fordel."],
    ["etik beslut", "Lyt mest til dem, der selv betaler prisen, hvis de tager fejl."]]],

  // ---------------- Ledelse, salg og drift ----------------
  ["drucker", "Peter Drucker", "1909–2005", "Grundlagde moderne ledelseslære", "raadgiver", ["The Effective Executive (1967)", "The Practice of Management (1954)", "Innovation and Entrepreneurship (1985)"], [
    ["kunder strategi", "Formålet med en virksomhed er at skabe en kunde. Spørg: hvem er kunden, og hvad er værdi for ham?"],
    ["fokus", "Tid er den knappeste ressource. Skriv ned, hvor den går hen, skær det unyttige væk, og saml resten i store stykker."],
    ["drift fokus", "Der er intet så nytteløst som at gøre det effektivt, der slet ikke burde gøres."],
    ["ansaet ledelse", "Brug folks styrker, og gør svaghederne ligegyldige. Bed ikke om det, de ikke har."]]],
  ["deming", "W. Edwards Deming", "1900–1993", "Kvalitetsstyringens far", "raadgiver", ["Out of the Crisis (1986)"], [
    ["kvalitet drift", "De fleste fejl skyldes systemet, ikke medarbejderen. Ret processen, før du skælder ud."],
    ["drift laering", "Planlæg, udfør i lille skala, undersøg resultatet, og juster. Kør så ringen igen."],
    ["pris", "Køb ikke ind efter pris alene. Se på, hvad det koster i alt, og byg faste forhold til få leverandører."]]],
  ["ohno", "Taiichi Ohno", "1912–1990", "Skabte Toyotas produktionssystem", "raadgiver", ["Toyota Production System (1978)"], [
    ["drift", "Spørg hvorfor fem gange, til du når årsagen og ikke kun symptomet."],
    ["drift", "Stil dig, hvor arbejdet udføres, og se efter spild: ventetid, transport, lager, ekstra bevægelser og fejl, der skal laves om."]]],
  ["taylor", "Frederick W. Taylor", "1856–1915", "Videnskabelig arbejdsledelse", "raadgiver", ["The Principles of Scientific Management (1911)"], [
    ["drift", "Mål opgaven, find den bedste måde trin for trin, og lær alle den. Mavefornemmelse er en dyr standard."]], { wp: "Frederick_Winslow_Taylor", laes: G(6435), obs: "Kritiseret for at gøre arbejdet ensformigt. Brug metoden sammen med de ansatte, ikke imod dem." }],
  ["porter", "Michael Porter", "f. 1947", "Professor i strategi", "raadgiver", ["Competitive Strategy (1980)", "What Is Strategy? (1996)"], [
    ["strategi", "Strategi er at vælge, hvad du ikke gør. Vælg lav pris, det særlige eller en smal niche. Midt imellem taber man."],
    ["strategi pris", "Se på hele kampen om overskuddet: rivaler, nye konkurrenter, erstatninger, leverandører og kunder."]]],
  ["christensen", "Clayton Christensen", "1952–2020", "Professor, disruption", "raadgiver", ["The Innovator's Dilemma (1997)", "How Will You Measure Your Life? (2012)"], [
    ["produkt kunder", "Folk hyrer et produkt til at få en opgave løst. Find opgaven, så ved du, hvad du skal forbedre."],
    ["strategi innovation", "Store firmaer overser det billige og enkle, fordi deres bedste kunder ikke vil have det. Dér kan den lille komme ind."],
    ["familie mening", "Det er lettere at holde sine principper altid end næsten altid. Brug tid på familien, før det er akut."]]],
  ["collins", "Jim Collins", "f. 1958", "Forsker i holdbare virksomheder", "raadgiver", ["Good to Great (2001)", "Built to Last (1994)"], [
    ["ansaet", "Få de rigtige med i bussen først, og beslut så, hvor den skal køre hen."],
    ["strategi fokus", "Find dét, hvor tre ting mødes: det du brænder for, det du kan blive bedst til, og det der tjener penge."],
    ["vaekst", "Fremgang er et tungt svinghjul. Skub i samme retning hver dag, så kommer farten."]]],
  ["goldratt", "Eliyahu Goldratt", "1947–2011", "Teorien om flaskehalse", "raadgiver", ["The Goal (1984)"], [
    ["drift vaekst", "Hele systemet går kun så hurtigt som flaskehalsen. Find den, udnyt den fuldt, og lad alt andet følge dens takt."],
    ["drift", "Travlhed er ikke fremgang. En time sparet et sted, der ikke er flaskehals, er ingenting værd."]]],
  ["ries", "Eric Ries", "f. 1978", "Lean Startup", "raadgiver", ["The Lean Startup (2011)"], [
    ["start produkt", "Byg den mindste udgave, der kan give dig et rigtigt svar fra rigtige kunder. Mål det, og lær af det."],
    ["start beslut", "Aftal på forhånd, hvilket tal der betyder fortsæt, og hvilket der betyder skift kurs."]], { wq: "" }],
  ["thiel", "Peter Thiel", "f. 1967", "Medstifter af PayPal", "raadgiver", ["Zero to One (2014)"], [
    ["strategi start", "Begynd med et lille marked, du kan dominere, og udvid derfra. Konkurrence æder overskuddet."],
    ["start innovation", "Spørg: hvilken vigtig sandhed er få enige med dig om? Dér ligger de nye virksomheder."]]],
  ["pgraham", "Paul Graham", "f. 1964", "Medstifter af Y Combinator", "raadgiver", ["Hackers & Painters (2004)", "Essays på paulgraham.com"], [
    ["start produkt", "Lav noget, folk vil have. Hellere hundrede, der elsker det, end en million, der synes, det er fint nok."],
    ["start salg", "Gør i starten det, der ikke kan skaleres: hent kunderne én for én, og giv dem urimeligt god service."]], { wp: "Paul_Graham_(programmer)", laes: "https://paulgraham.com/articles.html" }],
  ["gerber", "Michael E. Gerber", "f. 1936", "Små virksomheders systemer", "raadgiver", ["The E-Myth Revisited (1995)"], [
    ["drift vaekst", "Arbejd på virksomheden, ikke kun i den. Byg den, som om den skulle kopieres 5.000 gange."],
    ["drift ledelse", "Skriv ned, hvordan hver opgave gøres rigtigt, så resultatet ikke afhænger af én dygtig person, heller ikke dig."]], { wp: "Michael_Gerber_(non-fiction_writer)", wq: "" }],
  ["covey", "Stephen R. Covey", "1932–2012", "Personlig effektivitet", "raadgiver", ["The 7 Habits of Highly Effective People (1989)"], [
    ["fokus", "Sæt det vigtige, der ikke haster, i kalenderen først. Ellers fylder det, der haster, det hele."],
    ["kommunikation forhandling", "Forstå først den anden, og sørg så for selv at blive forstået."],
    ["mening beslut", "Begynd med slutningen: hvad skal være sandt, når du er færdig?"]], { wp: "Stephen_Covey", wq: "Stephen Covey" }],
  ["dcarnegie", "Dale Carnegie", "1888–1955", "Forfatter om menneskekundskab", "raadgiver", ["How to Win Friends and Influence People (1936)"], [
    ["kommunikation salg", "Interessér dig oprigtigt for andre, husk navnet, og lad dem tale om sig selv."],
    ["ledelse kommunikation", "Kritik får folk til at forsvare sig. Begynd med ærlig ros, og nævn dine egne fejl, før du retter andres."],
    ["ro", "Tænk det værste igennem, accepter det, og forbedr det så roligt derfra."]]],
  ["cialdini", "Robert Cialdini", "f. 1945", "Psykolog, forsker i påvirkning", "raadgiver", ["Influence (1984)"], [
    ["salg marketing", "Folk siger lettere ja, når de har fået noget først, ser andre som dem gøre det, og stoler på den, der spørger."],
    ["salg etik", "Brug kun knaphed og anmeldelser, der er sande. Falske signaler koster tilliden bagefter."]]],
  ["ogilvy", "David Ogilvy", "1911–1999", "Reklamemand", "raadgiver", ["Confessions of an Advertising Man (1963)", "Ogilvy on Advertising (1983)"], [
    ["marketing", "Langt de fleste læser kun overskriften, så læg løftet dér. Fakta sælger bedre end store ord."],
    ["marketing kunder", "Kunden er ikke dum. Skriv, som om det var et menneske, du holder af."],
    ["marketing", "Gør dit hjemmearbejde. Kend produktet til bunds, før du skriver en linje."]]],
  ["hopkins", "Claude C. Hopkins", "1866–1932", "Pioner i målbar reklame", "raadgiver", ["Scientific Advertising (1923)", "My Life in Advertising (1927)"], [
    ["marketing", "Reklame er salg på tryk. Test to udgaver i det små, og brug kun flere penge på den, der sælger."],
    ["marketing salg", "Vær præcis. Et nøjagtigt tal bliver troet, mens billigst og bedst bliver overhørt."]], { wq: "" }],
  ["godin", "Seth Godin", "f. 1960", "Marketingtænker", "raadgiver", ["Purple Cow (2003)", "This Is Marketing (2018)"], [
    ["marketing", "Vær værd at nævne. Det sikre og gennemsnitlige er usynligt."],
    ["marketing start", "Find den mindste gruppe, der er stor nok til at leve af, og lav det kun til dem."]]],
  ["voss", "Chris Voss", "f. 1957", "Tidligere gidselforhandler i FBI", "raadgiver", ["Never Split the Difference (2016)"], [
    ["forhandling", "Sæt ord på modpartens følelse, og vent. Folk flytter sig, når de føler sig forstået."],
    ["forhandling pris", "Spørg roligt: hvordan skal jeg kunne gøre det? Så løser de selv problemet, uden at du siger nej."]], { wq: "", wp: "Christopher_Voss" }],
  ["fisher", "Roger Fisher", "1922–2012", "Forhandlingsforsker på Harvard", "raadgiver", ["Getting to Yes (1981, med William Ury)"], [
    ["forhandling", "Skil personen fra problemet, og forhandl om interesserne bag kravene, ikke om standpunkterne."],
    ["forhandling beslut", "Kend dit bedste alternativ, før du går ind. Det afgør, hvornår du skal gå."]], { wp: "Roger_Fisher_(academic)", wq: "" }],
  ["hormozi", "Alex Hormozi", "f. 1989", "Iværksætter og forfatter", "raadgiver", ["$100M Offers (2021)", "$100M Leads (2023)"], [
    ["salg pris", "Gør tilbuddet så godt, at det føles dumt at sige nej: større resultat, mere sikkert, hurtigere og med mindre besvær."],
    ["pris salg", "Konkurrér på værdi og ikke på at være billigst. En højere pris giver råd til at levere bedre, og så kommer de rigtige kunder."],
    ["salg marketing", "Mangler du kunder, så øg antallet af henvendelser markant, før du ændrer alt andet."]], { wq: "" }],
  ["clear", "James Clear", "f. 1986", "Forfatter om vaner", "raadgiver", ["Atomic Habits (2018)"], [
    ["vaner", "Du falder ned på niveauet af dine systemer. Gør vanen tydelig, let og tilfredsstillende, og begynd med to minutter."],
    ["vaner mening", "Byg vanen på, hvem du vil være. Hver gentagelse er en stemme på den person."]], { wq: "" }],
  ["newport", "Cal Newport", "f. 1982", "Datalog og forfatter", "raadgiver", ["Deep Work (2016)"], [
    ["fokus", "Beskyt blokke uden afbrydelser. Evnen til at koncentrere sig om noget svært er blevet sjælden og derfor værdifuld."],
    ["fokus", "Planlæg dagen i blokke, og luk den med en fast afslutning, så hovedet også holder fri."]], { wq: "" }],
  ["sinek", "Simon Sinek", "f. 1973", "Forfatter om ledelse", "raadgiver", ["Start with Why (2009)", "Leaders Eat Last (2014)"], [
    ["mening marketing", "Folk køber ikke kun det, du laver, men hvorfor du laver det. Begynd dér."],
    ["ledelse", "En leder sørger for, at folk er trygge. Så bruger de kræfterne på opgaven og ikke på at passe på sig selv."]]],

  // ---------------- Tænkere ----------------
  ["franklin", "Benjamin Franklin", "1706–1790", "Bogtrykker, opfinder og statsmand", "taenker", ["Autobiography (1791)", "The Way to Wealth (1758)"], [
    ["vaner", "Vælg få dyder, arbejd med én ad gangen, og sæt et mærke hver aften, når det ikke lykkedes."],
    ["penge", "Pas på de små udgifter. En lille læk kan sænke et stort skib."],
    ["beslut", "Skriv for og imod i to kolonner over nogle dage, og streg det ud, der vejer lige tungt."]], { laes: G(148) }],
  ["aurelius", "Marcus Aurelius", "121–180", "Romersk kejser og stoiker", "taenker", ["Selvbetragtninger (ca. 170–180)"], [
    ["ro fejl", "Det, der står i vejen, bliver vejen. Brug forhindringen som materiale til næste skridt."],
    ["ro", "Du styrer dine egne vurderinger, ikke begivenhederne. Det er dommen om sagen, der gør ondt."],
    ["ro ledelse", "Regn om morgenen med at møde vrisne og utaknemmelige mennesker, og beslut, at de ikke skal ændre dig."]], { laes: G(2680) }],
  ["seneca", "Seneca", "ca. 4 f.v.t.–65", "Romersk filosof", "taenker", ["Breve til Lucilius", "Om livets korthed"], [
    ["fokus mening", "Livet er langt nok, men vi ødsler det bort. Vogt over din tid, som du vogter over dine penge."],
    ["ro", "Vi lider oftere i forestillingen end i virkeligheden. Spørg, hvad der faktisk er sket."],
    ["penge", "Lev nogle dage med det billigste, og spørg: var det dette, jeg frygtede?"]], { wp: "Seneca_the_Younger", wq: "Seneca the Younger", laes: S("Seneca") }],
  ["epiktet", "Epiktet", "ca. 50–135", "Slave, der blev filosof", "taenker", ["Håndbog i livets kunst (Encheiridion)"], [
    ["ro", "Del alt i to: det du bestemmer over, og det du ikke bestemmer over. Læg alle kræfter i det første."],
    ["laering ro", "Vil du blive bedre, så find dig i at se uvidende ud, mens du lærer."]], { wp: "Epictetus", wq: "Epictetus", laes: S("Epictetus") }],
  ["sokrates", "Sokrates", "ca. 470–399 f.v.t.", "Filosof i Athen", "taenker", ["Kendt gennem Platons dialoger, bl.a. Forsvarstalen"], [
    ["laering beslut", "Spørg, til det er klart, hvad ordene betyder. At vide, hvad man ikke ved, er begyndelsen."],
    ["mening etik", "Undersøg dit eget liv. Det er værre at gøre uret end at lide uret."]], { wp: "Socrates", wq: "Socrates", laes: S("Plato Apology") }],
  ["aristoteles", "Aristoteles", "384–322 f.v.t.", "Filosof", "taenker", ["Den nikomacheiske etik", "Retorikken"], [
    ["vaner", "Vi bliver det, vi gør gentagne gange. Mod og retfærdighed læres ved at handle modigt og retfærdigt."],
    ["kommunikation", "Overbevis på tre måder: vær troværdig, ram følelsen, og hav et klart argument."],
    ["beslut etik", "Det rigtige ligger ofte mellem for meget og for lidt, og midten er forskellig fra sag til sag."]], { wp: "Aristotle", wq: "Aristotle", laes: S("Aristotle") }],
  ["konfucius", "Konfucius", "551–479 f.v.t.", "Kinesisk tænker", "taenker", ["Samtalerne (Analekterne)"], [
    ["ledelse etik", "Led ved eksemplet. Er lederen selv ordentlig, følger folk uden ordrer."],
    ["laering", "Lær af alle, du går sammen med: følg det gode, og ret det dårlige hos dig selv."],
    ["familie etik", "Orden begynder hjemme. Gør ikke mod andre, hvad du ikke selv vil udsættes for."]], { wp: "Confucius", wq: "Confucius", laes: S("Confucius Analects") }],
  ["laozi", "Laozi", "6. årh. f.v.t. (usikkert)", "Ophav til Daodejing", "taenker", ["Daodejing"], [
    ["ro ledelse", "Den bedste leder mærkes knap. Når arbejdet er gjort, siger folk: det gjorde vi selv."],
    ["vaner start", "Den lange rejse begynder under fødderne. Tag det svære, mens det endnu er let."]], { wq: "Laozi", laes: S("Lao Tzu Tao Te Ching") }],
  ["suntzu", "Sun Tzu", "ca. 500 f.v.t.", "Kinesisk strateg", "taenker", ["Krigskunsten"], [
    ["strategi", "Kend både modstanderen og dig selv. Den største sejr er den, der ikke kræver kamp."],
    ["strategi forhandling", "Undgå det stærke punkt, og gå efter det svage. Vælg selv tid og sted."]], { wq: "Sun Tzu", laes: G(132) }],
  ["machiavelli", "Niccolò Machiavelli", "1469–1527", "Statsmand og forfatter", "taenker", ["Fyrsten (1532)"], [
    ["ledelse strategi", "Intet er sværere end at indføre nyt. De gamle vindere er imod, og de nye er kun lunkne venner, så planlæg modstanden."],
    ["ledelse ansaet", "Man bedømmer en leder på de folk, han vælger. Beløn dem, der siger dig sandheden."]], { laes: S("Machiavelli Prince") }],
  ["musashi", "Miyamoto Musashi", "ca. 1584–1645", "Sværdkæmper og forfatter", "taenker", ["De fem ringes bog (ca. 1645)"], [
    ["laering vaner", "Øv dig, til det sidder i kroppen. Kan du én ting til bunds, forstår du mange andre."],
    ["fokus", "Gør intet, der ikke er til nytte. Hav blik for rytmen, og bryd modstanderens."]]],
  ["montaigne", "Michel de Montaigne", "1533–1592", "Opfandt essayet", "taenker", ["Essays (1580)"], [
    ["laering ro", "Spørg: hvad ved jeg egentlig? Skriv om dig selv for at opdage, hvad du mener."],
    ["mening", "Hold en stue for dig selv i hovedet, hvor hverken arbejde eller andres meninger får adgang."]], { laes: S("Montaigne Essays") }],
  ["smith", "Adam Smith", "1723–1790", "Grundlagde nationaløkonomien", "taenker", ["Nationernes velstand (1776)", "Teorien om de moralske følelser (1759)"], [
    ["drift", "Del arbejdet op, så hver bliver dygtig til sin del. Det løfter resultatet mere end at løbe hurtigere."],
    ["salg pris", "Tal til den andens egen fordel, ikke til hans velvilje. En handel holder, når begge vinder."]], { laes: S("Adam Smith Wealth of Nations") }],
  ["davinci", "Leonardo da Vinci", "1452–1519", "Kunstner og opfinder", "taenker", ["Notesbøgerne"], [
    ["kreativ laering", "Se efter selv, og tegn det, du ser. Erfaringen er læremesteren, ikke autoriteten."],
    ["byg innovation", "Kombinér fag. Vandets strøm forklarer håret, og knoglen forklarer kranen."]], { laes: S("Leonardo da Vinci Notebooks") }],
  ["darwin", "Charles Darwin", "1809–1882", "Naturforsker", "taenker", ["Arternes oprindelse (1859)", "Autobiography (1887)"], [
    ["beslut laering", "Skriv straks det ned, der taler imod din idé. Det glemmer man hurtigere end det, der støtter den."],
    ["vaner", "Små ændringer, der får lov at lægge sig oven på hinanden længe nok, giver store resultater."]], { laes: S("Charles Darwin") }],
  ["thoreau", "Henry David Thoreau", "1817–1862", "Forfatter", "taenker", ["Walden (1854)"], [
    ["mening penge", "Prisen på en ting er den mængde liv, du giver for den. Regn udgifter om til timer."],
    ["ro fokus", "Forenkl. Hold regnskabet på en tommelfingernegl."]], { laes: S("Thoreau Walden") }],
  ["lincoln", "Abraham Lincoln", "1809–1865", "USA's 16. præsident", "taenker", ["Taler og breve"], [
    ["ledelse ansaet", "Sæt rivaler med forskellige syn i samme rum, og brug deres uenighed."],
    ["ro kommunikation", "Skriv det vrede brev, og læg det i skuffen. Han lod flere ligge usendte."]], { laes: S("Abraham Lincoln") }],
  ["nightingale", "Florence Nightingale", "1820–1910", "Sygeplejens grundlægger og statistiker", "taenker", ["Notes on Nursing (1859)"], [
    ["drift kommunikation", "Mål det, og vis tallene, så ingen kan overse dem. Hendes diagram over dødsårsager ændrede hærens hospitaler."],
    ["drift kvalitet", "Rent, luftigt og ordnet er ikke pynt, men det, der virker. Sørg for, at det også sker, når du ikke er der."]], { laes: S("Florence Nightingale Notes on Nursing") }],
  ["douglass", "Frederick Douglass", "ca. 1818–1895", "Tidligere slave, taler og forfatter", "taenker", ["Narrative of the Life of Frederick Douglass (1845)"], [
    ["laering fejl", "Lær dig selv det, andre ikke vil lære dig. Læsning var hans vej til frihed."],
    ["fejl", "Uden kamp ingen fremgang. Den, der vil have høsten, må også pløje."]], { laes: S("Frederick Douglass") }],
  ["edison", "Thomas Edison", "1847–1931", "Opfinder", "taenker", ["Biografi: Edmund Morris, Edison (2019)"], [
    ["innovation fejl", "Hvert forsøg, der ikke virker, fjerner en mulighed og er derfor et resultat. Bliv ved, og skriv alt ned."],
    ["innovation salg", "Opfind kun det, nogen vil købe. Salget er beviset på, at det er nyttigt."]]],
  ["tesla", "Nikola Tesla", "1856–1943", "Opfinder og ingeniør", "taenker", ["My Inventions (1919)"], [
    ["innovation byg", "Byg maskinen færdig i hovedet, og ret den dér, før du bruger materialer."],
    ["penge innovation", "Hans liv er også en advarsel: en genial idé uden en god aftale gør andre rige."]]],
  ["curie", "Marie Curie", "1867–1934", "Fysiker og kemiker, to Nobelpriser", "taenker", ["Selvbiografiske noter (1923)"], [
    ["ro laering", "Det, vi frygter, skal forstås. Mere viden giver mindre frygt."],
    ["fejl vaner", "Fremgang er hverken hurtig eller let. Hav tålmodighed, og tro på, at du er skabt til noget."]]],
  ["einstein", "Albert Einstein", "1879–1955", "Fysiker, Nobelpris 1921", "taenker", ["Mein Weltbild (1934)", "Ideas and Opinions (1954)"], [
    ["kreativ innovation", "Forestil dig situationen, før du regner. Tankeeksperimentet viser, hvilket spørgsmål der er det rigtige."],
    ["laering", "Bevar nysgerrigheden, og gør det så enkelt som muligt, men ikke enklere."]]],
  ["feynman", "Richard Feynman", "1918–1988", "Fysiker, Nobelpris 1965", "taenker", ["Surely You're Joking, Mr. Feynman! (1985)"], [
    ["laering kommunikation", "Forklar det med enkle ord til en begynder. Dér, hvor du går i stå, har du ikke forstået det."],
    ["beslut etik", "Du må ikke narre dig selv, og du er den letteste at narre. Fortæl også det, der kunne vælte resultatet."]]],
  ["eisenhower", "Dwight D. Eisenhower", "1890–1969", "General og præsident", "taenker", ["Crusade in Europe (1948)"], [
    ["fokus", "Skil det vigtige fra det, der haster. De to er sjældent det samme."],
    ["strategi ledelse", "Planen holder sjældent, men arbejdet med at planlægge gør dig klar til det uventede."]]],
  ["mandela", "Nelson Mandela", "1918–2013", "Frihedskæmper og præsident", "taenker", ["Long Walk to Freedom (1994)"], [
    ["forhandling ledelse", "Lær modpartens sprog og historie. Man slutter fred med modstandere, ikke med venner."],
    ["ro fejl", "Mod er ikke fravær af frygt, men at handle alligevel. Bitterhed holder dig selv fanget."]]],
  ["frankl", "Viktor Frankl", "1905–1997", "Psykiater, overlevede koncentrationslejrene", "taenker", ["Psykologi og eksistens (1946)"], [
    ["mening fejl", "Den, der har et hvorfor, kan bære næsten ethvert hvordan. Mening findes i en opgave, i et menneske eller i måden at bære det svære på."],
    ["ro", "Når du ikke kan ændre situationen, kan du stadig vælge din holdning til den."]]],
  ["kahneman", "Daniel Kahneman", "1934–2024", "Psykolog, Nobelpris i økonomi 2002", "taenker", ["Thinking, Fast and Slow (2011)", "Noise (2021)"], [
    ["beslut", "Skønnet er for optimistisk. Se på, hvordan det gik for lignende projekter, og begynd med det tal."],
    ["beslut", "Lad som om det er gået helt galt om et år, og skriv hvorfor. Så opdager du risikoen nu."],
    ["pris salg", "Et tab føles cirka dobbelt så stærkt som en gevinst. Husk det, både når du sælger, og når du selv vælger."]]],
  ["dweck", "Carol Dweck", "f. 1946", "Psykolog", "taenker", ["Mindset (2006)"], [
    ["laering fejl", "Sig ikke endnu i stedet for kan ikke. Evner vokser med øvelse, god strategi og hjælp."],
    ["familie", "Ros barnets indsats og måde at gribe det an på, ikke at det er klogt. Så tør det prøve noget svært."]], { wq: "" }],
];

export const KATEGORIER = [["bygger", "Virksomhedsbyggere"], ["dansk", "Danske"], ["investor", "Investorer"], ["raadgiver", "Ledelse, salg og drift"], ["taenker", "Tænkere"], ["kriger", "Hærførere og opdagere"]];
export const PERSONER = [...RAW, ...[...FLERE, ...TAENKERE].map(([a, b, c, d, e, f, g, , x]) => [a, b, c, d, e, f, g, x])].map(([id, navn, aar, hvem, kat, vaerker, tanker, x = {}]) => ({
  id, navn, aar, hvem, kat, vaerker, tanker: tanker.map(([e, t]) => ({ emner: e.split(" "), t })),
  wq: x.wq === "" ? "" : (x.wq || navn), wiki: "https://en.wikipedia.org/wiki/Special:Search?go=Go&search=" + encodeURIComponent((x.wp || navn).replaceAll("_", " ")), laes: x.laes || "", obs: x.obs || "", al: x.al || null,
}));
