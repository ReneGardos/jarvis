// Jarvis Labs – produktionstegninger til det, man selv bygger: målplan til afsætning med krydsmål og koter, skæreliste,
// opskæringsplan på lagerlængder, indkøbsliste og samletrin tegnet ét for ét. Alt regnes af den samme 3D-model som resten af sættet.
// Arkene lægges ind i tegningssættet af tegningssaet() i lab-tegn.js.
import { Ark, FELT, intern, projicer, skalaNavn, SYN } from "./lab-tegn.js";
import { LAGER } from "./lab-byg-selv.js";
import { mat } from "./lab-mat.js";
import { tal } from "./lab-calc.js";
import { textWidth } from "./svg-pdf.js";
const { max, min, ceil, hypot, round, abs } = Math, mm = (v) => tal(v, 0);
export const SAVSNIT = 4;   // mm, der går til savklingen pr. snit

export const STAALLAGER = [6000];   // stål- og aluminiumsprofiler handles typisk i 6 m
/**
 * Alt, der skal skæres til, én linje pr. forskelligt emne: { pos, del, navn, antal, slags, mat, tvaersnit, b, h, L, snit, meter }.
 * slags: "trae" (kappes af lagerlængder), "stang" (rør, profiler og stænger), "plade" eller "emne" (drejes, fræses eller printes).
 */
export function emneliste(s) {
  return s.stykliste.flatMap((r) => { const d = s.dele[r.del]; if (d.koeb || d.fast) return []; const m = mat(d.mat), ud = (o) => [{ pos: r.pos, del: r.del, navn: d.navn, antal: r.antal, mat: m?.navn || d.mat, snit: "", ...o, meter: (r.antal * o.L) / 1000 }];
    let [L, h, b] = d.hi.map((v, i) => v - d.lo[i]).sort((a, c) => c - a).map((v) => round(v * 10) / 10);
    if (d.trae || m?.trae) { const t = d.trae || { b: round(b), h: round(h), L: round(L), snit: "" }; return ud({ slags: "trae", tvaersnit: `${t.b}×${t.h}`, b: t.b, h: t.h, L: t.L, snit: t.snit || "" }); }
    if (d.roer) { const { d: D, t, L: l } = d.roer; return ud({ slags: "stang", tvaersnit: `${t ? `Rør Ø${tal(D, 1)}×${tal(t, 1)}` : `Rund Ø${tal(D, 1)}`}`, b: D, h: D, L: round(l * 10) / 10 }); }   // bukkede rør kappes i udstrakt længde
    if (!d.legemer[0].lag) return ud({ slags: "emne", tvaersnit: `${tal(b, 1)}×${tal(h, 1)}`, b, h, L });
    const q = d.legemer.length === 1 && d.legemer[0].lag?.length === 1 ? d.legemer[0].lag[0] : null, rund = q && q.ydre.every((g) => g.c && abs(g.r - q.ydre[0].r) < 1e-6 && hypot(g.c[0] - q.ydre[0].c[0], g.c[1] - q.ydre[0].c[1]) < 1e-6);
    if (rund) { const D = round(q.ydre[0].r * 20) / 10, ri = q.huller?.length === 1 && q.huller[0].every((g) => g.c) ? q.huller[0][0].r : 0, l = round(q.h * 10) / 10, navn = ri ? `Rør Ø${tal(D, 1)}×${tal(D / 2 - ri, 1)}` : `Rund Ø${tal(D, 1)}`; return ud(l >= 3 * D ? { slags: "stang", tvaersnit: navn, b: D, h: D, L: l } : { slags: l <= 0.2 * D ? "plade" : "emne", tvaersnit: l <= 0.2 * D ? `Ø${tal(D, 1)}, t = ${tal(l, 1)}` : navn, b: l, h: D, L: max(D, l) }); }
    if (b <= 0.2 * h && h > 60) return ud({ slags: "plade", tvaersnit: `t = ${tal(b, 1)}`, b, h, L });
    return ud(L >= 3 * h ? { slags: "stang", tvaersnit: d.norm ? d.norm.replace(/^EN \d+ /, "") : `${tal(b, 1)}×${tal(h, 1)}`, b, h, L } : { slags: "emne", tvaersnit: `${tal(b, 1)}×${tal(h, 1)}`, b, h, L }); });
}
/** Alt træ i konstruktionen (skærelisten for byg selv). */
export const traeliste = (s) => emneliste(s).filter((r) => r.slags === "trae");
/**
 * Fordeler stykkerne på lagerlængder, så der købes mindst muligt (længste først, første plads der passer).
 * → [{ tvaersnit, b, h, planker: [{ lager, stk: [{ pos, L }], rest, antal }], koeb: [[lager, antal]], meter, spild }]
 */
