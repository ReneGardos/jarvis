// Chatten som kontrolpanel: AI'en foreslår handlinger som JSON-blokke, og her bliver de til kort i chatten.
// Læsning (fx "tjek min mail", "hvad har jeg åbent på Mac'en") udføres automatisk; alt der ændrer eller sender
// noget, kræver et tryk på "Udfør" (og afsendelse af mail kræver også bekræftelse).
import { checkRecipients, deliveryText, emailProblem, isValidEmail, normalizeEmail } from "./email-kit.js";
import { importantMails } from "./mail-ai.js";
import { esc, save, save as saveState, state, uid } from "./core.js";
import { md, cleanCites, hostOf } from "./md.js";
import { cronFrom } from "./cron.js";
import { upsertPage } from "./pages-ui.js";
import { BLOCK_HELP, normalizeBlocks, pageText } from "./blocks.js";
import * as biz from "./biz-ops.js";
import { invoicePdf, toBase64 } from "./pdf.js";
import { LIB, WIDGET_SPEC_HELP, cleanCfg } from "./widget-lib.js";
import { dashOwner } from "./who.js";
import { normalizeProgram, planSVG, planText, programToModel, PROGRAM_PROMPT } from "./plan.js";
import { kontekst as bizKontekst } from "./biz-vil.js";
import { kontekst as sundKontekst } from "./sundhed-regn.js";
import { connectCtx, homeDevicesCtx, describeMore, MORE_ACTIONS, MORE_GROUPS, MORE_HELP, MORE_PAGES, MORE_WORDS, runMore } from "./chat-more.js";

export const PAGES = { bolig: "Bolig & marked", ejendomme: "Mine ejendomme", tegning: "Tegning", home: "Overblik", chat: "Chat", tasks: "Opgaver", agents: "Agenter", routines: "Rutiner", mail: "Mail",
  computer: "Computer", reply: "Svar", meeting: "Møde", know: "Viden", improve: "Forbedringer", account: "Konto", pages: "Mine sider", apps: "Apps", ...MORE_PAGES };
/** Kun ejeren må disse (private data: regninger, SMS, e-Boks, agent-firmaet, brugere, indstillinger). */
export const OWNER_TOOLS = new Set(["cloud_pc", "bill_add", "bill_list", "bill_paid", "eboks_check", "sms_read", "sms_send", "phone_call", "mac_do", "company_hire", "agent_task",
  "agent_autonomy", "approval_decide", "data_export", "mail_check", "mail_send", "mail_draft", "mail_autoreply", "mail_read", "mac", "devices_find", "device_do", "devices_list"]);
const OWNER_PAGES = new Set(["users", "more", "bills", "company"]);
const KINDS = { daily_report: "Dagsoverblik", agent_prompt: "Fast spørgsmål", agent_job: "Agent-opgave", web_watch: "Overvåg side",
  github_scout: "GitHub-spejder", notify: "Påmindelse" };
export const WIDGET_KINDS = ["note", "checklist", "links", "tasks", "stat"];

/** Tilladte handlinger. auto = læser kun og udføres uden tryk. server = kræver login på Jarvis-serveren. */
export const ACTIONS = {
  task_create: { label: "Opret opgave", auto: false },
  memory_save: { label: "Husk", auto: false },
  knowledge_save: { label: "Tilføj til viden", auto: false },
  open_page: { label: "Åbn side", auto: true },
  project: { label: "Projekt", auto: false },   // altid et tryk: et fælles projekt kan ses af andre
  widget_create: { label: "Nyt kort på forsiden", auto: true },
  page_create: { label: "Ny side", auto: true },   // lokal og kan slettes igen → åbner straks i Studio
  routine_create: { label: "Ny rutine", auto: false, server: true },
  agent_create: { label: "Ny agent", auto: false, server: true },
  job_start: { label: "Start agent-opgave", auto: false, server: true },
  mode_set: { label: "Skift model", auto: false, server: true },
  mail_check: { label: "Tjek mail", auto: true, server: true },
  mail_send: { label: "Send mail", auto: false, server: true },
  mail_draft: { label: "Gem mailkladde", auto: true, server: true },
  mail_autoreply: { label: "Jarvis svarer på ulæste mails", auto: false, server: true },   // kladder må altid laves – intet sendes
  mac: { label: "Mac", auto: false, server: true },
  seo_audit: { label: "SEO-tjek", auto: true, server: true },
  customer_create: { label: "Kunde", auto: false },
  employee_create: { label: "Medarbejder", auto: false },
  job_create: { label: "Ny opgave i Firma", auto: false },
  job_status: { label: "Opgavestatus", auto: false },
  invoice_create: { label: "Ny faktura", auto: false },
  invoice_from_jobs: { label: "Fakturér udførte opgaver", auto: false },
  invoice_status: { label: "Fakturastatus", auto: false },
  firma_overview: { label: "Firma-overblik", auto: true },
  drawing_create: { label: "Plantegning", auto: true },
  invoice_send: { label: "Send faktura som PDF", auto: false, server: true },
  company_set: { label: "Firmaoplysninger", auto: false },
  firma_skift: { label: "Skift firma", auto: true },
  firma_create: { label: "Nyt firma", auto: false },
  web_search: { label: "Søgning på nettet", auto: true, server: true },
  app_create: { label: "Byg app", auto: false, server: true },
  app_change: { label: "Ret app", auto: false, server: true },
  app_list: { label: "Mine apps", auto: true, server: true },
  property_screen: { label: "Boligmarked – find områder", auto: true, server: true },
  property_market: { label: "Boligmarked", auto: true, server: true },
  property_lookup: { label: "Adresse-analyse", auto: true, server: true },
  house_draw: { label: "Tegn huset på adressen", auto: true, server: true },
  deal_calc: { label: "Købscase", auto: true },
  business_plan: { label: "Forretningsplan", auto: true, server: true },
  idea_test: { label: "Idétest", auto: true, server: true },
  business_update: { label: "Hvad hvis – forretningsplan", auto: true, server: true },
  market_analyze: { label: "Markedsanalyse", auto: true, server: true },
  market_ideas: { label: "Jarvis' bud – målt rangliste", auto: true, server: true },
  market_thesis: { label: "For og imod – ét papir", auto: true, server: true },
  portfolio_check: { label: "Tjek af min beholdning", auto: true, server: true },
  animate: { label: "Animation", auto: true },
  waiting: { label: "Venter på dig", auto: true },
  quote_stats: { label: "Tilbud – konvertering", auto: true },
  ads_research: { label: "Annoncer – konkurrent", auto: true, server: true },
  ads_rewrite: { label: "Annoncer – omskriv", auto: true, server: true },
  lead_find: { label: "Leads – find firmaer", auto: true, server: true },
  lead_hunt: { label: "Leads – daglige søgninger", auto: true },
  lead_research: { label: "Leads – undersøg grundigt", auto: true, server: true },
  lead_add: { label: "Leads – tilføj", auto: true },
  lead_list: { label: "Leads – overblik", auto: true },
  lead_draft: { label: "Leads – skriv udkast", auto: true, server: true },
  lead_send: { label: "Leads – send mail", auto: false, server: true },
  lead_status: { label: "Leads – status", auto: true },
  lead_replies: { label: "Leads – tjek svar", auto: true, server: true },
  lead_meeting: { label: "Leads – book møde", auto: true },
  trade_news: { label: "Trader – nyheder", auto: true, server: true },
  trade_scan: { label: "Trader – scan", auto: true, server: true },
  trade_sim: { label: "Trader – tidsmaskine", auto: true, server: true },
  trade_risk: { label: "Trader – risiko", auto: true },
  trade_alert: { label: "Trader – kursalarm", auto: true },
  trade_paper: { label: "Trader – papirhandel", auto: true },
  cloud_pc: { label: "Skycomputer", auto: true, server: true },
  property_analyze: { label: "Boliganalyse", auto: true },
  property_area: { label: "Boligkort – bedste cases", auto: true, server: true },
  reno_plan: { label: "Renovering – handlingsplan og budget", auto: true },
  estate_add: { label: "Ny ejendom", auto: true },
  byggesag_status: { label: "Byggesag", auto: true },
  ejendom_plan: { label: "Bedste plan for boligen", auto: true },
  byggesag_opdater: { label: "Opdatér byggesag", auto: true },
  ejendom_overblik: { label: "Alle ejendomme", auto: true },
  estate_update: { label: "Opdatér ejendom", auto: true },
  estate_overview: { label: "Mine ejendomme", auto: true },
  estate_report: { label: "Årsregnskab for ejendom", auto: true },
  estate_sale: { label: "Hvis du sælger", auto: true },
  estate_check: { label: "Udgiftstjek", auto: true },
  estate_find: { label: "Find udgifter og lån automatisk", auto: true },
  property_comps: { label: "Naboernes salgspriser", auto: true },
  agreement_create: { label: "Fast aftale", auto: false },
  week_plan: { label: "Ugeplan", auto: true },
  week_assign: { label: "Fordel besøg", auto: false },
  route_day: { label: "Dagens rute", auto: true },
  payroll: { label: "Løn & dækningsbidrag", auto: true },
  invoice_month: { label: "Fakturér måneden", auto: false },
  n8n_run: { label: "Start n8n-workflow", auto: false, server: true },
  ...MORE_ACTIONS,
};
const MAC_READ = new Set(["look", "frontmost", "list_apps", "battery", "ha_states", "ha_overview", "ha_camera"]);

