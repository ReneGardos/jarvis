// Komponenter med ord, uden AI: "sæt et skab på 120 cm med 3 låger ind i entréen", "gør reolen 80 cm bred", "alle skabe skal være i eg", "fjern skabet i entréen".
// Finder selv en plads op ad en væg: ikke oven i andet, ikke foran en dør, og ikke for et vindue, tingen er højere end.
import { FAM, MATERIALER, STIL, TOP, nyFam, retFam, valgAf } from "./familier.js";
import { itemBox } from "./cad-items.js";
import { wallGeom } from "./cad.js";
import { detectRooms } from "./cad-plan.js";

const ORD = [   // [familie, ental/flertal, bestemt form, faste valg, hvor den hører til]
  ["vinkelkoekken", "vinkelkøkken(?:er)?|l-køkken|hjørnekøkken(?:er)?", "vinkelkøkkenet|hjørnekøkkenet", {}, /køk|alrum/i], ["koekkenoe", "køkkenø(?:er)?", "køkkenøen|øen", {}, /køk|alrum/i], ["koekken", "køkkenrækker?|køkkenelementer?|køkken", "køkkenrækken|køkkenelementerne", {}, /køk|alrum/i],
  ["skydeskab", "skydeskabe?|skydedørsskabe?|skabsvæg(?:ge)?|garderobeskabe?|klædeskabe?", "skydeskabet|skydedørsskabet|skabsvæggen|garderobeskabet|klædeskabet", {}, /sove|værelse|entr/i], ["vaskemoebel", "vaskemøbel|vaskemøbler|vaskeskabe?|badmøbel", "vaskemøblet|vaskeskabet|badmøblet", {}, /bad|toilet|wc/i],
  ["skuffer", "natborde?", "natbordet", { w: 450, d: 400, h: 500, navn: "Natbord", p: { raekker: 2, kol: 1 } }, /sove|værelse/i], ["skuffer", "tv-?(?:møbel|møbler|bord|borde|bænk)", "tv-?(?:møblet|bordet|bænken)", { w: 1800, d: 420, h: 500, navn: "Tv-møbel", p: { raekker: 1, kol: 3 } }, /stue/i], ["skuffer", "kommoder?|skuffemøbel|skuffemøbler|skænke?|skænk", "kommoden|skuffemøblet|skænken", {}, /sove|stue|værelse|entr/i],
  ["skab", "højskabe?|skabe?", "højskabet|skabet|skabene", {}, /entr|sove|værelse|bryggers|gang/i], ["reol", "(?:bog)?reol(?:er)?", "bogreolen|reolen|reolerne", {}, /stue|kontor|værelse/i],
  ["bord", "skriveborde?", "skrivebordet", { w: 1400, d: 700, navn: "Skrivebord", p: { skuffer: 1 } }, /kontor|værelse/i], ["bord", "sofaborde?", "sofabordet", { w: 1200, d: 600, h: 420, navn: "Sofabord" }, /stue/i], ["bord", "spiseborde?|borde?", "spisebordet|bordet", { navn: "Spisebord" }, /spise|alrum|køk|stue/i],
  ["baenk", "bænke?", "bænken", {}, /entr|alrum|spise/i], ["ovn", "brændeovne?|pejseovne?", "brændeovnen|pejseovnen", {}, /stue|alrum/i], ["sofa", "modulsofa(?:er)?|hjørnesofa(?:er)?|sofa(?:er)?", "modulsofaen|sofaen|hjørnesofaen", {}, /stue|alrum/i], ["seng", "dobbeltsenge?|enkeltsenge?|senge?", "sengen|dobbeltsengen|enkeltsengen", {}, /sove|værelse/i], ["hoejbed", "højbede?|plantekasser?|plantekasse", "højbedet|plantekassen", {}, null],
];
const IND = /(?:^|\s)(?:sæt|indsæt|tilføj|placer|placér|stil|lav|byg|tegn|giv mig|jeg vil (?:gerne )?have|jeg skal bruge|kan du (?:sætte|lave|tilføje|indsætte|stille|placere)|der skal (?:være|stå))(?=\s)/, RET = /(?:^|\s)(?:gør|giv|ret|skift|ændr|lav|sæt|skal (?:være|have)|uden|med)(?=\s)/, VAEK = /(?:^|\s)(?:fjern|slet|tag)(?=\s)/;
const TAL = { en: 1, et: 1, én: 1, ét: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, otte: 8, ni: 9, ti: 10 }, N = "(\\d+|en|et|én|ét|to|tre|fire|fem|seks|syv|otte|ni|ti)", tal = (s) => TAL[s] ?? +s;
const mm = (v, u) => { v = +String(v).replace(",", "."); return Math.round(u === "mm" ? v : u === "cm" ? v * 10 : u && u[0] === "m" ? v * 1000 : v < 10 ? v * 1000 : v < 400 ? v * 10 : v); };
const FARVE = [["eg", /\b(?:i |af )?(?:lys |lyst )?eg(?:etræ)?\b/], ["valnoed", /valnød/], ["hvid", /\bhvidt?e?\b/], ["sort", /\bsorte?\b/], ["groen", /\b(?:støvet |mørke)?grønt?(?:ne)?\b|\bgrønne\b/], ["blaa", /\b(?:mørke)?blåt?\b/], ["graa", /\bgråt?\b/], ["staal", /\bstål\b/], ["sten", /\b(?:i |af )sten\b/]];
const VALG = [["laager", "(?:skyde)?låger?"], ["hylder", "hylder?"], ["skuffer", "skuffer?"], ["fag", "fag"], ["modul", "modul(?:er)?"], ["pladser", "(?:pladser?|personer(?:s)?)"], ["vaske", "vaske?"], ["puder", "puder?"], ["braedder", "brædder?"], ["rum", "rum"]];
const JANEJ = [["overskabe", "overskabe?"], ["vask", "vask"], ["kog", "(?:kogeplade|komfur)"], ["ovn", "ovn"], ["chaise", "chaiselong"], ["ryg", "(?:ryg|ryglæn|bagplade|bagbeklædning)"], ["roer", "røgrør"], ["spejl", "spejl"], ["greb", "greb"], ["stang", "(?:bøjle|tøj)?stang"]];
const STILORD = [[1, /ramme(?:låger?|fronter?)?(?!\p{L})|shaker/u], [2, /kassette|fyldning/], [3, /lamel/], [4, /glas(?:låger?|fronter?|døre?)?(?!\p{L})|vitrine/u], [0, /glatte (?:låger|fronter)/]], TOPORD = [[2, /eg(?:etræ)?|træ/], [4, /(?:mørk|sort)\p{L}* (?:sten|granit)|granit/u], [3, /sten|marmor|komposit/], [5, /stål/], [1, /hvid/], [0, /laminat|grå|mørk/]];