export function opskaering(liste, { lager = null, snit = SAVSNIT } = {}) {
  const G = new Map();
  for (const r of liste) { if (r.slags && r.slags !== "trae" && r.slags !== "stang") continue; const staal = r.slags === "stang", tv = r.tvaersnit || `${r.b}×${r.h}`, k = staal ? `${tv} · ${r.mat}` : tv; if (!G.has(k)) G.set(k, { tvaersnit: k, b: r.b, h: r.h, stk: [], lager: lager || (staal ? STAALLAGER : LAGER) }); for (let i = 0; i < r.antal; i++) G.get(k).stk.push({ pos: r.pos, L: r.L }); }
  return [...G.values()].sort((a, c) => c.b * c.h - a.b * a.h).map((g) => {
    const B = [], lager = g.lager, maks = max(...lager); for (const q of g.stk.sort((a, c) => c.L - a.L)) { if (q.L > maks) { B.push({ stk: [q], brugt: q.L, lang: true }); continue; } const b = B.find((x) => !x.lang && x.brugt + snit + q.L <= maks); if (b) { b.stk.push(q); b.brugt += snit + q.L; } else B.push({ stk: [q], brugt: q.L }); }
    const ens = new Map(); for (const b of B) { b.lager = b.lang ? null : lager.find((l) => l >= b.brugt); b.rest = b.lang ? 0 : b.lager - b.brugt; const k = `${b.lager}|${b.stk.map((q) => `${q.pos}:${q.L}`).join()}`; if (ens.has(k)) ens.get(k).antal++; else ens.set(k, { lager: b.lager, stk: b.stk, rest: b.rest, antal: 1, lang: !!b.lang }); }
    const planker = [...ens.values()].sort((a, c) => (c.lager || 1e9) - (a.lager || 1e9) || c.antal - a.antal), K = new Map(); for (const b of planker) { const l = b.lager || b.stk[0].L; K.set(l, (K.get(l) || 0) + b.antal); }
    const koebt = planker.reduce((v, b) => v + (b.lager || b.stk[0].L) * b.antal, 0), brugt = g.stk.reduce((v, q) => v + q.L, 0);
    return { tvaersnit: g.tvaersnit, b: g.b, h: g.h, planker, koeb: [...K].sort((a, c) => c[0] - a[0]), meter: koebt / 1000, spild: koebt ? 1 - brugt / koebt : 0 };
  });
}
const ombryd = (t, st, w) => { const ud = []; let l = ""; for (const o of String(t).split(/\s+/)) { if (l && textWidth(`${l} ${o}`, st) > w) { ud.push(l); l = o; } else l = l ? `${l} ${o}` : o; } if (l) ud.push(l); return ud; };

