// Beregninger bag installationerne: varmetab pr. rum (transmission, linjetab og ventilation ved dimensionerende udetemperatur),
// ventetid på varmt vand, el-belastning med faser og kabler, tavleskema (enstregsskema), kloakkens længdeprofil og anbefalede løsninger.
// Alt regnes i kode ud fra tegningen. Tallene er et projektforslag – den endelige dimensionering laver de autoriserede fagfolk.
import { floorsOf } from "./cad.js";
import { buildSummary } from "./cad-build.js";
import { windowU } from "./design.js";
import { dk, esc, laengde, rumAf, vaegSider } from "./inst-grund.js";

const r0 = (v) => Math.round(v), r1 = (v) => Math.round(v * 10) / 10;
export const KLIMA = { ude: -12, inde: 20, jord: 10, uDoer: 1.5, psiFund: 0.12, psiVindue: 0.03, luft: 0.3, rhoC: 1.205 };   // °C, W/m²K, W/mK, l/s pr. m², J/(l·K)

/**
 * Dimensionerende varmetab pr. rum i stueplanet: ydervæg, vinduer, yderdøre, gulv mod jord, loft (kun når der ikke er en etage over),
 * linjetab ved fundament og om vinduer, og ventilation (0,3 l/s pr. m², med varmegenvinding fra 2010).
 * → { rum: [{ navn, areal, W, wm2, dele: { vaeg, vindue, doer, gulv, loft, linje, vent } }], total_W, wm2, U, forudsaetninger[] }
 */
export function varmetab(m, { year = m?.meta?.opfoert || 1975, vgv = year >= 2010 ? 0.8 : 0 } = {}) {
  const S = Object.fromEntries(buildSummary(m.build, m).map((x) => [x.part, x])), U = { ext: S.ext?.U || 0.3, roof: S.roof?.U || 0.2, floor: S.floor?.U || 0.2, win: windowU(m), doer: KLIMA.uDoer };
  const H = (m.wallHeight || 2600) / 1000, dT = KLIMA.inde - KLIMA.ude, loft = floorsOf(m) <= 1, ud = [];
  for (const r of rumAf(m).filter((x) => x.kind !== "ude")) {
    let Lv = 0, Av = 0, Ad = 0, Pv = 0;
    for (const s of vaegSider(m, r)) { Lv += s.ydre.reduce((a, [p, q]) => a + (q - p), 0) / 1000; for (const v of s.vinduer.filter((x) => x.ude)) { const b = (v.b - v.a) / 1000, h = v.h / 1000; Av += b * h; Pv += 2 * (b + h); } for (const d of s.doere.filter((x) => x.ude)) { const b = (d.b - d.a) / 1000, h = (d.o.height || 2100) / 1000; Ad += b * h; Pv += 2 * (b + h); } }
    const A = r.areal, d = { vaeg: Math.max(0, Lv * H - Av - Ad) * U.ext * dT, vindue: Av * U.win * dT, doer: Ad * U.doer * dT, gulv: A * U.floor * (KLIMA.inde - KLIMA.jord), loft: loft ? A * U.roof * dT : 0, linje: (Lv * KLIMA.psiFund + Pv * KLIMA.psiVindue) * dT, vent: A * KLIMA.luft * KLIMA.rhoC * dT * (1 - vgv) };
    const W = Object.values(d).reduce((a, b) => a + b, 0);
    ud.push({ navn: r.name, areal: A, W: Math.round(W / 10) * 10, wm2: r0(W / Math.max(0.1, A)), dele: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, r0(v)])) });
  }
  const total = ud.reduce((a, r) => a + r.W, 0), areal = ud.reduce((a, r) => a + r.areal, 0);
  return { rum: ud, total_W: total, wm2: r0(total / Math.max(1, areal)), U, forudsaetninger: [`Ude ${KLIMA.ude} °C, inde ${KLIMA.inde} °C, jord under gulv ${KLIMA.jord} °C`, `U-værdier fra husets opbygning: ydervæg ${dk(U.ext, 2)}, loft ${dk(U.roof, 2)}, gulv ${dk(U.floor, 2)}, vinduer ${dk(U.win, 2)} W/m²K`, `Ventilation ${String(KLIMA.luft).replace(".", ",")} l/s pr. m²${vgv ? `, varmegenvinding ${Math.round(vgv * 100)} %` : ", uden varmegenvinding"}`, loft ? "Loftet regnes mod koldt tagrum" : "Etagen over er opvarmet, så loftet giver intet tab"] };
}

/** Ventetid på varmt vand ved hvert tapsted: rørets indhold divideret med vandstrømmen. Over 10 sekunder bør der være cirkulation. */
export function ventetid(V) {
  const ud = [];
  for (const l of V?.vand?.ledninger || []) { if (l.type !== "vv") continue; const q = V.vand.tapsteder.find((t) => t.navn === l.til && Math.hypot(t.x + 45 - l.pts.at(-1)[0], t.y + 45 - l.pts.at(-1)[1]) < 5) || V.vand.tapsteder.find((t) => t.navn === l.til); if (!q?.vv) continue; const L = (laengde(l.pts) / 1000) * 1.15, id = { 15: 10, 18: 13, 22: 16, 28: 20 }[+(/^(\d+)/.exec(l.dim)?.[1] || 15)] || 10, liter = L * Math.PI * (id / 2) ** 2 / 1000, sek = r1(liter / q.vv); ud.push({ navn: q.navn, rum: q.rum, m: r1(L), liter: r1(liter), sek, ok: sek <= 10 }); }
  return ud;
}

