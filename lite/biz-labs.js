// Forretningsmotoren – registret over specialister, laboratorier og arbejdsgange. Ny specialist eller nyt laboratorium = ny post her.
// En specialist må kun bruge de værktøjer, der står i "maa" (biz-motor.js håndhæver det). Ingen af dem kan sende, købe eller udgive noget.
const A = (navn, ansvar, kan, maa, ord) => ({ navn, ansvar, kan, maa, ord });
/** maa: kilder (læse research) · soeg (bede om ny søgning) · regn (budget og scenarier) · foelsom · modeller · firma (egne tal) · crm (leads) · portefoelje · labs (Jarvis Labs) */
export const AGENTER = {
  ceo: A("CEO", "Den samlede strategi og anbefaling", ["strategi", "prioritering", "beslutninger"], ["kilder", "regn", "modeller", "portefoelje"], /strategi|retning|beslut|vision|strategy/i),
  cfo: A("Økonomichef", "Budget, likviditet og finansiering", ["budget", "likviditet", "finansiering", "følsomhed"], ["regn", "foelsom", "firma", "kilder"], /økonomi|rentab|budget|likvid|lån|finans|overskud|penge|profit|cash|pris/i),
  coo: A("Driftschef", "Drift, bemanding og effektivitet", ["arbejdsgange", "bemanding", "kvalitet"], ["regn", "firma", "kilder"], /drift|bemand|proces|effektiv|medarbejd|vagt|operation|kvalitet/i),
  cto: A("Teknisk chef", "Teknik, valg af løsninger og gennemførlighed", ["teknologivalg", "gennemførlighed", "udviklingstid"], ["kilder", "labs"], /teknik|software|app\b|saas|platform|ai\b|udvikl|system|tech|byg/i),
  cmo: A("Marketingchef", "Positionering og markedsføring", ["positionering", "budskab", "kanaler"], ["kilder", "firma"], /marketing|markedsfør|brand|kanal|annonce|position|lancer|launch/i),
  cro: A("Salgschef", "Salg, priser og omsætning", ["salgsproces", "mersalg", "fastholdelse"], ["regn", "firma", "crm", "kilder"], /salg|omsætning|mersalg|kunder|fasthold|tilbud|revenue|sales|upsell/i),
  cpo: A("Produktchef", "Produktet, funktioner og rækkefølge", ["produktkrav", "prioritering", "produkt-marked-match"], ["kilder", "regn", "labs"], /produkt|funktion|prototype|krav|feature|product/i),
  marked: A("Markedsanalytiker", "Marked, konkurrenter og kunder", ["markedsstørrelse", "konkurrenter", "tendenser"], ["kilder", "soeg"], /marked|konkurrent|branche|tendens|efterspørg|market|competitor|industry/i),
  startup: A("Startup-rådgiver", "Fra idé til de første kunder", ["validering", "første version", "lancering"], ["kilder", "regn", "modeller"], /start|opstart|iværksæt|idé|validér|startup/i),
  innovation: A("Innovationsrådgiver", "Nye idéer og produkter", ["idéer", "huller i markedet", "ny teknologi"], ["kilder", "soeg", "portefoelje"], /innov|idé|nyt produkt|mulighed|opportun|idea/i),
  vaekst: A("Vækstrådgiver", "Udvidelse og nye markeder", ["skalering", "kanaler", "partnere"], ["kilder", "regn", "firma"], /vækst|udvid|skaler|vokse|growth|expan/i),
  automatisering: A("Automatiseringsrådgiver", "Arbejde, der kan køre af sig selv", ["arbejdsgange", "integration", "tidsbesparelse"], ["kilder", "firma", "regn"], /automat|agent|integration|manuel|n8n|workflow/i),
  risiko: A("Risikoansvarlig", "Risici, regler og modargumenter", ["risici", "GDPR", "regler", "beredskab"], ["kilder", "regn", "foelsom"], /risik|gdpr|jura|lov|kontrakt|regel|forsikring|risk|complian/i),
  indkoeb: A("Indkøber", "Leverandører og indkøb", ["leverandører", "indkøbspriser", "afhængighed"], ["kilder", "soeg", "firma"], /leverandør|indkøb|materiale|vare|supplier|purchas/i),
  opkoeb: A("Opkøbsrådgiver", "Køb af og investering i virksomheder", ["værdi", "due diligence", "handelsstruktur"], ["regn", "kilder", "portefoelje"], /opkøb|køb(?:e)? (?:af )?(?:et )?(?:firma|virksomhed)|overtag|investér i|acqui|due diligence/i),
  analytiker: A("Forretningsanalytiker", "Beviser, tal og huller i materialet", ["bevisvurdering", "nøgletal", "manglende data"], ["kilder", "regn", "foelsom", "firma"], /analys|tal\b|nøgletal|bevis|data|analy/i),
  international: A("Eksportrådgiver", "Salg i andre lande", ["markedsvalg", "tilpasning", "eksport"], ["kilder", "soeg", "regn"], /international|udland|eksport|tyskland|sverige|norge|export|abroad|global/i),
};
/** Den mindste nyttige gruppe: dem, hvis ord passer på opgaven, bedste først. faste kommer altid med. */
export function vaelgAgenter(tekst, { max = 3, faste = [] } = {}) {
  const t = String(tekst), p = Object.entries(AGENTER).map(([k, a], i) => [k, (t.match(new RegExp(a.ord.source, "gi")) || []).length, i]).filter(([, n]) => n).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(([k]) => k);
  return [...new Set([...faste, ...p])].slice(0, max);
}
export const RAADSMAX = 5;
/** Krigsrummet: altid økonomi, marked og risiko – resten efter emnet, og højst fem, fordi hver koster et AI-kald. */
export const raad = (tekst, max = RAADSMAX) => vaelgAgenter(tekst, { max, faste: ["cfo", "marked", "risiko"] });