// ---------------- Målplan: afsætning, krydsmål og koter ----------------
function maalplan(s, m, format) {
  const { ramme, kaede, placer, ting, skalaTil, str } = intern, A = new Ark(format, `${s.navn} – målplan`), T = ting(s), skjul = new Set(s.planSkjul || []), top = projicer(skjul.size ? ting({ ...s, komp: s.komp.filter((c) => !skjul.has(c.gruppe)) }) : T, SYN.top), front = projicer(T, SYN.front), [tw, th] = str(top), [fw, fh] = str(front), W = A.w - 20, H = A.h - 20 - FELT;
  const af = s.afsaet || { x: [], y: [], navn: "" }, K = [...(af.x.length > 1 ? [{ art: "x", pos: af.x, navn: af.navn }] : []), ...(af.y.length > 1 ? [{ art: "y", pos: af.y, navn: af.navn }] : []), ...(s.kaeder || [])], antal = (a) => K.filter((q) => q.art === a).length, lm = 16 + 10 * (antal("y") + 1), bm = 14 + 10 * (antal("x") + 1), rw = W * 0.58 - lm, rh = H - 14 - bm - 16;
  const k = skalaTil((q) => tw * q <= rw && th * q <= rh), F = placer(A, top, 10 + lm + rw / 2, 10 + 14 + rh / 2, k), X = (x) => F.T([x, 0])[0], Y = (y) => F.T([0, y])[1], fx0 = 10 + W * 0.6, fbw = A.w - 10 - 58 - fx0, k2 = skalaTil((q) => q <= k && fw * q <= fbw && fh * q + 30 <= H * 0.72), F2 = placer(A, front, fx0 + fbw / 2, 10 + 14 + (H - 30) / 2, k2), zy = (z) => F2.T(front.P2([0, 0, z]))[1];
  A.tekst(`Set ovenfra${skjul.size ? " uden øverste lag" : ""}, ${skalaNavn(k)}`, (F.x0 + F.x1) / 2, F.y0 - 5, 2.8, { anker: "middle" }).tekst(`Set forfra, ${skalaNavn(k2)}`, (F2.x0 + F2.x1) / 2, F2.y0 - 5, 2.8, { anker: "middle" });
  // målkæder: ens afstande samles til "n × afstand", og der måles helt ud til konstruktionens kant
  const niv = { x: 0, y: 0 };
  for (const q of K) { const i = q.art === "x" ? 0 : 1, u = [...new Set(q.pos.map((v) => +v.toFixed(1)))].sort((a, b) => a - b), d = u.slice(1).map((v, j) => v - u[j]), ens = u.length > 6 && d.every((v) => abs(v - d[0]) < 0.5), n = niv[q.art]++; let P = ens ? [u[0], u[1], u.at(-1)] : u, V = ens ? [mm(d[0]), `${d.length - 1} × ${mm(d[0])} = ${mm(u.at(-1) - u[1])}`] : d.map((v) => mm(v));
    if (u[0] - s.lo[i] > 60) { P = [s.lo[i], ...P]; V = [mm(u[0] - s.lo[i]), ...V]; } if (s.hi[i] - u.at(-1) > 60) { P = [...P, s.hi[i]]; V = [...V, mm(s.hi[i] - u.at(-1))]; }
    if (i === 0) { kaede(A, "x", P.map(X), V, F.y1 + 10 + n * 10, F.y1); A.tekst(q.navn, F.x1 + 8, F.y1 + 11 + n * 10, 2.3); } else { const x = F.x0 - 10 - n * 10; kaede(A, "y", P.map(Y).reverse(), [...V].reverse(), x, F.x0); A.tekst(q.navn, x + 0.8, F.y1 + 4 + textWidth(q.navn, 2.3), 2.3, { v: -90 }); } }
  kaede(A, "x", [F.x0, F.x1], [mm(tw)], F.y1 + 10 + niv.x * 10, F.y1); kaede(A, "y", [F.y0, F.y1], [mm(th)], F.x0 - 10 - niv.y * 10, F.x0);
  const N = [];
  if (af.x.length > 1 && af.y.length > 1) { // krydsmål: er de to diagonaler mellem de yderste punkter ens, er hjørnerne vinkelrette
    const x0 = min(...af.x), x1 = max(...af.x), y0 = min(...af.y), y1 = max(...af.y), d = hypot(x1 - x0, y1 - y0); A.linje([[X(x0), Y(y0)], [X(x1), Y(y1)]], "center").linje([[X(x0), Y(y1)], [X(x1), Y(y0)]], "center"); for (const x of af.x) for (const y of af.y) A.linje([[X(x) - 2.2, Y(y)], [X(x) + 2.2, Y(y)]], "maal").linje([[X(x), Y(y) - 2.2], [X(x), Y(y) + 2.2]], "maal");
    A.tekst(`Krydsmål ${mm(d)}`, (X(x0) + X(x1)) / 2 + 3, (Y(y0) + Y(y1)) / 2 - 4, 2.8, { fed: true }); N.push(`Krydsmål: begge diagonaler mellem de yderste ${af.navn.toLowerCase()} skal være ${mm(d)} mm. Så er hjørnerne vinkelrette.`); }
  // opstalt med koter i meter
  let sidst = 1e9; for (const [z, navn] of [...(s.koter || [])].sort((a, b) => a[0] - b[0])) { const y = zy(z), ty = min(y, sidst - 4.2); sidst = ty; A.linje([[F2.x0 - 2, y], [F2.x1 + 4, y], [F2.x1 + 7, ty], [F2.x1 + 9, ty]], "maal"); A.tekst(`${z > 0 ? "+" : z < 0 ? "−" : "±"}${(abs(z) / 1000).toLocaleString("da-DK", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}  ${navn}`, F2.x1 + 10, ty + 0.9, 2.5); }
  if (s.koter?.length) N.push("Koter er i meter over terræn (±0,000) ved konstruktionen. Mål terrænet op, før fundamenterne sættes af.");
  N.push("Alle mål er i mm. Mål til stolper, fundamenter, strøer og spær er til midten. Kontrollér målene på stedet, før træet kappes."); N.forEach((t, i) => A.tekst(t, 14, A.h - 20 - 4.4 * (N.length - 1 - i), 2.6));
  ramme(A, { ...m, skala: skalaNavn(k), materiale: "Se skæreliste" }); return A;
}