/** Beskrivelse af værktøjerne til systemprompten. Kort, så små modeller også kan følge den. */
export const CONTROL_HELP = `Du kan styre Jarvis direkte. Skriv en JSON-blok pr. handling (brugeren trykker Udfør; læsning sker automatisk):
\`\`\`json
{"tool": "open_page", "page": "${Object.keys(PAGES).join("|")}"}
{"tool":"project","ordre":"opret et projekt der hedder … | læg tegningen/3D-modellen/beregningen/dokumentet/filen/samtalen i projektet … | skriv i projektet …, at … | tilføj opgaven … til projektet … | inviter navn@firma.dk til projektet …"} (ét skridt pr. blok)
\`\`\`
Andre: {"tool":"task_create","title":"…","due":"YYYY-MM-DDTHH:MM"} · {"tool":"memory_save","content":"…"} ·
{"tool":"widget_create","type":"…","title":"…", …felter} – et kort på forsiden til præcis det brugeren beder om. ${WIDGET_SPEC_HELP} ·
{"tool":"page_create","title":"…","blocks":[…]} – en visuel side der åbner straks ved siden af chatten. Brug den når brugeren beder om en side, en plan eller en rapport (samme titel = opdatér siden). Et kort/en widget på forsiden eller dashboardet er IKKE en side – brug widget_create. ${BLOCK_HELP} ·
{"tool":"routine_create","name":"…","kind":"daily_report|agent_prompt|agent_job|web_watch|github_scout|notify","freq":"daily|weekdays|weekly|hourly","time":"HH:MM","weekday":1,"prompt":"…","goal":"…","agent":"planning","url":"…","contains":"…","message":"…"} ·
{"tool":"agent_create","name":"…","base_agent":"personal|planning|research|business|computer","instructions":"…","mode":"cheap|balanced|best"} ·
{"tool":"job_start","goal":"…","agent":"planning"} · {"tool":"mode_set","mode":"cheap|balanced|best"} ·
{"tool":"mail_check","query":"…","unread":true,"important":true} (important=true ved "vigtige mails": kun mails fra rigtige mennesker, ikke notifikationer/nyhedsbreve/no-reply) · {"tool":"mail_send","to":"…","cc":"(valgfri)","bcc":"(valgfri)","subject":"…","text":"…","reply_to_uid":"…"} (brugeren ser mailen og trykker selv send) · {"tool":"mail_draft","to":"…","cc":"…","subject":"…","text":"…"} (gem som kladde i mailkontoen – sendes ikke) · {"tool":"mail_autoreply"} (gå ulæste mails igennem og lav svar: kladder, eller send selv til kendte kontakter hvis brugeren har slået det til) ·
{"tool":"seo_audit","url":"https://…"} · {"tool":"web_search","q":"…"} (når svaret kræver aktuelle oplysninger, priser, nyheder eller regler) ·
Forretning: {"tool":"business_plan","ide":"…","budget":"(valgfri)","maalgruppe":"(valgfri)","egne_tal":{"pris":499}} – komplet forretningsplan: research, markedsanalyse, konkurrenter, idétest med ærlig feedback, finansiel model og en mappe (Word, Excel med formler, PowerPoint, billeder). Brug den når brugeren vil have en forretningsplan, starte en virksomhed eller have en idé gennemarbejdet · {"tool":"idea_test","ide":"…"} (hurtig, ærlig idétest + tests at køre) · {"tool":"business_update","aendringer":{"pris":399,"churn_pct_md":2}} (hvad hvis på den aktive plan – send kun ændringer; felter: pris, nye_kunder_md, vaekst_pct_md, churn_pct_md, vareforbrug_pct, cac, faste_md, loen_md, startinvestering, egenkapital, laan) ·
Skycomputer: {"tool":"cloud_pc","opgave":"…"} – Jarvis' egen virtuelle computer i skyen med Chrome: gør selv ting på nettet (finde, sammenligne, udfylde, booke, hente) uden brugerens computer. Brug den når opgaven kræver at klikke rundt på hjemmesider. Fortsæt: {"tool":"cloud_pc"} · svar på godkendelse: {"tool":"cloud_pc","godkend":true|false} · ny opgave fra frisk maskine: "ny":true · sluk: {"tool":"cloud_pc","stop":true} ·
Jarvis' bud: {"tool":"market_ideas"} – når brugeren spørger efter dine bedste bud, de bedste investeringer/aktier lige nu, hvad man skal kigge på eller købe. Værktøjet måler ca. 30 store danske og amerikanske aktier og mønter + brugerens liste og giver en rangliste med score, grunde, risiko og et tilbageblik. Gengiv den som en MÅLT rangliste, ikke en anbefaling; lov aldrig afkast, og find ikke selv på papirer ·
{"tool":"market_thesis","symbol":"novo|NVDA|btc"} – argumenter FOR og IMOD ét papir ud fra målte tal og dagens overskrifter (med kilder). Brug den når brugeren spørger "skal jeg købe X", "hvad taler for/imod X", "er X en god aktie". Sig aldrig køb/sælg – gengiv begge sider. · {"tool":"portfolio_check"} – tjekker brugerens beholdning i Investering: udsving, en dårlig dag, skæve vægte, papirer der følges ad. Brug den ved "tjek min beholdning/portefølje", "hvor stor er min risiko", "er jeg spredt nok".
Marked: {"tool":"market_analyze","symbol":"AAPL|novo|btc|eth","type":"aktie|krypto"} – kurs, nøgletal, nyheder og et signal testet på historikken. Lov aldrig at noget stiger; gengiv resultatets sandsynlighed, træfprocent og forbehold, og sig at det ikke er rådgivning ·
Animation (30 skabeloner til korte lodrette videoer; brug brugerens egne ord og tal – opfind ikke tal): {"tool":"animate","type":"rute|overskrift|lag|klaptavle|soejleby|graf|globus|svaerm|foer_efter|gitter|blaatryk|papir|lancering|notifikationer|flow|blaek|slag|taeller|hologram|streg|tid|hoejdekort|neon|partikler|drejeskive|pengestak|kvittering|isbjerg|tjekliste|terminal","titel":"…","under":"…","punkter":["…"],"tal":[1,2]} (åbner siden Animationer, hvor den spiller og kan gemmes som video) ·
YouTube-video (manus i YouTube-studiet; brugeren godkender før noget lægges op): {"tool":"youtube_video","ide":"…","kanal_emne":"(kun hvis kanalen ikke har et emne)"}
Overblik: {"tool":"waiting"} (alt der venter på brugerens ja: udkast, opfølgning, tilbud, fakturaer, alarmer + ugens tal) · {"tool":"quote_stats"} (hvor mange tilbud blev til ordrer) ·
Annoncer (opret/ændr ALDRIG annoncer; opfind ikke priser, tal eller konkurrentens annoncer): {"tool":"ads_research","konkurrent":"firmanavn","tilbud":"hvad brugeren sælger"} (hvad siger konkurrenten + link til Metas annoncebibliotek) · {"tool":"ads_rewrite","tekst":"brugerens annonce","maal":"fx flere opkald"} (3 varianter) ·
Leads (find kunder; send ALDRIG uden brugerens tryk, og kun ét firma ad gangen – ingen masseudsendelse; opfind ikke firmaer): {"tool":"lead_find","branche":"tømrer","omraade":"Viborg","antal":10,"km":0,"tilbud":"hvad brugeren sælger (hvis nævnt)","min_ansatte":0,"max_ansatte":0,"nye_dage":0,"dagligt":false} (antal op til 100; omraade = by, postnummer, landsdel eller hele landet; nye_dage = kun firmaer startet inden for så mange dage; dagligt:true når brugeren vil have søgningen gentaget hver dag) (søger, slår op i CVR, giver score 0-10 og undersøger derefter selv hvert firma grundigt ud fra tilbuddet: hjemmeside, lokaler, jobopslag, behov – find ALTID ud af tilbuddet fra samtalen; ved du det ikke, så spørg kort) · {"tool":"lead_hunt"} (vis daglige søgninger; "stop":"branche eller alle") · {"tool":"lead_research","lead":"firmanavn eller alle","tilbud":"…"} (undersøg ét bestemt firma eller hele listen til bunds, fx "undersøg Holm Tandklinik") · {"tool":"lead_add","navn":"firmanavn eller CVR"} · {"tool":"lead_list"} (overblik + hvem der skal følges op på; ét firma: "lead":"navn") · {"tool":"lead_draft","lead":"navn","tilbud":"…"} (mail under 75 ord i brugerens stil; "opfoelgning":true) · {"tool":"lead_send","lead":"navn"} (sender udkastet – kræver Udfør) · {"tool":"lead_meeting","lead":"navn","tid":"YYYY-MM-DDTHH:MM","minutter":30} (noterer mødet + kalenderfil; sender ingen invitation) · {"tool":"lead_replies"} (tjekker indbakken for svar fra dem, der er skrevet til) · {"tool":"lead_status","lead":"navn","status":"svar|moede|nej","note":"…"} · fjern: "slet":true ·
Trader (kun PAPIR – læg aldrig rigtige ordrer, lov aldrig gevinst, gengiv tallene og forbeholdet): {"tool":"trade_scan","symboler":["novo","AAPL"]} (uden symboler = overvågningslisten; finder udbrud/oversolgt + forslag til stop og mål) · {"tool":"trade_sim","symbol":"novo","stop":0,"maal":0,"dage":10} (tidsmaskinen: afspiller handlen 10.000 gange; uden stop/maal bruges forslaget; nævner brugeren intet papir, så send uden symbol – værktøjet vælger selv øverst fra Jarvis' bud eller listen og siger hvilket) · {"tool":"trade_risk","symbol":"novo","konto":100000,"risiko_pct":1,"stop":0,"maal":0} (hvor mange stk.) · {"tool":"trade_alert","symbol":"novo","over":800} eller "under":650 · vis/tjek: {"tool":"trade_alert"} · slet: "slet":"novo|alle" · {"tool":"trade_news","symbol":"novo"} (nyheder + stemning) · dagsbudget: {"tool":"trade_paper","max_handler":3,"max_tab_pct":2} · {"tool":"trade_paper","koeb":"novo","antal":10} · "saelg":"novo","antal":"alt" · status: {"tool":"trade_paper"} · "nulstil":true ·
Byggesager (tilladelse, frister, tjekliste, budget): {"tool":"byggesag_status","adresse":"…"} · {"tool":"byggesag_opdater","adresse":"…","handling":"opret|indsendt|tilladelse|paabegyndt|faerdigmeldt|ibrug|klaret|udgift|budget|note","arbejde":"tilbyg|nybyg|smaabyg|ombyg|tag|anvendelse|nedriv","m2":0,"dato":"ÅÅÅÅ-MM-DD","beloeb":0,"tekst":"punktet, posten eller noten"} · {"tool":"ejendom_overblik"} (alle ejendomme, købscases og byggesager med det vigtigste nu og penge det næste år) · {"tool":"ejendom_plan","adresse":"…"} (bedste plan, højeste bud, risiko og greb for en gemt købscase; uden adresse = alle. Brug ved "hvad er den bedste plan", "hvor risikabel er den", "hvordan gør jeg casen bedre").
Mine ejendomme (ejede ejendomme, drift og økonomi): {"tool":"estate_add","navn":"…","adresse":"…","type":"bolig|udlejning|erhverv|sommerhus|grund|projekt","koebspris":0,"koebsdato":"ÅÅÅÅ-MM-DD","vaerdi":0,"boligareal":0,"husleje":0,"restgaeld":0,"rente_pct":0,"ydelse":0} · {"tool":"estate_update","ejendom":"navn/adresse","udgift":{"kategori":"skat|forsikring|renovation|vand|el|varme|forening|vedligehold|service|admin|skorsten|internet|andet","navn":"…","beloeb":0,"frekvens":"md|kvartal|halvaar|aar|engang","dato":"næste betaling ÅÅÅÅ-MM-DD"},"laan":{"navn":"…","laangiver":"…","restgaeld":0,"rente_pct":0,"bidrag_pct":0,"ydelse":0,"frekvens":"md|kvartal","rentetype":"fast|f1|f3|f5|fkort|rentemax|bank","afdragsfri":false,"rentetilpasning":"ÅÅÅÅ-MM-DD"},"indtaegt":{"navn":"Husleje","beloeb":0,"frekvens":"md","lejer":"…","til":"ÅÅÅÅ-MM-DD"},"opgave":{"tekst":"…","forfald":"ÅÅÅÅ-MM-DD","pris":0},"betaling":{"lejer":"…","maaned":"ÅÅÅÅ-MM","status":"betalt|mangler"},"felter":{"vaerdi":0,"status":"ejet|koeb|salg|solgt"},"undersoegelse":{"titel":"…","tekst":"resultatet"}} (lister er tilladt; send kun det nye; lejer kan have "fra","til","depositum","telefon","email") · {"tool":"estate_overview","ejendom":"(valgfri)"} · {"tool":"estate_report","ejendom":"…","aar":2026} (årsregnskab + skatteoverslag: rentefradrag, bundfradrag for sommerhus, overskud ved udlejning) · {"tool":"estate_sale","ejendom":"…","pris":0} (hvad får jeg ved salg) · {"tool":"estate_check","ejendom":"…"} (gennemgå alle udgifter: hvad mangler, hvad er usædvanligt, hvor findes det) · {"tool":"estate_find","ejendom":"… (udelad for alle ejendomme)"} (søger selv i bank, mail inkl. PDF-bilag og regninger og viser fundene som et kort i chatten med knappen "Læg alle ind" – brug den når brugeren beder dig finde/hente sine udgifter, lån, renter eller husleje; spørg ikke først, og gentag ikke fundene i dit svar). Når brugeren giver udgifter i fri tekst eller fra en indsat regning/police, læg dem ind med estate_update (en liste af udgifter). Brug dem når brugeren nævner sine egne ejendomme, udgifter, lån, lejere eller vedligehold – gem resultatet af en undersøgelse med "undersoegelse" ·
Boligkort: {"tool":"property_area","omraade":"8800 Viborg","radius_km":3,"annoncer":"brugerens besked","max_pris":0,"kategori":"hus","maal_margin":15,"reno_mode":"selv|haandvaerker (valgfri)","detalje":"hurtig|detaljeret (valgfri: hurtig = overblik uden lokalplaner; detaljeret = standard)"} – viser et KORT over området og gennemgår boligerne (lokalplan, byggeret, markedspris, renovering, maks. bud) og rangerer de bedste cases. Jarvis henter selv boligerne til salg, når brugeren ikke har indsat en søgeside. "Find de bedste (bolig)købscases i 8600 Silkeborg" = ALTID property_area. Brug når brugeren vil finde/sammenligne boliger i et område, eller har indsat en søgeside/liste med flere boliger (så "annoncer":"brugerens besked"). Uden omraade bruges det område, brugeren har tegnet på kortet ·
Bolig: {"tool":"property_analyze","adresse":"…","annonce":"brugerens besked","koebspris":0,"boligareal":0,"grund":0,"tilbyg_m2":0,"renovering":0,"beboer":false,"maal_margin":15,"ny":false} – FØRSTEVALG når brugeren nævner en konkret bolig, adresse, annonce eller købscase: slår lokalplan/byggeret og marked op, regner casen og maks. bud. Har brugeren indsat en annonce eller et link-tekst, skriv "annonce":"brugerens besked" (kopiér ikke teksten). Udelad felter du ikke kender – den aktive sag huskes, så ved opfølgning ("hvad hvis 40 m²", "byd 2,1 mio") send KUN det der ændres. "ny":true = ny bolig ·
{"tool":"reno_plan","boligareal":0,"opfoert":0,"energimaerke":"","etager":1,"projekter":["bad","køkken","gulv"],"selv":true,"timer_uge":15} – KOMPLET HANDLINGSPLAN for en renovering: hvilke arbejder og i hvilken rækkefølge, materialer med mængder og priser (nyt og brugt), maskiner (lej eller køb brugt og sælg igen), budget (gør det selv vs. håndværkere, buffer) og tidsplan, med links til Facebook Marketplace, DBA, genbrug og byggemarkeder. Brug når brugeren vil vide, hvad en renovering kræver/koster, vil have en indkøbsliste/handlingsplan, eller vil finde de billigste materialer. Uden tal bruges den aktive boligsag; uden projekter vælger Jarvis ud fra alder og energimærke. Jarvis søger selv på DBA efter de dyreste ting; annoncer brugeren har sendt fra Facebook Marketplace med bogmærket kobles også på. Opfind ikke priser ud over værktøjets ·
{"tool":"property_comps","solgte":"brugerens besked"} (brugeren har indsat en liste over solgte boliger → kr/m² bruges i sagen) ·
{"tool":"property_screen","region":"Region Syddanmark (valgfri)","kategori":"hus|lejlighed|fritidshus"} (rangér KOMMUNER – kun når brugeren ikke nævner en by/et postnummer) · {"tool":"property_market","omraade":"Odense","kategori":"hus"} (kun markedstal: m²-priser, udvikling, salgstid – ikke boliger/cases) ·
{"tool":"property_lookup","adresse":"…","grund":800,"areal":140} (lokalplan, bebyggelsesprocent, hvor meget der må bygges til, markedet) ·
{"tool":"house_draw","adresse":"Vejnavn nr, postnr by","tilbygning_m2":0,"side":"S|N|E|W"} – FØRSTEVALG når brugeren vil have plantegning, tegning, 3D, snit, kloak eller byggesag for et EKSISTERENDE hus på en adresse. Jarvis finder SELV husets form og mål (kortets bygningsomrids, måling af taget på luftfotoet, BBR), rumfordelingen (plantegning fra salgsannoncer og kommunens byggesagsarkiv) og tegner hele huset. Bed ALDRIG brugeren om at måle i Google Earth, give bredde/dybde eller rumliste, og sig ALDRIG at det ikke kan lade sig gøre – kald værktøjet. Mangler kun by/postnr, så send adressen som den er ·
{"tool":"deal_calc","koebspris":2400000,"boligareal":120,"m2pris":21000,"tilbyg_m2":30,"tilbyg_pris_m2":25000,"renovering":200000,"maaneder":12,"rente_pct":4.5,"beboer":false} (regn købscase: køb → byg → sælg; spørg efter tal du mangler) ·
{"tool":"drawing_create","navn":"Parcelhus","rum":[{"navn":"Entré"},{"navn":"Køkken-alrum","m2":40},{"navn":"Stue","m2":28},{"navn":"Soveværelse","m2":14},{"navn":"Værelse","antal":2},{"navn":"Bad","m2":8},{"navn":"Bryggers"},{"navn":"Toilet"}],"bredde":"(valgfri, m)","dybde":"(valgfri, m)","tag":"gable|hip|mono|flat","haeldning":25} (plantegning: vises direkte i chatten; ved rettelser – send hele rumlisten igen med ændringerne) ·
Firma: {"tool":"customer_create","navn":"…","kontakt":"…","tlf":"…","email":"…","adresse":"…"} · {"tool":"employee_create","navn":"…","rolle":"…","timeloen":180} ·
{"tool":"job_create","kunde":"…","dato":"YYYY-MM-DD","timer":3,"beskrivelse":"…","medarbejder":"…"} · {"tool":"job_status","beskrivelse":"…","status":"planlagt|udført|faktureret"} ·
{"tool":"invoice_create","kunde":"…","linjer":[{"tekst":"…","antal":2,"pris":450}]} (pris ekskl. moms – spørg hvis du ikke kender den) ·
{"tool":"invoice_from_jobs","kunde":"…","timepris":450} · {"tool":"invoice_send","nr":1003,"to":"(valgfri – ellers kundens e-mail)","text":"(valgfri hilsen)"} ·
Rengøring: {"tool":"agreement_create","kunde":"…","frekvens":"ugentlig|14dage|maanedlig","ugedag":"mandag","tid":"08:00","timer":2.5,"medarbejder":"(valgfri)","pris_type":"time|fast","pris":400,"noter":"adgang/nøgle"} (fast aftale – laver selv besøgene) ·
{"tool":"week_plan","dato":"YYYY-MM-DD (valgfri)"} · {"tool":"week_assign","dato":"…"} (fordel ikke-fordelte besøg) · {"tool":"route_day","dato":"YYYY-MM-DD","medarbejder":"(valgfri)"} ·
{"tool":"payroll","fra":"YYYY-MM-DD","til":"YYYY-MM-DD"} (løn og dækningsbidrag pr. kunde) · {"tool":"invoice_month","maaned":"YYYY-MM"} (fakturér alle udførte besøg) ·
{"tool":"n8n_run","workflow":"navn","data":{…}} (start et af brugerens n8n-workflows) ·
{"tool":"company_set","navn":"Success Cleaning ApS","adresse":"…","cvr":"…","tlf":"…","email":"…","bank":"Reg. … konto …","frist":8} · {"tool":"invoice_status","nr":1003,"status":"kladde|sendt|betalt"} · {"tool":"firma_overview","kunde":"(valgfri)"} · {"tool":"firma_skift","navn":"firmanavn"} · {"tool":"firma_create","navn":"…","branche":"…"} ·
Apps (rigtige apps i brugerens GitHub, udgives automatisk – brug dem når brugeren vil have en app/hjemmeside/værktøj bygget eller ændret, i stedet for at vise koden i chatten):
{"tool":"app_create","name":"…","description":"alt appen skal kunne, målgruppe, stil/farver"} · {"tool":"app_change","repo":"ejer/navn","instruction":"præcis ændring"} · {"tool":"app_list"} (find repo-navnet før app_change hvis du ikke kender det) ·
{"tool":"mac","action":"look|frontmost|open_app|open_url|say|notify|volume|media|type_text|hotkey|run_shortcut|ha_states|ha_service","args":{…}}
Hjemmet (alle mærker via Home Assistant): {"tool":"mac","action":"ha_overview"} (kameraer, alarm, døre, TV, højttalere, lys …) · {"tool":"mac","action":"ha_camera","args":{"name":"hoveddør"}} (se kameraet nu – Jarvis beskriver billedet) · ha_service fx {"domain":"media_player","service":"volume_set","entity_id":"media_player.stue","data":{"volume_level":0.3}}, media_play_pause, turn_off, {"domain":"alarm_control_panel","service":"alarm_arm_away"}. Jarvis slår ALDRIG alarmen fra og låser ALDRIG op – sig at brugeren selv gør det i appen.
${MORE_HELP}
Brug kun handlinger når brugeren beder om noget der skal gøres. Opfind aldrig mailadresser, telefonnumre, beløb eller uid'er.`;



