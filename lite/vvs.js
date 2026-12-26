// VVS: brugsvand (koldt og varmt fra teknikrummet til hvert tapsted, rør-i-rør) og varme (gulvvarme i kredse eller radiatorer under vinduerne).
// Vandstrømme er de normale forudsatte værdier for boliger; varmebehovet er et skøn efter byggeår. Vejledende forslag –
// vandinstallationer udføres af autoriseret VVS-installatør. Rene funktioner. Mål i mm.
import { varmetab } from "./inst-beregn.js";
import { antalRet, laegRet, maerke } from "./inst-ret.js";
import { levelView } from "./levels.js";
import { ark, dk, esc, iRum, laengde, naermestKant, omrids, rumAf, sanitet, streg, underlag, vaegSider, vinkel } from "./inst-grund.js";

/** PEX-rør: mindste dimension, der holder vandhastigheden på højst 2 m/s. id = indvendig diameter i mm. */
export const PEX = [{ navn: "15 mm", id: 10 }, { navn: "18 mm", id: 13 }, { navn: "22 mm", id: 16 }, { navn: "28 mm", id: 20 }];
export const pexDim = (q) => PEX.find((r) => (q / 1000) / (Math.PI * (r.id / 2000) ** 2) <= 2.0) || PEX.at(-1);
// Dimensionerende varmetab pr. m² efter byggeår (skøn for et fritliggende hus ved -12 °C ude)
const WM2 = (aar) => (aar >= 2018 ? 30 : aar >= 2006 ? 45 : aar >= 1979 ? 65 : aar >= 1961 ? 90 : 115);
const OPVARMET = new Set(["stue", "alrum", "koekken", "sove", "vaer", "bad", "toilet", "bryggers", "gang", "andet"]);

/**
 * VVS-plan for stueplanet. opts: { year, varme: "gulv" | "radiator", kilde: "Fjernvarme" | "Varmepumpe" | … }
 * → { teknik: { x, y, rum }, indfoering: [x, y], vand: { tapsteder[], ledninger: [{ type: "kv" | "vv" | "stik", pts, dim, til }], sum: { kv, vv }, m: { kv, vv, stik } },
 *     varme: { system, kilde, wm2, total_W, rum: [{ navn, areal, W, kredse, slange_m, radiatorer }], punkter: [{ type: "radiator" | "fordeler", x, y, W, rot }], ledninger, m }, noter[] }
 */
