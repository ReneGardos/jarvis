// 3D-modeller med ord: "lav en 3D-model af en raket", "en telefonholder, jeg kan printe", "gør den 12 cm høj", "sæt en fod på".
// Det meste sker uden AI. Resten bygger AI'en af de samme dele (form3d.js). Rene funktioner (tests/form3d.test.js).
import { FIGURER, figur, figurNavn } from "./form3d-figur.js";
import { boundsOf, cleanForm, compile, tightBounds } from "./form3d.js";
import { FORMS, FORM_NAMES, formName, formOf } from "./form3d-lib.js";
import { clean, parseMaal, tingIn } from "./maal.js";
import { parseOps, partialList, wantsLetters } from "./sketch.js";
import { LIB } from "./sketch-lib.js";

export const FARVE = { rød: "#d8332f", blå: "#2f7fd0", grøn: "#3f9f56", gul: "#ffd23f", orange: "#f58220", lilla: "#8a4fc0", sort: "#2a2e33", hvid: "#f4f6f8", grå: "#9aa4ad", brun: "#8a5a38", pink: "#ee6fa5", lyserød: "#f4a3bd", lyseblå: "#7cc4ee", mørkeblå: "#1f3f7a", mørkegrøn: "#23683a", lysegrøn: "#8fce7a", turkis: "#2fb8b0", guld: "#d9a934", sølv: "#c3cad0", beige: "#dcc7a1" };
const stemF = (w) => Object.keys(FARVE).find((k) => w === k || w === k + "t" || w === k + "e" || w === k + "dt" || (k === "sølv" || k === "guld") && w.startsWith(k)) || "";
/** Farven i sætningen: { navn, farve } eller null. Ren funktion. */
export const colorIn = (t) => { for (const w of clean(t).split(/[ -]/)) { const k = stemF(w); if (k) return { navn: k, farve: FARVE[k] }; } return null; };
const DO = "(?:lav|tegn|design|byg|modellér|modeller|konstruér|konstruer|print|udprint|3d-?print|opret|vis|giv|find|træk|skab|form)(?: mig)?";
const PRINT = /3d-?\s?print\p{L}*|(?:kan |skal |til at |og |vil |klar til |få |at )(?:jeg |den |det |vi |blive )?(?:kan |kunne |skal )?print\p{L}*|print(?:e|er|es|et)?(?: ud| på| i)|^(?:udprint|print)(?!\p{L})/iu;
const TRE = /(?<!\p{L})3 ?-? ?d(?:-| )?(?:model\p{L}*|figur\p{L}*|tegning\p{L}*|print\p{L}*|ting|objekt\p{L}*|skulptur\p{L}*|udgave\p{L}*)?(?!\p{L})/iu;
// ting, man næsten altid vil have som en ting og ikke som en tegning
const BRUG = new Set(["vase", "krus", "skål", "æske", "penneholder", "telefonholder", "krog", "nøglering", "tandhjul", "skakbrik"]);
const NYTTE = /(?:\p{L}*holder|\p{L}*stander|\p{L}*beslag|\p{L}*krog|\p{L}*knage|\p{L}*figur|\p{L}*vedhæng|\p{L}*adapter|\p{L}*bøsning|\p{L}*klips|\p{L}*clips|\p{L}*prop|\p{L}*greb|\p{L}*hætte|\p{L}*afstandsstykke|\p{L}*kageform|\p{L}*udstikker|\p{L}*æske|\p{L}*boks|\p{L}*bakke|\p{L}*organizer|\p{L}*statuette|\p{L}*skulptur|\p{L}*terning|\p{L}*pyramide|\p{L}*kugle|\p{L}*cylinder)$/iu;
/**
 * Beder han om en rigtig 3D-model? → { what, said, name (færdig model), rest, print } eller null. Ren funktion.
 * "tegn en raket" er stadig en tegning; "tegn en raket i 3D", "lav en 3D-figur af en hund" og "lav en telefonholder" er modeller.
 */
