// Universer: små verdener med de værktøjer, der hører sammen – som Ingeniørafdelingen.
// · Indbyggede: "Jura, tjek og penge" (Hjælp og tjek + Investering) og "Beregnere" (alle beregnere samlet).
// · Områder: hver kategori i Mere kan også åbnes som et univers (id "cat:<navn>").
// · Egne universer: fra en skabelon, valgt selv, foreslået ud fra en beskrivelse – eller designet af Jarvis.
// · Felter har bredde og højde (1-4 felter), kan flyttes, trækkes større/mindre, fjernes og tilføjes. Alt gemmes pr. univers.
// · Kommandolinjen forstår "tilføj beton", "fjern trader", "gør firmatjek større", "flyt kursalarmer først" uden AI.
// Rene funktioner (testes i node). Kataloget over værktøjer læses fra Mere-menuen af univers-ui.js.

export const SAMLET = ["Hjælp og tjek", "Investering", "Beregnere"];   // kategorier i Mere, der nu bor i et univers
export const MAX = 4;
/** Ikoner man kan vælge til et univers (streg-ikoner fra icons.js – ingen emojis). */
export const UNIV_ICONS = ["spark", "scale", "calc", "home", "bricks", "cube", "wrench", "rocket", "trend", "briefcase", "building", "shield", "book", "compass", "target", "globe", "cpu", "user", "people", "heart", "bulb", "megaphone", "spray", "chart", "calendar", "ruler", "layers", "gear"].filter((x) => x !== "heart");

/** Beregnere der kan regne direkte inde i universet (vinduer og fastgjorte felter). */
export const INLINE_CALC = ["uvaerdi", "trappe", "materialer", "dagslys", "ventilation", "co2", "adresse", "vejr", "rengtilbud", "rengtjek"];
export const FORM_CALC = ["beton", "gulv", "maling", "terrasse", "fald", "varmetab", "moms", "timepris", "laan", "tag"];
export const isCalc = (id) => INLINE_CALC.includes(id) || FORM_CALC.includes(id);

/** Live-felter (data fra appen). [navn, forklaring, standard-bredde, standard-højde] */
export const WIDGETS = {
  overblik: ["Jarvis' overblik", "Det vigtigste lige nu og næste skridt", 2, 2],
  bizprojekter: ["Forretningsprojekter", "Status, trin og kvalitetskontrol", 2, 2],
  bizideer: ["Seneste idéer", "Idéer med point", 2, 2],
  bizbeslut: ["Beslutninger", "Foreslåede beslutninger, der venter på dig", 2, 1],
  bizokonomi: ["Økonomi live", "Budgettet for det aktive projekt – skru på tallene", 2, 4],
  bizsammenlign: ["Sammenlign projekter", "Projekterne side om side: kontrol, break-even, kapitalbehov", 2, 2],
  frister: ["Næste frister", "Frister i dine juridiske sager", 2, 1],
  sager: ["Mine sager", "Åbne juridiske sager", 2, 1],
  firmaer: ["Overvågede firmaer", "Firmaer Jarvis holder øje med", 2, 1],
  alarmer: ["Kursalarmer", "Aktive alarmer", 2, 1],
  papir: ["Papirkonto", "Værdi og afkast på legepenge", 2, 1],
  resultater: ["Mine beregninger", "Resultater fra beregnerne i universet", 2, 2],
  opgaver: ["Opgaver", "Dine næste opgaver", 2, 1],
  seneste: ["Senest brugt", "Værktøjer du har brugt i universet", 2, 1],
  kurser: ["Kurser", "Live kurser på de aktier, du følger", 2, 2],
  historik: ["Historik", "Det du har lavet i universet", 2, 2],
  note: ["Note", "Din egen tekst i universet", 2, 1],
};

/** Forretningsmotorens handlinger (masterprompten "Ultimate Business Intelligence & Autonomous Venture Development Engine").
 *  Hver sender en sætning, som forretningsmotoren genkender (biz-vil.js) – så kører den i den almindelige chat med kort og beregninger. */
export const BIZ_ACTIONS = {
  ideer: { navn: "Find idéer", ikon: "bulb", hint: "Muligheder med point", input: "Inden for hvad? Fx rengøring, software, B2B-service", eks: ["rengøring", "software til håndværkere", "B2B-service med fast indtægt"], prompt: (x, kap) => `Find forretningsidéer inden for ${x}${kap ? ` med ${kap} kr` : ""}` },
  radar: { navn: "Hvad vokser?", ikon: "trend", hint: "Emner med målt fremgang", input: "Inden for hvad? (tom = alt)", eks: ["sundhed", "bolig og have"], valgfri: true, prompt: (x) => `Hvad vokser i markedet lige nu${x ? ` inden for ${x}` : ""}?` },
  kundetest: { navn: "Test hos kunder", ikon: "people", hint: "Tre trin, fra samtale til betaling", input: "Hvilken idé?", eks: ["vask af skraldespande på abonnement"], prompt: (x) => `Test idéen hos kunder: ${x}` },
  naeste: { navn: "Det vigtigste nu", ikon: "compass", hint: "Ét næste skridt pr. projekt", prompt: () => "Hvad er det vigtigste i mine forretningsprojekter?" },
  ugens: { navn: "En ny idé hver uge", ikon: "bulb", hint: "Kommer selv under Venter på dig", prompt: () => "Giv mig en ny forretningsidé hver uge" },
  startup: { navn: "Byg en startup", ikon: "rocket", hint: "Ni trin, gemmes undervejs", input: "Hvad skal virksomheden sælge, og til hvem?", eks: ["vinduespudsning til erhverv med abonnement", "app til booking af rengøring"], prompt: (x) => `Byg en startup: ${x}` },
  fortsaet: { navn: "Fortsæt projektet", ikon: "repeat", hint: "Næste trin i det aktive projekt", prompt: () => "Fortsæt projektet" },
  marked: { navn: "Markedsanalyse", ikon: "chart", hint: "Efterspørgsel og priser med kilder", input: "Hvilket marked?", eks: ["erhvervsrengøring i Aarhus", "solceller til private"], prompt: (x) => `Undersøg markedet for ${x}` },
  konkurrenter: { navn: "Konkurrenter", ikon: "target", hint: "Hvem, priser og huller", input: "Konkurrenter til hvad?", eks: ["vinduespudsning i Silkeborg", "regnskabsprogrammer til små firmaer"], prompt: (x) => `Find konkurrenterne til ${x}` },
  leverandoerer: { navn: "Leverandører", ikon: "box", hint: "Indkøb og leverandører", input: "Leverandører til hvad?", eks: ["rengøringsmidler", "arbejdstøj"], prompt: (x) => `Find leverandører til ${x}` },
  budget: { navn: "Budget og prognose", ikon: "calc", hint: "12, 36 eller 60 måneder", input: "Til hvad? (tom = det aktive projekt)", eks: ["projektet over 36 måneder", "en webshop med 200.000 kr i startkapital"], valgfri: true, prompt: (x) => `Lav et budget over 36 måneder for ${x || "projektet"}` },
  hvadhvis: { navn: "Hvad hvis …", ikon: "layers", hint: "Pris, kunder, løn, lån – regnet om", input: "Hvad hvis …", eks: ["prisen stiger 10 %", "vi får 5 færre kunder om måneden", "lønnen stiger 3.000 kr"], prompt: (x) => `Hvad hvis ${x.replace(/^hvad hvis\s*/i, "")}` },
  rentabel: { navn: "Er firmaet rentabelt?", ikon: "trend", hint: "Ud fra tallene i Firma", prompt: () => "Er firmaet rentabelt?" },
  krigsrum: { navn: "Krigsrum", ikon: "people", hint: "Specialister hver for sig, så én anbefaling", input: "Hvilken beslutning?", eks: ["Skal vi købe konkurrenten?", "Skal vi gå i gang med erhvervsrengøring?"], prompt: (x) => `Krigsrum: ${x}` },
  forsoeg: { navn: "Planlæg et forsøg", ikon: "shield", hint: "Test før du bruger penge", input: "Hvad skal testes?", eks: ["om kunder vil betale 499 kr om måneden", "en landingsside for vinduespudsning"], prompt: (x) => `Design et forretningseksperiment for ${x}` },
  strategi: { navn: "Strategi", ikon: "compass", hint: "Position, retning, fravalg", input: "For hvilken virksomhed?", eks: ["mit rengøringsfirma", "en ny webshop"], prompt: (x) => `Lav en forretningsstrategi for ${x}` },
  omsaetning: { navn: "Tjen mere", ikon: "trend", hint: "Pris, mersalg, fastholdelse", input: "Hvilket firma?", eks: ["mit firma", "rengøringsfirmaet"], prompt: (x) => `Hvordan kan firmaet tjene mere: ${x}` },
  automatisering: { navn: "Automatisering", ikon: "cpu", hint: "Arbejde der kan køre selv", input: "Hvilken del af forretningen?", eks: ["fakturering og opfølgning", "booking og påmindelser"], prompt: (x) => `Automatiser forretningen: ${x}` },
  opkoeb: { navn: "Opkøb", ikon: "building", hint: "Værdi og due diligence", input: "Hvilken virksomhed?", eks: ["en lokal konkurrent med 2 mio i omsætning"], prompt: (x) => `Due diligence og værdiansættelse af ${x}` },
  produkt: { navn: "Nyt produkt", ikon: "cube", hint: "Krav, funktioner og økonomi", input: "Hvilket produkt?", eks: ["et abonnement på vinduespudsning", "en app til kunderne"], prompt: (x) => `Udvikl et nyt produkt: ${x}` },
  plan: { navn: "Forretningsplan", ikon: "file", hint: "Færdig plan som dokument", input: "Hvad skal virksomheden lave?", eks: ["erhvervsrengøring i Midtjylland"], prompt: (x) => `Lav en forretningsplan for ${x}` },
  idetest: { navn: "Test en idé", ikon: "spark", hint: "Hurtig vurdering", input: "Hvad går idéen ud på?", eks: ["rengøring som abonnement til børnefamilier"], prompt: (x) => `Test idéen: ${x}` },
  projekter: { navn: "Mine projekter", ikon: "folder", hint: "Status på alle projekter", prompt: () => "Vis mine forretningsprojekter" },
  portefolje: { navn: "Portefølje", ikon: "grid", hint: "Alle firmaer samlet", prompt: () => "Vis forretningsporteføljen samlet" },
  udbud: { navn: "Offentlige udbud", ikon: "search", hint: "Udbud du kan byde på", input: "Udbud om hvad?", eks: ["rengøring", "vinduespudsning"], prompt: (x) => `Find offentlige udbud om ${x}` },
};
export const bizPrompt = (id, x = "", kap = 0) => { const a = BIZ_ACTIONS[id]; return a ? a.prompt(String(x || "").trim(), kap) : ""; };

