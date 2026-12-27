// Universer: små verdener med de værktøjer, der hører sammen – som Ingeniørafdelingen.
// · Indbyggede: "Jura, tjek og penge" (Hjælp og tjek + Investering) og "Beregnere" (alle beregnere samlet).
// · Områder: hver kategori i Mere kan også åbnes som et univers (id "cat:<navn>").
// · Egne universer: fra en skabelon, valgt selv, foreslået ud fra en beskrivelse – eller designet af Jarvis.
// · Felter har bredde og højde (1-4 felter), kan flyttes, trækkes større/mindre, fjernes og tilføjes. Alt gemmes pr. univers.
// · Kommandolinjen forstår "tilføj beton", "fjern trader", "gør firmatjek større", "flyt kursalarmer først" uden AI.
// Rene funktioner (testes i node). Kataloget over værktøjer læses fra Mere-menuen af univers-ui.js.

export const SAMLET = ["Hjælp og tjek", "Investering", "Beregnere"];   // kategorier i Mere, der nu bor i et univers
export const MAX = 4;

/** Beregnere der kan regne direkte inde i universet (vinduer og fastgjorte felter). */
export const INLINE_CALC = ["uvaerdi", "trappe", "materialer", "dagslys", "ventilation", "co2", "adresse", "vejr", "rengtilbud", "rengtjek"];
export const FORM_CALC = ["beton", "gulv", "maling", "terrasse", "fald", "varmetab", "moms", "timepris", "laan", "tag"];
export const isCalc = (id) => INLINE_CALC.includes(id) || FORM_CALC.includes(id);