export const VAND_NYE = [["wc", "WC"], ["hv", "Håndvask"], ["br", "Bruser"], ["bk", "Badekar"], ["kv", "Køkkenvask"], ["om", "Opvask"], ["vm", "Vaskemaskine"], ["uv", "Udslagsvask"], ["uk", "Udekran"]];
export const VARME_NYE = [["radiator", "Radiator"]];
/** Etagens egen plan med dens egne rettelser. Teknikken står i stuen, så rørene udgår fra samme sted på planen (stigstreng). */
export function instEtagen(m, k) { if (!k) return m; const mv = levelView(m, k), t = vvsPlan(m)?.teknik; return { ...mv, inst: { ...(mv.inst || {}), ...(t ? { vvs: { teknik: [t.x, t.y] } } : {}) } }; }
export function vvsPlan(m, { year = m?.meta?.opfoert || 1975, varme, kilde = m?.meta?.varme || m?.program?.varme || "" } = {}) {
  const rum = rumAf(m).filter((r) => r.kind !== "ude"), O = omrids(m), ting = m.items || [], san = sanitet(m);
  const egen = m.inst?.vvs?.teknik, tek = egen ? { x: egen[0], y: egen[1] } : ting.find((t) => t.type === "teknik"), tr = (tek && rum.find((r) => iRum(r, tek.x, tek.y))) || rum.find((r) => r.kind === "bryggers") || rum.find((r) => r.kind === "gang") || rum[0]; if (!tr) return null;
  const teknik = { x: Math.round(tek ? tek.x : tr.cx), y: Math.round(tek ? tek.y : tr.cy), rum: tr.name }, T = [teknik.x, teknik.y], k = naermestKant(O, T), indfoering = [Math.round(k.p[0] + k.n[0] * 1500), Math.round(k.p[1] + k.n[1] * 1500)];
  // Brugsvand: en ledning til hvert tapsted fra fordelerrøret i teknikrummet. Udekran på væggen ved teknikrummet.
  const tap = san.filter((q) => q.kv || q.vv).map((q) => ({ ...q })); const ev = m.inst?.vand; tap.push(...laegRet([{ id: "uk1", type: "uk", navn: "Udekran", kort: "UK", x: Math.round(k.p[0] + k.n[0] * 150 + k.n[1] * 900), y: Math.round(k.p[1] + k.n[1] * 150 - k.n[0] * 900), rum: "Ude", kv: 0.2, vv: 0, afl: 0 }], ev && { slet: ev.slet, flyt: ev.flyt }));
  const ledninger = [{ type: "stik", pts: [indfoering, [Math.round(k.p[0]), Math.round(k.p[1])], T], dim: "Ø32 PE", til: "Vandstik og måler" }];
  // Rørene samles i ét bundt langs huset fra fordelerrøret og går vinkelret ud til hvert tapsted (koldt og varmt side om side)
  const bundt = []; tap.forEach((q, i) => { q.nr = i + 1; const dim = pexDim(Math.max(q.kv, q.vv)).navn; q.dim = dim; if (q.kv) ledninger.push({ type: "kv", pts: [[T[0], T[1] - 45], [q.x - 45, T[1] - 45], [q.x - 45, q.y]], dim, til: q.navn, nr: q.nr }); if (q.vv) ledninger.push({ type: "vv", pts: [[T[0], T[1] + 45], [q.x + 45, T[1] + 45], [q.x + 45, q.y]], dim, til: q.navn, nr: q.nr }); });
  for (const side of [-1, 1]) { const S = tap.filter((q) => (side < 0 ? q.x < T[0] : q.x >= T[0])).sort((a, c) => side * (a.x - c.x)); let fra = T[0]; S.forEach((q, i) => { const rest = S.slice(i), n = rest.reduce((a, t) => a + (t.kv ? 1 : 0) + (t.vv ? 1 : 0), 0); if (Math.abs(q.x - fra) > 400) bundt.push({ pts: [[fra, T[1]], [q.x, T[1]]], n }); fra = q.x; }); }
  const lm = (ty) => Math.round((ledninger.filter((l) => l.type === ty).reduce((a, l) => a + laengde(l.pts), 0) / 1000) * 1.15 * 10) / 10;   // +15 % til op- og nedføringer
  const vand = { tapsteder: tap, ledninger, bundt, sum: { kv: Math.round(tap.reduce((a, q) => a + q.kv, 0) * 10) / 10, vv: Math.round(tap.reduce((a, q) => a + q.vv, 0) * 10) / 10 }, m: { kv: lm("kv"), vv: lm("vv"), stik: lm("stik") } };
  // Varme
  const harRad = ting.some((t) => t.type === "radiator"), system = varme || (harRad ? "radiator" : year >= 2000 ? "gulv" : "radiator"), vr = [], eh = m.inst?.varme, VF = eh?.flyt?.vf || [teknik.x + 350, teknik.y], punkter = [{ id: "vf", type: "fordeler", x: VF[0], y: VF[1] }], vl = [], varmeAdv = [];
  // Varmetabet regnes pr. rum ud fra husets opbygning; kan det ikke regnes, bruges et skøn efter byggeåret
  let VT = null; try { VT = varmetab(m, { year }); } catch { /* opbygningen mangler */ }
  const wm2 = VT ? VT.wm2 : WM2(year);
  for (const [ri, r] of rum.entries()) {
    if (!OPVARMET.has(r.kind) || r.areal < 1.5) continue;
    const W = VT?.rum[ri]?.navn === r.name ? VT.rum[ri].W : Math.round((r.areal * WM2(year) * (r.kind === "bad" ? 1.25 : 1)) / 10) * 10, post = { ri, navn: r.name, areal: r.areal, W, wm2: Math.round(W / r.areal) };
    if (system === "gulv" && eh?.slet?.includes(`kr-${ri}`)) { post.kredse = 0; post.slange_m = 0; }
    else if (system === "gulv") { post.kredse = Math.max(1, Math.ceil(r.areal / 15)); post.slange_m = Math.round(r.areal / 0.15 + (2 * post.kredse * (Math.abs(r.cx - teknik.x) + Math.abs(r.cy - teknik.y))) / 1000); vl.push({ type: "gv", pts: vinkel(VF, [r.cx, r.cy], vr.length % 2 === 0), til: r.name, kredse: post.kredse }); punkter.push({ id: `kr-${ri}`, ri, type: "kreds", boks: { x0: r.cx - r.w / 2, y0: r.cy - r.d / 2, x1: r.cx + r.w / 2, y1: r.cy + r.d / 2 }, x: r.cx, y: r.cy, tekst: `${post.kredse} kreds${post.kredse > 1 ? "e" : ""} · ${post.W} W`, rum: r.name }); }
    else {
      const egne = ting.filter((t) => t.type === "radiator" && iRum(r, t.x, t.y)), n = egne.length || (r.kind === "gang" && r.areal < 6 ? 0 : Math.max(1, Math.round(W / 1400))), S = vaegSider(m, r), vin = S.flatMap((s) => s.vinduer.filter((v) => v.sill >= 500).map((v) => ({ s, v }))).sort((a, b) => b.v.b - b.v.a - (a.v.b - a.v.a));
      post.radiatorer = n;
      for (let i = 0; i < n; i++) { const e = egne[i], v = vin[i % Math.max(1, vin.length)], s0 = v?.s || S.find((s) => s.fri.length), [x, y] = e ? [e.x, e.y] : v ? v.s.punkt((v.v.a + v.v.b) / 2, 110) : s0 ? s0.punkt((s0.fri[0][0] + s0.fri[0][1]) / 2, 110) : [r.cx, r.cy]; punkter.push({ id: `ra-${ri}-${i}`, ri, type: "radiator", x: Math.round(x), y: Math.round(y), W: Math.round(W / n / 10) * 10, vand: e ? (((e.rot || 0) % 180) === 0) : s0 ? s0.vand : true, rum: r.name }); vl.push({ type: "rad", pts: vinkel(VF, [Math.round(x), Math.round(y)], i % 2 === 0), til: r.name }); }
    }
    vr.push(post);
  }
  // Rettelser med hånden (m.inst.varme): radiatorer sætter sig på nærmeste væg, og rummets varmetab deles mellem dem, der er der
  if (antalRet(eh)) {
    const plads = (p) => { const ri = [0, 350].map((l) => rum.findIndex((r) => iRum(r, p.x, p.y, l))).find((i) => i >= 0) ?? -1; if (ri < 0) return false; let b = null;
      for (const s of vaegSider(m, rum[ri])) for (const [a, c] of s.fri) { const h = Math.min(480, (c - a) / 2), u = Math.max(a + h, Math.min(c - h, s.u(p.x, p.y))), [x, y] = s.punkt(u, 110), d = Math.hypot(x - p.x, y - p.y) + (c - a < 900 ? 600 : 0); if (!b || d < b.d) b = { d, x, y, vand: s.vand }; }
      p.ri = ri; p.rum = rum[ri].name; if (b) { p.x = Math.round(b.x); p.y = Math.round(b.y); p.vand = b.vand; } return true; };
    const rad = laegRet(punkter.filter((p) => p.type === "radiator"), { ...eh, ekstra: (eh.ekstra || []).filter((q) => q.type === "radiator") }, { flyttet: plads, ny: (q) => { const p = { type: "radiator", x: q.x, y: q.y }; return plads(p) ? p : null; } }), andre = punkter.filter((p) => p.type !== "radiator");
    punkter.splice(0, punkter.length, ...andre, ...rad); vl.splice(0, vl.length, ...vl.filter((l) => l.type !== "rad"), ...rad.map((p, i) => ({ type: "rad", pts: vinkel(VF, [p.x, p.y], i % 2 === 0), til: p.rum })));
    for (const post of vr) { const R = rad.filter((p) => p.ri === post.ri), kr = andre.find((p) => p.type === "kreds" && p.ri === post.ri), foer = post.radiatorer || 0, W = kr ? post.W / 2 : post.W; for (const p of R) p.W = Math.round(W / R.length / 10) * 10; if (kr && R.length) kr.tekst = `${post.kredse} kreds${post.kredse > 1 ? "e" : ""} · ${Math.round(W / 10) * 10} W`;
      if (R.length || system !== "gulv") post.radiatorer = R.length; if (!R.length && !kr && (foer || system === "gulv")) varmeAdv.push(`${post.navn} har ingen varme (${post.W} W mangler).`); }
  }
  for (const p of vr) p.afgivere = [p.kredse != null && (p.kredse || !p.radiatorer) ? String(p.kredse) : "", p.radiatorer != null ? (p.kredse != null ? `${p.radiatorer} rad.` : String(p.radiatorer)) : ""].filter(Boolean).join(" + ");
  const total_W = vr.reduce((a, r) => a + r.W, 0), vm = Math.round(((system === "gulv" ? vr.reduce((a, r) => a + r.slange_m, 0) : (vl.reduce((a, l) => a + laengde(l.pts), 0) / 1000) * 2 * 1.1)) * 10) / 10;
  const noter = ["Vandinstallationen udføres som rør-i-rør (PEX) i gulv fra fordelerrør i teknikrummet. Alle samlinger er synlige og kan udskiftes.", "Vandstik, måler, kontraventil og afspærring sidder i teknikrummet. Varmt vand: højst 10 sekunders ventetid ved tapstedet.", system === "gulv" ? "Gulvvarme: 16 mm slange med 150 mm afstand, højst ca. 100 m pr. kreds, rumtermostat i hvert rum." : "Radiatorer står under vinduerne og kobles to-strenget med termostatventil.", ...(VT ? [`Varmetabet er regnet pr. rum: ${dk(total_W / 1000)} kW i alt (${wm2} W/m²).`, ...VT.forudsaetninger] : [`Varmebehovet er skønnet til ${wm2} W/m² ud fra byggeåret (${year}).`])];
  return { rettet: { vand: antalRet(ev) + (egen ? 1 : 0), varme: antalRet(eh) }, teknik, indfoering, vand, varme: { advarsler: varmeAdv, system, kilde: kilde || "ikke oplyst", wm2, beregnet: !!VT, VT, total_W, rum: vr, punkter, ledninger: vl, m: vm }, noter };
}

