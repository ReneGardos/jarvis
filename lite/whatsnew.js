// "Nyt i Jarvis": det nyeste står på forsiden, indtil man har set det – så nye funktioner aldrig er usynlige.
// Tilføj nye punkter ØVERST med et højere id (og samme version som SW-versionen, de kommer med). Ren logik + lille HTML.
import { esc } from "./core.js";

export const NEWS = [
  { id: 43, v: "v496", title: "Jarvis husker dit login", text: "Du skal ikke længere logge ind hver dag. Login fornys af sig selv, når du bruger Jarvis, og udløber først efter 90 dage uden brug.", go: "account" },
  { id: 42, v: "v465", title: "Del din hjemmeside med et link", text: "Tryk Udgiv i Webstudiet, så ligger siden på et link, du kan sende til andre. Du behøver ingen konto noget sted.", go: "code" },
  { id: 41, v: "v494", title: "Health & Performance", text: "Kost, madplaner, træning, vægt, søvn og kosttilskud samlet ét sted under Mere. Du kan også skrive det i chatten, fx \"lav en kostplan\" eller \"jeg vejer 65,4\". Nye planer er forslag, som du selv godkender.", go: "sundhed" },
  { id: 40, v: "v490", title: "Jarvis har fået en stabschef", text: "Han siger, hvad der er det bedste at gøre lige nu, og hvorfor. Han samler det, der handler om samme kunde, lægger dagen, advarer, når ugen ikke går op, og regner ud, om der er penge til det. Skriv \"hvad skal jeg gøre nu\", \"jeg har 20 minutter\" eller \"har jeg råd til 5.000 kr\".", go: "stab" },
  { id: 39, v: "v489", title: "Forsiden er delt i stationer", text: "Kortene er delt i Overblik, Penge, Agenter og Indbakke, så forsiden er kort. Dine mest brugte steder står forrest – også i menuen og i søgningen, som nu finder alle værktøjer. Og agenter med lav risiko kan godkendes ved kernen.", go: "dag" },
  { id: 38, v: "v489", title: "Labs: fra 3D-model til fræseprogram", text: "Åbn Fremstilling i et projekt. Jarvis siger, hvordan hver del laves, skriver programmet til fræseren og prøvekører det i 3D. Du kan også belaste modellen og se, hvad der giver efter først.", go: "lab" },
  { id: 37, v: "v487", title: "Forretning: sammenlign dine projekter", text: "Se dine forretningsprojekter side om side – point, hvornår de giver overskud, hvad der mangler og kassen efter 3 år – og skift mellem forsigtigt, forventet og optimistisk budget.", go: "univ:biz" },
  { id: 36, v: "v486", title: "Find rundt med tilbage, frem og Gå til", text: "Jarvis Labs og alle universer har fået pile øverst, der går den vej, du kom. Tryk på navnet øverst for at hoppe direkte til en side, en del, et projekt eller et andet univers.", go: "lab" },
  { id: 35, v: "v485", title: "Forretning: skru på budgettet", text: "I Forretning kan du nu trække i pris, kunder og løn og se break-even og kassen ændre sig med det samme. Tryk på et projekt for at se trinene og de huller, Jarvis har fundet – med en knap til at lukke hvert hul.", go: "univ:biz" },
  { id: 34, v: "v483", title: "Forretning: din business developer", text: "Under Mere har Forretning fået sin egen del: byg en startup, find idéer, markedsanalyse, budget, krigsrum og mere – med overblik over dine projekter. Universerne har fået nyt design, Løs-knap og beregnere der arbejder sammen.", go: "univ:biz" },
  { id: 33, v: "v481", title: "Projekter: Jarvis læser filerne for dig", text: "Læg tilbud og aftaler i projektet, så finder Jarvis prisen og fristerne og kan sammenligne dem. Se alt på en tidslinje, giv opgaver til hinanden, skriv kommentarer på filerne, og se PDF og billeder uden at forlade projektet.", go: "chat" },
  { id: 32, v: "v479", title: "Chatten tænker bedre med", text: "Skriv bare, hvad du står med. Jarvis tænker selv sagen igennem med metoder fra over 230 store forretningsfolk, tænkere og hærførere. Du skal ikke åbne eller vælge noget.", go: "chat" },
  { id: 31, v: "v477", title: "Labs: en overingeniør ser på alt", text: "Jarvis overvejer flere løsninger, bygger store ting modul for modul, ser på resultatet og regner, om det holder. Er noget for svagt, bliver det forstærket. Se, hvor meget den kan tåle, og skriv \"husk, at …\", så lærer han det.", go: "lab" },
  { id: 30, v: "v476", title: "Jarvis har fået en forretningshjerne", text: "Skriv \"find en forretning, jeg kan starte for 10.000 kr\" i chatten. Jarvis søger, giver idéerne point, udvikler den, du vælger, regner budget og scenarier, lader flere rådgivere udfordre den og husker det hele til næste gang.", go: "chat" },
  { id: 29, v: "v473", title: "3D-modellerne lever", text: "Skriv \"få den til at løbe\", så løber hunden på pladen. Frys den midt i springet, og print den sådan. Eller sig \"gør den leddelt\", så kan den vrikkes efter printet.", go: "print3d" },
  { id: 28, v: "v473", title: "3D ud fra billeder og nettet", text: "Tag billeder af en ting, så bygger Jarvis den i 3D. Eller skriv \"lav en holder til min iPhone 16 Pro\", så finder han selv målene på nettet. Spørg også, om printet kan holde til vægten.", go: "print3d" },
  { id: 26, v: "v468", title: "Projekter: træk, find og del", text: "Træk filer mellem mapper, søg i alt indhold fra ét felt, og lad Jarvis lægge løse ting på plads. Vælg folk på en liste, eller bliv forbundet med et link eller en QR-kode, og skriv sammen i de samme samtaler.", go: "chat" },
  { id: 25, v: "v465", title: "Labs: skriv med Jarvis, mens du bygger", text: "En chat svæver over 3D-modellen. Skriv, tal eller vis et billede, og se ændringen med det samme. Flyt den, fold den sammen, eller fjern den. Og drej delene med ringene i 3D.", go: "lab" },
  { id: 24, v: "v464", title: "Labs: ret direkte i 3D", text: "Tryk på en del, og ret den med skydere, eller træk i pilene i 3D. Naboerne følger med, og du kan skrive ændringen, mens modellen bliver stående.", go: "lab" },
  { id: 23, v: "v458", title: "Labs: Jarvis undersøger, før han bygger", text: "Bed om en udstødning, en pumpe eller noget helt andet. Jarvis slår op, hvordan tingen er bygget, bygger den af rigtige dele, viser kilderne, tegner emneliste, opskæring og samletrin og husker den til næste gang.", go: "lab" },
  { id: 22, v: "v456", title: "Webstudie: lav din egen hjemmeside", text: "Fortæl, hvad du laver, og vælg et udseende. Jarvis skriver teksterne, og du retter ved at trykke på siden. Sæt webshop, booking eller prisberegner på, eller lav apps, spil og programmer. Ligger øverst under Mere.", go: "code" },
  { id: 21, v: "v455", title: "Projekter samler alt, også med andre", text: "Læg tegninger, 3D-modeller, beregninger, regninger, dokumenter og filer i et projekt, del det op i mapper, og hold et budget. Start fra en skabelon som Boligkøb, eller fra et tomt projekt. Tilføj dem, du vil have med, så ser og retter I præcis det samme.", go: "chat" },
  { id: 20, v: "v454", title: "Jarvis Labs: din egen ingeniørafdeling", text: "Find den under Værktøjer → Ingeniørafdeling. Tegn en del med fingeren, og den bliver til 3D. Træk i et mål, og modellen bygges om med det samme. Se spændingen i en del som farvekort, find den letteste udgave, der holder, og byg planetgear, rørflanger og konsoller.", go: "lab" },
  { id: 19, v: "v445", title: "Naturtro 3D-figurer", text: "Skriv \"lav en tiger\", så står den der med det samme: 48 dyr, mennesker og biler med rigtige kroppe, pels, fjer, skæl og mønstre. Ret dem med ord, og hent filen til printeren.", go: "print3d" },
  { id: 18, v: "v442", title: "3D-værksted", text: "3D-print er bygget om: chat med Jarvis, se tingen blive bygget på din egen printplade, tryk på en del og ret den, giv den skæl eller pels, og hent filen til printeren.", go: "print3d" },
  { id: 17, v: "v431", title: "Forsiden er et cockpit", text: "Kernen er i 3D og kan drejes med fingeren. Rundt om den står dine rigtige tal. Tryk på kernen for at tale med Jarvis – svaret kommer lige på forsiden. Og Jarvis foreslår selv, hvem der kan tage en vagt.", go: "dag" },
  { id: 16, v: "v426", title: "Engineering Lab", text: "Skriv \"design en gearkasse på 3 kW\", så konstruerer Jarvis den: 3D-model, der kan skilles ad, tegninger med mål, beregninger, stykliste og STEP-filer. Også stålbjælker, gitterspær, løftebukke og kabinetter.", go: "lab" },
  { id: 15, v: "v418", title: "Teknik: tag et billede, og forstå tingen", text: "Jarvis genkender maskiner, apparater og dele, finder manualen, forklarer hvordan det virker, og hjælper med at finde fejlen. Det, den lærer, husker den til næste gang.", go: "teknik" },
  { id: 14, v: "v412", title: "Din dag", text: "Ringen om kuglen viser din dag: ét segment pr. ting, tændt når den er klaret. Det vigtigste står stort med ét svar. Stryg til siden for den næste.", go: "dag" },
  { id: 13, v: "v397", title: "SUCCESS MARKETING", text: "Et AI-marketingbureau med 15 medarbejdere: kampagner, opslag, SEO, leads, mails og annoncer for hver af dine virksomheder. Intet går ud af huset uden dit ja, medmindre du frigiver det.", go: "marketing" },
  { id: 12, v: "v311", title: "Nyt udseende: Studio", text: "Hele appen er blevet roligere og tydeligere. Vil du have det gamle udseende, så vælg Holo under Indstillinger → Udseende.", go: "more" },
  { id: 11, v: "v310", title: "Ny Tegning", text: "Bedre plads til tegningen (tryk ⤢ for fuld skærm), værktøjerne er samlet i seks grupper, og Design foregår direkte på huset i 3D.", go: "tegning" },
  { id: 10, v: "v298", title: "Jarvis laver billeder – gratis", text: "Skriv \"lav et billede af …\" i chatten, så laver Jarvis det selv (FLUX og fotorealistiske SDXL-modeller). Gem, del eller redigér det i Billeder.", go: "images" },
  { id: 9, v: "v275", title: "Roligere forside", text: "Forsiden viser det vigtigste først, og en fejl står kun ét sted. Agenternes arbejde ses på Live, systemets tal på System – eller hent dem ind på forsiden med ✎.", go: "live" },
  { id: 8, v: "v246", title: "Bots: dine agenter som medarbejdere", text: "Én liste med alle bots, en samtale pr. bot, grupper, rutiner og \"lær den noget\". Lav en ny bot ved bare at give den et navn.", go: "agents" },
  { id: 7, v: "v244", title: "Kommandocentral på Live", text: "Nøgletal, et kort pr. agent med Pause/Detaljer/Stop, og hvad agenterne siger til hinanden.", go: "live" },
  { id: 6, v: "v244", title: "Mål hvor god Jarvis er", text: "Benchmark på System-siden: faste opgaver, succesrate, tid og pris – og udviklingen over tid.", go: "system" },
  { id: 5, v: "v244", title: "Hukommelse der forstår betydning", text: "Jarvis finder minder ud fra mening, ikke kun samme ord (\"køretøj\" finder din Tesla).", go: "know" },
  { id: 4, v: "v244", title: "Privat tilstand", text: "Kun din egen AI-server – intet sendes til cloud. Vælg \"Privat\" ved agenternes model.", go: "agents" },
  { id: 3, v: "v244", title: "Billed-agent og tænke-agent", text: "Agenterne kan nu se på billeder og løse svære problemer trin for trin.", go: "agents" },
];