// ---------------- Skæreliste og indkøb ----------------
const SLAGS = { trae: "Kappes", stang: "Kappes", plade: "Skæres af plade", emne: "Bearbejdes" };
function skaereark(s, m, liste, del, sider) {
  const { ramme, tabel } = intern, kunTrae = liste.every((q) => q.slags === "trae"), A = new Ark("A3", `${s.navn} – ${kunTrae ? "skæreliste" : "emneliste"}${sider > 1 ? ` ${del + 1}` : ""}`), r = liste.slice(del * 38, del * 38 + 38), note = (q) => [q.snit, s.dele[q.del].note?.replace(/^Kaplængde [\d.]+ mm\.?\s*/, "").replace(q.snit, "").replace(/^\.\s*/, "")].filter(Boolean).join(". ");
  if (kunTrae) tabel(A, 13, 16, [["Pos.", 12], ["Antal", 14, 1], ["Benævnelse", 84], ["Tværsnit mm", 30], ["Kaplængde mm", 30, 1], ["I alt m", 22, 1], ["Tilskæring og bemærkning", 202]], r.map((q) => [q.pos, q.antal, q.navn, `${q.b} × ${q.h}`, mm(q.L), tal(q.meter, 1), note(q) || "Vinkelret kap i begge ender"]), 2.8, 5.4);
  else tabel(A, 13, 16, [["Pos.", 12], ["Antal", 14, 1], ["Benævnelse", 70], ["Materiale", 56], ["Tværsnit / tykkelse mm", 48], ["Råmål mm (l × b × t)", 52], ["Vægt kg", 20, 1], ["Fremstilling", 32], ["Bemærkning", 90]], r.map((q) => { const d = s.dele[q.del]; return [q.pos, q.antal, q.navn, q.mat, q.tvaersnit, `${tal(q.L, 1)} × ${tal(q.h, 1)} × ${tal(q.b, 1)}`, d.masse == null ? "–" : tal(d.masse, 2), SLAGS[q.slags], note(q)]; }), 2.8, 5.4);
  A.tekst(kunTrae ? "Kaplængden er det længste mål på stykket. Mærk hvert stykke med positionsnummeret, når det er kappet." : "Råmål er emnets yderste mål uden tillæg til bearbejdning. Mærk hvert emne med positionsnummeret.", 14, A.h - 20, 2.6); ramme(A, { ...m, skala: "–", materiale: kunTrae ? "Træ" : "Se listen" }); return A;
}
function indkoebsark(s, m, plan) {
  const { ramme, tabel } = intern, A = new Ark("A3", `${s.navn} – indkøb`), tr = plan.flatMap((g) => g.koeb.map(([l, n], i) => [i ? "" : g.tvaersnit, mm(l), n, tal((l * n) / 1000, 1), i ? "" : `${tal(g.spild * 100, 0)} %`]));
  A.tekst("Træ, rør og profiler", 13, 17, 3.6, { fed: true }); const y = tabel(A, 13, 20, [["Tværsnit mm", 42], ["Længde mm", 22, 1], ["Antal", 14, 1], ["I alt m", 18, 1], ["Rest", 14, 1]], tr.slice(0, 38), 2.8, 5.4);
  A.tekst(`I alt ${tal(plan.reduce((v, g) => v + g.meter, 0), 1)} løbende meter. Køb lidt ekstra til fejl.`, 13, min(y + 6, A.h - 20), 2.6);
  A.tekst("Beslag, skruer og indkøbte dele", 143, 17, 3.6, { fed: true }); tabel(A, 143, 20, [["Benævnelse", 106], ["Antal", 26, 1], ["Bemærkning", 132]], [...(s.beslag || []), ...s.stykliste.filter((r) => s.dele[r.del].koeb || s.dele[r.del].fast).map((r) => [r.navn, r.antal, r.norm || r.note || ""])].slice(0, 38).map(([n, a, b]) => [n, typeof a === "number" ? `${mm(a)} stk.` : a, b || ""]), 2.8, 5.4);
  A.tekst("Skruer og beslag er forslag og er ikke beregnet. Brug rustfri eller varmgalvaniserede dele udendørs.", 143, A.h - 20, 2.6); ramme(A, { ...m, skala: "–", materiale: "–" }); return A;
}
/** Rækkerne i opskæringsplanen, delt på sider: overskrift pr. tværsnit og én række pr. forskelligt snitmønster. */
const RAEKKER = 30, opRaekker = (plan) => plan.flatMap((g) => [{ g }, ...g.planker.map((b) => ({ b, g }))]);
function opskaeringsark(s, m, plan, side, sider) {
  const { ramme } = intern, A = new Ark("A3", `${s.navn} – opskæring${sider > 1 ? ` ${side + 1}` : ""}`), R = opRaekker(plan).slice(side * RAEKKER, (side + 1) * RAEKKER), x0 = 52, bw = A.w - 10 - 44 - x0, kx = bw / max(...LAGER, ...STAALLAGER, ...plan.flatMap((g) => g.planker.map((b) => b.lager || b.stk[0].L))); let y = 20;
  for (const r of R) {
    if (!r.b) { A.tekst(/·/.test(r.g.tvaersnit) ? r.g.tvaersnit : `${r.g.tvaersnit} mm`, 13, y + 3.4, 3.4, { fed: true }).tekst(`${tal(r.g.meter, 1)} m købes · ${tal(r.g.spild * 100, 0)} % rest`, 13 + textWidth(/·/.test(r.g.tvaersnit) ? r.g.tvaersnit : `${r.g.tvaersnit} mm`, 3.4, true) + 8, y + 3.4, 2.6); y += 7.2; continue; }
    const b = r.b, l = b.lager || b.stk[0].L; A.tekst(`${b.antal} × ${b.lang ? "special" : ""} ${mm(l)}`.replace("  ", " "), 13, y + 3.6, 2.8); A.boks(x0, y, l * kx, 5, "synlig"); let x = x0;
    for (const q of b.stk) { const w = q.L * kx; x += w; if (x < x0 + l * kx - 0.2) A.linje([[x, y], [x, y + 5]], "synlig"); const t = `${q.pos} · ${mm(q.L)}`, kt = String(q.pos); if (textWidth(t, 2.5) < w - 1.5) A.tekst(t, x - w / 2, y + 3.4, 2.5, { anker: "middle" }); else if (textWidth(kt, 2.3) < w - 0.8) A.tekst(kt, x - w / 2, y + 3.3, 2.3, { anker: "middle" }); x += SAVSNIT * kx; }
    const rx = min(x, x0 + l * kx), re = x0 + l * kx; for (let h = rx + 1.2; h < re + 5; h += 1.6) { const a = [max(rx, h - 5), y + 5 - (max(rx, h - 5) - (h - 5))], c = [min(re, h), y + (h - min(re, h))]; if (c[0] > a[0] + 0.05) A.linje([a, c], "skrav"); }
    A.tekst(b.lang ? "Længere end lagerlængder – bestilles i mål eller samles" : `rest ${mm(b.rest)}`, re + 2, y + 3.6, 2.4); y += 7.2;
  }
  A.tekst(`Tallet i hvert stykke er positionsnummer · kaplængde i mm. Der er regnet ${SAVSNIT} mm til hvert savsnit. Skraveret er rest. Lagerlængder: træ ${LAGER.map((l) => tal(l / 1000, 1)).join(" – ")} m, stål og aluminium ${tal(STAALLAGER[0] / 1000, 0)} m.`, 14, A.h - 20, 2.6);
  ramme(A, { ...m, skala: "Ikke i mål", materiale: "Træ" }); return A;
}