const Lb = (navn, formaal, agent, spoerg, svar, x = {}) => ({ navn, formaal, agent, spoerg, svar, soeg: true, ...x });
/** svar: felterne, AI'en skal udfylde – navn og hjælpetekst. Lister vises som punkter. tal: hvilket regnestykke koden laver. */
export const LABS = {
  ide: Lb("Idé-lab", "Finder og rangerer muligheder", "innovation", "", {}, { vaerktoej: "biz_ideas" }),
  startup: Lb("Startup-lab", "Udvikler én idé til en virksomhed i ni trin", "startup", "", {}, { vaerktoej: "biz_start" }),
  marked: Lb("Markeds-lab", "Undersøger markeder og konkurrenter med kilder", "marked", "", {}, { vaerktoej: "biz_research" }),
  finans: Lb("Finans-lab", "Budget, scenarier og følsomhed", "cfo", "", {}, { vaerktoej: "biz_calc", soeg: false }),
  eksperiment: Lb("Forsøgs-lab", "Tester en antagelse, før der bruges penge", "startup", "", {}, { vaerktoej: "biz_experiment", soeg: false }),
  innovation: Lb("Innovations-lab", "Nye produkter og ydelser til det, man allerede kan", "innovation", "Find nye produkter eller ydelser, der bygger på det, der allerede findes.", { muligheder: ["konkret nyt produkt eller ny ydelse, og hvem der køber"], hul: "hullet i markedet", foerste_skridt: ["næste skridt"] }),
  vaekst: Lb("Vækst-lab", "Skalering, nye markeder og partnere", "vaekst", "Læg en plan for vækst.", { retninger: ["vej til vækst, og hvad den kræver"], partnere: ["type af partner og hvorfor"], raekkefoelge: ["hvad først"], stop: ["tegn på, at man skal stoppe"] }),
  omsaetning: Lb("Omsætnings-lab", "Pris, mersalg og fastholdelse", "cro", "Find de bedste måder at tjene mere på.", { pris: ["ændring i pris eller pakker"], mersalg: ["mersalg eller krydssalg"], fasthold: ["tiltag, der holder på kunderne"], tragt: ["hvor kunderne falder fra, og hvad man gør"], foerste_skridt: ["næste skridt"] }, { tal: "firma" }),
  produkt: Lb("Produkt-lab", "Krav, funktioner og økonomi for et produkt", "cpo", "Gør produktet klar til at blive udviklet.", { problem: "kundens problem", krav: ["målbart krav"], skal_have: ["skal med i første version"], kan_vente: ["kan vente"], prototype: ["trin til en prototype"], teknik: "kan det laves, og hvad er svært", fremstilling: "hvordan det fremstilles", lancering: ["skridt til lancering"] }, { tal: "produkt" }),
  opkoeb: Lb("Opkøbs-lab", "Vurderer en virksomhed, før man byder", "opkoeb", "Vurdér virksomheden som opkøb. Værdien er regnet; gentag ikke tallene.", { potentiale: ["mulighed for at løfte forretningen"], advarsler: ["advarselstegn"], spoergsmaal: ["spørgsmål til sælger"], strategi: "hvordan handlen kan skæres" }, { tal: "vaerdi" }),
  automatisering: Lb("Automatiserings-lab", "Finder arbejde, der kan køre af sig selv", "automatisering", "Find de opgaver, der bedst betaler sig at automatisere.", { opgaver: ["opgave, hvordan den automatiseres, og hvad der skal bruges"], behold: ["det, et menneske stadig skal gøre"], raekkefoelge: ["hvad først"] }, { tal: "auto" }),
  strategi: Lb("Strategi-lab", "Position, retning og prioritering", "ceo", "Læg strategien.", { position: "hvor virksomheden skal stå", valg: ["strategisk valg og begrundelse"], fravalg: ["det, man ikke skal gøre"], maal: ["mål, der kan måles"], plan: ["90 dage: hvad og hvem"] }, { tal: "firma" }),
  risiko: Lb("Risiko-lab", "Risici, regler og modtræk", "risiko", "Find de vigtigste risici på tværs af økonomi, drift, marked, jura, teknik, leverandører, persondata og kontrakter.", { fagperson: ["spørgsmål, en advokat eller revisor skal svare på"], beredskab: ["hvad man gør, hvis det går galt"] }),
  indkoeb: Lb("Indkøbs-lab", "Leverandører og indkøb", "indkoeb", "Find, hvordan der købes bedst ind.", { typer: ["type af leverandør og hvor den findes"], krav: ["krav, der skal stilles"], forhandling: ["punkt at forhandle om"], afhaengighed: "hvor sårbart det er" }),
  eksport: Lb("Eksport-lab", "Salg i andre lande", "international", "Vurdér, hvilke lande der passer bedst, og hvordan man går ind.", { lande: ["land, hvorfor, og største hindring"], tilpasning: ["det, der skal ændres"], vej_ind: "partner, eget salg eller net", foerste_skridt: ["næste skridt"] }),
};
export const labAf = (t) => ([["opkoeb", /opkøb|due diligence|overtag|værdi(?:en)? af (?:en |et )?(?:firma|virksomhed)|acqui/i], ["automatisering", /automat/i], ["eksport", /internation|udland|eksport|export|abroad/i], ["produkt", /produkt|product/i], ["indkoeb", /leverandør|indkøb|supplier/i], ["risiko", /risi|gdpr|complian/i], ["omsaetning", /tjen\w* mere|omsætning|mersalg|rentab|fasthold|profitab|revenue/i], ["vaekst", /vækst|vokse|skaler|growth/i], ["innovation", /innov|nye ydelser/i], ["strategi", /strateg/i]].find(([, r]) => r.test(String(t))) || ["strategi"])[0];