// Værktøjsgrupper: kun de grupper der passer til samtalen sendes med (sparer ~1.000 tokens pr. besked → færre "rate limit").
const GROUP_OF_LINE = [
  ...MORE_GROUPS,
  [/property_|deal_calc|reno_plan|Aktiv boligsag/, "bolig"], [/business_|idea_test|Aktiv forretningsplan/, "forretning"], [/estate_|byggesag_|ejendom_overblik|ejendom_plan|Mine ejendomme|Brugerens ejendomme|Åbne byggesager/, "ejendom"], [/market_analyze|market_ideas|market_thesis|portfolio_check|trade_/, "marked"], [/lead_find|lead_/, "leads"], [/"tool":"waiting"|ads_research/, "leads"], [/"tool":"animate"/, "anim"], [/cloud_pc|Skycomputer/, "skypc"], [/drawing_create/, "tegning"], [/agreement_create|week_plan|payroll|route_day/, "rengoering"],
  [/customer_create|job_create|job_status|invoice_|company_set|employee_create|firma_/, "firma"], [/n8n_run/, "n8n"], [/"tool":"mac"/, "mac"],
  [/mail_check|mail_send|mail_draft|mail_autoreply/, "mail"], [/seo_audit/, "web"],
];
const GROUP_WORDS = {
  bolig: /bolig|hus\b|huse|lejlighed|område|kort\b|cases?\b|til salg|postnummer|købscase|annonce|kontantpris|udbudspris|byd\b|bud\b|kvadratmeter|kvm|m²|lokalplan|grund|tilbyg|boligmarked|renover|istandsæt|handlingsplan|materiale|byggemateriale|marketplace|dba\b|genbrug|brugt|maskine|stillads|håndværker|gør.det.selv|badeværelse|vinduer|isoler|tagsten|marked|investering|købe|sælge|ejendom|bebyggelse/i,
  ejendom: /ejendom|udlejning|udlejer|lejer|husleje|huset|(?<![\p{L}])lån|afdrag|find alt|restance|depositum|regnskab|rente|renter|bidrag|terminsydelse|omlæg|udgift|udgifter|regning|police|aconto|fjernvarme|sælge|salg af|ejendomsskat|grundskyld|realkredit|restgæld|forsikring|renovation|vedligehold|friværdi|cashflow|sommerhus|min bolig|mit hus|mine huse/iu,
  forretning: /rentabl|profitab|startup|marked(?:et)? for|niche|opkøb|due diligence|prognose|break.?even|automatiser|strategi|business|compan|market|\bfirma|beslut|leverandør|eksport|forretningsplan|business ?plan|forretnings|idé|\bide\b|startup|virksomhed|iværksæt|pitch|investor|markedsanalyse|konkurrent|budget|hvad hvis|abonnement|kunder/i,
  skypc: /skycomputer|virtuel|cloud ?pc|desktop|computer|browser|hjemmeside|på nettet|klik|udfyld|formular|book|bestil|find .* (på|hos)|sammenlign priser|log ind|fortsæt|godkend|\bja\b|sluk/i,
  anim: /animation|animér|animer\b|klaptavle|hologram|reel|shorts?\b|video til|neonskilt/i,
  leads: /undersøg\w*.{0,40}(firma|virksomhed|kunde|lead|klinik|butik|dem\b)|(firma|virksomhed|kunde|lead)\w*.{0,60}undersøg|(find|skaf|søg)\w*.{0,40}(virksomhed|firma|kunde|lead)|\bleads?\b|venter på mig|venter der|hvad mangler jeg|skal jeg godkende|ugens tal|konvertering|tilbud blev|min annonce|annoncetekst|annoncer(ne)? fra|(facebook|meta|instagram).?annonce|konkurrent|annoncebibliotek|ad library|leads?\b|kundeemne|nye kunder|find kunder|finde kunder|potentielle kunder|salgsmail|opsøgende|møde med|book.*møde|har (de|nogen) svaret|svar fra|nye svar|kold ?(mail|kanvas)|outreach|prospekt|følge? op|opfølgning/i,
  marked: /aktie|krypto|bedste bud|dine bud|hvad skal jeg købe|bitcoin|\bbtc\b|ethereum|\beth\b|solana|kurs|børs|nasdaq|s&p|novo|mærsk|vestas|invest|portefølje|stige|falde|tesla|nvidia|apple|trader|daytrad|stop.?loss|papirhandel|papirkonto|kursalarm|dagsbudget|tabsloft|nyheder om|simul|tidsmaskine|udbrud|oversolgt|overvågningsliste|watchlist|scan markedet/i,
  tegning: /tegn|plantegning|grundplan|rum\b|værelse|stue|køkken|cad|skitse|planløsning|dxf/i,
  rengoering: /rengør|aftale|ugeplan|rute|løn|besøg|vagt|medarbejder|timer/i,
  firma: /faktura|kunde|medarbejder|firma|cvr|fakturer|opgave til|betalt|regning|tilbud|udgift/i,
  mail: /mail|e-mail|indbakke|svar på|skriv til/i, mac: /mac\b|computer|skærm|lys|lyden|musik|home assistant|åbn app|genvej|kamera|overvåg|alarm|\bdør|lås|\btv\b|fjernsyn|højttaler|sonos|smart ?home|smarthjem|hjemme|huset|støvsuger/i,
  n8n: /n8n|workflow/i, web: /seo|hjemmeside|google|søg|nyhed|pris|i dag|aktuel/i,
  ...MORE_WORDS,
};
const _helpLines = CONTROL_HELP.split("\n");
const _lineGroup = (ln) => (GROUP_OF_LINE.find(([re]) => re.test(ln)) || [null, "core"])[1];

