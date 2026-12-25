// Bordet: ét sted, hvor Jarvis trækker tegninger, 3D, grafer, billeder og PDF-dokumenter frem, mens René taler – og sætter dem ind i hinanden.
// Denne fil er kun rene funktioner: hvad mener René, hvordan ændres bordet, og hvad skal AI'en vide.
//   bord  = { panels: [panel], active: id, focus: id|"", hand: bool }
//   panel = { id, kind: "tegning"|"graf"|"dok"|"billede", title, mode, x, y, w, h, scene?|chart?|doc?|photo? }
// Et dokument peger på det, der er sat ind ({ ref: panel-id }), så grafen i PDF'en ændrer sig, når grafen på bordet gør.
import { husFacts, maalKind, tingFacts } from "./maal.js";
import { LISTS, listOf } from "./bord-data.js";
import { wantsDesign } from "./grafik.js";
import { emptyScene } from "./sketch.js";
import { omdan } from "./bord-om.js";
import { printAsk, wantsForm } from "./form3d-ord.js";

export const KINDS = { tegning: "Tegning", graf: "Graf", dok: "Dokument", billede: "Billede", design: "Design", liste: "Liste", svar: "Svar", hus: "Hus", ting: "Ting", model: "3D-model" };
export const CHARTS = { bar: "søjler", line: "linje", pie: "lagkage", table: "tabel" };
export const emptyBoard = () => ({ panels: [], active: "", focus: "", hand: false, n: 0 });
export const norm = (s) => String(s || "").toLowerCase().replace(/[’'`´]/g, "").replace(/pdf[- ](?=(?:en|er|erne|fil\p{L}*)(?!\p{L}))/gu, "pdf").replace(/\b3 ?-? ?d(?!\p{L})/gu, "3d").replace(/[!?;"“”]+/g, " ").replace(/[.,:](?=\s|$)/g, (m) => (m === "." ? " " : m)).replace(/\s+/g, " ").trim()
  .replace(/^(?:hey |hej |ok |okay )?(?:jarvis[, ]+)?(?:kan du |vil du |gider du |prøv at |jeg vil gerne have,? (?:at du )?|jeg skal bruge |så )?(?:lige |også )?/, "").replace(/ (?:tak|for mig|lige)$/, "");
/** Er det et spørgsmål, der skal besvares på bordet? Ren funktion. */
export const isQuestion = (text) => /^(?:hvad|hvem|hvor|hvorfor|hvordan|hvornår|hvilke[nt]?|forklar|fortæl|beregn|udregn|find ud af|er der|er det|kan man|må man|findes der)(?!\p{L})/u.test(norm(text));
/** Paneler, hvor "den" og "det" er noget inde i panelet – ikke panelet selv. */
const OWN = new Set(["tegning", "hus", "ting", "design", "model"]);
/** Farver, der kan siges om et dokument → palette. */
const LOOKS = { blå: "hav", blåt: "hav", rød: "jul", rødt: "jul", julet: "jul", grøn: "natur", grønt: "natur", orange: "koral", lyserød: "koral", pink: "koral", sort: "minimal", enkel: "minimal", enkelt: "minimal", minimal: "minimal", lilla: "lilla" };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

// ---------- Hvilket panel mener han? ----------
const NOUN = {
  model: "3d ?-?model(?:len)?|model(?:len)?|3d ?-?figur(?:en)?|figur(?:en)?|3d ?-?print(?:et)?",
  tegning: "3d ?-?tegning(?:en)?|3d ?-?model(?:len)?|tegning(?:en|er|erne)?|lærred(?:et)?|skitse(?:n)?|model(?:len)?|filmen",
  graf: "(?:søjle|linje|lagkage|cirkel|kurve)?(?:graf(?:en|er|erne)?|diagram(?:met|mer)?)|kurve(?:n)?|tabel(?:len)?|tallene|lagkage(?:n)?|søjlerne",
  dok: "pdf(?:en|er|erne|fil|filen)?|dokument(?:et|er|erne)?|rapport(?:en)?|brev(?:et)?|papir(?:et)?|side(?:n)?|teksten",
  billede: "billede(?:t|r|rne)?|foto(?:et|s)?|fotografi(?:et)?",
  design: "design(?:et|s)?|flyer(?:en|s)?|plakat(?:en|er)?|opslag(?:et)?|invitation(?:en|er)?|visitkort(?:et)?|præsentation(?:en)?|slides(?:ene)?|menukort(?:et)?|logo(?:et)?|kort(?:et)?",
  liste: "liste(?:n|r)?|opgave(?:rne|listen|r)|regninge(?:rne|r)|faktura(?:erne|er)|kunde(?:rne|r|listen)|besøgene",
  svar: "svar(?:et)?|forklaring(?:en)?",
  hus: "hus(?:et)?|plantegning(?:en)?|grundplan(?:en)?|bolig(?:en)?|carport(?:en)?|garage(?:n)?|skur(?:et)?|anneks(?:et)?|hustegning(?:en)?",
  ting: "ting(?:en)?|møb(?:el|let)|arbejdstegning(?:en)?",
};
const ANY = Object.values(NOUN).join("|");
const ALLW = "det hele|alt sammen|alt|alle sammen|alle panelerne|alle panelerne|alle";
const PRON = /^(?:den her|det her|den|det|dem|denne|dette)$/;
/** Et ord eller en vending → panel-id'er. "grafen", "den", "det hele", "omsætningen" (titel), "tegningen og grafen". Ren funktion. */
export function resolvePanels(phrase, board, { not = "" } = {}) {
  const t = String(phrase || "").trim().replace(/^(?:den |det |min |mit |hele |lille |store )(?=\S+)/, (m) => (/^(?:den|det) $/.test(m) && /^(?:her|hele)/.test(phrase.slice(m.length)) ? m : ""));
  if (!t) return [];
  const list = board.panels.filter((p) => p.id !== not);
  if (new RegExp(`^(?:${ALLW})$`).test(t) || new RegExp(`^(?:${ALLW})$`).test(phrase)) return list.map((p) => p.id);
  if (PRON.test(t) || PRON.test(phrase)) { const a = board.active !== not && list.find((p) => p.id === board.active); const last = a || list.at(-1); return last ? [last.id] : []; }
  if (/ og |, /.test(t)) { const parts = t.split(/ og |, ?/).map((x) => resolvePanels(x.trim(), board, { not })); return parts.every((x) => x.length) ? [...new Set(parts.flat())] : []; }
  for (const [kind, rx] of Object.entries(NOUN)) if (new RegExp(`^(?:${rx})$`, "u").test(t)) {
    let same = list.filter((p) => p.kind === kind); if (!same.length && kind === "tegning") same = list.filter((p) => p.kind === "model"); if (!same.length) { if (kind === "model") continue; return []; }
    if (/(?:er|erne|mer)$/.test(t) && same.length > 1 && !/papir$/.test(t)) return same.map((p) => p.id);
    return [(same.find((p) => p.id === board.active) || same.at(-1)).id];
  }
  const stem = (x) => x.replace(/(?:erne|ene|en|et|n|t)$/, "");
  const hit = list.filter((p) => { const ti = norm(p.title); return ti && (ti === t || ti.split(" ").some((w) => w.length > 2 && (w === t || stem(w) === stem(t)))); });
  return hit.length ? [hit.at(-1).id] : [];
}

// ---------- Tal, der bliver sagt ----------
const UNIT = { "kr": "kr.", "kr.": "kr.", kroner: "kr.", "%": "%", procent: "%", timer: "timer", stk: "stk.", kilo: "kg", kg: "kg", grader: "°", point: "point", km: "km" };
const toNum = (s) => { const t = String(s).trim(); return Number(/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", ".")); };
/** "omsætning i januar 10, februar 20 og marts 15 kr." → { title, unit, items } – eller null ved færre end 2 tal med navn. Ren funktion. */
export function parseData(text) {
  let t = String(text || "").toLowerCase().replace(/\s+/g, " ").trim(), title = "";
  const colon = /^([^:\d]{2,60}):\s*(.+)$/.exec(t); if (colon) { title = colon[1].trim(); t = colon[2]; }
  t = t.replace(/(\d|kr\.?|kroner|%|procent|timer|tusinde?|mio\.?|millioner)\s+og\s+/g, "$1, ");   // "… 150 og 2025 210"
  const items = []; let unit = "";
  const rx = /(?:(?<y>(?:19|20)\d{2})|(?<l>\p{L}[\p{L}\d&/-]*(?: \p{L}[\p{L}&/-]*){0,5}?))\s*(?::|=|,)?\s*(?:er |var |på |med |havde |har |fik |giver )?(?<v>-?\d{1,3}(?:\.\d{3})+(?:,\d+)?|-?\d+(?:[.,]\d+)?)\s*(?<k>tusinde?|t\.kr|mio\.?|millioner|mia\.?)?\s*(?<u>kr\.?|kroner|%|procent|timer|stk|kilo|kg|grader|point|km)?(?![\p{L}\d])/gu;
  for (const m of t.matchAll(rx)) {
    let v = toNum(m.groups.v); if (!Number.isFinite(v)) continue;
    const k = m.groups.k || ""; if (/^t/.test(k)) v *= 1000; if (/^mio|^mill/.test(k)) v *= 1e6; if (/^mia/.test(k)) v *= 1e9;
    if (m.groups.u) unit = UNIT[m.groups.u] || unit;
    let label = (m.groups.y || m.groups.l || "").replace(/^(?:og|så|i|for|med|samt|af|over|på) /, "").replace(/^(?:og|så|i|for|med|samt) /, "").replace(/ (?:på|er|var|med|til|i)$/, "").trim(); if (!label || /^(?:og|med|til|på|i)$/.test(label)) continue;
    items.push({ label, value: v });
  }
  if (items.length < 2) return null;
  // "omsætningen i januar" + "februar" → titel "omsætningen", navn "januar"
  if (!title && items[0].label.includes(" ") && items.slice(1).every((x) => !x.label.includes(" "))) { const w = items[0].label.split(" "); items[0].label = w.pop(); title = w.join(" ").replace(/ (?:i|for|på|med|over|af|til)$/, ""); }
  return { title: cap(title.replace(/^(?:over|af|med|for|som viser) /, "")), unit, items: items.slice(0, 40).map((x) => ({ label: cap(x.label), value: x.value })) };
}
/** En sikker graf. Ren funktion. */
export function cleanChart(c) {
  const items = (Array.isArray(c?.items) ? c.items : []).map((x) => (Array.isArray(x) ? { label: x[0], value: x[1] } : x)).map((x) => ({ label: String(x?.label ?? "").trim().slice(0, 40), value: typeof x?.value === "number" ? x.value : toNum(x?.value) })).filter((x) => x.label && Number.isFinite(x.value)).slice(0, 40);
  return { type: CHARTS[c?.type] ? c.type : "bar", title: String(c?.title || "").slice(0, 80), unit: String(c?.unit || "").slice(0, 10), items, from: ["ai", "app"].includes(c?.from) ? c.from : "" };
}
const chartType = (t) => (/lagkage|cirkel/.test(t) ? "pie" : /linje|kurve|udvikling/.test(t) ? "line" : /tabel|regneark|skema/.test(t) ? "table" : /søjle/.test(t) ? "bar" : "");
/** Ret grafen med ord: "tilføj april 30", "sæt marts til 25", "fjern marts", "kald den omsætning". Ren funktion → ny graf eller null. */
export function editChart(chart, text) {
  const t = norm(text); let m;
  const find = (w) => chart.items.findIndex((x) => x.label.toLowerCase() === w.trim());
  if ((m = /^(?:kald (?:den|det|grafen)|overskriften skal være|titlen skal være) (.+)$/.exec(t))) return { ...chart, title: cap(m[1]) };
  if ((m = /^(?:fjern|slet) (.+)$/.exec(t)) && find(m[1]) >= 0) return { ...chart, items: chart.items.filter((_, i) => i !== find(m[1])) };
  if ((m = /^(?:sæt |ret |lav |ændr )?(.+?) (?:til|skal være|er) (-?[\d.,]+)(?: ?(?:kr|kroner|%|procent))?$/.exec(t)) && find(m[1]) >= 0) { const i = find(m[1]); return { ...chart, items: chart.items.map((x, j) => (j === i ? { ...x, value: toNum(m[2]) } : x)) }; }
  if ((m = /^(?:tilføj|læg til|og|plus|sæt) (.+)$/.exec(t))) {
    const d = parseData(m[1] + ", x 0"); const add = d?.items.filter((x) => x.label !== "X"); if (!add?.length) return null;
    const items = [...chart.items]; for (const a of add) { const i = items.findIndex((x) => x.label.toLowerCase() === a.label.toLowerCase()); if (i >= 0) items[i] = a; else items.push(a); } return { ...chart, items };
  }
  if (/^(?:sortér|sorter)/.test(t)) return { ...chart, items: [...chart.items].sort((a, b) => b.value - a.value) };
  return null;
}
/** Grafen som en tegning med klodser – så den kan ses i 3D, stå i et landskab og sættes i bevægelse. Ren funktion. */
export function chartScene(chart) {
  const sc = emptyScene(chart.title || "Graf"), n = Math.max(1, chart.items.length), max = Math.max(...chart.items.map((x) => Math.abs(x.value)), 1e-9), step = 860 / n, w = Math.min(120, step * 0.62), base = 590;
  chart.items.forEach((it, i) => {
    const h = Math.max(6, (Math.abs(it.value) / max) * 440), x = 70 + step * i + (step - w) / 2, name = `søjle${i + 1}`;
    sc.objects[name] = { x, y: base - h, w, h, rot: 0, flip: false };
    sc.shapes.push({ id: `s${i + 1}`, kind: "rect", group: name, x: 0, y: 0, w: 100, h: 100, r: 0, fill: COLORS[i % COLORS.length], stroke: "none", width: 0, depth: Math.min(90, w), z: 0, label: it.label });
    const fs = Math.max(16, Math.min(30, step * 0.26));
    sc.shapes.push({ id: `t${i + 1}`, kind: "text", text: it.label.slice(0, 14), x: x + w / 2, y: base + fs + 14, size: fs, fill: "#e3f2fd", stroke: "none", width: 0, depth: 8, z: 0, label: "" }, { id: `v${i + 1}`, kind: "text", text: fmtNum(it.value, chart.unit), x: x + w / 2, y: base - h - 14, size: fs, fill: "#ffffff", stroke: "none", width: 0, depth: 8, z: 0, label: "" });
  });
  return sc;
}
export const COLORS = ["#4fc3f7", "#7e8cff", "#26d0a8", "#ffb74d", "#f06292", "#ba68c8", "#aed581", "#ff8a65"];
export const fmtNum = (v, unit = "") => `${Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("da-DK") : String(+v.toFixed(2)).replace(".", ",")}${unit ? (unit === "%" || unit === "°" ? "" : " ") + unit : ""}`;

// ---------- Det René siger → handlinger ----------
const NEW = "(?:lav|lave|åbn|åbne|start|opret|giv|vis|træk|hent|find|byg|skriv|tegn|frem med|kom med|få)(?: mig)?";
const ART = "(?:en |et |min |mit )?(?:ny |nyt |tom |tomt |hel |helt )?";
const insertRx = new RegExp(`^(?:tag (.+?) og )?(?:sæt|sætte|put|putte|læg|lægge|flyt|flytte|indsæt|smid|kom|træk|før|kopiér|kopier)(?: (.+?))?(?: (?:ind|over|ned|op|med|hen))* (?:i|på|til|under|ovre i|nede i|inde i|oven i) ((?:den |det |min |mit )?(?:${ANY}|den|det))(?: (?:ind|over))?$`, "u");
/**
 * Én sætning → [handling] – eller null (så må AI'en planlægge). Handlinger:
 * { op:"new", kind, title?, say?, mode?, chart?, about?, query?, pass? } · { op:"insert", from:[id|"$ny"], to:id|"$dok" } · { op:"close", ids } · { op:"focus", id } · { op:"mode", id, mode }
 * { op:"size", id, k } · { op:"move", id, dir } · { op:"arrange" } · { op:"export", id, as } · { op:"undo" } · { op:"chart", id, chart } · { op:"pass", id, text }
 * Ren funktion.
 */
export function boardIntent(text, board) {
  const t = norm(text), P = (w, o) => resolvePanels(w, board, o), act = board.panels.find((p) => p.id === board.active); let m;
  if (!t) return null;
  if (/^(?:glem|slet) (?:alt )?(?:det,? )?(?:du har lært|mine rettelser|hvad du har lært)$/.test(t)) return [{ op: "glem" }];
  if (/^(?:fortryd|fortryd det|nej fortryd|tag det tilbage)$/.test(t)) return [{ op: "undo" }];
  if (/^(?:ryd op|stil (?:dem|det hele|panelerne) (?:pænt )?op|arrangér|arranger|stil det (?:hele )?pænt|orden)$/.test(t)) return [{ op: "arrange" }];
  if (/^(?:luk alt|luk det hele|ryd bordet|tomt bord|fjern alt|fjern det hele|start forfra|ryd det hele)$/.test(t)) return [{ op: "close", ids: board.panels.map((p) => p.id) }];
  if (/^(?:vis det hele|vis alt|vis alle|tilbage|zoom ud|hele bordet)$/.test(t)) return [{ op: "focus", id: "" }];
  // saml i et dokument: "lav en pdf af grafen og tegningen", "saml det hele i en pdf", "gem det hele som pdf"
  if ((m = new RegExp(`^(?:${NEW}|saml|gem) ${ART}(?:pdf|pdffil|dokument|rapport)(?: ud)? (?:af|med|ud af) (.+)$`, "u").exec(t)) || (m = new RegExp(`^(?:saml|gem|put|sæt|læg) (.+?) (?:sammen )?(?:i|som|ind i|over i) (?:en|et) (?:ny |nyt )?(?:samlet )?(?:pdf|pdffil|dokument|rapport)$`, "u").exec(t))) {
    const ids = P(m[1]).filter((id) => board.panels.find((p) => p.id === id).kind !== "dok");
    if (ids.length) return [{ op: "new", kind: "dok", title: ids.length === 1 ? board.panels.find((p) => p.id === ids[0]).title : "Samlet" }, { op: "insert", from: ids, to: "$ny" }, ...(/^gem /.test(t) ? [{ op: "export", id: "$ny", as: "pdf" }] : [])];
  }
  // sæt ind i hinanden
  if ((m = insertRx.exec(t))) {
    const to = P(m[3]), src = m[1] && (!m[2] || PRON.test(m[2])) ? m[1] : m[2] || "den", isDok = new RegExp(`^(?:den |det |min |mit )?(?:${NOUN.dok})$`, "u").test(m[3]);
    const target = to[0] || "", from = P(src, { not: target });
    if (from.length && target) return [{ op: "insert", from, to: target }];
    if (from.length && isDok) return [{ op: "new", kind: "dok", title: "Dokument" }, { op: "insert", from, to: "$ny" }];
  }
  // "lav den om til en pdf / et dokument" → et dokument med det, der ligger fremme
  if ((m = /^(?:lav|gør|skift|omdan|forvandl|konvertér|konverter)(?: (.+?))?(?: om)? til (?:en |et )?(?:ny |nyt )?(?:pdf(?:fil)?|dokument|word-?dokument|rapport)$/.exec(t))) { const id = P(m[1] || "den")[0], p = board.panels.find((x) => x.id === id); if (p && p.kind !== "dok") return [{ op: "new", kind: "dok", title: p.title }, { op: "insert", from: [id], to: "$ny" }]; }
  // skift form
  if ((m = /^(?:lav|gør|vis(?: mig)?|skift|omdan|forvandl)(?: (.+?))?(?: om)?(?: til| i| som) (?:en |et )?(3d|3d-?tegning|3d-?model|2d|film|video|tegning|søjler|søjlegraf|søjlediagram|linje|linjegraf|kurve|lagkage|lagkagediagram|cirkeldiagram|tabel|graf)$/u.exec(t))) {
    const w = m[1] || "den", ids = P(w); const p = board.panels.find((x) => x.id === ids[0]);
    if (p) {
      const v = m[2], ct = chartType(v);
      if (p.kind === "graf") { if (/^3d/.test(v)) return [{ op: "mode", id: p.id, mode: "3d" }]; if (ct || v === "graf" || v === "2d") return [{ op: "chart", id: p.id, chart: { ...p.chart, type: ct || (p.chart.type === "table" ? "bar" : p.chart.type) } }, { op: "mode", id: p.id, mode: "2d" }]; }
      if (p.kind === "hus" || p.kind === "ting") { if (/^3d/.test(v)) return [{ op: "mode", id: p.id, mode: "3d" }]; if (/2d|tegning/.test(v)) return [{ op: "mode", id: p.id, mode: "2d" }]; }
      if (p.kind === "tegning") { if (/^3d/.test(v)) return [solid(p) ? { op: "form", id: p.id } : { op: "mode", id: p.id, mode: "3d" }]; if (/film|video/.test(v)) return [{ op: "mode", id: p.id, mode: "video" }]; if (/2d|tegning/.test(v)) return [{ op: "mode", id: p.id, mode: "2d" }]; }
    }
  }
  // "lav den om til …", "vis den som …", "en plakat ud af den", "i 3D": alt kan blive til alt
  const om = omdan(t, board, (w) => P(w)); if (om) return om;
  // en rigtig 3D-model: "lav en 3D-model af en raket", "en telefonholder, jeg kan printe"
  const wf = wantsForm(text); if (wf) return [{ op: "new", kind: "model", title: cap((wf.name ? wf.head : wf.what.replace(/^(?:en|et) /, "")) || "3D-model").slice(0, 50), said: wf.said }];
  const pr = printAsk(text); if (pr) { const q = (act && ["model", "ting", "hus", "tegning"].includes(act.kind) && act) || board.panels.filter((p) => p.kind === "model").at(-1) || board.panels.filter((p) => ["ting", "hus"].includes(p.kind)).at(-1); if (q) return q.kind === "tegning" ? [{ op: "form", id: q.id }, { op: "export", id: "$ny", as: pr }] : [{ op: "export", id: q.id, as: q.kind === "model" ? pr : q.kind === "hus" ? "print" : "stl" }]; }
  // rigtige mål: "tegn et hus på 120 m2 med tre værelser", "en reol på 80 gange 30 gange 200"
  const mk = maalKind(text); if (mk) return [{ op: "new", kind: mk === "ting" ? "ting" : "hus", title: mk === "ting" ? "Ting" : "Hus", said: String(text).trim(), mode: /3d|model/.test(t) || mk === "ting" ? "3d" : "2d" }];
  if ((m = /^(?:vis|hent|træk|åbn|find|få)(?: mig)? (?:mit |min |det |den )?(hus(?:et)?|plantegning(?:en)?|hustegning(?:en)?|tegning(?:en)? af (?:mit hus|huset))(?: (?:frem|op|i (?:2d|3d)|som (?:hologram|3d)|på bordet))*$/.exec(t)) && !board.panels.some((p) => p.kind === "hus")) return [{ op: "new", kind: "hus", title: "Hus", mine: true, mode: /3d|holo/.test(t) ? "3d" : "2d" }, ...(/holo/.test(t) ? [{ op: "holo", id: "$ny" }] : [])];
  { // huset: facade, hologram, tag af og på
    const h = act?.kind === "hus" ? act : board.panels.filter((p) => p.kind === "hus").at(-1);
    if (h) {
      if (/hologram/.test(t)) return [{ op: "holo", id: h.id }];
      if ((m = /^(?:vis|se|tegn|hvordan ser)(?: mig)? (?:facaden|facaderne|huset udefra|huset forfra)(?:.*(nord|syd|øst|vest))?/.exec(t))) return [{ op: "mode", id: h.id, mode: "facade", side: m[1] || "syd" }];
      if ((m = /^(?:vis|se)(?: mig)? (?:den |facaden |huset )?(?:fra|mod) (nord|syd|øst|vest)(?:siden)?$/.exec(t))) return [{ op: "mode", id: h.id, mode: "facade", side: m[1] }];
      if (/^(?:vis|se)(?: mig)? (?:planen|plantegningen|grundplanen|huset (?:oppefra|ovenfra))$/.test(t)) return [{ op: "mode", id: h.id, mode: "2d" }];
      if (/(?:uden tag|taget? af|løft taget|fjern taget|skjul taget|se ind i huset)/.test(t)) return [{ op: "mode", id: h.id, mode: "3d", tag: false }]; if (/(?:med tag|taget? på|vis taget)(?: igen)?$/.test(t)) return [{ op: "mode", id: h.id, mode: "3d", tag: true }];
    }
    const g = act?.kind === "ting" ? act : board.panels.filter((p) => p.kind === "ting").at(-1); if (g && /stykliste|skæreliste|materialeliste|hvilke (?:dele|plader|brædder)/.test(t)) return [{ op: "cut", id: g.id }];
    if ((act?.kind === "hus" || act?.kind === "ting") && /^(?:vis|lav|gør)(?: den| det| tingen| huset)?(?: om)?(?: til| i| som) (?:en |et )?(?:2d|3d|arbejdstegning|tegning)(?:-?tegning|-?model)?$/.test(t)) return [{ op: "mode", id: act.id, mode: /3d/.test(t) ? "3d" : "2d" }];
    if ((m = /^gem (?:.*)?(?:som )?(dxf|stl|step|autocad)(?:-?fil)?$/.exec(t))) { const p = [h, g].find((x) => x && x.id === act?.id) || h || g; if (p) return [{ op: "export", id: p.id, as: m[1] === "autocad" ? "dxf" : m[1] === "step" ? "step" : m[1] }]; }
  }
  if (/^3d$/.test(t) && act?.kind === "tegning" && solid(act)) return [{ op: "form", id: act.id }];
  if ((m = /^(3d|2d)$/.exec(t)) && act && !["dok", "model"].includes(act.kind)) return [{ op: "mode", id: act.id, mode: m[1] }];
  // gem / hent
  if ((m = new RegExp(`^(?:gem|gemme|download|del|eksportér|eksporter|hent)(?: ((?:den |det |min |mit )?(?:${ANY}|den|det)))?(?: som (?:en |et )?(pdf|pdffil|billede|png|film|video))?(?: ned)?$`, "u").exec(t))) {
    const ids = P(m[1] || "den"); if (ids[0]) return [{ op: "export", id: ids[0], as: /pdf/.test(m[2] || "") ? "pdf" : /film|video/.test(m[2] || "") ? "film" : m[2] ? "png" : "" }];
  }
  // luk
  if ((m = new RegExp(`^(?:luk|fjern|smid|slet|skub|væk med)(?: (.+?))?(?: (?:væk|ud|ned|igen))?$`, "u").exec(t))) {
    const w = (m[1] || "den").replace(/^panelet med /, ""), pron = PRON.test(w);
    if (!(pron && OWN.has(act?.kind) && !/^luk/.test(t))) { const ids = P(w); if (ids.length && (new RegExp(`^(?:den |det )?(?:${ANY}|${ALLW})$`, "u").test(w) || /^luk/.test(t))) return [{ op: "close", ids }]; }
  }
  // størrelse og sted: kun når et panel nævnes (ellers er "den" en ting i tegningen)
  const isPanel = (w) => w && (new RegExp(`^(?:den |det |min |mit )?(?:${ANY})$`, "u").test(w) || (PRON.test(w) && act && !OWN.has(act.kind)));
  if ((m = /^gør (.+?)(?: (lidt|meget|dobbelt så))? (større|mindre|stor|lille)$/.exec(t)) && isPanel(m[1])) { const id = P(m[1])[0]; const k = (m[2] === "lidt" ? 1.15 : m[2] ? 1.8 : 1.35); if (id) return [{ op: "size", id, k: /større|stor/.test(m[3]) ? k : 1 / k }]; }
  if ((m = /^(?:flyt|ryk|skub|træk) (.+?)(?: (?:helt|lidt))?(?: (?:til|mod|over til|hen til))? ?(venstre|højre|op|ned|midten)$/.exec(t)) && isPanel(m[1])) { const id = P(m[1])[0]; if (id) return [{ op: "move", id, dir: m[2] }]; }
  // en ny tegning, evt. i 3D
  if ((m = new RegExp(`^${NEW} ${ART}(3d ?-?(?:tegning|model)|tegning|lærred|skitse|tegnebræt)(?: frem)?(?: (?:af|med|på|over) (.+)| i 3d)?$`, "u").exec(t)) && /^(?:lav|lave|åbn|åbne|start|opret|giv|byg|tegn|få)|(?:en|et) /.test(t))
    return [{ op: "new", kind: "tegning", title: m[2] ? cap(m[2].replace(/^(?:en|et) /, "").replace(/ i 3d$/, "")) : "Tegning", mode: /^3d/.test(m[1]) || / i 3d$/.test(t) ? "3d" : "2d", ...(m[2] ? { pass: `tegn ${/^(?:en|et|to|tre|fire|nogle|\d)/.test(m[2]) ? "" : "en "}${m[2].replace(/ i 3d$/, "")}` } : {}) }];
  // flyer, plakat, invitation …
  if (wantsDesign(t) && !/^(?:åbn|start) /.test(t) && !/^tegn/.test(t) && !/kort over|(?:er|en|et|det) (?:kort|lille)$/.test(t)) return [{ op: "new", kind: "design", title: cap(t.replace(/^\S+ (?:mig )?(?:lige )?(?:en |et )?/, "")).slice(0, 60), said: String(text).trim() }];
  // graf
  if ((m = new RegExp(`^${NEW} ${ART}((?:søjle|linje|lagkage|cirkel|kurve)?(?:graf|diagram)|kurve|tabel|regneark|skema|lagkage)(?: frem)?(?:,? ?(?:over|af|med|for|på|som viser|der viser|:) ?(.+))?$`, "u").exec(t))) {
    const type = chartType(m[1]) || "bar", d = m[2] && parseData(m[2]);
    if (d) return [{ op: "new", kind: "graf", title: d.title || "Graf", chart: cleanChart({ ...d, type: type === "bar" && !/søjle/.test(m[1]) && d.items.length > 8 ? "line" : type }) }];
    return [{ op: "new", kind: "graf", title: cap((m[2] || "Graf").replace(/^(?:min|mit|mine|vores) /, "")), type, about: m[2] || "" }];
  }
  // billede
  if ((m = new RegExp(`^${NEW} ${ART}(?:billede|foto|fotografi)(?: frem)?(?: (?:af|med|på) (.+?))?(?: frem)?$`, "u").exec(t)) && m[1]) return [{ op: "new", kind: "billede", title: cap(m[1].replace(/^(?:en|et) /, "")), query: m[1] }];
  // dokument
  if ((m = new RegExp(`^${NEW} (?:(?:en|et|mig en|mig et|et nyt|en ny|ny|nyt) )(?:tom |tomt |lille |kort )?(pdf|pdffil|dokument|rapport|brev|side|note|artikel|tilbud|opsummering|guide|plan|tekst|notat|vejledning|blogindlæg|indlæg|referat|beskrivelse|historie|novelle|tale|ansøgning|kontrakt|aftale|manual|essay|stil|opgave)(?: frem)?(?: (?:om|over|til|der handler om|med titlen|med overskriften|på) (.+)| op)?$`, "u").exec(t))) {
    const plain = /^(?:pdf|pdffil|dokument|side)$/.test(m[1]);
    return [{ op: "new", kind: "dok", title: cap(m[2] || (plain ? "Dokument" : m[1])).slice(0, 70), ...(m[2] && !/med (?:titlen|overskriften)/.test(t) || (!m[2] && !plain) ? { about: `${plain ? "dokument" : m[1]}${m[2] ? " " + (/ til /.test(t) && !/ om /.test(t) ? "til " : "om ") + m[2] : ""}` } : {}) }];
  }
  // egne lister: "vis mine opgaver", "træk regningerne frem"
  if ((m = /^(?:vis|træk|hent|find|få|giv|læg|sæt|put|smid)(?: mig)? (?:alle )?(?:mine |de |min |vores )?(?:åbne |ubetalte |næste |kommende )?(opgaver(?:ne)?|opgaveliste(?:n)?|to ?do(?:-?liste)?|regninger(?:ne)?|fakturaer(?:ne)?|kunder(?:ne)?|kundeliste(?:n)?|besøg(?:ene)?|arbejdsplan(?:en)?)(?: (?:frem|op|på bordet))*$/.exec(t))) {
    const src = listOf(m[1]), had = board.panels.find((p) => p.kind === "liste" && p.src === src); return had ? [{ op: "focus", id: had.id }] : [{ op: "new", kind: "liste", title: LISTS[src], src }];
  }
  // farver på dokumentet: "gør pdf'en grøn", "dokumentet skal være lilla"
  if ((m = new RegExp(`^(?:gør |lav |farv )?((?:den |det |min |mit )?(?:${NOUN.dok}|den|det))(?: skal være| i)? ([a-zæøå]+)$`, "u").exec(t)) && LOOKS[m[2]]) { const p = board.panels.find((x) => x.id === P(m[1])[0]); if (p?.kind === "dok") return [{ op: "look", id: p.id, look: LOOKS[m[2]] }]; }
  // åbn stort til at rette med fingrene
  if ((m = new RegExp(`^(?:redigér|rediger|ret|åbn) ((?:den |det |min |mit )?(?:${ANY}|den|det)) (?:selv|i (?:lærredet|paint|design-?studiet|canva|tegning|cad))$`, "u").exec(t))) { const p = board.panels.find((x) => x.id === P(m[1])[0]); if (p && ["tegning", "design", "dok", "hus"].includes(p.kind)) return [{ op: "edit", id: p.id }]; }
  // frem med noget, der allerede ligger der
  if ((m = /^(?:vis|åbn|gå til|find|fokus på|fokusér på|zoom ind på|frem med|træk|hent|få|tag)(?: mig)? (.+?)(?: (?:frem|stort|op|i fuld skærm|fuld skærm|igen))?$/.exec(t))) { const ids = P(m[1]); if (ids.length === 1) return [{ op: "focus", id: ids[0] }]; if (ids.length > 1) return [{ op: "focus", id: "" }]; }
  if ((m = /^(.+?) (?:i fuld skærm|frem|stort)$/.exec(t))) { const ids = P(m[1]); if (ids.length === 1) return [{ op: "focus", id: ids[0] }]; }
  // ret grafens tal: den valgte graf, en graf der nævnes ("tilføj april 50 til grafen"), eller den eneste graf, når et dokument er valgt
  const named = new RegExp(`^(?:(?:i|på) (?<a>(?:den |min )?(?:${NOUN.graf})) )?(?<x>.+?)(?: (?:til|i|på|fra|ind i) (?<b>(?:den |min )?(?:${NOUN.graf})))?$`, "u").exec(t), who = named?.groups.a || named?.groups.b, charts = board.panels.filter((p) => p.kind === "graf");
  const g = who ? board.panels.find((p) => p.id === P(who)[0]) : act?.kind === "graf" ? act : OWN.has(act?.kind) ? null : charts.length === 1 ? charts[0] : null;
  if (g) { const c = editChart(g.chart, who ? named.groups.x : t); if (c) return [{ op: "chart", id: g.id, chart: cleanChart(c) }]; }
  return null;
}
/** Kan tegningen blive til en rigtig 3D-model? (Landskaber og bevægelser vises stadig som scene.) */
export const solid = (p) => p?.kind === "tegning" && p.scene?.shapes?.length > 0 && !p.scene.acts?.length && !p.scene.back && Object.keys(p.scene.objects || {}).length <= 5;
/** Flere ønsker i én sætning: "lav en graf med a 1 og b 2, og sæt den ind i pdf'en". Alt eller intet. → [[handling]] (ét led ad gangen) eller null. Ren funktion. */
export function splitWishes(text) {
  const t = String(text || "").trim(), out = [];
  const rx = /(?:[,.;]\s*|\s+)(?:og\s+(?:så\s+)?|så\s+|derefter\s+|bagefter\s+)?(?=(?:lav|åbn|vis|tegn|træk|sæt|put|læg|smid|flyt|gem|luk|gør|fjern|skriv|indsæt|saml|hent|giv|zoom|fokus)\s)/giu;
  let last = 0; for (const m of t.matchAll(rx)) { if (m.index <= last) continue; const joiner = /[,.;]|og|så|derefter|bagefter/i.test(m[0]); if (!joiner) continue; const before = t.slice(last, m.index).trim(); if (/^tag\s/i.test(before)) continue; out.push(before); last = m.index + m[0].length; }
  out.push(t.slice(last).trim()); return out.filter(Boolean);
}

// ---------- Bordet ændres ----------
/** Et nyt panel. Ren funktion. */
export function newPanel(board, o) {
  const id = `p${(board.n || 0) + 1}`;
  const p = { id, kind: o.kind, title: String(o.title || KINDS[o.kind]).slice(0, 80), mode: o.mode || "2d", x: 0, y: 0, w: 0.4, h: 0.5 };
  if (o.kind === "tegning") p.scene = o.scene || emptyScene();
  if (o.kind === "graf") p.chart = cleanChart(o.chart || { type: o.type, title: o.title, items: [] });
  if (o.kind === "dok") p.doc = cleanDoc(o.doc || { title: o.title });
  if (o.kind === "design") p.design = o.design || null;
  if (o.kind === "liste") p.src = LISTS[o.src] ? o.src : "opgaver";
  if (o.kind === "svar") p.md = String(o.md || "").slice(0, 8000);
  if (o.kind === "hus") { p.model = o.model || null; p.projId = o.projId || ""; p.mode = o.mode || "2d"; }
  if (o.kind === "ting") { p.spec = o.spec || null; p.mode = o.mode || "3d"; }
  if (o.kind === "model") { p.form = o.form || null; p.mode = "3d"; }
  if (o.kind === "billede") p.photo = o.photo || { query: o.query || o.title };
  return { board: arrange({ ...board, n: (board.n || 0) + 1, panels: [...board.panels, p].slice(-12), active: id, focus: "" }), id };
}
export function cleanDoc(d) {
  const str = (x, n) => String(x ?? "").slice(0, n);
  return { title: str(d?.title || "Dokument", 120), subtitle: str(d?.subtitle, 200), sections: (Array.isArray(d?.sections) ? d.sections : []).slice(0, 60).map((s) => (s?.ref ? { ref: str(s.ref, 12), title: str(s.title, 120) } : { ...(s?.title ? { title: str(s.title, 120) } : {}), ...(s?.md ? { md: str(s.md, 6000) } : {}), ...(Array.isArray(s?.items) && s.items.length ? { kind: "list", items: s.items.slice(0, 40).map((x) => str(typeof x === "string" ? x : x?.label ? `${x.label}: ${x.value ?? ""}` : "", 300)).filter(Boolean) } : {}), ...(s?.image?.url ? { image: { url: String(s.image.url), ratio: +s.image.ratio || 0.7, credit: str(s.image.credit, 120) } } : {}) })).filter((s) => s.ref || s.title || s.md || s.items || s.image) };
}
/** Sæt paneler ind i et andet: i et dokument som levende henvisninger, i en tegning som søjler/ting. Returnerer { board, ok }. Ren funktion. */
export function insert(board, from, to) {
  const target = board.panels.find((p) => p.id === to); if (!target) return { board, ok: [] };
  const src = from.map((id) => board.panels.find((p) => p.id === id)).filter((p) => p && p.id !== to), ok = []; let t2 = target;
  for (const s of src) {
    if (target.kind === "dok") {
      if (s.kind === "dok") { t2 = { ...t2, doc: cleanDoc({ ...t2.doc, sections: [...t2.doc.sections, { title: s.doc.title }, ...s.doc.sections] }) }; ok.push(s.id); continue; }
      const had = t2.doc.sections.some((x) => x.ref === s.id); if (!had) t2 = { ...t2, doc: { ...t2.doc, sections: [...t2.doc.sections, { ref: s.id, title: s.title }] } }; ok.push(s.id);
    } else if (target.kind === "tegning" && (s.kind === "graf" || s.kind === "tegning")) { t2 = { ...t2, scene: joinScene(t2.scene, s.kind === "graf" ? chartScene(s.chart) : s.scene, s.kind === "graf" ? "graf" : "") }; ok.push(s.id); }
  }
  return { board: { ...board, active: to, panels: board.panels.map((p) => (p.id === to ? t2 : p)) }, ok };
}
/** Læg en tegning ind i en anden: hver ting beholder sin form og får et ledigt navn; gjort mindre, hvis der er noget i forvejen. Ren funktion. */
export function joinScene(a, b) {
  const objects = { ...(a.objects || {}) }, shapes = [...a.shapes], ids = new Set(shapes.map((s) => s.id)), busy = shapes.length > 0, k = busy ? 0.55 : 1, dx = busy ? 440 : 0, dy = busy ? 700 * 0.9 - 700 * 0.9 * k : 0, names = {};
  const free = (n, has) => { let x = n, i = 1; while (has(x)) x = `${n}${++i}`; return x; };
  for (const [n, f] of Object.entries(b.objects || {})) { const nn = free(n.replace(/\d+$/, "") || n, (x) => objects[x]); names[n] = nn; objects[nn] = { ...f, x: f.x * k + dx, y: f.y * k + dy, w: f.w * k, h: f.h * k }; }
  for (const s of b.shapes) {
    const id = free(s.id, (x) => ids.has(x)); ids.add(id); const o = { ...s, id };
    if (s.group && names[s.group]) o.group = names[s.group];
    else { for (const q of ["x", "cx"]) if (o[q] != null) o[q] = o[q] * k + dx; for (const q of ["y", "cy"]) if (o[q] != null) o[q] = o[q] * k + dy; for (const q of ["w", "h", "r", "rx", "ry", "size", "width"]) if (o[q] != null) o[q] *= k; if (o.points) o.points = o.points.map(([x, y]) => [x * k + dx, y * k + dy]); }
    shapes.push(o);
  }
  return { ...a, objects, shapes: shapes.slice(0, 300), ...(a.title ? {} : { title: b.title }) };
}
/** Stil panelerne pænt op: 1 stort, 2 side om side, 3 = ét stort + to, 4+ i gitter. Med fokus: ét stort og resten i en stribe. Brøkdele af bordet (0–1). Ren funktion. */
export function arrange(board, force = false) {
  if (board.hand && !force && board.panels.length > 1) {   // René har selv flyttet rundt: kun det nye panel får en plads
    const old = board.panels.filter((p) => p.placed), w = 0.4, h = 0.5, over = (x, y) => old.reduce((a, p) => a + Math.max(0, Math.min(x + w, p.x + p.w) - Math.max(x, p.x)) * Math.max(0, Math.min(y + h, p.y + p.h) - Math.max(y, p.y)), 0);
    if (old.length === board.panels.length) return board;
    const spots = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6].flatMap((x) => [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((y) => ({ x, y, a: over(x, y) }))).sort((a, b) => a.a - b.a);
    if (spots[0].a < w * h * 0.25) return { ...board, panels: board.panels.map((p) => (p.placed ? p : { ...p, x: spots[0].x, y: spots[0].y, w, h, placed: true })) };   // ellers er der ikke plads: stil det hele op igen
  }
  const n = board.panels.length, R = [], put = (x, y, w, h) => R.push({ x, y, w, h });
  if (n === 1) put(0.12, 0.02, 0.76, 0.96);
  else if (n === 2) { put(0, 0.06, 0.495, 0.88); put(0.505, 0.06, 0.495, 0.88); }
  else if (n === 3) { put(0, 0, 0.6, 1); put(0.61, 0, 0.39, 0.49); put(0.61, 0.51, 0.39, 0.49); }
  else if (n) { const cols = n <= 4 ? 2 : n <= 9 ? 3 : 4, rows = Math.ceil(n / cols), g = 0.01; for (let i = 0; i < n; i++) put((i % cols) * (1 / cols) + (i % cols ? g / 2 : 0), Math.floor(i / cols) / rows + (i >= cols ? g / 2 : 0), 1 / cols - g / 2, 1 / rows - g / 2); }
  let order = board.panels.map((p) => p.id);
  if (n === 3) { const big = board.panels.find((p) => p.kind === "dok") || board.panels[0]; order = [big.id, ...order.filter((x) => x !== big.id)]; }
  return { ...board, hand: false, panels: board.panels.map((p) => ({ ...p, ...R[order.indexOf(p.id)], placed: true })) };
}
/** Luk paneler. Det, der er sat ind i et dokument, bliver i dokumentet som et fast billede (bake: id → { url, ratio }). Ren funktion. */
export function closePanels(board, ids, bake = {}) {
  const gone = new Set(ids);
  const panels = board.panels.filter((p) => !gone.has(p.id)).map((p) => (p.kind === "dok" ? { ...p, doc: { ...p.doc, sections: p.doc.sections.map((s) => (s.ref && gone.has(s.ref) ? { title: s.title, ...(bake[s.ref]?.url ? { image: bake[s.ref] } : bake[s.ref] || {}) } : s)) } } : p));
  return arrange({ ...board, panels, active: gone.has(board.active) ? panels.at(-1)?.id || "" : board.active, focus: gone.has(board.focus) ? "" : board.focus });
}
/** Hvilken slags panel beder sætningen om ("graf", "dok" …), hvis den hører til på bordet – ellers "". Ren funktion. */
export const boardKind = (text) => (wantsBoard(text, { voice: true }) ? boardIntent(splitWishes(text)[0], emptyBoard())?.[0]?.kind || "bord" : "");
/** Skal sætningen åbne bordet, uanset hvor i appen René er? Ren funktion. */
export function wantsBoard(text, { voice = false } = {}) {
  const t = norm(text);
  if (/^(?:åbn |vis |frem med |start |gå til |tilbage til |gå tilbage til )?(?:bordet|arbejdsbordet|jarvis-?bordet|iron ?man(?:-?tilstand)?)$/.test(t)) return true;
  if (wantsForm(text)) return !/kunde|faktura|byggesag/.test(t);
  const mk = maalKind(text); if (mk) return !/(?:^| )(?:kunde|faktura)/.test(t);
  if (/^(?:vis|hent|træk|åbn)(?: mig)? (?:mit |min )?(?:hus|huset|plantegningen|plantegning) (?:frem|på bordet|som hologram|i 3d)/.test(t)) return true;
  if (/plantegning|byggesag|facade|faktura|kunde|medarbejder|mail|kalender|matrikel/.test(t)) return false;
  const w = splitWishes(text), it = boardIntent(w[0], emptyBoard()); if (!it || it[0].op !== "new") return false;
  if (it[0].kind === "liste") return /(?:frem|op|på bordet)$/.test(norm(w[0]));
  if (it[0].kind === "design" || it[0].kind === "dok" && voice) return voice;
  if (it[0].kind === "graf") return true;
  if (it[0].kind === "billede") return /^(?:vis|træk|hent|find|frem med)/.test(t);
  if (it[0].kind === "tegning") return /3d|lærred|tegnebræt/.test(norm(w[0])) && !it[0].pass?.match(/huset|hus(?!e)/) || w.length > 1 && w.slice(1).some((x) => boardIntent(x, { ...emptyBoard(), n: 1, active: "p1", panels: [{ id: "p1", kind: "tegning", title: "x", scene: emptyScene() }] }));
  return /^(?:pdf|pdffil)$/.test((/(pdffil|pdf)(?!\p{L})/u.exec(norm(w[0])) || [])[1] || "") && (!it[0].about || w.length > 1);
}

// ---------- AI ----------
/** Bordet beskrevet for AI'en. Ren funktion. */
/** Nævner sætningen noget andet end en tegning? (dokument, graf, liste …) Så er den ikke til tegneren. Ren funktion. */
export const foreign = (text) => /(?<!\p{L})(?:dokument\p{L}*|pdf\p{L}*|word|brev\p{L}*|rapport\p{L}*|notat\p{L}*|artikel|artiklen|graf|grafen|grafer|diagram\p{L}*|tabel\p{L}*|regneark\p{L}*|excel|flyer\p{L}*|plakat\p{L}*|opslag\p{L}*|præsentation\p{L}*|invitation\p{L}*|visitkort\p{L}*|liste\p{L}*|opgave\p{L}*|regning\p{L}*|faktura\p{L}*|kunde\p{L}*|mail\p{L}*|kalender\p{L}*|foto\p{L}*|hjemmeside\p{L}*|omsætning\p{L}*|kvadratmeter|m2|plantegning\p{L}*|skriv en|skriv et|skriv om)(?!\p{L})/iu.test(String(text || ""));
/** Handler sætningen tydeligt om den tegning, der ligger fremme? Kun så går den direkte til tegneren. Ren funktion. */
export function aboutDrawing(text, scene) {
  const t = norm(text); if (!t || foreign(t)) return false; const has = (w) => new RegExp(`(?<!\\p{L})${w}[bdgklmnprst]?(?:en|et|n|t|r|er|erne|ene|ens|ets|s)?(?!\\p{L})`, "u").test(t);
  if (Object.keys(scene?.objects || {}).some((n) => n.length > 2 && has(n.toLowerCase().replace(/\d+$/, "")))) return true;
  if (/^(?:tegn|mal|farv|skitsér|skitser)(?!\p{L})/u.test(t)) return true;
  return /^(?:gør|lav|sæt|flyt|drej|vend|spejl|tilføj|fjern|slet|giv|put|læg|farv|den|det|dem|og|også|lidt|mere|større|mindre)(?!\p{L})/u.test(t) && (/(?<!\p{L})(?:den|det|dem|farve\p{L}*|rød\p{L}*|blå\p{L}*|grøn\p{L}*|gul\p{L}*|sort\p{L}*|hvid\p{L}*|større|mindre|himmel|himlen|sol\p{L}*|baggrund\p{L}*|streg\p{L}*|cirkel|firkant|trekant|øje|øjne|vindue\p{L}*|dør\p{L}*|hjul|vinge\p{L}*|flamme\p{L}*|stjerne\p{L}*|sky\p{L}*|træ\p{L}*|hus|venstre|højre)(?!\p{L})/u.test(t));
}
export function describeBoard(board) {
  if (!board.panels.length) return "Bordet er tomt.";
  return board.panels.map((p) => `${p.id}${p.id === board.active ? " (aktiv)" : ""} ${p.kind} "${p.title}"` + (p.kind === "graf" ? ` ${p.chart.type}: ${p.chart.items.map((x) => `${x.label} ${x.value}`).join(", ")} ${p.chart.unit}` : p.kind === "tegning" ? ` visning ${p.mode}, ting: ${Object.keys(p.scene.objects || {}).join(", ") || "ingen"}` : p.kind === "dok" ? ` afsnit: ${p.doc.sections.map((s, i) => `${i + 1}) ${s.ref ? `[${s.ref}] ` : ""}${s.title || (s.md || s.items?.join("; ") || "billede").slice(0, 60)}`).join(" · ") || "tomt"}` : p.kind === "hus" && p.model ? ` ${husFacts(p.model, p.title)}` : p.kind === "ting" && p.spec ? ` ${tingFacts(p.spec)}` : p.kind === "model" && p.form ? ` ${p.form.parts.length} dele: ${[...new Set(p.form.parts.map((x) => x.name).filter(Boolean))].slice(0, 25).join(", ")}` : p.kind === "svar" ? ` ${String(p.md).slice(0, 300)}` : p.kind === "liste" ? ` (${p.src})` : "")).join("\n").slice(0, 6000);
}
/** Planlæg: hvad skal ske på bordet? Bruges, når sætningen ikke forstås uden AI. Ren funktion. */
export function boardPrompt(board, said, before = [], alt = "") {
  const sys = `Du er Jarvis og styrer et stort bord med paneler, mens René taler dansk. Gør PRÆCIS det, han beder om – ikke mere.
Svar KUN med JSON: {"say":"meget kort svar på dansk (højst 12 ord)","do":[handlinger i rækkefølge]}
Handlinger:
{"op":"new","kind":"tegning","title":"…","mode":"2d|3d","pass":"tegn …"} – en tegning; "pass" er det, der skal tegnes, på dansk
{"op":"new","kind":"graf","title":"…","chart":{"type":"bar|line|pie|table","title":"…","unit":"kr.","items":[["Jan",10],["Feb",20]]}}
{"op":"new","kind":"dok","title":"…","doc":DOKUMENT} – et dokument, der kan gemmes som PDF
{"op":"new","kind":"design","title":"…","said":"hele ønsket på dansk"} – flyer, plakat, opslag, invitation, præsentation
{"op":"new","kind":"hus","title":"…","said":"et hus på 120 m2 med 3 værelser"} – hus, rum, carport, skur med rigtige mål; "said" er ønsket på dansk med mål
{"op":"new","kind":"ting","title":"…","said":"en reol på 80 x 30 x 200 cm"} – møbel eller ting, der skal bygges med rigtige mål
{"op":"new","kind":"model","title":"…","said":"en 3D-model af en drage, 10 cm høj"} – en rigtig 3D-model (figur eller brugsting), der kan ses fra alle sider og printes på en 3D-printer. Brug den, når han vil have noget i 3D
{"op":"new","kind":"liste","src":"opgaver|regninger|fakturaer|kunder|besøg"} – Renés egne data
{"op":"new","kind":"svar","title":"kort titel","md":"svaret på dansk, korte afsnit"} – når han spørger om noget
{"op":"new","kind":"billede","title":"…","query":"engelske søgeord til et gratis foto"}
{"op":"chart","id":"p1","chart":{hele grafen, rettet}} · {"op":"doc","id":"p2","doc":{hele dokumentet, rettet; behold {"ref":"p1"} for det, der er sat ind}}
{"op":"insert","from":["p1"],"to":"p2"} (id "$ny" = det panel, du lige har lavet) · {"op":"pass","id":"p1","text":"det, der skal ændres i tegningen, designet, huset eller tingen, på dansk"}
{"op":"mode","id":"p1","mode":"2d|3d|video"} · {"op":"focus","id":"p1"} · {"op":"close","ids":["p1"]} · {"op":"export","id":"p2","as":"pdf|png|film|3mf|stl"} (3mf/stl = fil til 3D-printeren)
DOKUMENT = {"title":"…","subtitle":"…","sections":[{"title":"overskrift","md":"brødtekst (afsnit adskilt af tom linje)"},{"title":"…","items":["punkt","punkt"]},{"ref":"p1","title":"billedtekst"}]}
{"op":"omdan","id":"p1","til":"tegning|model|dok|design|graf|film|holo|punkter|andet","hvad":"plakat"} – lav det, panel p1 viser, om til noget andet med det samme indhold ("andet": til en anden ting, fx "en hund")
{"op":"undo"} – tag det sidste tilbage
Sådan tænker du:
1. Hvad vil han HAVE? Et dokument, en tegning, en graf, en flyer, et hus, et svar …? Vælg den rigtige slags – også selv om noget helt andet ligger fremme.
2. Nyt eller ret? Beder han om noget af en ANDEN slags end det aktive panel, så lav et nyt panel ("new"). Tegn ALDRIG et billede af et dokument, en graf eller en liste inde i en tegning. Brug kun "pass", når han retter på det, panelet viser.
3. "i stedet" = han vil have det nye og ikke det gamle: lav det nye, og luk det gamle med "close".
4. "nej", "forkert", "ikke det" = det sidste var en misforståelse: brug "undo" først, og gør så det, han mente.
5. Et nyt dokument laves med "about" i stedet for "doc": {"op":"new","kind":"dok","title":"…","about":"hvad der skal stå"} – så skrives det bagefter. Har han ikke sagt, hvad det handler om, så udelad "about".
6. Er du i tvivl, så GØR det mest sandsynlige. Spørg aldrig om lov, og bed ham aldrig sige det på en anden måde – han kan altid sige "fortryd".
6b. Passer ønsket ikke til den slags, der ligger fremme, så skift selv form med "omdan" (en tegning, der skal måles, drejes eller printes, er en "model").
Talegenkendelsen hører ofte forkert og staver efter lyden ("Læv en graf" = lav en graf, "Tejn Reket" = tegn en raket). Gæt på det, der lyder sådan.
Regler: Skriv rigtig, færdig tekst på dansk – ingen pladsholdere. Kender du ikke tallene til en graf, så brug dit bedste skøn og skriv "(anslået)" i titlen.
Er det bare snak eller et spørgsmål, så svar kort i "say"; kræver svaret mere end én sætning, så læg det i et "svar"-panel.`;
  return [{ role: "system", content: sys }, { role: "user", content: `${describeBoard(board)}${before.length ? `\n\nLige før:\n${before.slice(-5).map((x) => `- René: "${x.said}"${x.did ? ` → ${x.did}` : ""}`).join("\n")}` : ""}\n\nRené siger: "${String(said || "").slice(0, 1500)}"${alt ? `\nEn anden talemodel hørte det som: "${String(alt).slice(0, 400)}". Brug den udgave – eller det, begge lyder som – der giver mest mening.` : ""}` }];
}
/** AI'ens plan gjort sikker. Ren funktion. */
export function cleanPlan(j, board) {
  const ids = new Set(board.panels.map((p) => p.id)), ok = (id) => ids.has(id) || id === "$ny", out = [];
  for (const a of Array.isArray(j?.do) ? j.do.slice(0, 12) : []) {
    if (a?.op === "undo") out.push({ op: "undo" });
    else if (a?.op === "omdan" && ok(a.id) && ["tegning", "model", "dok", "design", "graf", "film", "holo", "punkter", "andet"].includes(a.til)) out.push({ op: "omdan", id: a.id, til: a.til, hvad: String(a.hvad || "").slice(0, 200), said: String(a.said || a.hvad || "").slice(0, 400) });
    else if (a?.op === "new" && KINDS[a.kind]) out.push({ op: "new", kind: a.kind, title: String(a.title || "").slice(0, 80), mode: a.mode === "3d" ? "3d" : "2d", ...(typeof a.pass === "string" && a.kind === "tegning" ? { pass: a.pass.slice(0, 400) } : {}), ...(a.chart && a.kind === "graf" ? { chart: cleanChart({ ...a.chart, from: "ai" }) } : {}), ...(a.doc && a.kind === "dok" ? { doc: cleanDoc(a.doc) } : a.kind === "dok" && a.about ? { about: String(a.about).slice(0, 800) } : {}), ...(a.kind === "hus" || a.kind === "ting" || a.kind === "model" ? { said: String(a.said || a.title || "").slice(0, 400) } : {}), ...(a.kind === "design" ? { said: String(a.said || a.title || "").slice(0, 600) } : {}), ...(a.kind === "liste" ? { src: a.src } : {}), ...(a.kind === "svar" ? { md: String(a.md || "").slice(0, 8000) } : {}), ...(a.query ? { query: String(a.query).slice(0, 80), en: true } : {}) });
    else if (a?.op === "chart" && ids.has(a.id) && a.chart) out.push({ op: "chart", id: a.id, chart: cleanChart({ ...a.chart, from: "ai" }) });
    else if (a?.op === "look" && ok(a.id) && a.look) out.push({ op: "look", id: a.id, look: String(a.look) });
    else if (a?.op === "doc" && ok(a.id) && a.doc) out.push({ op: "doc", id: a.id, doc: cleanDoc(a.doc) });
    else if (a?.op === "insert" && ok(a.to)) { const from = (Array.isArray(a.from) ? a.from : [a.from]).filter(ok); if (from.length) out.push({ op: "insert", from, to: a.to }); }
    else if (a?.op === "pass" && ok(a.id) && a.text) out.push({ op: "pass", id: a.id, text: String(a.text).slice(0, 600) });
    else if (a?.op === "mode" && ok(a.id) && ["2d", "3d", "video"].includes(a.mode)) out.push({ op: "mode", id: a.id, mode: a.mode });
    else if (a?.op === "focus" && (a.id === "" || ok(a.id))) out.push({ op: "focus", id: a.id });
    else if (a?.op === "close") { const x = (a.ids || []).filter((i) => ids.has(i)); if (x.length) out.push({ op: "close", ids: x }); }
    else if (a?.op === "export" && ok(a.id)) out.push({ op: "export", id: a.id, as: ["pdf", "png", "film", "3mf", "stl"].includes(a.as) ? a.as : "" });
  }
  return { say: String(j?.say || "").slice(0, 300), do: out };
}
