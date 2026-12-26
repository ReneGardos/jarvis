// Andet end huse: badeværelse, værelse, køkken, lejlighed, butik, skur, garage, carport … tegnet direkte i de mål, brugeren siger.
// Indendørs rum får INDVENDIGE mål, skillevægge og intet tag. Små bygninger får UDVENDIGE mål, let væg og eget tag.
// Uden AI. Resultatet er en almindelig tegning (m.walls …), så alt i Tegning virker på den. m.meta.objekt = { type, navn, slags }.
import { applyBuild, layersOf, thicknessOf } from "./cad-build.js";
import { addOpening } from "./cad-edit.js";
import { addItem, CATALOG, itemBox } from "./cad-items.js";
import { frontSide, furnish, PLADS } from "./finishes.js";

const T = (n, m, x = {}) => ({ navn: n, maal: m, ...x });
/** maal = [bredde, dybde] i mm. inv = inventar i den rækkefølge, det får plads. doer/vindue = standardmål. */
export const INDE = {
  badevaerelse: T("Badeværelse", [2400, 2200], { ord: "badeværelser?|badeværelset|bad|baderum|vådrum", inv: ["bruser", "toilet", "haandvask", "haandklaede"], doer: 800, ud: true, vindue: [600, 600, 1400] }),
  toilet: T("Toilet", [1000, 1700], { ord: "gæstetoilet|toilet|wc|toiletrum", inv: ["toilet", "haandvask"], doer: 700, ud: true, vindue: null }),
  koekken: T("Køkken", [3600, 3000], { ord: "køkken", inv: ["koekken", "koeleskab", "hoejskab", "spisebord4"], vindue: [1200, 1000, 1100] }),
  alrum: T("Køkken-alrum", [6500, 4500], { ord: "køkken-?alrum|alrum", moebler: true, vindue: [1800, 1300, 800], vinduer: 2 }),
  sovevaerelse: T("Soveværelse", [3800, 3500], { ord: "soveværelse|sovekammer", inv: ["seng2", "natbord", "natbord", "garderobe"] }),
  boernevaerelse: T("Børneværelse", [3000, 3400], { ord: "børneværelse|teenageværelse|ungdomsværelse", inv: ["seng1", "skrivebord", "garderobe", "reol"] }),
  gaestevaerelse: T("Gæsteværelse", [3000, 3000], { ord: "gæsteværelse", inv: ["seng140", "natbord", "garderobe"] }),
  vaerelse: T("Værelse", [3000, 3500], { ord: "værelse|kammer", inv: ["seng1", "skrivebord", "garderobe"] }),
  stue: T("Stue", [5000, 4500], { ord: "opholdsstue|dagligstue|stue|tv-?stue", moebler: true, vindue: [1800, 1300, 800], vinduer: 2 }),
  spisestue: T("Spisestue", [4000, 3500], { ord: "spisestue", moebler: true }),
  kontor: T("Kontor", [3000, 3000], { ord: "hjemmekontor|kontor|arbejdsværelse", inv: ["skrivebord", "reol", "reol", "plante"] }),
  moedelokale: T("Mødelokale", [5000, 4000], { ord: "mødelokale|møderum|konferencerum", inv: ["skaenk", "plante"], midt: "spisebord8" }),
  bryggers: T("Bryggers", [2400, 2600], { ord: "bryggers|vaskerum|vaskekælder", inv: ["vask", "tumbler", "hoejskab", "teknik"], vindue: [900, 600, 1200] }),
  entre: T("Entré", [2200, 2400], { ord: "entré|entre|forstue|vindfang|gang", inv: ["garderobe"], vindue: null }),
  walkin: T("Walk-in", [2200, 2400], { ord: "walk-?in(?:-closet)?|garderoberum|omklædningsrum", inv: ["garderobe", "garderobe", "kommode"], vindue: null }),
  butik: T("Butik", [8000, 6000], { ord: "butik|forretning|butikslokale|showroom", inv: ["skaenk", "reol", "reol", "reol", "reol", "reol", "plante"], doer: 1000, vindue: [2400, 2000, 300], vinduer: 2 }),
  klinik: T("Klinik", [4500, 4000], { ord: "klinik|behandlingsrum|frisørsalon|salon", inv: ["skrivebord", "haandvask", "reol", "plante"] }),
  lager: T("Lager", [6000, 5000], { ord: "lager|lagerrum|depot|depotrum|pulterrum|arkiv|kælderrum|kælder", inv: ["reol", "reol", "reol", "reol", "reol"], vindue: null }),
  teknikrum: T("Teknikrum", [1800, 2000], { ord: "teknikrum|fyrrum", inv: ["teknik"], vindue: null }),
  traening: T("Træningsrum", [4500, 4000], { ord: "træningsrum|fitnessrum|motionsrum|hobbyrum|spillerum|biograf|hjemmebiograf|musikrum|øverum", inv: ["tvbord", "reol"] }),
  rum: T("Rum", [4000, 3500], { ord: "rum|lokale", inv: [] }),
};
export const UDE = {
  skur: T("Skur", [3000, 2500], { ord: "redskabsskur|haveskur|cykelskur|brændeskur|affaldsskur|skur|udhus", tag: ["mono", 8], hoejde: 2200, doer: 900, vindue: null, inv: ["reol"] }),
  garage: T("Garage", [4000, 6500], { ord: "dobbeltgarage|garage", tag: ["mono", 5], hoejde: 2500, port: true, vindue: [900, 600, 1500], inv: ["reol"] }),
  carport: T("Carport", [3500, 6000], { ord: "dobbeltcarport|carport|overdækning", tag: ["flat", 0], hoejde: 2400, aaben: true, vindue: null, inv: [] }),
  anneks: T("Anneks", [5000, 4000], { ord: "anneks|gæstehus|havehus|atelier|legehus|hytte", tag: ["gable", 25], hoejde: 2400, vindue: [1200, 1200, 900], vinduer: 2, inv: ["seng140", "skrivebord", "garderobe"] }),
  vaerksted: T("Værksted", [6000, 5000], { ord: "værksted|maskinhus|lade|stald", tag: ["gable", 20], hoejde: 2800, port: true, vindue: [1200, 900, 1200], vinduer: 2, inv: ["skrivebord", "reol", "reol"] }),
  hoensehus: T("Hønsehus", [2000, 2000], { ord: "hønsehus|hønsegård|hundehus|kaninhus", tag: ["mono", 12], hoejde: 1900, doer: 700, vindue: [500, 500, 1000], inv: [] }),
  drivhus: T("Drivhus", [2500, 3500], { ord: "drivhus|orangeri|væksthus", tag: ["gable", 30], hoejde: 2000, glas: true, inv: [] }),
  sauna: T("Sauna", [2400, 2400], { ord: "saunahytte|sauna", tag: ["mono", 5], hoejde: 2200, doer: 800, vindue: [600, 900, 900], inv: [] }),
  pavillon: T("Pavillon", [4000, 4000], { ord: "pavillon|udestue|shelter|udekøkken", tag: ["hip", 20], hoejde: 2300, vindue: [1800, 1300, 700], vinduer: 2, inv: [] }),
};
const ALLE = { ...INDE, ...UDE };
/** Til vælgeren "Hvad vil du tegne?" */
export const VALG = [["Rum", ["badevaerelse", "toilet", "koekken", "alrum", "sovevaerelse", "vaerelse", "boernevaerelse", "stue", "kontor", "bryggers", "walkin", "rum"]], ["Bolig og erhverv", ["lejlighed", "hus", "butik", "klinik", "moedelokale", "lager"]], ["Små bygninger", ["skur", "garage", "carport", "anneks", "vaerksted", "drivhus", "sauna", "pavillon"]]];
export const navnOf = (k) => ({ lejlighed: "Lejlighed", hus: "Hus" })[k] || ALLE[k]?.navn || k;
export const erInde = (m) => m?.meta?.objekt?.slags === "inde";
/** Faner, der ikke giver mening for et rum inde i en bygning (tag, facader, kloak …). */
export const skjulteFaner = (m) => (!erInde(m) ? [] : ["build", "snit", "facader", "tag", "kloak", "tilbyg", "saet", "ing", "analyse", ...(m.meta.objekt.type === "lejlighed" ? [] : ["forbedr"])]);

