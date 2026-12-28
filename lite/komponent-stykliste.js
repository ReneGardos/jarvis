// Stykliste for komponenterne (familier.js): hvad hver ting består af, med rigtige skæremål, og en opskæringsplan på standardplader.
// Tegningens kasser går ind over hinanden i hjørnerne; her er samlingerne trukket fra: top og bund ligger mellem siderne, bagpladen ligger mellem alle fire.
import { FAM, MATERIALER, STIL, TOP, TRAESORTER, dele, valgAf } from "./familier.js";
import { itemsOn } from "./levels.js";
import { BORDE, FORMER, SMAA, STOFFER, STOLE } from "./siddemoebler.js";

export const PL = 18, RYG = 10, PLADE = [2440, 1220], SNIT = 4;   // mm: korpus, bagplade, standardplade, savsnit
export const BIRK = "Birkefinér";
const r = Math.round, E = (navn, antal, l, b, t, mat, x = {}) => ({ navn, antal, l: r(l), b: r(b), t, mat, ...x }), P = (navn, antal, maal = "") => ({ navn, antal, maal });
const mm = (...v) => v.map(r).join(" × ") + " mm";

/** Et skab uden forside: sider, top, bund, bagplade, skillevægge og hylder pr. fag. Fagene er lige brede målt til midten af skillevæggen, som på tegningen. */
function korpus(w, d, h, mat, { ryg = true, fag = 1, hylder = 0, hyldeD = d - 20, skilleD = d - (ryg ? RYG : 0) } = {}) {
  const f = w / fag, ud = [E("Side", 2, h, d, PL, mat, { kant: 1 }), E("Top og bund", 2, w - 2 * PL, d, PL, mat, { kant: 1 })];
  if (ryg) { const b = w - 2 * PL, l = h - 2 * PL; let n = 1;   // for bred til en standardplade: del den, helst bag en skillevæg
    if (Math.min(b, l) > PLADE[1]) { const min = Math.ceil(b / PLADE[1]); n = min; for (let k = min; k <= fag; k++) if (fag % k === 0) { n = k; break; } } ud.push(E(n > 1 ? `Bagplade i ${n} dele` : "Bagplade", n, l, b / n, RYG, mat, { kant: 0 })); }
  if (fag > 1) ud.push(E("Skillevæg", fag - 1, h - 2 * PL, skilleD, PL, mat, { kant: 1 }));
  if (hylder) { if (fag === 1) ud.push(E("Hylde", hylder, w - 2 * PL, hyldeD, PL, mat, { kant: 1 })); else { ud.push(E(fag > 2 ? "Hylde, yderste fag" : "Hylde", hylder * 2, f - PL * 1.5, hyldeD, PL, mat, { kant: 1 })); if (fag > 2) ud.push(E("Hylde, midterste fag", hylder * (fag - 2), f - PL, hyldeD, PL, mat, { kant: 1 })); } }
  return ud;
}
const saml = (L, n) => { const G = new Map(); for (const q of L) { const k = n(q), g = G.get(k); if (g) g.antal += q.antal; else G.set(k, { ...q }); } return [...G.values()]; };
const kE = (q) => [q.navn, q.l, q.b, q.t, q.mat].join("|"), kP = (q) => q.navn + "|" + q.maal;
const BYG = {
  skab: (t, p, M) => { const so = p.sokkel, b = t.d - 60; return { emner: [...korpus(t.w, t.d - (p.laager ? PL : 0), t.h - so, M, { fag: Math.max(1, Math.ceil(t.w / 1000)), hylder: p.hylder, skilleD: t.d - (p.laager ? PL : 0) - 20 }), ...(so ? [E("Sokkel, for og bag", 2, t.w - 20, so, PL, "Mørkegrå"), E("Sokkel, ender", 2, b - 2 * PL, so, PL, "Mørkegrå")] : [])], dele: p.hylder ? [P("Hyldebærer", 4 * p.hylder * Math.max(1, Math.ceil(t.w / 1000)))] : [] }; },
  reol: (t, p, M) => ({ emner: korpus(t.w, t.d, t.h, M, { ryg: !!p.ryg, fag: p.fag, hylder: p.hylder, hyldeD: t.d - (p.ryg ? RYG : 0) }), dele: p.hylder ? [P("Hyldebærer", 4 * p.hylder * p.fag)] : [] }),
  skuffer: (t, p, M) => ({ emner: korpus(t.w, t.d - PL, t.h - p.ben, M, { fag: p.kol, skilleD: t.d - PL - 20 }), dele: p.ben ? [P("Ben", 4, mm(40, 40, p.ben))] : [], note: "Skuffekasserne passer til udtræk, der fylder 13 mm i hver side. Kontrollér med dit udtræk." }),
  skydeskab: (t, p, M) => ({ emner: [...korpus(t.w, t.d - 80, t.h, M, { fag: p.fag, skilleD: t.d - 100 }), ...dele(t).filter((q) => q.n).map((q) => E(q.n, 1, q.w, q.d, PL, M, { kant: 1 }))], dele: [...saml(dele(t).filter((q) => q.s === "stang").map((q) => P("Bøjlestang", 1, mm(q.w))), kP), P("Skinnesæt til skydelåger, top og bund", 1, mm(t.w)), P("Hjulsæt til skydelåge", p.laager)] }),
  bord: (t, p, M) => ({ emner: [E("Bordplade", 1, t.w, t.d, p.plade, M, { kant: 4 }), E("Ben", 4, t.h - p.plade, p.ben, p.ben, M), ...dele(t).filter((q) => q.n).map((q) => E(q.n, 1, Math.max(q.w, q.d), p.sarg, 22, M))], dele: [], note: p.sarg ? "" : "Bordet er uden sarg. Benbeslag er ikke med." }),
  baenk: (t, p, M) => ({ emner: [E("Sæde", 1, t.w, t.d, 40, M, { kant: 4 }), ...(p.rum ? korpus(t.w, t.d, t.h - 40, M, { fag: p.rum }) : [E("Gavl", 2, t.d - 40, t.h - 40, 60, M)]), ...(p.ryg ? [E("Ryglæn", 1, t.w, 420, 40, M)] : [])], dele: [] }),
  hoejbed: (t, p, M) => ({ emner: [E("Bræt, langside", 2 * p.braedder, t.w, t.h / p.braedder - 4, p.tyk, M), E("Bræt, ende", 2 * p.braedder, t.d - 2 * p.tyk, t.h / p.braedder - 4, p.tyk, M)], dele: [P("Jord", 1, `${r(((t.w - 2 * p.tyk) * (t.d - 2 * p.tyk) * (t.h - 70)) / 1e6)} liter`)] }),
  seng: (t, p, M) => ({ emner: [E("Hovedgærde", 1, t.w, t.h, 60, M)], dele: [P("Sengeramme", 1, mm(t.w, t.d - 60)), P("Madras", 1, mm(t.w - 60, t.d - 100, 250)), P("Dyne", 1, mm(t.w - 20, (t.d - 60) * 0.64)), P("Pude", p.puder)] }),
  sofa: (t, p) => ({ emner: [], dele: [P("Sofa, samlet", 1, mm(t.w, t.d, t.h)), P("Sædepude", p.pladser)] }),
  loungesofa: (t, p) => ({ emner: [], dele: [P(`Sofa, ${FORMER[p.form].toLowerCase()}, ${STOFFER[p.stof][0].toLowerCase()}`, 1, mm(t.w, t.d, t.h)), ...(p.pynt && p.form < 4 ? [P("Pyntepude 40 × 40 cm", p.pynt)] : [])] }),
  laenestol: (t, p) => ({ emner: [], dele: [P(`${STOLE[p.type]}, ${STOFFER[p.stof][0].toLowerCase()}`, 1, mm(t.w, t.d, t.h))] }), stol: (t, p) => ({ emner: [], dele: [P(`${SMAA[p.type]}, ${STOFFER[p.stof][0].toLowerCase()}`, 1, mm(t.w, t.d, t.h))] }), puf: (t, p) => ({ emner: [], dele: [P(`Puf, ${STOFFER[p.stof][0].toLowerCase()}`, 1, mm(t.w, t.d, t.h))] }),
  loungebord: (t, p) => ({ emner: [], dele: [P(`Sofabord, ${BORDE[p.form].toLowerCase()}, plade i ${TOP[p.top][0].toLowerCase()}`, 1, mm(t.w, t.d, t.h))] }),
  ovn: (t, p) => ({ emner: [], dele: [P("Brændeovn", 1, mm(t.w, t.d, t.h)), ...(p.roer ? [P("Røgrør", 1, mm(Math.max(0, p.loft - t.h)))] : []), ...(p.plade ? [P("Gulvplade", 1, mm(t.w + 300, t.d + 500))] : [])] }),
  vaskemoebel: (t, p) => ({ emner: [], dele: [P("Underskab", 1, mm(t.w, t.d - PL, Math.max(150, t.h - 20 - p.haeng))), P("Vaskeplade", 1, mm(t.w, t.d, 20)), P("Vask", p.vaske), P("Armatur", p.vaske), ...(p.spejl ? [P("Spejl", 1, mm(t.w - 40, 750))] : [])] }),
};
/** Køkkener måles i skabe, bordplade og hvidevarer – korpus købes normalt færdigt. */
function koekken(t, p, D) {
  const oe = t.fam === "koekkenoe", vk = t.fam === "vinkelkoekken", dy = vk ? Math.min(p.dybde, t.d - 400, t.w - 400) : t.d, L = vk ? t.d - dy : 0, h = t.h - p.plade - (oe ? 100 : 150), modul = (w, n) => Math.max(1, Math.min(n, Math.floor(w / 200)));
  const bp = `Bordplade, ${TOP[p.top][0].toLowerCase()}`, ud = [], skabe = (w, n, d) => { const k = modul(w, n); ud.push(P("Underskab", k, mm(w / k, d, h))); }, m = (w) => `${(w / 1000).toFixed(2).replace(".", ",")} m`;
  if (oe) { skabe(t.w - 40, p.modul, Math.max(300, t.d - p.udhaeng) - PL); ud.push(P(bp, 1, mm(t.w, t.d, p.plade))); }
  else { skabe(t.w, p.modul, dy - 2 * PL); if (vk) skabe(L, p.modul2, dy - 2 * PL); ud.push(P(bp, 1, mm(t.w, dy + 20, p.plade))); if (vk) ud.push(P(bp, 1, mm(L, dy + 20, p.plade))); }
  ud.push(P("Sokkel", 1, m(oe ? 2 * (t.w - 80) + 2 * (Math.max(300, t.d - p.udhaeng) - 80) : t.w + L)));
  const over = D.filter((q) => q.m === "krop" && r(q.h) === 700); for (const q of over) ud.push(P("Overskab", 1, mm(Math.max(q.w, q.d), Math.min(q.w, q.d) + PL, q.h)));
  const n = (f) => D.filter(f).length, v = n((q) => q.s === "vask"), k = n((q) => q.s === "kog"), o = n((q) => q.m === "rude" && q.s === "laage"), e = n((q) => q.m === "staal" && r(q.h) === 90);
  if (v) ud.push(P("Vask", v), P("Armatur", v)); if (k) ud.push(P("Kogeplade", k)); if (o) ud.push(P("Ovn til indbygning", o)); if (e) ud.push(P("Emhætte", e));
  return { emner: [], dele: ud };
}
const haengsler = (h) => (h <= 900 ? 2 : h <= 1600 ? 3 : h <= 2000 ? 4 : 5);