// ---------------- Samletrin: konstruktionen bygget op ét trin ad gangen ----------------
const PR_ARK = 6, grp = (c) => c.trin ?? c.gruppe;
/**
 * Trinene i samlingen: [[gruppe, titel, tekst]]. Har konstruktionen ikke selv en rækkefølge, bygges den nedefra og op, én slags del ad gangen
 * (eller efter de grupper, delene er mærket med).
 */
export function trinAf(s) {
  if (s.trin?.length) return s.trin;
  const G = new Map(), maerket = s.komp.some((c) => c.gruppe); for (const c of s.komp) { const k = maerket ? c.gruppe || "Øvrige dele" : c.del; if (!G.has(k)) G.set(k, { k, z: 1e9, navn: maerket ? k : s.dele[c.del].navn, komp: [] }); const g = G.get(k); g.z = min(g.z, c.lo[2]); g.komp.push(c); }
  let L = [...G.values()]; if (!maerket) L.sort((a, b) => a.z - b.z); if (L.length > 12) { const rest = L.slice(11); L = [...L.slice(0, 11), { k: "resten", navn: "De sidste dele", komp: rest.flatMap((g) => g.komp) }]; }
  for (const g of L) for (const c of g.komp) c.trin = g.k;
  return L.map((g, i) => [g.k, maerket || g.k === "resten" ? g.navn : `Montér ${g.navn.toLowerCase()}`, i ? "Sæt delene på plads som vist, og fastgør dem, før næste trin." : "Begynd med disse dele på et plant underlag."]);
}
function trinark(s, m, format, side, sider) {
  const { ramme, ting } = intern, A = new Ark(format, `${s.navn} – sådan samles den${sider > 1 ? ` ${side + 1}` : ""}`), alle = trinAf(s), T = alle.slice(side * PR_ARK, (side + 1) * PR_ARK), kol = A.w >= 400 ? 3 : 2, rk = ceil(PR_ARK / kol), cw = (A.w - 20) / kol, ch = (A.h - 20 - FELT - 4) / rk, hel = projicer(ting(s), SYN.iso, { felt: 500 }), mx = (hel.lo[0] + hel.hi[0]) / 2, my = (hel.lo[1] + hel.hi[1]) / 2, th = 24, k = min((cw - 12) / (hel.hi[0] - hel.lo[0]), (ch - th - 12) / (hel.hi[1] - hel.lo[1]));
  T.forEach(([gr, titel, tekst], i) => {
    const nr = side * PR_ARK + i, x = 10 + (i % kol) * cw, y = 10 + Math.floor(i / kol) * ch, cx = x + cw / 2, cy = y + 6 + (ch - th - 6) / 2, P = (p) => [cx + (p[0] - mx) * k, cy - (p[1] - my) * k], foer = new Set(alle.slice(0, nr).map((q) => q[0])), gl = s.komp.filter((c) => foer.has(grp(c))), ny = s.komp.filter((c) => grp(c) === gr);
    if (i % kol) A.linje([[x, y + 3], [x, y + ch - 3]], "tynd"); if (i >= kol) A.linje([[x + 3, y], [x + cw - 3, y]], "tynd");
    if (gl.length) for (const l of projicer(ting({ ...s, komp: gl }), SYN.iso, { felt: 500 }).streger) A.linje(l.map(P), "tynd");
    if (ny.length) for (const l of projicer(ting({ ...s, komp: ny }), SYN.iso, { felt: 500 }).streger) A.linje(l.map(P), "ramme");
    const pos = [...new Map(ny.map((c) => [c.pos, ny.filter((q) => q.pos === c.pos).length]))].map(([p, n]) => `pos. ${p} (${n} stk.)`).join(", "), ty = y + ch - th + 2; A.cirkel(x + 8, ty + 1.2, 3.6).tekst(nr + 1, x + 8, ty + 2.5, 3.6, { anker: "middle", fed: true }).tekst(titel, x + 14, ty + 2.4, 3.4, { fed: true });
    ombryd(`${tekst} Dele: ${pos}.`, 2.5, cw - 12).slice(0, 5).forEach((l, j) => A.tekst(l, x + 6, ty + 7.6 + j * 3.5, 2.5));
  });
  ramme(A, { ...m, skala: "Ikke i mål", materiale: "–" }); return A;
}

