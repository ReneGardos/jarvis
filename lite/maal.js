// Mål: design med rigtige mål, når man taler. "en reol på 80 gange 30 gange 200", "et hus på 120 kvadratmeter med tre værelser",
// "gør stuen 5 meter bred". Alt regnes i millimeter. Rene funktioner, uden AI – huset bygges af de samme moduler som siden Tegning.
import { along, bounds, estimate, floorsOf, plan2d, validateModel, wallGeom } from "./cad.js";
import { applyOp, findRoom, namedRooms } from "./cad-ops.js";
import { applyBuild } from "./cad-build.js";
import { dimChains, outerBox } from "./cad-plan.js";
import { CATALOG, symbolSVG } from "./cad-items.js";
import { husModel, husSomFoer, normalizeProgram, programToModel, ROOM_TYPES } from "./plan.js";
import { toEtager } from "./etageplan.js";
import { levelView } from "./levels.js";

const ORD = { nul: 0, en: 1, et: 1, én: 1, ét: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, otte: 8, ni: 9, ti: 10, elleve: 11, tolv: 12, tretten: 13, fjorten: 14, femten: 15, seksten: 16, sytten: 17, atten: 18, nitten: 19, tyve: 20, tredive: 30, fyrre: 40, halvtreds: 50, tres: 60, halvfjerds: 70, firs: 80, halvfems: 90, hundrede: 100, halvanden: 1.5 };
const UNIT = "mm|millimeter|cm|centimeter|m|meter(?!s)", GANGE = "x|×|\\*|gange|ganger|gang|på";
const dk = (v, d = 2) => String(+(+v).toFixed(d)).replace(".", ",");
/** Klar til at læse tal: talord → tal, "2 en halv"/"to og en halv" → 2.5, "kvadratmeter" → m2. */
export function clean(text) {
  let t = String(text || "").toLowerCase().replace(/[!?"“”]/g, " ").replace(/(\d),(\d)/g, "$1.$2").replace(/kvadratmeter|kvm\.?|m²/g, "m2").replace(/,|\.(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/(?<![\p{L}\d])(\p{L}+)(?= (?:mm|millimeter|cm|centimeter|m2|m|meter|x|×|gange|ganger|værelse|soveværelse|børneværelse|badeværelse|bade|bad|toilet|etage|plan|hylde|skuffe|og en halv|en halv)(?:r|er)?(?!\p{L}))/gu, (w) => (w in ORD ? String(ORD[w]) : w))
    .replace(/(gange|ganger|x|×) (\p{L}+)(?!\p{L})/gu, (a, g, w) => (w in ORD ? `${g} ${ORD[w]}` : a)).replace(/(\d+) (?:og )?en halv/g, (_, n) => String(+n + 0.5)).replace(/(\d+) hundrede/g, (_, n) => String(n * 100)).replace(/(\d)(mm|cm|m)(?![\p{L}\d])/gu, "$1 $2");
  return t;
}
const factor = (u) => (/^mm|^milli/.test(u) ? 1 : /^cm|^centi/.test(u) ? 10 : 1000);
/** Uden enhed: et hus måles i meter, en ting i centimeter (men 1,8 er meter). */
const guess = (n, hus) => (hus ? (n <= 60 ? 1000 : n <= 1500 ? 10 : 1) : n < 5 ? 1000 : n <= 600 ? 10 : 1);
const AXIS = { w: "bred|bredt|brede|bredere|bredde|bredden|lang|langt|længde|længden|længere|smallere", d: "dyb|dybt|dybe|dybere|dybde|dybden", h: "høj|højt|høje|højere|højde|højden|lavere" };
const axisOf = (w) => Object.keys(AXIS).find((k) => new RegExp(`^(?:${AXIS[k]})$`).test(w)) || "";
/** Målene i en sætning → { w, d, h, list, m2 } i mm (m2 i kvadratmeter). Rækkefølgen i "a gange b gange c" ligger i list. Ren funktion. */
export function parseMaal(text, { hus = false } = {}) {
  let t = clean(text); const out = { list: [], m2: 0 }; let m;
  if ((m = /(\d+(?:\.\d+)?) ?m2/.exec(t))) { out.m2 = +m[1]; t = t.replace(m[0], " "); }
  const seq = new RegExp(`(\\d+(?:\\.\\d+)?) ?(${UNIT})?(?![\\p{L}]) ?(?:${GANGE}) ?(\\d+(?:\\.\\d+)?) ?(${UNIT})?(?![\\p{L}])(?: ?(?:${GANGE}) ?(\\d+(?:\\.\\d+)?) ?(${UNIT})?(?![\\p{L}]))?`, "u").exec(t);
  if (seq) { const last = seq[6] || seq[4] || seq[2] || "", v = [[seq[1], seq[2]], [seq[3], seq[4]], [seq[5], seq[6]]].filter((x) => x[0]); const g = last ? 0 : guess(Math.max(...v.map((x) => +x[0])), hus);
    out.list = v.map(([n, u]) => Math.round(n * (u || last ? factor(u || last) : g))); t = t.replace(seq[0], " "); }
  for (const x of t.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?) ?(${UNIT})? (?:i )?(${Object.values(AXIS).join("|")})(?!\\p{L})`, "gu"))) out[axisOf(x[3])] = Math.round(x[1] * (x[2] ? factor(x[2]) : guess(+x[1], hus)));
  for (const x of t.matchAll(new RegExp(`(${Object.values(AXIS).join("|")})(?: (?:skal være|er|på|til|af|=))* (\\d+(?:\\.\\d+)?) ?(${UNIT})?(?!\\p{L})`, "gu"))) out[axisOf(x[1])] ??= Math.round(x[2] * (x[3] ? factor(x[3]) : guess(+x[2], hus)));
  if (!out.list.length && !out.w && !out.d && !out.h && (m = new RegExp(`(\\d+(?:\\.\\d+)?) ?(${UNIT})(?!\\p{L})`, "u").exec(t))) out.one = Math.round(m[1] * factor(m[2]));
  return out;
}
const has = (x) => !!(x.list.length || x.w || x.d || x.h || x.one || x.m2);

/** Omregn millimeter til meter. Ren funktion. */
export function mmTilMeter(mm) {
  const n = parseFloat(mm);
  if (isNaN(n)) return 0;
  return n / 1000;
}

// ---------- Ting ----------
const FARVER = { eg: "#c39a63", egetræ: "#c39a63", fyr: "#e0bd85", fyrretræ: "#e0bd85", birk: "#ead2a4", bøg: "#d9ae7c", valnød: "#6f4c33", nød: "#6f4c33", træ: "#d2aa72", hvid: "#f0efeb", hvidt: "#f0efeb", sort: "#2f3236", grå: "#9298a0", gråt: "#9298a0", blå: "#3f73b5", blåt: "#3f73b5", grøn: "#4f8a5b", grønt: "#4f8a5b", rød: "#b84a40", rødt: "#b84a40", stål: "#aab2ba", beton: "#b3b3ae" };
const PLADE = 18, box = (n, w, d, h, x, y, z, farve) => ({ type: "box", n, size: [w, d, h], at: [x, y, z], ...(farve ? { farve } : {}) });
const korpus = (s) => { const { w, d, h, t = PLADE } = s; return [box("side", t, d, h, -w / 2 + t / 2, 0, 0), box("side", t, d, h, w / 2 - t / 2, 0, 0), box("bund", w - 2 * t, d, t, 0, 0, s.sokkel ?? 60), box("top", w - 2 * t, d, t, 0, 0, h - t), box("bagplade", w - 2 * t, 4, h - (s.sokkel ?? 60) - 2 * t, 0, d / 2 - 2, (s.sokkel ?? 60) + t)]; };
function hylder(s, d = s.d - 10) { const { w, h, t = PLADE } = s, z0 = (s.sokkel ?? 60) + t, z1 = h - t, n = s.hylder, gap = (z1 - z0 - n * t) / (n + 1); return Array.from({ length: n }, (_, i) => box("hylde", w - 2 * t - 2, d, t, 0, (d - s.d) / 2, Math.round(z0 + gap * (i + 1) + t * i))); }
const ben = (w, d, h, b, inset = 0) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => box("ben", b, b, h, x * (w / 2 - b / 2 - inset), y * (d / 2 - b / 2 - inset), 0));
const plade = (s, t) => box("bordplade", s.w, s.d, t, 0, 0, s.h - t);
/** Ting, Jarvis kan bygge uden AI. std = almindelige mål [b, d, h] i mm. to = hvad "a gange b" betyder. */
export const TING = {
  reol: { ord: "reol|bogreol|bogkasse", std: [800, 300, 2000], to: ["w", "h"], by: (s) => [...korpus(s), ...hylder(s)], hylder: (s) => Math.max(1, Math.round(s.h / 370) - 1) },
  skab: { ord: "skab|garderobeskab|garderobe|klædeskab", std: [1000, 600, 2100], to: ["w", "h"], by: (s) => { const n = s.w > 620 ? Math.max(2, Math.round(s.w / 550)) : 1, dw = s.w / n; return [...korpus(s), ...hylder(s, s.d - 40), ...Array.from({ length: n }, (_, i) => box("låge", dw - 4, PLADE, s.h - 64, -s.w / 2 + dw * (i + 0.5), -s.d / 2 - PLADE / 2, 62)), ...Array.from({ length: n }, (_, i) => box("greb", 14, 26, 160, -s.w / 2 + dw * (i + (i % 2 ? 0.1 : 0.9)), -s.d / 2 - PLADE - 13, s.h * 0.48, "#3b3e44"))]; }, hylder: (s) => Math.max(1, Math.round(s.h / 480) - 1) },
  kommode: { ord: "kommode|skuffemøbel", std: [1000, 450, 850], to: ["w", "h"], by: (s) => { const n = s.hylder, z = (s.h - 60 - 2 * PLADE) / n; return [...korpus(s), ...Array.from({ length: n }, (_, i) => box("skuffefront", s.w - 4, PLADE, Math.round(z - 6), 0, -s.d / 2 - PLADE / 2, Math.round(60 + PLADE + z * i + 3))), ...Array.from({ length: n }, (_, i) => box("greb", 140, 22, 12, 0, -s.d / 2 - PLADE - 11, Math.round(60 + PLADE + z * (i + 0.6)), "#3b3e44"))]; }, hylder: (s) => Math.max(2, Math.round((s.h - 100) / 200)) },
  skrivebord: { ord: "skrivebord|arbejdsbord", std: [1400, 700, 740], to: ["w", "d"], by: (s) => [plade(s, 27), ...ben(s.w, s.d, s.h - 27, 50, 30), box("sarg", s.w - 160, 22, 90, 0, s.d / 2 - 60, s.h - 117)] },
  sofabord: { ord: "sofabord", std: [1200, 600, 450], to: ["w", "d"], by: (s) => [plade(s, 27), ...ben(s.w, s.d, s.h - 27, 45, 20)] },
  bord: { ord: "spisebord|bord|køkkenbord|havebord|plankebord", std: [1800, 900, 750], to: ["w", "d"], by: (s) => [plade(s, 30), ...ben(s.w, s.d, s.h - 30, 70, 40), ...[-1, 1].map((k) => box("sarg", s.w - 220, 22, 90, 0, k * (s.d / 2 - 75), s.h - 120)), ...[-1, 1].map((k) => box("sarg", 22, s.d - 220, 90, k * (s.w / 2 - 75), 0, s.h - 120))] },
  bænk: { ord: "bænk|havebænk|skobænk", std: [1400, 380, 450], to: ["w", "d"], by: (s) => [box("sæde", s.w, s.d, 38, 0, 0, s.h - 38), ...[-1, 1].map((k) => box("bukke", 38, s.d - 40, s.h - 38, k * (s.w / 2 - 140), 0, 0)), box("stræber", s.w - 318, 38, 90, 0, 0, Math.round(s.h * 0.45))] },
  skammel: { ord: "skammel|taburet", std: [360, 360, 450], to: ["w", "h"], by: (s) => [box("sæde", s.w, s.d, 27, 0, 0, s.h - 27), ...ben(s.w, s.d, s.h - 27, 36, 15)] },
  stol: { ord: "stol|spisebordsstol", std: [450, 480, 820], to: ["w", "h"], by: (s) => { const z = Math.min(450, s.h * 0.55); return [box("sæde", s.w, s.d, 25, 0, 0, z - 25), ...ben(s.w, s.d, z - 25, 36, 8), ...[-1, 1].map((k) => box("rygstolpe", 34, 30, s.h - z, k * (s.w / 2 - 25), s.d / 2 - 20, z)), box("ryglæn", s.w - 84, 18, Math.round((s.h - z) * 0.45), 0, s.d / 2 - 20, Math.round(s.h - (s.h - z) * 0.5))]; } },
  seng: { ord: "seng|dobbeltseng|enkeltseng|sengeramme", std: [1600, 2000, 900], to: ["w", "d"], by: (s) => [...[-1, 1].map((k) => box("vange", 28, s.d, 200, k * (s.w / 2 + 14), 0, 150)), box("fodende", s.w + 56, 28, 200, 0, -s.d / 2 - 14, 150), box("hovedgavl", s.w + 56, 28, s.h - 100, 0, s.d / 2 + 14, 100), ...ben(s.w, s.d, 350, 70, 0), box("madras", s.w - 10, s.d - 10, 200, 0, 0, 300, "#e9ebef")] },
  hylde: { ord: "hylde|væghylde", std: [800, 220, 200], to: ["w", "d"], by: (s) => [box("hylde", s.w, s.d, 27, 0, 0, s.h - 27), ...[-1, 1].map((k) => box("knægt", 27, Math.round(s.d * 0.8), s.h - 27, k * (s.w / 2 - 100), Math.round(s.d * 0.1), 0))] },
  kasse: { ord: "kasse|trækasse|opbevaringskasse|æske", std: [600, 400, 350], to: ["w", "d"], by: (s) => { const t = 15; return [box("bund", s.w, s.d, t, 0, 0, 0), ...[-1, 1].map((k) => box("langside", s.w, t, s.h - t, 0, k * (s.d / 2 - t / 2), t)), ...[-1, 1].map((k) => box("endestykke", t, s.d - 2 * t, s.h - t, k * (s.w / 2 - t / 2), 0, t))]; } },
  højbed: { ord: "højbed|plantekasse|blomsterkasse|krukkekasse", std: [1200, 800, 400], to: ["w", "d"], by: (s) => { const t = 28, n = Math.max(1, Math.round(s.h / 145)), z = s.h / n; return Array.from({ length: n }, (_, i) => [...[-1, 1].map((k) => box("langbræt", s.w, t, Math.round(z - 3), 0, k * (s.d / 2 - t / 2), Math.round(i * z))), ...[-1, 1].map((k) => box("endebræt", t, s.d - 2 * t, Math.round(z - 3), k * (s.w / 2 - t / 2), 0, Math.round(i * z)))]).flat().concat(ben(s.w - 2 * t, s.d - 2 * t, s.h, 45)); } },
};
const TINGORD = Object.entries(TING).flatMap(([k, v]) => v.ord.split("|").map((w) => [w, k])).sort((a, b) => b[0].length - a[0].length);
const END = "(?:en|et|n|t|r|e|ene|erne)?";
/** Hvilken ting nævnes? → nøgle i TING eller "". */
export const tingIn = (text) => { const t = clean(text); let best = null; for (const [w, k] of TINGORD) { const i = t.search(new RegExp(`(?:^| )(?:tv-?)?${w}${END}(?= |$)`, "u")); if (i >= 0 && (!best || i < best[0])) best = [i, k]; } return best?.[1] || ""; };   // den, der nævnes først
const farveIn = (t) => { const w = clean(t).split(" ").find((x) => FARVER[x]); return w ? { farve: FARVER[w], materiale: w } : {}; };
const lim = (v, a, b) => Math.round(Math.max(a, Math.min(b, v)));
const guard = (s) => ({ ...s, w: lim(s.w, 40, 12000), d: lim(s.d, 20, 12000), h: lim(s.h, 20, 6000) });
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
/** "en reol på 80 gange 30 gange 200 i eg med 5 hylder" → { type, w, d, h, hylder, farve … } eller null. Ren funktion. */
export function tingFromWords(text) {
  const type = tingIn(text); if (!type) return null; const T = TING[type], x = parseMaal(text), t = clean(text), s = { type, w: T.std[0], d: T.std[1], h: T.std[2], ...farveIn(t) };
  if (x.list.length === 3) [s.w, s.d, s.h] = x.list; else if (x.list.length === 2) { s[T.to[0]] = x.list[0]; s[T.to[1]] = x.list[1]; } else if (x.one) s.w = x.one;
  for (const k of ["w", "d", "h"]) if (x[k]) s[k] = x[k];
  const n = /(\d+) (?:hylder|hylde|skuffer|skuffe|rum)(?!\p{L})/u.exec(t.replace(/(\p{L}+)(?= (?:hylder|skuffer|rum))/gu, (w) => ORD[w] ?? w)); if (n && T.hylder) s.hylder = lim(+n[1], 0, 20);
  const g = guard(s); if (T.hylder && g.hylder == null) { g.hylder = T.hylder(g); g.auto = true; }
  return { ...g, navn: cap(TINGORD.find(([w, k]) => k === type && t.includes(w))?.[0] || type) };
}
/** Delene i mm: [{ type:"box", n, size:[b,d,h], at:[x,y,z] }] – midt i x/y, z fra gulvet. */
export const tingParts = (s) => (s.type === "fri" ? s.parts : TING[s.type].by(s));
/** Det samlede mål [b, d, h], som tingen faktisk fylder. */
export function tingBox(parts) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of parts) { const [w, d, h] = sizeOf(p), [x, y, z] = p.at; [[x - w / 2, x + w / 2], [y - d / 2, y + d / 2], [z, z + h]].forEach(([a, b], i) => { lo[i] = Math.min(lo[i], a); hi[i] = Math.max(hi[i], b); }); }
  return { lo, hi, size: hi.map((v, i) => Math.round(v - lo[i])) };
}
/** En dels ydre mål, også for runde dele og dele drejet 90° om lodret. */
export function sizeOf(p) { if (p.type !== "box") { const r = Math.max(p.r, p.r2 || 0) * 2; return [r, r, p.type === "sphere" ? r : p.h]; } const [w, d, h] = p.size, q = Math.round(((p.rot?.[2] || 0) % 180) / 90) % 2; return q ? [d, w, h] : [w, d, h]; }
/** Ret tingen med ord: "gør den 90 cm bred", "20 cm højere", "5 hylder", "i valnød". → { spec, tekst } eller null. Ren funktion. */
export function editTing(s, text) {
  const t = clean(text), x = parseMaal(text), n = { ...s }, says = []; let m;
  const NAVN = { w: "bred", d: "dyb", h: "høj" }, set = (k, v) => { if (!(v > 0)) return; const g = guard({ ...n, [k]: v }); if (n.type === "fri") { const f = g[k] / n[k], i = { w: 0, d: 1, h: 2 }[k]; n.parts = n.parts.map((p) => scalePart(p, i, f)); } n[k] = g[k]; says.push(`${dk(g[k] / 10, 1)} cm ${NAVN[k]}`); };
  const rel = new RegExp(`(\\d+(?:\\.\\d+)?) ?(${UNIT})? (bredere|længere|smallere|kortere|dybere|højere|lavere)`, "gu"); let any = false;
  for (const r of t.matchAll(rel)) { const k = /høj|lav/.test(r[3]) ? "h" : /dyb/.test(r[3]) ? "d" : "w", v = r[1] * (r[2] ? factor(r[2]) : guess(+r[1], false)); set(k, n[k] + (/smal|kort|lav/.test(r[3]) ? -v : v)); any = true; }
  if (!any) {
    const T = TING[s.type]; if (x.list.length === 3) { set("w", x.list[0]); set("d", x.list[1]); set("h", x.list[2]); } else if (x.list.length === 2) { const to = T?.to || ["w", "d"]; set(to[0], x.list[0]); set(to[1], x.list[1]); }
    for (const k of ["w", "d", "h"]) if (x[k]) set(k, x[k]);
    if (!says.length && (m = /^(?:gør|lav) (?:den|det) (?:(lidt|meget|dobbelt så) )?(bredere|længere|bred|smallere|dybere|dyb|højere|høj|lavere|større|stor|mindre)$/.exec(t))) { const f0 = m[1] === "lidt" ? 1.1 : m[1] === "meget" ? 1.5 : m[1] ? 2 : 1.2, f = /smal|lav|mindre/.test(m[2]) ? 1 / f0 : f0; for (const k of /stø|stor|min/.test(m[2]) ? ["w", "d", "h"] : /høj|lav/.test(m[2]) ? ["h"] : /dyb/.test(m[2]) ? ["d"] : ["w"]) set(k, Math.round((n[k] * f) / 10) * 10); }
  }
  if (TING[s.type]?.hylder) {
    const q = t.replace(/(\p{L}+)(?= (?:hylder?|skuffer?)(?!\p{L}))/gu, (w) => ORD[w] ?? w), navn = s.type === "kommode" ? "skuffer" : "hylder";
    if ((m = /(\d+) (?:hylder?|skuffer?) (mere|ekstra|mindre|færre)/.exec(q))) { n.hylder = lim(s.hylder + (/mere|eks/.test(m[2]) ? +m[1] : -m[1]), 0, 20); n.auto = false; } else if ((m = /^(?:tilføj|sæt|læg) (\d+) (?:hylder?|skuffer?)/.exec(q))) { n.hylder = lim(s.hylder + +m[1], 0, 20); n.auto = false; } else if ((m = /^(?:fjern|tag) (\d+) (?:hylder?|skuffer?)/.exec(q))) { n.hylder = lim(s.hylder - m[1], 0, 20); n.auto = false; } else if ((m = /(\d+) (?:hylder?|skuffer?)/.exec(q))) { n.hylder = lim(+m[1], 0, 20); n.auto = false; }
    else if (s.auto && n.h !== s.h) n.hylder = TING[s.type].hylder(n);
    if (n.hylder !== s.hylder) says.push(`${n.hylder} ${navn}`);
  }
  if ((m = /(\d+) ?(?:mm|millimeter) (?:tykke?|plader?|træ)/.exec(t)) && n.type !== "fri") { n.t = lim(+m[1], 6, 60); if (says.length) says.pop(); says.push(`${n.t} mm plader`); }
  const f = farveIn(t); if (f.farve && /^(?:gør|lav|mal|farv|den skal|i |skift|\S+$)/.test(t)) { Object.assign(n, f); says.push(f.materiale); }
  return says.length ? { spec: n, tekst: `${n.navn}: ${[...new Set(says)].join(", ")}` } : null;
}
function scalePart(p, i, f) { const at = p.at.map((v, k) => (k === i ? v * f : v)); if (p.type === "box") return { ...p, at, size: p.size.map((v, k) => (k === (Math.round(((p.rot?.[2] || 0) % 180) / 90) % 2 && i < 2 ? 1 - i : i) ? v * f : v)) }; return i === 2 ? { ...p, at, ...(p.h ? { h: p.h * f } : { r: p.r * f }) } : { ...p, at, r: p.r * Math.sqrt(f) }; }
/** Stykliste: ens dele samlet. Målene er længde × bredde × tykkelse. Ren funktion. */
export function cutList(parts) {
  const by = new Map(); for (const p of parts) { const s = (p.type === "box" ? p.size : [p.r * 2, p.r * 2, p.h || p.r * 2]).map(Math.round).sort((a, b) => b - a), k = `${p.n || "del"}|${s.join()}`; const o = by.get(k); if (o) o.antal++; else by.set(k, { n: p.n || "del", antal: 1, s }); }
  return [...by.values()].map((x) => `${x.antal} stk. ${x.n}: ${x.s.join(" × ")} mm`);
}
export const tingFacts = (s) => { const [w, d, h] = tingBox(tingParts(s)).size; return `${s.navn}: ${dk(w / 10, 1)} cm bred, ${dk(d / 10, 1)} cm dyb og ${dk(h / 10, 1)} cm høj`; };

const E = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** Arbejdstegning: forfra, fra siden og oppefra med mål i mm. Ren funktion → SVG-tekst. */
export function tingSVG(s) {
  const P = tingParts(s), { lo, hi, size: [W, D, H] } = tingBox(P), big = Math.max(W, D, H), fs = Math.max(W + D, H + D) * 0.024, g = fs * 5.2, o = [], lw = fs * 0.07;
  const view = (x0, y0, a, b, title, order, chain) => {
    const w = hi[a] - lo[a], h = hi[b] - lo[b], fill = s.farve || "#eef1f4";
    o.push(`<text x="${x0 + w / 2}" y="${y0 - fs * (b === 2 ? 0.9 : 0.9)}" font-size="${fs * 0.9}" font-weight="600" text-anchor="middle" fill="#1d2733">${title}</text>`);
    for (const p of [...P].sort(order)) { const z = sizeOf(p), c = [p.at[0], p.at[1], p.at[2] + z[2] / 2]; const x = x0 + c[a] - z[a] / 2 - lo[a], y = y0 + (b === 2 ? hi[2] - c[2] - z[2] / 2 : hi[1] - c[1] - z[1] / 2);
      o.push(p.type !== "box" && b === 1 ? `<circle cx="${(x + z[a] / 2).toFixed(1)}" cy="${(y + z[b] / 2).toFixed(1)}" r="${(z[a] / 2).toFixed(1)}" fill="${p.farve || fill}" stroke="#1d2733" stroke-width="${lw}"/>` : `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${z[a].toFixed(1)}" height="${z[b].toFixed(1)}" fill="${p.farve || fill}" stroke="#1d2733" stroke-width="${lw}"/>`); }
    hor(x0, x0 + w, y0 + h + fs * 1.6, w); ver(y0, y0 + h, x0 - fs * 1.4, h);
    if (chain) { const zs = [...new Set([lo[2], hi[2], ...P.filter((p) => p.n === "hylde").flatMap((p) => [p.at[2], p.at[2] + p.size[2]])].map(Math.round))].sort((p, q) => p - q); if (zs.length > 2 && s.type !== "hylde") for (let i = 1; i < zs.length; i++) if (zs[i] - zs[i - 1] > 40) ver(y0 + hi[2] - zs[i], y0 + hi[2] - zs[i - 1], x0 + w + fs * 1.4, zs[i] - zs[i - 1]); }
  };
  const L = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#2b6cb0" stroke-width="${lw * 0.8}"/>`, k = fs * 0.28;
  const hor = (a, b, y, v) => o.push(L(a, y, b, y), L(a - k, y + k, a + k, y - k), L(b - k, y + k, b + k, y - k), `<text x="${(a + b) / 2}" y="${y - fs * 0.3}" font-size="${fs}" text-anchor="middle" fill="#1f4f85">${Math.round(v)}</text>`);
  const ver = (a, b, x, v) => o.push(L(x, a, x, b), L(x - k, a + k, x + k, a - k), L(x - k, b + k, x + k, b - k), `<text transform="translate(${x - fs * 0.3} ${(a + b) / 2}) rotate(-90)" font-size="${Math.min(fs, Math.max(fs * 0.55, (b - a) * 0.5))}" text-anchor="middle" fill="#1f4f85">${Math.round(v)}</text>`);
  const x1 = g, y1 = fs * 3, x2 = x1 + W + g, y2 = y1 + H + g; void big;
  view(x1, y1, 0, 2, "Forfra", (p, q) => q.at[1] - sizeOf(q)[1] / 2 - (p.at[1] - sizeOf(p)[1] / 2), true); view(x2, y1, 1, 2, "Fra siden", (p, q) => p.at[0] + sizeOf(p)[0] / 2 - q.at[0] - sizeOf(q)[0] / 2); view(x1, y2, 0, 1, "Ovenfra", (p, q) => p.at[2] + sizeOf(p)[2] - q.at[2] - sizeOf(q)[2]);
  const vw = Math.round(Math.max(x2 + D + fs * 2, x2 + fs * 17)), vh = Math.round(y2 + Math.max(D, fs * 7) + fs * 3.4), tx = x2, ty = y2 + fs * 0.5;
  o.push(`<g font-size="${fs}" fill="#1d2733"><text x="${tx}" y="${ty}" font-size="${fs * 1.35}" font-weight="700">${E(s.navn)}</text><text x="${tx}" y="${ty + fs * 1.6}">B ${W} × D ${D} × H ${H} mm</text>${s.materiale ? `<text x="${tx}" y="${ty + fs * 3}">${E(cap(s.materiale))}</text>` : ""}<text x="${tx}" y="${ty + fs * 4.4}" fill="#5a6b7b">Alle mål i mm</text></g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}" font-family="system-ui, -apple-system, sans-serif" role="img" aria-label="${E(tingFacts(s))}"><rect width="${vw}" height="${vh}" fill="#ffffff"/>${o.join("")}</svg>`;
}
/** Ting, der ikke er i listen ("et hundehus", "en trappe til poolen"): AI'en bygger dem af klodser i mm. */
export function tingPrompt(s, said) {
  const nu = s?.parts?.length || s?.type ? `Tingen nu ("${s.navn}"):\n${JSON.stringify(tingParts(s).map((p) => ({ n: p.n, type: p.type, ...(p.size ? { size: p.size.map(Math.round) } : { r: p.r, h: p.h }), at: p.at.map(Math.round) }))).slice(0, 5000)}` : "Der er ingen ting endnu.";
  return [{ role: "system", content: `Du er møbelsnedker og konstruktør. Byg tingen af dele med REALISTISKE mål i millimeter, så den kan bygges i virkeligheden.
Svar KUN med JSON: {"navn":"kort navn","parts":[ALLE dele],"svar":"én kort sætning"}
Dele: {"n":"navn på delen","type":"box","size":[bredde,dybde,højde],"at":[x,y,z]} · {"n":"…","type":"cylinder","r":20,"h":700,"at":[x,y,z]}. "farve":"#rrggbb" er valgfri.
"at" er midten i x og y og UNDERSIDEN i z. z=0 er gulvet, forsiden er mod negativ y. Ingen svævende dele, 2-50 dele, plader 12-28 mm, ben 40-100 mm. Nævner René mål, skal det samlede ydermål passe præcist. Retter han noget, så behold resten.` }, { role: "user", content: `${nu}\n\nRené siger: "${String(said).slice(0, 600)}"` }];
}
export function parseTing(raw) {
  let j; try { j = JSON.parse((/\{[\s\S]*\}/.exec(String(raw || "")) || [""])[0]); } catch { return null; }
  const num = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, +v)) : d), hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : undefined);
  const parts = (Array.isArray(j?.parts) ? j.parts : []).slice(0, 80).map((p) => { const at = [0, 1, 2].map((i) => num(p?.at?.[i], -12000, 12000, 0)), n = String(p?.n || "del").slice(0, 24), farve = hex(p?.farve); if (p?.type === "cylinder" || p?.type === "sphere") return { n, type: p.type, r: num(p.r, 1, 3000, 20), h: num(p.h, 1, 8000, 40), at, ...(farve ? { farve } : {}) }; if (p?.type === "box" && Array.isArray(p.size)) return { n, type: "box", size: [0, 1, 2].map((i) => num(p.size[i], 1, 12000, 20)), at, ...(farve ? { farve } : {}) }; return null; }).filter(Boolean);
  if (!parts.length) return null; const z = Math.min(...parts.map((p) => p.at[2])); for (const p of parts) p.at = [p.at[0], p.at[1], p.at[2] - z];   // stil den på gulvet
  const [w, d, h] = tingBox(parts).size; return { type: "fri", navn: cap(String(j.navn || "Ting").slice(0, 40)), parts, w, d, h, svar: String(j.svar || "").slice(0, 160) };
}

