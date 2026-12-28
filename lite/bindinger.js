// Låse på tegningen (som constraints i Revit og 2D-bindinger i AutoCAD/BricsCAD): en fast afstand, mindst så meget plads, på linje, jævnt fordelt,
// ens størrelse eller "bliver stående". Låsene ligger i m.bindinger og holdes af sig selv: flytter man den ene, følger den anden med.
// Kan en lås ikke holdes, siger hold() hvorfor, og ændringen bliver ikke gemt. Rene funktioner.
import { afstand, bestemt, cmT, del, flytAabninger, flytDel, naboer, navnAf, saetMellem } from "./afstand.js";
import { validateModel } from "./cad.js";

const clone = (x) => JSON.parse(JSON.stringify(x)), nyId = () => Math.random().toString(36).slice(2, 8), T = 1.5, I = { x: 0, y: 1 };
const lille = (s) => s.charAt(0).toLowerCase() + s.slice(1), midt = (D, led) => (D.b[I[led]] + D.b[I[led] + 2]) / 2;

/** Sæt et fast mærke på tingen i n (vægge og åbninger har kun numre, og de skifter). → { t, id } */
function maerk(n, k) {
  if (k[0] === "s" || k[0] === "u") return { t: k[0], id: +k.slice(1) }; if (k[0] === "i") return { t: "i", id: k.slice(2) };
  const [i, j] = k.slice(1).split(":").map(Number), o = k[0] === "w" ? n.walls[i] : n.walls[i].openings[j], alle = k[0] === "w" ? n.walls : n.walls.flatMap((w) => w.openings || []);
  if (!o.bid || alle.find((q) => q.bid === o.bid) !== o) o.bid = nyId(); return { t: k[0], id: o.bid };   // en kopi af en låst væg er ikke den samme væg
}
/** Nøglen til en gemt henvisning, eller null når tingen er slettet. */
export function noegle(m, r) {
  if (!r) return null; if (r.t === "i") return (m.items || []).some((t) => t.id === r.id) ? "i:" + r.id : null; if (r.t === "s" || r.t === "u") return del(m, r.t + r.id) ? r.t + r.id : null;
  if (r.t === "w") { const i = (m.walls || []).findIndex((w) => w.bid === r.id); return i < 0 ? null : "w" + i; }
  for (const [i, w] of (m.walls || []).entries()) { const j = (w.openings || []).findIndex((o) => o.bid === r.id); if (j >= 0) return `o${i}:${j}`; } return null;
}
const alleRef = (b) => [b.a, b.b, ...(b.c || [])].filter(Boolean);
export const liste = (m) => m?.bindinger || [];
/** Låsene, der gælder for en ting. */
export const forDel = (m, k) => liste(m).filter((b) => alleRef(b).some((r) => noegle(m, r) === k));
/** Er der en afstandslås mellem netop de to? */
export const mellemTo = (m, ka, kb, led = null) => liste(m).find((b) => /^(afstand|mindst|maal)$/.test(b.art) && (!led || b.led === led) && [[ka, kb], [kb, ka]].some(([p, q]) => noegle(m, b.a) === p && noegle(m, b.b) === q)) || null;