/** Mål, valg og farve i en sætning → patch til familien. */
function valgFra(t, fam, m) {
  const x = { p: {} }, F = FAM[fam], U = "(mm|cm|meter|m)?"; let q;
  if ((q = new RegExp(`(\\d+(?:[.,]\\d+)?) ?${U} ?(?:x|×|gange) ?(\\d+(?:[.,]\\d+)?) ?${U}(?: ?(?:x|×|gange) ?(\\d+(?:[.,]\\d+)?) ?${U})?`).exec(t))) { const u = q[6] || q[4] || q[2]; x.w = mm(q[1], q[2] || u); x.d = mm(q[3], q[4] || u); if (q[5]) x.h = mm(q[5], q[6] || u); t = t.replace(q[0], " "); }
  if (F.valg.some((v) => v.k === "top") && (q = /bordplader?n? (?:skal være |er )?(?:i |af )((?:\p{L}+ )?\p{L}+)|(\p{L}+)bordplade/u.exec(t))) { const h = TOPORD.find(([, o]) => o.test(q[1] || q[2])); if (h) { x.p.top = h[0]; t = t.replace(q[0], " "); } }
  if (F.valg.some((v) => v.k === "stil")) { const h = STILORD.find(([, o]) => o.test(t)); if (h) { x.p.stil = h[0]; } }
  if (F.valg.some((v) => v.k === "benform") && /runde ben/.test(t)) x.p.benform = 1;
  for (const [k, efter, foer] of [["h", "(?:høje?t?|i højden)", "(?:højden?|højde)"], ["d", "(?:dybe?t?|i dybden)", "(?:dybden?|dybde)"], ["w", "(?:bredt?e?|langt?|lange?|i bredden|i længden)", "(?:bredden?|bredde|længden?|længde)"]]) if ((q = new RegExp(`(\\d+(?:[.,]\\d+)?) ?${U} ${efter}(?!\\p{L})`, "u").exec(t) || new RegExp(`${foer}(?: på| til| er| skal være)? (\\d+(?:[.,]\\d+)?) ?${U}`).exec(t))) { x[k] = mm(q[1], q[2]); t = t.replace(q[0], " "); }
  if (!x.w && (q = /(\d+(?:[.,]\d+)?) ?(mm|cm|meter|m)(?![\p{L}²2])/u.exec(t))) { x.w = mm(q[1], q[2]); t = t.replace(q[0], " "); }
  if (/til (?:loftet|loft|loftshøjde)|i loftshøjde|i fuld højde/.test(t)) x.h = Math.min(F.maal.h[1], (m.wallHeight || 2500) - 20); if (/hele? væg(?:gen)?|fra væg til væg|langs hele væggen/.test(t)) x.hel = true;
  for (const [k0, o] of VALG) { const k = k0 === "skuffer" && fam === "skuffer" ? "raekker" : k0; if (!F.valg.some((v) => v.k === k)) continue; if ((q = new RegExp(`(?:^|\\s)${N}(?:-| )?(?:høje |brede )?${o}(?!\\p{L})`, "u").exec(t))) x.p[k] = tal(q[1]); else if (new RegExp(`uden ${o}(?!\\p{L})|ingen ${o}(?!\\p{L})`, "u").test(t) && F.valg.find((v) => v.k === k).min === 0) x.p[k] = 0; }
  for (const [k, o] of JANEJ) { if (!F.valg.some((v) => v.k === k)) continue; if (new RegExp(`(?:uden|ingen) (?:\\p{L}+ og )?${o}(?!\\p{L})`, "u").test(t)) x.p[k] = 0; else if (k !== "greb" && x.p[k] === undefined && new RegExp(`(?:med|og|,) (?:en |et )?${o}(?!\\p{L})`, "u").test(t)) x.p[k] = 1; }
  if (/knop(?:per)?(?!\p{L})/u.test(t) && F.valg.some((v) => v.k === "greb")) x.p.greb = 2; else if (/skålgreb/.test(t) && F.valg.some((v) => v.k === "greb")) x.p.greb = 3;
  for (const [f, r] of FARVE) if (r.test(t)) { x.p.farve = f; break; }
  if (!Object.keys(x.p).length) delete x.p; return x;
}
const norm = (t) => ` ${String(t || "").toLowerCase().replace(/[.!?](?=\s|$)|["“”]/g, " ").replace(/\s+/g, " ").trim()} `;
const har = (t, o) => new RegExp(`(?<![\\p{L}-])(?:${o})(?![\\p{L}])`, "u").exec(t);