// ---------------- Delark for træ: stykket lagt ned, med kaplængde, snitvinkler, hak og tværsnit ----------------
const BOGSTAV = "ABCDEFGH";
/** Stykkets profil set fra siden: [[u, v]] med længden langs u, og tykkelsen på tværs. */
function sideprofil(d) {
  const L = d.legemer[0], q = L.lag[0], P = q.ydre.map((g) => g.a), bx = [min(...P.map((p) => p[0])), max(...P.map((p) => p[0])), min(...P.map((p) => p[1])), max(...P.map((p) => p[1]))];
  if (q.h >= max(bx[1] - bx[0], bx[3] - bx[2]) - 1e-6) return { P: [[0, 0], [d.trae.L, 0], [d.trae.L, d.trae.h], [0, d.trae.h]], t: d.trae.b };   // tværsnittet er trukket ud i længden
  let bedst = 0, bl = -1; P.forEach((a, i) => { const b = P[(i + 1) % P.length], l = hypot(b[0] - a[0], b[1] - a[1]); if (l > bl + 1e-6) { bl = l; bedst = i; } });
  const a = P[bedst], b = P[(bedst + 1) % P.length], c = (b[0] - a[0]) / bl, sn = (b[1] - a[1]) / bl, R = P.map((p) => [(p[0] - a[0]) * c + (p[1] - a[1]) * sn, -(p[0] - a[0]) * sn + (p[1] - a[1]) * c]), u0 = min(...R.map((p) => p[0])), v0 = min(...R.map((p) => p[1]));
  let Q = R.map((p) => [p[0] - u0, p[1] - v0]); const Lg = max(...Q.map((p) => p[0])), Hg = max(...Q.map((p) => p[1]));
  if (Q.filter((p) => p[1] > Hg / 2).length > Q.filter((p) => p[1] <= Hg / 2).length) Q = Q.map((p) => [Lg - p[0], Hg - p[1]]);   // hak og udskæringer vender nedad, som stykket ligger på bukkene
  return { P: Q, t: q.h };
}
/** Klipper stykket [a, b] til vinduet [x0, x1] × [y0, y1]. null, hvis det ligger udenfor. */
function klipLinje(a, b, x0, y0, x1, y1) { let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1]; for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) { if (abs(p) < 1e-12) { if (q < 0) return null; continue; } const r = q / p; if (p < 0) { if (r > t1) return null; t0 = max(t0, r); } else { if (r < t0) return null; t1 = min(t1, r); } } return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]]; }
const skravRekt = (A, x, y, w, h, af = 2) => { for (let c = -h + af; c < w; c += af) { const a = [x + max(0, c), y + h - max(0, -c)], b = [x + min(w, c + h), y + h - min(h, w - c)]; if (b[0] - a[0] > 0.1) A.linje([a, b], "skrav"); } };
export function traedelark(s, id, m, format = "A3") {
  const { ramme, kaede, placer, skalaTil, str } = intern, d = s.dele[id], r = s.stykliste.find((q) => q.del === id), A = new Ark(format, d.navn), { P, t } = sideprofil(d), n = P.length, Lg = max(...P.map((p) => p[0])), Hg = max(...P.map((p) => p[1])), W = A.w - 20, H = A.h - 20 - FELT;
  const k = skalaTil((q) => Lg * q <= W - 70 && Hg * q <= 60), x0 = 10 + 36, yb = 10 + 30 + max(Hg * k, 10), T = (p) => [x0 + p[0] * k, yb - p[1] * k];
  A.tekst(`Set fra siden, ${skalaNavn(k)}`, x0 + (Lg * k) / 2, yb - Hg * k - 12, 2.8, { anker: "middle" }).linje([...P, P[0]].map(T), "synlig");
  // mål langs stykket: alle knæk regnet fra venstre ende, og den samlede kaplængde
  const U = []; for (const u of P.map((p) => p[0]).sort((a, b) => a - b)) if (!U.length || u - U.at(-1) > 6) U.push(u); U[U.length - 1] = Lg; let ny = yb + 9;
  if (U.length > 2 && U.length < 11) { kaede(A, "x", U.map((u) => x0 + u * k), U.slice(1).map((u, i) => mm(u - U[i])), ny, yb); ny += 9; } kaede(A, "x", [x0, x0 + Lg * k], [mm(Lg)], ny, yb); kaede(A, "y", [yb - Hg * k, yb], [mm(Hg)], x0 - 10, x0);
  // snitvinkler: alle kanter, der ikke er vinkelrette på eller parallelle med længden
  const skaa = []; P.forEach((a, i) => { const b = P[(i + 1) % n], du = abs(b[0] - a[0]), dv = abs(b[1] - a[1]), l = hypot(du, dv), v = (Math.atan2(dv, du) * 180) / Math.PI; if (l > 8 && v > 1.5 && v < 89.9) { const mid = T([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); skaa.push({ a, b, v, mid }); if (l * k > 4) A.tekst(`${tal(v, 1)}°`, mid[0] + (mid[0] < x0 + (Lg * k) / 2 ? 2.5 : -2.5), mid[1] - 1.5, 2.6, { anker: mid[0] < x0 + (Lg * k) / 2 ? "start" : "end" }); } });
  // set ovenfra og tværsnit
  const yo = ny + 22, ks = skalaTil((q) => max(d.trae.b, d.trae.h) * q <= 46); A.tekst("Set ovenfra", x0 + (Lg * k) / 2, yo - 5, 2.8, { anker: "middle" }).boks(x0, yo, Lg * k, max(t * k, 0.6), "synlig"); kaede(A, "y", [yo, yo + max(t * k, 0.6)], [mm(t)], x0 - 10, x0);
  const sx = A.w - 10 - 40 - d.trae.b * ks, sy = A.h - 10 - FELT - 22 - d.trae.h * ks; A.tekst(`Tværsnit, ${skalaNavn(ks)}`, sx + (d.trae.b * ks) / 2, sy - 5, 2.8, { anker: "middle" }).boks(sx, sy, d.trae.b * ks, d.trae.h * ks, "synlig"); skravRekt(A, sx, sy, d.trae.b * ks, d.trae.h * ks); kaede(A, "x", [sx, sx + d.trae.b * ks], [mm(d.trae.b)], sy + d.trae.h * ks + 8, sy + d.trae.h * ks); kaede(A, "y", [sy, sy + d.trae.h * ks], [mm(d.trae.h)], sx - 9, sx);
  // detaljer i stor målestok: skrå ender og hak. En ende er de knæk, der hænger sammen med endepunktet gennem skrå eller lodrette kanter
  const langs = (i) => { const a = P[i], b = P[(i + 1) % n]; return abs(b[1] - a[1]) < abs(b[0] - a[0]) * 0.03; }, endeAf = (start) => { const E = new Set(start); let nyt = true; while (nyt) { nyt = false; for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (!langs(i) && E.has(i) !== E.has(j)) { E.add(i); E.add(j); nyt = true; } } } return E; };
  const EV = endeAf(P.map((p, i) => (p[0] < 6 ? i : -1)).filter((i) => i >= 0)), EH = endeAf(P.map((p, i) => (p[0] > Lg - 6 ? i : -1)).filter((i) => i >= 0)), V = [], iEnde = (q, E) => P.some((p, i) => E.has(i) && (p === q.a || p === q.b));
  if (skaa.some((q) => iEnde(q, EV))) V.push({ u0: -0.15 * Hg, u1: max(...[...EV].map((i) => P[i][0])) + Hg, navn: "venstre ende" }); if (skaa.some((q) => iEnde(q, EH))) V.push({ u0: min(...[...EH].map((i) => P[i][0])) - Hg, u1: Lg + 0.15 * Hg, navn: "højre ende" });
  const indre = P.filter((p, i) => !EV.has(i) && !EH.has(i)).sort((a, b) => a[0] - b[0]), kl = []; for (const p of indre) { const g = kl.at(-1); if (g && p[0] - g.at(-1)[0] < 2 * Hg) g.push(p); else kl.push([p]); }
  for (const g of kl) { const a = min(...g.map((p) => p[0])), b = max(...g.map((p) => p[0])), dy = max(...g.map((p) => p[1])) - min(...g.map((p) => p[1])), luft = max(60, 1.5 * (b - a)); V.splice(V.length && V.at(-1).navn === "højre ende" ? V.length - 1 : V.length, 0, { u0: a - luft, u1: b + luft, navn: `hak ${mm(b - a)} × ${tal(dy, 1)} mm, ${mm(a)} mm fra venstre ende` }); }
  const Vd = V.slice(0, 4), dw = (W - 90) / max(2, Vd.length), y1 = max(yo + 34, 10 + H * 0.5);
  Vd.forEach((w, i) => { const bw = w.u1 - w.u0, kd = skalaTil((q) => bw * q <= dw - 14 && (Hg + 0.3 * Hg) * q <= H - (y1 - 10) - 34), ox = 10 + 14 + i * dw, oy = y1 + 12 + Hg * 1.15 * kd, Td = (p) => [ox + (p[0] - w.u0) * kd, oy - p[1] * kd], bog = BOGSTAV[i];
    A.tekst(`Detalje ${bog}, ${skalaNavn(kd)}`, ox + (bw * kd) / 2, y1 + 4, 3, { anker: "middle", fed: true }).tekst(w.navn[0].toUpperCase() + w.navn.slice(1), ox + (bw * kd) / 2, oy + 9, 2.5, { anker: "middle" });
    P.forEach((a, j) => { const l = klipLinje(a, P[(j + 1) % n], w.u0, -1, w.u1, Hg + 1); if (l) A.linje(l.map(Td), "synlig"); }); for (const u of [w.u0, w.u1]) if (u > 0 && u < Lg) A.linje([Td([u, -0.12 * Hg]), Td([u, Hg * 1.12])], "center");   // brudlinje
    for (const q of skaa) { const c = [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2]; if (c[0] > w.u0 && c[0] < w.u1) { const p = Td(c); A.tekst(`${tal(q.v, 1)}°`, p[0] + 2, p[1] - 1.5, 3); } }
    const mu = (w.u0 + w.u1) / 2, pm = T([min(Lg, max(0, mu)), Hg]); A.cirkel(pm[0], pm[1] - 6, 2.6).tekst(bog, pm[0], pm[1] - 5, 2.8, { anker: "middle" }).linje([[pm[0], pm[1] - 3.4], [pm[0], pm[1] - 0.6]], "maal"); });
  // lille isometri, så man kan se, hvordan stykket vender
  const iso = projicer([{ legemer: d.legemer, M: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], at: [0, 0, 0] }], SYN.iso, { felt: 600 }), [iw, ih] = str(iso), ki = min(70 / iw, 42 / ih); if (!Vd.length) { const I = placer(A, iso, 10 + 60, A.h - 10 - FELT - 40, ki); A.tekst("Isometrisk, ikke i mål", (I.x0 + I.x1) / 2, I.y1 + 6, 2.6, { anker: "middle" }); }
  const N = [`Antal: ${r.antal} stk.   Kaplængde: ${mm(d.trae.L)} mm   Tværsnit: ${d.trae.b} × ${d.trae.h} mm   Vægt: ${d.masse == null ? "ikke oplyst" : `${tal(d.masse, 1)} kg`}`, ...(d.note ? [d.note.replace(/^Kaplængde [\d.]+ mm\.?\s*/, "")] : []), skaa.length ? "Vinkler er målt fra stykkets længderetning. Mærk stykket med positionsnummeret." : "Vinkelret kap i begge ender. Mærk stykket med positionsnummeret."].filter(Boolean);
  N.forEach((tx, i) => A.tekst(tx, 14, A.h - 20 - 4.4 * (N.length - 1 - i), 2.8)); ramme(A, { ...m, skala: skalaNavn(k), materiale: mat(d.mat)?.navn }); return A;
}