const T = (id, navn, agent, felter, x = {}) => ({ id, navn, agent, felter, ...x });
/** De ni trin. kode: trinnet regnes af koden. Hvert trin gemmes for sig, så man kan fortsætte senere. */
export const TRIN = [
  T("ide", "Idé", "startup", { ide: "idéen i to sætninger", problem: "kundens problem", maalgruppe: ["målgruppe"], vaerditilbud: "hvorfor de vælger jer" }),
  T("research", "Undersøgelse", "marked", { efterspoergsel: "hvad kilderne viser om efterspørgslen", prisniveau: "priser fra kilderne", huller: ["hul i markedet"], gennemfoerlig: "kan det lade sig gøre" }, { soeg: true, konkurrenter: true }),
  T("model", "Forretningsmodel", "startup", { ydelser: ["produkt eller ydelse"], indtaegt: "hvordan der tjenes penge", priser: ["pakke og pris"], kanaler: ["kanal til kunder"], drift: "hvordan det leveres" }, { antagelser: true }),
  T("oekonomi", "Økonomi", "cfo", {}, { kode: true }),
  T("produkt", "Produkt og teknik", "cto", { krav: ["teknisk krav"], teknologi: ["teknologi og hvorfor"], koereplan: ["version og indhold"], udvikling: "hvad det kræver at udvikle", fysisk: "ja, hvis der skal fremstilles en ting – ellers nej", software: "ja, hvis der skal bygges software – ellers nej" }),
  T("salg", "Marked og salg", "cmo", { position: "position i én sætning", strategi: ["marketinggreb"], salgsproces: ["trin i salget"], lancering: ["uge og handling"], foerste_kunder: ["sådan findes de første 10 kunder"] }),
  T("drift", "Drift", "coo", { arbejdsgange: ["arbejdsgang"], bemanding: ["rolle og hvornår"], leverandoerer: ["type af leverandør"], automatisering: ["det, der kan køre selv"], kvalitet: ["kontrol"] }),
  T("klar", "Klar til start", "risiko", { dokumenter: ["dokument, der mangler"], tjekliste: ["punkt før start"], regler: ["regel eller tilladelse, der skal undersøges"], fagperson: ["spørgsmål til advokat eller revisor"] }, { milepaele: true }),
  T("vaekst", "Vækst", "vaekst", { maales: ["tal, der følges, og mål"], muligheder: ["næste vækstmulighed"], optimering: ["det, der skal gøres bedre"], markeder: ["næste marked"], produkter: ["næste produkt"] }),
];
export const DD = ["Regnskaber for tre år og de seneste månedstal", "Moms, skat og løn: er alt indberettet og betalt?", "De ti største kunder: andel af omsætningen og opsigelse", "Kontrakter, der ophører ved ejerskifte", "Medarbejdere, ferieforpligtelser og nøglepersoner", "Gæld, pant, kautioner og leasing", "Lager og udstyr: findes det, og hvad er det værd?", "Retssager, klager og garantier", "Persondata: databehandleraftaler og sikkerhed", "Navn, domæner, licenser og rettigheder"];