// ---------- Huse ----------
const SKAL = { carport: [6000, 3500], garage: [6000, 4000], redskabsskur: [3000, 2500], skur: [3000, 2500], anneks: [5000, 4000], værksted: [6000, 5000], pavillon: [4000, 4000], legehus: [2000, 1800], drivhus: [3000, 2500], stue: [6000, 5000], køkken: [4500, 3500], badeværelse: [2800, 2200], soveværelse: [4000, 3600], kontor: [3500, 3000], værelse: [4000, 3000], rum: [5000, 4000] };
const HUSORD = "hus|parcelhus|sommerhus|typehus|villa|bungalow|bolig|lejlighed|rækkehus|plantegning|grundplan";
const RUM = [["køkken-?alrum|køkken og alrum|alrum", "Køkken-alrum"], ["gæstetoilet|toilet|wc", "Toilet"], ["bryggers", "Bryggers"], ["kontor", "Kontor"], ["spisestue", "Spisestue"], ["udestue|orangeri", "Udestue"], ["depot|pulterrum", "Depot"], ["bad|badeværelse|bade|badeværelser", "Bad"]];
const rx = (w) => new RegExp(`(?:(\\d+) )?(?:${w})(?:er|e|et|en|r)?(?!\\p{L})`, "u");
/** Er det et mål-ønske? → "hus" | "skal" (ét rum, carport, skur …) | "ting" | "" . Ren funktion. */
export function maalKind(text) {
  const t = clean(text); if (/plantegning(?:en)? (?:for|til|af|over) (?!en |et )\p{L}+.*\d|\d{4} \p{L}{3,}|(?:vej|gade|allé|vænge|stræde) \d|adresse|byggesag|matrikel|faktura|mail/u.test(t)) return "";
  const v = /^(?:tegn|lav|design|byg|konstruér|konstruer|opret|skitsér|vis)(?: mig)? (?:en|et|mit|min) (?:(?:ny|nyt|lille|stor|stort|hel|3d|2d) )*/.exec(t); if (!v) return "";
  if (/^(?:tegn|lav|design|byg|vis)(?: mig)? (?:en|et) (?:graf|tabel|billede|foto|pdf|flyer|plakat|video|film|animation|side|brev)/.test(t)) return "";
  const x = parseMaal(t, { hus: true }), hard = /^(?:design|byg|konstru)/.test(t), rest = t.slice(v[0].length), head = rest.split(/ (?:på|med|der|som|i|til|af|over) /)[0].split(" ").at(-1);
  if (new RegExp(`^(?:${HUSORD})$`).test(head)) return x.m2 || x.list.length || (hard && !/plantegning|grundplan/.test(head)) || /\d+ (?:værelse|sovevær|bad|etage)|værelser|kvadratmeter/.test(t) ? "hus" : "";
  if (/^(?:plantegning|grundplan|3d-?tegning|3d-?model|tegning)$/.test(head) && new RegExp(`(?: af| over| til) (?:en|et) (?:\\S+ )?(?:${HUSORD})(?!\\p{L})`, "u").test(t) && (x.m2 || x.list.length || /værelse/.test(t))) return "hus";
  if (new RegExp(`^(?:${Object.keys(SKAL).join("|")})$`).test(head)) return has(x) || hard || /^(?:carport|garage|skur|redskabsskur|anneks)$/.test(head) ? "skal" : "";
  if (TINGORD.some(([w]) => w === head)) return head === "stol" && !has(parseMaal(t)) && !hard ? "" : "ting";
  const y = parseMaal(t); return y.list.length || y.w || y.d || y.h ? "ting" : /^(?:konstru|byg)/.test(t) && !/^(?:hjemmeside|app|side|program)/.test(head) ? "ting" : "";
}
/** Et rum eller en lille bygning med de ydre mål, der bliver sagt. */
function skal(type, w, d) {
  const t = applyBuild({ walls: [{ x1: 0, y1: 0, x2: 1000, y2: 0, type: "ext", thickness: 300 }] }, {}).walls[0].thickness, light = /carport|pavillon/.test(type), th = light ? 120 : t, a = th / 2, L = w - th, B = d - th;
  const vin = (len) => (len > 2600 ? [{ type: "window", pos: Math.round(len / 2), width: Math.min(1800, Math.round(len * 0.4)), height: 1200, sill: 900 }] : len > 1500 ? [{ type: "window", pos: Math.round(len / 2), width: 900, height: 900, sill: 1000 }] : []);
  const aaben = (len) => [{ type: "door", open: true, pos: Math.round(len / 2), width: Math.round(len - 300), height: 2200, sill: 0 }];
  const front = type === "garage" ? [{ type: "door", pos: Math.round(L / 2), width: Math.min(L - 500, 2500), height: 2100, sill: 0 }] : light ? aaben(L) : [{ type: "door", pos: Math.round(Math.min(L / 2, 900 + a)), width: Math.min(900, L - 400), height: 2100, sill: 0 }, ...(L > 3800 ? [{ type: "window", pos: Math.round(L * 0.68), width: 1500, height: 1200, sill: 900 }] : [])];
  const m = { units: "mm", wallHeight: light ? 2300 : 2500, slab: true, roof: { type: light || /garage|skur|anneks|legehus/.test(type) ? (/anneks|legehus/.test(type) ? "gable" : "flat") : "gable", pitch: 25, overhang: 300 }, walls: [
    { x1: a, y1: a, x2: a + L, y2: a, type: "ext", thickness: th, openings: front }, { x1: a + L, y1: a, x2: a + L, y2: a + B, type: "ext", thickness: th, openings: light ? aaben(B) : vin(B) }, { x1: a + L, y1: a + B, x2: a, y2: a + B, type: "ext", thickness: th, openings: type === "carport" ? [] : light ? aaben(L) : vin(L) }, { x1: a, y1: a + B, x2: a, y2: a, type: "ext", thickness: th, openings: light ? aaben(B) : [] }], labels: [{ x: Math.round(w / 2), y: Math.round(d / 2), text: cap(type) }] };
  return light ? m : applyBuild(m, {});
}
/** Husets ydre mål i mm: { w, d, m2 }. */
export function husMaal(m) { const b = outerBox(m); return { w: Math.round(b.w), d: Math.round(b.d), m2: Math.round((b.w * b.d) / 1e5) / 10 }; }
/** "et hus på 120 m2 med tre værelser og to bad" → { m, tekst } eller null. Ren funktion. */
export function husFromWords(text) {
  const t = clean(text), kind = maalKind(text), x = parseMaal(text, { hus: true }); if (kind !== "hus" && kind !== "skal") return null;
  if (kind === "skal") {
    const type = Object.keys(SKAL).sort((a, b) => b.length - a.length).find((k) => new RegExp(`(?:^| )${k}(?:et|en)?(?!\\p{L})`, "u").test(t)) || "rum"; let [w, d] = SKAL[type];
    if (x.list.length >= 2) [w, d] = x.list; else if (x.m2) { const f = Math.sqrt((x.m2 * 1e6) / (w * d)); w *= f; d *= f; } if (x.w) w = x.w; if (x.d) d = x.d;
    const m = skal(type, lim(w, 1200, 30000), lim(d, 1200, 30000)); const h = x.list[2] || x.h; if (h >= 2000 && h <= 6000) m.wallHeight = h; return finish(m, t, cap(type));
  }
  let rest = t; const rum = [], take = (w) => { const r = rx(w).exec(rest); if (!r) return 0; rest = rest.replace(r[0], " "); return +(r[1] || 1); };
  const n = { sove: take("soveværelse"), born: take("børneværelse|børneværels|gæsteværelse"), vaer: take("værelse|værels") };
  for (const [w, navn] of RUM) { const c = Math.min(4, take(w)); if (c) rum.push({ navn, antal: c }); }
  const beds = n.vaer || n.sove + n.born || (x.m2 ? Math.max(1, Math.round((x.m2 / (floorsIn(t) > 2 ? floorsIn(t) : 1) - 40) / 28)) : 3), master = 1, small = Math.max(0, Math.min(8, n.vaer ? n.vaer - 1 + n.born : beds - 1));
  if (master) rum.push({ navn: "Soveværelse", m2: 13.5 }); if (small) rum.push({ navn: n.born && !n.vaer ? "Børneværelse" : "Værelse", antal: small, m2: x.m2 && x.m2 / (small + 2) < 26 ? 8.5 : 10.5 });
  const got = (k) => rum.some((r) => r.navn === k); if (!got("Bad")) rum.push({ navn: "Bad" }); if (!got("Køkken-alrum")) rum.push({ navn: /(?:^| )køkken/.test(t) || (x.m2 && x.m2 < 75) ? "Køkken" : "Køkken-alrum" }); rum.push({ navn: "Stue" }); if (!x.m2 || x.m2 > 70) rum.push({ navn: "Entré" }); if ((!x.m2 || x.m2 >= 100) && !got("Bryggers")) rum.push({ navn: "Bryggers" });
  for (const r of rum) r.m2 ??= { Bad: r.antal > 1 ? 6.5 : 7, Toilet: 2.5, Bryggers: 6, Entré: 6, Kontor: 9 }[r.navn];
  const P = { navn: "", rum, tag: "gable", haeldning: 25 }; if (x.list.length >= 2) { const T = 0.4; P.bredde = Math.max(...x.list.slice(0, 2)) / 1000 - T; P.dybde = Math.min(...x.list.slice(0, 2)) / 1000 - T; }
  const floors = floorsIn(t), hvad = /lejlighed/.test(t) ? "Lejlighed" : /sommerhus/.test(t) ? "Sommerhus" : "Hus"; let note = [];
  if (floors === 2) { // egen plan på hver etage med trappe
    const tyk = applyBuild(programToModel(normalizeProgram({ rum: ["Stue"] })), {}).walls.find((w) => w.type !== "int").thickness, R = rum.filter((r) => r.navn !== "Bryggers" || /bryggers/.test(t) || !x.m2 || x.m2 >= 135), fast = x.list.length >= 2; let e = toEtager(R, { t: tyk, ...(fast ? { bredde: Math.max(...x.list.slice(0, 2)), dybde: Math.min(...x.list.slice(0, 2)) } : { areal: x.m2 / 2 }) });
    if (!e && x.m2 && !fast) for (let a = x.m2 + 2; a <= x.m2 * 1.45 && !e; a += 2) { e = toEtager(R, { t: tyk, areal: a / 2 }); if (e) e.note.unshift(`Trappe og rum kan ikke være på ${dk(x.m2, 0)} m² i to etager. Huset er tegnet på ${a} m², som er det mindste, der går op`); }
    const f = e && finish(applyBuild(e.m, {}), t, hvad); if (f) return { ...f, note: e.note }; }
  if (floors > 1) note = [floors === 2 ? "Huset er for lille til en trappe og alle rummene med egne planer. 1. sal er derfor en kopi af stueplanen uden trappe. Prøv med flere m² eller færre værelser" : "Jarvis kan kun selv lave planer til to etager. De øverste etager er kopier af stueplanen uden trappe, og skal rettes under Plan"];
  let base = normalizeProgram(P), m = husModel(base); const want = x.m2 ? x.m2 / floors : 0;
  // Arealet findes ved at give stue og køkken mere eller mindre plads; først når de er så små, de kan blive, skrumper resten
  const flex = (r) => /^(?:stue|alrum|koekken|spisestue)$/.test(r.type), least = { stue: 14, alrum: 18, koekken: 8, spisestue: 9 };
  if (want && !P.bredde) for (let i = 0; i < 25; i++) { const s = husMaal(m), diff = want - s.m2; if (Math.abs(diff) < 1) break; const sum = base.rum.filter(flex).reduce((a, r) => a + r.m2, 0), f = Math.max(0.6, Math.min(1.6, (sum + diff * 0.8) / sum)), stuck = f < 1 && base.rum.filter(flex).every((r) => r.m2 <= least[r.type] + 0.1);
    base = { ...base, rum: base.rum.map((r) => ({ ...r, m2: stuck ? (/^(?:bad|toilet)$/.test(r.type) ? r.m2 : Math.max(2, r.m2 * Math.max(0.9, want / s.m2))) : flex(r) ? Math.max(least[r.type], r.m2 * f) : r.m2 })) }; if (stuck) for (const k of Object.keys(least)) least[k] *= 0.95; m = husModel(base); }
  m = applyBuild(m, {}); const s0 = husMaal(m);
  if (P.bredde) m = stretch(m, (Math.max(...x.list.slice(0, 2)) - s0.w), (Math.min(...x.list.slice(0, 2)) - s0.d)); else if (want) m = stretch(m, (want * 1e6) / s0.d - s0.w, 0);
  const f = finish(m, t, hvad); return f && { ...f, note };
}
/** Skub målene det sidste stykke, så ydermålene passer præcist: planen strækkes dw i længden og dd i dybden (mm). */
function stretch(m, dw, dd) {
  const b = bounds(m), X = (v) => b.minX + Math.round((v - b.minX) * (1 + dw / b.w)), Y = (v) => b.minY + Math.round((v - b.minY) * (1 + dd / b.d)); if (Math.abs(dw) < 1 && Math.abs(dd) < 1 || Math.abs(dw) > b.w * 0.5) return m;
  return { ...m, walls: m.walls.map((w) => { const f = Math.abs(w.y1 - w.y2) < 1 ? 1 + dw / b.w : 1 + dd / b.d; return { ...w, x1: X(w.x1), x2: X(w.x2), y1: Y(w.y1), y2: Y(w.y2), openings: (w.openings || []).map((o) => ({ ...o, pos: Math.round(o.pos * f) })) }; }), labels: m.labels.map((l) => ({ ...l, x: X(l.x), y: Y(l.y) })), rooms: undefined, plan: undefined };
}
const floorsIn = (t) => { const m = /(\d+) (?:etager|etage|plan)(?!\p{L})/u.exec(t.replace(/(\p{L}+)(?= (?:etager|plan))/gu, (w) => ORD[w] ?? w)); return m ? lim(+m[1], 1, 3) : 1; };
/** Husets ydermål i hele cm (14.290 i stedet for 14.289): huset strækkes højst 5 mm, så tegningerne får mål, der kan bygges efter. */
export function heleYdermaal(m) {
  const W = (m.walls || []).filter((w) => w.type !== "int"); if (!W.length) return m; const T = W[0].thickness || 300, X = W.flatMap((w) => [w.x1, w.x2]), Y = W.flatMap((w) => [w.y1, w.y2]), x0 = Math.min(...X), y0 = Math.min(...Y), w = Math.max(...X) - x0, d = Math.max(...Y) - y0;
  const fx = (Math.round((w + T) / 10) * 10 - T) / (w || 1), fy = (Math.round((d + T) / 10) * 10 - T) / (d || 1); if (Math.abs(w * fx - w) < 0.5 && Math.abs(d * fy - d) < 0.5) return m;
  const r = (v, o, f, hi) => (Math.abs(v - o) < 0.01 ? v : Math.abs(v - hi) < 0.01 ? o + (hi - o) * f : Math.round(o + (v - o) * f)), x = (v) => r(v, x0, fx, x0 + w), y = (v) => r(v, y0, fy, y0 + d);
  return { ...m, walls: m.walls.map((q) => ({ ...q, x1: x(q.x1), x2: x(q.x2), y1: y(q.y1), y2: y(q.y2) })) };
}
function finish(m, t, navn) { m = m.levels?.length || m.annex ? m : heleYdermaal(m); const f = floorsIn(t); if (f > 1) m = { ...m, floors: f }; const r = /fladt tag/.test(t) ? "fladt" : /valmtag/.test(t) ? "valmtag" : /ensidig/.test(t) ? "ensidig" : ""; if (r) m = applyOp(m, { op: "tag", type: r }).m || m; if (!m.walls?.length || validateModel(m).errors?.length) return null; return { m, navn, tekst: husFacts(m, navn) }; }
export function husFacts(m, navn = "Huset") { const s = husMaal(m), f = floorsOf(m), r = Array.from({ length: m.levels ? f : 1 }, (_, k) => namedRooms(levelView(m, k)).filter((x) => !/gang|trappe|repos/i.test(x.name || "")).length).reduce((a, b) => a + b, 0); return `${navn}: ${dk(s.w / 1000)} × ${dk(s.d / 1000)} m, ${dk(s.m2 * f, 1)} m²${f > 1 ? ` på ${f} etager` : ""}${r > 1 ? `, ${r} rum` : ""}`; }