export function wantsForm(text) {
  const said = String(text || "").trim(), t = clean(said).replace(/3 ?-? ?d(?!\p{L})/gu, "3d").replace(/^(?:hey |ok )?jarvis /, ""), v = new RegExp(`^${DO} `, "u").exec(t); if (!v) return null;
  const tre = TRE.test(t), print = PRINT.test(t), byg = /^(?:lav|design|byg|model|konstru|print|udprint|3d|opret|skab|form)/.test(t), tegn = /^(?:tegn|vis|giv|find|træk)/.test(t); if (/^(?:vis|find|træk)/.test(t) && !tre) return null;
  if (/^(?:print|udprint)(?: mig)? (?:den|det|dem|denne|dette|modellen|figuren|tegningen|dokumentet|pdf\p{L}*|grafen|regning\p{L}*|faktura\p{L}*|det hele|siden|filen)(?: |$)/u.test(t)) return null;
  if (/(?<!\p{L})(?:den|det|grafen|tegningen|billedet|huset|tingen) (?:om |over )?(?:til|i|som) (?:en |et )?3d/u.test(t) || /(?:graf|diagram|plantegning|kvadratmeter|m2|adresse|mit hus|hologram|film|video|hjemmeside)/u.test(t)) return null;
  let q = t.slice(v[0].length).replace(/(?:,? (?:som |der |så )?(?:jeg |vi |den |det )?(?:kan |skal |vil |kunne |til at )(?:kan |kunne |blive )?(?:3d-?)?print\p{L}*(?: ud)?(?: (?:på|i|med) (?:min |en |min egen )?(?:3d-? ?)?print\p{L}*)?|,? klar til (?:3d-?)?print\p{L}*|,? til (?:min |en )?(?:3d-? ?)?print\p{L}*| i 3 ?d(?!\p{L})| som (?:en )?3 ?d(?:-?\p{L}+)?)/gu, "");
  // "en rød 3D-figur af en hund" → "en rød hund"
  q = q.replace(/^(en |et |min |mit |nogle )?((?:(?!3d|figur|model)\p{L}+ )*?)(?:3d-? ?(?:print|model|figur|tegning|objekt|skulptur|udgave|ting)?\p{L}*|figur|model|skulptur)(?= |$)(?: (?:af|med|over|som|på|der ligner|til)(?= ))?(?: (en|et)(?= ))?/u, (x, art, adj, art2) => `${art2 || art || ""} ${adj || ""}`.trim()).replace(/\s+/g, " ").trim();
  if (!q || /^(?:en|et|min|mit|3d|model|figur)$/u.test(q)) return tre && /model|figur|print|ting|objekt/.test(t) ? { what: "", said, name: "", rest: "", print } : null;
  const m = /^((?:en|et|min|mit|to|tre|fire|nogle|\d+) )?((?:(?:lille|stor|stort|flot|flotte|sej|sejt|ny|nyt|sød|sødt|sjov|rigtig|rigtigt|hul|rund|\p{L}+) )*?)(\p{L}[\p{L}-]*)(?= (?:på|med|der|som|til|i|af|over|hvor|uden|og|ved|fra|\d)|$)(.*)$/u.exec(q); if (!m) return null;
  let head = m[3], name = formName(head) || figurNavn(head); const adj = m[2].trim().split(" ").filter(Boolean), rest = m[4].trim(), many = /^(?:to|tre|fire|nogle|[2-9])/.test(m[1] || "");
  const known = name && !many; if (tingIn(head) && !name) return null;                                                // reol, bord …: byggetegning med stykliste
  if (!tre && !print && !(byg && (BRUG.has(name) || !name && NYTTE.test(head) && (m[1] || adj.length)))) return null;
  // farver og størrelser klares selv; andet ("med tre motorer") er et ønske til AI'en bagefter
  const extra = clean(rest).replace(/(?:på |ca |cirka )*\d+(?:\.\d+)? ?(?:mm|millimeter|cm|centimeter|m|meter)?(?: ?(?:gange|x|×|på) ?\d+(?:\.\d+)? ?(?:mm|millimeter|cm|centimeter)?)*(?: (?:i )?(?:høj|højt|højde|højden|bred|bredt|bredde|bredden|lang|langt|længde|længden|dyb|dybt|dybde))?/gu, "").replace(/^(?:og|med|på|i) *$/, "").replace(/\s+/g, " ").trim();
  const fremmed = adj.filter((w) => !stemF(w) && !/^(?:lille|stor|stort|flot|flotte|sej|sejt|ny|nyt|sød|sødt|sjov|sjovt|rigtig|rigtigt|detaljeret|pæn|pænt|fin|fint|simpel|enkel|enkelt)$/.test(w));
  return { what: q, said, name: known ? name : "", head, rest: known ? [fremmed.join(" "), extra].filter(Boolean).join(" ").trim() : "", print };
}

