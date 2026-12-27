// Store tænkere, hærførere og opdagere gennem tiden. Samme regler som i raadgivere.js: vores egne ord, ikke citater.
// Fra hærførerne bruges måden at tænke på – overblik, forberedelse, forsyning, mod og ro – ikke volden. Forbehold står i obs.
// [id, navn, år, hvem, kategori, [værker], [[emner, tanke], …], [tankegangens trin], { al: andre navne, wp, wq, obs }]
export const TAENKERE = [
  // ---------------- Hærførere, søfolk og strateger ----------------
  ["alexander", "Alexander den Store", "356–323 f.v.t.", "Konge af Makedonien og hærfører", "kriger", ["Arrian: Alexanders felttog"], [
    ["strategi beslut", "Find det punkt, det hele hænger på, og sæt alt ind dér. Falder det, falder resten af sig selv."],
    ["ledelse", "Gå selv forrest i det svære, og kend dine folk ved navn. De følger den, der deler risikoen."]],
    ["Hvad er modstandens midtpunkt?", "Hvordan når jeg det hurtigst?", "Går jeg selv forrest?"], { al: [], wp: "Alexander the Great", wq: "Alexander the Great", obs: "Hans felttog kostede utallige liv, og riget faldt fra hinanden, fordi han ikke havde sikret en afløser." }],
  ["hannibal", "Hannibal", "247–ca. 183 f.v.t.", "Hærfører fra Karthago", "kriger", ["Livius og Polybios om den anden puniske krig"], [
    ["strategi innovation", "Kom ad den vej, alle anser for umulig. Overraskelsen er det halve af styrken."],
    ["strategi", "Lad den stærkere løbe frem, og luk ham inde fra siderne. En stor modstanders tyngde kan vendes mod ham selv."],
    ["strategi beslut", "Han vandt slagene, men ikke krigen. Spørg altid, hvad sejren skal bruges til."]],
    ["Hvilken vej regner ingen med?", "Hvor er den stærke ubeskyttet?", "Hvad gør jeg dagen efter sejren?"], { wq: "Hannibal" }],
  ["fabius", "Fabius Maximus", "ca. 280–203 f.v.t.", "Romersk feltherre, der trættede Hannibal", "kriger", ["Plutark: Fabius Maximus"], [
    ["strategi ro", "Tag ikke kampen på den stærkes betingelser. Hold dig tæt på, undgå slaget, og lad tiden slide ham op."],
    ["ledelse ro", "Tål at blive kaldt fej, mens planen virker. Ros i dag er mindre værd end at stå her om et år."]],
    ["Hvem arbejder tiden for?", "Hvilken kamp kan jeg undgå?", "Hold ud, til styrkeforholdet vender"], { al: [], wp: "Quintus Fabius Maximus Verrucosus", wq: "" }],
  ["scipio", "Scipio Africanus", "236–183 f.v.t.", "Romersk feltherre, der slog Hannibal", "kriger", ["Polybios' Historie"], [
    ["laering strategi", "Lær af den, der slog dig. Han studerede Hannibals metode, øvede sine folk i den og brugte den imod ham."],
    ["forhandling strategi", "Behandl den tabende part godt. Venner, du vinder bagefter, sparer dig for næste krig."]],
    ["Hvad gjorde de bedre end os?", "Øv det, til vi kan det", "Flyt kampen derhen, hvor de er svage"], { wq: "Scipio Africanus" }],
  ["caesar", "Julius Cæsar", "100–44 f.v.t.", "Romersk feltherre og statsmand", "kriger", ["Gallerkrigen"], [
    ["beslut drift", "Hastighed er en styrke i sig selv. Vær fremme, før de andre er færdige med at tale om det."],
    ["kommunikation ledelse", "Fortæl selv historien, kort og klart, mens den sker. Ellers fortæller andre den."]],
    ["Hvad vinder jeg på at komme først?", "Beslut, og ryk", "Fortæl enkelt, hvad der skete"], { al: ["cæsar", "caesar", "julius caesar"], wp: "Julius Caesar", wq: "Julius Caesar", obs: "Hans krig i Gallien kostede enorme lidelser, og hans greb om magten gjorde det af med republikken og ham selv." }],
  ["djengis", "Djengis Khan", "ca. 1162–1227", "Samlede mongolerne", "kriger", ["Mongolernes hemmelige historie"], [
    ["ansaet ledelse", "Forfrem efter evner og troskab, ikke efter slægt. Han gjorde en tidligere fjende til en af sine bedste folk, fordi manden var ærlig."],
    ["drift kommunikation", "Byg hurtige veje for nyheder. Den, der ved det først, kan handle først."]],
    ["Hvem er dygtigst, uanset baggrund?", "Hvor hurtigt når nyheden frem til mig?", "Del holdet i små enheder, der kan selv"], { al: ["genghis khan", "dsjengis khan"], wp: "Genghis Khan", wq: "Genghis Khan", obs: "Hans hære slog hele byer ihjel. Kun måden at organisere og vælge folk på er med her." }],
  ["saladin", "Saladin", "1137–1193", "Sultan og hærfører", "kriger", ["Baha ad-Din: Saladins levned"], [
    ["etik forhandling", "Hold dit ord, også over for modstanderen. Hans ry for mildhed åbnede porte, som magt ikke kunne."],
    ["strategi ledelse", "Saml dine egne, før du møder de andre. Splid indadtil er farligere end fjenden udadtil."]],
    ["Er vi enige indbyrdes?", "Hvad har jeg lovet?", "Hvordan vil de huske, at jeg vandt?"], { wq: "Saladin" }],
  ["jeanne", "Jeanne d'Arc", "ca. 1412–1431", "Fransk bondepige, der førte en hær", "kriger", ["Retssagens protokoller (1431)"], [
    ["ledelse mening", "En klar tro på opgaven kan rejse et modløst hold, også når du hverken har titel eller erfaring."],
    ["fejl beslut", "Vent ikke på, at nogen udpeger dig. Bed om lov igen og igen, og vis det så i handling."]],
    ["Hvad er opgaven i én sætning?", "Hvem skal jeg overbevise først?", "Vis det i handling"], { al: ["jeanne darc"], wp: "Joan of Arc", wq: "Joan of Arc" }],
  ["tokugawa", "Tokugawa Ieyasu", "1543–1616", "Samlede Japan", "kriger", ["Biografi: A.L. Sadler, The Maker of Modern Japan (1937)"], [
    ["strategi ro", "Tålmodighed er en plan. Bevar kræfterne, mens de andre slider hinanden op, og vær klar, når det vender."],
    ["ledelse strategi", "Byg ordningen, så den holder uden dig. Hans varede i over 250 år."]],
    ["Skal det ske nu?", "Hvem bruger deres kræfter imens?", "Hvordan holder det, når jeg er væk?"], { wq: "" }],
  ["frederik2", "Frederik den Store af Preussen", "1712–1786", "Konge og hærfører", "kriger", ["Instruktion til sine generaler (1747)"], [
    ["strategi fokus", "Den, der vil forsvare alt, forsvarer ingenting. Vælg det, der ikke må falde, og opgiv resten."],
    ["vaner ledelse", "Øv det enkle, til det sidder. Under pres falder folk tilbage på det, de har trænet."]],
    ["Hvad må ikke falde?", "Hvad kan jeg give slip på?", "Er vi øvet i det, vi skal?"], { al: ["frederik den store"], wp: "Frederick the Great", wq: "Frederick II of Prussia" }],
  ["napoleon", "Napoleon Bonaparte", "1769–1821", "Fransk kejser og hærfører", "kriger", ["Hans breve og optegnelser fra Sankt Helena"], [
    ["drift strategi", "Forsyningen afgør slaget. Tæl brød, sko og vej, før du tegner pile på kortet."],
    ["fokus strategi", "Vær stærkest på det afgørende sted i det afgørende øjeblik, også hvis du er svagere i alt."],
    ["beslut vaekst", "Felttoget mod Rusland viser prisen for ikke at stoppe i tide. Sæt grænsen, før du vinder."]],
    ["Hvor og hvornår afgøres det?", "Har vi forsyninger til at nå frem og hjem igen?", "Hvor stopper jeg?"], { al: ["napoleon"], wq: "Napoleon", obs: "Hans krige kostede millioner af liv, og han genindførte slaveriet i kolonierne." }],
  ["wellington", "Hertugen af Wellington", "1769–1852", "Britisk feltherre, slog Napoleon ved Waterloo", "kriger", ["Hans depecher (Dispatches)"], [
    ["drift", "Se terrænet selv, og sørg for mad og sko. De kedelige ting vinder."],
    ["strategi beslut", "Brug livet på at gætte, hvad der er bag den næste bakke. Forestil dig, hvad de andre gør lige nu."]],
    ["Har jeg selv set stedet?", "Hvad er bag bakken?", "Er det kedelige i orden?"], { al: ["wellington"], wp: "Arthur Wellesley, 1st Duke of Wellington", wq: "Arthur Wellesley, 1st Duke of Wellington" }],
  ["nelson", "Horatio Nelson", "1758–1805", "Britisk admiral", "kriger", ["Breve og depecher"], [
    ["ledelse kommunikation", "Gennemgå planen med dine folk på forhånd, så de selv kan handle, når røgen lægger sig, og ingen kan se signalerne."],
    ["beslut", "Er du i tvivl midt i det, så gør det, der bringer dig tættest på målet."]],
    ["Kender alle målet?", "Hvad gør de, hvis de ikke kan få fat i mig?", "Stol på dem, og gå tæt på"], { al: ["admiral nelson", "lord nelson"], wq: "Horatio Nelson", wp: "Horatio Nelson, 1st Viscount Nelson" }],
  ["clausewitz", "Carl von Clausewitz", "1780–1831", "Preussisk general og teoretiker", "kriger", ["Om krig (1832)"], [
    ["strategi drift", "Alt er enkelt på papiret, men det enkle er svært i praksis. Regn med gnidning, og læg luft ind."],
    ["strategi mening", "Midlet skal tjene målet. Glemmer du, hvorfor du kæmper, fortsætter kampen for sin egen skyld."],
    ["beslut", "Du får kun halve og modstridende oplysninger. Hold fast i det første grundige skøn, til noget tungt taler imod."]],
    ["Hvad er målet bag målet?", "Hvor kommer gnidningen?", "Hvor er tyngdepunktet?"], {}],
  ["moltke", "Helmuth von Moltke", "1800–1891", "Preussisk generalstabschef", "kriger", ["Instruktioner for større troppeførere (1869)"], [
    ["strategi beslut", "Planlæg nøje til den første dag, og derefter i muligheder. Virkeligheden svarer igen."],
    ["ledelse", "Skriv, hvad der skal nås og hvorfor, og lad manden på stedet bestemme hvordan."]],
    ["Hvad skal ske den første dag?", "Hvilke tre retninger kan det tage?", "Hvem bestemmer på stedet?"], { wp: "Helmuth von Moltke the Elder", wq: "Helmuth von Moltke the Elder" }],
  ["grant", "Ulysses S. Grant", "1822–1885", "General i den amerikanske borgerkrig og præsident", "kriger", ["Personal Memoirs (1885)"], [
    ["ro fejl", "Den anden er lige så bange for dig, som du er for ham. Tænk på det, før du vender om."],
    ["fejl strategi", "Efter et dårligt slag gik andre tilbage. Han gik videre frem. Tab af en dag er ikke tab af sagen."]],
    ["Hvad frygter modparten?", "Hvad er det næste skridt frem?", "Skriv ordren, så den ikke kan misforstås"], { al: ["general grant"], wq: "Ulysses S. Grant" }],
  ["gwashington", "George Washington", "1732–1799", "Hærfører og USA's første præsident", "kriger", ["Breve og afskedstalen (1796)"], [
    ["strategi fejl", "Hold hæren samlet. Du behøver ikke vinde hver gang, så længe du stadig er der, når den anden giver op."],
    ["etik ledelse", "Giv magten fra dig til tiden. Det skaber mere tillid end alt, hvad du gjorde med den."]],
    ["Hvad skal overleve for enhver pris?", "Kan vi vente os til sejren?", "Hvornår skal jeg selv træde til side?"], { al: [], wq: "George Washington", obs: "Ejede selv slaver." }],
  ["churchill", "Winston Churchill", "1874–1965", "Britisk premierminister under 2. verdenskrig", "kriger", ["The Second World War (1948–53)"], [
    ["kommunikation fejl", "Sig sandheden om, hvor slemt det er, og vis samtidig, at det kan lade sig gøre."],
    ["ledelse drift", "Bed om det på én side. Sæt en rød mærkat på det, der skal ske i dag."],
    ["ro fejl", "Hav noget, der bruger hovedet på en anden måde. Han malede og murede for at holde tungsindet nede."]],
    ["Hvad er den hårde sandhed?", "Hvad skal ske i dag?", "Sig det kort, og med håb"], { obs: "Omstridt for sit syn på kolonierne og sin rolle under hungersnøden i Bengalen i 1943." }],
  ["patton", "George S. Patton", "1885–1945", "Amerikansk general", "kriger", ["War as I Knew It (1947)"], [
    ["beslut drift", "En god plan, der føres ud med kraft nu, slår en perfekt plan i næste uge."],
    ["ledelse", "Fortæl folk, hvad der skal gøres, og lad dem overraske dig med, hvordan de gør det."]],
    ["Er planen god nok?", "Hvad kan vi gøre i dag?", "Giv målet videre, og slip det"], { al: ["general patton"], obs: "Blev fjernet fra sin post, efter at han slog soldater med krigstraumer." }],
  ["marshall", "George C. Marshall", "1880–1959", "Amerikansk stabschef, bag Marshallplanen", "kriger", ["Biografi: Forrest Pogue, George C. Marshall (1963–87)"], [
    ["ansaet ledelse", "Før bog over dygtige folk, du møder, længe før du får brug for dem."],
    ["ledelse beslut", "Lad være med at bekæmpe problemet. Afgør det, og kom videre."],
    ["forhandling strategi", "Hjælp den, der ligger ned, på benene igen. Det giver bedre naboer og kunder end hævn."]],
    ["Hvem er den rigtige til det her?", "Hvad skal afgøres nu?", "Hvad skaber fred bagefter?"], { al: ["general marshall"], wp: "George C. Marshall", wq: "George Marshall" }],
  ["boyd", "John Boyd", "1927–1997", "Jagerpilot og strateg", "kriger", ["Patterns of Conflict (foredrag)"], [
    ["strategi beslut", "Se, forstå, beslut, handl, og begynd forfra. Den, der kommer hurtigst rundt, bestemmer kampen."],
    ["laering beslut", "Riv dit billede af verden ned, når det ikke passer længere, og byg et nyt af stumperne."],
    ["etik mening", "Vælg, om du vil være noget eller udrette noget. Det er sjældent samme vej."]],
    ["Hvad ser jeg lige nu?", "Hvad har ændret sig siden sidst?", "Handl småt, og se igen"], { al: ["john boyd"], wp: "John Boyd (military strategist)", wq: "John Boyd (military strategist)" }],
  ["shackleton", "Ernest Shackleton", "1874–1922", "Polarforsker, fik hele sit mandskab hjem", "kriger", ["South (1919)"], [
    ["fejl beslut", "Når målet er tabt, så sæt straks et nyt. Skibet gik ned, og fra den dag var opgaven at få alle hjem."],
    ["ledelse ro", "Hold humør og rutiner i gang, og hold de sure tæt på dig selv, så de ikke smitter."]],
    ["Er det gamle mål dødt?", "Hvad er det nye?", "Hvordan har hver enkelt det i dag?"], { al: ["shackleton"], wq: "Ernest Shackleton" }],
  ["amundsen", "Roald Amundsen", "1872–1928", "Kom først til Sydpolen", "kriger", ["Sydpolen (1912)"], [
    ["drift strategi", "Sejren venter den, der har alt i orden. Uheld er tit bare manglende forberedelse."],
    ["laering", "Lær af dem, der allerede bor i forholdene. Han lærte om hunde og tøj hos inuitterne og ikke af lærebøger."],
    ["vaner drift", "Gå den samme afstand hver dag, også når vejret er godt. Jævnt tempo slår ryk."]],
    ["Hvem kan det allerede?", "Hvad kan gå galt, og hvad har vi med til det?", "Hold samme tempo hver dag"], { al: ["amundsen"], wq: "Roald Amundsen" }],
  ["tordenskjold", "Peter Tordenskiold", "1690–1720", "Dansk-norsk søhelt", "kriger", ["Biografi: Dan H. Andersen, Mandsmod og kongegunst (2004)"], [
    ["strategi innovation", "Er du den lille, så vær hurtig, fræk og velunderrettet. Han slog til, hvor fjenden følte sig sikker."],
    ["strategi", "Fortællingen siger, at han lod de samme soldater gå rundt om hjørnet, så de lignede mange. Husk at spørge, om du selv ser det samme to gange."]],
    ["Hvor føler de sig for sikre?", "Hvad ved vi, som de ikke tror, vi ved?", "Slå til hurtigt, og kom væk igen"], { al: ["tordenskjold", "tordenskiold"], wp: "Peter Tordenskjold", wq: "" }],
  ["nielsjuel", "Niels Juel", "1629–1697", "Dansk admiral, vandt i Køge Bugt", "kriger", ["Slaget i Køge Bugt (1677)"], [
    ["strategi beslut", "Bryd ind i rækken, når den går i stykker. Han ventede på åbningen og udnyttede den straks."],
    ["laering", "Lær faget hos de bedste ude, før du skal lede hjemme."]],
    ["Hvor går deres orden i stykker?", "Er vi klar i det øjeblik?", "Udnyt åbningen helt"], { al: [], wq: "" }],
  ["margrete1", "Margrete 1.", "1353–1412", "Samlede Norden i Kalmarunionen", "kriger", ["Biografi: Vivian Etting, Margrete den Første (1986)"], [
    ["forhandling strategi", "Aftaler og tålmodighed samlede tre riger. Lad de andre få æren, når du får indholdet."],
    ["ledelse drift", "Sæt dine egne pålidelige folk på de vigtige poster, og hold selv øje med pengene."]],
    ["Hvad har de hver især brug for?", "Hvilken aftale samler dem?", "Hvem passer på den i hverdagen?"], { al: ["margrete den første", "dronning margrete 1"], wp: "Margaret I of Denmark", wq: "" }],

  // ---------------- Filosoffer og tænkere ----------------
  ["platon", "Platon", "ca. 428–348 f.v.t.", "Filosof i Athen", "taenker", ["Staten", "Symposion"], [
    ["laering beslut", "Vi ser tit kun skyggerne på væggen. Vend dig om, og spørg, hvad der kaster dem."],
    ["ledelse", "Den, der er bange for at blive styret af dårligere folk, må selv tage ansvaret."]],
    ["Er det her sagen selv eller et billede af den?", "Hvad er det bedste eksempel, der kunne findes?", "Hvor langt er vi fra det?"], { wp: "Plato", wq: "Plato" }],
  ["heraklit", "Heraklit", "ca. 500 f.v.t.", "Græsk filosof", "taenker", ["Fragmenter"], [
    ["mening strategi", "Alt flyder. Du står aldrig i den samme flod to gange, så spørg, hvad der er ændret siden sidst."]],
    ["Hvad er i bevægelse her?", "Hvilken modsætning driver det?", "Følg strømmen, før den vender"], { wp: "Heraclitus", wq: "Heraclitus" }],
  ["epikur", "Epikur", "341–270 f.v.t.", "Græsk filosof", "taenker", ["Brev til Menoikeus"], [
    ["mening penge", "Skil det nødvendige fra det, du bare gerne vil have. Venner, ro og tid til at tænke koster lidt."],
    ["ro", "Det gode er let at skaffe, og det slemme kan bæres. Meget af frygten er for noget, der ikke er her."]],
    ["Er det nødvendigt eller bare rart?", "Hvad koster det i ro?", "Hvem vil jeg dele det med?"], { wp: "Epicurus", wq: "Epicurus" }],
  ["diogenes", "Diogenes", "ca. 412–323 f.v.t.", "Græsk filosof, der boede i en krukke", "taenker", ["Diogenes Laertios' filosofhistorie"], [
    ["mening penge", "Jo mindre du skal bruge, jo sværere er du at presse. Frihed er at kunne sige nej."],
    ["etik", "Sig sandheden ligeud, også til den mægtige."]],
    ["Hvad gør jeg kun for at blive set?", "Hvad kan jeg undvære?", "Sig det ligeud"], { al: ["diogenes fra sinope"], wp: "Diogenes", wq: "Diogenes of Sinope" }],
  ["cicero", "Cicero", "106–43 f.v.t.", "Romersk taler og statsmand", "taenker", ["Om pligterne", "Om venskabet"], [
    ["kommunikation", "En tale skal belære, behage og bevæge. Mangler én af dem, flytter den ingen."],
    ["etik", "Det nyttige og det rigtige strider kun mod hinanden for den, der ser for kort frem."]],
    ["Hvad er sagens kerne?", "Hvad vil modparten sige?", "Svar på det, før han når det"], {}],
  ["ibnkhaldun", "Ibn Khaldun", "1332–1406", "Historiker og samfundstænker", "taenker", ["Muqaddimah (1377)"], [
    ["ledelse vaekst", "Sammenhold skaber fremgang, og velstand slider på sammenholdet. Tredje generation glemmer, hvad det kostede."],
    ["beslut", "Tro ikke på en beretning, før du har spurgt, om den overhovedet kan passe."]],
    ["Hvad binder os sammen?", "Hvad er vi begyndt at tage for givet?", "Kan tallet overhovedet passe?"], { wq: "Ibn Khaldun" }],
  ["fbacon", "Francis Bacon", "1561–1626", "Filosof bag den eksperimentelle metode", "taenker", ["Novum Organum (1620)", "Essays (1597)"], [
    ["laering beslut", "Begynder du med vished, ender du i tvivl. Begynder du med tvivl, kan du ende med at vide noget."],
    ["laering", "Kend dine egne skævheder: slægtens, dine egne, sprogets og de vedtagne sandheders."]],
    ["Hvad vil jeg gerne tro?", "Hvad viser forsøget?", "Hvilke tilfælde passer ikke?"], { al: ["francis bacon"], wq: "Francis Bacon" }],
  ["descartes", "René Descartes", "1596–1650", "Filosof og matematiker", "taenker", ["Om metoden (1637)"], [
    ["beslut laering", "Tvivl på alt, der kan betvivles, og byg op igen fra det, der står tilbage."],
    ["beslut drift", "Del problemet op i så små stykker, at hvert kan løses. Begynd med det letteste, og tjek til sidst, at intet mangler."]],
    ["Hvad ved jeg helt sikkert?", "Del det op", "Saml det igen, og tjek for huller"], { al: ["descartes"] }],
  ["pascal", "Blaise Pascal", "1623–1662", "Matematiker og tænker", "taenker", ["Tanker (1670)"], [
    ["beslut", "Vej ikke kun, hvor sandsynligt det er, men også hvor meget der står på spil, hvis du tager fejl."],
    ["ro", "Mange ulykker kommer af, at man ikke kan sidde stille i et rum."]],
    ["Hvad vinder jeg, hvis jeg har ret?", "Hvad mister jeg, hvis jeg tager fejl?", "Vælg det, der tåler begge dele"], { al: ["blaise pascal"] }],
  ["spinoza", "Baruch Spinoza", "1632–1677", "Filosof og linsesliber", "taenker", ["Etikken (1677)"], [
    ["ro", "Prøv at forstå, i stedet for at le, græde eller blive vred. En følelse, du forstår, har mindre magt."],
    ["mening etik", "Hold fast i friheden til at tænke selv, også når det koster stillingen."]],
    ["Hvad er årsagen?", "Hvad følger nødvendigvis af den?", "Hvad kan jeg så gøre frit?"], {}],
  ["voltaire", "Voltaire", "1694–1778", "Forfatter og oplysningsmand", "taenker", ["Candide (1759)"], [
    ["mening fokus", "Pas din have. Når verden er for stor, så gør det nyttige, der ligger lige for."],
    ["produkt drift", "Lad ikke det perfekte stå i vejen for det gode."]],
    ["Er det sandt, eller lyder det bare pænt?", "Hvad er godt nok?", "Gør det nyttige i dag"], {}],
  ["hume", "David Hume", "1711–1776", "Skotsk filosof", "taenker", ["Undersøgelse om den menneskelige forstand (1748)"], [
    ["beslut", "Lad troen følge beviset. Jo mere utroligt noget er, jo stærkere skal beviset være."],
    ["beslut laering", "At det altid er gået sådan, beviser ikke, at det går sådan i morgen."]],
    ["Hvad har jeg faktisk set?", "Er det årsag eller bare rækkefølge?", "Hvor stærkt er beviset?"], {}],
  ["kant", "Immanuel Kant", "1724–1804", "Tysk filosof", "taenker", ["Grundlæggelse af sædernes metafysik (1785)", "Hvad er oplysning? (1784)"], [
    ["etik", "Gør kun det, du kunne ønske, at alle gjorde i samme situation. Og brug aldrig et menneske bare som et middel."],
    ["laering", "Hav mod til at bruge din egen forstand uden at lade andre tænke for dig."]],
    ["Hvad hvis alle gjorde det?", "Bliver nogen kun brugt?", "Kan jeg sige min grund højt?"], { al: ["immanuel kant"] }],
  ["goethe", "Johann Wolfgang von Goethe", "1749–1832", "Forfatter og naturforsker", "taenker", ["Faust (1808–32)", "Maksimer og refleksioner"], [
    ["laering vaner", "Det er ikke nok at vide, man må også bruge det. Det er ikke nok at ville, man må også gøre det."],
    ["ledelse familie", "Mød folk, som om de allerede var det, de kan blive. Så hjælper du dem derhen."]],
    ["Hvad ved jeg allerede nok om?", "Begynd i dag", "Se det hele menneske"], { al: ["goethe"] }],
  ["schopenhauer", "Arthur Schopenhauer", "1788–1860", "Tysk filosof", "taenker", ["Livsvisdom (1851)"], [
    ["ro mening", "Det, du er, betyder mere for din lykke end det, du har, og det, andre synes. Pas på helbredet og roen først."],
    ["familie ledelse", "Vi er som pindsvin i kulden: for tæt på stikker vi, for langt væk fryser vi. Find afstanden."]],
    ["Handler det om mig eller om andres mening?", "Hvad undgår jeg af smerte?", "Find den rette afstand"], {}],
  ["mill", "John Stuart Mill", "1806–1873", "Filosof og økonom", "taenker", ["Om frihed (1859)"], [
    ["beslut laering", "Den, der kun kender sin egen side af sagen, kender ikke meget til den. Kunne du forsvare modpartens syn, så han nikkede?"],
    ["mening", "Spørg ikke hele tiden, om du er lykkelig. Gå efter noget andet, og lad lykken komme undervejs."]],
    ["Hvad er modpartens stærkeste argument?", "Kan han genkende det?", "Hvad er så tilbage af mit?"], { al: ["john stuart mill", "stuart mill"] }],
  ["emerson", "Ralph Waldo Emerson", "1803–1882", "Amerikansk essayist", "taenker", ["Self-Reliance (1841)"], [
    ["mening start", "Stol på din egen tanke, før en anden siger den, og du ærgrer dig over at have tiet."],
    ["laering", "Alle, du møder, er dig overlegen i noget. Lær dét af dem."]],
    ["Hvad mener jeg selv?", "Hvad holder mig fra at sige det?", "Gør det, og stå ved det"], { wq: "Ralph Waldo Emerson" }],
  ["nietzsche", "Friedrich Nietzsche", "1844–1900", "Tysk filosof", "taenker", ["Således talte Zarathustra (1883–85)", "Den muntre videnskab (1882)"], [
    ["mening beslut", "Ville du leve det her igen og igen for altid? Er svaret nej, så skal noget laves om."],
    ["fejl mening", "Elsk også det svære i din egen historie. Det er en del af det, der formede dig."]],
    ["Ville jeg vælge det igen?", "Hvis værdier følger jeg?", "Skab mine egne, og lev efter dem"], { obs: "Hans tekster blev efter hans død forvansket og misbrugt af nazisterne. Han tog selv afstand fra antisemitisme." }],
  ["wjames", "William James", "1842–1910", "Psykolog og filosof", "taenker", ["The Principles of Psychology (1890)", "Pragmatism (1907)"], [
    ["vaner", "Gør vanen automatisk så tidligt som muligt, og tillad ingen undtagelser, før den sidder fast."],
    ["ro vaner", "Handling og følelse følges ad. Opfør dig, som du gerne vil have det, så kommer følelsen tit efter."],
    ["beslut", "Spørg, hvilken forskel det gør i praksis, om det ene eller det andet er sandt."]],
    ["Hvilken forskel gør det i praksis?", "Hvad kan jeg gøre nu?", "Gentag det uden undtagelser"], { al: ["william james"] }],
  ["jung", "Carl Gustav Jung", "1875–1961", "Psykiater", "taenker", ["Erindringer, drømme, tanker (1961)"], [
    ["ro laering", "Det, der irriterer dig mest hos andre, kan vise dig noget om dig selv."],
    ["mening", "Du er ikke det, der skete for dig, men det, du vælger at blive."]],
    ["Hvorfor rammer det mig så hårdt?", "Hvilken side af mig selv vil jeg ikke se?", "Hvad kan jeg lære af den?"], { al: ["carl jung", "cg jung"], wp: "Carl Jung", wq: "Carl Jung" }],
  ["russell", "Bertrand Russell", "1872–1970", "Filosof og matematiker, Nobelpris 1950", "taenker", ["The Conquest of Happiness (1930)"], [
    ["ro mening", "Bekymring over dig selv bliver mindre, når interesserne bliver større end dig selv."],
    ["beslut", "Dæmp de lette meninger. Bliver du vred over at blive modsagt, er din grund måske svag."]],
    ["Hvad er fakta, og hvad siger de?", "Hvad ville jeg gerne have, var sandt?", "Skil de to ad"], { al: ["bertrand russell"] }],
  ["popper", "Karl Popper", "1902–1994", "Videnskabsfilosof", "taenker", ["Logik der Forschung (1934)", "Det åbne samfund og dets fjender (1945)"], [
    ["beslut innovation", "Led efter det, der kan vælte din idé, ikke efter det, der støtter den. Én sort svane er nok."],
    ["fejl drift", "Ret i små skridt, du kan gøre om. Store omvæltninger skjuler, hvad der gik galt."]],
    ["Hvad ville bevise, at jeg tager fejl?", "Prøv netop dét", "Ret, og prøv igen"], { al: ["karl popper"] }],
  ["arendt", "Hannah Arendt", "1906–1975", "Politisk tænker", "taenker", ["Menneskets vilkår (1958)", "Eichmann i Jerusalem (1963)"], [
    ["etik", "Det slemme sker ofte, fordi almindelige folk holder op med at tænke og bare følger med. Stop op, og spørg, hvad du er med til."],
    ["start mening", "Mennesker kan begynde på noget nyt. Et løfte og en tilgivelse gør, at det kan lade sig gøre sammen."]],
    ["Hvad er jeg med til her?", "Hvem taler ingen om?", "Hvad kan jeg selv begynde på?"], {}],
  ["beauvoir", "Simone de Beauvoir", "1908–1986", "Filosof og forfatter", "taenker", ["Det andet køn (1949)"], [
    ["mening beslut", "Meget af det, du kalder din natur, er noget, andre har lært dig. Så kan det også læres om."]],
    ["Hvem har bestemt, at det skal være sådan?", "Hvad ville jeg vælge frit?", "Tag ansvaret for det valg"], { al: ["de beauvoir"] }],
  ["camus", "Albert Camus", "1913–1960", "Forfatter, Nobelpris 1957", "taenker", ["Sisyfos-myten (1942)", "Pesten (1947)"], [
    ["mening vaner", "Der kommer måske aldrig et færdigt svar på, hvad det hele skal til for. Gør arbejdet ordentligt alligevel, og find glæden i det."],
    ["etik fejl", "Når det brænder på, handler det om at gøre sit arbejde anstændigt."]],
    ["Hvad er min del af det?", "Gør det ordentligt i dag", "Giv plads til glæden imens"], {}],
  ["gandhi", "Mahatma Gandhi", "1869–1948", "Leder af Indiens frihedskamp", "taenker", ["Historien om mine eksperimenter med sandheden (1927)"], [
    ["ledelse etik", "Lev selv det, du beder andre om. Midlet former målet, så brug kun midler, du kan stå ved."],
    ["strategi forhandling", "Vælg en enkel handling, alle kan være med i, og som modparten ikke har et godt svar på. Han gik til havet efter salt."]],
    ["Gør jeg det selv?", "Hvad er den enkle handling?", "Hold fast uden had"], { al: ["gandhi"], wq: "Mahatma Gandhi", obs: "Kritiseret for tidlige nedladende udtalelser om sorte i Sydafrika." }],
  ["mlk", "Martin Luther King", "1929–1968", "Leder af den amerikanske borgerretsbevægelse", "taenker", ["Why We Can't Wait (1964)"], [
    ["kommunikation ledelse", "Beskriv det sted, I skal hen, så tydeligt, at folk kan se sig selv i det."],
    ["strategi forhandling", "Saml fakta, forhandl, forbered dine egne, og læg så pres på. Den rækkefølge giver retten på din side."]],
    ["Hvad er fakta?", "Har vi prøvet at forhandle?", "Hvilket billede samler folk?"], { al: ["luther king", "martin luther king jr"], wp: "Martin Luther King Jr.", wq: "Martin Luther King, Jr." }],
  ["tolstoj", "Lev Tolstoj", "1828–1910", "Russisk forfatter", "taenker", ["Krig og fred (1869)", "Ivan Iljitjs død (1886)"], [
    ["mening ro", "De to stærkeste krigere er tid og tålmodighed."],
    ["mening familie", "Spørg, mens der er tid: hvad hvis hele mit liv har været indrettet forkert? Så kan du nå at lave det om."]],
    ["Hvem er det vigtigste menneske? Det, jeg står overfor", "Hvad er vigtigst nu?", "Begynd med at ændre mig selv"], { al: ["tolstoj", "tolstoy"], wp: "Leo Tolstoy", wq: "Leo Tolstoy" }],

  // ---------------- Videnskab, opfindelser og kunst ----------------
  ["arkimedes", "Arkimedes", "ca. 287–212 f.v.t.", "Matematiker og opfinder", "taenker", ["Om flydende legemer"], [
    ["innovation drift", "Find vægtstangen: det sted, hvor en lille kraft flytter noget stort."],
    ["kreativ", "Slip opgaven, når du har arbejdet hårdt med den. Løsningen kommer tit, mens du laver noget andet."]],
    ["Hvor er omdrejningspunktet?", "Hvor lang skal stangen være?", "Tryk dér, og kun dér"], { wp: "Archimedes", wq: "Archimedes" }],
  ["galilei", "Galileo Galilei", "1564–1642", "Fysiker og astronom", "taenker", ["Dialog om de to store verdenssystemer (1632)"], [
    ["beslut laering", "Mål det, der kan måles, og gør det måleligt, der endnu ikke er det."],
    ["etik", "Autoritet gør ikke noget sandt. Kig selv i kikkerten."]],
    ["Kan det måles?", "Har nogen kigget efter?", "Tro på det, du ser, frem for titlen"], { al: ["galilei", "galileo"], wq: "Galileo Galilei" }],
  ["tycho", "Tycho Brahe", "1546–1601", "Dansk astronom", "taenker", ["De nova stella (1573)"], [
    ["kvalitet laering", "Mål bedre end alle andre, og bliv ved i årevis. Hans tal gjorde Keplers opdagelse mulig."],
    ["drift innovation", "Byg selv de instrumenter, der ikke findes, og kend deres fejl."]],
    ["Hvor nøjagtigt er tallet?", "Hvad er instrumentets fejl?", "Mål igen i morgen"], { al: ["tycho brahe"], wq: "Tycho Brahe" }],
  ["newton", "Isaac Newton", "1643–1727", "Fysiker og matematiker", "taenker", ["Principia (1687)"], [
    ["laering fokus", "Hold opgaven for øje hele tiden, til den langsomt lysner. Udholdenhed ligner geni udefra."],
    ["laering", "Byg videre på dem, der gik forud. Står du på skuldrene af andre, ser du længere."],
    ["invest", "Selv han tabte stort på en aktieboble. Klogskab på ét felt beskytter dig ikke på et andet."]],
    ["Hvad er de færreste årsager, der kan forklare det?", "Hvem har allerede løst en del?", "Bliv ved opgaven"], { al: ["isaac newton"], wq: "Isaac Newton" }],
  ["romer", "Ole Rømer", "1644–1710", "Målte som den første lysets hastighed", "taenker", ["Opdagelsen af lysets tøven (1676)"], [
    ["beslut laering", "Når et tal afviger lidt hver gang, så smid det ikke væk. Afvigelsen er måske selve opdagelsen."],
    ["drift", "Brug videnskaben i hverdagen. Han satte orden på mål, vægt, gadebelysning og vandforsyning."]],
    ["Hvad passer ikke helt?", "Er der et mønster i afvigelsen?", "Hvad kan det bruges til i praksis?"], { al: ["ole rømer"], wq: "" }],
  ["oersted", "H.C. Ørsted", "1777–1851", "Opdagede elektromagnetismen", "taenker", ["Aanden i Naturen (1850)"], [
    ["innovation laering", "Den forberedte ser det, andre kalder tilfældigt. Han så kompasnålen dreje og vidste, at det betød noget."],
    ["laering ledelse", "Gør viden til noget, håndværkere og fabrikker kan bruge."]],
    ["Hvad skete der uventet?", "Kan det gentages?", "Hvem kan få gavn af det?"], { al: ["hans christian ørsted"], wp: "Hans Christian Ørsted", wq: "" }],
  ["hcandersen", "H.C. Andersen", "1805–1875", "Digter", "taenker", ["Eventyr (fra 1835)", "Mit Livs Eventyr (1855)"], [
    ["kommunikation", "Fortæl det, som man taler til et barn. Lad tingene selv sige, hvad de er."],
    ["fejl mening", "At føle sig forkert kan betyde, at du er blandt de forkerte. Giv det tid, og find dine egne."],
    ["etik ledelse", "Når alle roser kejserens klæder, så lyt til den, der siger, at han ingen har på."]],
    ["Hvad ville et barn sige om det?", "Hvilken lille ting fortæller hele historien?", "Sig det enkelt"], { al: ["hans christian andersen"], wp: "Hans Christian Andersen", wq: "Hans Christian Andersen" }],
  ["lovelace", "Ada Lovelace", "1815–1852", "Skrev et af de første computerprogrammer", "taenker", ["Noter til den analytiske maskine (1843)"], [
    ["innovation kreativ", "Se ud over det, maskinen er bygget til. Kan den regne med tal, kan den også arbejde med musik og billeder."],
    ["drift innovation", "Maskinen gør kun det, vi kan forklare den. Skriv trinnene ned, så ser du selv hullerne."]],
    ["Hvad kunne værktøjet også bruges til?", "Kan jeg skrive trinnene ned?", "Hvor ofte gentages de?"], { al: ["ada lovelace"], wq: "Ada Lovelace" }],
  ["turing", "Alan Turing", "1912–1954", "Matematiker og kodebryder", "taenker", ["Computing Machinery and Intelligence (1950)"], [
    ["innovation drift", "Byg en maskine til det, der er for stort for hænder. Udeluk det umulige først, så er der mindre tilbage at prøve."],
    ["innovation", "Vi kan kun se et kort stykke frem, men dér er der nok at gå i gang med."]],
    ["Kan spørgsmålet stilles, så det kan prøves?", "Hvad kan udelukkes?", "Lad maskinen tage resten"], { al: ["alan turing"], wq: "Alan Turing" }],
  ["neumann", "John von Neumann", "1903–1957", "Matematiker, medskaber af spilteorien", "taenker", ["Theory of Games and Economic Behavior (1944, med Oskar Morgenstern)"], [
    ["strategi forhandling", "Se sagen som et spil: hvad er dit bedste træk, når du ved, at modparten også vælger sit bedste?"],
    ["beslut", "Vælg det, hvor det værste udfald er mindst slemt, når du ikke kender modpartens plan."]],
    ["Hvem er spillerne?", "Hvad er deres bedste træk?", "Hvad er mit bedste svar på det?"], { al: ["von neumann"], wq: "John von Neumann" }],
  ["michelangelo", "Michelangelo", "1475–1564", "Billedhugger, maler og arkitekt", "taenker", ["Breve og Vasaris levnedsbeskrivelse"], [
    ["kreativ kvalitet", "Fjern det overflødige, til figuren står frit. Det svære er at vide, hvornår man skal stoppe."],
    ["byg kvalitet", "Vælg selv stenen i bruddet. Et godt resultat begynder med materialet."]],
    ["Hvad er allerede godt i det?", "Hvad skal væk?", "Er materialet godt nok?"], { wq: "Michelangelo" }],
  ["mozart", "Wolfgang Amadeus Mozart", "1756–1791", "Komponist", "taenker", ["Breve til familien"], [
    ["kreativ laering", "Det, der ser let ud, er øvet i årevis. Han studerede de store mestre grundigt, før han brød reglerne."],
    ["kommunikation kunder", "Skriv, så kenderen er tilfreds, og alle andre nyder det uden at vide hvorfor."]],
    ["Hvem er mestrene?", "Hvad gør de?", "Gør det let at høre"], { al: ["mozart"], wq: "Wolfgang Amadeus Mozart" }],
];