/** Ret huset uden AI: "gør stuen 5 meter bred", "sæt et vindue i badet mod nord", "fladt tag" → handlinger til cad-ops eller null. Ren funktion. */
export function husOps(text, m) {
  const t = clean(text), x = parseMaal(text, { hus: true }), rooms = namedRooms(m); let r;
  const names = [...new Set(rooms.map((q) => q.navn))].sort((a, b) => b.length - a.length), low = (s) => s.toLowerCase();
  // rum nævnt i sætningen, i den rækkefølge de siges
  let rest = t; const hits = []; for (const n of names) { const a = low(n), base = a.replace(/ \d+$/, ""), at = [a, base, base.replace(/[- ]alrum$/, ""), base.replace(/^køkken-/, "")].map((k) => new RegExp(`(?<!\\p{L})${k.replace(/[-]/g, "[- ]?")}(?:ets|ens|et|en|ns|ts|t|n|s)?(?!\\p{L}| \\d(?! ?(?:m|cm|mm)))`, "u").exec(rest)).find(Boolean); if (at) { hits.push([at.index, n]); rest = rest.slice(0, at.index) + "#".repeat(at[0].length) + rest.slice(at.index + at[0].length); } }
  if (!hits.length) { const al = [["køkken(?:et)?", /køkken/i], ["bad(?:et|eværelset|eværelse)?", /bad/i], ["stue(?:n)?", /stue/i], ["soveværelse(?:t)?", /sove/i]].find(([w, q]) => new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, "u").test(t) && names.some((n) => q.test(n))); if (al) hits.push([t.search(new RegExp(al[0], "u")), names.find((n) => al[1].test(n))]); }
  const R = hits.sort((a, b) => a[0] - b[0]).map((h) => h[1]), side = (/(?<!\p{L})(nord|syd|øst|vest)(?:en|over|på|lige|væg|væggen|siden|facaden)?(?!\p{L})/u.exec(t) || [])[1], one = rooms.length === 1 ? rooms[0].navn : "", room = R[0] || (/(?<!\p{L})(?:den|det|huset|rummet|carporten|garagen|skuret|annekset)(?!\p{L})/u.test(t) ? one : "");
  if ((r = /^(?:kald|omdøb) (.+?) (?:for|til) (.+)$/.exec(t)) && R[0]) return [{ op: "omdoeb", rum: R[0], til: cap(r[2]) }];
  // Etager: "læg en etage ovenpå med tre værelser og bad", "byg en 1. sal", "gør huset til ét plan", "lav en ny plan til 1. sal"
  const sal = /(?<!\p{L})(?:1\.? ?|første ?)sal(?:en)?(?!\p{L})/u.test(t);
  if ((/etage|(?:i|til) (?:et|ét|\d) plan(?!\p{L})/u.test(t) || (sal && !/vindue|dør|væg|møbl|indret/.test(t))) && /^\d|gør|lav|skal|byg|tilføj|sæt|læg|med|fjern|slet/.test(t)) {
    const f = floorsOf(m), T = t.replace(/(\p{L}+)(?= (?:\p{L}+ )?(?:etage|plan|værelse|bad|kontor|toilet|sove))/gu, (w) => (Number.isInteger(ORD[w]) ? ORD[w] : w)), tal = (re) => { const q = new RegExp(`(\\d+) (?:\\p{L}+ )?(?:${re})`, "u").exec(T); return q ? +q[1] : new RegExp(re, "u").test(T) ? 1 : null; }, vaer = tal("værelse|soveværelse|børneværelse"), bad = /uden (?:et )?bad/.test(T) ? 0 : tal("bad|toilet"), kontor = tal("kontor"), oensk = { ...(vaer ? { vaer } : {}), ...(bad != null ? { bad } : {}), ...(kontor ? { kontor } : {}) };
    const bort = /mindre|fjern|slet/.test(t), nyplan = /(?:ny|egen|anden|andre) (?:plan|rum|indretning)|planen? (?:til|på|af) (?:1|første)|læg (?:1|første).* om/.test(t) && !bort, antal = bort ? Math.max(1, f - 1) : nyplan ? 2 : sal ? 2 : /(?:mere|ekstra|ovenpå|etage til|tilføj|ny etage|en etage|1 etage)/.test(T) && !/til 1 plan|i 1 plan|til [23] etager|i [23] etager/.test(T) ? f + 1 : floorsIn(t.replace(/(?:et|ét) plan/, "1 plan"));
    return [{ op: "etager", antal, ...(antal > 1 ? oensk : {}), ...(nyplan ? { nyplan: true } : {}) }]; }
  if ((r = /fladt tag|sadeltag|valmtag|ensidig\w* tag|taget (?:fladt|ensidigt)/.exec(t)) && !/vis|skjul|fjern/.test(t)) { const g = /(\d+) ?(?:grader|°)/.exec(t); return [{ op: "tag", type: /flad/.test(r[0]) ? "fladt" : /valm/.test(r[0]) ? "valmtag" : /ensid/.test(r[0]) ? "ensidig" : "sadeltag", ...(g ? { haeldning: +g[1] } : {}) }]; }
  if ((r = /(?:tag|hældning).*?(\d+) ?(?:grader|°)/.exec(t))) return [{ op: "tag", haeldning: +r[1] }];
  if (/(?:væg|loft|rum)s?højde|loftet|til loftet/.test(t) && (x.one || x.h)) return [{ op: "vaeghoejde", mm: x.h || x.one }];
  if (/^(?:indret|møblér|møbler)/.test(t)) return [{ op: "indret", ...(R[0] ? { rum: R[0] } : {}) }]; if (/^(?:ryd|fjern) (?:alle )?møbler/.test(t)) return [{ op: "ryd_moebler", ...(R[0] ? { rum: R[0] } : {}) }];
  if (/^(?:fjern|slet|riv)/.test(t) && /væg/.test(t) && R.length >= 2) return [{ op: "fjern_vaeg", mellem: R.slice(0, 2) }];
  if (/^(?:fjern|slet)/.test(t) && /vindue|dør/.test(t) && room) return [{ op: "fjern_aabning", rum: room, type: /vindue/.test(t) ? "vindue" : "doer", ...(side ? { side } : {}), ...(/alle|vinduerne|dørene/.test(t) ? { alle: true } : {}) }];
  if (/væg/.test(t) && /flyt|ryk|skub/.test(t) && room && side && x.one) return [{ op: "flyt_vaeg", rum: room, side, mm: (/(?<!\p{L})ind(?!\p{L})|mindre|indad/u.test(t) ? -1 : 1) * x.one }];
  if (/(?:sæt|tilføj|lav|indsæt|giv|put|kom)/.test(t) && /vindue|dør/.test(t)) { const b = x.w || x.one || x.list[0], door = /dør/.test(t) && !/vindue/.test(t); if (door && R.length >= 2) return [{ op: "doer", mellem: R.slice(0, 2), ...(b ? { bredde: b } : {}) }]; if (room) return Array.from({ length: Math.min(4, +(/(\d+) vinduer/.exec(t.replace(/(\p{L}+)(?= vinduer)/gu, (w) => ORD[w] ?? w)) || [])[1] || 1) }, () => ({ op: door ? "doer" : "vindue", rum: room, ...(side ? { side } : {}), ...(b ? { bredde: b } : /terrassedør/.test(t) ? { bredde: 1800 } : {}), ...(x.h ? { hoejde: x.h } : {}) })); }
  if (/(?:sæt|stil|tilføj|put)/.test(t) && R[0]) { const k = Object.entries(CATALOG).find(([key, c]) => [key, low(c.navn)].some((n) => new RegExp(`(?<!\\p{L})${n.replace(/[(].*/, "").trim()}(?:en|et)?(?!\\p{L})`, "u").test(t))); if (k) return [{ op: "moebel", rum: R[0], type: k[0] }]; }
  if ((r = /^(?:gør|lav) .*?(bredere|større|længere|smallere|mindre|dybere)/.exec(t)) && room) { const mm = (x.one || x.w || x.d || 500) * (/smal|mindre/.test(r[1]) ? -1 : 1); return [{ op: "flyt_vaeg", rum: room, side: side || (/dyb/.test(r[1]) ? "nord" : "øst"), mm }]; }
  if (/^(?:gør|lav|sæt|ret|udvid|\S+ skal)/.test(t) && room && (x.w || x.d || x.list.length >= 2 || x.m2)) {
    const q = findRoom(rooms, room), whole = room === one && !R.length; let w = x.list[0] || x.w || 0, d = x.list[1] || x.d || 0;
    if (whole || (one && /carport|garage|skur|anneks/i.test(one))) { const s = husMaal(m); return [...(w && w !== s.w ? [{ op: "flyt_vaeg", rum: room, side: "øst", mm: w - s.w }] : []), ...(d && d !== s.d ? [{ op: "flyt_vaeg", rum: room, side: "nord", mm: d - s.d }] : [])]; }
    if (x.m2 && !w && !d && q) w = Math.round((x.m2 * 1e6) / (q.bbox.y1 - q.bbox.y0));
    return [{ op: "stoerrelse", rum: room, ...(w ? { bredde: w } : {}), ...(d ? { dybde: d } : {}) }];
  }
  if ((r = /^(?:tilføj|læg|lav|sæt|byg) (?:en |et |1 )?(?:ekstra |nyt |ny |mere )?(værelse|børneværelse|soveværelse|bad|badeværelse|kontor|toilet|bryggers|spisestue|udestue|depot)(?: mere| til| ekstra)?(?: på .*)?$/u.exec(t))) return [{ op: "nyt_rum", navn: cap(r[1]), m2: x.m2 || 0 }];
  if (/^(?:tilføj|lav|sæt|byg) .*(terrasse|indkørsel)/.test(t)) return [{ op: /terrasse/.test(t) ? "terrasse" : "indkoersel", ...(side ? { side } : {}), ...(x.list.length >= 2 ? { bredde: x.list[0], dybde: x.list[1] } : {}), ...(R[0] ? { rum: R[0] } : {}) }];
  return null;
}
/** Er planen præcis den, rumprogrammet giver? (Så kan der lægges rum til, uden at noget rettet i hånden går tabt.) */
const urørt = (m) => { try { const key = (q) => q.walls.length + "|" + q.walls.map((w) => (w.openings || []).length).join(); return !!m.program?.rum?.length && key(m) === key(programToModel(normalizeProgram(m.program))); } catch { return false; } };
/** Udfør husOps. → { m, gjort, fejl } */
export function runHus(m, ops) {
  const gjort = [], fejl = [];
  for (const op of ops) {
    if (op.op === "nyt_rum") { if (m.levels) { fejl.push("Jeg kan ikke lægge et ekstra rum til et hus i to etager endnu. Beskriv huset igen med det ekstra rum, eller del et rum under Plan."); continue; } if (!urørt(m)) { fejl.push("Der er rettet i huset i hånden, så jeg kan ikke lægge et rum til uden at lave planen om. Sig “ret huset selv” for at gøre det i Tegning."); continue; }
      const type = Object.keys(ROOM_TYPES).find((k) => ROOM_TYPES[k].navn.toLowerCase() === op.navn.toLowerCase()), p = { ...m.program, bredde: 0, dybde: 0, rum: [...m.program.rum, { navn: op.navn, ...(type ? { type } : {}), ...(op.m2 ? { m2: op.m2 } : {}) }] }, n = husSomFoer(normalizeProgram(p), m); m = { ...applyBuild(n, m.build || {}), roof: m.roof, wallHeight: m.wallHeight, ...(m.floors ? { floors: m.floors } : {}), ...(m.meta || n.meta ? { meta: { ...(m.meta || {}), retning: n.meta?.retning } } : {}) }; gjort.push(`${op.navn} lagt til – huset er nu ${dk(husMaal(m).m2, 1)} m²`); continue; }
    const r = applyOp(m, op); if (r.fejl) fejl.push(r.fejl); else { m = r.m; gjort.push(r.tekst); }
  }
  return { m, gjort, fejl };
}
/** Planen til skærmen: store rumnavne, m² og de vigtigste mål i meter, så den kan læses på en telefon. (Den fulde tegning er sheetSVG.) */
export function husSVG(m) {
  const b = outerBox(m), fs = Math.max(230, Math.max(b.w, b.d) * 0.031), g = fs * 4.3, o = [], n0 = (v) => Math.round(v), P = ([x, y]) => `${n0(x)},${n0(-y)}`, rooms = namedRooms(m);
  const T = (x, y, s, t, f = "#e8f6ff", w = 600, rot = false) => o.push(`<text ${rot ? `transform="translate(${n0(x)} ${n0(-y)}) rotate(-90)"` : `x="${n0(x)}" y="${n0(-y)}"`} font-size="${n0(s)}" font-weight="${w}" text-anchor="middle" fill="${f}">${E(t)}</text>`);
  for (const r of rooms) o.push(`<rect x="${n0(r.bbox.x0)}" y="${n0(-r.bbox.y1)}" width="${n0(r.bbox.x1 - r.bbox.x0)}" height="${n0(r.bbox.y1 - r.bbox.y0)}" fill="${/bad|toilet|bryggers/i.test(r.navn) ? "rgba(79,195,247,.16)" : /gang|entr/i.test(r.navn) ? "rgba(160,190,220,.07)" : "rgba(255,190,120,.10)"}"/>`);
  if (m.items?.length) o.push(`<g fill="none" stroke="#7fa6bf">${m.items.map((t) => symbolSVG(t, { sw: fs * 0.05 })).join("")}</g>`);
  for (const w of m.walls) { let q; try { q = wallGeom(w); } catch { continue; } const t = (w.thickness || 108) / 2, e = w.type === "ext" ? t : 0, at = (d, s) => { const [x, y] = along(w, d, q); return [x + q.nx * s, y + q.ny * s]; }; let c = -e; const seg = (a, z) => { if (z - a > 1) o.push(`<polygon points="${[at(a, t), at(z, t), at(z, -t), at(a, -t)].map(P).join(" ")}" fill="${w.type === "ext" ? "#dff3ff" : "#8fb9d2"}"/>`); }; for (const x of [...(w.openings || [])].sort((p, r) => p.pos - r.pos)) { seg(c, x.pos - x.width / 2); c = x.pos + x.width / 2; } seg(c, q.len + e); }
  const L = plan2d(m); for (const [k, c] of [["windows", "#4fc3f7"], ["doors", "#ffd166"]]) for (const l of L[k]) o.push(`<polyline points="${l.map(P).join(" ")}" fill="none" stroke="${c}" stroke-width="${n0(fs * 0.09)}"/>`);
  for (const r of rooms) { const w = r.bbox.x1 - r.bbox.x0, d = r.bbox.y1 - r.bbox.y0, x = r.lx ?? (r.bbox.x0 + r.bbox.x1) / 2, y = r.ly ?? (r.bbox.y0 + r.bbox.y1) / 2, tall = d > w * 1.7 && w < r.navn.length * fs * 0.5, room = tall ? d : w, s = Math.max(fs * 0.5, Math.min(fs * 1.05, (room * 0.92) / (r.navn.length * 0.58))), a = `${dk(r.area, 1)} m²`;
    if (tall) { T(x - s * 0.1, y, s, r.navn, undefined, 700, true); if (w > s * 2.6) T(x + s * 1.1, y, s * 0.82, a, "#a9d5ec", 500, true); } else { T(x, y + (d > s * 2.4 ? s * 0.15 : -s * 0.35), s, r.navn, undefined, 700); if (d > s * 2.4) T(x, y - s * 1.0, s * 0.82, a, "#a9d5ec", 500); } }
  for (const c of dimChains(m)) { if (c.level === 1 || (c.level === 2 && !/[SW]/.test(c.side)) || (c.level === 3 && !/[SW]/.test(c.side))) continue; const hor = c.side === "S", off = fs * (c.level === 2 ? 1.5 : 3.1), at = hor ? b.minY - off : b.minX - off, pts = c.pts, Q = (v) => (hor ? [v, at] : [at, v]);
    o.push(`<polyline points="${P(Q(pts[0]))} ${P(Q(pts.at(-1)))}" stroke="#ffd166" stroke-width="${n0(fs * 0.05)}" fill="none"/>`); for (const v of pts) { const [x, y] = Q(v), k = fs * 0.22; o.push(`<line x1="${n0(x - k)}" y1="${n0(-y + k)}" x2="${n0(x + k)}" y2="${n0(-y - k)}" stroke="#ffd166" stroke-width="${n0(fs * 0.07)}"/>`); }
    for (let i = 1; i < pts.length; i++) { const v = pts[i] - pts[i - 1]; if (v < fs * 2.3) continue; const [x, y] = Q((pts[i] + pts[i - 1]) / 2), t = dk(v / 1000), s = fs * (c.level === 3 ? 0.95 : 0.74); if (hor) T(x, y + fs * 0.28, s, t, "#ffe3a3", 600); else T(x - fs * 0.28, y, s, t, "#ffe3a3", 600, true); } }
  const x0 = n0(b.minX - g), y0 = n0(-b.maxY - fs * 0.9), W = n0(b.w + g + fs * 0.9), H = n0(b.d + g + fs * 0.9);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, -apple-system, sans-serif" role="img" aria-label="${E(husFacts(m))}">${o.join("")}</svg>`;
}
export const husTal = (m) => { try { const e = estimate(m); return { ...husMaal(m), vinduer: e.windows, doere: e.doors, tag: e.roofArea }; } catch { return husMaal(m); } };
export { bounds };