/** De punkter, der ikke er set endnu (nyeste først, højst n). seen = højeste id, man har lukket. */
export function unseen(seen = 0, n = 3, news = NEWS) {
  return news.filter((x) => x.id > (Number(seen) || 0)).slice(0, n);
}
export const newestId = (news = NEWS) => Math.max(0, ...news.map((x) => x.id));

/** Én smal linje på forsiden; et tryk folder teksten ud. Bruges også til "Gør forsiden din". body er færdig HTML. */
export function nudgeHTML({ id = "", label, title, body, closeId, closeLabel }) {
  return `<section class="card nudge" ${id ? `id="${id}"` : ""} aria-label="${esc(label)}">
    <details><summary class="nudge-row"><b>${esc(label)}</b><span class="nudge-t">${esc(title)}</span><svg class="nudge-chev down" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg></summary>
      <div class="nudge-in">${body}</div></details>
    <button class="nudge-x" type="button" id="${closeId}" aria-label="${esc(closeLabel)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></section>`;
}

export function newsCardHTML(seen, n = 1) {
  const items = unseen(seen, n);
  if (!items.length) return "";
  return nudgeHTML({ id: "wnCard", label: "Nyt i Jarvis", title: items[0].title, closeId: "wnClose", closeLabel: "Luk – jeg har set det",
    body: items.map((x, i) => `${i ? `<b>${esc(x.title)}</b>` : ""}<p>${esc(x.text)}</p><button class="btn sm" type="button" data-wn-go="${esc(x.go)}">Åbn</button>`).join("") });
}