// Effekt pr. fast tilslutning (kW) og samtidighed – erfaringstal for en bolig
const KW = [[/komfur|kogeplade/i, 7.4], [/ovn/i, 3.5], [/opvask/i, 2.2], [/vaskemaskine/i, 2.2], [/tumbler/i, 2.5], [/varmeunit|teknik/i, 0.3]];
/**
 * El-belastning: tilsluttet effekt, forventet samtidig belastning, strøm pr. fase og forslag til hovedsikring.
 * Giver også hver gruppe en fase og et kabel. opts: { varmepumpe (kW el), ladeboks (kW) }.
 */
export function elBelastning(el, { varmepumpe = 0, ladeboks = 0 } = {}) {
  const fase = [0, 0, 0], grupper = el.grupper.map((g) => ({ ...g })); let tilsluttet = 0;
  for (const g of grupper) {
    const tre = /^3×/.test(g.sikring), amp = +(/(\d+) A/.exec(g.sikring)?.[1] || 10), kw = g.art === "fast" ? KW.find(([re]) => re.test(g.navn))?.[1] ?? 1 : g.art === "lys" ? 0.4 : g.art === "ude" ? 0.5 : 2.0;
    g.kW = kw; g.kabel = tre ? "5G2,5 mm²" : amp >= 16 ? "3G2,5 mm²" : "3G1,5 mm²"; g.automat = tre ? `C${amp}, 3-polet` : `B${amp}`; tilsluttet += kw;
    if (tre) { g.fase = "L1-L2-L3"; for (let i = 0; i < 3; i++) fase[i] += kw / 3; } else { const i = fase.indexOf(Math.min(...fase)); g.fase = `L${i + 1}`; fase[i] += kw; }
  }
  const ekstra = varmepumpe + ladeboks; for (let i = 0; i < 3; i++) fase[i] += ekstra / 3;
  const samtidig = r1((tilsluttet) * 0.4 + ekstra), amp = r1((samtidig * 1000) / (Math.sqrt(3) * 400)), maksFase = r1((Math.max(...fase) * 0.4 * 1000) / 230), hoved = Math.max(amp, maksFase) <= 20 ? 25 : Math.max(amp, maksFase) <= 30 ? 35 : 50;
  return { grupper, tilsluttet_kW: r1(tilsluttet + ekstra), samtidig_kW: samtidig, ampere: Math.max(amp, maksFase), hovedsikring: hoved, stikledning: hoved <= 25 ? "5G10 mm² Cu" : hoved <= 35 ? "5G16 mm² Cu" : "5G25 mm² Cu", faser: fase.map((f) => r1(f)), hpfi: el.total.hpfi, note: "Samtidighed 0,4 på husets grupper. Skøn – elinstallatøren regner den endelige belastning og aftaler hovedsikringen med netselskabet." };
}

/** Tavleskema (enstregsskema) tegnet i mm: stikledning, måler, hovedafbryder, HPFI og én lodret streg pr. gruppe med automat, kabel og fase. */
export function tavleSVG(el, B = elBelastning(el)) {
  const G = B.grupper, n = G.length, dx = Math.max(9, Math.min(13, 250 / Math.max(1, n))), x0 = 30, yB = 62, W = Math.max(x0 + n * dx + 30, x0 + (n * dx) / 2 + 105), Hh = yB + 118, s = [], T = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 2.6}"${o.bold ? ' font-weight="700"' : ""}${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ""} fill="${o.fill || "#111"}">${esc(t)}</text>`, L = (x1, y1, x2, y2, w = 0.4) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111" stroke-width="${w}"/>`;
  const xm = x0 + (n * dx) / 2; s.push(T(xm + 4, 7, `Stikledning ${B.stikledning} fra netselskabet`, { size: 2.8 }), L(xm, 4, xm, 14), `<rect x="${xm - 7}" y="14" width="14" height="9" fill="#fff" stroke="#111" stroke-width="0.4"/>`, T(xm, 20, "kWh", { anchor: "middle", bold: true }), T(xm + 10, 20, "Elmåler"), L(xm, 23, xm, 30), L(xm, 30, xm + 3.2, 36.5, 0.5), L(xm, 37, xm, 44), T(xm + 6, 35, `Hovedafbryder · forsikring 3 × ${B.hovedsikring} A`, { bold: true }));
  const dele = (G.some((g) => g.rcd) ? [G.filter((g) => g.rcd === 1), G.filter((g) => g.rcd !== 1)] : B.hpfi > 1 ? [G.slice(0, Math.ceil(n / 2)), G.slice(Math.ceil(n / 2))] : [G]).filter((d) => d.length); let gi = 0; s.push(L(x0 + (dele[0].length * dx) / 2, 44, x0 + n * dx - (dele.at(-1).length * dx) / 2, 44, dele.length > 1 ? 0.6 : 0));
  for (const D of dele) { const xa = x0 + gi * dx, xb = xa + D.length * dx, xc = (xa + xb) / 2; s.push(L(xc, 44, xc, 47), `<rect x="${xc - 9}" y="47" width="18" height="8" fill="#eef4fb" stroke="#111" stroke-width="0.4"/>`, T(xc, 52.4, "HPFI", { anchor: "middle", bold: true }), T(xc + 11, 52.4, "40 A · 30 mA · type A", { size: 2.3 }), L(xc, 55, xc, yB), L(xa + dx * 0.3, yB, xb - dx * 0.3, yB, 0.9));
    D.forEach((g, i) => { const x = xa + (i + 0.5) * dx; s.push(L(x, yB, x, yB + 6), L(x, yB + 6, x + 2.4, yB + 11.5, 0.5), `<path d="M${x - 1.2} ${yB + 9.2}l2.4 -1.2" stroke="#111" stroke-width="0.4"/>`, L(x, yB + 12, x, yB + 20), `<circle cx="${x}" cy="${yB + 20}" r="0.7" fill="#111"/>`, T(x - 1.4, yB + 4.5, String(g.nr), { size: 2.4, bold: true, anchor: "end" }), T(x + 1, yB + 24, `${g.navn} · ${g.automat} · ${g.kabel} · ${g.fase}`, { size: 2.5, rot: 90 })); });
    gi += D.length; }
  s.push(T(4, Hh - 8, `Tilsluttet ${dk(B.tilsluttet_kW)} kW · forventet samtidig ${dk(B.samtidig_kW)} kW · ca. ${dk(B.ampere)} A pr. fase · faserne ${B.faser.map((f) => dk(f)).join(" / ")} kW`, { size: 2.6, bold: true }), T(4, Hh - 3.5, B.note, { size: 2.3, fill: "#555" }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${Hh}" width="${W.toFixed(0)}mm" height="${Hh}mm" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Tavleskema"><rect width="${W.toFixed(0)}" height="${Hh}" fill="#fff"/>${s.join("")}</svg>`;
}