// ---------- Størrelse ----------
const mål = new WeakMap(), kasse = (spec) => { let b = mål.get(spec); if (!b) mål.set(spec, (b = tightBounds(compile({ ...spec, parts: spec.parts.filter((p) => p.type !== "text") })))); return b; };
/** Bredde, dybde og højde i mm. Ren funktion. */
export const dimsOf = (spec) => kasse(spec).size;
export const scaleP = (p, k) => { const o = { ...p }, M = (v) => (Array.isArray(v) ? v.map(M) : +(v * k).toFixed(3)); for (const f of ["size", "at", "o", "a", "b", "r", "r2", "R", "h", "edge", "blend", "hollow", "points", "pitch", "celle", "radii", "dybde", "moenster", "tegnstr", "tegnz"]) if (o[f] != null) o[f] = M(o[f]); if (o.row) o.row = [o.row[0], ...M(o.row.slice(1))]; return o; };
/** Hele modellen større eller mindre. Ren funktion. */
export const scaleForm = (spec, k) => ({ ...spec, parts: spec.parts.map((p) => scaleP(p, k)) });
const LIM = [3, 1000];
/** Til bestemte mål i mm. Ét mål: resten følger med. Flere mål: hver led for sig. Ren funktion. */
export function sizeForm(spec, { w = 0, d = 0, h = 0, one = 0, list = [] } = {}) {
  if (list.length === 3) [w, d, h] = list; else if (list.length === 2) [w, d] = list;
  if (spec.kind === "æske" && (w || d || h)) { const s0 = spec.box || [70, 50, 34], c = [w || s0[0], d || s0[1], h || s0[2]].map((v) => Math.min(400, Math.max(12, v))), k = boxParts(...c, spec.parts); return { ...spec, box: c, parts: k }; }
  let s = dimsOf(spec); if (one) { const i = s.indexOf(Math.max(...s)); [w, d, h] = [0, 1, 2].map((j) => (i === j ? one : 0)); }
  const want = [w, d, h].map((v) => (v ? Math.min(LIM[1], Math.max(LIM[0], v)) : 0)), n = want.filter(Boolean).length; if (!n) return spec;
  if (n === 1) { const i = want.findIndex(Boolean); return scaleForm(spec, want[i] / s[i]); }
  const base = spec.s || [1, 1, 1]; return { ...spec, s: base.map((v, i) => +(want[i] ? (v * want[i]) / s[i] : v).toFixed(4)) };
}
/** Æske med låg i præcise udvendige mål: 2,4 mm vægge og 0,3 mm luft til låget. */
function boxParts(w, d, h, old) {
  const c1 = old.find((p) => p.name === "æske")?.color || "#4b8fd1", c2 = old.find((p) => p.name === "låg")?.color || "#ffd23f", t = 2.4, x = w / 2 + 5, r = Math.min(3, w / 5, d / 5), b = (name, size, at, color, o = {}) => ({ type: "box", name, size, at, color, ...o });
  return cleanForm([b("æske", [w, d, h], [-x, 0, h / 2], c1, { r }), b("hulrum", [w - 2 * t, d - 2 * t, h + 4], [-x, 0, h / 2 + t + 2], c1, { r: Math.max(0, r - 1), cut: true }), b("låg", [w, d, 4], [x, 0, 2], c2, { r: Math.min(1.6, r) }), b("låg", [w - 2 * t - 0.6, d - 2 * t - 0.6, 7], [x, 0, 5.5], c2, { r: Math.max(0.4, r - 1.2) }), b("hulrum", [w - 4 * t - 0.6, d - 4 * t - 0.6, 8], [x, 0, 8], c2, { r: Math.max(0.2, r - 1.6), cut: true })]);
}
/** "… med navnet René", "… hvor der står Hej" → teksten, der skal på – med store og små bogstaver, som de blev sagt. Ren funktion. */
export const textIn = (said) => /(?:med (?:mit |vores |hans |hendes )?(?:navn(?:et)?|tekst(?:en)?|ordet)|(?:hvor )?der står|med ordene) ["“]?([\p{L}\d][\p{L}\d &.!-]{0,22}?)["”]?(?= på(?: |$)|,|[.!?]?$)/iu.exec(String(said || "").trim())?.[1]?.trim() || "";
/** Den færdige model fra biblioteket med farve og størrelse – eller null. Ren funktion. */
export function formFromWords(w) {
  const fg = figurNavn(w?.head) || figurNavn(w?.name); if (!w?.name && !fg) return null; const c = colorIn(w.what), spec = fg ? figur(fg, c ? { farve: c.farve } : {}) : formOf(w.name, { color: c?.farve || "" }), head = w.head.replace(/^\p{L}/u, (x) => x.toUpperCase()); spec.navn = head; spec.parts = cleanForm(spec.parts);
  const x = parseMaal(w.what), small = /(?:^| )lille /.test(w.what + " "), big = /(?:^| )(?:stor|stort) /.test(w.what + " "); return x.list.length || x.w || x.d || x.h || x.one ? sizeForm(spec, x) : small || big ? scaleForm(spec, small ? 0.6 : 1.5) : spec;
}

/** En tegning med kendte ting ("raket", "hus2") → de rigtige 3D-modeller, stillet ved siden af hinanden. null, når noget er ukendt. Ren funktion. */
export function formFromScene(scene) {
  const names = Object.keys(scene?.objects || {}); if (!names.length || names.length > 5 || scene.acts?.length || scene.shapes.some((s) => !s.group)) return null; const L = [];
  for (const n of names) { const base = n.replace(/\d+$/, ""), k = formName(base); if (!k) return null; const lib = LIB[k] || LIB[base], mine = scene.shapes.filter((s) => s.group === n), main = lib && mine.find((s) => lib.main.includes(s.id.replace(/\d+$/, "")) || lib.main.includes(s.id)), std = lib?.parts.find((p) => lib.main.includes(p.id))?.fill; if (lib && mine.some((s) => !lib.parts.some((p) => p.id === s.id || p.id === s.id.replace(/\d+$/, "") || s.id.startsWith(p.id)))) return null; const spec = formOf(k, { color: main && main.fill !== std ? main.fill : "" }); spec.parts = cleanForm(spec.parts); L.push({ n, k, spec, f: scene.objects[n] }); }
  if (L.length === 1) return L[0].spec; const hmax = Math.max(...L.map((x) => x.f.h)); let x0 = 0; const parts = [];
  for (const q of [...L].sort((a, b) => a.f.x - b.f.x)) { let s = dimsOf(q.spec); const sp = scaleForm(q.spec, Math.max(0.25, q.f.h / hmax) * (110 / s[2])); s = dimsOf(sp); const b = boundsOf(compile(sp)); parts.push(...sp.parts.map((p) => ({ ...p, o: [+(x0 - b.lo[0]).toFixed(2), 0, 0] }))); x0 += s[0] + 6; }
  parts.push(...cleanForm([{ type: "box", name: "plade", size: [x0 + 4, Math.max(...L.map((q) => dimsOf(q.spec)[1])) + 10, 3], at: [(x0 - 6) / 2, 0, -1.2], r: 1, color: "#6fa35b" }])); return { navn: scene.title || "Model", parts: parts.slice(0, 90) };
}