/**
 * De ekstra ark til noget, man selv bygger: [[id, navn, (meta) => Ark]].
 * Træ får skæreliste, opskæring, indkøb og samletrin. Frie konstruktioner (grill, robotarm …) får emneliste med alle materialer,
 * opskæring af rør og profiler, indkøb og samletrin. Maskinskabelonerne har deres egne ark og får ingen herfra.
 */
export function produktionsark(s, format = "A3") {
  const alle = emneliste(s), trae = alle.filter((q) => q.slags === "trae"), fri = s.type === "fri" || s.type === "udstoedning" || s.bygSelv, liste = fri && alle.some((q) => q.slags !== "trae") ? alle : trae; if (!liste.length) return [];
  let plan = null; const P = () => (plan ||= opskaering(liste)), ns = ceil(liste.length / 38), no = ceil(opRaekker(P()).length / RAEKKER), nt = fri && s.komp.length > 1 ? ceil(trinAf(s).length / PR_ARK) : 0, f = format === "A4" ? "A3" : format, ud = [], navn = liste === trae ? "Skæreliste" : "Emneliste";
  if (s.afsaet || s.koter) ud.push(["maalplan", "Målplan", (m) => maalplan(s, m, f)]);
  for (let i = 0; i < ns; i++) ud.push([`skaereliste${i ? i + 1 : ""}`, ns > 1 ? `${navn} ${i + 1}` : navn, (m) => skaereark(s, m, liste, i, ns)]);
  for (let i = 0; i < no; i++) ud.push([`opskaering${i ? i + 1 : ""}`, no > 1 ? `Opskæring ${i + 1}` : "Opskæring", (m) => opskaeringsark(s, m, P(), i, no)]);
  if (P().length || s.beslag?.length || s.stykliste.some((r) => s.dele[r.del].koeb)) ud.push(["indkoeb", "Indkøb", (m) => indkoebsark(s, m, P())]);
  for (let i = 0; i < nt; i++) ud.push([`trin${i ? i + 1 : ""}`, nt > 1 ? `Samletrin ${i + 1}` : "Samletrin", (m) => trinark(s, m, f, i, nt)]);
  return ud;
}