/** Værktøjsteksten til netop denne samtale: kerne + de grupper der nævnes i beskeden eller de seneste beskeder. Ren funktion. */
/** Den aktive boligsag (samme logik som bolig.caseContext, men uden at hente bolig.js synkront). */
function boligCtx() {
  const c = state.settings?.bolig?.case; if (!c || !(c.koebspris || c.adresse)) return "";
  const f = (k, l, u = "") => (c[k] ? `${l}${typeof c[k] === "number" ? c[k].toLocaleString("da-DK") : c[k]}${u}` : "");
  const last = state.settings.bolig.last;
  return `Aktiv boligsag (spørg ikke igen om disse tal; send kun ændringer til property_analyze): ${[f("adresse", ""), f("koebspris", "pris ", " kr"), f("boligareal", "areal ", " m²"), f("grund", "grund ", " m²"), f("m2pris", "område ", " kr/m²"), f("tilbyg_m2", "tilbygning ", " m²"), f("renovering", "renovering ", " kr")].filter(Boolean).join(", ")}.${last ? " Seneste resultat: " + last : ""}`;
}

function byggesagCtx() {
  const S = (state.byggesager || []).filter((x) => !x.afsluttet);
  return S.length ? `Åbne byggesager: ${S.map((x) => x.adresse || x.navn).join("; ")}. Brug byggesag_status for status, frister og næste skridt.` : "";
}
function estatesCtx() {
  const l = state.estates || []; if (!l.length) return "Brugeren har ingen ejendomme registreret endnu (estate_add).";
  return "Brugerens ejendomme: " + l.map((e) => `${e.navn}${e.adresse && e.adresse !== e.navn ? ` (${e.adresse})` : ""}`).join("; ") + ". Brug estate_overview for tal.";
}

function bizCtx() {
  const ps = state.settings?.bizPlans || []; const p = ps.find((x) => x.id === state.settings.bizActive) || ps.at(-1);
  if (!p) return "";
  const a = p.antagelser || {}, r = p.resume || {};
  return `Aktiv forretningsplan: ${p.navn} (idé-score ${p.idetest?.total ?? "?"}/100; pris ${a.pris} kr, ${a.nye_kunder_md} nye kunder i md. 1, vækst ${a.vaekst_pct_md} %/md, churn ${a.churn_pct_md} %/md, CAC ${a.cac} kr; omsætning år 3 ${Math.round(r.aar?.[2]?.omsaetning || 0).toLocaleString("da-DK")} kr, break-even md. ${r.break_even_maaned ?? "> 36"}). Ved "hvad hvis": business_update med kun ændringerne.`;
}

/** Hvilket område hører et værktøj til (bruges af selvtræningen)? */
export const groupOfTool = (tool) => (/^house_draw$/.test(tool) ? "hus" : /^(invoice|customer|employee|job|company|firma)_/.test(tool) ? "firma" : _lineGroup(`"tool":"${tool}"`));
/** Hvilke områder handler beskeden om? */
export function groupsFor(text = "", recent = []) { const hay = [text, ...recent.slice(-4)].join("\n"); return Object.entries(GROUP_WORDS).filter(([, re]) => re.test(hay)).map(([g]) => g); }

export function controlHelpFor(text = "", recent = []) {
  const hay = [text, ...recent.slice(-4)].join("\n");
  const want = new Set(["core", ...Object.entries(GROUP_WORDS).filter(([, re]) => re.test(hay)).map(([g]) => g)]);
  if (want.has("rengoering")) want.add("firma");
  // Nævner brugeren en af sine forbundne tjenester ved navn ("Notion", "Bank – Lunar"), får AI'en værktøjerne med.
  const conns = state.settings?.connectTools || [];
  if (conns.some((c) => c.name && hay.toLowerCase().includes(String(c.name).toLowerCase().split(/[ –-]/)[0]))) want.add("forbind");
  // Nævner brugeren en af sine enheder derhjemme ved navn ("Stue-TV", "Køkken"), får AI'en enheds-værktøjerne med.
  const home = state.settings?.homeDevices || [];
  if (home.some((d) => d.name && d.name.length > 2 && hay.toLowerCase().includes(String(d.name).toLowerCase()))) want.add("enheder");
  const lines = _helpLines.filter((ln) => want.has(_lineGroup(ln)));
  const skipped = Object.keys(GROUP_WORDS).filter((g) => !want.has(g));
  const firms = state.business?.companies || [];
  if (want.has("firma") && firms.length > 1) {
    const act = firms.find((c) => c.id === state.settings?.activeFirm) || firms.find((c) => c.id === "main") || firms[0];
    lines.push(`Brugerens firmaer: ${firms.map((c) => c.navn + (c === act ? " (aktivt)" : "")).join(", ")}. Firma-handlinger lægges i det aktive firma – nævner brugeren et andet firma, så brug firma_skift først.`);
  }
  const sag = [want.has("bolig") ? boligCtx() : "", want.has("forretning") ? [bizKontekst(state), bizCtx()].filter(Boolean).join("\n") : "", want.has("sundhed") ? sundKontekst(state.health || []) : "", want.has("ejendom") ? [estatesCtx(), byggesagCtx()].filter(Boolean).join("\n") : "", want.has("forbind") ? connectCtx(conns) : "", want.has("enheder") ? homeDevicesCtx(home) : ""].filter(Boolean).join("\n");
  return lines.join("\n") + (sag ? "\n" + sag : "") + (skipped.length ? `\n(Flere værktøjer findes til: ${skipped.join(", ")} – de vises når brugeren taler om dem.)` : "");
}

/** Rå JSON-objekter med "tool" i en tekst (uden kodeblok). Ren funktion. */
export function bareToolJSON(text) {
  const t = String(text || ""), out = [];
  for (const m of t.matchAll(/\{\s*"tool"\s*:/g)) {
    let depth = 0, inStr = false, esc2 = false;
    for (let i = m.index; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (esc2) esc2 = false; else if (c === "\\") esc2 = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === "{") depth++; else if (c === "}") { if (--depth === 0) { out.push(t.slice(m.index, i + 1)); break; } }
    }
  }
  return out;
}

/** Finder handlinger i et svar (kun kendte værktøjer). Ren funktion. */
export function parseControl(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/```json\s*(\{[\s\S]*?\})\s*```/g)) {
    try { const o = JSON.parse(m[1]); if (o && ACTIONS[o.tool]) out.push(o); } catch {}
  }
  // Nogle modeller skriver handlingen uden ```json – find også rå {"tool": …}-objekter
  if (!out.length) for (const raw of bareToolJSON(text)) { try { const o = JSON.parse(raw); if (o && ACTIONS[o.tool]) out.push(o); } catch {} }
  return out;
}