// ---------------- Hvordan står det til? ----------------
/** { ok, nu, tekst, dele: [nøgler], linjer: [[a, b]], mangler } */
export function tilstand(m, b) {
  const K = alleRef(b).map((r) => noegle(m, r)); if (K.some((k) => !k)) return { mangler: true, ok: false, dele: K.filter(Boolean), linjer: [], tekst: "" }; const N = (k) => navnAf(m, k);
  if (b.art === "afstand" || b.art === "mindst" || b.art === "maal") {
    const q = afstand(m, K[0], K[1], { led: b.led === "fri" ? null : b.led, maal: b.maal }); if (!q) return { mangler: true, ok: false, dele: K, linjer: [], tekst: "" }; const nu = q.led === "fri" ? q.mm : q.mm * (q.sg === b.sg || b.art === "maal" ? 1 : -1);
    return { ok: b.art === "maal" || (b.art === "mindst" ? nu >= b.mm - T : Math.abs(nu - b.mm) <= T), nu, q, dele: K, linjer: [[q.a, q.b]], tekst: `${b.art === "mindst" ? "Mindst " : ""}${cmT(b.art === "maal" ? q.mm : b.mm)} mellem ${bestemt(m, K[0])} og ${bestemt(m, K[1])}` };
  }
  const D = K.map((k) => del(m, k)), c = (d) => [(d.b[0] + d.b[2]) / 2, (d.b[1] + d.b[3]) / 2];
  if (b.art === "flugt") { const nu = midt(D[1], b.led) - midt(D[0], b.led); return { ok: Math.abs(nu) <= T, nu, dele: K, linjer: [[c(D[0]), c(D[1])]], tekst: `${N(K[0])} på linje med ${bestemt(m, K[1])}` }; }
  if (b.art === "ens") { const V = D.map(bredde), nu = Math.max(...V) - Math.min(...V); return { ok: nu <= T, nu, dele: K, linjer: [], tekst: `${K.length} ${D[0].art === "doer" ? "døre" : D[0].art === "vindue" ? "vinduer" : "ting"} med samme bredde (${cmT(V[0])})` }; }
  if (b.art === "lige") { const G = huller(m, K, b.led), nu = Math.max(...G.map((g) => g.mm)) - Math.min(...G.map((g) => g.mm)); return { ok: nu <= T * 2, nu, dele: K, linjer: G.map((g) => [g.a, g.b]), mm: G[0].mm, tekst: `Lige langt mellem ${K.length} ting (${cmT(G.reduce((s, g) => s + g.mm, 0) / G.length)})` }; }
  if (b.art === "laas") { const p = c(D[0]), nu = Math.hypot(p[0] - b.pos[0], p[1] - b.pos[1]), kun = D[0].led; return { ok: (kun ? Math.abs(p[I[kun]] - b.pos[I[kun]]) : nu) <= T, nu, dele: K, linjer: [], tekst: `${N(K[0])} bliver stående` }; }
  return { ok: true, dele: K, linjer: [], tekst: "" };
}
const bredde = (D) => (D.o ? D.o.width : D.t?.w || 0);
/** Hullerne mellem en række ting, i rækkefølge langs led. */
function huller(m, K, led) { const S = [...K].sort((p, q) => midt(del(m, p), led) - midt(del(m, q), led)); return S.slice(1).map((k, i) => ({ fra: S[i], til: k, ...(afstand(m, S[i], k, { led }) || { mm: 0, a: [0, 0], b: [0, 0] }) })); }

// ---------------- Lav og løsn ----------------
const laeg = (n, b) => { n.bindinger = [...(n.bindinger || []), { id: nyId(), ...b }]; return { m: n, id: n.bindinger.at(-1).id, tekst: (b.art === "maal" ? "↔ " : "🔒 ") + tilstand(n, n.bindinger.at(-1)).tekst }; };
/** Hold en fast afstand ("afstand"), mindst så meget ("mindst") eller gem blot målet ("maal", følger med uden at låse). Uden mm: som den er nu. */
export function laasAfstand(m, ka, kb, { mm = null, art = "afstand", led = null, maal = "flade" } = {}) {
  const q = afstand(m, ka, kb, { led, maal }); if (!q) return { fejl: "De to står vinkelret på hinanden – der er ingen afstand at låse." }; if (q.led === "fri" && art !== "maal") return { fejl: "Afstanden til noget skråt kan gemmes som mål, men ikke låses endnu." };
  if (art !== "maal" && del(m, ka).fast && del(m, kb).fast) return { fejl: "Ingen af de to kan flyttes, så der er ikke noget at låse." };
  const n = clone(m), gl = mellemTo(n, ka, kb, q.led); if (gl) n.bindinger = n.bindinger.filter((x) => x.id !== gl.id); return laeg(n, { art, a: maerk(n, ka), b: maerk(n, kb), led: q.led, sg: q.sg, maal, mm: Math.round((mm ?? q.mm) * 10) / 10 });
}
/** Hold to ting på linje (midte mod midte). Uden led: den retning, der mangler mindst i. */
export function laasFlugt(m, ka, kb, led = null) { const A = del(m, ka), B = del(m, kb); if (!A || !B || A.skraa || B.skraa) return { fejl: "Skrå vægge kan ikke stilles på linje endnu." }; const kan = (D, l) => (D.o ? D.langs === l : D.led ? D.led === l : true), L = ["x", "y"].filter((l) => (!led || l === led) && kan(A, l) && kan(B, l)).sort((p, q) => Math.abs(midt(A, p) - midt(B, p)) - Math.abs(midt(A, q) - midt(B, q))); if (!L.length) return { fejl: "De to kan ikke stå på linje – de går hver sin vej." }; const n = clone(m); return laeg(n, { art: "flugt", a: maerk(n, ka), b: maerk(n, kb), led: L[0] }); }
/** Lige langt mellem alle (mindst tre). Yderst må der stå vægge; det i midten skal være døre, vinduer eller møbler. */
export function laasLige(m, K, led = null) { if (K.length < 3) return { fejl: "Vælg mindst tre ting, der skal stå med samme afstand." }; const D = K.map((k) => del(m, k)); if (D.some((d) => !d || d.skraa)) return { fejl: "Skrå vægge kan ikke fordeles endnu." }; const l = led || D.find((d) => d.o)?.langs || D.find((d) => d.led)?.led || (Math.max(...D.map((d) => midt(d, "x"))) - Math.min(...D.map((d) => midt(d, "x"))) > Math.max(...D.map((d) => midt(d, "y"))) - Math.min(...D.map((d) => midt(d, "y"))) ? "x" : "y"); const S = [...K].sort((p, q) => midt(del(m, p), l) - midt(del(m, q), l)); if (S.slice(1, -1).some((k) => k[0] === "w" || k[0] === "s" || k[0] === "u")) return { fejl: "En væg midt i rækken kan ikke fordeles – kun døre, vinduer og møbler." }; const n = clone(m); return laeg(n, { art: "lige", led: l, c: S.map((k) => maerk(n, k)) }); }
/** Samme bredde på alle døre, vinduer eller møbler i listen. */
export function laasEns(m, K) { const D = K.map((k) => del(m, k)); if (K.length < 2 || D.some((d) => !d || !(d.o || d.t))) return { fejl: "Vælg mindst to døre, vinduer eller møbler." }; const n = clone(m); return laeg(n, { art: "ens", c: K.map((k) => maerk(n, k)) }); }
/** Tingen bliver, hvor den er. */
export function laasPos(m, k) { const D = del(m, k); if (!D || D.fast) return { fejl: "Den kan ikke flyttes i forvejen." }; const n = clone(m); return laeg(n, { art: "laas", a: maerk(n, k), pos: [Math.round((D.b[0] + D.b[2]) / 2 * 10) / 10, Math.round((D.b[1] + D.b[3]) / 2 * 10) / 10] }); }
export const loesn = (m, id) => ({ ...m, bindinger: liste(m).filter((b) => b.id !== id) });
/** Nyt mål på en lås. Den følger med, næste gang den holdes. */
export const skift = (m, id, mm) => ({ ...m, bindinger: liste(m).map((b) => (b.id === id ? { ...b, mm } : b)) });