/** Én komponent → { emner: plader med skæremål, dele: beslag og færdige dele, note }. */
export function styk(t) {
  const F = FAM[t?.fam]; if (!F) return null; const u = { ...t, w: t.w || F.maal.w[2], d: t.d || F.maal.d[2], h: t.h || F.maal.h[2] }, p = valgAf(u), M = MATERIALER[p.farve][0], D = dele(u);
  if (F.koeb) { const ord = F.valg.filter((v) => v.ord).map((v) => v.ord[p[v.k]].toLowerCase()); return { emner: [], dele: [P([F.navn, ...ord].join(", "), 1, mm(u.w, u.d, u.h))], note: "Købes færdig eller laves efter mål.", farve: M, stil: "" }; }   // møbler, man køber, skæres ikke op
  const B = BYG[t.fam] ? BYG[t.fam](u, p, M) : koekken(u, p, D), emner = [...B.emner], ting = [...B.dele];
  let greb = 0, haeng = 0, udtraek = 0; const kasser = [], skinne = Math.min(550, Math.floor((u.d - 50) / 50) * 50);
  for (const q of D) { const skuffe = q.s === "skuffe" || (t.fam === "seng" && q.m === "front"), laage = q.s === "laage"; if ((!skuffe && !laage) || q.m === "rude") continue; const b = Math.max(q.w, q.d), skyde = t.fam === "skydeskab", tyk = r(q.t0 || Math.min(q.w, q.d)), glas = q.m === "glas", b1 = r(q.b0 || b), h1 = q.h0 || q.h;
    if (glas) { const R = r(Math.min(70, b1 * 0.2, h1 * 0.25)); emner.push(E("Ramme til glaslåge, lodret", 2, h1, R, tyk, M, { kant: 4 }), E("Ramme til glaslåge, vandret", 2, b1 - 2 * R, R, tyk, M, { kant: 4 })); ting.push(P("Glas til låge, 4 mm", 1, mm(h1 - 2 * R + 12, b1 - 2 * R + 12))); }
    else emner.push(E(skyde ? (q.m === "spejl" ? "Skydelåge med spejl" : "Skydelåge") : skuffe ? "Skuffefront" : "Låge", 1, skuffe ? b : h1, skuffe ? q.h : b1, tyk, q.m === "spejl" ? "Spejl" : M, { kant: 4, front: true }));
    if (skuffe && t.fam === "skuffer" && skinne >= 250) {   // rigtige skuffekasser: 12 mm sider, 6 mm bund
      const v = Math.abs(q.x - b / 2 + u.w / 2) < 5 ? PL : PL / 2, hj = Math.abs(q.x + b / 2 - u.w / 2) < 5 ? PL : PL / 2, B0 = b + 4 - v - hj - 26, H0 = Math.max(60, Math.min(200, Math.round((q.h - 60) / 10) * 10)); if (B0 > 80) { kasser.push(E("Skuffekasse, side", 2, skinne, H0, 12, BIRK), E("Skuffekasse, for og bag", 2, B0 - 24, H0, 12, BIRK), E("Skuffekasse, bund", 1, skinne, B0, 6, BIRK)); ting.push(P("Skuffeudtræk, sæt", 1, mm(skinne))); if (p.greb) greb++; continue; } }
    if (skuffe) { udtraek++; if (p.greb) greb++; } else if (!skyde) { haeng += haengsler(q.h); if (p.greb) greb++; } }
  if (udtraek) ting.push(P("Skuffe med udtræk", udtraek)); if (haeng) ting.push(P("Hængsel", haeng)); if (greb) ting.push(P("Greb", greb, ["", "bøjle", "knop", "skål"][p.greb] || ""));
  emner.push(...kasser); const ok = emner.filter((q) => q.l > 0 && q.b > 0);   // fx en sokkel, der er lige så høj som skabet
  return { emner: saml(ok, kE), dele: saml(ting, kP), note: ok.length < emner.length ? "Målene passer ikke sammen – nogle dele har ingen plads. Ret bredde, højde eller sokkel." : [B.note, p.stil === 4 ? "Glasset er målt med 6 mm fals hele vejen rundt." : p.stil ? "Fronternes mål er ydermål. Ramme, kassette og lameller laves eller købes for sig." : ""].filter(Boolean).join(" "), farve: M, stil: p.stil ? STIL[p.stil] : "" };
}
/** Alle komponenter i hele huset, samlet pr. type (samme familie, navn, mål og valg). */
export function stykliste(m) {
  const G = new Map(), n = Math.max(1, m?.levels?.length || 1);
  for (let k = 0; k < n; k++) for (const t of itemsOn(m, k)) { if (!t.fam || !FAM[t.fam]) continue; const id = JSON.stringify([t.fam, t.navn, t.w, t.d, t.h, valgAf(t)]), g = G.get(id); if (g) { g.antal++; continue; } G.set(id, { navn: t.navn || FAM[t.fam].navn, slags: FAM[t.fam].navn, antal: 1, w: t.w, d: t.d, h: t.h, t: { ...t }, ...styk(t) }); }
  const typer = [...G.values()].sort((a, b) => a.navn.localeCompare(b.navn, "da")), gange = (k) => typer.flatMap((t) => t[k].map((q) => ({ ...q, antal: q.antal * t.antal, til: t.navn })));
  return { typer, emner: gange("emner"), dele: saml(gange("dele"), kP) };
}
/** Kantbånd i meter: forkanten på korpusdele, alle fire kanter på fronter. Kun plader på 18 mm. */
export const kantbaand = (emner) => r(emner.filter((q) => q.t === PL && q.kant).reduce((s, q) => s + q.antal * (q.kant === 4 ? 2 * (q.l + q.b) : q.l), 0) / 100) / 10;
const TRAE = new Set([...TRAESORTER.map((k) => MATERIALER[k][0]), BIRK]);
/** Opskæringsplan: emnerne lagt på standardplader i baner på langs, med savsnit imellem. Træfiner drejes aldrig, ensfarvet må gerne. */
export function opskaering(emner, [L, B] = PLADE, snit = SNIT) {
  const G = new Map(); for (const q of emner) { if (q.t > 22 || q.mat === "Spejl") continue; const k = `${q.mat}|${q.t}`; (G.get(k) || G.set(k, []).get(k)).push(q); }
  return [...G].map(([k, liste]) => {
    const [mat, t] = k.split("|"), forStore = [], stk = [];
    for (const q of liste) { let l = q.l, b = q.b; if (!TRAE.has(mat) && b > l) [l, b] = [b, l]; if (l > L || b > B) { if (!TRAE.has(mat) && b <= L && l <= B) [l, b] = [b, l]; else { forStore.push(q); continue; } } for (let i = 0; i < q.antal; i++) stk.push({ l, b, navn: q.navn, til: q.til }); }
    stk.sort((a, b) => b.b - a.b || b.l - a.l); const plader = [];
    for (const s of stk) { let sat = false; for (const p of plader) { const bane = p.baner.filter((q) => q.b >= s.b && q.x + s.l <= L).sort((a, b) => a.b - b.b || b.x - a.x)[0]; if (bane) { p.emner.push({ ...s, x: bane.x, y: bane.y }); bane.x += s.l + snit; sat = true; break; } if (p.y + s.b <= B) { p.baner.push({ y: p.y, b: s.b, x: s.l + snit }); p.emner.push({ ...s, x: 0, y: p.y }); p.y += s.b + snit; sat = true; break; } }
      if (!sat) plader.push({ y: s.b + snit, baner: [{ y: 0, b: s.b, x: s.l + snit }], emner: [{ ...s, x: 0, y: 0 }] }); }
    const brugt = stk.reduce((x, s) => x + s.l * s.b, 0); return { mat, t: +t, plader: plader.map((p) => p.emner), areal: r(brugt / 1e4) / 100, udnyttet: plader.length ? r((100 * brugt) / (plader.length * L * B)) : 0, forStore };
  }).sort((a, b) => b.plader.length - a.plader.length);
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** Én plade som tegning med mål på hvert emne. */
export function pladeSVG(emner, titel = "", [L, B] = PLADE) {
  const m = 40, top = 120; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-top} ${L + 2 * m} ${B + top + m}" font-family="Arial, sans-serif"><rect x="${-m}" y="${-top}" width="${L + 2 * m}" height="${B + top + m}" fill="#fff"/><text x="0" y="-40" font-size="52" font-weight="700" fill="#1c2329">${esc(titel)}</text><rect width="${L}" height="${B}" fill="#eceff1" stroke="#1c2329" stroke-width="5"/>${emner.map((q) => { const f = Math.min(66, q.b * 0.42, q.l / 7.5), navn = f >= 26 && q.b > f * 2.6; return `<rect x="${q.x}" y="${q.y}" width="${q.l}" height="${q.b}" fill="#f6e7c8" stroke="#6b5a35" stroke-width="3"/>${f >= 12 ? `<text x="${q.x + q.l / 2}" y="${q.y + q.b / 2 + (navn ? -f * 0.15 : f * 0.35)}" font-size="${r(f)}" text-anchor="middle" fill="#1c2329">${q.l} × ${q.b}</text>${navn ? `<text x="${q.x + q.l / 2}" y="${q.y + q.b / 2 + f * 0.95}" font-size="${r(f * 0.75)}" text-anchor="middle" fill="#59636b">${esc(q.navn)}</text>` : ""}` : ""}`; }).join("")}</svg>`;
}
const linje = (l) => l.map((c) => { let s = String(c ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(";");
/** Regneark: skæreliste, beslag og – med prisudregningen fra komponent-pris.js – priser. */
export function csv(m, P = null) { const S = stykliste(m); return [["Komponent", "Del", "Antal", "Længde mm", "Bredde mm", "Tykkelse mm", "Materiale"], ...S.emner.map((q) => [q.til, q.navn, q.antal, q.l, q.b, q.t, q.mat]), [], ["Beslag og færdige dele", "Antal", "Mål"], ...S.dele.map((q) => [q.navn, q.antal, q.maal]), ...(P ? [[], ["Pris inkl. moms", "Antal", "Enhed", "Pris pr. enhed", "Beløb"], ...P.rows.map((q) => [q.post, String(q.antal).replace(".", ","), q.enhed, q.pris ?? "", q.beloeb ?? ""]), ["I alt", "", "", "", P.total]] : [])].map(linje).join("\n"); }