const C = { kv: "#1d6fd6", vv: "#d0352b", stik: "#0b4a8f", gv: "#e07a1f", rad: "#e07a1f" };
/** VVS-plan som tegning. lag: { vand, varme }. */
export function vvsSVG(m, V, { lag = { vand: true, varme: true }, title = "VVS – vand og varme" } = {}) {
  if (!(m.walls || []).length || !V) return ""; const fs = 250; let s = underlag(m, { fs });
  if (lag.varme) {
    for (const l of V.varme.ledninger) s += streg(l.pts, C[l.type], 22, "90 60", ' opacity=".7"');
    for (const p of V.varme.punkter) {
      if (p.type === "radiator") { const w = p.vand ? 900 : 130, h = p.vand ? 130 : 900; s += `<g${maerke(p.id, p.x, p.y)}><rect x="${p.x - w / 2}" y="${-p.y - h / 2}" width="${w}" height="${h}" fill="#fdebd8" stroke="${C.rad}" stroke-width="22"/><text x="${p.x}" y="${-p.y + (p.vand ? -150 : 0)}" ${p.vand ? "" : `transform="rotate(-90 ${p.x + 260} ${-p.y})" dx="260"`} font-size="${fs * 0.6}" text-anchor="middle" fill="#a8540b">${p.W} W</text></g>`; }
      else if (p.type === "kreds") {
        // slangen tegnet som slynger i rummet (vist med 300 mm mellem slyngerne, så tegningen kan læses – lægges med 150 mm)
        const B = p.boks, i = 260, x0 = B.x0 + i, x1 = B.x1 - i, y0 = B.y0 + i, y1 = B.y1 - i, vand = x1 - x0 >= y1 - y0, n = Math.max(1, Math.floor(((vand ? y1 - y0 : x1 - x0)) / 300)); let d = `M${x0.toFixed(0)} ${(-y0).toFixed(0)}`;
        if (x1 - x0 > 300 && y1 - y0 > 300) { for (let k = 0; k <= n; k++) { const t = k / Math.max(1, n), a = vand ? y0 + (y1 - y0) * t : x0 + (x1 - x0) * t, frem = k % 2 === 0; d += vand ? `${k ? `V${(-a).toFixed(0)}` : ""}H${(frem ? x1 : x0).toFixed(0)}` : `${k ? `H${a.toFixed(0)}` : ""}V${(-(frem ? y1 : y0)).toFixed(0)}`; } s += `<path d="${d}" fill="none" stroke="${C.gv}" stroke-width="18" opacity=".55"/>`; }
        const tw = p.tekst.length * fs * 0.36 + 200; s += `<g${maerke(p.id, p.x, p.y)}><rect x="${(p.x - tw / 2).toFixed(0)}" y="${(-p.y - fs * 0.62).toFixed(0)}" width="${tw.toFixed(0)}" height="${(fs * 1.0).toFixed(0)}" rx="60" fill="#fff" stroke="${C.gv}" stroke-width="14"/><text x="${p.x.toFixed(0)}" y="${(-p.y + fs * 0.1).toFixed(0)}" font-size="${fs * 0.62}" text-anchor="middle" fill="#a8540b" font-weight="600">${esc(p.tekst)}</text></g>`; }
      else s += `<g${maerke("vf", p.x, p.y)}><rect x="${p.x - 190}" y="${-p.y - 260}" width="380" height="520" fill="#fdebd8" stroke="${C.gv}" stroke-width="26"/><text x="${p.x}" y="${-p.y + 55}" font-size="150" text-anchor="middle" font-weight="700" fill="#a8540b">VF</text></g>`;
    }
  }
  if (lag.vand) {
    for (const b of V.vand.bundt || []) { const [p, q] = b.pts, mx = (p[0] + q[0]) / 2; s += `<line x1="${p[0]}" y1="${-p[1]}" x2="${q[0]}" y2="${-q[1]}" stroke="#cfe0f5" stroke-width="${130 + b.n * 14}"/>`; if (Math.abs(q[0] - p[0]) > 900) s += `<text x="${mx.toFixed(0)}" y="${(-p[1] - 150).toFixed(0)}" font-size="${fs * 0.58}" text-anchor="middle" fill="#0b4a8f" paint-order="stroke" stroke="#fff" stroke-width="36">${b.n} × PEX i tomrør</text>`; }
    for (const l of V.vand.ledninger) s += streg(l.pts, C[l.type], l.type === "stik" ? 44 : 24, l.type === "vv" ? "140 70" : "");
    for (const q of V.vand.tapsteder) s += `<g${maerke(q.id, q.x, q.y)}><circle cx="${q.x}" cy="${-q.y}" r="105" fill="#fff" stroke="${C.kv}" stroke-width="26"/>${q.vv ? `<path d="M${q.x} ${-q.y - 105}A105 105 0 0 1 ${q.x} ${-q.y + 105}Z" fill="${C.vv}"/>` : ""}<text x="${q.x + 160}" y="${-q.y - 130}" font-size="${fs * 0.6}" fill="#123" font-weight="600" paint-order="stroke" stroke="#fff" stroke-width="40">${q.nr ? `T${q.nr} ` : ""}${esc(q.kort)}</text></g>`;
    s += `<g${maerke("tek", V.teknik.x, V.teknik.y)}><rect x="${V.teknik.x - 260}" y="${-V.teknik.y - 260}" width="520" height="520" rx="50" fill="#e8f1fb" stroke="${C.stik}" stroke-width="30"/><text x="${V.teknik.x}" y="${-V.teknik.y + 55}" font-size="150" text-anchor="middle" font-weight="700" fill="${C.stik}">VVS</text><g font-size="105" font-weight="700" text-anchor="middle" fill="${C.stik}"><rect x="${V.teknik.x - 250}" y="${-V.teknik.y + 290}" width="235" height="170" fill="#fff" stroke="${C.stik}" stroke-width="18"/><text x="${V.teknik.x - 132}" y="${-V.teknik.y + 412}">VM</text><rect x="${V.teknik.x + 15}" y="${-V.teknik.y + 290}" width="235" height="170" fill="#fff" stroke="${C.vv}" stroke-width="18"/><text x="${V.teknik.x + 132}" y="${-V.teknik.y + 412}" fill="${C.vv}">VVB</text></g></g><path d="M${V.indfoering[0] - 130} ${-V.indfoering[1] - 130}L${V.indfoering[0] + 130} ${-V.indfoering[1] + 130}M${V.indfoering[0] + 130} ${-V.indfoering[1] - 130}L${V.indfoering[0] - 130} ${-V.indfoering[1] + 130}" stroke="${C.stik}" stroke-width="40"/><text x="${V.indfoering[0] - 100}" y="${-V.indfoering[1] - 220}" font-size="${fs * 0.62}" fill="${C.stik}" font-weight="600">Vandstik</text>`;
  }
  const L = (c, w, dash = "") => `<line x1="-200" y1="0" x2="200" y2="0" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
  const sig = [...(lag.vand ? [{ svg: L(C.kv, 28), t: "Koldt brugsvand (PEX, dimension i tabellen)" }, { svg: L(C.vv, 28, "140 70"), t: "Varmt brugsvand (PEX)" }, { svg: L(C.stik, 48), t: "Stikledning (Ø32 PE) til måler" }, { svg: `<circle r="100" fill="#fff" stroke="${C.kv}" stroke-width="26"/><path d="M0 -100A100 100 0 0 1 0 100Z" fill="${C.vv}"/>`, t: "Tapsted (rød halvdel = også varmt vand)" }, { svg: `<rect x="-130" y="-130" width="260" height="260" rx="30" fill="#e8f1fb" stroke="${C.stik}" stroke-width="26"/>`, t: `Teknik (${V.teknik.rum}): fordelerrør` }, { svg: `<rect x="-150" y="-90" width="300" height="180" fill="#fff" stroke="${C.stik}" stroke-width="18"/>`, t: "VM vandmåler med afspærring · VVB varmt vand" }, { svg: `<line x1="-200" y1="0" x2="200" y2="0" stroke="#cfe0f5" stroke-width="170"/>`, t: "Rørbundt i gulv (antal rør), T1, T2 … = tapsted" }] : []),
    ...(lag.varme ? [...(lag.vand ? [{ h: "Varme" }] : []), V.varme.system === "gulv" ? { svg: `<path d="M-180 -110H180V-30H-120V50H180V130H-180" fill="none" stroke="${C.gv}" stroke-width="26"/>`, t: "Gulvvarmeslange 16 mm (vist med dobbelt afstand)" } : { svg: `<rect x="-200" y="-50" width="400" height="100" fill="#fdebd8" stroke="${C.rad}" stroke-width="22"/>`, t: "Radiator med effekt" }, { svg: L(C.gv, 24, "90 60"), t: "Varmerør, frem og retur" }, { svg: `<rect x="-90" y="-130" width="180" height="260" fill="#fdebd8" stroke="${C.gv}" stroke-width="26"/>`, t: "Varmefordeler (VF)" }] : [])];
  const under = [lag.vand && `Vand: ${V.vand.tapsteder.length} tapsteder · forudsat ${dk(V.vand.sum.kv)} l/s koldt og ${dk(V.vand.sum.vv)} l/s varmt · ca. ${dk(V.vand.m.kv + V.vand.m.vv, 0)} m rør`, lag.varme && `Varme: ${V.varme.system === "gulv" ? "gulvvarme" : "radiatorer"} · ${V.varme.kilde} · ca. ${dk(V.varme.total_W / 1000)} kW (${V.varme.beregnet ? "beregnet varmetab ved -12 °C" : "skøn"}, ${V.varme.wm2} W/m²)`, "Forslag. Vand og varme udføres af autoriseret VVS-installatør."].filter(Boolean);
  return ark(m, s, { titel: title, sig, under, fs, bredSig: 24, ekstra: lag.vand ? [V.indfoering] : [] }).replace("<svg ", '<svg class="cad-install" ');
}