/** Kort, menneskelig beskrivelse til kortet i chatten. Ren funktion. */
export function describe(a) {
  switch (a.tool) {
    case "task_create": return `${a.title || "Opgave"}${a.due ? ` (${new Date(a.due).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" })})` : ""}`;
    case "memory_save": return a.content || "";
    case "knowledge_save": return a.title || "";
    case "project": return a.ordre || "";
    case "open_page": return PAGES[a.page] || a.page;
    case "widget_create": return `${a.title || "Kort"} (${LIB[a.type || a.kind]?.title || a.type || a.kind || "note"})`;
    case "page_create": return a.title || "Side";
    case "routine_create": return `${a.name || "Rutine"} – ${KINDS[a.kind] || a.kind}, ${scheduleText(a)}`;
    case "agent_create": return `${a.name} (bygger på ${a.base_agent || "personal"})`;
    case "job_start": return a.goal || "";
    case "mode_set": return { cheap: "Billigst", balanced: "Balanceret", best: "Mest kapabel" }[a.mode] || a.mode;
    case "mail_check": return a.important === true || a.important === "true" ? "vigtige" : a.query ? `søg “${a.query}”` : a.unread ? "ulæste" : "seneste";
    case "mail_send": case "mail_draft": return `til ${a.to}${a.cc ? ` (cc ${a.cc})` : ""}${a.subject ? ` – ${a.subject}` : ""}`;
    case "seo_audit": return a.url || "";
    case "customer_create": case "employee_create": return a.navn || "";
    case "job_create": return `${a.beskrivelse || "Opgave"}${a.kunde ? " for " + a.kunde : ""}${a.dato ? ", " + a.dato : ""}${a.timer ? `, ${a.timer} t` : ""}`;
    case "job_status": return `${a.beskrivelse} → ${a.status}`;
    case "invoice_create": {
      const ex = (a.linjer || []).reduce((t, l) => t + (+l.antal || 1) * (+l.pris || 0), 0);
      return `${a.kunde}: ${(a.linjer || []).length} linje(r), ${Math.round(ex * 1.25).toLocaleString("da-DK")} kr. inkl. moms`;
    }
    case "invoice_from_jobs": return `${a.kunde} á ${a.timepris} kr./t`;
    case "invoice_status": return `#${a.nr} → ${a.status}`;
    case "firma_overview": return a.kunde || "hele firmaet";
    case "drawing_create": return a.navn || (a.rum ? `${a.rum.length} rum` : a.beskrivelse || "");
    case "web_search": return a.q || "";
    case "property_analyze": case "deal_calc": return a.adresse || (a.annonce ? "annoncen" : "") || [a.koebspris && `${Number(a.koebspris).toLocaleString("da-DK")} kr`, a.tilbyg_m2 && `+${a.tilbyg_m2} m²`].filter(Boolean).join(", ") || "den aktive sag";
    case "property_comps": return "kr/m² fra solgte boliger";
    case "reno_plan": return [a.adresse, a.boligareal && `${a.boligareal} m²`, Array.isArray(a.projekter) ? a.projekter.join(", ") : a.projekter].filter(Boolean).join(" · ") || "den aktive bolig";
    case "byggesag_status": return String(a.adresse || "alle byggesager");
    case "byggesag_opdater": return [a.handling, a.adresse, a.tekst].filter(Boolean).join(" · ");
    case "ejendom_plan": return String(a.adresse || "alle købscases");
    case "ejendom_overblik": return "køb, byggesager og drift";
    case "estate_add": return String(a.navn || a.adresse || "");
    case "estate_update": return [a.ejendom, a.udgift && "udgift", a.laan && "lån", a.indtaegt && "leje", a.opgave && "opgave", a.felter && Object.keys(a.felter).join(", "), a.undersoegelse && "undersøgelse"].filter(Boolean).join(" · ");
    case "estate_overview": return String(a.ejendom || "alle ejendomme");
    case "estate_report": return `${a.ejendom || ""} ${a.aar || ""}`.trim();
    case "estate_sale": case "estate_check": case "estate_find": return String(a.ejendom || "");
    case "property_area": return [typeof a.omraade === "string" ? a.omraade : a.omraade ? "tegnet område" : "dit område", a.annoncer ? "boliger fra søgesiden" : ""].filter(Boolean).join(" · ");
    case "business_plan": case "idea_test": return String(a.ide || a.idé || "").slice(0, 120);
    case "business_update": return Object.entries(a.aendringer || {}).map(([k, v]) => `${k} ${v}`).join(", ") || "den aktive plan";
    case "market_analyze": return String(a.symbol || "").toUpperCase();
    case "market_ideas": return "ca. 30 aktier og mønter + din liste";
    case "market_thesis": return a.symbol || "";
    case "portfolio_check": return "din beholdning i Investering";
    case "animate": return String(a.titel || a.type || "");
    case "youtube_video": return String(a.ide || a.idea || "");
    case "waiting": case "quote_stats": return "";
    case "ads_research": return String(a.konkurrent || a.firma || "");
    case "ads_rewrite": return String(a.tekst || "").slice(0, 40);
    case "lead_find": return [a.branche, a.omraade].filter(Boolean).join(" i ");
    case "lead_replies": case "lead_hunt": return "";
    case "trade_news": return String(a.symbol || "").toUpperCase();
    case "lead_research": case "lead_add": case "lead_list": case "lead_draft": case "lead_send": case "lead_status": return String(a.lead || a.navn || a.cvr || "");
    case "trade_scan": case "trade_sim": case "trade_risk": case "trade_alert": case "trade_paper": return String(a.symbol || a.koeb || a.saelg || [].concat(a.symboler || []).join(", ") || "").toUpperCase();
    case "cloud_pc": return a.stop ? "sluk" : typeof a.godkend === "boolean" ? (a.godkend ? "godkendt" : "afvist") : String(a.opgave || "fortsæt").slice(0, 120);
    case "app_create": return `${a.name || "Ny app"}${a.description ? " – " + String(a.description).slice(0, 120) : ""}`;
    case "app_change": return `${a.repo || "?"}: ${String(a.instruction || "").slice(0, 140)}`;
    case "app_list": return "dine apps";
    case "agreement_create": return [a.kunde, a.frekvens, a.ugedag, a.tid].filter(Boolean).join(" · ");
    case "week_plan": case "week_assign": case "route_day": return [a.dato, a.medarbejder].filter(Boolean).join(" · ") || "denne uge";
    case "payroll": return [a.fra, a.til].filter(Boolean).join(" – ") || "denne måned";
    case "invoice_month": return a.maaned || "";
    case "n8n_run": return a.workflow || "";
    case "property_screen": return [a.region || "Hele landet", a.kategori].filter(Boolean).join(" · ");
    case "property_market": return [a.omraade, a.kategori].filter(Boolean).join(" · ");
    case "property_lookup": return a.adresse || "";
    case "house_draw": return a.adresse || "";
    case "deal_calc": return a.koebspris ? `${Number(a.koebspris).toLocaleString("da-DK")} kr` : "";
    case "invoice_send": return `#${a.nr}${a.to ? " til " + a.to : ""}`;
    case "firma_skift": return a.navn || "";
    case "firma_create": return [a.navn, a.branche].filter(Boolean).join(" · ");
    case "company_set": return ["navn", "cvr", "bank"].map((k) => a[k]).filter(Boolean).join(" · ");
    case "mac": return `${a.action}${a.args ? " " + Object.values(a.args).join(" ").slice(0, 80) : ""}`;
    default: return describeMore(a);
  }
}

export function scheduleText(a) {
  const t = a.time || "07:00";
  return { weekdays: `hverdage kl. ${t}`, weekly: `hver uge kl. ${t}`, hourly: "hver time" }[a.freq] || `hver dag kl. ${t}`;
}

/** Bygger rutinen til serveren. Ren funktion (testes). */
export function routineBody(a) {
  const kind = KINDS[a.kind] ? a.kind : "notify";
  const config = {};
  if (kind === "agent_prompt") config.prompt = String(a.prompt || a.name || "");
  if (kind === "agent_job") { config.goal = String(a.goal || a.prompt || a.name || ""); config.agent = a.agent || "planning"; }
  if (kind === "web_watch") { config.url = String(a.url || ""); if (a.contains) config.contains = String(a.contains); }
  if (kind === "github_scout" && Array.isArray(a.topics)) config.topics = a.topics.slice(0, 8);
  if (kind === "notify") config.message = String(a.message || a.name || "");
  return { name: String(a.name || KINDS[kind]).slice(0, 200), kind, enabled: true, config,
    cron: cronFrom({ freq: a.freq || "daily", time: a.time || "07:00", weekday: a.weekday ?? 1 }) };
}

/** Normaliserer et kort til forsiden. Ren funktion. */
export function widgetFrom(a) {
  const type = a.type || a.kind;
  if (LIB[type]) return { id: uid(), owner: dashOwner(), kind: "lib", type, title: String(a.title || LIB[type].title).slice(0, 80),
    cfg: cleanCfg(type, { ...a, ...(a.cfg || a.config || {}) }), createdAt: Date.now() };
  a = { ...a, kind: WIDGET_KINDS.includes(type) ? type : a.kind };
  const kind = WIDGET_KINDS.includes(a.kind) ? a.kind : "note";
  const items = (Array.isArray(a.items) ? a.items : String(a.items || "").split("\n")).map((x) => String(x).trim()).filter(Boolean).slice(0, 20);
  return { id: uid(), owner: dashOwner(), kind, title: String(a.title || "Mit kort").slice(0, 80), text: String(a.text || "").slice(0, 4000),
    items: kind === "checklist" ? items.map((t) => ({ t: t.slice(0, 200), done: false })) : items.map((t) => t.slice(0, 300)),
    filter: String(a.filter || "").slice(0, 60), value: String(a.value ?? "").slice(0, 40), label: String(a.label || "").slice(0, 80),
    createdAt: Date.now() };
}

/** Link i et kort: "Navn|side" eller "Navn|https://…" → { name, page } / { name, url }. Ren funktion. */
export function parseLink(s) {
  const [name, target = name] = String(s).split("|").map((x) => x.trim());
  if (/^https:\/\//i.test(target)) return { name, url: target };
  if (/^page:[\w-]{1,40}$/.test(target)) return { name, studio: target.slice(5) };
  return PAGES[target] ? { name, page: target } : { name, page: null };
}

/** Udfører en handling. deps: { go, applyAction, api: {automations, customAgents, jobs, mode, mail, devices}, isConnected }.
 *  Returnerer { ok, text, html? }. */
/** "Find de bedste cases i 8600 Silkeborg" skal gennemgå boligerne – også når AI'en valgte markedstal eller kommune-screening.
 *  Ren funktion (testes). */
export function rerouteProperty(a, userText = "") {
  if (!a || !["property_market", "property_screen"].includes(a.tool)) return a;
  const t = String(userText || "");
  if (!/\b(?:købs)?cases?\b|købscase|boliger til salg|bedste boliger|boligkøb/i.test(t)) return a;
  const sted = a.omraade || (t.match(/\b[1-9]\d{3}\s+[A-ZÆØÅ][\wæøå-]+|\b[A-ZÆØÅ][\wæøå-]+\s+[1-9]\d{3}\b/) || [])[0] || "";
  if (!sted && a.tool === "property_screen") return a;              // ingen by nævnt → kommune-screening er rigtig
  return { tool: "property_area", ...(sted ? { omraade: String(sted).trim() } : {}), ...(a.kategori ? { kategori: a.kategori } : {}) };
}

export async function runControl(a, deps) {
  a = rerouteProperty(a, deps?.userText);
  const spec = ACTIONS[a.tool];
  if (!spec) return { ok: false, text: "Ukendt handling" };
  if (deps.isOwner && !deps.isOwner() && (OWNER_TOOLS.has(a.tool) || (a.tool === "open_page" && OWNER_PAGES.has(a.page)))) return { ok: false, text: "Kun ejeren har adgang til dette" };
  if (spec.server && !deps.isConnected()) return { ok: false, text: "Log ind under Konto for at bruge dette" };
  const api = deps.api;
  switch (a.tool) {
    case "task_create": case "memory_save": case "knowledge_save":
      return { ok: true, text: deps.applyAction(a) };
    case "project": { const PU = await import("./projekt-ui.js"), o = PU.forstaa(a.ordre); return o ? { ok: true, text: (await PU.udfoer(o)).svar } : { ok: false, text: "Det forstod jeg ikke. Sig fx: læg tegningen i projektet Sommerhus." }; }
    case "open_page":
      if (!PAGES[a.page]) return { ok: false, text: "Ukendt side" };
      deps.go(a.page); return { ok: true, text: `Åbnede ${PAGES[a.page]}` };
    case "widget_create": {
      const w = widgetFrom(a);
      state.settings.customWidgets = [...(state.settings.customWidgets || []), w].slice(-40); save("settings");
      return { ok: true, text: `“${w.title}” er lagt på forsiden` };
    }
    case "page_create": {
      const blocks = normalizeBlocks(a.blocks, a.content || "");
      if (!blocks.length) return { ok: false, text: "Siden var tom" };
      const p = { id: uid(), title: String(a.title || "Ny side").slice(0, 80), blocks, content: pageText(blocks).slice(0, 20000), createdAt: Date.now() };
      state.settings.customPages = upsertPage(state.settings.customPages, p).slice(-30); save("settings");
      const saved = state.settings.customPages.find((x) => x.title.toLowerCase() === p.title.toLowerCase()) || p;
      return { ok: true, text: `Siden “${saved.title}” er klar (${blocks.length} blokke)`, pageId: saved.id, studio: true };
    }
    case "routine_create": {
      const r = await api.automations.create(routineBody(a));
      return { ok: true, text: `Rutinen “${r.name}” er slået til` };
    }
    case "agent_create": {
      const r = await api.customAgents.create({ name: String(a.name || "Min agent").slice(0, 60), base_agent: a.base_agent || "personal",
        instructions: String(a.instructions || "").slice(0, 6000), mode: ["cheap", "balanced", "best", "private"].includes(a.mode) ? a.mode : "" });
      return { ok: true, text: `Agenten “${r.name}” er oprettet` };
    }
    case "job_start": {
      const j = await api.jobs.create(String(a.goal || ""), a.agent || "planning", true);
      return { ok: j.status === "succeeded", text: j.status === "succeeded" ? "Agenten er færdig" : `Opgaven: ${j.status}${j.error ? " – " + j.error : ""}`,
        html: j.result ? md(j.result) : "" };
    }
    case "mode_set": {
      await api.mode.set(a.mode);
      return { ok: true, text: `Model: ${describe(a)}` };
    }
    case "mail_check": {
      const list = await api.mail.inbox(String(a.query || ""), !!a.unread);
      if (a.important === true || a.important === "true") {
        // Mail-assistenten på serveren: kategori, grunde, beløb og frist for hver vigtig mail (samme som forsiden)
        try {
          const { loadBrief } = await import("./mail-brief.js");
          const b = await loadBrief({ force: true });
          if (b?.items) {
            const imp = b.important || [];
            return { ok: true, mails: imp.slice(0, 8).map((i) => ({ ...i, snippet: [i.ai || (i.reasons || []).join(" · "), i.snippet].filter(Boolean).join(" — ") })),
              text: b.headline,
              lead: `${b.headline}\n` + imp.slice(0, 8).map((i) => `${i.from_name}: ${i.subject} [${i.cat_label}; ${(i.reasons || []).join(", ")}${i.amount ? `; ${Math.round(i.amount)} kr.` : ""}${i.due ? `; frist ${i.due}` : ""}] uid=${i.uid}`).join("\n") };
          }
        } catch {}
        const imp = importantMails(list), auto = list.length - imp.length;
        return { ok: true, mails: imp.slice(0, 8),
          text: imp.length ? `${imp.length} vigtige${auto ? ` (${auto} automatiske sorteret fra: notifikationer, nyhedsbreve)` : ""}`
            : list.length ? `Ingen vigtige – kun ${list.length} automatiske (notifikationer, nyhedsbreve)` : "Ingen mails" };
      }
      return { ok: true, text: list.length ? `${list.length} mails` : "Ingen mails", mails: list.slice(0, 8) };
    }
    case "mail_send": {
      // Samme adressekontrol som serveren. Med mail-skriveren (appen) ser brugeren hele mailen og trykker selv "Ja, send".
      const rc = checkRecipients({ to: a.to, cc: a.cc, bcc: a.bcc });
      if (!a.text) return { ok: false, text: "Mangler tekst" };
      if (!rc.ok) return { ok: false, text: rc.errors[0] };
      const mailBody = { to: rc.to, cc: rc.cc, bcc: rc.bcc, subject: a.subject || "", text: String(a.text), reply_to_uid: a.reply_to_uid || "" };
      if (deps.compose) {
        const res = await deps.compose({ ...mailBody, replyUid: mailBody.reply_to_uid });
        return res ? { ok: true, text: deliveryText(res, rc.to) } : { ok: false, text: "Ikke sendt" };
      }
      const cc = rc.cc.length ? `\nCC: ${rc.cc.join(", ")}` : "", bcc = rc.bcc.length ? `\nBCC: ${rc.bcc.join(", ")}` : "";
      if (!deps.confirm(`Send mail til ${rc.to.join(", ")}?${cc}${bcc}\n\n${String(a.text).slice(0, 400)}`)) return { ok: false, text: "Ikke sendt" };
      const sent = await api.mail.send(mailBody);
      if (sent?.draft) return { ok: true, text: `Mailen ligger som kladde i Gmail – åbn den og tryk Send${sent.url ? `: ${sent.url}` : ""}` };
      return { ok: true, text: "Mailen er sendt" };
    }
    case "mail_autoreply": {
      const M = await import("./mail-ui.js");
      const o = await M.runAuto({});
      if (!o) return { ok: true, text: "Jarvis er allerede i gang med dine mails" };
      const t = [o.sendt && `${o.sendt} svar sendt`, o.kladde && `${o.kladde} svarudkast ligger som kladder`, o.skip && `${o.skip} krævede ikke svar`, o.fejl && `${o.fejl} fejlede`].filter(Boolean).join(", ");
      return { ok: true, text: t ? `${t}. Se dem under Mail → Jarvis svarer.` : "Ingen nye mails, der skal besvares." };
    }
    case "mail_draft": {
      const rc = checkRecipients({ to: a.to, cc: a.cc, bcc: a.bcc });
      if (!a.text) return { ok: false, text: "Mangler tekst" };
      if (!rc.ok) return { ok: false, text: rc.errors[0] };
      const d = await api.mail.draft({ to: rc.to, cc: rc.cc, bcc: rc.bcc, subject: a.subject || "", text: String(a.text), reply_to_uid: a.reply_to_uid || "" });
      return { ok: true, text: `Kladden er gemt${d?.account ? ` i ${d.account}` : ""} – den er ikke sendt${d?.url ? `: ${d.url}` : ""}` };
    }
    case "customer_create": case "employee_create": case "job_create": case "job_status": case "invoice_create":
    case "invoice_from_jobs": case "invoice_status": case "firma_overview": {
      const F = await import("./firms.js");
      const all = F.ensureFirms(state.business ||= {}, state.settings), fm = F.activeFirm(all, state.settings);
      const tagF = all.companies.length > 1 ? ` (${fm.navn})` : "";
      const k = (n) => Math.round(n).toLocaleString("da-DK") + " kr.";
      const text = F.withFirm(all, fm.id, (b) => {
        biz.ensure(b);
        if (a.tool === "firma_overview") return (tagF ? `**${fm.navn}**\n` : "") + biz.overview(b, a.kunde || "");
        if (a.tool === "customer_create") { const r = biz.upsertCustomer(b, a); return (r.created ? `Kunden ${r.customer.navn} er oprettet` : `${r.customer.navn} er opdateret`) + tagF; }
        if (a.tool === "employee_create") { const r = biz.upsertEmployee(b, a); return (r.created ? `${r.employee.navn} er oprettet som medarbejder` : `${r.employee.navn} er opdateret`) + tagF; }
        if (a.tool === "job_create") { const r = biz.addJob(b, a); return `Opgaven er lagt i Firma${tagF}${r.customer ? " for " + r.customer.navn : ""}${a.medarbejder && !r.employee ? ` (kender ikke medarbejderen ${a.medarbejder})` : ""}`; }
        if (a.tool === "job_status") { const j = biz.setJobStatus(b, a.beskrivelse, a.status); return `“${j.beskrivelse}” er nu ${j.status}`; }
        if (a.tool === "invoice_create") { const r = biz.addInvoice(b, a); return `Faktura #${r.invoice.nr}${tagF} til ${r.customer.navn}: ${k(r.totals.ex)} + moms = ${k(r.totals.total)} (kladde)${r.createdCustomer ? ` – ${r.customer.navn} er oprettet som ny kunde` : ""}`; }
        if (a.tool === "invoice_from_jobs") { const r = biz.invoiceFromJobs(b, a.kunde, a.timepris); return `Faktura #${r.invoice.nr}${tagF} til ${r.customer.navn} for ${r.jobs} udførte opgave(r): ${k(r.totals.total)} inkl. moms (kladde)`; }
        if (a.tool === "invoice_status") { const i = biz.setInvoiceStatus(b, a.nr, a.status); return `Faktura #${i.nr} er nu ${i.status}`; }
        return "";
      });
      if (a.tool !== "firma_overview") save("business");
      return { ok: true, text };
    }
    case "firma_skift": case "firma_create": {
      const F = await import("./firms.js");
      const all = F.ensureFirms(state.business ||= {}, state.settings);
      if (a.tool === "firma_create") {
        const c = F.addFirm(all, a); save("business");
        state.settings.activeFirm = c.id; save("settings");
        return { ok: true, text: `Firmaet ${c.navn} er oprettet, og du arbejder nu i det. Nye kunder, opgaver og fakturaer lægges her.`, openPage: "firma" };
      }
      const c = F.findFirm(all, a.navn);
      if (!c) return { ok: false, text: `Kender intet firma der hedder "${a.navn}". Dine firmaer: ${all.companies.map((x) => x.navn).join(", ")}` };
      state.settings.activeFirm = c.id; save("settings");
      return { ok: true, text: `Du arbejder nu i ${c.navn}`, openPage: "firma" };
    }
    case "web_search": {
      const r = await api.search(String(a.q || ""));
      const seen = new Set(), src = (r.sources || []).filter((x) => /^https?:\/\//i.test(x?.url || "") && !seen.has(x.url) && seen.add(x.url)).slice(0, 6);
      let text = cleanCites(r.answer || "").trim() || (src.length ? "Fandt disse kilder:" : "Fandt ikke noget på nettet om det.");
      if (text.length > 1800) { const cut = text.slice(0, 1800), nl = cut.lastIndexOf("\n"); text = (nl > 900 ? cut.slice(0, nl) : cut.replace(/\s+\S*$/, "")) + " …"; }   // klip ved en hel linje, ikke midt i et link
      return { ok: true, text, rich: true,
        html: src.length ? `<div class="srcs web-srcs">${src.map((x, k) => `<a class="src" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><b>${k + 1}</b><span>${esc(String(x.title || hostOf(x.url)).split(/ [–|] /)[0].slice(0, 48))}<small>${esc(hostOf(x.url))}</small></span></a>`).join("")}</div>` : "" };
    }
    case "agreement_create": case "week_plan": case "week_assign": case "route_day": case "payroll": case "invoice_month": {
      const C = await import("./clean-ops.js"), F = await import("./firms.js");
      const all = F.ensureFirms(state.business ||= {}, state.settings), fm = F.activeFirm(all, state.settings);
      const b = C.ensure(F.scope(all, fm.id));
      const save = (key) => { F.commit(all, b); return saveState(key); };
      const today = C.iso(new Date()), dato = /^\d{4}-\d{2}-\d{2}$/.test(a.dato || "") ? a.dato : today;
      const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr";
      if (a.tool === "agreement_create") {
        const r = C.addAgreement(b, a); const n = C.generateJobs(b, today, C.addDays(today, 27)); save("business");
        return { ok: true, text: `Fast aftale med ${r.customer.navn}: ${C.FREKVENS[r.agreement.frekvens].navn.toLowerCase()}, ${C.DAGE[r.agreement.ugedag].toLowerCase()} kl. ${r.agreement.tid}, ${r.agreement.timer} t. ${n} besøg lagt ind de næste 4 uger.`, openPage: "firma" };
      }
      if (a.tool === "week_assign") { const n = C.autoAssign(b, dato); save("business"); return { ok: true, text: n ? `${n} besøg fordelt på medarbejderne.` : "Der var ingen besøg at fordele (eller ingen ledig tid).", openPage: "firma" }; }
      if (a.tool === "week_plan") {
        C.generateJobs(b, C.monday(dato), C.addDays(C.monday(dato), 6)); save("business");
        const p = C.weekPlan(b, dato);
        return { ok: true, text: `Uge fra ${p.start}: ${p.timer_i_alt} timer.\n${p.people.map((x) => `${x.navn}: ${x.uge} t`).join(" · ") || "Ingen medarbejdere"}${p.advarsler.length ? "\n⚠ " + p.advarsler.join("\n⚠ ") : "\nIngen konflikter."}`, openPage: "firma" };
      }
      if (a.tool === "route_day") {
        const r = C.route(b, dato, a.medarbejder || "");
        return { ok: true, text: r.stops.length ? `${r.dato}: ${r.stops.length} besøg, ${r.timer} t\n${r.stops.map((x) => `${x.tid} ${x.kunde} – ${x.adresse || "ingen adresse"}${x.noter ? " (" + x.noter + ")" : ""}`).join("\n")}` : `Ingen besøg ${r.dato}.`,
          html: r.maps ? `<a class="btn sub sm" href="${esc(r.maps)}" target="_blank" rel="noopener">Åbn ruten i Google Maps</a>` : "" };
      }
      if (a.tool === "payroll") {
        const fra = a.fra || `${today.slice(0, 7)}-01`, til = a.til || today;
        const p = C.payroll(b, fra, til), d = C.customerProfit(b, fra, til);
        return { ok: true, text: `Løn ${fra}–${til}: ${kr(p.i_alt)} (${p.timer} t inkl. ${p.tillaeg_pct} % feriepenge)\n${p.rows.map((r) => `${r.navn}: ${r.timer} t = ${kr(r.i_alt)}`).join("\n")}\nDækningsbidrag: ${kr(d.db)}${d.db_pct != null ? ` (${d.db_pct} %)` : ""}${d.lav.length ? `\n⚠ Lavt DB: ${d.lav.join(", ")}` : ""}`, openPage: "firma" };
      }
      const r = C.invoiceMonth(b, a.maaned || today.slice(0, 7)); save("business");
      return { ok: true, text: r.length ? `${r.length} fakturaer oprettet som kladder:\n${r.map((x) => `#${x.nr} ${x.kunde} ${kr(x.total)} inkl. moms`).join("\n")}` : "Ingen udførte besøg at fakturere i måneden.", openPage: "firma" };
    }
    case "n8n_run": {
      const r = await api.post("/api/n8n/run", { name: String(a.workflow || ""), data: a.data && typeof a.data === "object" ? a.data : {} });
      return { ok: !!r.ok, text: `n8n "${a.workflow}": ${r.ok ? "kørt" : "fejlede"} (HTTP ${r.status})${r.svar ? "\n" + (typeof r.svar === "string" ? r.svar : JSON.stringify(r.svar)).slice(0, 400) : ""}` };
    }
    case "property_screen": {
      const B = await import("./bolig.js");
      const r = await api.get(`/api/property/screen?region=${encodeURIComponent(a.region || "")}&kategori=${encodeURIComponent(a.kategori || "hus")}`);
      const top = (r.omraader || []).slice(0, 5).map((x, k) => `${k + 1}. ${x.omraade}: ${x.m2_pris} kr/m², ${x.hvorfor}`).join("\n");
      return { ok: true, text: `${r.region} (${r.kategori}) – bedste områder at kigge på:\n${top}`, html: B.screenHtml(r) };
    }
    case "property_market": {
      const B = await import("./bolig.js");
      const r = await api.get(`/api/property/market?omraade=${encodeURIComponent(a.omraade || "")}&kategori=${encodeURIComponent(a.kategori || "hus")}`);
      return { ok: true, text: `${r.omraade}: ${r.m2_pris} kr/m² (${r.kvartal}), ${r.aendring_1aar_pct ?? "?"} % på et år, salgstid ${r.salgstid_dage ?? "?"} dage, afslag ${r.afslag_pct ?? "?"} %.`, html: B.marketHtml(r) };
    }
    case "house_draw": {
      const adr = String(a.adresse || "").trim();
      if (!adr) return { ok: false, text: "Skriv adressen, fx \"Danmarksgade 31, Ikast\"." };
      const m2 = +a.tilbygning_m2 || 0;
      return { ok: true, text: `Henter alt om ${adr} og tegner huset …`, startCase: { adresse: adr, purpose: "projekt", annex: m2 ? { m2, side: a.side || null } : null } };
    }
    case "property_lookup": {
      const B = await import("./bolig.js");
      const q = new URLSearchParams({ adresse: a.adresse || "" }); if (a.grund) q.set("grund", a.grund); if (a.areal) q.set("areal", a.areal);
      const r = await api.get(`/api/property/lookup?${q}`);
      const b = r.byggeret || {};
      return { ok: true, text: `${r.adresse?.adresse || a.adresse}: bebyggelsesprocent ${b.bebygpct} % (${b.kilde})${b.rest_m2 != null ? `, kan bygge ca. ${b.rest_m2} m² til` : ""}${r.plan?.lokalplan ? `, lokalplan ${r.plan.lokalplan.nr}` : ", ingen lokalplan fundet"}${r.marked?.m2_pris ? `, område ${r.marked.m2_pris} kr/m²` : ""}.`, html: B.lookupHtml(r) };
    }
    case "market_ideas": {
      const [Bud, { state: st }] = await Promise.all([import("./invest-bud.js"), import("./core.js")]);
      const res = await api.get(`/api/markets/ideas?symbols=${encodeURIComponent((st.settings.trader?.watch || []).slice(0, 12).join(","))}`);
      const i = (st.settings.invest ||= {}), før = (i.bud || []).length; i.bud = Bud.snapshotPicks(i.bud || [], res); if (i.bud.length !== før) save("settings");
      // Tænk videre: næste skridt med det øverste bud (for/imod, tidsmaskinen, passer det til beholdningen)
      const top = res?.bud?.[0], Ts = await import("./tjek-smart.js");
      const nxt = top ? Ts.asksHtml([[`For og imod ${top.navn}`, `Hvad taler for og imod ${top.symbol || top.navn}?`], [`Simulér ${top.navn}`, `Simulér en handel i ${top.symbol || top.navn} (tidsmaskinen)`],
        (st.settings.invest?.holdings || []).length ? ["Passer toppen til min beholdning?", `Tjek min beholdning, og sig om ${top.navn} ville gøre den bedre eller dårligere spredt.`] : ["Hvordan kommer jeg i gang?", "Jeg har ingen papirer endnu. Hvordan kommer jeg fornuftigt i gang med at investere – kort, uden at anbefale konkrete køb?"]]) : "";
      return { ok: true, lead: "", text: Bud.budText(res), html: `${Bud.budChatHtml(res)}<p><button type="button" class="btn sub sm" data-mk="tab:bud">Åbn Jarvis' bud i Investering</button></p>${nxt}` };
    }
    case "market_thesis": {
      const sym = String(a.symbol || "").trim(); if (!sym) return { ok: false, text: "Hvilket papir? Skriv fx novo, NVDA eller btc." };
      const Bud = await import("./invest-bud.js"), t = await api.get(`/api/markets/thesis?symbol=${encodeURIComponent(sym)}`);
      const side = (k) => (t[k] || []).map((p) => p.tekst).join("; ") || "ingen punkter";
      return { ok: true, lead: "", text: `${t.navn} (score ${t.score} af 100). ${t.kort || ""} FOR: ${side("for")}. IMOD: ${side("imod")}. ${t.forbehold} Gengiv begge sider og sig ikke køb eller sælg.`,
        html: `<div class="ec"><h4>${esc(t.navn || sym)} · score ${t.score} af 100</h4>${Bud.thesisHtml(t)}<p><button type="button" class="btn sub sm" data-mk="open:${esc(sym)}">Åbn papiret i Investering</button></p>${(await import("./tjek-smart.js")).asksHtml([[`Simulér ${t.navn || sym}`, `Simulér en handel i ${sym} (tidsmaskinen)`], ["Seneste nyheder", `Hvad er de seneste nyheder om ${sym}, og hvad betyder de?`], ["Sæt en kursalarm", `Sæt en kursalarm på ${sym} ved det foreslåede stop, så jeg får besked.`]])}</div>` };
    }
    case "portfolio_check": {
      const [Bud, Inv, { state: st }] = await Promise.all([import("./invest-bud.js"), import("./invest.js"), import("./core.js")]);
      const hold = st.settings.invest?.holdings || [];
      if (!hold.length) return { ok: false, text: "Der står ingen papirer i beholdningen endnu. Tilføj dem under Investering → Mine papirer.", html: `<p><button type="button" class="btn sub sm" data-mk="tab:mine">Åbn Mine papirer</button></p>` };
      const q = await api.get(`/api/markets/quotes?symbols=${encodeURIComponent(Inv.symbolsToFetch([], hold).join(","))}`);
      const pv = Inv.portfolioValue(hold, q.kurser || []), rows = pv.rows.filter((r) => r.vaerdi_dkk > 0);
      if (!rows.length) return { ok: false, text: "Jeg kunne ikke hente kurser til beholdningen lige nu." };
      const risk = await api.post("/api/markets/risk", { positioner: rows.map((r) => ({ sym: r.sym, vaerdi: Math.round(r.vaerdi_dkk) })) });
      const navne = Object.fromEntries(rows.map((r) => [Inv.keyOf(r.sym), r.navn])), fund = Bud.checkup(risk, null, navne);
      const nxtP = (await import("./tjek-smart.js")).asksHtml([["Hvad er det største problem?", "Hvad er det største problem i min beholdning lige nu, og hvilke muligheder har jeg for at gøre noget ved det? Ingen konkrete købsråd."], ["Hvad sker der i et krak?", "Hvad ville der ske med min beholdning, hvis markedet faldt 30 %? Brug tallene fra tjekket."], ["Hvordan ser god spredning ud?", "Hvordan ser god spredning ud for en beholdning som min – i princippet, uden at anbefale konkrete papirer?"]]);
      return { ok: true, lead: "", text: Bud.checkupText(fund, risk), html: `${Bud.checkupHtml(fund)}${Bud.riskHtml(risk, navne, rows.reduce((x, r) => x + r.vaerdi_dkk, 0), false)}<p><button type="button" class="btn sub sm" data-mk="tab:mine">Åbn Mine papirer</button></p>${nxtP}` };
    }
    case "business_plan": case "idea_test": case "business_update": case "market_analyze": {
      const F = await import("./forretning.js");
      return { business_plan: F.businessPlan, idea_test: F.ideaTest, business_update: F.businessUpdate, market_analyze: F.marketAnalyze }[a.tool](a, api);
    }
    case "animate": { const A = await import("./anim-ui.js"); return A.animateTool(a, deps); }
    case "youtube_video": { const Y = await import("./yt-studio-ui.js"); return Y.youtubeTool(a, deps); }
    case "waiting": case "quote_stats": { const W = await import("./waiting.js"); return a.tool === "waiting" ? W.waitingTool(a, { ...deps, api }) : W.quoteStatsTool(); }
    case "ads_research": case "ads_rewrite": { const A = await import("./ads.js"); return (a.tool === "ads_research" ? A.adsResearch : A.adsRewrite)(a, { ...deps, api }); }
    case "lead_replies": case "lead_meeting":
    case "lead_find": case "lead_hunt": case "lead_research": case "lead_add": case "lead_list": case "lead_draft": case "lead_send": case "lead_status": {
      const Ld = await import("./leads.js");
      return { lead_find: Ld.leadFind, lead_research: Ld.leadResearch, lead_hunt: Ld.leadHunt, lead_add: Ld.leadAdd, lead_list: Ld.leadList, lead_draft: Ld.leadDraft, lead_send: Ld.leadSend, lead_status: Ld.leadStatus, lead_replies: Ld.leadReplies, lead_meeting: Ld.leadMeeting }[a.tool](a, { ...deps, api });
    }
    case "trade_news":
    case "trade_scan": case "trade_sim": case "trade_risk": case "trade_alert": case "trade_paper": {
      const T = await import("./trader.js");
      return { trade_scan: T.tradeScan, trade_sim: T.tradeSim, trade_risk: T.tradeRisk, trade_alert: T.tradeAlert, trade_paper: T.tradePaper, trade_news: T.tradeNews }[a.tool](a, api);
    }
    case "cloud_pc": {
      const S = await import("./skycomputer.js");
      return S.runCloudPc(a, api);
    }
    case "byggesag_status": case "byggesag_opdater": case "ejendom_overblik": case "ejendom_plan": {
      const J = await import("./ejd-chat.js");
      return { byggesag_status: J.sagStatusChat, byggesag_opdater: J.sagOpdater, ejendom_overblik: J.overblikChat, ejendom_plan: J.planChat }[a.tool](a);
    }
    case "estate_add": case "estate_update": case "estate_overview": case "estate_report": case "estate_sale": case "estate_check": case "estate_find": {
      const E = await import("./estates-chat.js");
      return { estate_add: E.estateAdd, estate_update: E.estateUpdate, estate_overview: E.estateOverview, estate_report: E.estateReport, estate_sale: E.estateSale, estate_check: E.estateCheck, estate_find: E.estateFind }[a.tool](a, { generate: deps.generate });
    }
    case "property_area": {
      const K = await import("./bolig-kort.js");
      return K.areaScan(a, { api, get: (p) => api.get(p, { timeoutMs: 120000 }), generate: deps.generate, userText: deps.userText });
    }
    case "deal_calc": case "property_analyze": {
      const B = await import("./bolig.js");
      return B.analyzeProperty(a, { api, isConnected: deps.isConnected, generate: deps.generate, userText: deps.userText });
    }
    case "reno_plan": {
      const R = await import("./reno-plan.js");
      const s = (state.settings.bolig ||= {});
      let r = R.renoPlanAction(a, s), note = "";
      // Jarvis søger selv på DBA efter de ting, hvor brugt sparer mest (højst 6 søgninger, 6 timers hukommelse) – som ChatGPT ville slå op
      if (r.ok && deps?.api && deps.isConnected?.()) {
        try {
          const res = await Promise.race([R.autoSearch(r.plan, s, deps.api), new Promise((ok) => setTimeout(() => ok(null), 25000))]);
          if (res?.soegt.length) { r = R.renoPlanAction(a, s); note = `\nJeg søgte selv på DBA efter ${res.soegt.join(", ")} og fandt ${res.nye} nye annoncer.`; }
          else if (res?.fejl) note = "\nDBA svarede ikke lige nu – tryk \"Søg på DBA nu\" på planen for at prøve igen.";
        } catch { note = "\nJeg kunne ikke søge på DBA lige nu – tryk \"Søg på DBA nu\" på planen for at prøve igen."; }
      }
      if (r.ok) { R.applyPlan(s, r.plan); save("settings"); }
      return { ok: r.ok, text: r.text + note, html: r.html };
    }
    case "property_comps": {
      const B = await import("./bolig.js");
      const r = B.compsFromText(a.solgte === "brugerens besked" || !a.solgte ? deps.userText : a.solgte);
      if (!r.antal) return { ok: false, text: "Fandt ingen linjer med både pris (kr) og m²." };
      const s = (state.settings.bolig ||= {});
      if (r.antal >= 3) { (s.case ||= {}).m2pris = r.median_kr_m2; (s.kilder ||= {}).m2pris = "naboernes handler"; save("settings"); }
      const text = `Naboernes handler: ${r.median_kr_m2.toLocaleString("da-DK")} kr/m² (median af ${r.antal}, ${r.min.toLocaleString("da-DK")}–${r.max.toLocaleString("da-DK")}).${r.antal >= 3 ? " Bruges nu i boligsagen." : " For få handler – brug mindst 3."}`;
      if (r.antal >= 3 && s.case?.koebspris && s.case?.boligareal) { const x = await B.analyzeProperty({ uden_opslag: true }, { isConnected: () => false }); return { ...x, text: text + "\n" + x.text }; }
      return { ok: true, text };
    }
    case "company_set": {
      const keep = Object.fromEntries(["navn", "adresse", "cvr", "tlf", "email", "bank", "frist"].filter((k) => a[k] != null && a[k] !== "").map((k) => [k, k === "frist" ? (+a[k] || 8) : String(a[k]).slice(0, 200)]));
      if (keep.email) { keep.email = normalizeEmail(keep.email); if (!isValidEmail(keep.email)) return { ok: false, text: `${keep.email} er ikke en gyldig mailadresse: ${emailProblem(keep.email)}` }; }
      const F = await import("./firms.js");
      const all = F.ensureFirms(state.business ||= {}, state.settings), fm = F.activeFirm(all, state.settings);
      F.updateFirm(all, fm.id, keep); save("business");
      if (fm.id === F.MAIN) { state.settings.company = { ...(state.settings.company || {}), ...keep }; save("settings"); }
      return { ok: true, text: `Firmaoplysningerne for ${fm.navn} er gemt og bruges på fakturaer` };
    }
    case "invoice_send": {
      const F = await import("./firms.js");
      const all = F.ensureFirms(state.business ||= {}, state.settings), fm = F.activeFirm(all, state.settings);
      const b = biz.ensure(F.scope(all, fm.id)), inv = b.invoices.find((i) => String(i.nr) === String(a.nr));
      if (!inv) return { ok: false, text: `Faktura ${a.nr} findes ikke` };
      const c = b.customers.find((x) => x.id === inv.kunde) || {};
      const to = normalizeEmail(String(a.to || c.email || ""));
      if (!to) return { ok: false, text: `Jeg mangler ${c.navn || "kundens"} e-mail – sig den, så gemmer jeg den på kunden` };
      if (!isValidEmail(to)) return { ok: false, text: `${to} er ikke en gyldig mailadresse: ${emailProblem(to)}` };
      const co = F.firmInfo(all, fm.id, state.settings), t = biz.invoiceTotals(inv);
      const pdf = invoicePdf(inv, c, co);
      const text = String(a.text || `Hej${c.kontakt ? " " + c.kontakt.split(" ")[0] : ""}\n\nHermed faktura nr. ${inv.nr} på ${Math.round(t.total).toLocaleString("da-DK")} kr. inkl. moms.\n\nMed venlig hilsen\n${co.navn || "Success Cleaning ApS"}`);
      if (!deps.confirm(`Send faktura ${inv.nr} (${Math.round(t.total).toLocaleString("da-DK")} kr. inkl. moms) som PDF til ${to}?\n\n${text.slice(0, 300)}`)) return { ok: false, text: "Ikke sendt" };
      const sent = await api.mail.send({ to: [to], subject: `Faktura ${inv.nr} fra ${co.navn || "Success Cleaning ApS"}`, text,
        attachments: [{ filename: `faktura-${inv.nr}.pdf`, mime: "application/pdf", content_b64: toBase64(pdf) }] });
      if (sent?.draft) {
        if (!c.email && c.id) { c.email = to; save("business"); }
        return { ok: true, text: `Faktura ${inv.nr} ligger som kladde i Gmail med PDF'en vedhæftet – tryk Send i Gmail${sent.url ? `: ${sent.url}` : ""}. Den markeres som sendt, når du siger til.` };
      }
      if (inv.status === "kladde") inv.status = "sendt";
      if (!c.email && c.id) c.email = to;
      save("business");
      return { ok: true, text: `Faktura ${inv.nr} er sendt som PDF til ${to} og markeret som sendt` };
    }
    case "app_create": {
      if (!a.name || !a.description) return { ok: false, text: "Mangler navn eller beskrivelse af appen" };
      const r = await api.apps.create(String(a.name).slice(0, 80), String(a.description).slice(0, 8000));
      return { ok: true, text: appResult(r), html: appLinks(r), openApp: r.repo };
    }
    case "app_change": {
      if (!a.repo || !a.instruction) return { ok: false, text: "Mangler hvilken app og hvad der skal ændres" };
      const r = await api.apps.change(String(a.repo), String(a.instruction).slice(0, 8000));
      return { ok: true, text: appResult(r), html: appLinks(r), openApp: r.repo };
    }
    case "app_list": {
      const { apps } = await api.apps.list();
      return { ok: true, text: apps.length ? apps.map((x) => `• ${x.repo}${x.homepage ? " – " + x.homepage : ""}`).join("\n") : "Ingen apps endnu" };
    }
    case "drawing_create": {
      let prog;
      if (Array.isArray(a.rum) && a.rum.length) prog = normalizeProgram(a);
      else {
        // Kun en beskrivelse: lad AI'en lave rumlisten (simpelt skema – geometrien laves af planmotoren)
        if (!deps.generate) return { ok: false, text: "Skriv hvilke rum huset skal have" };
        const raw = await deps.generate([{ role: "system", content: PROGRAM_PROMPT }, { role: "user", content: String(a.beskrivelse || "").slice(0, 1500) }], { temperature: 0.2, max_tokens: 800, json: true });
        prog = normalizeProgram(JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}"));
      }
      const m = programToModel(prog);
      // Gem også som aktuel tegning i Tegning (3D, facader, DXF/IFC) – uden at skifte side
      state.settings.cadModel = m;
      state.settings.drawings = [{ id: uid(), at: Date.now(), navn: prog.navn || "Plantegning", prog }, ...(state.settings.drawings || [])].slice(0, 20);
      save("settings");
      const { _norm, ...lean } = prog;
      return { ok: true, text: planText(m), plan: lean };
    }
    case "seo_audit": {
      const rep = await api.seo(String(a.url || ""));
      const bad = (rep.checks || []).filter((c) => c.ok === false).slice(0, 6);
      return { ok: true, text: `Score ${rep.score ?? "–"}/100 for ${rep.url || a.url}${bad.length ? "\nForbedringer:\n" + bad.map((c) => `• ${c.title}: ${c.detail || ""}`).join("\n") : "\nIngen større problemer fundet."}` };
    }
    case "mac": {
      const devs = (await api.devices.list()).filter((d) => d.status === "active");
      const d = devs.find((x) => x.online) || devs[0];
      if (!d) return { ok: false, text: "Ingen Mac er forbundet – se Mere → Computer" };
      const r = await api.devices.run(d.id, a.action, a.args || {});
      const res = r.result || {};
      if (a.action === "ha_camera" && res.image && r.status === "done") {
        // Kig på billedet med det samme og svar på det, brugeren spurgte om
        let seen = "";
        try { seen = deps.see ? await deps.see(res.image, deps.userText || "", res.camera) : ""; } catch (e) { seen = `(billedet kunne ikke beskrives: ${e.message || e})`; }
        return { ok: true, text: `${res.camera} kl. ${res.at}${seen ? "\n" + seen : ""}`, image: res.image };
      }
      const lines = [res.app && `Aktiv app: ${res.app}`,
        res.groups && `Hjemmet (${res.total} enheder):\n` + res.groups.map((g) => `• ${g.group} (${g.count}): ${g.items.slice(0, 5).map((e) => `${e.name} ${e.state}`).join(", ")}${g.count > 5 ? " …" : ""}`).join("\n"), res.windows?.length && `Vinduer: ${res.windows.slice(0, 4).join(", ")}`,
        res.apps && `Åbne apps: ${res.apps.join(", ")}`, res.text && `Tekst på skærmen: ${String(res.text).slice(0, 300)}…`,
        res.entities && res.entities.slice(0, 10).map((e) => `${e.name}: ${e.state}`).join(" · ")].filter(Boolean);
      return { ok: r.status === "done", text: r.status === "done" ? (lines.join("\n") || "Udført på " + d.name) : `${r.status}: ${r.error || ""}`,
        image: res.image || null };
    }
  }
  const more = await runMore(a, deps);
  return more || { ok: false, text: "Ikke understøttet" };
}

/** Skal handlingen køre automatisk (kun læsning)? */
export const isAuto = (a) => !!ACTIONS[a.tool]?.auto || (a.tool === "mac" && MAC_READ.has(a.action));

/** Almindelig resultattekst: alt escapes, derefter bliver **fed** og https-links til rigtig fed skrift og links. Ren funktion. */
export function plainHtml(text) {
  return esc(cleanCites(text))
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,!?:;])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
    .replace(/\n/g, "<br>");
}
/** Det, AI'en skal vide om, hvad dens handlinger gav (søgeresultater, fejl …), så man kan spørge videre til det.
 *  Én linje pr. handling; de nyeste svar får mere plads end de gamle. Ren funktion. */
export function ctlNote(actions = [], ctl = {}, max = 700) {
  return actions.map((a, j) => {
    const r = ctl?.[j]; if (!r || !ACTIONS[a.tool]) return "";
    const t = cleanCites(String((typeof r.lead === "string" && r.lead) || r.text || "")).replace(/\*\*/g, "").replace(/\s*\n\s*/g, " · ").trim();
    if (!t) return "";
    return `[Resultat af "${ACTIONS[a.tool].label}"${r.ok ? "" : " – lykkedes ikke"}: ${t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + " …" : t}]`;
  }).filter(Boolean).join("\n");
}

/** HTML for et resultat (mails som knapper til svar-assistenten). */
export function resultHtml(r) {
  if (!r) return "";
  const mails = (r.mails || []).map((m) => `<button class="mail-mini ${m.cat ? `c-${esc(m.cat)}` : ""}" data-mail="${esc(m.uid)}" type="button"><b>${esc(m.from_name || m.from)}</b> · ${esc(m.subject)}${m.cat_label ? `<small class="mail-mini-why">${esc(m.ai ? "✦ " + m.ai : [m.cat_label, ...(m.reasons || [])].slice(0, 3).join(" · "))}</small>` : ""}</button>`).join("");
  let plan = "";
  if (r.plan) {
    try {
      plan = `<div class="plan-box">${planSVG(programToModel(r.plan), { compact: true })}</div>
        <div class="row plan-acts"><button class="btn sub sm" data-plan="cad" type="button">Åbn i Tegning (3D)</button>
        <button class="btn sub sm" data-plan="svg" type="button">Hent SVG</button><button class="btn sub sm" data-plan="dxf" type="button">Hent DXF</button></div>`;
    } catch (e) { plan = `<div class="muted">Kunne ikke tegne planen: ${esc(e.message)}</div>`; }
  }
  // Dokumenter vises som kort (appen sætter selve kortet ind, så det følger med, hvis dokumentet rettes)
  const docIds = [r.doc, ...(r.docs || [])].filter(Boolean);
  const docsHtml = docIds.map((id) => `<div data-doc-slot="${esc(id)}"></div>`).join("");
  return `<div class="ctl-res ${r.ok ? "ok" : "bad"}">${plan}${docsHtml}${r.rich ? `<div class="content rich">${md(r.text || "")}</div>` : plainHtml((r.html && typeof r.lead === "string" ? r.lead : r.text) || "")}${r.ok && r.openPage ? ` <button class="btn sub sm" data-gopage="${esc(r.openPage)}" type="button">Åbn</button>` : ""}${r.ok && r.studio && r.pageId ? ` <button class="btn sub sm" data-studio="${esc(r.pageId)}" type="button">Åbn siden</button>` : ""}${r.html ? `<div class="content">${r.html}</div>` : ""}${mails}${r.gal ? `<div class="gen-slot" data-gal="${esc(r.gal)}"></div>` : ""}${r.image ? `<img class="cmp-shot" src="${esc(r.image)}" alt="Skærmbillede"/>` : ""}</div>`;
}

/** Resultat af app_create/app_change som tekst. Ren funktion. */
export function appResult(r) {
  if (r.changed && !r.commit) return r.summary || "Ingen ændringer var nødvendige";
  const what = r.changed ? `${r.changed.length} fil(er) ændret${r.deleted?.length ? `, ${r.deleted.length} slettet` : ""}` : `${(r.files || []).length} filer`;
  return [r.summary, `${what} i ${r.repo}.`, r.live ? `Går live om ${r.ready_in || "ca. 1 minut"}.` : "", r.note].filter(Boolean).join("\n");
}
function appLinks(r) {
  const l = [r.live && ["Åbn appen", r.live], r.url && ["GitHub", r.url], r.commit?.url && ["Ændringen", r.commit.url]].filter(Boolean);
  return l.length ? `<div class="row" style="gap:8px;margin-top:6px;flex-wrap:wrap">${l.map(([t, u]) => `<a class="btn sub sm" href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`).join("")}</div>` : "";
}