/** Skriv et mål mellem to ting. Er det låst, får låsen det nye mål med. Som saetMellem, plus sat (til "Hold de 90 cm"). */
export function skriv(m, ka, kb, mm, o = {}) { const l = mellemTo(m, ka, kb, o.led), n = l && l.art !== "maal" ? skift(m, l.id, mm) : m; let r = saetMellem(n, ka, kb, mm, o); if (r.fejl && o.flyt) r = saetMellem(n, ka, kb, mm, { ...o, flyt: null }); return r.fejl ? r : { ...r, sat: { ka: r.ka, kb: r.kb, led: o.led, mm } }; }
const VERDEN = { n: "nord", s: "syd", e: "øst", w: "vest" };
/** Målet på en side af det valgte, skrevet direkte på tegningen (cad-greb-ui.js). null, hvis naboen ikke kan findes. */
export function skrivSide(m, k, side, nu, mm) { const n = naboer(m, k).find((q) => q.kan && q.retning === VERDEN[side] && Math.abs(q.mm - nu) < 12); return n ? skriv(m, k, n.k, mm, { led: n.led, flyt: "a" }) : null; }

// ---------------- Hold låsene ----------------
/** Prøv at rette én lås. roert: nøgle → har brugeren selv flyttet den i retningen? Den, der ikke er rørt, flytter. */
function ret(m, b, t, roert, laaste) {
  const K = t.dele, led = b.led, mulig = (k) => !laaste.has(k) && !del(m, k).fast, rang = (k) => (roert(k, led) ? 1 : k[0] === "w" && K.some((q) => q !== k && q[0] !== "w" && roert(q, led)) ? 2 : 0), orden = (L) => L.filter(mulig).sort((p, q) => rang(p) - rang(q) || vaegt(m, p) - vaegt(m, q)); let fejl = null;   // en sofa eller et vindue skubber aldrig en væg: så går det selv tilbage
  if (b.art === "afstand" || b.art === "mindst") { const d = (b.mm - t.nu) * b.sg; for (const k of orden(K)) { const r = flytDel(m, k, led, k === K[1] ? d : -d); if (!r.fejl) return { m: r.m, k }; fejl ||= r.fejl; } }
  else if (b.art === "flugt") { for (const k of orden(K)) { const r = flytDel(m, k, led, k === K[1] ? -t.nu : t.nu); if (!r.fejl) return { m: r.m, k }; fejl ||= r.fejl; } }
  else if (b.art === "ens") { const maal = bredde(del(m, [...K].sort((p, q) => roert(q, "bredde") - roert(p, "bredde"))[0])), n = clone(m); for (const k of K) { const D = del(n, k); if (D.o) n.walls[D.i].openings[D.j].width = maal; else n.items.find((q) => "i:" + q.id === k).w = maal; } const o = n.walls.some((w) => (w.openings || []).some((q, i) => (w.openings || []).some((z, j) => j > i && Math.abs(z.pos - q.pos) < (z.width + q.width) / 2 + 40))); if (validateModel(n).ok && !o) return { m: n, k: K[0] }; fejl = "Der er ikke plads til den bredde alle steder."; }
  else if (b.art === "lige") { const G = huller(m, K, led), S = [G[0].fra, ...G.map((g) => g.til)], luft = G.reduce((s, g) => s + g.mm, 0) / G.length; if (luft < 0) return { fejl: "Der er ikke plads til dem alle." }; let p = del(m, S[0]).b[I[led] + 2] + luft; const O = []; let n = m;
    for (const k of S.slice(1, -1)) { const D = del(m, k), d = p - D.b[I[led]]; p += D.b[I[led] + 2] - D.b[I[led]] + luft; if (Math.abs(d) < 0.1) continue; if (D.o) O.push([k, d]); else { const r = flytDel(n, k, led, d); if (r.fejl) return r; n = r.m; } } if (O.length) { const r = flytAabninger(n, O); if (r.fejl) return r; n = r.m; } return n === m ? { fejl: "Det kan ikke fordeles." } : { m: n, k: S[1] }; }
  else if (b.art === "laas") { const D = del(m, K[0]); let n = m; for (const l of ["x", "y"]) { if ((D.led && D.led !== l) || (D.langs && D.langs !== l)) continue; const r = flytDel(n, noegle(n, b.a), l, b.pos[I[l]] - midt(del(n, noegle(n, b.a)), l)); if (r.fejl) return r; n = r.m; } return n === m ? { fejl: "Den er låst fast." } : { m: n, k: K[0] }; }
  return { fejl: fejl || "Begge er låst fast." };
}
const vaegt = (m, k) => { const D = del(m, k); return { moebel: 0, vindue: 1, doer: 2, vaeg: 3 }[D.art] + (D.ydre && D.art === "vaeg" ? 2 : 0); };
/**
 * Hold alle låse efter en ændring. foer kan være null (så er intet "rørt").
 * → { m, fulgte: [navne på det, der flyttede med], tekst } eller { fejl, brudt: [låsens id] }. Låse på noget, der er slettet, forsvinder af sig selv.
 */