// ---------- Ret med ord ----------
const FLERTAL = { øjne: "øje", øjnene: "øje", ører: "øre", ørerne: "øre", tænder: "tand", tænderne: "tand", hænder: "hånd", hænderne: "hånd", fødder: "fod", fødderne: "fod", klør: "klo", kløerne: "klo" };
/** "finnerne" → numrene på de dele, der hedder finne. Ren funktion. */
export function partsNamed(spec, word) {
  let w = FLERTAL[word] || word; const all = spec.parts.map((p, i) => [String(p.name || "").toLowerCase(), i]).filter(([n]) => n), hit = (x) => all.filter(([n]) => n === x).map(([, i]) => i);
  for (const s of ["", "erne", "ene", "ne", "en", "et", "er", "r", "e", "n", "t"]) if (w.endsWith(s) && w.length - s.length >= 2) { const h = hit(w.slice(0, w.length - s.length)); if (h.length) return h; } const y = w.replace(/(.)\1(?:en|et|er|erne|e)$/, "$1"); const h2 = hit(y); if (h2.length) return h2;
  return all.filter(([n]) => n.length > 3 && w.length > 3 && (n.endsWith(w.replace(/(?:erne|en|et|er|ne|n|t)$/, "")) || w.startsWith(n) && w.length - n.length < 5)).map(([, i]) => i);
}
const cmT = (v) => String(+(v / 10).toFixed(1)).replace(".", ",");
/** Ret modellen uden AI → { spec, tekst } eller null. Ren funktion. */
export function editForm(spec, text) {
  if (!spec?.parts?.length) return null; const t = clean(text).replace(/^(?:og |så |kan du |vil du |prøv at )+/, ""), x = parseMaal(t); let m;
  const done = (s, tekst) => ({ spec: { ...s, live: undefined }, tekst }), den = "(?:den|det|modellen|figuren|tingen|" + String(spec.navn || "x").toLowerCase().replace(/[^\p{L}]/gu, "") + "(?:en|et|n|t)?)";
  // relative mål: "2 cm højere"
  if ((m = /(\d+(?:\.\d+)?) ?(mm|millimeter|cm|centimeter)? (bredere|længere|smallere|kortere|dybere|højere|lavere|større|mindre)/.exec(t))) { const s = dimsOf(spec), i = /høj|lav/.test(m[3]) ? 2 : /dyb/.test(m[3]) ? 1 : /stør|mind/.test(m[3]) ? s.indexOf(Math.max(...s)) : 0, v = m[1] * (/^m/.test(m[2] || "") ? 1 : 10) * (/smal|kort|lav|mind/.test(m[3]) ? -1 : 1), n = [...(spec.s || [1, 1, 1])], to = Math.max(3, s[i] + v); if (/stør|mind/.test(m[3])) return done(scaleForm(spec, to / s[i]), `Nu ${cmT(to)} cm`); if (spec.kind === "æske") { const b = [...(spec.box || [70, 50, 34])]; b[i] += v; return done(sizeForm(spec, { list: b }), `Nu ${b.map(cmT).join(" × ")} cm`); } n[i] = +((n[i] * to) / s[i]).toFixed(4); return done({ ...spec, s: n }, `Nu ${cmT(to)} cm ${["bred", "dyb", "høj"][i]}`); }
  if ((m = /(\d+(?:\.\d+)?) ?(?:%|procent) (større|mindre)/.exec(t))) return done(scaleForm(spec, 1 + (m[2] === "større" ? 1 : -1) * Math.min(90, +m[1]) / 100), `${m[1]} % ${m[2]}`);
  if ((m = new RegExp(`^(?:gør|lav) (?:${den} )(?:(lidt|meget|dobbelt så|halvt så|helt) )?(større|stor|mindre|lille|bredere|smallere|dybere|højere|lavere|længere|tykkere|tyndere|fladere)$`, "u").exec(t))) {
    const k0 = m[1] === "lidt" ? 1.12 : m[1] === "meget" || m[1] === "helt" ? 1.6 : /dobbelt|halvt/.test(m[1] || "") ? 2 : 1.25, down = /mindre|lille|smal|lav|tynd|flad/.test(m[2]) || m[1] === "halvt så", k = down ? 1 / k0 : k0; if (/stør|stor|mind|lille/.test(m[2])) return done(scaleForm(spec, k), down ? "Gjort mindre" : "Gjort større"); const n = [...(spec.s || [1, 1, 1])], i = /høj|lav|flad/.test(m[2]) ? 2 : /dyb|tyk|tynd/.test(m[2]) ? 1 : 0; n[i] = +(n[i] * k).toFixed(4); return done({ ...spec, s: n }, `Nu ${cmT(dimsOf({ ...spec, s: n })[i])} cm ${["bred", "dyb", "høj"][i]}`);
  }
  if (/^(?:gør|lav|den skal|det skal|modellen skal|skalér|skaler|sæt|størrelse|print|i|på|\d)/.test(t) && !/hul|fod|plade|sokkel|tekst|skriv/.test(t)) { const alene = t.replace(new RegExp(`(?:gør|lav|skal være|skal|skalér|skaler|sæt|størrelsen?|print|i alt|til|på|ca|cirka|være|${den})(?= |$)`, "gu"), " ").trim(); if ((x.list.length || x.w || x.d || x.h || x.one) && /^\d/.test(alene)) { const s = sizeForm(spec, x); return done(s, `Nu ${dimsOf(s).map(cmT).join(" × ")} cm`); } }
  // farve på det hele eller på en del
  if ((m = new RegExp(`^(?:gør|farv|mal|lav) (.+?) (?:helt )?(\\p{L}+)$`, "u").exec(t)) || (m = /^(.+?) skal være (\p{L}+)$/u.exec(t))) {
    const f = stemF(m[2]), who = m[1].replace(/^(?:den|det|de|alle) (?=\p{L})/u, ""); if (f) {
      if (new RegExp(`^${den}$|^det hele$|^hele`, "u").test(m[1])) { const main = spec.kind ? FORMS[spec.kind]?.main : null, cnt = {}; for (const p of spec.parts) if (!p.cut) cnt[p.color || ""] = (cnt[p.color || ""] || 0) + dimVol(p); const big = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; return done({ ...spec, parts: spec.parts.map((p) => (/hele/.test(m[1]) || (main?.length ? main.includes(p.name) : (p.color || "") === big) ? { ...p, color: FARVE[f] } : p)) }, `Nu er den ${f}`); }
      const ids = partsNamed(spec, who.split(" ").at(-1)); if (ids.length) return done({ ...spec, parts: spec.parts.map((p, i) => (ids.includes(i) ? { ...p, color: FARVE[f] } : p)) }, `${who[0].toUpperCase() + who.slice(1)}: ${f}`);
    }
  }
  if ((m = /^(?:fjern|slet|tag|uden|drop)(?: (?:den|det|de))? (\p{L}+)(?: (?:af|væk|fra))?$/u.exec(t))) { let ids = partsNamed(spec, m[1]); const base = String(spec.parts[ids[0]]?.name || ""); if (base.length > 3) ids = spec.parts.map((p, i) => (String(p.name || "").startsWith(base) ? i : -1)).filter((i) => i >= 0); if (ids.length && ids.length < spec.parts.length) return done({ ...spec, parts: spec.parts.filter((_, i) => !ids.includes(i)) }, `Fjernet: ${m[1]}`); }
  if ((m = new RegExp(`^(?:gør|lav) (\\p{L}+) (?:(lidt|meget) )?(større|mindre|længere|kortere|tykkere|tyndere)$`, "u").exec(t))) { const ids = partsNamed(spec, m[1]); if (ids.length) { const k0 = m[2] === "lidt" ? 1.12 : m[2] ? 1.6 : 1.3, k = /mindre|kort|tynd/.test(m[3]) ? 1 / k0 : k0; return done({ ...spec, parts: spec.parts.map((p, i) => (ids.includes(i) ? { ...scaleP(p, k), ...(p.at ? { at: p.at } : {}), ...(p.a ? { a: p.a, b: p.a.map((v, j) => +(v + (p.b[j] - v) * k).toFixed(3)) } : {}) } : p)) }, `${m[1][0].toUpperCase() + m[1].slice(1)} ${m[3]}`); } }
  // fod, øsken og tekst
  const b = () => kasse(spec), S = spec.s || [1, 1, 1], U = (v, i) => +(v / S[i]).toFixed(2);
  if (/^(?:sæt|giv|tilføj|lav|læg|put|stil) .*(?:bundplade|sokkel|fod|plade|stander|base|fødder)(?: (?:på|under|til|nedenunder).*)?$/.test(t) && !/fødder/.test(t)) { const q = b(), rund = !/firkant|plade/.test(t) || /rund/.test(t), c = colorIn(t)?.farve || "#59636c", w = q.size[0], d = q.size[1], hh = Math.max(2.4, Math.min(5, q.size[2] * 0.04)), R = Math.max(12, Math.min(Math.hypot(w, d) / 2, Math.max(w, d) * 0.54)), at = [U((q.lo[0] + q.hi[0]) / 2, 0), U((q.lo[1] + q.hi[1]) / 2, 1), U(q.lo[2] - hh * 0.5 + Math.min(1.2, hh * 0.4), 2)]; const p = rund ? { type: "cyl", name: "fod", r: U(R, 0), r2: U(R, 0), h: U(hh, 2), at, color: c, edge: U(hh * 0.25, 2) } : { type: "box", name: "fod", size: [U(w + 8, 0), U(d + 8, 1), U(hh, 2)], at, color: c, r: U(hh * 0.25, 2) }; return done({ ...spec, parts: [...spec.parts.filter((q2) => !(q2.name === "fod" && q2.auto)), { ...cleanForm([p])[0], auto: true }] }, "Nu har den en fod at stå på"); }
  if (/(?:øsken|nøglering|hul til (?:en )?(?:snor|kæde|nøgle\p{L}*)|ring til (?:en )?(?:snor|kæde)|kan hænge)/u.test(t) && !/^(?:fjern|slet)/.test(t)) { const q = b(), r = Math.max(3, Math.min(6, q.size[2] * 0.08 + 2)), flad = q.size[2] < Math.max(q.size[0], q.size[1]) * 0.3, at = flad ? [(q.lo[0] + q.hi[0]) / 2, q.hi[1] + r * 0.5, (q.lo[2] + q.hi[2]) / 2] : [(q.lo[0] + q.hi[0]) / 2, (q.lo[1] + q.hi[1]) / 2, q.hi[2] + r * 0.55]; return done({ ...spec, parts: [...spec.parts, ...cleanForm([{ type: "ring", name: "øsken", R: U(r, 0), r: U(Math.max(1.4, r * 0.36), 0), at: at.map(U), color: "#c9d1d8", ...(flad ? {} : { rot: [90, 0, 0] }) }])] }, "Der er sat en øsken på"); }
  if ((m = /^(?:skriv|sæt|put|tilføj)(?: teksten| navnet| ordet)? (.+?) (?:på|under|foran)(?: (?:den|det|foden|bunden|siden|fronten|pladen|modellen|forsiden|\p{L}+))?$/iu.exec(String(text).trim().replace(/[.!?]+$/, ""))) && !/(?:fod|plade|øsken|hul)/i.test(m[1]) && /^(?:skriv|\S+ (?:teksten|navnet|ordet))/i.test(text.trim())) {
    const say = m[1].replace(/["“”]/g, "").slice(0, 24), q = b(); if (q.size[2] < Math.max(q.size[0], q.size[1]) * 0.36 && !spec.box) { const len = Math.max(2, say.length), size = Math.max(4, Math.min(18, (q.size[0] * 0.64) / (len * 0.72))), old = spec.parts.filter((p) => p.name !== "tekst"); return done({ ...spec, parts: [...old, ...cleanForm([{ type: "text", name: "tekst", text: say, size: U(size, 0), h: 2, at: [U((q.lo[0] + q.hi[0]) / 2, 0), U((q.lo[1] + q.hi[1]) / 2, 1), U(q.hi[2] + 0.4, 2)], color: "#ffffff" }])] }, `Skrevet på: ${say}`); }
    const  hh = 4, len = Math.max(3, say.length), size = Math.max(6, Math.min(16, (Math.max(q.size[0], 40) * 1.05) / (len * 0.72))), w = Math.max(q.size[0] * 0.9, len * size * 0.78 + 8), y = q.lo[1] - size * 0.85 - 1, z = q.lo[2] + hh / 2, dyb = size * 1.7; const old = spec.parts.filter((p) => !/^(?:skilt|tekst)$/.test(p.name || ""));
    return done({ ...spec, parts: [...old, ...cleanForm([{ type: "box", name: "skilt", size: [U(w, 0), U(dyb + 6, 1), U(hh, 2)], at: [U((q.lo[0] + q.hi[0]) / 2, 0), U(y + 2, 1), U(z, 2)], r: 1, color: "#30363d" }, { type: "text", name: "tekst", text: say, size: U(size, 0), h: 3, at: [U((q.lo[0] + q.hi[0]) / 2, 0), U(y - 0.5, 1), U(z + hh / 2 + 0.6, 2)], color: "#ffd23f" }])] }, `Skrevet på: ${say}`);
  }
  if ((m = new RegExp(`^(?:drej|vend|læg|rejs|rotér|roter) ${den}(?: (\\d+) grader)?(?: (?:på |om på )?(ryggen|siden|maven|hovedet|op|ned))?`, "u").exec(t)) && (m[1] || m[2])) { const a = m[2] === "ryggen" ? [-90, 0, 0] : m[2] === "maven" ? [90, 0, 0] : m[2] === "siden" ? [0, 90, 0] : m[2] === "hovedet" ? [180, 0, 0] : [0, 0, +m[1] || 90], o = spec.turn || [0, 0, 0]; return done({ ...spec, turn: a[2] ? [o[0], o[1], (o[2] + a[2]) % 360] : a }, m[2] ? `Ligger nu på ${m[2]}` : `Drejet ${m[1] || 90}°`); }
  return null;
}
const dimVol = (p) => { const b = boundsOf(compile({ parts: [{ ...p, cut: undefined }] }, () => null).length ? compile({ parts: [{ ...p, cut: undefined }] }) : [{ lo: [0, 0, 0], hi: [0, 0, 0] }]); return b.size[0] * b.size[1] * b.size[2] * (p.mirror ? 2 : 1); };

const tid = (min) => (min < 60 ? `${Math.round(min / 5) * 5} min` : `${Math.floor(min / 60)} t${Math.round((min % 60) / 10) * 10 ? ` ${Math.min(50, Math.round((min % 60) / 10) * 10)} min` : ""}`);
/** Det vigtige om modellen på én linje. c = checkForm. Ren funktion. */
export function formFacts(spec, c) {
  const g = [`${spec.navn}: ${c.size.map(cmT).join(" × ")} cm`, `ca. ${c.gram} g`, `printtid ca. ${tid(c.minutes)}`], w = [];
  if (!c.fits) w.push("for stor til en almindelig printplade (25 cm)"); if (c.pieces > (spec.pieces || 1)) w.push(`${c.pieces} løse stykker`); if (c.support) w.push("print med støtte"); if (!c.stands) w.push("kan vælte – sig “sæt en fod på”"); else if (c.brim) w.push("brug kant (brim)");
  return `${g.join(" · ")}${w.length ? " · " + w.join(" · ") : ""}`;
}

// ---------- AI ----------
const r1 = (v) => Math.round(v * 10) / 10, A = (a) => a.map(r1).join(",");
/** Delene kort beskrevet, så AI'en kan rette i dem. Ren funktion. */
const linje = (p, i) => `${i}. ${p.name || "-"} ${p.type}${p.size != null ? ` size ${Array.isArray(p.size) ? A(p.size) : r1(p.size)}` : ""}${p.a ? ` a ${A(p.a)} b ${A(p.b)}` : ""}${p.R ? ` R ${r1(p.R)}` : ""}${p.r != null && p.type !== "ball" ? ` r ${r1(p.r)}` : ""}${p.r2 != null && p.r2 !== p.r ? ` r2 ${r1(p.r2)}` : ""}${p.h != null ? ` h ${r1(p.h)}` : ""}${p.points ? ` points ${p.points.slice(0, 12).map((q) => `[${A(q)}]`).join("")}` : ""}${p.at ? ` at ${A(p.at)}` : ""}${p.rot ? ` rot ${A(p.rot)}` : ""}${p.color ? " " + p.color : ""}${p.mirror ? " mirror" : ""}${p.copies ? ` copies ${p.copies}` : ""}${p.pitch ? ` pitch ${r1(p.pitch)}` : ""}${p.gitter ? ` gitter ${p.gitter} celle ${r1(p.celle)}` : ""}${p.overflade ? ` overflade ${p.overflade} ${r1(p.dybde)}/${r1(p.moenster)}` : ""}${p.row ? ` row ${A(p.row)}` : ""}${p.egg ? ` egg ${p.egg}` : ""}${p.taper ? ` taper ${p.taper}` : ""}${p.radii ? ` radii ${A(p.radii)}` : ""}${p.cut ? " CUT" : ""}`;
/** Delene som tekst til AI'en. Er der for mange, beskrives de vigtige (kun = numre) helt og resten kort, så numrene stadig passer. Ren funktion. */
export function describeForm(spec, kun = null, max = 5200) {
  const L = spec.parts.map(linje); if (!kun?.length && L.join("\n").length <= max) return L.join("\n"); const orden = [...new Set([...(kun || []), ...(kun?.length ? [] : L.keys())])].filter((i) => L[i]), med = new Set(); let n = 0; for (const i of orden) { if (n + L[i].length > max - 700) break; n += L[i].length + 1; med.add(i); }
  const rest = new Map(); spec.parts.forEach((p, i) => { if (!med.has(i)) { const k = p.name || p.type; rest.set(k, [...(rest.get(k) || []), i]); } }); return [...[...med].sort((a, b) => a - b).map((i) => L[i]), ...(rest.size ? ["Andre dele, som ikke er vist (navn: numre): " + [...rest].map(([k, v]) => `${k}: ${v.slice(0, 8).join(",")}`).join(" · ").slice(0, 650)] : [])].join("\n");
}
const DELE = `Mål i millimeter. x = højre, y = bagud (FORSIDEN vender mod -y), z = op, bunden på z=0. "at" er delens MIDTE. "rot":[x,y,z] i grader.
{"type":"box","size":[b,d,h],"r":afrunding} · {"type":"cyl","r":5,"h":20} (står op; "r2" = radius i toppen, 0 = kegle; "edge" = afrundet kant) · {"type":"ball","size":[b,d,h]} (kugle/æg)
{"type":"pill","a":[x,y,z],"b":[x,y,z],"r":5,"r2":3} (rund stang fra a til b – bedst til arme, ben, halse, grene) · {"type":"tube","points":[[x,y,z],…],"r":3,"r2":2} (bøjet slange: hale, hank, kabel)
{"type":"ring","R":10,"r":2} (ligger ned) · {"type":"turn","points":[[radius,z],…]} (drejet form nedefra og op: vase, flaske, raketkrop) · {"type":"plate","points":[[x,y],…],"h":4} (flad figur med tykkelse; rot [90,0,0] rejser den, så y bliver til op, [90,0,90] stiller den på langs) · {"type":"text","text":"…","size":10,"h":2}
Alle: "name" (dansk, ental: øje, ben, hjul), "color":"#rrggbb", "mirror":"x" (laver også den spejlede side – brug det til øjne, ører, arme, ben, hjul), "copies":6 (kopier rundt om midten), "cut":true (skæres VÆK: huller, hulrum), "blend":4 (smelter blødt sammen med det, der står før – brug det til dyr og kroppe), "hollow":2 (hul og åben foroven, for turn/plate/cyl/box), "gitter":"gyroid"|"hex" med "celle":12 og "vaeg":1.6 (let gitter i hele delen: lampe, rist, svamp). Skruegevind: {"type":"gevind","r":4,"h":20,"pitch":1.25} (M8; brug "cut":true og r+0.2 for en møtrik).
Flere greb: "egg":0.4 på ball (spidsere forneden, bredere foroven; negativ omvendt) · "taper":0.6 på box/plate (smallere foroven) · "radii":[8,5,7] på tube, ét tal pr. punkt (lår, hale, stamme) · "row":[5,8,0,0] (5 ens på række med 8 mm imellem: vinduer, planker, knapper) · "overflade" på alt med "dybde" 0.4-2 og "moenster" i mm: pels, skæl, fjer, træ, bark, sten, klippe, læder, ru, mursten, tagsten, strik, flet, brædder, riller, ringe, prikker, ternet. "tegning" med "farve2" og "tegnstr" i mm giver naturlige farver: striber, pletter, giraf, prikker, leopard, melering.`;
const EKS = `Eksempel, en fugl: {"navn":"Fugl","parts":[{"name":"krop","type":"ball","size":[34,50,34],"at":[0,0,28],"color":"#3a86c8"},{"name":"mave","type":"ball","size":[25,30,26],"at":[0,-9,24],"color":"#f3e3c3","blend":2},{"name":"hoved","type":"ball","size":[27,27,26],"at":[0,-17,50],"color":"#3a86c8","blend":5},{"name":"næb","type":"cyl","r":4.5,"r2":0.6,"h":13,"at":[0,-35,49],"rot":[90,0,0],"color":"#f5a623"},{"name":"øje","type":"ball","size":[5,4,5],"at":[8,-27,54],"color":"#15181c","mirror":"x"},{"name":"vinge","type":"ball","size":[8,34,20],"at":[16.5,4,30],"rot":[14,0,0],"color":"#2a6aa5","mirror":"x","blend":1.5},{"name":"hale","type":"plate","points":[[-7,0],[7,0],[10,24],[-10,24]],"h":4,"at":[0,20,31],"rot":[18,0,0],"color":"#2a6aa5","blend":3},{"name":"ben","type":"pill","a":[7,0,14],"b":[7,-2,3],"r":2.4,"color":"#f5a623","mirror":"x"},{"name":"fod","type":"box","size":[11,17,3.4],"at":[7,-5,1.7],"r":1.2,"color":"#f5a623","mirror":"x"}]}`;
/** Beskeder til AI'en: byg en ny model (spec = null) eller ret den, der er. Ren funktion. */
export function formPrompt(spec, said, { note = "", kun = null } = {}) {
  const ny = !spec?.parts?.length, sys = `Du er en dygtig 3D-modellør. Brugeren taler dansk. Byg tingen, så man straks kan se, hvad det er – fra alle sider – og så den kan printes på en 3D-printer.
Svar KUN med JSON. ${ny ? '{"navn":"kort navn","parts":[alle dele],"svar":"én kort sætning"}' : 'Ret modellen med så få ændringer som muligt: {"update":[{"i":nummer, felter der ændres}],"add":[nye dele],"remove":[numre],"svar":"én kort sætning"}. Er det en helt ny ting, så svar {"navn":"…","parts":[alle dele]}.'}${ny ? `\nEr tingen et dyr, et menneske eller en bil, så brug en færdig, naturtro krop i stedet for at bygge den selv: {"navn":"…","figur":"et af navnene","valg":{"farve":"#rrggbb"},"add":[ekstra dele som hat, saddel, sokkel],"svar":"…"}. Navne: ${FIGURER.join(", ")}. Figurerne ser mod -y, står på z=0 og er ca. 5-15 cm.` : ""}
Dele: ${DELE}
Sådan gør du:
1. Tænk først: hvilke dele har tingen i virkeligheden, og hvordan er forholdet mellem dem? Regn "at" ud, så delene rører og går 1-3 mm ind i hinanden. Intet må svæve.
2. ${ny ? "12-35 dele. Først de store former, så detaljerne, der gør den genkendelig (øjne, vinduer, hjul, håndtag, kanter, knapper, mønster). Detaljer stikker 1-2 mm ud af overfladen. Brug copies, row, mirror og overflade til det, der gentager sig – aldrig mange ens dele." : "Bevar alt, der ikke er nævnt."}
3. Rund og blød, hvor virkeligheden er det; ikke kun kasser. Flere passende farver.
4. Skriv IKKE bogstaver, navne eller tal på modellen, medmindre brugeren udtrykkeligt beder om tekst.
5. Den skal kunne stå på z=0, være mindst 1,6 mm tyk alle steder og højst 200 mm. Figurer: ca. 80-120 mm høje. Brugsting: de rigtige mål, så de passer til det, de skal bruges til.
${ny ? EKS : ""}`;
  return [{ role: "system", content: sys }, { role: "user", content: `${ny ? "" : `Modellen nu ("${spec.navn}", ${dimsOf(spec).map(r1).join(" × ")} mm${spec.s ? `, derefter strakt ${spec.s.join("/")}` : ""}):\n${describeForm(spec, kun)}\n\n`}${note ? note + "\n\n" : ""}Brugeren siger: "${String(said || "").slice(0, 600)}"` }];
}
/** Anden runde: AI'en ser på sin egen model og gør den bedre. Ren funktion. */
export const polishNote = (c) => `Du har lige bygget modellen. Se den efter: Kan man tydeligt se, hvad det er, forfra, fra siden og bagfra? Passer størrelserne på delene til hinanden? ${c.pieces > 1 ? `Den er i ${c.pieces} løse stykker – ret "at", så alt hænger sammen. ` : ""}Ret det, der er forkert, og tilføj 5-15 detaljer, der gør den mere ægte. Ingen bogstaver eller tal.`;
/** AI'ens svar → { spec, svar } eller null. Bogstaver, ingen har bedt om, bliver smidt væk. Ren funktion. */
export function parseForm(raw, old, said = "") {
  const j = parseOps(raw); if (!j) return null; if (j.figur && figurNavn(j.figur)) { const f = figur(figurNavn(j.figur), j.valg), add = cleanForm(Array.isArray(j.add) ? j.add : j.parts || []); return { spec: { ...f, navn: String(j.navn || f.navn).slice(0, 40), parts: [...f.parts, ...add], ai: true }, svar: String(j.svar || "").slice(0, 200) }; }
  const ok = (l) => cleanForm(l).filter((p) => p.type !== "text" || wantsLetters(said)), svar = String(j.svar || "").slice(0, 200);
  if (Array.isArray(j.parts) && j.parts.length) { const parts = ok(j.parts); return parts.some((p) => !p.cut) ? { spec: { navn: String(j.navn || old?.navn || "Model").slice(0, 40), parts, ai: true }, svar } : null; }
  if (!old) return null; let n = 0; const gone = new Set((Array.isArray(j.remove) ? j.remove : []).map(Number)), up = new Map((Array.isArray(j.update) ? j.update : []).map((u) => [Number(u?.i), u]));
  const parts = old.parts.map((p, i) => { if (gone.has(i)) { n++; return null; } const u = up.get(i); if (!u) return p; const { i: _, ...f } = u, q = cleanForm([{ ...p, ...f, type: f.type || p.type }])[0]; if (q) n++; return q || p; }).filter(Boolean), add = ok(j.add); n += add.length; if (!n || ![...parts, ...add].some((p) => !p.cut)) return null;
  return { spec: { ...old, live: undefined, parts: [...parts, ...add].slice(0, 260) }, svar };
}
/** De dele, der er nået frem, mens AI'en stadig bygger. Ren funktion. */
export const partialForm = (raw) => cleanForm(partialList(raw, "parts")).filter((p) => p.type !== "text");
/** Ord til talegenkendelsen. */
export const FORM_VOCAB = `Lav en 3D-model af en raket. Lav en telefonholder, jeg kan printe. Gør den 12 centimeter høj. Sæt en fod på. Gem til 3D-printeren.`;
/** Sætninger om at få modellen ud til printeren. → "stl" | "3mf" | "". Ren funktion. */
export function printAsk(text) { const t = clean(text); if (/3mf|bambu/.test(t)) return "3mf"; if (/(?<!\p{L})stl(?!\p{L})/u.test(t)) return "stl"; return /^(?:3d-?)?(?:print|udprint)(?: (?:den|det|modellen|figuren|tingen))?(?: (?:ud|nu|på (?:min )?(?:3d-?)?printer\p{L}*))*$|^(?:gem|hent|send|gør|lav|eksport\p{L}*|download)(?: \p{L}+)*? (?:til|klar til|som|en|i) (?:en |min |et )?(?:fil til )?(?:3d-?\s?)?print\p{L}*(?: ?fil)?$/u.test(t) ? "3mf" : ""; }
export { FORM_NAMES };