export const BUILTIN = {
  biz: {
    navn: "Forretning", ikon: "rocket", farve: "#34D399", tekst: "Din business developer: idéer, marked, startup, budget, krigsrum og laboratorier",
    sektioner: [
      ["Udvikling", ["biz:startup", "biz:ideer", "biz:radar", "biz:kundetest", "biz:naeste", "biz:ugens", "biz:fortsaet", "biz:marked", "biz:konkurrenter", "biz:idetest"]],
      ["Økonomi", ["biz:budget", "biz:hvadhvis", "biz:rentabel", "biz:forsoeg"]],
      ["Laboratorier", ["biz:krigsrum", "biz:strategi", "biz:omsaetning", "biz:automatisering", "biz:produkt", "biz:opkoeb", "biz:leverandoerer", "biz:udbud"]],
      ["Videre", ["biz:plan", "biz:projekter", "biz:portefolje", "firma", "marketing", "leads", "venter"]],
    ],
    store: { "biz:startup": [2, 2], "biz:ideer": [2, 1], "biz:krigsrum": [2, 1] },
    widgets: ["overblik", "bizokonomi", "bizprojekter", "bizsammenlign", "bizideer", "bizbeslut"],
  },
  raad: {
    navn: "Jura, tjek og penge", ikon: "scale", farve: "#E8B84A", tekst: "Juridisk hjælp, svindel- og firmatjek, investering og trading",
    sektioner: [
      ["Jura og tjek", ["jura", "firmatjek", "svindel", "aftaletjek", "lovopslag", "klagebrev", "minesager"]],
      ["Investering", ["investbud", "invest", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"]],
    ],
    store: { jura: [2, 2], firmatjek: [2, 1], investbud: [2, 1] },
    widgets: ["overblik", "kurser", "frister", "firmaer", "alarmer", "papir"],
  },
  beregn: {
    navn: "Beregnere", ikon: "calc", farve: "#38D4FF", tekst: "Alle beregnere ét sted – de regner direkte her og i chatten",
    sektioner: [
      ["Byggeri", ["uvaerdi", "beton", "tag", "varmetab", "trappe", "materialer", "gulv", "maling", "terrasse", "fald"]],
      ["Krav", ["dagslys", "ventilation", "co2"]],
      ["Penge", ["moms", "timepris", "laan"]],
      ["Alle", ["build"]],
    ],
    store: { uvaerdi: [2, 2], beton: [2, 1] },
    widgets: ["overblik", "resultater"],
  },
};

/** Skabeloner til nye universer. */
export const TEMPLATES = [
  { id: "byg", navn: "Byggeprojekt", ikon: "bricks", farve: "#FF9F43", tekst: "Tilbygning, anneks, carport eller nyt hus", tools: ["tegning", "byggesag", "uvaerdi", "beton", "tag", "materialer", "firmatjek", "aftaletjek", "know"], widgets: ["resultater", "opgaver"] },
  { id: "bolig", navn: "Boligkøb", ikon: "home", farve: "#4ADE80", tekst: "Find, tjek og finansiér en bolig", tools: ["bolig", "ejendomme", "laan", "varmetab", "aftaletjek", "jura", "firmatjek"], widgets: ["resultater", "frister"] },
  { id: "tvist", navn: "Tvist eller klage", ikon: "scale", farve: "#E8B84A", tekst: "En sag med en håndværker, udlejer eller butik", tools: ["jura", "minesager", "lovopslag", "klagebrev", "aftaletjek", "firmatjek"], widgets: ["frister", "sager"] },
  { id: "firma", navn: "Start firma", ikon: "rocket", farve: "#B388FF", tekst: "Fra idé til første faktura", tools: ["firma", "forretningsplan", "timepris", "moms", "firmatjek", "jura", "code"], biz: ["startup", "marked", "budget", "krigsrum"], widgets: ["bizprojekter", "opgaver"] },
  { id: "invest", navn: "Investering", ikon: "trend", farve: "#38D4FF", tekst: "Aktier, alarmer og øvelse med legepenge", tools: ["investbud", "invest", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"], widgets: ["kurser", "alarmer", "papir"] },
  { id: "reno", navn: "Renovering", ikon: "wrench", farve: "#F472B6", tekst: "Bad, køkken, gulv og maling", tools: ["maling", "gulv", "fald", "materialer", "varmetab", "firmatjek", "aftaletjek", "teknik"], widgets: ["resultater", "opgaver"] },
];

const newId = () => "u" + Math.random().toString(36).slice(2, 9);
const clampN = (n, lo = 1, hi = MAX) => Math.max(lo, Math.min(hi, Math.round(+n || lo)));
const OLD = { s: [1, 1], m: [2, 1], l: [2, 2] };
/** Bredde og højde for et felt (også gamle felter med size s/m/l). */
export function dims(t) {
  if (t && t.w) return { w: clampN(t.w), h: clampN(t.h || 1) };
  const [w, h] = OLD[t?.size] || [1, 1];
  return { w, h };
}
const defaultDims = (kind, ref) => kind === "biz" ? [1, 1] : kind === "widget" ? (WIDGETS[ref] || [0, 0, 2, 1]).slice(2) : kind === "calc" ? [2, 3] : kind === "ask" || kind === "link" ? [2, 1] : [1, 1];
const tile = (kind, ref, extra = {}) => { const [w, h] = defaultDims(kind, ref); return { id: newId(), kind, ref, w, h, ...extra }; };

/** Standardfelterne i et indbygget univers: de tre vigtigste værktøjer, live-felterne, resten.
 *  Faste id'er, så felterne kan genkendes, før brugeren har ændret noget. */
export function defaultTiles(key) {
  const b = BUILTIN[key];
  if (!b) return [];
  const st = b.store || {};
  const tools = b.sektioner.flatMap(([sek, ids]) => ids.map((t, i) => {
    const [w, h] = st[t] || [1, 1], biz = t.startsWith("biz:");
    return { id: `${key}-${t}`, kind: biz ? "biz" : "tool", ref: biz ? t.slice(4) : t, w, h, ...(i === 0 ? { sek } : {}) };
  }));
  const ws = (b.widgets || []).map((wd) => { const [w, h] = WIDGETS[wd].slice(2); return { id: `${key}-w-${wd}`, kind: "widget", ref: wd, w, h }; });
  return [...tools.slice(0, 3), ...ws, ...tools.slice(3)];
}

/** Felter til et område fra Mere (catalog: [{id,label,hint,cat}]). */
export function areaTiles(cat, catalog = []) {
  const tools = catalog.filter((c) => c.cat === cat && !String(c.id).startsWith("univ:")).map((c, i) => ({ id: `cat-${c.id}`, kind: "tool", ref: c.id, w: i === 0 ? 2 : 1, h: i === 0 ? 2 : 1 }));
  if (!tools.length) return tools;
  return [...tools.slice(0, 1), { id: "cat-w-overblik", kind: "widget", ref: "overblik", w: 2, h: 2 }, { id: "cat-w-opgaver", kind: "widget", ref: "opgaver", w: 2, h: 1 }, ...tools.slice(1)];
}
export function listAreas(catalog = []) {
  return [...new Set(catalog.map((c) => c.cat))].filter((c) => c && c !== "Universer" && !SAMLET.includes(c));
}

const AREA_IKON = [[/web|app/i, "globe"], [/teknik|repar/i, "wrench"], [/ingeni/i, "cpu"], [/^dig/i, "user"], [/virksom/i, "building"], [/byg|bolig/i, "home"], [/salg|marked/i, "megaphone"], [/rengør/i, "spray"], [/skab|undersøg/i, "compass"], [/agent|jarvis/i, "bot"], [/indstil|konto/i, "gear"], [/genvej/i, "pushpin"]];
export const areaIkon = (cat) => (AREA_IKON.find(([re]) => re.test(cat)) || [0, "grid"])[1];

/** Alle universer (indbyggede + egne) som liste til menuen. */
export function listUniverses(u = {}) {
  return [...Object.entries(BUILTIN).map(([id, b]) => ({ id, navn: b.navn, ikon: b.ikon, farve: b.farve, tekst: b.tekst, indbygget: true })),
    ...(u.custom || []).map((c) => ({ id: c.id, navn: c.navn, ikon: c.ikon || "spark", farve: c.farve || "#B388FF", tekst: c.tekst || `${(c.tiles || []).length} felter`, indbygget: false }))];
}

/** Et univers med felter (brugerens indretning, ellers standarden). */
export function getUniverse(u = {}, id, catalog = []) {
  const lay = (u.layout || {})[id];
  const b = BUILTIN[id];
  const farve = (u.farver || {})[id];
  if (b) return { id, ...b, ...(farve ? { farve } : {}), indbygget: true, fri: !!(u.fri || {})[id], tiles: lay || defaultTiles(id) };
  if (String(id).startsWith("cat:")) {
    const cat = id.slice(4);
    if (!catalog.some((c) => c.cat === cat) && !lay) return null;
    return { id, navn: cat, ikon: areaIkon(cat), farve: farve || "#7DD3FC", tekst: "Område fra Mere – indret det som du vil", indbygget: true, omraade: true, fri: !!(u.fri || {})[id], tiles: lay || areaTiles(cat, catalog) };
  }
  const c = (u.custom || []).find((x) => x.id === id);
  return c ? { ...c, ...(farve ? { farve } : {}), indbygget: false, fri: !!(u.fri || {})[id], tiles: c.tiles || [] } : null;
}

const isBuiltinId = (id) => !!BUILTIN[id] || String(id).startsWith("cat:");
/** Gem felterne for et univers. Returnerer u. */
export function setTiles(u, id, tiles) {
  const clean = (tiles || []).filter((t) => t && t.kind && t.ref).map((t) => { const { size, ...rest } = t; return { ...rest, ...dims(t) }; }).slice(0, 80);
  if (isBuiltinId(id)) (u.layout ||= {})[id] = clean;
  else { const c = (u.custom || []).find((x) => x.id === id); if (c) c.tiles = clean; }
  return u;
}

export function moveTile(tiles, from, to) {
  const a = [...tiles];
  if (from < 0 || from >= a.length) return a;
  const [x] = a.splice(from, 1);
  a.splice(Math.max(0, Math.min(to, a.length)), 0, x);
  return a;
}
/** Sæt bredde/højde (1-4). */
export const setSize = (tiles, id, w, h) => tiles.map((t) => { if (t.id !== id) return t; const { size, ...r } = t; return { ...r, w: clampN(w), h: clampN(h) }; });
const STEPS = [[1, 1], [2, 1], [2, 2], [4, 2], [1, 2]];
/** Skift mellem typiske størrelser (knappen ⤢). */
export function resizeTile(tiles, id) {
  const t = tiles.find((x) => x.id === id); if (!t) return tiles;
  const { w, h } = dims(t), i = STEPS.findIndex(([a, b]) => a === w && b === h);
  const [nw, nh] = STEPS[(i + 1) % STEPS.length];
  return setSize(tiles, id, nw, nh);
}
export const removeTile = (tiles, id) => tiles.filter((t) => t.id !== id);
/** Tilføj et felt (et værktøj/en fastgjort beregner kun én gang). */
export function addTile(tiles, kind, ref, extra = {}) {
  if ((kind === "tool" || kind === "calc" || kind === "biz") && tiles.some((t) => t.kind === kind && t.ref === ref)) return tiles;
  return [...tiles, tile(kind, ref, extra)];
}

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
// Ord der hører til et område (så "husbyggeri" også finder U-værdi og byggesag)
const SYN = [
  [/hus|byg|renover|tilbyg|anneks|carport|garage|terrasse|tag|fundament|isoler|badev|køkken|kokken/, ["tegning", "byggesag", "uvaerdi", "beton", "tag", "terrasse", "materialer", "gulv", "maling", "varmetab", "know", "build"]],
  [/jura|lov|klage|kontrakt|aftale|sag|advokat|tvist|udlejer|lejer/, ["jura", "lovopslag", "aftaletjek", "klagebrev", "minesager"]],
  [/firma|leverand|h[aå]ndv|svindel|fup|tjek/, ["firmatjek", "svindel", "aftaletjek"]],
  [/invest|aktie|krypto|trading|trader|opspar|pension|portef/, ["investbud", "invest", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"]],
  [/bolig|ejendom|købe hus|kobe hus|udlejning|lejlighed/, ["ejendomscenter", "bolig", "ejendomme", "laan", "byggesag"]],
  [/virksomhed|kunde|faktura|salg|marketing|startup/, ["firma", "company", "timepris", "moms"]],
  [/ingeni|maskine|3d|print|konstruk|gear/, ["labny", "labskitse", "labstyrke", "print3d"]],
];

/** Jarvis foreslår værktøjer til et nyt univers ud fra en beskrivelse (uden AI). catalog: [{id,label,hint,cat}]. Ren funktion. */
export function suggestTools(beskrivelse, catalog = [], max = 10) {
  const q = norm(beskrivelse), have = new Set(catalog.map((c) => c.id)), score = new Map();
  const bump = (id, n) => { if (have.has(id)) score.set(id, (score.get(id) || 0) + n); };
  for (const [re, ids] of SYN) if (re.test(q)) ids.forEach((id, i) => bump(id, 10 - i * 0.3));
  const words = q.match(/[a-z0-9æøå]{4,}/g) || [];
  for (const c of catalog) { const t = norm(`${c.label} ${c.hint} ${c.cat}`); for (const w of words) if (t.includes(w)) bump(c.id, 4); }
  const out = [...score].sort((a, b) => b[1] - a[1]).slice(0, max).map(([id]) => id);
  // hvert område, beskrivelsen nævner, får mindst ét værktøj med (et byggeprojekt med "håndværker" skal også have firmatjek)
  for (const [re, ids] of SYN) {
    if (!re.test(q) || ids.some((id) => out.includes(id))) continue;
    const best = ids.find((id) => have.has(id));
    if (best) { if (out.length >= max) out.splice(out.length - 1, 1); out.push(best); }
  }
  return out;
}
/** Live-felter der passer til værktøjerne. */
export function suggestWidgets(tools = []) {
  const s = new Set(tools), out = [];
  if (tools.some(isCalc)) out.push("resultater");
  if (["jura", "minesager", "klagebrev", "lovopslag"].some((t) => s.has(t))) out.push("frister");
  if (s.has("firmatjek")) out.push("firmaer");
  if (["kursalarm", "aktier", "invest", "investbud"].some((t) => s.has(t))) out.push("alarmer");
  if (s.has("papirkonto") || s.has("tidsmaskine")) out.push("papir");
  if (["aktier", "investbud", "invest", "traderscan"].some((t) => s.has(t))) out.splice(0, 0, "kurser");
  return out.slice(0, 3);
}

/** Nyt eget univers. Returnerer universet. store: {id:[w,h]} for store felter. */
export function newUniverse(u, { navn, ikon = "spark", farve = "#B388FF", tekst = "", tools = [], widgets = null, store = null } = {}) {
  const n = String(navn || "").trim().slice(0, 40);
  if (!n) throw new Error("Giv universet et navn");
  u.custom ||= [];
  if (u.custom.some((c) => norm(c.navn) === norm(n))) throw new Error(`Du har allerede et univers, der hedder ${n}`);
  const ts = [...new Set(tools)].slice(0, 24);
  const big = store || Object.fromEntries(ts.slice(0, 2).map((t, i) => [t, [2, i === 0 ? 2 : 1]]));
  const ws = ["overblik", ...(widgets || suggestWidgets(ts)).filter((w) => WIDGETS[w] && w !== "note" && w !== "overblik")];
  const toolTile = (t) => tile("tool", t, big[t] ? { w: big[t][0], h: big[t][1] } : {});
  const first = ts.filter((t) => big[t]), rest = ts.filter((t) => !big[t]);
  const c = { id: newId(), navn: n, ikon: UNIV_ICONS.includes(ikon) ? ikon : "spark", farve, tekst: String(tekst).slice(0, 120), oprettet: Date.now(),
    tiles: [...first.map(toolTile), tile("widget", ws[0]), tile("widget", "note", { tekst: tekst || `Mit univers til ${n}.` }), ...ws.slice(1).map((w) => tile("widget", w)), ...rest.map(toolTile)] };
  u.custom.push(c);
  return c;
}
export function fromTemplate(u, id) {
  const t = TEMPLATES.find((x) => x.id === id); if (!t) throw new Error("Ukendt skabelon");
  let navn = t.navn, i = 2;
  while ((u.custom || []).some((c) => norm(c.navn) === norm(navn))) navn = `${t.navn} ${i++}`;
  const c = newUniverse(u, { navn, ikon: t.ikon, farve: t.farve, tekst: t.tekst, tools: t.tools, widgets: t.widgets });
  if (t.biz) c.tiles.splice(1, 0, ...t.biz.map((r, i) => tile("biz", r, i === 0 ? { w: 2, h: 1 } : {})));
  return c;
}
export function removeUniverse(u, id) { if (isBuiltinId(id)) throw new Error("De indbyggede universer kan ikke slettes – men de kan nulstilles"); u.custom = (u.custom || []).filter((c) => c.id !== id); return u; }
export function resetUniverse(u, id) { if (u.layout) delete u.layout[id]; return u; }

/** Find et univers ud fra navn (til chatten). Søger også i områderne fra Mere. */
export function findUniverse(u, navn, catalog = []) {
  const q = norm(navn).replace(/\buniverset?\b/g, "").trim(); if (!q) return null;
  const all = [...listUniverses(u), ...listAreas(catalog).map((c) => ({ id: `cat:${c}`, navn: c }))];
  return all.find((x) => norm(x.navn) === q) || all.find((x) => norm(x.navn).includes(q) || q.includes(norm(x.navn))) ||
    (/forretning|business|startup|firma|virksomhed|udvikler/.test(q) ? all.find((x) => x.id === "biz") : null) ||
    (/jura|tjek|invest|penge|aktie|svindel/.test(q) ? all.find((x) => x.id === "raad") : /bereg|regn/.test(q) ? all.find((x) => x.id === "beregn") : null) || null;
}

/** Find et værktøj i kataloget ud fra fri tekst ("firmatjek", "u-værdi", "kurs alarmer"). */
export function findTool(text, catalog = []) {
  const q = norm(text).replace(/[^a-z0-9æøå ]/g, " ").replace(/\s+/g, " ").trim(); if (!q) return null;
  const sq = q.replace(/ /g, "");
  const key = (c) => norm(c.label).replace(/[^a-z0-9æøå]/g, "");
  return catalog.find((c) => c.id === q || c.id === sq) || catalog.find((c) => key(c) === sq) ||
    catalog.find((c) => sq.length >= 3 && key(c).startsWith(sq)) || catalog.find((c) => sq.length >= 4 && key(c).includes(sq)) ||
    catalog.find((c) => sq.length >= 4 && key(c).length >= 4 && sq.includes(key(c))) || null;
}

/** Kommandoer i universets kommandolinje. Returnerer {op, ref?, widget?} eller null (så går teksten til Jarvis). Ren funktion. */
export function parseCommand(text, catalog = []) {
  const t = String(text || "").trim(); if (!t || t.length > 80) return null;
  const n = norm(t).replace(/[.!?]+$/, "");
  let m;
  const tool = (s) => findTool(s.replace(/^(et|en|feltet|vaerktøjet|værktøjet|beregneren)\s+/, ""), catalog);
  const widget = (s) => { const q = norm(s); return Object.entries(WIDGETS).find(([k, [navn]]) => q.includes(norm(navn)) || q === k)?.[0]; };
  // værktøjer før live-felter ("kursalarmer" er værktøjet) – medmindre man siger "felt"/"live"
  const target = (s) => { const w = widget(s); if (w && /felt|live/.test(s)) return { widget: w }; const c = tool(s.replace(/\s*(live-?)?felt(et)?$/, "")); if (c) return { ref: c.id }; return w ? { widget: w } : null; };
  if ((m = /^(?:tilføj|tilfoj|læg|laeg|sæt|saet)\s+(.+?)(?:\s+(?:ind|på|pa|til|her))*$/.exec(n))) {
    const g = target(m[1]); return g ? { op: g.widget ? "addw" : "add", ...g } : { op: "unknown", text: m[1] };
  }
  if ((m = /^(?:fjern|slet|skjul)\s+(.+)$/.exec(n))) { const g = target(m[1]); return g ? { op: "remove", ...g } : { op: "unknown", text: m[1] }; }
  if ((m = /^(?:gør|gor|lav)\s+(.+?)\s+(større|storre|stor|mindre|lille|kæmpe|kaempe)$/.exec(n)) || (m = /^(større|storre|mindre)\s+(.+)$/.exec(n))) {
    const [what, how] = /^(større|storre|mindre)$/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
    const g = target(what); if (!g) return { op: "unknown", text: what };
    return { op: /mindre|lille/.test(how) ? "smaller" : /kæmpe|kaempe/.test(how) ? "huge" : "bigger", ...g };
  }
  if ((m = /^(?:flyt|ryk)\s+(.+?)\s+(først|forst|øverst|overst|op|frem|sidst|nederst|ned|tilbage)$/.exec(n))) {
    const g = target(m[1]); if (!g) return { op: "unknown", text: m[1] };
    return { op: /sidst|nederst|ned|tilbage/.test(m[2]) ? "last" : "first", ...g };
  }
  if ((m = /^(?:løs|los|find en løsning på|find en losning pa|hjælp mig med at|hjaelp mig med at|regn (?:alt )?ud(?: hvad)?)[:\s]+(.{3,})$/.exec(n))) return { op: "solve", text: t.replace(/^\S+(\s+(en løsning på|mig med at|alt|ud|hvad))*[:\s]+/i, "") };
  if ((m = /^(?:skift|gå|ga|hop)\s+til\s+(?:universet\s+)?(.+)$/.exec(n)) || (m = /^(?:åbn|abn|vis)\s+(?:universet\s+)?(.+?)\s+universet$/.exec(n))) return { op: "goto", text: m[1] };
  if ((m = /^(?:åbn|abn|start|regn|beregn)\s+(.+)$/.exec(n))) { const c = tool(m[1]); return c ? { op: "open", ref: c.id } : null; }
  if (/^(indret|rediger|tilpas)( universet)?$/.test(n)) return { op: "edit" };
  if (/^(lav|skriv)( en| et)? (rapport|opsummering|status)( over universet| over det hele)?$/.test(n)) return { op: "report" };
  return null;
}

/** Udfør en kommando på felterne. Returnerer {tiles, msg} eller null. Ren funktion. */
export function applyCommand(tiles, cmd) {
  if (!cmd) return null;
  const hit = tiles.find((t) => (cmd.widget ? t.kind === "widget" && t.ref === cmd.widget : (t.kind === "tool" || t.kind === "calc") && t.ref === cmd.ref));
  const none = { tiles, msg: "Det er ikke i universet" };
  switch (cmd.op) {
    case "add": return hit ? { tiles, msg: "Det er her allerede" } : { tiles: [...tiles, tile("tool", cmd.ref)], msg: "Tilføjet" };
    case "addw": return hit && cmd.widget !== "note" ? { tiles, msg: "Det er her allerede" } : { tiles: [...tiles, tile("widget", cmd.widget, cmd.widget === "note" ? { tekst: "" } : {})], msg: "Tilføjet" };
    case "remove": return hit ? { tiles: tiles.filter((t) => t !== hit), msg: "Fjernet" } : none;
    case "bigger": case "smaller": case "huge": {
      if (!hit) return none;
      const { w, h } = dims(hit);
      const [nw, nh] = cmd.op === "huge" ? [4, 3] : cmd.op === "bigger" ? (w < 2 ? [2, h] : h < 2 ? [w, 2] : [w + 1, h + 1]) : (h > 1 ? [w, h - 1] : [w - 1, 1]);
      return { tiles: setSize(tiles, hit.id, nw, nh), msg: cmd.op === "smaller" ? "Mindre" : "Større" };
    }
    case "first": case "last": {
      if (!hit) return none;
      const rest = tiles.filter((t) => t !== hit);
      return { tiles: cmd.op === "first" ? [hit, ...rest] : [...rest, hit], msg: cmd.op === "first" ? "Flyttet først" : "Flyttet sidst" };
    }
    default: return null;
  }
}

/** Husk et brugt værktøj (til feltet "Senest brugt"). */
export function noteUsed(u, univId, toolId) {
  const r = (u.recent ||= {});
  r[univId] = [toolId, ...(r[univId] || []).filter((x) => x !== toolId)].slice(0, 6);
  return u;
}
/** Gem seneste resultat fra en beregner i universet (højst 12 beregnere). */
export function noteResult(u, univId, toolId, text) {
  const t = String(text || "").trim(); if (!t) return u;
  const r = ((u.results ||= {})[univId] ||= {});
  r[toolId] = { text: t.slice(0, 600), ts: Date.now() };
  for (const k of Object.keys(r).sort((a, b) => r[b].ts - r[a].ts).slice(12)) delete r[k];
  return u;
}

/** AI-design: prompt + tolkning (katalog-id'er valideres, ukendte smides væk). */
export function designMessages(beskrivelse, catalog = []) {
  const list = catalog.filter((c) => !String(c.id).startsWith("univ:")).map((c) => `${c.id}: ${c.label}${c.hint ? ` (${c.hint})` : ""}`).join("\n");
  return [{ role: "system", content: `Du designer et "univers" i appen Jarvis: en skærm med de værktøjer en person skal bruge til et projekt. Vælg 5-12 værktøjer KUN fra listen (brug id'erne), de vigtigste først. Vælg 1-3 live-felter blandt: ${Object.keys(WIDGETS).filter((w) => w !== "note").join(", ")}. Marker 1-3 værktøjer som store. Vælg et ikon blandt: ${UNIV_ICONS.join(", ")}. Svar KUN med JSON: {"navn":"kort navn","ikon":"ikon-navn","tekst":"én linje","tools":["id"],"store":["id"],"widgets":["id"]}\n\nVærktøjer:\n${list}` },
    { role: "user", content: String(beskrivelse || "").slice(0, 600) }];
}
export function parseDesign(raw, catalog = []) {
  const s = String(raw || ""); const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) return null;
  let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const have = new Set(catalog.map((c) => c.id));
  const tools = [...new Set((Array.isArray(j.tools) ? j.tools : []).map(String))].filter((t) => have.has(t)).slice(0, 16);
  if (!tools.length) return null;
  const store = {}; for (const t of (Array.isArray(j.store) ? j.store : []).map(String)) if (tools.includes(t)) store[t] = [2, 2];
  return { navn: String(j.navn || "").slice(0, 40), ikon: UNIV_ICONS.includes(j.ikon) ? j.ikon : "spark", tekst: String(j.tekst || "").slice(0, 120), tools, store,
    widgets: (Array.isArray(j.widgets) ? j.widgets : []).map(String).filter((w) => WIDGETS[w] && w !== "note").slice(0, 3) };
}

/** Jarvis' overblik: det vigtigste lige nu i universet og næste skridt – uden AI, ud fra appens data. Ren funktion.
 *  ctx: { navn, tekst, tools:[id], cases, alerts, paper:{handler, afkast_pct}, tasks, results:{id:{text}}, watch, today:"YYYY-MM-DD", labels:{id:navn} }
 *  Returnerer [{ ikon, tekst, open?, ask?, prio }] sorteret – vigtigst først. */
export function insights(ctx = {}) {
  const t = new Set(ctx.tools || []), out = [], today = ctx.today || new Date().toISOString().slice(0, 10);
  const lab = (id) => (ctx.labels || {})[id] || id;
  const days = (d) => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  const juraHere = ["jura", "minesager", "klagebrev", "lovopslag", "aftaletjek"].some((x) => t.has(x));
  const open = (ctx.cases || []).filter((c) => c.status !== "lukket");
  if (juraHere || open.length) {
    for (const c of open) for (const f of c.frister || []) {
      if (!f.dato) continue; const d = days(f.dato);
      if (d < 0 || d > 21) continue;
      out.push({ ikon: "clock", tone: d <= 3 ? "fare" : d <= 7 ? "varsel" : "info", tekst: `${d === 0 ? "I dag" : d === 1 ? "I morgen" : `Om ${d} dage`}: ${f.hvad} (${c.titel || c.omraade || "sag"})`, open: "minesager", prio: 100 - d });
    }
    if (!open.length && t.has("jura")) out.push({ ikon: "scale", tekst: "Har du en sag? Jarvis finder regler, frister og dine muligheder", open: "jura", prio: 20 });
  }
  const due = (ctx.tasks || []).filter((x) => !x.done && x.due && String(x.due).slice(0, 10) <= today);
  if (due.length) out.push({ ikon: "check", tone: "varsel", tekst: `${due.length} opgave${due.length > 1 ? "r" : ""} i dag: ${due.slice(0, 2).map((x) => x.title).join(", ")}`, ask: "Hvilke opgaver har jeg i dag, og hvad skal jeg starte med?", prio: 70 });
  if (t.has("kursalarm") || t.has("aktier")) {
    const a = (ctx.alerts || []).filter((x) => !x.ramt);
    out.push(a.length ? { ikon: "bell", tekst: `${a.length} kursalarm${a.length > 1 ? "er" : ""} holder øje for dig`, open: "kursalarm", prio: 15 }
      : { ikon: "bell", tekst: "Sæt en kursalarm på en aktie, du følger", open: "kursalarm", prio: 25 });
  }
  if (t.has("investbud")) out.push({ ikon: "spark", tekst: "Se Jarvis' bedste bud på aktier lige nu", open: "investbud", prio: 22 });
  if (t.has("firmatjek") && !(ctx.watch || []).length) out.push({ ikon: "building", tekst: "Tjek og overvåg de firmaer, du handler med", open: "firmatjek", prio: 24 });
  if (t.has("papirkonto")) {
    const p = ctx.paper || {};
    out.push(p.handler ? { ikon: "chart", tekst: `Papirkonto ${p.afkast_pct >= 0 ? "+" : ""}${(+p.afkast_pct || 0).toFixed(1)} % efter ${p.handler} handler`, open: "papirkonto", prio: 12 }
      : { ikon: "target", tekst: "Øv dig med 100.000 kr i legepenge, før du bruger rigtige", open: "papirkonto", prio: 14 });
  }
  const res = Object.entries(ctx.results || {});
  const calcs = [...t].filter(isCalc);
  if (res.length >= 2) out.push({ ikon: "calc", tone: "ok", tekst: `Du har ${res.length} beregninger – lad Jarvis samle dem til et overslag`, ask: `Saml mine beregninger til et samlet overslag med pris og materialeliste:\n${res.map(([id, r]) => `- ${lab(id)}: ${r.text}`).join("\n")}`, prio: 45 });
  else if (res.length === 1) out.push({ ikon: "calc", tekst: `Spørg Jarvis om din beregning af ${lab(res[0][0]).toLowerCase()}`, ask: `Min beregning (${lab(res[0][0])}): ${res[0][1].text}\nHvad betyder det, og hvad skal jeg være opmærksom på?`, prio: 35 });
  else if (calcs.length) out.push({ ikon: "bolt", tekst: `Prøv ${lab(calcs[0])} – den regner direkte her i universet`, open: calcs[0], prio: 18 });
  if (res.length || (ctx.noter || []).some((n) => String(n || "").trim().length > 10)) out.push({ ikon: "file", tekst: "Lav en rapport over universet som dokument", report: true, prio: 16 });
  out.push(...problems(ctx.results || {}, ctx.labels || {}));
  if (ctx.tekst && ctx.egen) out.push({ ikon: "compass", tekst: `Hvad er de næste skridt i ${ctx.navn}?`, ask: `Jeg arbejder på "${ctx.navn}": ${ctx.tekst}. Hvad er de næste 3 konkrete skridt, og hvilke af mine værktøjer skal jeg bruge?`, prio: 30 });
  if (!out.length) out.push({ ikon: "bulb", tekst: `Spørg Jarvis, hvad du kan bruge ${ctx.navn || "universet"} til`, ask: `Hvad kan jeg bruge ${ctx.navn || "dette univers"} til? Giv mig 3 idéer.`, prio: 1 });
  return out.sort((a, b) => b.prio - a.prio);
}

/** Link-felt: gyldig http(s)-adresse og en kort titel. */
export function linkTile(url, titel = "") {
  let u; try { u = new URL(String(url).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  return tile("link", u.href, { titel: String(titel || u.hostname.replace(/^www\./, "")).slice(0, 60) });
}

/** Historik: læg en hændelse i universets log (højst 40). */
export function logEvent(u, univId, ikon, tekst, now = Date.now()) {
  const l = ((u.log ||= {})[univId] ||= []);
  if (l[0] && l[0].tekst === tekst && now - l[0].ts < 60000) { l[0].ts = now; return u; }
  l.unshift({ ts: now, ikon, tekst: String(tekst).slice(0, 140) });
  l.length = Math.min(l.length, 40);
  return u;
}

/** Spørgsmål fra universet til Jarvis: universets formål, noter og beregninger følger med som kontekst.
 *  Chatten viser kun spørgsmålet + "◉ Navn" (universeLabel). */
export const CTX_MARK = "\n\n— Fra universet «";
export function universePrompt(q, { navn = "", tekst = "", noter = [], resultater = [] } = {}) {
  const lines = [];
  if (tekst) lines.push(`Formål: ${tekst}`);
  for (const n of noter) if (String(n || "").trim()) lines.push(`Note: ${String(n).trim().slice(0, 400)}`);
  for (const [lab, txt] of resultater) lines.push(`Beregning – ${lab}: ${String(txt).slice(0, 300)}`);
  if (!lines.length) return String(q);
  return `${q}${CTX_MARK}${navn}» (brug det, hvis det er relevant) —\n${lines.join("\n").slice(0, 1800)}`;
}
export function universeLabel(text) {
  const s = String(text || ""), i = s.indexOf(CTX_MARK);
  const rep = /^Lav et dokument \(doc_create\) med en samlet rapport over mit projekt "(.+?)"/.exec(s);
  if (rep) return `Rapport over ${rep[1]}`;
  if (i < 0) return null;
  const navn = /«(.+?)»/.exec(s.slice(i))?.[1] || "Univers";
  return `${s.slice(0, i)}  ·  ${navn}`;
}
/** Bestilling af en rapport over universet. */
export function reportPrompt({ navn = "", tekst = "", noter = [], resultater = [], frister = [] } = {}) {
  return `Lav et dokument (doc_create) med en samlet rapport over mit projekt "${navn}"${tekst ? ` (${tekst})` : ""}: status, beregninger med tal, frister, risici og de næste skridt.` +
    (resultater.length ? `\nBeregninger:\n${resultater.map(([l, t]) => `- ${l}: ${t}`).join("\n")}` : "") +
    (frister.length ? `\nFrister:\n${frister.map((f) => `- ${f}`).join("\n")}` : "") +
    (noter.filter(Boolean).length ? `\nNoter:\n${noter.filter(Boolean).map((n) => `- ${n}`).join("\n")}` : "");
}

// ---------------- Fri placering (computer/iPad) ----------------
// Hvert felt kan have en fast plads pr. antal kolonner: t.p = { "6": [x, y], "8": [x, y] }.
// Felter uden plads får første ledige plads. Flyttes et felt oven på andre, skubbes de nedad – huller må gerne være der.
export const FARVER = ["#38D4FF", "#E8B84A", "#B388FF", "#4ADE80", "#FF9F43", "#F472B6", "#F87171", "#7DD3FC"];
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Pladser for alle felter ved `cols` kolonner: [{id, x, y, w, h}] i samme rækkefølge som tiles. Ren funktion. */
export function placeAll(tiles, cols, raw = false) {
  const placed = [], k = String(cols);
  const box = (t) => { const { w, h } = dims(t); return { id: t.id, w: Math.min(w, cols), h }; };
  // først dem med fast plads (i rækkefølge), så resten på første ledige plads
  const fixed = [], loose = [];
  for (const t of tiles) (t.p && t.p[k] ? fixed : loose).push(t);
  const fits = (b) => !placed.some((o) => overlap(o, b));
  for (const t of fixed) {
    const b = box(t); b.x = Math.max(0, Math.min(cols - b.w, t.p[k][0] | 0)); b.y = Math.max(0, t.p[k][1] | 0);
    if (!raw) while (!fits(b)) b.y++;
    placed.push(b);
  }
  for (const t of loose) {
    const b = box(t);
    outer: for (let y = 0; y < 400; y++) for (let x = 0; x + b.w <= cols; x++) { b.x = x; b.y = y; if (fits(b)) break outer; }
    placed.push(b);
  }
  const byId = new Map(placed.map((b) => [b.id, b]));
  return tiles.map((t) => byId.get(t.id));
}

/** Gem alle felters pladser ved `cols` (så de bliver, hvor de er). */
function withPositions(tiles, boxes, cols) {
  const k = String(cols), m = new Map(boxes.map((b) => [b.id, b]));
  return tiles.map((t) => { const b = m.get(t.id); return b ? { ...t, p: { ...(t.p || {}), [k]: [b.x, b.y] } } : t; });
}

/** Skub felter, der overlapper `firstId`, nedad (kaskade). */
function settleBoxes(boxes, firstId) {
  const order = [boxes.find((b) => b.id === firstId), ...boxes.filter((b) => b.id !== firstId).sort((a, b) => a.y - b.y || a.x - b.x)].filter(Boolean);
  const done = [];
  for (const b of order) {
    const c = { ...b };
    while (done.some((o) => overlap(o, c))) { const hit = done.filter((o) => overlap(o, c)); c.y = Math.max(...hit.map((o) => o.y + o.h)); }
    done.push(c);
  }
  const m = new Map(done.map((b) => [b.id, b]));
  return boxes.map((b) => m.get(b.id));
}

/** Flyt et felt til (x, y) ved `cols` kolonner. Returnerer felter med pladser. Ren funktion. */
export function moveTo(tiles, id, x, y, cols) {
  const boxes = placeAll(tiles, cols, true).map((b) => (b.id === id ? { ...b, x: Math.max(0, Math.min(cols - b.w, Math.round(x))), y: Math.max(0, Math.round(y)) } : b));
  return withPositions(tiles, settleBoxes(boxes, id), cols);
}
/** Efter en størrelsesændring: behold pladsen og skub andre væk. */
export function settle(tiles, id, cols) { return withPositions(tiles, settleBoxes(placeAll(tiles, cols, true), id), cols); }

/** Del et univers: JSON uden personlige data (noter og links med, resultater og historik ikke). */
export function exportUniverse(u) {
  return { jarvisUnivers: 1, navn: u.navn, ikon: u.ikon, farve: u.farve, tekst: u.indbygget ? "" : u.tekst || "",
    tiles: (u.tiles || []).map(({ id, p, ...t }) => t) };
}
export function importUniverse(store, data, catalog = []) {
  let j = data; if (typeof j === "string") { try { j = JSON.parse(j); } catch { throw new Error("Filen er ikke et univers"); } }
  if (!j || j.jarvisUnivers !== 1 || !Array.isArray(j.tiles)) throw new Error("Filen er ikke et univers fra Jarvis");
  const have = new Set(catalog.map((c) => c.id));
  const tiles = j.tiles.filter((t) => t && ((t.kind === "tool" && have.has(t.ref)) || (t.kind === "calc" && isCalc(t.ref)) || (t.kind === "biz" && BIZ_ACTIONS[t.ref]) || (t.kind === "widget" && WIDGETS[t.ref]) || t.kind === "ask" || (t.kind === "link" && /^https?:\/\//.test(t.ref))))
    .slice(0, 60).map((t) => ({ ...t, id: newId(), ref: String(t.ref).slice(0, 300), ...dims(t), ...(t.tekst ? { tekst: String(t.tekst).slice(0, 2000) } : {}), ...(t.titel ? { titel: String(t.titel).slice(0, 60) } : {}) }));
  let navn = String(j.navn || "Delt univers").slice(0, 40), i = 2;
  while ((store.custom || []).some((c) => norm(c.navn) === norm(navn))) navn = `${String(j.navn || "Delt univers").slice(0, 34)} ${i++}`;
  const c = { id: newId(), navn, ikon: UNIV_ICONS.includes(j.ikon) ? j.ikon : "spark", farve: /^#[0-9a-f]{6}$/i.test(j.farve) ? j.farve : "#B388FF", tekst: String(j.tekst || "").slice(0, 120), oprettet: Date.now(), tiles };
  (store.custom ||= []).push(c);
  return c;
}

/** Filtrér felterne mens man skriver: id'er på felter, hvis navn/forklaring matcher alle ord. items: [{id, tekst}]. Ren funktion. */
export function filterTiles(q, items = []) {
  const words = norm(q).replace(/[^a-z0-9æøå ]/g, " ").split(/\s+/).filter((w) => w.length >= 2);
  if (!words.length) return null;
  return items.filter((it) => { const t = norm(it.tekst); return words.every((w) => t.includes(w)); }).map((it) => it.id);
}
/** Et enkelt værktøj, der passer præcis på det skrevne (fx "firmatjek" + Enter åbner det). */
export function exactTool(q, items = []) {
  const n = norm(q).replace(/[^a-z0-9æøå]/g, "");
  if (n.length < 3) return null;
  const hit = items.filter((it) => it.open && norm(it.navn).replace(/[^a-z0-9æøå]/g, "") === n);
  return hit.length === 1 ? hit[0] : null;
}

// ---------------- Selvtænkende: løs et problem med universets værktøjer ----------------
// Jarvis forstår problemet, vælger beregnerne, regner selv (med dine tal, ellers fornuftige antagelser), finder problemer
// i resultaterne og foreslår næste skridt. Med AI: en plan i JSON. Uden AI: ordlister og tal fra teksten.

/** Standardværdier til beregnerne (fra værktøjernes egne eksempler). */
export const CALC_DEFAULTS = {
  beton: { form: "plade", laengde_m: 6, bredde_m: 4, tykkelse_m: 0.1, antal: 1 },
  gulv: { laengde_m: 5, bredde_m: 4, spild_pct: 10, pakke_m2: 2.2 },
  maling: { laengde_m: 4, bredde_m: 3, hoejde_m: 2.5, loft: false, fradrag_m2: 3, lag: 2, daekkeevne: 8 },
  terrasse: { laengde_m: 5, bredde_m: 3, braedt_mm: 120, fuge_mm: 5, stroe_cc_mm: 500 },
  tag: { laengde_m: 12, bredde_m: 8, haeldning_grader: 35, udhaeng_m: 0.4 },
  fald: { laengde_m: 8, promille: 20 },
  varmetab: { areal_m2: 100, u_foer: 0.6, u_efter: 0.15, pris_kwh: 1.2 },
  moms: { beloeb: 1000, inkl: false },
  timepris: { loen_t: 180, tillaeg_pct: 25, overhead_t: 30, fakturerbar_pct: 85, avance_pct: 15 },
  laan: { hovedstol: 1000000, rente_pct: 4, aar: 30 },
  trappe: { etagehoejde_mm: 2800, faelles: false },
  dagslys: { gulvareal_m2: 16, glasareal_m2: 1.6 },
  ventilation: { areal_m2: 120, koekkener: 1, badWc: 1, wcUdenBad: 0, bryggers: 0 },
  materialer: { laengde_m: 4, hoejde_m: 2.5, sider: 2, lagPlader: 1 },
  uvaerdi: { type: "vaeg", krav: "nybyggeri", lag: [{ materiale: "gips", tykkelse_mm: 13 }, { materiale: "mineraluld", tykkelse_mm: 300, traeandel: 10 }] },
};

const num = (s) => parseFloat(String(s).replace(/\./g, (m, i, all) => (/\.\d{3}(\D|$)/.test(all.slice(i)) ? "" : ".")).replace(",", "."));
/** Tal fra en beskrivelse: mål, areal, hældning, lån, beløb … Ren funktion. */
export function extractValues(text) {
  const t = " " + String(text || "").toLowerCase().replace(/×/g, "x") + " ", v = {};
  let m;
  if ((m = /(\d+(?:[.,]\d+)?)\s*(?:m\s*)?(?:x|gange)\s*(\d+(?:[.,]\d+)?)\s*(?:m\b|meter)/.exec(t))) { v.laengde_m = num(m[1]); v.bredde_m = num(m[2]); }
  if ((m = /(\d+(?:[.,]\d+)?)\s*(?:m2|m²|kvm|kvadratmeter)/.exec(t))) v.areal_m2 = num(m[1]);
  if (v.areal_m2 && !v.laengde_m) { const s = Math.round(Math.sqrt(v.areal_m2) * 10) / 10; v.laengde_m = s; v.bredde_m = s; v._kvadrat = true; }
  if (!v.areal_m2 && v.laengde_m) v.areal_m2 = Math.round(v.laengde_m * v.bredde_m * 10) / 10;
  if ((m = /(\d+(?:[.,]\d+)?)\s*(?:grader|°)/.exec(t))) v.haeldning_grader = num(m[1]);
  if ((m = /(\d+(?:[.,]\d+)?)\s*cm\s*(?:tyk|beton|plade|støb|stob|fundament)/.exec(t)) || (m = /(?:tyk(?:kelse)?|plade)\D{0,12}(\d+(?:[.,]\d+)?)\s*cm/.exec(t))) v.tykkelse_m = num(m[1]) / 100;
  if ((m = /(\d+(?:[.,]\d+)?)\s*(?:m|meter)\s*(?:høj|hoj|til loftet|loftshøjde)/.exec(t)) || (m = /(?:loftshøjde|højde|hojde)\D{0,8}(\d+(?:[.,]\d+)?)\s*m\b/.exec(t))) v.hoejde_m = num(m[1]);
  if ((m = /etagehøjde\D{0,8}(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/.exec(t))) v.etagehoejde_mm = num(m[1]) * (m[2] === "m" ? 1000 : m[2] === "cm" ? 10 : 1);
  if ((m = /(?:lån|laan|låne|låner|finansier\w*)\D{0,20}?(\d[\d.,]*)\s*(mio|million|millioner|kr)?/.exec(t))) { let n = num(m[1]); if (/mio|million/.test(m[2] || "")) n *= 1e6; if (n >= 1000) v.hovedstol = n; }
  if ((m = /(\d+(?:[.,]\d+)?)\s*%\s*(?:i\s*)?rente/.exec(t)) || (m = /rente\D{0,10}(\d+(?:[.,]\d+)?)\s*%/.exec(t))) v.rente_pct = num(m[1]);
  if ((m = /(\d+)\s*år/.exec(t))) v.aar = +m[1];
  if ((m = /(\d[\d.,]*)\s*kr/.exec(t)) && !v.hovedstol) v.beloeb = num(m[1]);
  if ((m = /timeløn\D{0,10}(\d[\d.,]*)/.exec(t)) || (m = /(\d[\d.,]*)\s*kr\.?\s*(?:i timen|pr\.? time)/.exec(t))) v.loen_t = num(m[1]);
  if ((m = /u-?værdi\D{0,12}(\d+[.,]\d+)/.exec(t))) v.u_foer = num(m[1]);
  return v;
}

const CALC_WORDS = [
  [/fundament|støb|stob|beton|sokkel|betonplade|gulvplade/, ["beton"]],
  [/gulv|fliser|klinker|parket|laminat/, ["gulv"]],
  [/\bmal(e|er|ing)?\b|maling|vægge|vaegge|loft(et)? (skal )?males/, ["maling"]],
  [/\btag\b|tagsten|spær|spaer|tagflade|tagpap/, ["tag"]],
  [/terrasse|træterrasse|traeterrasse|dæk(?!ning)/, ["terrasse"]],
  [/fald|afløb|aflob|tagrende/, ["fald"]],
  [/isoler|varmetab|varmeregning|efterisol|energi/, ["varmetab", "uvaerdi"]],
  [/u-?værdi|br18|krav til (væg|tag)/, ["uvaerdi"]],
  [/\blån\b|\blaan\b|låne|finansier|realkredit|ydelse/, ["laan"]],
  [/\bmoms\b/, ["moms"]],
  [/timepris|timeløn|timelon|hvad skal jeg tage/, ["timepris"]],
  [/trappe|etagehøjde/, ["trappe"]],
  [/dagslys|vinduer|glasareal/, ["dagslys"]],
  [/ventilation|udsugning/, ["ventilation"]],
  [/skillevæg|skillevaeg|let væg|gipsvæg/, ["materialer"]],
  [/anneks|tilbygning|carport|garage|udhus|skur|hus\b|byg/, ["beton", "tag", "gulv"]],
];
/** Hvilke beregnere passer til problemet (kun dem, der findes). */
export function guessCalcs(text, available = []) {
  const q = norm(text), out = [];
  for (const [re, ids] of CALC_WORDS) if (re.test(q)) for (const id of ids) if (!out.includes(id) && (!available.length || available.includes(id))) out.push(id);
  return out.slice(0, 5);
}

/** Plan uden AI: beregnerne med dine tal, fælles mål og ellers standardværdier (markeret som antaget). Ren funktion. */
export function rulePlan(text, { available = [], shared = {} } = {}) {
  const v = { ...shared, ...extractValues(text) };
  const trin = guessCalcs(text, available).map((tool) => {
    const def = CALC_DEFAULTS[tool] || {}, params = {}, antaget = [];
    for (const [k, d] of Object.entries(def)) {
      let val = v[k];
      if (val == null && k === "gulvareal_m2") val = v.areal_m2;
      if (val == null && tool === "tag" && (k === "laengde_m" || k === "bredde_m") && v[k] != null) val = v[k];
      if (val == null) { params[k] = d; if (typeof d === "number" && !/pct|lag|daekkeevne|antal|spild|pakke|fuge|stroe|braedt|udhaeng|pris_kwh|tillaeg|overhead|fakturerbar|avance|terminer/.test(k)) antaget.push(k); }
      else params[k] = val;
    }
    if (tool === "maling" && v.areal_m2 && !v.hoejde_m && !shared.hoejde_m) { delete params.laengde_m; delete params.bredde_m; delete params.hoejde_m; delete params.fradrag_m2; delete params.loft; params.areal_m2 = Math.round(v.areal_m2 * 2.7 * 10) / 10; antaget.push("vægareal ≈ 2,7 × gulvareal"); }
    return { tool, params, antaget, hvorfor: WHY[tool] || "" };
  });
  return { forstaaelse: "", trin, spoerg: [], kilde: "regler", kvadrat: !!v._kvadrat };
}
const WHY = { beton: "Fundament eller gulvplade", gulv: "Gulvbelægning med spild", maling: "Maling til vægge", tag: "Tagflade, spær og lægter", terrasse: "Brædder, strøer og skruer",
  fald: "Fald på afløb eller terræn", varmetab: "Varmetab og besparelse", uvaerdi: "U-værdi op mod BR18", laan: "Ydelse og rente", moms: "Moms", timepris: "Timepris",
  trappe: "Trappens mål", dagslys: "BR18 dagslys", ventilation: "Ventilation", materialer: "Materialer til skillevæg" };

/** AI-plan: prompt med beregnernes egne beskrivelser + universets værktøjer. */
export function planMessages(problem, { navn = "", tekst = "", noter = [], resultater = [], shared = {} } = {}, calcDescs = {}, tools = []) {
  return [{ role: "system", content: `Du er Jarvis og løser brugerens problem i universet "${navn}"${tekst ? ` (${tekst})` : ""}. Tænk selv: find ud af, hvad der skal regnes, og regn det med beregnerne nedenfor. Brug brugerens tal; mangler et tal, så vælg et fornuftigt dansk standardvalg og skriv det i "antaget". Brug højst 5 trin.
Beregnere (brug præcis disse parametre):
${Object.entries(calcDescs).map(([k, d]) => `- ${d}`).join("\n")}
Andre værktøjer (kun som forslag, de køres ikke): ${tools.join(", ")}
${Object.keys(shared).length ? `Fælles mål i universet: ${JSON.stringify(shared)}\n` : ""}${resultater.length ? `Tidligere beregninger: ${resultater.map(([l, t]) => `${l}: ${t}`).join(" | ")}\n` : ""}${noter.filter(Boolean).length ? `Noter: ${noter.filter(Boolean).join(" | ")}\n` : ""}
Svar KUN med JSON: {"forstaaelse":"én sætning om problemet","trin":[{"tool":"beton","params":{…},"hvorfor":"kort","antaget":["tykkelse 10 cm"]}],"forslag":[{"tool":"firmatjek","hvorfor":"kort"}],"spoerg":["det du mangler at vide"]}` },
    { role: "user", content: String(problem).slice(0, 1200) }];
}
export function parsePlan(raw, calcs = [], tools = []) {
  const s = String(raw || ""), a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) return null;
  let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const trin = (Array.isArray(j.trin) ? j.trin : []).filter((x) => x && calcs.includes(x.tool) && x.params && typeof x.params === "object").slice(0, 5)
    .map((x) => ({ tool: x.tool, params: x.params, hvorfor: String(x.hvorfor || WHY[x.tool] || "").slice(0, 120), antaget: (Array.isArray(x.antaget) ? x.antaget : []).map((y) => String(y).slice(0, 60)).slice(0, 6) }));
  const forslag = (Array.isArray(j.forslag) ? j.forslag : []).filter((x) => x && tools.includes(x.tool)).slice(0, 4).map((x) => ({ tool: x.tool, hvorfor: String(x.hvorfor || "").slice(0, 120) }));
  if (!trin.length && !forslag.length) return null;
  return { forstaaelse: String(j.forstaaelse || "").slice(0, 240), trin, forslag, spoerg: (Array.isArray(j.spoerg) ? j.spoerg : []).map((x) => String(x).slice(0, 140)).slice(0, 3), kilde: "ai" };
}

/** Fælles mål: tal fra en beregners parametre, som andre beregnere kan genbruge. */
export const SHARED_KEYS = ["laengde_m", "bredde_m", "hoejde_m", "areal_m2", "tykkelse_m", "haeldning_grader", "u_foer", "u_efter", "hovedstol", "rente_pct", "aar", "loen_t", "beloeb", "etagehoejde_mm"];
export function sharedFrom(params = {}) {
  const out = {};
  for (const k of SHARED_KEYS) { const n = typeof params[k] === "number" ? params[k] : num(params[k]); if (params[k] !== "" && params[k] != null && Number.isFinite(n)) out[k] = n; }
  return out;
}
/** Tal fra et resultat, som andre beregnere kan bruge (fx U-værdi → varmetabets "U efter"). */
export function sharedFromResult(tool, text) {
  const m = /(\d+[.,]\d+)\s*W\/m²K/.exec(String(text || ""));
  if (tool === "uvaerdi" && m) return { u_efter: num(m[1]) };
  return {};
}

/** Problemer i resultaterne (krav der ikke er opfyldt, mangler …), som Jarvis kan løse. */
export const PROBLEM_RE = /PROBLEM:|opfylder ikke|overholder ikke|over krav|under krav|for stejl|for lav|for høj|mangler \d/i;
export function problems(results = {}, labels = {}) {
  return Object.entries(results).filter(([, r]) => PROBLEM_RE.test(r.text)).map(([id, r]) => ({
    ikon: "shield", tone: "fare", tekst: `${labels[id] || id}: ${r.text.replace(/^.*?PROBLEM:\s*/i, "").slice(0, 80)} – lad Jarvis løse det`,
    solve: `Løs problemet med ${labels[id] || id}: ${r.text}`, prio: 96 }));
}

// ---------------- Forretning: overblik og "Løs" ----------------
const BIZ_FIX = [
  [/ingen kilder|færre end tre|kilder er gamle|påstande har en kilde/i, (p) => `Undersøg markedet for ${p.ide ? String(p.ide).slice(0, 80) : p.navn}`],
  [/ikke regnet på økonomien|gæt, ikke viden/i, (p) => `Lav et budget over 36 måneder for projektet ${p.navn}`],
  [/ikke bevist hos rigtige kunder/i, (p) => `Design et forretningseksperiment for ${p.navn}`],
  [/koster mere at få|pengene slipper op|optimistisk|ingen kunder stopper|forretningsmodellen er/i, (p) => `Krigsrum: Hvordan får vi økonomien i ${p.navn} til at hænge sammen?`],
  [/risici/i, (p) => `Find de vigtigste risici for ${p.navn}`],
];
/** Det vigtigste i forretningsprojekterne – uden AI. projekter: state.biz-poster; deps: { TRIN, kontrol }. Ren funktion. */
export function bizInsights(liste = [], { TRIN = [], kontrol = null, nu = Date.now() } = {}) {
  const P = (Array.isArray(liste) ? liste : []).filter((x) => x?.slags === "projekt" && !["afvist", "pause"].includes(x.status)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 3);
  const out = [];
  if (!P.length) {
    const ide = (Array.isArray(liste) ? liste : []).filter((x) => x?.slags === "ideer").sort((a, b) => b.createdAt - a.createdAt)[0];
    if (ide?.ideer?.length) out.push({ ikon: "rocket", tekst: `Byg den bedste idé videre: ${ide.ideer[0].navn}`, ask: `Byg en startup: ${ide.ideer[0].navn}`, prio: 60 });
    out.push({ ikon: "bulb", tekst: "Find forretningsidéer med point – sig hvad du kan og hvor meget du vil investere", biz: "ideer", prio: 40 });
    return out;
  }
  for (const p of P) {
    if (typeof kontrol === "function") {
      try {
        const k = kontrol(p, nu);
        for (const x of (k.punkter || []).filter((x) => x.niveau === "fejl" || x.niveau === "advarsel").slice(0, 2)) {
          const fix = BIZ_FIX.find(([re]) => re.test(x.tekst));
          out.push({ ikon: x.niveau === "fejl" ? "shield" : "info", tone: x.niveau === "fejl" ? "fare" : "varsel", tekst: `${p.navn}: ${x.tekst.length > 90 ? x.tekst.slice(0, 88).replace(/[\s,]+\S*$/, "") + " …" : x.tekst}`, ask: fix ? fix[1](p) : `Fortsæt projektet ${p.navn}`, prio: x.niveau === "fejl" ? 90 : 70 });
        }
      } catch {}
    }
    const naeste = TRIN.find((t) => p.trin?.[t.id]?.status !== "klar");
    const klar = TRIN.filter((t) => p.trin?.[t.id]?.status === "klar").length;
    if (naeste) out.push({ ikon: "rocket", tekst: `${p.navn}: næste trin er ${naeste.navn.toLowerCase()} (${klar} af ${TRIN.length} klar)`, ask: `Fortsæt projektet ${p.navn}`, prio: 55 });
    const venter = (p.beslutninger || []).filter((b) => b.status === "foreslaaet");
    if (venter.length) out.push({ ikon: "check", tone: "varsel", tekst: `${venter.length} beslutning${venter.length > 1 ? "er" : ""} i ${p.navn} venter på dig`, ask: `Vis forretningsprojektet ${p.navn}`, prio: 65 });
  }
  return out.sort((a, b) => b.prio - a.prio);
}
/** "Løs" i forretningsuniverset: vælg den rette del af forretningsmotoren ud fra problemet. genkend = vilForretning (biz-vil.js). */
export function bizRoute(problem, genkend = null, ctx = {}) {
  const t = String(problem || "").trim();
  if (!t) return null;
  const hit = typeof genkend === "function" ? genkend(t, ctx) : null;
  const AF = { biz_ideas: "ideer", biz_compare: "ideer", biz_start: "startup", biz_research: hit?.type === "konkurrenter" ? "konkurrenter" : hit?.type === "leverandoerer" ? "leverandoerer" : "marked", biz_calc: hit?.firma ? "rentabel" : "budget",
    biz_whatif: "hvadhvis", biz_warroom: "krigsrum", biz_experiment: "forsoeg", biz_lab: { strategi: "strategi", omsaetning: "omsaetning", automatisering: "automatisering", opkoeb: "opkoeb", produkt: "produkt" }[hit?.lab] || "strategi",
    biz_project: "projekter", biz_portfolio: "portefolje", business_plan: "plan", idea_test: "idetest" };
  if (hit && hit.tool) return { tekst: t, tool: AF[hit.tool] || hit.tool, hvorfor: "Forretningsmotoren genkender opgaven" };
  const n = norm(t);
  const via = (id, why) => ({ tekst: bizPrompt(id, t), tool: id, hvorfor: why });
  if (/^(skal|bør|bor|should)\s+(jeg|vi)\b/.test(n)) return via("krigsrum", "Det er en beslutning – specialisterne vurderer den hver for sig");
  if (/konkurrent/.test(n)) return via("konkurrenter", "Konkurrenterne skal kortlægges");
  if (/marked|efterspørg|efterspoerg|kunder i/.test(n)) return via("marked", "Markedet skal undersøges med kilder");
  if (/budget|økonomi|okonomi|rentab|break.?even|likviditet|tjene penge/.test(n)) return via("budget", "Økonomien skal regnes igennem");
  if (/mere omsætning|tjen(e|er)? mere|flere kunder|pris(en)?/.test(n)) return via("omsaetning", "Omsætnings-laboratoriet finder de bedste greb");
  if (/automat/.test(n)) return via("automatisering", "Automatiserings-laboratoriet finder opgaverne");
  if (/køb|kob|overtag|opkøb/.test(n)) return via("opkoeb", "Opkøbet skal vurderes");
  if (/idé|ide\b|idéer|ideer|hvad kan jeg starte|muligheder/.test(n)) return via("ideer", "Idéerne skal findes og have point");
  if (/strategi|retning|fokus/.test(n)) return via("strategi", "Strategi-laboratoriet lægger retningen");
  if (/start(e|er)? (en |et |mit |min )?(virksomhed|firma|forretning)|vil starte|ny forretning/.test(n)) return via("startup", "Startup-byggeren tager det trin for trin");
  return { tekst: `Krigsrum: ${t}`, tool: "krigsrum", hvorfor: "Ingen enkelt del passer – specialisterne ser på det hele" };
}

/** Det aktive forretningsprojekt (det valgte, ellers det senest ændrede). */
export function activeProject(liste = [], aktivId = null) {
  const P = (Array.isArray(liste) ? liste : []).filter((x) => x?.slags === "projekt");
  return P.find((x) => x.id === aktivId) || [...P].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null;
}
/** Skyderne i "Økonomi live". */
export const BIZ_SLIDERS = [
  ["pris", "Pris pr. kunde", "kr", (v) => Math.max(1000, v * 2.5), 10],
  ["nye_kunder_md", "Nye kunder/md.", "stk.", (v) => Math.max(50, v * 3), 1],
  ["churn_pct_md", "Stopper pr. md.", "%", () => 30, 0.5],
  ["cac", "Pris for en kunde", "kr", (v) => Math.max(2000, v * 3), 25],
  ["loen_md", "Løn pr. md.", "kr", (v) => Math.max(60000, v * 2), 1000],
];
const kr0 = (n) => Math.round(n).toLocaleString("da-DK");
/** Ændringer som en sætning forretningsmotoren forstår ("hvad hvis …" → biz_whatif). Ren funktion. */
export function whatIfText(base = {}, patch = {}) {
  const led = [];
  for (const [k, v] of Object.entries(patch)) {
    if (base[k] != null && Math.abs(+base[k] - +v) < 1e-9) continue;
    const n = Number(v), t = Number.isInteger(n) ? kr0(n) : String(Math.round(n * 10) / 10).replace(".", ",");
    if (k === "pris") led.push(`prisen er ${t} kr`);
    else if (k === "nye_kunder_md") led.push(`vi får ${t} nye kunder om måneden`);
    else if (k === "churn_pct_md") led.push(`${t} % af kunderne stopper hver måned`);
    else if (k === "cac") led.push(`det koster ${t} kr at få en kunde`);
    else if (k === "loen_md") led.push(`lønnen er ${t} kr om måneden`);
  }
  return led.length ? `Hvad hvis ${led.join(" og ")}` : "";
}
/** Likviditet som linje til et lille SVG (w×h). Ren funktion. */
export function cashPath(values = [], w = 240, h = 64) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 2) return { d: "", zero: null };
  const lo = Math.min(0, ...v), hi = Math.max(0, ...v), span = hi - lo || 1, y = (x) => (h - 3 - ((x - lo) / span) * (h - 6)).toFixed(1);
  return { d: v.map((x, i) => `${i ? "L" : "M"}${((i / (v.length - 1)) * w).toFixed(1)},${y(x)}`).join(""), zero: +y(0) };
}

/** Projektets cockpit: trin, huller med den handling der lukker dem, og beslutninger. Ren funktion (TRIN/kontrol sprøjtes ind). */
export function projectCockpit(p, { TRIN = [], kontrol = null, nu = Date.now() } = {}) {
  if (!p) return null;
  let k = null; try { k = typeof kontrol === "function" ? kontrol(p, nu) : null; } catch {}
  const naeste = TRIN.find((t) => p.trin?.[t.id]?.status !== "klar");
  const trin = TRIN.map((t) => ({ id: t.id, navn: t.navn, klar: p.trin?.[t.id]?.status === "klar", naeste: naeste?.id === t.id }));
  const huller = (k?.punkter || []).filter((x) => x.niveau !== "ok").map((x) => { const fix = BIZ_FIX.find(([re]) => re.test(x.tekst)); return { niveau: x.niveau, tekst: x.tekst, ask: fix ? fix[1](p) : `Fortsæt projektet ${p.navn}` }; });
  const beslut = (p.beslutninger || []).filter((b) => b.status === "foreslaaet").map((b) => ({ tekst: b.tekst }));
  return { navn: p.navn, status: p.status || "", score: k?.score ?? null, trin, klar: trin.filter((t) => t.klar).length, naeste: naeste?.navn || null, huller, beslut };
}

/** Projekterne side om side (kun dem med budget). deps: { regn, kontrol }. Ren funktion. */
export function compareProjects(liste = [], { regn = null, kontrol = null, maaneder = 36 } = {}) {
  const P = (Array.isArray(liste) ? liste : []).filter((x) => x?.slags === "projekt" && x.antagelser && !["afvist"].includes(x.status));
  const rows = P.map((p) => {
    let r = null, k = null;
    try { r = typeof regn === "function" ? regn(p.antagelser, { maaneder }).resume : null; } catch {}
    try { k = typeof kontrol === "function" ? kontrol(p).score : null; } catch {}
    return { id: p.id, navn: p.navn, kontrol: k, break_even: r?.break_even_maaned ?? null, kapitalbehov: r?.kapitalbehov ?? null, kasse: r?.likviditet_slut ?? null };
  });
  const best = {};
  const pick = (key, lavt) => { const v = rows.filter((x) => x[key] != null); if (v.length < 2) return; best[key] = v.reduce((a, b) => (lavt ? b[key] < a[key] : b[key] > a[key]) ? b : a).id; };
  pick("kontrol", false); pick("break_even", true); pick("kapitalbehov", true); pick("kasse", false);
  const point = Object.fromEntries(rows.map((r) => [r.id, Object.values(best).filter((x) => x === r.id).length]));
  return { rows, best, foerer: rows.length >= 2 ? [...rows].sort((a, b) => point[b.id] - point[a.id])[0] : null };
}