export function hold(foer, efter) {
  if (!liste(efter).length) return { m: efter, fulgte: [], tilbage: [], tekst: "" };
  let m = efter; const iForslag = m.forslag?.length ? JSON.stringify(m.forslag) : "", levende = liste(m).filter((b) => !tilstand(m, b).mangler || alleRef(b).every((r) => noegle(m, r) || (r.t === "i" && iForslag.includes(`"${r.id}"`))));   // møblet kan stå i et andet forslag (A/B/C): så hviler låsen
  if (levende.length < liste(m).length) m = { ...m, bindinger: levende }; const vaek = liste(efter).length - levende.length;
  const spor = new Map(), roert = (k, led) => { const r = maerkeAf(m, k), n = r.t + r.id + led; if (spor.has(n)) return spor.get(n); let v = 0; const a = foer && r.id != null && noegle(foer, r), A = a && del(foer, a), e = noegle(efter, r), B = e && del(efter, e); if (A && B) v = led === "bredde" ? +(Math.abs(bredde(A) - bredde(B)) > 0.5) : +(Math.abs(midt(A, led) - midt(B, led)) > 0.5); spor.set(n, v); return v; };
  const gange = new Map(), fulgte = new Set(), tilbage = new Set();
  let laast = ""; for (let i = 0; i < 60; i++) {
    const L = liste(m), b = L.find((q) => { const z = tilstand(m, q); return !z.ok && !z.mangler; }); if (!b) return { m, fulgte: [...fulgte], tilbage: [...tilbage], vaek, tekst: fulgte.size ? `🔒 ${[...fulgte].slice(0, 2).join(" og ")} fulgte med` : tilbage.size ? `🔒 ${[...tilbage][0]} er låst: ${laast}` : "" };
    const t = tilstand(m, b), n = (gange.get(b.id) || 0) + 1; gange.set(b.id, n); if (n > 6) return { fejl: `Låsene modsiger hinanden: ${lille(t.tekst)}. Løsn en af dem.`, brudt: [b.id] };
    const laaste = new Set(b.art === "laas" ? [] : L.filter((q) => q.art === "laas").map((q) => noegle(m, q.a))), r = ret(m, b, t, roert, laaste); if (r.fejl) return { fejl: `${t.tekst} er låst. ${r.fejl}`, brudt: [b.id] };
    if (r.k) (roert(r.k, b.led || (r.k[0] === "o" ? del(m, r.k).langs : "x")) ? tilbage : fulgte).add(navnAf(m, r.k)); laast = lille(t.tekst); m = r.m;
  }
  return { fejl: "Låsene kan ikke holdes samtidig. Løsn en af dem.", brudt: [] };
}
const maerkeAf = (m, k) => { if (k[0] === "i") return { t: "i", id: k.slice(2) }; if (k[0] === "s" || k[0] === "u") return { t: k[0], id: +k.slice(1) }; const D = del(m, k); return { t: k[0], id: (D.o || D.w).bid }; };
/** Er der noget, der ikke holder lige nu (fx efter en ændring et andet sted i appen)? */
export const brudte = (m) => liste(m).filter((b) => { const t = tilstand(m, b); return !t.mangler && !t.ok; });