/** Hvad beder sætningen om? → { slags: "ny"|"ret"|"slet", fam, x, rum, side, alle, antal } eller null. */
export function komponentFraTekst(text, m) {
  const t = norm(text); if (!t.trim() || t.length > 260) return null;
  let fejl = null;
  const rooms = rumme(m), navne = [...new Set(rooms.map((r) => r.name))].sort((a, b) => b.length - a.length); let rum = "", tr = t;
  for (const n of navne) { const k = n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), q = new RegExp(`(?:i|ind i|ude i|til|på|fra|inde i) (?:den |det |vores |mit |min )?(${k})(?:e?t|e?n|s)?(?!\\p{L})`, "u").exec(tr); if (q) { rum = n; tr = tr.replace(q[0], " "); break; } }
  if (!rum) { const q = /(?:i|ind i|inde i|på) (stuen|entréen|entreen|gangen|badet|badeværelset|køkkenet|alrummet|soveværelset|kontoret|bryggerset|værelset)(?!\p{L})/u.exec(tr); if (q) { const s = q[1].replace(/(?:et|en)$/, "").replace("entre", "entré").replace("badeværels", "bad").replace(/bryggers$/, "bryg").replace(/alrumm$/, "alrum"), r = navne.find((n) => n.toLowerCase().includes(s)) || (/^sove/.test(s) && navne.find((n) => /^værelse/i.test(n))); const lb = !r && (m.labels || []).find((l) => String(l.text).toLowerCase().includes(s)), rl = lb && rooms.find((z) => (z.rects?.length ? z.rects : [z.bbox]).some((k) => lb.x > k.x0 && lb.x < k.x1 && lb.y > k.y0 && lb.y < k.y1)); if (r) rum = r; else if (rl) rum = rl.name; /* "Køkken" kan være en del af et større, åbent rum */ else fejl = { slags: "fejl", tekst: `Der er ikke noget rum, der hedder ${q[1]}. Rummene er: ${navne.join(", ") || "ingen endnu"}.` }; tr = tr.replace(q[0], " "); } }
  const side = { nord: "n", syd: "s", øst: "e", vest: "w" }[/(nord|syd|øst|vest)(?:væggen|siden|lige væg)|(?:mod|i) (nord|syd|øst|vest)(?!\p{L})/u.exec(tr)?.slice(1).find(Boolean)] || "";
  for (const [fam, ub, be, std, hjem] of ORD) {
    const b = har(tr, be), alleQ = new RegExp(`(?:alle|samtlige)(?: \\p{L}+)? (?:${ub})(?!\\p{L})`, "u").exec(tr), u = har(tr, ub); if (!b && !alleQ && !u) continue; const ord = (alleQ || b || u)[0], rest = tr.replace(ord, " "); if (/(?:^| )væg(?:gen|ge)?(?: |$)/.test(tr) && /flyt|riv/.test(tr)) return null;
    if (b || alleQ) { if (VAEK.test(tr)) return { slags: "slet", fam, rum, alle: !!alleQ, navn: std.navn }; if (!RET.test(tr)) return null; const x = valgFra(rest, fam, m); return Object.keys(x).length ? { slags: "ret", fam, x, rum, alle: !!alleQ, navn: std.navn } : null; }
    if (!IND.test(tr)) return null; if (!rum && !fejl && /^\s*(?:tegn|lav|byg)\s/.test(tr) && fam === "koekken" && ord === "køkken") return null;   // "tegn et køkken på 3 x 4 m" er et rum
    if (fejl) return fejl; const x = valgFra(rest, fam, m), q = new RegExp(`${N} (?:\\p{L}+ )?(?:${ub})(?!\\p{L})`, "u").exec(tr);
    if (/^(?:højskab)/.test(ord)) x.h ??= 2100; if (/^enkelt/.test(ord)) { x.w ??= 1000; x.p = { puder: 1, ...x.p }; } if (/^hjørnesofa/.test(ord)) x.p = { chaise: 1, ...x.p };
    if (["sofa", "seng", "bord"].includes(fam) && !Object.keys(x).length && !/modul|hjørne/.test(ord)) return null;   // "sæt en sofa ind" klarer den almindelige indretning
    return { slags: "ny", fam, x: { ...std, ...x, p: { ...(std.p || {}), ...(x.p || {}) } }, rum, side, hjem, antal: Math.min(6, Math.max(1, q ? tal(q[1]) : 1)) };
  }
  return null;
}
const rumme = (m) => { try { return detectRooms(m); } catch { return []; } };
const over = (a, b, luft = 0) => a.x0 < b.x1 + luft && a.x1 > b.x0 - luft && a.y0 < b.y1 + luft && a.y1 > b.y0 - luft;
const ROT = { n: 0, w: 90, s: 180, e: 270 };
/** Døre og vinduer rundt om rummet: { side, a, b, sill, doer }. */
function aabninger(m, R) { const ud = []; for (const w of m.walls || []) { let g; try { g = wallGeom(w); } catch { continue; } const t = (w.thickness || 300) / 2 + 60; for (const o of w.openings || []) { const x = w.x1 + g.ux * o.pos, y = w.y1 + g.uy * o.pos, h = o.width / 2; if (Math.abs(g.ux) > 0.9) { if (x < R.x0 || x > R.x1) continue; const s = Math.abs(y - R.y1) < t + 60 ? "n" : Math.abs(y - R.y0) < t + 60 ? "s" : ""; if (s) ud.push({ side: s, a: x - h, b: x + h, sill: o.sill || 0, doer: o.type === "door" }); } else { if (y < R.y0 || y > R.y1) continue; const s = Math.abs(x - R.x1) < t + 60 ? "e" : Math.abs(x - R.x0) < t + 60 ? "w" : ""; if (s) ud.push({ side: s, a: y - h, b: y + h, sill: o.sill || 0, doer: o.type === "door" }); } } } return ud; }
/** Find en plads i rummet. Returnerer { x, y, rot, w } eller null. */
export function plads(m, r, t, { side = "", hel = false } = {}) {
  const A = [...(r.rects?.length ? r.rects : [r.bbox])].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)), ting = (m.items || []).filter((q) => !/taeppe|pendel/.test(q.type)).map((q) => itemBox(q)); let best = null;
  for (const [ri, R] of A.entries()) { const H = aabninger(m, R);
    if ((t.fam === "bord" && t.navn !== "Skrivebord") || t.fam === "koekkenoe") { const cx = (R.x0 + R.x1) / 2, cy = (R.y0 + R.y1) / 2; for (const rot of R.x1 - R.x0 >= R.y1 - R.y0 ? [0, 90] : [90, 0]) for (const [dx, dy] of [[0, 0], [0, 500], [0, -500], [500, 0], [-500, 0], [900, 0], [-900, 0], [0, 900], [0, -900], [900, 900], [-900, -900], [900, -900], [-900, 900]]) { const b = itemBox({ x: cx + dx, y: cy + dy, w: t.w, d: t.d, rot }); if (b.x0 > R.x0 + 500 && b.x1 < R.x1 - 500 && b.y0 > R.y0 + 500 && b.y1 < R.y1 - 500 && !ting.some((q) => over(b, q, 300))) return { x: Math.round(cx + dx), y: Math.round(cy + dy), rot, w: t.w }; } continue; }
    for (const s of side ? [side] : ["n", "w", "e", "s"]) { const v = s === "e" || s === "w", lo = v ? R.y0 : R.x0, hi = v ? R.y1 : R.x1, w = hel ? Math.min(FAM[t.fam].maal.w[1], Math.floor((hi - lo - 20) / 10) * 10) : t.w, L = hi - lo - w; if (L < 0 || w < FAM[t.fam].maal.w[0]) continue; const n = Math.max(1, Math.ceil(L / 100)), g = 5;
      for (let k = 0; k <= n; k++) { const a = lo + (L * k) / n, mid = a + w / 2, x = v ? (s === "w" ? R.x0 + t.d / 2 + g : R.x1 - t.d / 2 - g) : mid, y = v ? mid : s === "n" ? R.y1 - t.d / 2 - g : R.y0 + t.d / 2 + g, b = itemBox({ x, y, w, d: t.d, rot: ROT[s] }); if (b.x0 < R.x0 - 2 || b.x1 > R.x1 + 2 || b.y0 < R.y0 - 2 || b.y1 > R.y1 + 2 || ting.some((q) => over(b, q, -5))) continue;
        const fri = t.fam === "ovn" ? 800 : t.fam === "sofa" || t.fam === "seng" ? 400 : 650, F = { ...b }; if (s === "n") F.y0 -= fri; else if (s === "s") F.y1 += fri; else if (s === "w") F.x1 += fri; else F.x0 -= fri; if (F.x0 < R.x0 - 5 || F.x1 > R.x1 + 5 || F.y0 < R.y0 - 5 || F.y1 > R.y1 + 5) continue; const stoej = ting.filter((q) => over(F, q, -30)).length;
        if (H.some((o) => { if (!o.doer) return o.side === s && a < o.b && a + w > o.a && (t.h > o.sill + 30 || (/koekken/.test(t.fam) && valgAf(t).overskabe)); const D = Math.min(o.b - o.a, 1000), z = o.side === "s" ? { x0: o.a, x1: o.b, y0: R.y0, y1: R.y0 + D } : o.side === "n" ? { x0: o.a, x1: o.b, y0: R.y1 - D, y1: R.y1 } : o.side === "w" ? { x0: R.x0, x1: R.x0 + D, y0: o.a, y1: o.b } : { x0: R.x1 - D, x1: R.x1, y0: o.a, y1: o.b }; return over(b, z, 0); })) continue;
        const hj = Math.min(a - lo, hi - a - w), midt = Math.abs(mid - (lo + hi) / 2), p = ri * 500 + stoej * 3000 + (["seng", "sofa", "ovn", "vaskemoebel"].includes(t.fam) ? midt : hj) - (/skab|reol/.test(t.fam) ? 0 : 0); if (!best || p < best.p) best = { p, x: Math.round(x), y: Math.round(y), rot: ROT[s], w }; } } }
  return best;
}
const cm = (v) => `${(v / 10).toLocaleString("da-DK")} cm`, uid = () => Math.random().toString(36).slice(2, 9);
/** Udfør sætningen. → { m, changed, tekst } eller null, når den ikke handler om en komponent. */
export function udfoerKomponent(text, m) {
  const o = komponentFraTekst(text, m); if (!o) return null; const fejl = (tekst) => ({ m, changed: false, tekst: "⚠️ " + tekst }); if (o.slags === "fejl") return fejl(o.tekst); const F = FAM[o.fam], rooms = rumme(m), rumAf = (t) => rooms.find((r) => (r.rects?.length ? r.rects : [r.bbox]).some((q) => t.x > q.x0 - 5 && t.x < q.x1 + 5 && t.y > q.y0 - 5 && t.y < q.y1 + 5))?.name || "";
  if (o.slags !== "ny") {
    let L = (m.items || []).filter((t) => t.fam === o.fam && (!o.navn || t.navn === o.navn) && (!o.rum || rumAf(t) === o.rum)); if (!L.length) return null;   // ikke en af vores – lad den almindelige indretning prøve
    if (!o.alle && L.length > 1) L = L.slice(-1); const ids = new Set(L.map((t) => t.id)), hvor = o.alle ? `${L.length} ${L.length === 1 ? "ting" : "stk."}` : L[0].navn;
    if (o.slags === "slet") return { m: { ...m, items: m.items.filter((t) => !ids.has(t.id)) }, changed: true, tekst: `✓ ${hvor} er fjernet${o.rum ? ` fra ${o.rum}` : ""}.` };
    try { const { hel, ...x } = o.x; void hel; const items = m.items.map((t) => (ids.has(t.id) ? retFam(t, x) : t)), n = items.find((t) => ids.has(t.id)); return { m: { ...m, items }, changed: true, tekst: `✓ Rettet${o.alle ? ` på ${hvor}` : ""}: ${beskriv(n)}.` }; } catch (e) { return fejl(e.message); }
  }
  if (!rooms.length) return fejl("Der er ingen rum på tegningen endnu, så jeg ved ikke, hvor den skal stå."); const { hel, ...x } = o.x; let t; for (const k of ["w", "d", "h"]) if (x[k] && (x[k] < F.maal[k][0] || x[k] > F.maal[k][1])) return fejl(`${{ w: "Bredden", d: "Dybden", h: "Højden" }[k]} på ${F.navn.toLowerCase()} skal være mellem ${cm(F.maal[k][0])} og ${cm(F.maal[k][1])}.`);
  if (!x.h && F.maal.h[2] > (m.wallHeight || 2500) - 20) x.h = (m.wallHeight || 2500) - 20; if (/^koekken$|vinkel/.test(o.fam) && x.w && !x.p?.modul) x.p = { ...x.p, modul: Math.max(1, Math.round(x.w / 600)) }; if (o.fam === "vinkelkoekken" && x.d) x.p = { ...x.p, modul2: Math.max(1, Math.round((x.d - 600) / 600)) }; if (o.fam === "skab" && x.w && x.p?.laager === undefined) x.p = { ...x.p, laager: Math.max(1, Math.round(x.w / 500)) }; if (o.fam === "reol" && (x.w || hel) && x.p?.fag === undefined && x.w) x.p = { ...x.p, fag: Math.max(1, Math.round(x.w / 800)) };
  t = nyFam(o.fam, x); const areal = (r) => r.area || 0, valgte = o.rum ? rooms.filter((r) => r.name === o.rum) : [...rooms.filter((r) => o.hjem?.test(r.name)).sort((a, b) => areal(b) - areal(a)), ...rooms.filter((r) => !o.hjem?.test(r.name)).sort((a, b) => areal(b) - areal(a))]; let n = { ...m, items: [...(m.items || [])] }, sat = 0, hvor = "";
  for (let i = 0; i < o.antal; i++) { let p = null, r; for (r of valgte) if ((p = plads(n, r, t, { side: o.side, hel }))) break; if (!p) break; const q = { ...t, id: uid(), x: p.x, y: p.y, rot: p.rot, w: p.w }; if (hel && o.fam === "reol") q.p = { ...q.p, fag: Math.max(1, Math.round(p.w / 800)) }; if (hel && /skab/.test(o.fam)) q.p = { ...q.p, laager: Math.min(8, Math.max(2, Math.round(p.w / (o.fam === "skydeskab" ? 900 : 500)))) }; if (hel && o.fam === "koekken") q.p = { ...q.p, modul: Math.round(p.w / 600) }; q.p = valgAf(q); n.items.push(q); t = { ...t, p: q.p, w: q.w }; sat++; hvor = r.name; }
  if (!sat) return fejl(`Der er ikke plads til ${beskriv(t)} ${o.rum ? `i ${o.rum}` : "i noget rum"}${o.side ? " på den væg" : ""} uden at stå i vejen for en dør, et vindue eller andre ting. Prøv en mindre bredde.`);
  return { m: n, changed: true, tekst: `✓ ${o.antal > 1 ? `${sat} × ` : ""}${beskriv(t)} står i ${hvor}.${sat < o.antal ? ` Der var kun plads til ${sat} af ${o.antal}.` : ""} Tryk på den i Plan for at rette mål og valg.` };
}
/** "Skab 120 × 60 × 210 cm, 3 låger, eg" */
export function beskriv(t) { const F = FAM[t.fam], p = valgAf(t), d = (v) => (v / 10).toLocaleString("da-DK"), tal2 = F.valg.filter((v) => !v.ja && !v.ord && !/\(mm\)/.test(v.navn) && p[v.k]).slice(0, 2).map((v) => `${p[v.k]} ${v.navn.toLowerCase()}`); if (p.stil) tal2.push(STIL[p.stil].replace(/ \(.*/, "").toLowerCase()); if (p.top) tal2.push(`bordplade i ${TOP[p.top][0].toLowerCase()}`); return `${t.navn} ${d(t.w)} × ${d(t.d)} × ${d(t.h)} cm${tal2.length ? `, ${tal2.join(", ")}` : ""}, ${MATERIALER[p.farve][0].toLowerCase()}`; }