// ---------------- Ord ----------------
const norm = (t) => String(t || "").toLowerCase().replace(/[“”"!?]/g, " ").replace(/(\d),(\d)/g, "$1.$2").replace(/(\d)\s*[x×*]\s*(?=\d)/g, "$1 x ").replace(/\s+/g, " ").trim();
const ENH = { mm: 1, cm: 10, m: 1000, meter: 1000 }, TALORD = { en: 1, et: 1, "én": 1, ét: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6 };
const enhed = (v, u) => Math.round(v * (ENH[u] || (v < 30 ? 1000 : v < 1000 ? 10 : 1)));
/** Mål i en sætning: { b, d, m2, h } i mm. "2,4 x 3 m", "240 gange 310 cm", "3 m bred og 4 lang", "12 m²", "loftshøjde 2,5". */
export function maalI(text) {
  let t = norm(text); const o = {}; let q;
  if ((q = /(?:loftshøjde|vægh[øo]jde|højde|høj(?:t)?)(?: på| er| til)? (\d+(?:\.\d+)?) ?(mm|cm|meter|m)?(?!\p{L})/u.exec(t) || /(\d+(?:\.\d+)?) ?(mm|cm|meter|m)? (?:høj|i højden|til loftet)/.exec(t))) { o.h = enhed(+q[1], q[2]); t = t.replace(q[0], " "); }
  if ((q = /(\d+(?:\.\d+)?) ?(?:m2|m²|kvm|kvadratmeter)/.exec(t))) { o.m2 = +q[1]; t = t.replace(q[0], " "); }
  if ((q = /(\d+(?:\.\d+)?) ?(mm|cm|meter|m)? ?(?:x|gange|på|og|\/|ganget med) ?(\d+(?:\.\d+)?) ?(mm|cm|meter|m)?(?!\p{L})/u.exec(t))) { const u = q[4] || q[2], stor = Math.max(+q[1], +q[3]), f = u ? null : stor < 30 ? "m" : stor < 1000 ? "cm" : "mm"; o.b = enhed(+q[1], q[2] || u || f); o.d = enhed(+q[3], u || f); return o; }
  for (const x of t.matchAll(/(\d+(?:\.\d+)?) ?(mm|cm|meter|m)? (?:i )?(bredt?|bredden|dybt?|dybden|langt?|længden)/g)) o[/^bred/.test(x[3]) ? "b" : "d"] = enhed(+x[1], x[2]);
  for (const x of t.matchAll(/(bredde|bredt?|dybde|dybt?|længde|langt?)(?: på| er|:)? (\d+(?:\.\d+)?) ?(mm|cm|meter|m)?(?!\p{L})(?! (?:bred|dyb|lang))/gu)) o[/^bred/.test(x[1]) ? "b" : "d"] ??= enhed(+x[2], x[3]);
  return o;
}
const VERB = /^(?:(?:kan|vil|må) du (?:lige |ikke )?(?:godt )?|jeg (?:vil|skal|ønsker)(?: gerne)?(?: have)?(?: dig til at| at du)? ?|prøv at |så |nu |hey jarvis |jarvis |start med at )*(?:tegne?r?|lave?r?|designe?r?|bygge?r?|oprette?r?|skitsere?|skitsér|konstruere?|konstruér|starte?|have|nyt?|tegning(?:en)? af|plantegning(?:en)? af)?\s*/;
const EKSISTERENDE = /(?:^| )(?:i|til|på|ved|ud af|inde i) (?:huset|boligen|stuen|køkkenet|kælderen|tegningen|min|mit|mine|grunden|haven|loftet|gangen)|(?:^| )(?:mere|ekstra|mellem|ved siden|i stedet|om til|til huset|ovenpå)(?: |$)/;
/** Hvilket objekt beder sætningen om? → { type, slags, maal, t } eller null. Kun når tingen er det, der skal tegnes – ikke "lav et vindue i badeværelset". */
export function findObjekt(text) {
  const t = norm(text); if (!t || t.length > 400 || EKSISTERENDE.test(t) || /adresse|\d{4} \p{L}{3,}|(?:vej|gade|allé|stræde|vænget?) \d|byggesag|faktura|mail|billede|foto|logo|flyer|plakat|video|\bapp\b|hjemmeside/u.test(t)) return null;
  const v = VERB.exec(t)[0], rest = t.slice(v.length).replace(/^(?:mig |os )?(?:(?:en|et|mit|min|vores) )?(?:(?:l-formet|l formet|l-formede|vinkelformet|ny|nyt|lille|stor|stort|smal|smalt|flot|moderne|lækker|lækkert|simpel|simpelt|professionel|detaljeret|almindelig|almindeligt|komplet|plantegning(?: af| til| over)?|tegning(?: af| til| over)?|en|et|dobbelt) )*/, "");
  if (!v.trim() && !/\d/.test(t) && t.split(" ").length > 3) return null;
  let q;
  if ((q = /^(?:(\d|en|et|to|tre|fire|fem)[- ]?(?:værelses|rums) )?(?:lejlighed|bolig|ejerlejlighed|andelslejlighed|studiebolig|ungdomsbolig|hybel|penthouse)(?!\p{L})/u.exec(rest))) return { type: "lejlighed", slags: "inde", maal: maalI(t), t, vaer: q[1] ? TALORD[q[1]] || +q[1] : 0 };
  let bedst = null; for (const [k, x] of Object.entries(ALLE)) { const r = new RegExp(`^(?:${x.ord})(?!\\p{L})`, "u").exec(rest); if (r && (!bedst || r[0].length > bedst.n)) bedst = { k, n: r[0].length, ord: r[0] }; }
  if (!bedst && (q = /^(\p{L}+(?:rum|lokale|stue|værelse))(?!\p{L})/u.exec(rest)) && !/^(?:computer|himmel|verdens)/.test(q[1])) bedst = { k: "rum", ord: q[1], egen: true };
  if (!bedst) return null;
  return { type: bedst.k, slags: INDE[bedst.k] ? "inde" : "ude", maal: maalI(t), t, ord: bedst.ord, navn: bedst.egen || /skur|hus|sauna|lager|salon|biograf|rum$/.test(bedst.ord) ? bedst.ord[0].toUpperCase() + bedst.ord.slice(1) : ALLE[bedst.k].navn };
}
const SIDE = { nord: "n", syd: "s", øst: "e", vest: "w" };
const sidenEfter = (t, ord) => SIDE[new RegExp(`(?:${ord})\\p{L}*(?: \\p{L}+){0,2} (?:mod|i|på|til) (nord|syd|øst|vest)`, "u").exec(t)?.[1]] || "";
const INVORD = [[/badekar/, "badekar"], [/(?:to|dobbelt|2) ?(?:hånd)?vaske?|dobbeltvask/, "vaskeskab"], [/vaskemaskine/, "vask"], [/tørretumbler/, "tumbler"], [/dobbeltseng/, "seng2"], [/enkeltseng/, "seng1"], [/skrivebord|arbejdsbord/, "skrivebord"], [/reol|hylder/, "reol"], [/køkkenø/, "koekkenoe"], [/garderobe|klædeskab/, "garderobe"], [/spisebord/, "spisebord4"], [/hjørnesofa/, "hjoernesofa"], [/(?<!hjørne)sofa(?!bord)/, "sofa2"], [/lænestol/, "lænestol"], [/kommode/, "kommode"], [/plante/, "plante"], [/tv(?!-?stue)/, "tvbord"], [/håndklæde/, "haandklaede"], [/radiator/, "radiator"], [/køleskab/, "koeleskab"], [/trappe/, "trappe"]];

// ---------------- Inventar: find en god plads langs væggene ----------------
const over = (a, b, p = 0) => a.x0 < b.x1 + p && a.x1 > b.x0 - p && a.y0 < b.y1 + p && a.y1 > b.y0 - p;
const foran = (b, rot, dyb) => { const s = frontSide({ rot }); return s === "s" ? { ...b, y0: b.y0 - dyb, y1: b.y0 } : s === "n" ? { ...b, y0: b.y1, y1: b.y1 + dyb } : s === "e" ? { ...b, x0: b.x1, x1: b.x1 + dyb } : { ...b, x0: b.x0 - dyb, x1: b.x0 }; };
/** Åbningerne set inde fra rummet: { side, a, b, type, sill }. R = rummets indvendige firkant. */
function huller(m, R) { const out = []; for (const w of m.walls) { const v = Math.abs(w.x1 - w.x2) < 5, c = v ? w.x1 : w.y1, mid = v ? (R.x0 + R.x1) / 2 : (R.y0 + R.y1) / 2, side = v ? (c > mid ? "e" : "w") : c > mid ? "n" : "s", dir = Math.sign(v ? w.y2 - w.y1 : w.x2 - w.x1), s0 = v ? w.y1 : w.x1; for (const o of w.openings || []) { const p = s0 + dir * o.pos; out.push({ side, a: p - o.width / 2, b: p + o.width / 2, type: o.type, sill: o.sill || 0, w: o.width }); } } return out; }
/** Sæt en ting op ad en væg, hvor der er fri plads foran den, døren kan åbne, og høje ting ikke dækker et vindue. null = ingen plads. */
export function stilOpAdVaeg(m, R, type, { w = CATALOG[type].w, nær = null } = {}) {
  const c = CATALOG[type], d = c.d, h = c.h, fri = Math.max(PLADS[type]?.foran || PLADS[type]?.sider || PLADS[type]?.alle || 0, 550) * (/^(seng|reol|plante|haandklaede|radiator)/.test(type) ? 0.7 : 1), H = huller(m, R), ting = (m.items || []).filter((t) => !/taeppe|pendel/.test(t.type)).map((t) => ({ t, b: itemBox(t) }));
  let best = null;
  for (const [side, rot] of [["n", 0], ["w", 90], ["e", 270], ["s", 180]]) {
    const v = side === "e" || side === "w", lo = v ? R.y0 : R.x0, hi = v ? R.y1 : R.x1; if (hi - lo < w + 10) continue;
    const n = Math.max(1, Math.ceil((hi - lo - w) / 50));
    for (let k = 0; k <= n; k++) {
      const a = lo + 5 + ((hi - lo - w - 10) * k) / n, mid = a + w / 2, g = 8;
      const x = v ? (side === "w" ? R.x0 + d / 2 + g : R.x1 - d / 2 - g) : mid, y = v ? mid : side === "n" ? R.y1 - d / 2 - g : R.y0 + d / 2 + g, b = itemBox({ x, y, w, d, rot });
      if (ting.some((q) => over(b, q.b, 15))) continue;
      const F = foran(b, rot, fri); if (F.x0 < R.x0 - 5 || F.x1 > R.x1 + 5 || F.y0 < R.y0 - 5 || F.y1 > R.y1 + 5 || ting.some((q) => over(F, q.b, -10)) || ting.some((q) => over(b, foran(q.b, q.t.rot, Math.max(PLADS[q.t.type]?.foran || 550, 550)), -10))) continue;
      if (H.some((o) => o.type === "door" && (() => { const D = Math.min(o.w, 1000) + 40, z = o.side === "s" ? { x0: o.a, x1: o.b, y0: R.y0, y1: R.y0 + D } : o.side === "n" ? { x0: o.a, x1: o.b, y0: R.y1 - D, y1: R.y1 } : o.side === "w" ? { x0: R.x0, x1: R.x0 + D, y0: o.a, y1: o.b } : { x0: R.x1 - D, x1: R.x1, y0: o.a, y1: o.b }; return over(b, z, 0); })())) continue;
      // håndvasken skal have plads til et spejl, og brusenichen er høj – de står ikke foran et vindue
      const top = /^(haandvask|vaskeskab|bruser)$/.test(type) ? 2000 : h;
      if (H.some((o) => o.type !== "door" && o.side === side && top > o.sill + 20 && a < o.b && a + w > o.a)) continue;
      const hj = Math.min(a - lo, hi - a - w), doer = H.find((o) => o.type === "door");
      let s = 0; if (/bruser|badekar|garderobe|koeleskab|hoejskab|reol|seng1|teknik|vask|tumbler|plante/.test(type)) s -= Math.min(hj, 1500) * 0.6; else if (/seng|tvbord|skaenk|haandvask|vaskeskab/.test(type)) s -= Math.abs(mid - (lo + hi) / 2) * 0.15;
      if (/natbord/.test(type)) { const S = ting.find((q) => /^seng/.test(q.t.type)); if (!S || S.t.rot !== rot) continue; s -= (v ? Math.max(S.b.y0 - b.y1, b.y0 - S.b.y1) : Math.max(S.b.x0 - b.x1, b.x0 - S.b.x1)) * 3; }
      if (/skrivebord/.test(type) && H.some((o) => o.type !== "door" && o.side === side)) s += 400;
      if (/bruser|toilet|seng/.test(type) && doer && doer.side === side) s -= 500;
      if (nær) s -= Math.hypot(x - nær.x, y - nær.y) * 0.25;
      if (!best || s > best.s + 1e-6) best = { s, x, y, rot };
    }
  }
  return best && addItem(m, type, [Math.round(best.x), Math.round(best.y)], { rot: best.rot, w });
}

// ---------------- Byg ----------------
const dk = (v, n = 2) => (v / 1000).toLocaleString("da-DK", { maximumFractionDigits: n });
const klem = (v, a, b) => Math.max(a, Math.min(b, v));
/** Fire vægge på midterlinjen: syd, øst, nord, vest (mod uret). */
const firkant = (W, D, t) => [[0, 0, W, 0], [W, 0, W, D], [W, D, 0, D], [0, D, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, type: "ext", thickness: t, openings: [] }));
const VI = { s: 0, e: 1, n: 2, w: 3 };
function saet(m, side, type, size, ved = "midt") { // ved: midt | start | brøk
  const i = VI[side], w = m.walls[i], L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), t = w.thickness, b = Math.min(size.width, L - t - 160); if (b < 350) return m;
  const pos = ved === "midt" ? L / 2 : ved === "start" ? t / 2 + b / 2 + 60 : L * ved;
  try { return addOpening(m, i, klem(pos, t / 2 + b / 2 + 60, L - t / 2 - b / 2 - 60), type, { ...size, width: Math.round(b) }); } catch { return m; }
}
/** Byg ét rum eller en lille bygning. valg = { type, b, d, m2, h, navn, t (sætningen), antal vinduer … }. Returnerer { m, tekst, antagelser }. */
export function bygObjekt({ type, slags = INDE[type] ? "inde" : "ude", maal = {}, t = "", navn }) {
  const S = ALLE[type]; if (!S) throw new Error("Det kan jeg ikke tegne endnu."); navn = navn || S.navn; const antag = [];
  let { b, d, m2, h } = maal, [sb, sd] = S.maal; if (/^dobbelt/.test(t.split(" ").find((o) => /^dobbelt(?:garage|carport)/.test(o)) || "") && type !== "drivhus") sb = 6500;
  if (m2 && !b && !d) { const f = Math.sqrt((m2 * 1e6) / (sb * sd)); b = Math.round((sb * f) / 50) * 50; d = Math.round((m2 * 1e6) / b); } else if (m2 && b && !d) d = Math.round((m2 * 1e6) / b); else if (m2 && d && !b) b = Math.round((m2 * 1e6) / d);
  if (!b && !d) antag.push("Størrelsen er ikke nævnt – jeg har valgt almindelige mål"); else if (!b || !d) antag.push(`${b ? "Dybden" : "Bredden"} er ikke nævnt – jeg har valgt et almindeligt mål`);
  b = klem(b || sb, 700, 40000); d = klem(d || sd, 700, 40000); h = klem(h || S.hoejde || 2500, 1600, 8000);
  const inde = slags === "inde", ext = inde ? "skille" : type === "anneks" ? "traeskelet" : "skurvaeg", build = { ext, int: "let", roof: "fladt", floor: "terraen", ins: {} }, tyk = thicknessOf(layersOf(build, "ext"));
  const W = inde ? b + tyk : b - tyk, D = inde ? d + tyk : d - tyk;
  let m = { units: "mm", wallHeight: h, slab: true, walls: firkant(W, D, tyk), labels: [{ x: Math.round(W / 2), y: Math.round(D / 2), text: navn }], items: [], roof: inde ? { type: "flat", overhang: 0, ingen: true } : { type: S.tag[0], pitch: S.tag[1], overhang: type === "carport" ? 200 : 250 }, meta: { objekt: { type, navn, slags } } };
  if (!inde) { if (/fladt tag/.test(t)) m.roof = { type: "flat", overhang: 200 }; else if (/sadd?eltag|gavltag/.test(t)) m.roof = { type: "gable", pitch: 30, overhang: 300 }; else if (/ensidigt?|pulttag|skrånende tag/.test(t)) m.roof = { type: "mono", pitch: 8, overhang: 250 }; else if (/valmtag/.test(t)) m.roof = { type: "hip", pitch: 25, overhang: 300 }; const g = /(\d+) ?(?:°|grader)/.exec(t); if (g && m.roof.type !== "flat") m.roof.pitch = klem(+g[1], 2, 60); build.roof = m.roof.type === "flat" ? "fladt" : "koldtloft"; }
  m.design = { facade: inde ? "puds_hvid" : type === "garage" ? "puds_graa" : type === "drivhus" ? "zink" : "trae_natur", cover: m.roof.type === "flat" || m.roof.pitch < 15 ? "tagpap" : "beton", door: inde ? "massiv" : "glas" };
  m.build = build; m = applyBuild(m, build);
  const R = { x0: tyk / 2, y0: tyk / 2, x1: W - tyk / 2, y1: D - tyk / 2 }, H = (v) => Math.min(v, h - 100);
  // Døre, port og vinduer
  const ds = sidenEfter(t, "dør|port|indgang") || "s", vs = sidenEfter(t, "vindue") || { s: "n", n: "s", e: "w", w: "e" }[ds];
  if (S.aaben) {   // carport og overdækning: stolper hele vejen rundt (åbent mellem dem i fuld højde) – med skur bagest, hvis det er nævnt
    const skur = /med (?:et |indbygget |lille |lukket )*(?:skur|redskabsrum|redskabsskur|depot)/.test(t) && D >= 4200 ? klem(Math.round((D * 0.3) / 100) * 100, 1500, 2400) : 0;
    const aabn = (i, a0, a1) => { const len = a1 - a0, n = Math.max(1, Math.round(len / 3200)), fag = (len - 120) / n; for (let k = 0; k < n; k++) for (const hh of [h, h - 200]) { try { m = addOpening(m, i, a0 + 60 + fag * (k + 0.5), "door", { width: Math.round(fag - 120), height: hh, sill: 0, open: true }); break; } catch {} } };
    aabn(0, tyk / 2, W - tyk / 2); aabn(1, tyk / 2, D - skur - tyk / 2); aabn(3, skur + tyk / 2, D - tyk / 2);
    if (!skur) aabn(2, tyk / 2, W - tyk / 2);
    else { const { openings, ...v } = m.walls[2]; void openings; m.walls.push({ ...v, x1: 0, y1: D - skur, x2: W, y2: D - skur, type: "int", openings: [] }); try { m = addOpening(m, m.walls.length - 1, W / 2, "door", { width: Math.min(900, W - 600), height: H(2000), sill: 0 }); } catch {}
      m.labels = [{ x: Math.round(W / 2), y: Math.round((D - skur) / 2), text: navn }, { x: Math.round(W / 2), y: Math.round(D - skur / 2), text: "Skur" }]; antag.push(`Skuret bagest er ${dk(skur)} m dybt`); }
  }
  else if (S.glas) { for (const [sd2, L] of [["n", W], ["e", D], ["w", D]]) m = saet(m, sd2, "window", { width: L - tyk - 200, height: h - 350, sill: 200 }); m = saet(m, "s", "door", { width: 900, height: H(1950), sill: 0, style: "terrasse" }); }
  else {
    if (S.port) { m = saet(m, ds, "door", { width: b > 5400 ? 5000 : Math.min(2500, b - 700), height: H(2125), sill: 0, style: "garage" }); const ny = { s: "e", n: "e", e: "s", w: "s" }[ds]; m = saet(m, ny, "door", { width: 900, height: H(2100), sill: 0 }, 0.82); }
    else m = saet(m, ds, "door", { width: S.doer || 900, height: H(2100), sill: 0, ...(inde ? { style: "inder" } : {}), ...(inde && !S.ud ? { vend: true } : {}) }, "start");
    const ant = /uden vindue|intet vindue|ingen vinduer/.test(t) ? 0 : +(/(\d+|et|to|tre|fire) vinduer?/.exec(t)?.[1]?.replace(/^\D+$/, (o) => TALORD[o] || 1) || 0) || (S.vindue === null ? (/vindue/.test(t) ? 1 : 0) : S.vinduer || 1), vm = S.vindue || (S.vindue === undefined ? [1200, 1200, 900] : [600, 600, 1400]);
    const L = vs === "n" || vs === "s" ? W : D, plads = Math.max(1, Math.floor((L - tyk) / (vm[0] + 350)));
    for (let k = 0; k < Math.min(ant, plads); k++) m = saet(m, vs, "window", { width: vm[0], height: Math.min(vm[1], h - vm[2] - 150), sill: vm[2] }, (k + 0.5) / Math.min(ant, plads));
  }
  // Inventar: det almindelige for typen + det, der er nævnt
  const mangler = [], tom = /\btomt?\b|uden (?:møbler|inventar)/.test(t); let inv = tom ? [] : [...(S.inv || [])];
  if (!tom) { for (const [re, k] of INVORD) if (re.test(t)) { if (k === "vaeskab" || k === "vaskeskab") inv = inv.filter((q) => q !== "haandvask"); if (k === "badekar" && !/brus/.test(t) && b * d < 6.5e6) inv = inv.filter((q) => q !== "bruser"); if (/^seng/.test(k)) inv = inv.filter((q) => !/^seng/.test(q)); if (!inv.includes(k)) inv.unshift(k); }
    if (S.moebler) { const f = furnish(m, { ryd: true }); m = f.m; }
    if (S.midt && b > CATALOG[S.midt].w + 1800 && d > CATALOG[S.midt].d + 1800) m = addItem(m, S.midt, [W / 2, D / 2], { rot: b >= d ? 0 : 90 });
    if (inv.includes("koekkenoe")) { inv = inv.filter((q) => q !== "koekkenoe"); if (d >= 3400 && b >= 3400) m = addItem(m, "koekkenoe", [W / 2, D / 2 - 100], {}); else mangler.push("køkkenø"); }
    let sidst = null;
    for (const k of inv) {
      let n = null; const bred = k === "koekken" ? [Math.min(3600, Math.max(b, d) - 1400), 2400, 1800, 1200] : k === "garderobe" ? [Math.min(2400, Math.max(1200, b - 1200)), 1200, 800, 600] : k === "bruser" ? [900, 800] : k === "haandvask" ? [600, 450] : k === "reol" ? [800, 600] : [CATALOG[k].w];
      for (const w of bred) if (w >= 400 && (n = stilOpAdVaeg(m, R, k, { w: Math.round(w / 100) * 100 || w, nær: /koeleskab|hoejskab|tumbler|natbord|haandvask/.test(k) ? sidst : null }))) break;
      if (n) { m = n; sidst = m.items[m.items.length - 1]; } else mangler.push(CATALOG[k].navn.toLowerCase());
    } }
  // L-form: et hjørne skæres af rummet ("L-formet stue 6 x 5 med hak på 2 x 2 i nordøst")
  let hakA = 0; if (/(?:^| )l[- ]form|vinkelform|med (?:et )?hak/.test(t)) { if (!inde) antag.push("L-form kan jeg kun tegne for rum inde i en bygning endnu – bygningen er firkantet"); else { const r = skaerHak(m, W, D, tyk, t); m = r.m; hakA = r.areal; antag.push(...r.noter); } }
  if (mangler.length) antag.push(`Der var ikke plads til: ${[...new Set(mangler)].join(", ")}`);
  const tekst = `${hakA ? "L-formet " + navn.toLowerCase() : navn} på ${dk(b)} × ${dk(d)} m ${inde ? "indvendigt" : "udvendigt"} (${((b * d) / 1e6 - hakA).toLocaleString("da-DK", { maximumFractionDigits: 1 })} m²), ${inde ? "loftshøjde" : "væghøjde"} ${dk(h)} m`;
  return { m, tekst, antagelser: antag };
}
/** Skær et hjørne af et firkantet rum, så det bliver L-formet. Hjørnet er det nævnte ("nordøst") – ellers det, der koster færrest døre, vinduer og møbler. */
function skaerHak(m0, W, D, tyk, t) {
  let m = JSON.parse(JSON.stringify(m0)); const tabt = [], q = /hak\p{L}*(?: i \p{L}+)?(?: på| paa)? (\d+(?:\.\d+)?) ?(mm|cm|meter|m)? x (\d+(?:\.\d+)?) ?(mm|cm|meter|m)?/u.exec(t), noter = [], r50 = (v) => Math.round(v / 50) * 50;
  const hx = klem(q ? enhed(+q[1], q[2] || q[4]) : r50(W * 0.4), 500, r50(W * 0.65)), hy = klem(q ? enhed(+q[3], q[4] || q[2]) : r50(D * 0.4), 500, r50(D * 0.65)); if (!q) noter.push(`Hakkets størrelse er ikke nævnt – jeg har valgt ${dk(hx)} × ${dk(hy)} m`);
  const boks = (k) => ({ x0: k[1] === "e" ? W - hx : 0, x1: k[1] === "e" ? W : hx, y0: k[0] === "n" ? D - hy : 0, y1: k[0] === "n" ? D : hy });
  const pris = (k) => { const N = boks(k), hi = m.walls[k[0] === "n" ? 2 : 0], vi = m.walls[k[1] === "e" ? 1 : 3]; let p = 0; for (const [w, vandret] of [[hi, true], [vi, false]]) for (const o of w.openings || []) { const d = Math.sign(vandret ? w.x2 - w.x1 : w.y2 - w.y1), c = (vandret ? w.x1 : w.y1) + d * o.pos; if (c + o.width / 2 > (vandret ? N.x0 : N.y0) - tyk && c - o.width / 2 < (vandret ? N.x1 : N.y1) + tyk) p += o.type === "door" ? 5 : 2; }
    for (const i of m.items || []) { const g = Math.max(i.w || 600, i.d || 600) / 2; if (i.x + g > N.x0 && i.x - g < N.x1 && i.y + g > N.y0 && i.y - g < N.y1) p += 1; } return p; };
  const nv = /(nord|syd) ?(øst|vest)/.exec(t), k = nv ? (nv[1] === "nord" ? "n" : "s") + (nv[2] === "øst" ? "e" : "w") : ["ne", "nw", "se", "sw"].sort((a, c) => pris(a) - pris(c))[0], N = boks(k);
  const C = [k[1] === "e" ? W : 0, k[0] === "n" ? D : 0], Q = [k[1] === "e" ? W - hx : hx, k[0] === "n" ? D - hy : hy], hi = k[0] === "n" ? 2 : 0, vi = k[1] === "e" ? 1 : 3; let vaek = 0;
  const kort = (w, vandret, ny) => { const L0 = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), e1 = Math.abs(w.x1 - C[0]) < 1 && Math.abs(w.y1 - C[1]) < 1, sk = vandret ? hx : hy; if (e1) { if (vandret) w.x1 = ny; else w.y1 = ny; } else if (vandret) w.x2 = ny; else w.y2 = ny;
    const L = L0 - sk, alle = (w.openings || []).map((o) => (e1 ? { ...o, pos: o.pos - sk } : o)); w.openings = alle.filter((o) => o.pos - o.width / 2 >= tyk / 2 + 60 && o.pos + o.width / 2 <= L - tyk / 2 - 60); for (const o of alle) if (!w.openings.includes(o)) tabt.push({ o, i: m.walls.indexOf(w), L }); };
  kort(m.walls[hi], true, Q[0]); kort(m.walls[vi], false, Q[1]);
  const { openings, ...v } = m.walls[hi]; void openings; m.walls.push({ ...v, x1: C[0], y1: Q[1], x2: Q[0], y2: Q[1], openings: [] }, { ...v, x1: Q[0], y1: Q[1], x2: Q[0], y2: C[1], openings: [] });
  // en dør eller et vindue, der sad i hakket, flyttes hen på resten af væggen, hvis der er plads
  let flyttet = 0; for (const { o, i, L } of tabt) { let ok = false; for (const b of o.type === "door" ? [o.width] : [o.width, 1200, 900, 600]) { if (ok || b > o.width) continue; for (const f of [0.5, 0.3, 0.7, 0.2, 0.8, 0.15, 0.85]) { try { const { pos, ...rest } = o; void pos; m = addOpening(m, i, L * f, o.type, { ...rest, width: Math.min(b, L - tyk - 400) }); ok = true; break; } catch {} } } if (ok) flyttet++; else vaek++; }
  const foer = (m.items || []).length; m.items = (m.items || []).filter((i) => { const g = Math.max(i.w || 600, i.d || 600) / 2; return !(i.x + g > N.x0 - tyk / 2 && i.x - g < N.x1 + tyk / 2 && i.y + g > N.y0 - tyk / 2 && i.y - g < N.y1 + tyk / 2); });
  if (foer - m.items.length) noter.push(`${foer - m.items.length} ${foer - m.items.length === 1 ? "ting" : "ting"} stod i hakket og er taget ud – sæt ${foer - m.items.length === 1 ? "den" : "dem"} ind igen under Indret`); if (flyttet) noter.push(`${flyttet} dør/vindue sad i hakket og er flyttet hen på resten af væggen`); if (vaek) noter.push(`${vaek} dør/vindue sad i hakket og er taget ud`);
  for (const l of m.labels || []) l.x = Math.round(k[1] === "e" ? (W - hx) / 2 : hx + (W - hx) / 2);
  noter.unshift(`Hakket er ${dk(hx)} × ${dk(hy)} m i ${{ n: "nord", s: "syd" }[k[0]]}${{ e: "øst", w: "vest" }[k[1]]}`);
  return { m, areal: ((hx - tyk) * (hy - tyk)) / 1e6 > 0 ? (hx * hy) / 1e6 : 0, noter };
}
/** Lejlighed: planen fra planmotoren, uden tag, og med lejlighedsskel mod naboerne (ingen vinduer i gavlene, når rummet har et andet). */
export async function bygLejlighed({ maal = {}, t = "", vaer = 0 }) {
  const { husFraTekst } = await import("./arkitekt-ord.js"), { detectRooms } = await import("./cad-plan.js"), antag = [];
  let sov = +(/(\d+|et|to|tre|fire) (?:sove)?værelser?/.exec(t)?.[1]?.replace(/^\D+$/, (o) => TALORD[o] || 1) || 0) || (vaer ? Math.max(1, vaer - 1) : 0);
  const m2 = maal.m2 || (maal.b && maal.d ? Math.round((maal.b * maal.d) / 1e5) / 10 : [55, 55, 78, 98, 118][Math.min(4, sov || 2)]); if (!sov) sov = m2 < 60 ? 1 : m2 < 90 ? 2 : m2 < 115 ? 3 : 4;
  if (!maal.m2 && !maal.b) antag.push(`Størrelsen er ikke nævnt – jeg har valgt ${m2} m²`);
  const str = maal.b && maal.d ? `${maal.b / 1000} x ${maal.d / 1000} m` : `${m2} m2`, h = husFraTekst(`tegn et hus på ${str.replace(/\./g, ",")} med ${sov} værelser`); if (!h) return null;
  let m = h.m; const L = "Lejlighed"; delete m.program; m = { ...m, items: m.items || [], floors: 1, wallHeight: klem(maal.h || 2500, 2100, 4500), roof: { type: "flat", overhang: 0, ingen: true }, meta: { ...(m.meta || {}), objekt: { type: "lejlighed", navn: L, slags: "inde" } } };
  let rooms = []; try { rooms = detectRooms(m); } catch {} const xs = m.walls.flatMap((w) => [w.x1, w.x2]), lo = Math.min(...xs), hi = Math.max(...xs); let vaek = 0;
  m.walls = m.walls.map((w) => { if (w.type === "int" || Math.abs(w.x1 - w.x2) > 5 || (Math.abs(w.x1 - lo) > 5 && Math.abs(w.x1 - hi) > 5)) return w;
    const dir = Math.sign(w.y2 - w.y1), ops = (w.openings || []).filter((o) => { if (o.type === "door") return true; const y = w.y1 + dir * o.pos, r = rooms.find((q) => y > q.bbox.y0 && y < q.bbox.y1 && Math.abs((w.x1 === lo ? q.bbox.x0 : q.bbox.x1) - w.x1) < 700); const andre = r && m.walls.some((v) => v !== w && v.type !== "int" && Math.abs(v.y1 - v.y2) < 5 && Math.min(Math.abs(v.y1 - r.bbox.y0), Math.abs(v.y1 - r.bbox.y1)) < 700 && (v.openings || []).some((p) => { const x = v.x1 + Math.sign(v.x2 - v.x1) * p.pos; return p.type !== "door" && x > r.bbox.x0 && x < r.bbox.x1; })); if (andre) { vaek++; return false; } return true; });
    return { ...w, openings: ops, skel: true }; });
  if (!/\btomt?\b|uden (?:møbler|inventar)/.test(t)) try { m = furnish(m, { ryd: true }).m; } catch {}
  if (vaek) antag.push("Gavlene er regnet som lejlighedsskel mod naboer, så de har ingen vinduer, hvor rummet har et andet");
  return { m, tekst: h.tekst.replace(/^\p{L}+/u, L).replace(/[.;,]? ?(?:sad(?:del)?|valm|fladt)[^.;,]*tag[^.;,]*/iu, ""), antagelser: antag };
}
/** Sætning → tegning, eller null når den ikke handler om at tegne et rum eller en lille bygning. */
export async function objektFraTekst(text) { const o = findObjekt(text); if (!o) return null; return o.type === "lejlighed" ? bygLejlighed(o) : bygObjekt(o); }
/** Fra vælgeren: type + mål. */
export const objektFraValg = (type, maal = {}) => (type === "lejlighed" ? bygLejlighed({ maal }) : bygObjekt({ type, maal }));