/**
 * Kloakkens længdeprofil langs hovedledningen: fra den fjerneste brønd over rensebrønd og skelbrønd til stikket.
 * → { punkter: [{ navn, s (m), tk (terrænkote), bk, dybde }], straek: [{ fra, til, m, fald, dim }] } eller null.
 */
export function laengdeprofil(k) {
  if (!k?.koter || !k.broende) return null; const R = k.broende.find((b) => b.type === "rensebroend"), S = k.broende.find((b) => b.type === "skelbroend"); if (!R || !S || R.bk == null) return null;
  const arm = (k.ledninger || []).filter((l) => l.arm && l.bk).sort((a, b) => b.len0 - a.len0)[0], P = [], tk = k.koter.terraen, dk0 = (b) => b?.dk ?? tk; let s = 0;
  if (arm) { const b = k.broende.find((x) => x.type === "spulebroend" && Math.hypot(x.x - arm.pts[0][0], x.y - arm.pts[0][1]) < 100); P.push({ navn: b?.nr || "Start", s: 0, bk: arm.bk[0], tk: dk0(b), broend: !!b }); for (const w of k.broende.filter((x) => x.type === "spulebroend" && x.arm === arm.arm && x.len < arm.len0 - 100).sort((a, c) => c.len - a.len)) P.push({ navn: w.nr, s: (arm.len0 - w.len) / 1000, bk: w.bk, tk: dk0(w), broend: true }); s = arm.len0 / 1000; }
  P.push({ navn: R.nr, s, bk: R.bk, tk: dk0(R), broend: true }); s += Math.hypot(S.x - R.x, S.y - R.y) / 1000; P.push({ navn: S.nr, s, bk: S.bk, tk: dk0(S), broend: true }); s += Math.hypot(k.stik.x - S.x, k.stik.y - S.y) / 1000; P.push({ navn: "Stik", s, bk: k.koter.stik, tk: dk0(S) });
  for (const p of P) { p.s = r1(p.s); p.dybde = Math.round((p.tk - p.bk) * 100) / 100; }
  return { punkter: P, straek: P.slice(1).map((p, i) => ({ fra: P[i].navn, til: p.navn, m: r1(p.s - P[i].s), fald: p.s > P[i].s ? r0(((P[i].bk - p.bk) / (p.s - P[i].s)) * 1000) : 0, dim: "Ø110" })) };
}
const kt = (v) => (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v).toFixed(2).replace(".", ",");
/** Længdeprofilet som tegning i mm: længder 1:200, højder 1:20 (ti gange overhøjde), med tabel under. */
export function profilSVG(k, P = laengdeprofil(k)) {
  if (!P) return ""; const L = P.punkter.at(-1).s, sx = 5, sy = 50, x0 = 34, yT = 22, X = (s) => x0 + s * sx, oev = Math.max(...P.punkter.map((p) => p.tk)), Yk = (kote) => yT + (oev - kote) * sy, yB = Yk(Math.min(...P.punkter.map((p) => p.bk))) + 8, skraa = P.punkter.some((p) => p.tk !== oev), jl = [[X(0) - 6, Yk(P.punkter[0].tk)], ...P.punkter.map((p) => [X(p.s), Yk(p.tk)]), [X(L) + 6, Yk(P.punkter.at(-1).tk)]].map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" "), W = X(L) + 44, s = [];
  const T = (x, y, t, o = {}) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size || 2.5}"${o.bold ? ' font-weight="700"' : ""}${o.anchor ? ` text-anchor="${o.anchor}"` : ""} fill="${o.fill || "#111"}">${esc(t)}</text>`;
  s.push(`<polygon points="${jl} ${(X(L) + 6).toFixed(1)},${yB.toFixed(1)} ${X(0) - 6},${yB.toFixed(1)}" fill="#f1ece0"/>`, `<polyline points="${jl}" fill="none" stroke="#5b4b33" stroke-width="0.5"/>`, T(X(0) - 8, Yk(P.punkter[0].tk) + 0.8, skraa ? "Terræn" : `Terræn ${kt(oev)}`, { anchor: "end", size: 2.3 }), `<line x1="${X(0) - 6}" y1="${Yk(0)}" x2="${X(L) + 6}" y2="${Yk(0)}" stroke="#999" stroke-width="0.25" stroke-dasharray="2 1.5"/>`, T(X(0) - 8, Yk(0) + 0.8, "Gulv ±0,00", { anchor: "end", size: 2.3, fill: "#666" }));
  s.push(`<polyline points="${P.punkter.map((p) => `${X(p.s).toFixed(1)},${Yk(p.bk).toFixed(1)}`).join(" ")}" fill="none" stroke="#8a5a2b" stroke-width="1.1"/>`);
  let forrige = -99; for (const p of P.punkter) { p.lx = Math.max(X(p.s), forrige + 15); forrige = p.lx; }
  for (const p of P.punkter) { const x = X(p.s); if (p.broend) s.push(`<rect x="${x - 1.6}" y="${(Yk(p.tk) - 0.6).toFixed(1)}" width="3.2" height="${(Yk(p.bk) - Yk(p.tk) + 1.2).toFixed(1)}" fill="#fff" stroke="#111" stroke-width="0.35"/>`); else s.push(`<line x1="${x}" y1="${Yk(p.tk).toFixed(1)}" x2="${x}" y2="${Yk(p.bk)}" stroke="#111" stroke-width="0.25" stroke-dasharray="1.2 1"/>`); s.push(T(p.lx, Yk(p.tk) - 3, p.navn, { anchor: "middle", bold: true, size: 2.8 })); }
  P.straek.forEach((q, i) => { const a = P.punkter[i], b = P.punkter[i + 1], mx = (X(a.s) + X(b.s)) / 2, my = (Yk(a.bk) + Yk(b.bk)) / 2; if (X(b.s) - X(a.s) > 22) s.push(T(mx, my - 1.6, `${q.dim} · ${q.fald} ‰ · ${dk(q.m)} m`, { anchor: "middle", size: 2.3, fill: "#8a5a2b" })); });
  const rk = [["Station (m)", (p) => dk(p.s)], ["Terrænkote", (p) => kt(p.tk)], ["Bundkote", (p) => kt(p.bk)], ["Dybde (m)", (p) => dk(p.dybde, 2)]], ty = yB + 6;
  rk.forEach(([n, f], i) => { const y = ty + i * 5.2; s.push(`<line x1="4" y1="${y + 1.6}" x2="${W - 4}" y2="${y + 1.6}" stroke="#bbb" stroke-width="0.15"/>`, T(4, y, n, { size: 2.4, bold: true })); for (const p of P.punkter) s.push(T(p.lx, y, f(p), { anchor: "middle", size: 2.4 })); });
  const Hh = ty + rk.length * 5.2 + 8; s.push(T(4, Hh - 3, "Længder 1:200, højder 1:20 (ti gange overhøjde). Koter i forhold til gulv i stuen. Stikkets kote oplyses af forsyningen.", { size: 2.2, fill: "#555" }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${Hh.toFixed(0)}" width="${W.toFixed(0)}mm" height="${Hh.toFixed(0)}mm" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Længdeprofil"><rect width="${W.toFixed(0)}" height="${Hh.toFixed(0)}" fill="#fff"/>${s.join("")}</svg>`;
}

/**
 * Anbefalede løsninger pr. fag med begrundelse og alternativ – valgt ud fra huset (byggeår, varmekilde, varmetab, ventetider, grunden).
 * → [{ fag, valg, hvorfor, alternativ }]
 */
export function anbefalinger(m, { VT, V, vente = [], kloak, belastning } = {}) {
  const aar = m?.meta?.opfoert || 1975, ny = !m?.meta?.eksisterende, kilde = String(V?.varme?.kilde || ""), kw = VT ? VT.total_W / 1000 : null, ud = [], add = (fag, valg, hvorfor, alternativ = "") => ud.push({ fag, valg, hvorfor, alternativ });
  if (/fjernvarme/i.test(kilde)) add("Varmekilde", "Behold fjernvarmen", `Huset har fjernvarme, og en ny unit kan dække ${kw ? dk(kw) + " kW" : "varmebehovet"} og det varme vand. Det er normalt den billigste og mest driftssikre løsning, når den findes i vejen.`, "Luft til vand-varmepumpe, hvis fjernvarmen er dyr i dit område.");
  else add("Varmekilde", `Luft til vand-varmepumpe${kw ? ` på ca. ${Math.max(4, Math.ceil(kw + 1))} kW` : ""}`, `${kw ? `Varmetabet er ${dk(kw)} kW ved −12 °C, og der lægges ca. 1 kW til varmt vand. ` : ""}Varmepumpen giver lavt elforbrug, især sammen med gulvvarme, som kan køre med lav fremløbstemperatur.`, "Jordvarme (dyrere at anlægge, lidt billigere i drift, ingen udedel) – eller fjernvarme, hvis den kommer til vejen.");
  const hoej = VT?.rum.filter((r) => r.wm2 > 80) || [];
  add("Varmeafgivelse", ny || aar >= 2000 ? "Gulvvarme i alle rum" : "Radiatorer under vinduerne, gulvvarme i bad", ny || aar >= 2000 ? "Gulvvarme giver jævn varme, fri vægplads og passer til lav fremløbstemperatur." + (hoej.length ? ` ${hoej.map((r) => r.navn).join(", ")} taber over 80 W/m² – her skal der efterisoleres eller suppleres med en radiator.` : "") : "I et ældre hus er radiatorer billigst at beholde. Skift til lavtemperatur-radiatorer, hvis der sættes varmepumpe op.", ny || aar >= 2000 ? "" : "Gulvvarme ved en større renovering af gulvene.");
  add("Ventilation", "Balanceret ventilation med varmegenvinding", "Genvinder det meste af varmen i udsugningsluften og giver friskluft uden træk. Aggregatet stilles i bryggers eller teknikrum med kort vej til tag.", aar < 2010 ? "Behold den nuværende løsning, og sæt fugtstyret udsugning i bad og emhætte til det fri i køkkenet." : "");
  const lang = vente.filter((t) => !t.ok);
  add("Vand", lang.length ? "Rør-i-rør med cirkulation på det varme vand" : "Rør-i-rør uden cirkulation", lang.length ? `${lang.map((t) => `${t.navn} (${t.rum})`).join(", ")} får over 10 sekunders ventetid på varmt vand. En cirkulationsledning eller en placering af varmtvandsbeholderen tættere på løser det.` : "Alle tapsteder får varmt vand inden for 10 sekunder, så cirkulation er ikke nødvendig. Det sparer både rør og varmetab.", lang.length ? "Flyt teknikrummet tættere på bad og køkken." : "");
  if (kloak) add("Regnvand", kloak.faskine ? `Faskine på ${dk(kloak.faskine.vol)} m³ i haven` : "Regnvand til regnvandsstik ved vejen", kloak.faskine ? `Der er plads ${dk(kloak.faskine.afstandHus / 1000)} m fra huset. Nedsivning på egen grund aflaster kloakken, og mange kommuner betaler en del af tilslutningsbidraget tilbage.` : "Der er ikke plads til en faskine med de krævede afstande, eller du har valgt vejen.", kloak.faskine ? "Regnbed eller regnvandstønde som supplement. Lerjord kræver større faskine – lav en nedsivningstest først." : "Regnbed tættere på huset efter aftale med kommunen.");
  if (belastning) add("El", `Hovedsikring 3 × ${belastning.hovedsikring} A, ${belastning.hpfi} HPFI type A`, `Forventet samtidig belastning er ${dk(belastning.samtidig_kW)} kW. Grupperne er fordelt jævnt på de tre faser.`, "Læg tomrør til carport eller indkørsel nu, så en ladeboks kan sættes op senere uden at grave. Overvej transientbeskyttelse i tavlen.");
  return ud;
}

// Overslagspriser inkl. materialer og montage, ekskl. moms (erfaringstal – få altid tilbud)
const EL_PRIS = { stik: 900, bordstik: 1100, lampe: 900, afbryder: 750, kors: 950, data: 1200, roeg: 1100, udelampe: 1300, udestik: 1500, fast: 1200 };
const EL_NAVN = { stik: "Stikkontakt med jord", bordstik: "Dobbelt stikkontakt over bordplade", lampe: "Lampeudtag i loft", afbryder: "Afbryder", kors: "Korrespondanceafbryder", data: "Data-/antenneudtag", roeg: "Røgalarm, 230 V med batteri", udelampe: "Udvendigt lampeudtag, IP44", udestik: "Udvendig stikkontakt, IP44", fast: "Fast tilslutning" };
const sum = (rows) => ({ rows, total: rows.reduce((a, r) => a + r.beløb, 0) });
/** Stykliste for el med overslag: hvert slags punkt, tavle, grupper, HPFI og kabler. → { rows: [{ post, mængde, enhed, pris, beløb }], total } */
export function elStykliste(el, B = elBelastning(el)) {
  const n = {}; for (const p of el.punkter) if (EL_PRIS[p.type]) n[p.type] = (n[p.type] || 0) + 1;
  const rows = Object.entries(n).map(([t, a]) => ({ post: EL_NAVN[t], mængde: a, enhed: "stk", pris: EL_PRIS[t], beløb: a * EL_PRIS[t] })), tre = B.grupper.filter((g) => /^3×/.test(g.sikring)).length;
  // kabel: fra tavlen til hvert punkt i lige linjer langs væggene, plus op og ned
  const kabel = el.tavle ? Math.round(el.punkter.reduce((a, p) => a + (Math.abs(p.x - el.tavle.x) + Math.abs(p.y - el.tavle.y)) / 1000 * 0.45 + 1.5, 0)) : 0;
  rows.push({ post: `Gruppetavle med ${B.grupper.length} grupper`, mængde: 1, enhed: "stk", pris: 9000 + B.grupper.length * 450, beløb: 9000 + B.grupper.length * 450 }, { post: "Fejlstrømsafbryder HPFI type A", mængde: B.hpfi, enhed: "stk", pris: 1800, beløb: B.hpfi * 1800 });
  if (tre) rows.push({ post: "Tillæg, 400 V-tilslutning (komfur)", mængde: tre, enhed: "stk", pris: 1300, beløb: tre * 1300 });
  if (kabel) rows.push({ post: "Installationskabel i rør, 1,5–2,5 mm²", mængde: kabel, enhed: "m", pris: 45, beløb: kabel * 45 });
  return sum(rows);
}
/** Stykliste for vand og varme med overslag. */
export function vvsStykliste(V) {
  const t = V.vand.tapsteder.length, m = Math.round(V.vand.m.kv + V.vand.m.vv), g = V.varme.system === "gulv", A = Math.round(V.varme.rum.reduce((a, r) => a + r.areal, 0)), kr = V.varme.rum.reduce((a, r) => a + (r.kredse || 0), 0), rad = V.varme.punkter.filter((p) => p.type === "radiator").length;
  const rows = [{ post: "Tapsted tilsluttet (ventiler, armaturtilslutning)", mængde: t, enhed: "stk", pris: 1800, beløb: t * 1800 }, { post: "Rør-i-rør PEX 15 mm, koldt og varmt", mængde: m, enhed: "m", pris: 160, beløb: m * 160 }, { post: "Fordelerrør til brugsvand med skab", mængde: 1, enhed: "stk", pris: 7500, beløb: 7500 }, { post: "Stikledning Ø32 PE i jord", mængde: Math.max(1, Math.round(V.vand.m.stik)), enhed: "m", pris: 900, beløb: Math.max(1, Math.round(V.vand.m.stik)) * 900 }];
  if (g) rows.push({ post: "Gulvvarmeslange 16 mm, udlagt", mængde: Math.round(V.varme.m), enhed: "m", pris: 55, beløb: Math.round(V.varme.m) * 55 }, { post: `Gulvvarmefordeler med ${kr} kredse, styring og rumtermostater`, mængde: 1, enhed: "stk", pris: 8000 + kr * 1400, beløb: 8000 + kr * 1400 });
  else rows.push({ post: "Radiator med termostatventil, monteret", mængde: rad, enhed: "stk", pris: 4200, beløb: rad * 4200 }, { post: "Varmerør, frem og retur", mængde: Math.round(V.varme.m), enhed: "m", pris: 220, beløb: Math.round(V.varme.m) * 220 });
  if (g && rad) rows.push({ post: "Radiator med termostatventil, monteret", mængde: rad, enhed: "stk", pris: 4200, beløb: rad * 4200 });
  void A; return sum(rows);
}

const PEX_ID = { 15: 10, 18: 13, 22: 16, 28: 20 };
/**
 * Hastighed og trykfald i ledningen til hvert tapsted (det største af koldt og varmt): Darcy-Weisbach med glat rør (Blasius),
 * vand ved 10 °C, 30 % tillæg for bøjninger og ventiler. → [{ nr, navn, rum, dim, ls, m, v (m/s), kPa }], og det største tryktab.
 */
export function vandTryk(V) {
  const rows = []; for (const q of V?.vand?.tapsteder || []) { const l = V.vand.ledninger.find((x) => x.nr === q.nr && x.type === (q.vv > q.kv ? "vv" : "kv")) || V.vand.ledninger.find((x) => x.nr === q.nr); if (!l) continue;
    const d = (PEX_ID[+(/^(\d+)/.exec(l.dim)?.[1])] || 10) / 1000, ls = Math.max(q.kv, q.vv), L = (laengde(l.pts) / 1000) * 1.15, v = ls / 1000 / (Math.PI * (d / 2) ** 2), Re = (v * d) / 1.3e-6, lam = Re > 2300 ? 0.316 / Re ** 0.25 : 64 / Math.max(1, Re), dp = ((lam * L) / d) * 500 * v * v * 1.3;
    rows.push({ nr: q.nr, navn: q.navn, rum: q.rum, dim: l.dim, ls, m: r1(L), v: Math.round(v * 100) / 100, kPa: r1(dp / 1000) }); }
  return { rows, maks: rows.reduce((a, r) => (r.kPa > (a?.kPa ?? -1) ? r : a), null), note: "Hastigheden holdes på højst 2 m/s. Trykfaldet gælder rørene fra fordelerrøret; forsyningens tryk og måleren kommer oveni og regnes af VVS-installatøren." };
}
/**
 * Tryktab i ventilationskanalerne ad vejen fra aggregatet til hver ventil: friktion i spirorør (λ = 0,02), 25 % tillæg for bøjninger og afgreninger,
 * 30 Pa i ventilen og 15 Pa i lyddæmperen. → { indbl: { Pa, til }, udsug: { Pa, til }, rows }
 */
export function ventTryk(v) {
  if (!v?.aggregat || !v.kanaler?.length) return null; const R = (k) => { const d = k.dim / 1000, w = k.ls / 1000 / (Math.PI * (d / 2) ** 2), L = Math.hypot(k.pts[1][0] - k.pts[0][0], k.pts[1][1] - k.pts[0][1]) / 1000; return ((0.02 * L) / d) * 0.6 * w * w; }, rows = [];
  for (const p of v.punkter) { const stik = v.kanaler.find((k) => k.art === p.type && !k.hoved && Math.abs(k.pts[0][0] - p.x) < 5 && k.til === p.navn), hoved = v.kanaler.filter((k) => k.art === p.type && k.hoved && !k.ude && Math.min(k.pts[0][0], k.pts[1][0]) >= Math.min(p.x, v.aggregat.x) - 5 && Math.max(k.pts[0][0], k.pts[1][0]) <= Math.max(p.x, v.aggregat.x) + 5); if (!stik && !hoved.length) continue;
    rows.push({ art: p.type, til: p.navn, ls: p.ls, Pa: Math.round(((stik ? R(stik) : 0) + hoved.reduce((a, k) => a + R(k), 0)) * 1.25 + 30 + 15) }); }
  const maks = (art) => rows.filter((r) => r.art === art).reduce((a, r) => (r.Pa > (a?.Pa ?? -1) ? r : a), null);
  return { rows, indbl: maks("indbl"), udsug: maks("udsug"), note: "Tryktabet i kanalerne ad den længste vej. Aggregatets eget tryktab, indtag og afkast kommer oveni; montøren indregulerer anlægget." };
}

/**
 * Normaldetaljer for kloakken i 1:20, tegnet i mm med husets egne koter: ledningsgrav, rensebrønd, faskine og gennemføring i fundamentet.
 * Lagene følger almindelig udførelse (udjævningslag 100 mm, omkringfyldning til 100 mm over røret). → SVG eller "".
 */
export function kloakDetaljerSVG(k, { del = 0 } = {}) {
  if (!k?.koter) return ""; const R = k.broende.find((b) => b.type === "rensebroend"), F = k.faskine, fb = k.broende.find((b) => b.type === "faskine"), tk = k.koter.terraen, mm = (kote) => Math.round((tk - kote) * 1000), fmm = fb ? Math.round(((fb.dk ?? tk) - fb.bk) * 1000) : 0, s = [], fs = 72;
  const T = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || fs}"${o.bold ? ' font-weight="700"' : ""}${o.anchor ? ` text-anchor="${o.anchor}"` : ""} fill="${o.fill || "#111"}">${esc(t)}</text>`, box = (x, y, w, h, f, st = "#111", sw = 6, ex = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" stroke="${st}" stroke-width="${sw}"${ex}/>`, led = (x1, y1, x2, y2, t) => `<polyline points="${x1},${y1} ${x2},${y2} ${x2 + 60},${y2}" fill="none" stroke="#555" stroke-width="3"/><circle cx="${x1}" cy="${y1}" r="9" fill="#111"/>${T(x2 + 80, y2 + fs * 0.35, t)}`, jord = "#efe6d2";
  // 1. Ledningsgrav
  const d1 = R ? mm(R.bk) : 1200, g0 = 0, gw = 700, rc = d1 - 55; s.push(T(g0, -140, "1. Ledningsgrav", { bold: true, size: 70 }), box(g0 - 350, 0, gw + 700, d1 + 250, jord, "none", 0), `<line x1="${g0 - 350}" y1="0" x2="${g0 + gw + 350}" y2="0" stroke="#5b4b33" stroke-width="10"/>`,
    box(g0, 0, gw, 200, "#b9a37a", "#111", 4), box(g0, 200, gw, rc - 55 - 100 - 200, "#e3d3ae", "#111", 4), box(g0, rc - 155, gw, 310, "#f6edb0", "#111", 4), box(g0, d1, gw, 100, "#d9d9d4", "#111", 4), `<circle cx="${g0 + gw / 2}" cy="${rc}" r="55" fill="#fff" stroke="#8a5a2b" stroke-width="12"/>`,
    led(g0 + gw - 120, 100, g0 + gw + 120, 100, "Muld 200 mm"), led(g0 + gw - 120, (200 + rc - 155) / 2, g0 + gw + 120, (200 + rc - 155) / 2, "Tilfyldning, opgravet jord uden sten, komprimeret i lag"), led(g0 + gw - 120, rc - 60, g0 + gw + 120, rc - 60, "Omkringfyldning, sand/grus til 100 mm over røret"), led(g0 + gw / 2 + 40, rc, g0 + gw + 120, rc + 70, "Afløbsrør Ø110 PVC/PP, fald 20 ‰"), led(g0 + gw - 120, d1 + 50, g0 + gw + 120, d1 + 190, "Udjævningslag 100 mm sand"),
    T(g0, d1 + 330, `Bundkote ${kt(R ? R.bk : tk - 1.2)} ved rensebrønden · dybde ${dk(d1 / 1000, 2)} m · gravens bredde ca. 0,7 m`, { fill: "#444" }));
  // 2. Rensebrønd
  const x2 = 3300, bw = 315; s.push(T(x2 - 300, -140, `2. Rensebrønd ${R?.nr || ""} Ø315`, { bold: true, size: 70 }), box(x2 - 500, 0, 1300, d1 + 250, jord, "none", 0), `<line x1="${x2 - 500}" y1="0" x2="${x2 + 800}" y2="0" stroke="#5b4b33" stroke-width="10"/>`, box(x2, 0, bw, d1 + 60, "#fff", "#111", 8), box(x2 - 60, -30, bw + 120, 60, "#444", "#111", 4), box(x2 - 500, d1 - 110, 500, 110, "#fff", "#8a5a2b", 8), box(x2 + bw, d1 - 100, 485, 110, "#fff", "#8a5a2b", 8), box(x2 - 150, d1 + 60, bw + 300, 100, "#d9d9d4", "#111", 4),
    led(x2 + bw / 2, -10, x2 + bw + 200, -90, `Dæksel, kote ${kt(R?.dk ?? tk)} (terræn)`), led(x2 + bw / 2, d1 / 2, x2 + bw + 200, d1 / 2, "Opføringsrør Ø315, glat"), led(x2 + bw + 240, d1 - 45, x2 + bw + 330, d1 - 230, `Udløb Ø110, bundkote ${kt(R?.bk ?? 0)}`), led(x2 + bw / 2, d1 + 110, x2 + bw + 200, d1 + 200, "Brøndbund med gennemløb på 100 mm komprimeret sand"));
  const skift = s.length;
  // 3. Faskine
  if (F && fb) { const x3 = 6500, top = fmm - 110, fw = F.b * 1000, fh = F.h * 1000; s.push(T(x3 - 300, -140, `3. Faskine ${dk(F.vol)} m³ (tværsnit)`, { bold: true, size: 70 }), box(x3 - 500, 0, fw + 1000, top + fh + 300, jord, "none", 0), `<line x1="${x3 - 500}" y1="0" x2="${x3 + fw + 500}" y2="0" stroke="#5b4b33" stroke-width="10"/>`, box(x3, top, fw, fh, "#dbeafe", "#1f6fb2", 8, ' stroke-dasharray="40 24"'));
    for (let i = 1; i < Math.round(F.h / 0.4); i++) s.push(`<line x1="${x3}" y1="${top + i * 400}" x2="${x3 + fw}" y2="${top + i * 400}" stroke="#1f6fb2" stroke-width="4"/>`); for (let i = 1; i < Math.round(fw / 500); i++) s.push(`<line x1="${x3 + i * 500}" y1="${top}" x2="${x3 + i * 500}" y2="${top + fh}" stroke="#1f6fb2" stroke-width="4"/>`);
    s.push(box(x3 - 500, top, 500, 110, "#fff", "#1f6fb2", 8), led(x3 + fw - 150, top + fh / 2, x3 + fw + 200, top + fh / 2, `Regnvandskassetter ${dk(F.l)} × ${dk(F.b)} × ${dk(F.h)} m, 95 % hulrum`), led(x3 + fw - 20, top + 40, x3 + fw + 200, top - 110, "Geotekstil hele vejen rundt"), led(x3 - 250, top + 55, x3 + fw + 200, top + fh + 130, `Indløb Ø110, bundkote ${kt(fb.bk)}`), led(x3 + fw / 2, top / 2, x3 + fw + 200, top / 2 - 60, `Jorddækning ${dk(top / 1000, 2)} m`), T(x3 - 300, top + fh + 380, `Mindst 5 m fra huset og 2 m fra skel. Bunden skal ligge over grundvandet.`, { fill: "#444" })); }
  // 4. Gennemføring
  const G = k.gennem?.[0]; if (G) { const x4 = F && fb ? 11200 : 6500, gy = mm(G.bk) - 55, fy = Math.max(750, gy + 200); s.push(T(x4 - 300, -470, "4. Gennemføring i fundament", { bold: true, size: 70 }), box(x4 - 400, 0, 1500, fy + 500, jord, "none", 0), box(x4 + 300, -350, 300, 200, "#bdbdb8", "#111", 6), box(x4 + 300, -150, 300, fy + 150, "#bdbdb8", "#111", 6), box(x4 + 180, fy, 540, 250, "#cfcfcb", "#111", 6), box(x4 + 600, -150, 500, 100, "#cfcfcb", "#111", 6), box(x4 + 600, -50, 500, 250, "#f5e9a8", "#111", 4), `<line x1="${x4 - 400}" y1="0" x2="${x4 + 300}" y2="0" stroke="#5b4b33" stroke-width="10"/>`,
    box(x4 + 280, gy - 85, 340, 170, "#fff", "#555", 6), box(x4 - 400, gy - 55, 1500, 110, "#fff", "#8a5a2b", 8), led(x4 + 450, gy - 80, x4 + 1250, gy - 260, "Føringsrør Ø160 støbt i, fuget elastisk"), led(x4 + 900, gy, x4 + 1250, gy + 20, `Afløb Ø110, bundkote ${kt(G.bk)}`), led(x4 + 450, 300, x4 + 1250, 300, "Sokkel og fundament"), led(x4 + 850, -100, x4 + 1250, -200, "Terrændæk, gulv ±0,00"), led(x4 + 850, 80, x4 + 1250, -60 + 140, "Isolering")); }
  const W = (G ? (F && fb ? 11200 : 6500) + 3000 : F && fb ? 10800 : 6500), Hh = Math.max(d1, F && fb ? fmm + F.h * 1000 : 0) + 450, x0 = del === 2 ? 5900 : -450, vw = del === 1 ? 6350 : W - x0, vh = (del === 1 ? d1 + 500 : Hh) + 650, krop = del === 1 ? s.slice(0, skift) : del === 2 ? s.slice(skift) : s;
  if (del === 2 && !krop.length) return "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} -650 ${vw} ${vh}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Normaldetaljer for kloak"><rect x="${x0}" y="-650" width="${vw}" height="${vh}" fill="#fff"/>${krop.join("")}</svg>`;
}

/** Normaldetaljerne delt i to tegninger (grav og brønd · faskine og gennemføring), så de kan stå i 1:25 på et A3-ark. */
export const kloakDetaljeDele = (k) => [kloakDetaljerSVG(k, { del: 1 }), kloakDetaljerSVG(k, { del: 2 })].filter(Boolean);