/** Live-felter (data fra appen). [navn, forklaring, standard-bredde, standard-højde] */
export const WIDGETS = {
  overblik: ["Jarvis' overblik", "Det vigtigste lige nu og næste skridt", 2, 2],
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

export const BUILTIN = {
  raad: {
    navn: "Jura, tjek og penge", ikon: "⚖️", farve: "#E8B84A", tekst: "Juridisk hjælp, svindel- og firmatjek, investering og trading",
    sektioner: [
      ["Jura og tjek", ["jura", "firmatjek", "svindel", "aftaletjek", "lovopslag", "klagebrev", "minesager"]],
      ["Investering", ["investbud", "invest", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"]],
    ],
    store: { jura: [2, 2], firmatjek: [2, 1], investbud: [2, 1] },
    widgets: ["overblik", "kurser", "frister", "firmaer", "alarmer", "papir"],
  },
  beregn: {
    navn: "Beregnere", ikon: "📐", farve: "#38D4FF", tekst: "Alle beregnere ét sted – de regner direkte her og i chatten",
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
  { id: "byg", navn: "Byggeprojekt", ikon: "🏗️", farve: "#FF9F43", tekst: "Tilbygning, anneks, carport eller nyt hus", tools: ["tegning", "byggesag", "uvaerdi", "beton", "tag", "materialer", "firmatjek", "aftaletjek", "know"], widgets: ["resultater", "opgaver"] },
  { id: "bolig", navn: "Boligkøb", ikon: "🏡", farve: "#4ADE80", tekst: "Find, tjek og finansiér en bolig", tools: ["bolig", "ejendomme", "laan", "varmetab", "aftaletjek", "jura", "firmatjek"], widgets: ["resultater", "frister"] },
  { id: "tvist", navn: "Tvist eller klage", ikon: "⚖️", farve: "#E8B84A", tekst: "En sag med en håndværker, udlejer eller butik", tools: ["jura", "minesager", "lovopslag", "klagebrev", "aftaletjek", "firmatjek"], widgets: ["frister", "sager"] },
  { id: "firma", navn: "Start firma", ikon: "🚀", farve: "#B388FF", tekst: "Fra idé til første faktura", tools: ["firma", "company", "timepris", "moms", "firmatjek", "jura", "code"], widgets: ["opgaver"] },
  { id: "invest", navn: "Investering", ikon: "📈", farve: "#38D4FF", tekst: "Aktier, alarmer og øvelse med legepenge", tools: ["investbud", "invest", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"], widgets: ["kurser", "alarmer", "papir"] },
  { id: "reno", navn: "Renovering", ikon: "🛠️", farve: "#F472B6", tekst: "Bad, køkken, gulv og maling", tools: ["maling", "gulv", "fald", "materialer", "varmetab", "firmatjek", "aftaletjek", "teknik"], widgets: ["resultater", "opgaver"] },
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
const defaultDims = (kind, ref) => kind === "widget" ? (WIDGETS[ref] || [0, 0, 2, 1]).slice(2) : kind === "calc" ? [2, 3] : kind === "ask" || kind === "link" ? [2, 1] : [1, 1];
const tile = (kind, ref, extra = {}) => { const [w, h] = defaultDims(kind, ref); return { id: newId(), kind, ref, w, h, ...extra }; };

/** Standardfelterne i et indbygget univers: de tre vigtigste værktøjer, live-felterne, resten.
 *  Faste id'er, så felterne kan genkendes, før brugeren har ændret noget. */
export function defaultTiles(key) {
  const b = BUILTIN[key];
  if (!b) return [];
  const st = b.store || {};
  const tools = b.sektioner.flatMap(([sek, ids]) => ids.map((t, i) => {
    const [w, h] = st[t] || [1, 1];
    return { id: `${key}-${t}`, kind: "tool", ref: t, w, h, ...(i === 0 ? { sek } : {}) };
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

const AREA_IKON = [[/web|app/i, "🌐"], [/teknik|repar/i, "🔧"], [/ingeni/i, "⚙️"], [/^dig/i, "🙂"], [/virksom/i, "🏢"], [/byg|bolig/i, "🏠"], [/salg|marked/i, "📣"], [/rengør/i, "🧽"], [/skab|undersøg/i, "🔭"], [/agent|jarvis/i, "🤖"], [/indstil|konto/i, "🎛️"], [/genvej/i, "⭐"]];
export const areaIkon = (cat) => (AREA_IKON.find(([re]) => re.test(cat)) || [0, "◎"])[1];

/** Alle universer (indbyggede + egne) som liste til menuen. */
export function listUniverses(u = {}) {
  return [...Object.entries(BUILTIN).map(([id, b]) => ({ id, navn: b.navn, ikon: b.ikon, farve: b.farve, tekst: b.tekst, indbygget: true })),
    ...(u.custom || []).map((c) => ({ id: c.id, navn: c.navn, ikon: c.ikon || "✦", farve: c.farve || "#B388FF", tekst: c.tekst || `${(c.tiles || []).length} felter`, indbygget: false }))];
}

/** Et univers med felter (brugerens indretning, ellers standarden). */
export function getUniverse(u = {}, id, catalog = []) {
  const lay = (u.layout || {})[id];
  const b = BUILTIN[id];
  if (b) return { id, ...b, indbygget: true, tiles: lay || defaultTiles(id) };
  if (String(id).startsWith("cat:")) {
    const cat = id.slice(4);
    if (!catalog.some((c) => c.cat === cat) && !lay) return null;
    return { id, navn: cat, ikon: areaIkon(cat), farve: "#7DD3FC", tekst: "Område fra Mere – indret det som du vil", indbygget: true, omraade: true, tiles: lay || areaTiles(cat, catalog) };
  }
  const c = (u.custom || []).find((x) => x.id === id);
  return c ? { ...c, indbygget: false, tiles: c.tiles || [] } : null;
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
  if ((kind === "tool" || kind === "calc") && tiles.some((t) => t.kind === kind && t.ref === ref)) return tiles;
  return [...tiles, tile(kind, ref, extra)];
}

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
// Ord der hører til et område (så "husbyggeri" også finder U-værdi og byggesag)
const SYN = [
  [/hus|byg|renover|tilbyg|anneks|carport|garage|terrasse|tag|fundament|isoler|badev|køkken|kokken/, ["tegning", "byggesag", "uvaerdi", "beton", "tag", "terrasse", "materialer", "gulv", "maling", "varmetab", "know", "build"]],
  [/jura|lov|klage|kontrakt|aftale|sag|advokat|tvist|udlejer|lejer/, ["jura", "lovopslag", "aftaletjek", "klagebrev", "minesager"]],
  [/firma|leverand|h[aå]ndv|svindel|fup|tjek/, ["firmatjek", "svindel", "aftaletjek"]],
  [/invest|aktie|krypto|trading|trader|opspar|pension|portef/, ["investbud", "invest", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"]],
  [/bolig|ejendom|købe hus|kobe hus|udlejning|lejlighed/, ["bolig", "ejendomme", "laan", "byggesag"]],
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
export function newUniverse(u, { navn, ikon = "✦", farve = "#B388FF", tekst = "", tools = [], widgets = null, store = null } = {}) {
  const n = String(navn || "").trim().slice(0, 40);
  if (!n) throw new Error("Giv universet et navn");
  u.custom ||= [];
  if (u.custom.some((c) => norm(c.navn) === norm(n))) throw new Error(`Du har allerede et univers, der hedder ${n}`);
  const ts = [...new Set(tools)].slice(0, 24);
  const big = store || Object.fromEntries(ts.slice(0, 2).map((t, i) => [t, [2, i === 0 ? 2 : 1]]));
  const ws = ["overblik", ...(widgets || suggestWidgets(ts)).filter((w) => WIDGETS[w] && w !== "note" && w !== "overblik")];
  const toolTile = (t) => tile("tool", t, big[t] ? { w: big[t][0], h: big[t][1] } : {});
  const first = ts.filter((t) => big[t]), rest = ts.filter((t) => !big[t]);
  const c = { id: newId(), navn: n, ikon: String(ikon).slice(0, 4), farve, tekst: String(tekst).slice(0, 120), oprettet: Date.now(),
    tiles: [...first.map(toolTile), tile("widget", ws[0]), tile("widget", "note", { tekst: tekst || `Mit univers til ${n}.` }), ...ws.slice(1).map((w) => tile("widget", w)), ...rest.map(toolTile)] };
  u.custom.push(c);
  return c;
}
export function fromTemplate(u, id) {
  const t = TEMPLATES.find((x) => x.id === id); if (!t) throw new Error("Ukendt skabelon");
  let navn = t.navn, i = 2;
  while ((u.custom || []).some((c) => norm(c.navn) === norm(navn))) navn = `${t.navn} ${i++}`;
  return newUniverse(u, { navn, ikon: t.ikon, farve: t.farve, tekst: t.tekst, tools: t.tools, widgets: t.widgets });
}
export function removeUniverse(u, id) { if (isBuiltinId(id)) throw new Error("De indbyggede universer kan ikke slettes – men de kan nulstilles"); u.custom = (u.custom || []).filter((c) => c.id !== id); return u; }
export function resetUniverse(u, id) { if (u.layout) delete u.layout[id]; return u; }

/** Find et univers ud fra navn (til chatten). Søger også i områderne fra Mere. */
export function findUniverse(u, navn, catalog = []) {
  const q = norm(navn).replace(/\buniverset?\b/g, "").trim(); if (!q) return null;
  const all = [...listUniverses(u), ...listAreas(catalog).map((c) => ({ id: `cat:${c}`, navn: c }))];
  return all.find((x) => norm(x.navn) === q) || all.find((x) => norm(x.navn).includes(q) || q.includes(norm(x.navn))) ||
    (/jura|tjek|invest|penge|aktie|svindel|firma/.test(q) ? all.find((x) => x.id === "raad") : /bereg|regn/.test(q) ? all.find((x) => x.id === "beregn") : null) || null;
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
  return [{ role: "system", content: `Du designer et "univers" i appen Jarvis: en skærm med de værktøjer en person skal bruge til et projekt. Vælg 5-12 værktøjer KUN fra listen (brug id'erne), de vigtigste først. Vælg 1-3 live-felter blandt: ${Object.keys(WIDGETS).filter((w) => w !== "note").join(", ")}. Marker 1-3 værktøjer som store. Svar KUN med JSON: {"navn":"kort navn","ikon":"én emoji","tekst":"én linje","tools":["id"],"store":["id"],"widgets":["id"]}\n\nVærktøjer:\n${list}` },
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
  return { navn: String(j.navn || "").slice(0, 40), ikon: String(j.ikon || "✦").slice(0, 4), tekst: String(j.tekst || "").slice(0, 120), tools, store,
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
      out.push({ ikon: d <= 3 ? "🔴" : d <= 7 ? "🟠" : "⏰", tekst: `${d === 0 ? "I dag" : d === 1 ? "I morgen" : `Om ${d} dage`}: ${f.hvad} (${c.titel || c.omraade || "sag"})`, open: "minesager", prio: 100 - d });
    }
    if (!open.length && t.has("jura")) out.push({ ikon: "⚖️", tekst: "Har du en sag? Jarvis finder regler, frister og dine muligheder", open: "jura", prio: 20 });
  }
  const due = (ctx.tasks || []).filter((x) => !x.done && x.due && String(x.due).slice(0, 10) <= today);
  if (due.length) out.push({ ikon: "✅", tekst: `${due.length} opgave${due.length > 1 ? "r" : ""} i dag: ${due.slice(0, 2).map((x) => x.title).join(", ")}`, ask: "Hvilke opgaver har jeg i dag, og hvad skal jeg starte med?", prio: 70 });
  if (t.has("kursalarm") || t.has("aktier")) {
    const a = (ctx.alerts || []).filter((x) => !x.ramt);
    out.push(a.length ? { ikon: "🔔", tekst: `${a.length} kursalarm${a.length > 1 ? "er" : ""} holder øje for dig`, open: "kursalarm", prio: 15 }
      : { ikon: "🔔", tekst: "Sæt en kursalarm på en aktie, du følger", open: "kursalarm", prio: 25 });
  }
  if (t.has("investbud")) out.push({ ikon: "✨", tekst: "Se Jarvis' bedste bud på aktier lige nu", open: "investbud", prio: 22 });
  if (t.has("firmatjek") && !(ctx.watch || []).length) out.push({ ikon: "🏢", tekst: "Tjek og overvåg de firmaer, du handler med", open: "firmatjek", prio: 24 });
  if (t.has("papirkonto")) {
    const p = ctx.paper || {};
    out.push(p.handler ? { ikon: "📊", tekst: `Papirkonto ${p.afkast_pct >= 0 ? "+" : ""}${(+p.afkast_pct || 0).toFixed(1)} % efter ${p.handler} handler`, open: "papirkonto", prio: 12 }
      : { ikon: "🎯", tekst: "Øv dig med 100.000 kr i legepenge, før du bruger rigtige", open: "papirkonto", prio: 14 });
  }
  const res = Object.entries(ctx.results || {});
  const calcs = [...t].filter(isCalc);
  if (res.length >= 2) out.push({ ikon: "🧮", tekst: `Du har ${res.length} beregninger – lad Jarvis samle dem til et overslag`, ask: `Saml mine beregninger til et samlet overslag med pris og materialeliste:\n${res.map(([id, r]) => `- ${lab(id)}: ${r.text}`).join("\n")}`, prio: 45 });
  else if (res.length === 1) out.push({ ikon: "🧮", tekst: `Spørg Jarvis om din beregning af ${lab(res[0][0]).toLowerCase()}`, ask: `Min beregning (${lab(res[0][0])}): ${res[0][1].text}\nHvad betyder det, og hvad skal jeg være opmærksom på?`, prio: 35 });
  else if (calcs.length) out.push({ ikon: "⚡", tekst: `Prøv ${lab(calcs[0])} – den regner direkte her i universet`, open: calcs[0], prio: 18 });
  if (res.length || (ctx.noter || []).some((n) => String(n || "").trim().length > 10)) out.push({ ikon: "📄", tekst: "Lav en rapport over universet som dokument", report: true, prio: 16 });
  if (ctx.tekst && ctx.egen) out.push({ ikon: "🧭", tekst: `Hvad er de næste skridt i ${ctx.navn}?`, ask: `Jeg arbejder på "${ctx.navn}": ${ctx.tekst}. Hvad er de næste 3 konkrete skridt, og hvilke af mine værktøjer skal jeg bruge?`, prio: 30 });
  if (!out.length) out.push({ ikon: "💡", tekst: `Spørg Jarvis, hvad du kan bruge ${ctx.navn || "universet"} til`, ask: `Hvad kan jeg bruge ${ctx.navn || "dette univers"} til? Giv mig 3 idéer.`, prio: 1 });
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
  if (rep) return `📄 Rapport over ${rep[1]}`;
  if (i < 0) return null;
  const navn = /«(.+?)»/.exec(s.slice(i))?.[1] || "Univers";
  return `${s.slice(0, i)}  ◉ ${navn}`;
}
/** Bestilling af en rapport over universet. */
export function reportPrompt({ navn = "", tekst = "", noter = [], resultater = [], frister = [] } = {}) {
  return `Lav et dokument (doc_create) med en samlet rapport over mit projekt "${navn}"${tekst ? ` (${tekst})` : ""}: status, beregninger med tal, frister, risici og de næste skridt.` +
    (resultater.length ? `\nBeregninger:\n${resultater.map(([l, t]) => `- ${l}: ${t}`).join("\n")}` : "") +
    (frister.length ? `\nFrister:\n${frister.map((f) => `- ${f}`).join("\n")}` : "") +
    (noter.filter(Boolean).length ? `\nNoter:\n${noter.filter(Boolean).map((n) => `- ${n}`).join("\n")}` : "");
}