/** Låse og gemte mål tegnet på planen. s = mm pr. skærmpunkt; valgt = nøgle, hvis låse skal lyse op. */
export function bindingSVG(m, { s = 20, valgt = null, uden = null } = {}) {
  let ud = ""; const f = 11 * s; for (const b of liste(m)) { if (b.id === uden) continue; const t = tilstand(m, b); if (t.mangler) continue; const on = valgt && t.dele.includes(valgt), farve = !t.ok ? "#ff6b5e" : b.art === "maal" ? "#c9ced6" : on ? "#40e0ff" : "#35d39a", op = on || !valgt || !t.ok ? 1 : 0.45; let g = "";
    const L = t.linjer; for (const [a, c] of L) { const l = Math.hypot(a[0] - c[0], a[1] - c[1]); g += `<line x1="${a[0]}" y1="${-a[1]}" x2="${c[0]}" y2="${-c[1]}"${b.art === "flugt" ? ` stroke-dasharray="${6 * s} ${5 * s}"` : ""}/>`; if (b.art !== "flugt") for (const p of [a, c]) g += `<line x1="${p[0] - 4 * s}" y1="${-p[1] + 4 * s}" x2="${p[0] + 4 * s}" y2="${-p[1] - 4 * s}"/>`; if (b.art === "flugt" || l < 34 * s) continue;
      const v = Math.abs(a[0] - c[0]) < Math.abs(a[1] - c[1]), r = on && b.art !== "lige" ? 0.16 : 0.5, x = a[0] + (c[0] - a[0]) * r - (v ? 11 * s : 0), y = -(a[1] + (c[1] - a[1]) * r) - (v ? 0 : 11 * s), tx = b.art === "lige" ? "=" : on ? (b.art === "maal" ? "" : "🔒") : `${b.art === "maal" ? "" : "🔒"}${b.art === "mindst" ? "≥" : ""}${cmT(b.art === "mindst" ? b.mm : t.nu)}`; g += `<text x="${x}" y="${y}" font-size="${f}" text-anchor="middle" dominant-baseline="central" stroke="var(--pe-papir,#0d1620)" stroke-width="${4 * s}" paint-order="stroke" fill="${farve}"${v ? ` transform="rotate(-90 ${x} ${y})"` : ""} style="font-weight:700">${tx}</text>`; }
    if (!L.length || b.art === "flugt") { const D = del(m, t.dele[0]), x = L.length ? (L[0][0][0] + L[0][1][0]) / 2 : (D.b[0] + D.b[2]) / 2, y = L.length ? -(L[0][0][1] + L[0][1][1]) / 2 : -(D.b[1] + D.b[3]) / 2; for (const k of b.art === "ens" ? t.dele : [null]) { const E = k && del(m, k); g += `<text x="${E ? (E.b[0] + E.b[2]) / 2 : x}" y="${E ? -(E.b[1] + E.b[3]) / 2 : y}" font-size="${f}" text-anchor="middle" dominant-baseline="central" stroke="var(--pe-papir,#0d1620)" stroke-width="${4 * s}" paint-order="stroke" fill="${farve}" style="font-weight:700">${b.art === "ens" ? "≡" : b.art === "flugt" ? "∥" : "🔒"}</text>`; } }
    ud += `<g data-bind="${b.id}" stroke="${farve}" stroke-width="${1.5 * s}" opacity="${op}">${g}</g>`; }
  return ud ? `<g class="pe-bind" pointer-events="none">${ud}</g>` : "";
}
