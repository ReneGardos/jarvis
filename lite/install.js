// Installationer: el-plan (stik, lampeudtag, afbrydere ved dørene, faste tilslutninger, røgalarmer, udvendig el, grupper og tavle)
// og ventilation (luftmængder efter BR18's niveauer, anlægstype efter byggeår, indblæsning/udsugning).
// Punkterne sættes på de rigtige vægge: aldrig i en døråbning, afbryderen ved dørens lukkeside, bordstik ved køkkenet.
// Vejledende projektforslag – el skal udføres af autoriseret elinstallatør, og ventilation dimensioneres endeligt af montøren. Rene funktioner.
import { itemBox } from "./cad-items.js";
import { antalRet, instRet, laegRet, maerke } from "./inst-ret.js";
import { outerBox } from "./cad-plan.js";
import { streetSide } from "./kloak.js";
import { ark, esc, iRum, langsVaeg, naermestKant, omrids, rumAf, streg, underlag, vaegSider } from "./inst-grund.js";

const VAAD = new Set(["bad", "toilet", "bryggers"]);
const rot = (ind) => (Math.atan2(ind[0], ind[1]) * 180) / Math.PI;   // symbolet peger ind i rummet (tegningens y er vendt)

/**
 * El-plan for stueplanet.
 * → { rum: [{ navn, areal, stik, lamper, afbrydere, faste[], gruppe: { lys, stik } }], punkter: [{ type, x, y, rot, rum, tekst }], traek: [[fra, til]],
 *     grupper: [{ nr, navn, sikring, rum[] }], tavle: { x, y, rum }, total: { stik, lamper, afbrydere, grupper, hpfi, roegalarmer, ude }, noter[] }
 * Punkttyper: stik, bordstik (dobbelt over bordplade), fast, lampe, afbryder, kors (korrespondance), roeg, data, udelampe, udestik, tavle.
 */
export function elPlan(m) {
  const rooms = rumAf(m).filter((r) => r.kind !== "ude"), punkter = [], rum = [], traek = [], ting = m.items || [], udeSet = new Map();
  const put = (type, x, y, r, o = {}) => { const ri = rooms.indexOf(r), p = { id: `${type}-${ri}-${punkter.filter((q) => q.type === type && q.ri === ri).length}`, ri, type, x: Math.round(x), y: Math.round(y), rot: 0, rum: r?.name || "", ...o }; punkter.push(p); return p; };
  const koekRum = rooms.find((r) => ting.some((t) => t.type === "koekken" && iRum(r, t.x, t.y)));   // køkkenet står kun ét sted, også når to rum hedder alrum
  for (const r of rooms) {
    const A = r.areal, k = r.kind, sider = vaegSider(m, r), her = ting.filter((t) => iRum(r, t.x, t.y)); let stik, lamper, faste = [];
    const koek = her.find((t) => t.type === "koekken"), harKoek = k === "koekken" || (k === "alrum" && (koekRum ? koekRum === r : rooms.find((x) => x.kind === "alrum" || x.kind === "koekken") === r));
    if (k === "stue") { stik = Math.max(4, Math.ceil(A / 4)); lamper = Math.max(1, Math.round(A / 14)); }
    else if (k === "alrum") { stik = Math.max(5, Math.ceil(A / 4)); lamper = Math.max(2, Math.round(A / 12)); }
    else if (k === "koekken") { stik = 3; lamper = Math.max(1, Math.round(A / 8)); }
    else if (k === "sove") { stik = 4; lamper = 1; } else if (k === "vaer") { stik = Math.max(3, Math.ceil(A / 3.5)); lamper = 1; }
    else if (k === "bad") { stik = 0; lamper = Math.max(1, Math.round(A / 5)); faste = ["Gulvvarme-termostat/ventilator"]; }
    else if (k === "toilet") { stik = 0; lamper = 1; } else if (k === "bryggers") { stik = 1; lamper = 1; }
    else { stik = Math.max(1, Math.round(A / 8)); lamper = Math.max(1, Math.round(A / 7)); }
    // Stikkontakter på de frie vægstykker
    const P = langsVaeg(sider, stik, { mindst: k === "gang" ? 1800 : 1100 }); let nStik = 0;
    for (const p of P) { put("stik", p.x, p.y, r, { rot: rot(p.ind) }); nStik++; }
    // Køkken: dobbelte stik over bordpladen og faste tilslutninger ved hvidevarerne
    if (harKoek) {
      const b = koek ? itemBox(koek) : null, B = (koek && r.dele.find((q) => koek.x >= q.x0 && koek.x <= q.x1 && koek.y >= q.y0 && koek.y <= q.y1)) || r.dele.at(-1), lang = b ? b.x1 - b.x0 >= b.y1 - b.y0 : true, x0 = b ? b.x0 : B.x0 + 300, x1 = b ? b.x1 : B.x1 - 300, y0 = b ? b.y0 : B.y1 - 600, y1 = b ? b.y1 : B.y1;
      // bordpladens bagkant = den side af rækken, der ligger nærmest en væg
      const bag = lang ? (Math.abs(y1 - B.y1) <= Math.abs(y0 - B.y0) ? { y: y1, ind: [0, -1] } : { y: y0, ind: [0, 1] }) : Math.abs(x1 - B.x1) <= Math.abs(x0 - B.x0) ? { x: x1, ind: [-1, 0] } : { x: x0, ind: [1, 0] };
      const L = lang ? x1 - x0 : y1 - y0, nB = Math.max(2, Math.min(4, Math.round(L / 1200))), pos = (f) => (lang ? [x0 + L * f, bag.y] : [bag.x, y0 + L * f]);
      for (let i = 0; i < nB; i++) { const [x, y] = pos((i + 0.5) / nB); put("bordstik", x, y, r, { rot: rot(bag.ind) }); nStik++; }
      const F = [["komfur", "Komfur/kogeplade (400 V)", "K"], ["hoejskab", "Ovn", "OV"], ["opvask", "Opvaskemaskine", "OM"], ["koeleskab", "Køl/frys", "KF"], [null, "Emhætte", "EM"]];
      F.forEach(([ty, navn, kort], i) => { const t = ty && her.find((q) => q.type === ty), [x, y] = t ? [t.x, t.y] : pos((i + 0.5) / F.length), d = t ? 0 : 330; faste.push(navn); put("fast", x + bag.ind[0] * d, y + bag.ind[1] * d, r, { tekst: kort, navn }); });
    }
    if (k === "bad" || k === "toilet") { const hv = her.find((t) => t.type === "haandvask" || t.type === "vaskeskab"), br = her.find((t) => t.type === "bruser" || t.type === "badekar"), s = sider.filter((q) => q.fri.length).map((q) => { const [a, b] = q.fri.reduce((p, c) => (c[1] - c[0] > p[1] - p[0] ? c : p)), u = hv ? Math.max(a + 150, Math.min(b - 150, q.u(hv.x, hv.y) + 450)) : (a + b) / 2, pt = q.punkt(u); return { q, pt, d: (hv ? Math.hypot(pt[0] - hv.x, pt[1] - hv.y) : 0) - (br ? Math.min(1500, Math.hypot(pt[0] - br.x, pt[1] - br.y)) : 0) }; }).sort((p, q) => p.d - q.d)[0]; if (s && (!br || Math.hypot(s.pt[0] - br.x, s.pt[1] - br.y) > 700)) { put("stik", s.pt[0], s.pt[1], r, { rot: rot(s.q.ind), tekst: "IP44" }); nStik++; } }
    if (k === "bryggers") for (const [ty, navn, kort] of [["vask", "Vaskemaskine", "VM"], ["tumbler", "Tørretumbler", "TT"]]) { const alle = her.filter((q) => q.type === ty), t = ty === "tumbler" ? alle[0] || her.filter((q) => q.type === "vask")[1] : alle[0], B = r.bbox; faste.push(navn); put("fast", t ? t.x : B.x0 + (ty === "vask" ? 350 : 1000), t ? t.y : B.y0 + 350, r, { tekst: kort, navn }); }
    const tek = her.find((t) => t.type === "teknik"); if (tek) { faste.push("Varmeunit/teknik"); put("fast", tek.x, tek.y, r, { tekst: "VU", navn: "Varmeunit/teknik" }); }
    // Lampeudtag i loftet
    const lys = [], totA = r.dele.reduce((q, B) => q + (B.x1 - B.x0) * (B.y1 - B.y0), 0) || 1; let rest = lamper;
    [...r.dele].sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0)).forEach((B, bi, alle) => {
      const w = B.x1 - B.x0, d = B.y1 - B.y0, n = bi === alle.length - 1 ? rest : Math.min(rest, Math.max(bi ? 0 : 1, Math.round((lamper * w * d) / totA))); rest -= n; if (n <= 0) return;
      const nx = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * (w / Math.max(1, d)))))), ny = Math.ceil(n / nx);
      for (let i = 0; i < n; i++) lys.push(put("lampe", B.x0 + (w * ((i % nx) + 0.5)) / nx, B.y0 + (d * (Math.floor(i / nx) + 0.5)) / ny, r, VAAD.has(k) && k !== "bryggers" ? { tekst: "IP44" } : {}));
    });
    // Afbrydere ved dørene (lukkesiden = den side med mest væg)
    const doere = sider.flatMap((s) => s.doere.map((d) => ({ s, d }))), afb = [];
    for (const { s, d } of doere.slice(0, 3)) {
      const kand = [d.a - 220, d.b + 220].filter((u) => u > s.a + 60 && u < s.b - 60), u = kand.sort((p, q) => Math.min(q - s.a, s.b - q) - Math.min(p - s.a, s.b - p))[0]; if (u == null) continue;
      const [x, y] = s.punkt(u); afb.push(put(doere.length > 1 ? "kors" : "afbryder", x, y, r, { rot: rot(s.ind) }));
      if (d.ude) { const mid = (d.a + d.b) / 2, nk = `${Math.round(mid / 200)}:${s.side}:${Math.round(s.c / 200)}`; if (!udeSet.has(nk)) udeSet.set(nk, { s, d, r, u }); }
    }
    if (!afb.length) afb.push(put("afbryder", r.bbox.x0 + 250, r.bbox.y0, r, { rot: 0 }));
    if ((k === "stue" || k === "alrum" || k === "sove" || k === "vaer") && P[0]) put("data", P[0].x + (P[0].side === "S" || P[0].side === "N" ? 320 : 0), P[0].y + (P[0].side === "W" || P[0].side === "E" ? 320 : 0), r, { rot: rot(P[0].ind) });
    rum.push({ navn: r.name, areal: A, stik: nStik, lamper, afbrydere: afb.length, faste, kind: k, cx: r.cx });
  }
  // Røgalarmer: i gang/entré (flugtvejen uden for soverummene); ellers i det største opholdsrum
  const gange = rooms.filter((r) => r.kind === "gang"), ra = gange.length ? gange : rooms.filter((r) => r.kind === "stue" || r.kind === "alrum").slice(0, 1);
  for (const r of ra) put("roeg", r.cx + Math.min(700, r.w / 4), r.cy, r, { tekst: "RA" });
  // Udvendigt: lampe ved hver yderdør, stik ved de to første
  let nu = 0; for (const { s, d, r, u } of udeSet.values()) { const t = (d.w.thickness || 300) + 180, [x, y] = s.punkt((d.a + d.b) / 2 + (u < d.a ? -1 : 1) * (d.o.width / 2 + 250), -t); put("udelampe", x, y, r, { tekst: "IP44" }); if (nu++ < 2) { const [sx, sy] = s.punkt((d.a + d.b) / 2 - (u < d.a ? -1 : 1) * (d.o.width / 2 + 300), -(d.w.thickness || 300) - 40); put("udestik", sx, sy, r, { rot: rot([-s.ind[0], -s.ind[1]]), tekst: "IP44" }); } }
  // Tavle: bryggers/teknik, ellers entré/gang – på et frit vægstykke
  const tr = rooms.find((r) => r.kind === "bryggers") || rooms.find((r) => /entr/i.test(r.name)) || rooms.find((r) => r.kind === "gang") || rooms[0]; let tavle = null;
  if (tr) { const s = vaegSider(m, tr).filter((q) => q.fri.length).sort((p, q) => Math.max(...q.fri.map(([a, b]) => b - a)) - Math.max(...p.fri.map(([a, b]) => b - a)))[0], f = s?.fri.reduce((p, c) => (c[1] - c[0] > p[1] - p[0] ? c : p)), [x, y] = s ? s.punkt(Math.min(f[1] - 250, f[0] + 400), 130) : [tr.bbox.x0 + 300, tr.bbox.y1 - 300]; tavle = { x: Math.round(x), y: Math.round(y), rum: tr.name }; put("tavle", x, y, tr, { rot: s ? rot(s.ind) : 0 }); }
  // Rettelser med hånden (m.inst.el): fjernede, flyttede og egne punkter. Ting på væggen sættes ind på nærmeste væg i rummet.
  const ret = m.inst?.el || {}, PAA_VAEG = new Set(["stik", "bordstik", "afbryder", "kors", "data"]);
  const saet = (p) => { const ri = rooms.findIndex((r) => iRum(r, p.x, p.y, 350)); if (ri < 0) return; p.ri = ri; p.rum = rooms[ri].name; if (!PAA_VAEG.has(p.type)) return;
    let best = null; for (const q of vaegSider(m, rooms[ri])) for (const [a, b] of q.fri.length ? q.fri : []) { const u = Math.max(a + 60, Math.min(b - 60, q.u(p.x, p.y))), [x, y] = q.punkt(u), d = Math.hypot(x - p.x, y - p.y); if (!best || d < best.d) best = { d, x, y, q }; }
    if (best) { p.x = Math.round(best.x); p.y = Math.round(best.y); p.rot = rot(best.q.ind); } };
  for (const id of ret.slet || []) { const i = punkter.findIndex((q) => q.id === id); if (i >= 0 && punkter[i].type !== "tavle") punkter.splice(i, 1); }
  for (const [id, xy] of Object.entries(ret.flyt || {})) { const q = punkter.find((x) => x.id === id); if (q) { q.x = xy[0]; q.y = xy[1]; q.flyttet = true; saet(q); if (q.type === "tavle" && tavle) { tavle = { x: q.x, y: q.y, rum: q.rum }; } } }
  for (const e of ret.ekstra || []) { const q = { id: `x-${e.id}`, ri: -1, type: e.type, x: e.x, y: e.y, rot: 0, rum: "", egen: true, ...(e.type === "fast" ? { tekst: e.tekst || "F", navn: e.navn || "Fast tilslutning" } : {}) }; saet(q); punkter.push(q); }
  const erStik = (q) => q.type === "stik" || q.type === "bordstik", erAfb = (q) => q.type === "afbryder" || q.type === "kors";
  rum.forEach((r, i) => { const her = punkter.filter((q) => q.ri === i); r.stik = her.filter(erStik).length; r.lamper = her.filter((q) => q.type === "lampe").length; r.afbrydere = her.filter(erAfb).length; });
  for (const l of punkter.filter((q) => q.type === "lampe")) { const A = punkter.filter((q) => erAfb(q) && q.ri === l.ri); if (A.length) { const a = A.reduce((p, q) => (Math.hypot(q.x - l.x, q.y - l.y) < Math.hypot(p.x - l.x, p.y - l.y) ? q : p)); traek.push([[a.x, a.y], [l.x, l.y]]); } }
  // Målerskab på ydervæggen ved tavlen og stikledning i jord ud mod vejen
  let stik = null; if (tavle) { const k = naermestKant(omrids(m), [tavle.x, tavle.y]), ms = [Math.round(k.p[0] + k.n[0] * 140), Math.round(k.p[1] + k.n[1] * 140)], ob = outerBox(m), sd = streetSide(m, ob), g = m.site?.grundPts, ud = [Math.round(ms[0] + k.n[0] * 1400), Math.round(ms[1] + k.n[1] * 1400)];
    const maal = sd === "S" ? [ud[0], g?.length >= 3 ? Math.min(...g.map((p) => p[1])) : ob.minY - 6000] : sd === "N" ? [ud[0], g?.length >= 3 ? Math.max(...g.map((p) => p[1])) : ob.maxY + 6000] : sd === "W" ? [g?.length >= 3 ? Math.min(...g.map((p) => p[0])) : ob.minX - 6000, ud[1]] : [g?.length >= 3 ? Math.max(...g.map((p) => p[0])) : ob.maxX + 6000, ud[1]];
    const L2 = Math.hypot(maal[0] - ud[0], maal[1] - ud[1]) || 1, kort = L2 > 3000 ? [Math.round(ud[0] + ((maal[0] - ud[0]) / L2) * 3000), Math.round(ud[1] + ((maal[1] - ud[1]) / L2) * 3000)] : maal.map(Math.round);
    stik = { ms, pts: [ms, ud, kort], tilSkel: maal.map(Math.round), m: Math.round((Math.hypot(ud[0] - ms[0], ud[1] - ms[1]) + Math.hypot(maal[0] - ud[0], maal[1] - ud[1])) / 100) / 10 }; }
  // Grupper: rummene fordeles zonevis (fra venstre mod højre), hvidevarer på egne grupper
  const tot = { stik: rum.reduce((q, r) => q + r.stik, 0), lamper: rum.reduce((q, r) => q + r.lamper, 0), afbrydere: rum.reduce((q, r) => q + r.afbrydere, 0) };
  const zone = [...rum].sort((a, b) => a.cx - b.cx), nStik = Math.max(2, Math.ceil(tot.stik / 12)), nLys = Math.max(1, Math.ceil(tot.lamper / 12)), grupper = [];
  const fordel = (n, vaegt) => { const G = Array.from({ length: n }, () => ({ rum: [], v: 0 })), sum = zone.reduce((q, r) => q + r[vaegt], 0) || 1; let i = 0, acc = 0; for (const r of zone) { if (i < n - 1 && acc >= (sum * (i + 1)) / n) i++; G[i].rum.push(r.navn); acc += r[vaegt]; } return G; };
  fordel(nLys, "lamper").forEach((g, i) => grupper.push({ navn: `Lys ${i + 1}`, sikring: "10 A", rum: g.rum, art: "lys" }));
  fordel(nStik, "stik").forEach((g, i) => grupper.push({ navn: `Stikkontakter ${i + 1}`, sikring: "13 A", rum: g.rum, art: "stik" }));
  for (const r of rum) for (const f of r.faste.filter((x) => !/termostat|Emhætte|Køl/i.test(x))) grupper.push({ navn: f, sikring: /400/.test(f) ? "3×16 A" : /ovn|vask|tumbler|opvask/i.test(f) ? "13 A (egen gruppe)" : "10 A", rum: [r.navn], art: "fast" });
  if (udeSet.size) grupper.push({ navn: "Udvendig el (lamper og stik)", sikring: "10 A", rum: ["Ude"], art: "ude" });
  grupper.forEach((g, i) => (g.nr = i + 1));
  const grLys1 = grupper.find((g) => g.art === "lys")?.nr, grUde = grupper.find((g) => g.art === "ude")?.nr;
  for (const p of punkter) { const R = rum[p.ri], st = grupper.find((g) => g.art === "stik" && g.rum.includes(p.rum))?.nr, ly = grupper.find((g) => g.art === "lys" && g.rum.includes(p.rum))?.nr; void R;
    p.gruppe = p.type === "stik" || p.type === "bordstik" ? st : p.type === "lampe" || p.type === "afbryder" || p.type === "kors" ? ly : p.type === "fast" ? grupper.find((g) => g.art === "fast" && g.navn === p.navn && g.rum[0] === p.rum)?.nr ?? st : p.type === "udelampe" || p.type === "udestik" ? grUde : p.type === "roeg" ? grLys1 : undefined; }
  for (const r of rum) { r.gruppe = { lys: grupper.find((g) => g.art === "lys" && g.rum.includes(r.navn))?.nr, stik: grupper.find((g) => g.art === "stik" && g.rum.includes(r.navn))?.nr }; delete r.cx; }
  const noter = ["Tallet ved hvert punkt er gruppens nummer i tavlen.", "Sædvanlige monteringshøjder over gulv: stikkontakter 0,3 m, afbrydere 1,05 m, stik over køkkenbord 1,15 m.", "Alle grupper beskyttes af fejlstrømsafbryder (HPFI/HFI type A, 30 mA).", "Bad og toilet: kun materiel, der er godkendt til området (mindst IP44 nær bruser og håndvask), og ingen stik i bruseområdet.", "Røgalarmer tilsluttes 230 V og har batteri som reserve.", "Hovedsikring og stikledning fastlægges af elinstallatøren sammen med netselskabet (typisk 3 × 25 A; 35 A med varmepumpe eller ladeboks)."];
  return { rum, punkter, traek, grupper, tavle, stik, noter, rettet: (ret.slet?.length || 0) + Object.keys(ret.flyt || {}).length + (ret.ekstra?.length || 0), total: { ...tot, grupper: grupper.length, hpfi: grupper.length > 12 ? 2 : 1, roegalarmer: punkter.filter((q) => q.type === "roeg").length, ude: udeSet.size } };
}

/** Typer, man selv kan sætte ind på el-planen. */
export const EL_NYE = [["stik", "Stik"], ["lampe", "Lampe"], ["afbryder", "Afbryder"], ["data", "Data"], ["roeg", "Røgalarm"], ["udelampe", "Udelampe"]];
/** Ret el-planen i stueplan med hånden (se inst-ret.js for handlingerne). → ny model */
export const elRet = (m, h) => instRet(m, "el", h);
/** Ventiler, man selv kan sætte ind på ventilationsplanen. */
export const VENT_NYE = [["indbl", "Indblæsning"], ["udsug", "Udsugning"]];

/** Mindste standardkanal (mm), der fører q l/s ved højst v m/s. */
export const ventDim = (q, v = 3) => { const d = Math.sqrt((4 * q) / 1000 / (Math.PI * v)) * 1000; return [100, 125, 160, 200, 250, 315].find((x) => x >= d) || 315; };
const UDSUG = { koekken: 20, alrum: 20, bad: 15, toilet: 10, bryggers: 10 };
/** Ventilation. year = byggeår. Returnerer { areal, grund_ls, udsug_ls, krav_ls, system, begrundelse, punkter, kanal_m, aggregat }. */
export function ventPlan(m, { year = 1975 } = {}) {
  const rooms = rumAf(m).filter((r) => r.kind !== "ude"), areal = Math.round(rooms.reduce((q, r) => q + r.areal, 0) * 10) / 10, grund = Math.round(areal * 0.3 * 10) / 10;
  const ud = rooms.filter((r) => UDSUG[r.kind]).map((r) => ({ id: `ud-${rooms.indexOf(r)}`, ri: rooms.indexOf(r), type: "udsug", navn: r.name, ls: UDSUG[r.kind], x: r.cx, y: r.cy }));
  const udsug = ud.reduce((q, p) => q + p.ls, 0), op = rooms.filter((r) => ["stue", "sove", "vaer"].includes(r.kind) || (r.kind === "alrum" && r.areal > 25)), opA = op.reduce((q, r) => q + r.areal, 0) || 1;
  // Frisk luft: mindst 10 l/s i soveværelset (to personer) og 6 l/s i hvert værelse; resten fordeles efter areal. Kravet hæves, hvis det skal til.
  const MIN = { sove: 10, vaer: 6 }, mind = op.reduce((q, r) => q + (MIN[r.kind] || 0), 0), krav = Math.max(grund, udsug, mind + (op.some((r) => !MIN[r.kind]) ? 10 : 0)), frie = op.filter((r) => !MIN[r.kind]), frieA = frie.reduce((q, r) => q + r.areal, 0) || 1, rest = Math.max(0, krav - mind);
  const ind = op.map((r) => ({ id: `in-${rooms.indexOf(r)}`, ri: rooms.indexOf(r), type: "indbl", navn: r.name, ls: Math.round(MIN[r.kind] ? MIN[r.kind] + (frie.length ? 0 : (rest * r.areal) / opA) : (rest * r.areal) / frieA), x: r.bbox.x0 + r.w * 0.5, y: r.bbox.y0 + r.d * 0.3 }));
  // udsugningen skaleres op, så den balancerer med kravet
  const f = udsug ? krav / udsug : 1; for (const p of ud) p.ls = Math.round(p.ls * f);
  const system = year >= 2010 ? "Balanceret ventilation med varmegenvinding" : year >= 1980 ? "Mekanisk udsugning med friskluftventiler" : "Naturlig ventilation (aftrækskanaler og friskluftventiler)";
  const begrundelse = year >= 2010 ? "Huse fra 2010 og frem er normalt født med balanceret ventilation med varmegenvinding." : `Huse fra ${year} har typisk ${year >= 1980 ? "udsugning i køkken og bad" : "naturligt aftræk"}. Ved en større renovering anbefales balanceret ventilation med varmegenvinding (genvinder 80-90 % af varmen).`;
  const tr = rooms.find((r) => r.kind === "bryggers") || rooms.find((r) => r.kind === "gang") || rooms[0];
  const egetA = m.inst?.vent?.aggregat, rA = egetA && rooms.find((r) => iRum(r, egetA[0], egetA[1], 200));
  const aggregat = rA ? { x: egetA[0], y: egetA[1], rum: rA.name, flyttet: true } : tr ? { x: tr.bbox.x1 - 400, y: tr.bbox.y1 - 400, rum: tr.name } : null;
  // Rettelser med hånden (m.inst.vent): ventiler flyttes, fjernes og sættes ind; en luftmængde, der er sat med hånden, står fast,
  // og resten fordeles, så udsugning og indblæsning stadig giver kravet. To ventiler i samme rum deler rummets luft.
  const e = m.inst?.vent, rettet = antalRet(e), advarsler = []; let pts = [...ud, ...ind];
  if (rettet) {
    const plads = (p) => { const ri = [0, 350].map((l) => rooms.findIndex((r) => iRum(r, p.x, p.y, l))).find((i) => i >= 0) ?? -1; if (ri < 0) return false; p.ri = ri; p.navn = rooms[ri].name; return true; };
    pts = laegRet(pts, e, { flyttet: plads, ny: (q) => { const p = { type: q.type, x: q.x, y: q.y, ls: null }; return plads(p) ? p : null; } });
    for (const [art, ord] of [["udsug", "udsugning"], ["indbl", "indblæsning"]]) {
      const T = pts.filter((p) => p.type === art); for (const ri of new Set(T.map((p) => p.ri))) { const R = T.filter((p) => p.ri === ri), v = R.reduce((a, p) => a + (p.ls || 0), 0) || 10; for (const p of R) p.v = v / R.length; }
      for (const p of T) if (e.ls?.[p.id] != null) { p.ls = e.ls[p.id]; p.fast = true; }
      const fri = T.filter((p) => !p.fast), sat = T.filter((p) => p.fast).reduce((a, p) => a + p.ls, 0), sv = fri.reduce((a, p) => a + p.v, 0) || 1; for (const p of fri) p.ls = Math.round((Math.max(0, krav - sat) * p.v) / sv);
      const sum = T.reduce((a, p) => a + p.ls, 0); if (sum < krav - 4) advarsler.push(`Der er kun ${sum} l/s ${ord}. Huset skal have mindst ${Math.round(krav)} l/s.`); for (const p of T) delete p.v;
    }
    const sum = (art) => pts.filter((p) => p.type === art).reduce((a, p) => a + p.ls, 0), U = sum("udsug"), N = sum("indbl"); if (Math.abs(U - N) > Math.max(4, krav * 0.1)) advarsler.push(`Anlægget er ikke i balance: ${N} l/s ind og ${U} l/s ud.`);
    rooms.forEach((r, ri) => { if (UDSUG[r.kind] && !pts.some((p) => p.type === "udsug" && p.ri === ri)) advarsler.push(`${r.name} har ingen udsugning.`); if ((r.kind === "sove" || r.kind === "vaer") && !pts.some((p) => p.type === "indbl" && p.ri === ri && p.ls > 0)) advarsler.push(`${r.name} får ingen frisk luft.`); });
  }
  const kanal = aggregat ? Math.round((pts.reduce((q, p) => q + Math.abs(p.x - aggregat.x) + Math.abs(p.y - aggregat.y), 0) / 1000) * 0.7 + 6) : 0;
  // Kanaler: en hovedkanal for hver luftart langs huset gennem aggregatet, og en stikkanal til hver ventil.
  // Hvert stykke får dimension efter den luft, det fører (højst ca. 3 m/s i hovedkanaler og 2,5 m/s i stikkanaler, så anlægget er stille).
  const type = /Balanceret/.test(system) ? "balanceret" : /udsugning/i.test(system) ? "udsug" : "naturlig", kanaler = [], liste = {};
  if (aggregat && type !== "naturlig") {
    for (const art of type === "balanceret" ? ["udsug", "indbl"] : ["udsug"]) {
      const o = art === "udsug" ? 110 : -110, y = aggregat.y + o, T = pts.filter((q) => q.type === art);
      for (const side of [-1, 1]) { const S = T.filter((q) => (side < 0 ? q.x < aggregat.x : q.x >= aggregat.x)).sort((a, b) => side * (b.x - a.x)); let ls = 0, fra = null;   // fra den fjerneste ventil ind mod aggregatet
        for (const q of S) { if (fra != null && Math.abs(q.x - fra) > 50) kanaler.push({ art, hoved: true, pts: [[fra, y], [q.x, y]], ls, dim: ventDim(ls, 3) }); ls += q.ls; fra = q.x; }
        if (fra != null && Math.abs(fra - aggregat.x) > 50) kanaler.push({ art, hoved: true, pts: [[fra, y], [aggregat.x, y]], ls, dim: ventDim(ls, 3) }); }
      for (const q of T) if (Math.abs(q.y - y) > 50) kanaler.push({ art, hoved: false, pts: [[q.x, y], [q.x, q.y]], ls: q.ls, dim: ventDim(q.ls, 2.5), til: q.navn });
    }
    const O = omrids(m), k = naermestKant(O, [aggregat.x, aggregat.y]), tot = Math.max(Math.round(krav), ...(rettet ? ["udsug", "indbl"].map((art) => pts.filter((p) => p.type === art).reduce((a, p) => a + p.ls, 0)) : [])), d = ventDim(tot, 3), tv = [-k.n[1], k.n[0]];
    for (const [i, navn] of (type === "balanceret" ? ["Friskluft ind", "Afkast"] : ["Afkast"]).entries()) { const f = (i ? 1 : -1) * 450, a = [aggregat.x + tv[0] * f, aggregat.y + tv[1] * f], b = [k.p[0] + tv[0] * f + k.n[0] * 250, k.p[1] + tv[1] * f + k.n[1] * 250]; kanaler.push({ art: i || type !== "balanceret" ? "afkast" : "indtag", hoved: true, pts: [a, b], ls: tot, dim: d, til: navn, ude: b, n: k.n }); }
    for (const q of kanaler) liste[q.dim] = (liste[q.dim] || 0) + Math.hypot(q.pts[1][0] - q.pts[0][0], q.pts[1][1] - q.pts[0][1]) / 1000;
    for (const d2 of Object.keys(liste)) liste[d2] = Math.round(liste[d2] * 1.1 * 10) / 10;   // +10 % til bøjninger og op til loft
  }
  const kanalM = Object.values(liste).reduce((a, b) => a + b, 0);
  return { areal, grund_ls: grund, udsug_ls: udsug, krav_ls: Math.round(krav * 10) / 10, m3h: Math.round(krav * 3.6), system, type, naturlig: year < 1980, begrundelse, punkter: pts, kanaler, kanalliste: liste, kanal_m: kanalM ? Math.round(kanalM) : kanal, aggregat, rettet: rettet + (aggregat?.flyttet ? 1 : 0), advarsler };
}

// ---------------- Symboler (tegnet om 0,0; "op" er ind i rummet) ----------------
const SW = 20, sv = "#111";
export const SYM = {
  stik: () => `<path d="M-110 0A110 110 0 0 1 110 0Z" fill="#fff" stroke="${sv}" stroke-width="${SW}"/><path d="M0 -110V-210M-70 -210H70" stroke="${sv}" stroke-width="${SW}" fill="none"/>`,
  bordstik: () => `<path d="M-110 0A110 110 0 0 1 110 0Z" fill="#fff" stroke="${sv}" stroke-width="${SW}"/><path d="M-45 -100V-210M45 -100V-210M-105 -210H105" stroke="${sv}" stroke-width="${SW}" fill="none"/>`,
  udestik: () => `<path d="M-110 0A110 110 0 0 1 110 0Z" fill="#dbeafe" stroke="${sv}" stroke-width="${SW}"/><path d="M0 -110V-210M-70 -210H70" stroke="${sv}" stroke-width="${SW}" fill="none"/>`,
  afbryder: () => `<circle cx="0" cy="-90" r="60" fill="${sv}"/><path d="M0 -90L150 -270L205 -225" stroke="${sv}" stroke-width="${SW}" fill="none"/>`,
  kors: () => `<circle cx="0" cy="-90" r="60" fill="${sv}"/><path d="M0 -90L150 -270L205 -225M0 -90L-150 -270L-205 -225" stroke="${sv}" stroke-width="${SW}" fill="none"/>`,
  lampe: () => `<circle r="125" fill="#fff8d6" stroke="${sv}" stroke-width="${SW}"/><path d="M-88 -88L88 88M88 -88L-88 88" stroke="${sv}" stroke-width="${SW}"/>`,
  udelampe: () => `<circle r="125" fill="#dbeafe" stroke="${sv}" stroke-width="${SW}"/><path d="M-88 -88L88 88M88 -88L-88 88" stroke="${sv}" stroke-width="${SW}"/>`,
  fast: (t = "") => `<rect x="-120" y="-120" width="240" height="240" fill="#fff" stroke="${sv}" stroke-width="${SW}"/><text y="52" font-size="150" text-anchor="middle" font-weight="700" fill="${sv}">${esc(t)}</text>`,
  roeg: () => `<rect x="-135" y="-135" width="270" height="270" rx="135" fill="#fde2e0" stroke="#b3261e" stroke-width="${SW}"/><text y="52" font-size="140" text-anchor="middle" font-weight="700" fill="#b3261e">RA</text>`,
  data: () => `<path d="M-95 0L95 0L0 -170Z" fill="#fff" stroke="${sv}" stroke-width="${SW}"/>`,
  tavle: () => `<rect x="-230" y="-130" width="460" height="260" fill="#fff" stroke="${sv}" stroke-width="${SW}"/><path d="M-230 130L230 -130L230 130Z" fill="${sv}"/>`,
};
const sym = (p) => `<g${maerke(p.id || "", p.x, p.y)} transform="translate(${p.x} ${-p.y}) rotate(${(p.rot || 0).toFixed(0)})">${(SYM[p.type] || SYM.stik)(p.tekst)}</g>${p.tekst && p.type !== "fast" && p.type !== "roeg" ? `<text x="${p.x + 150}" y="${-p.y - 150}" font-size="120" fill="#555">${esc(p.tekst)}</text>` : ""}${p.gruppe && p.type !== "tavle" ? (() => { const v = ((p.rot || 0) * Math.PI) / 180, paa = ["stik", "bordstik", "afbryder", "kors", "udestik"].includes(p.type), dx = paa ? Math.sin(v) * 400 : 190, dy = paa ? -Math.cos(v) * 400 : 215; return `<text x="${(p.x + dx).toFixed(0)}" y="${(-p.y + dy + 45).toFixed(0)}" font-size="125" text-anchor="middle" fill="#1f5fa8" font-weight="700">${p.gruppe}</text>`; })() : ""}`;
const lille = (k, t) => ({ svg: `<g transform="scale(0.72) translate(0 ${k === "lampe" || k === "udelampe" || k === "fast" || k === "roeg" || k === "tavle" ? 0 : 110})">${SYM[k](k === "fast" ? "K" : "")}</g>`, t });
const EL_SIG = [lille("stik", "Stikkontakt med jord"), lille("bordstik", "Dobbelt stik over bordplade"), lille("fast", "Fast tilslutning (hvidevarer, teknik)"), lille("lampe", "Lampeudtag i loft"), lille("afbryder", "Afbryder"), lille("kors", "Korrespondance (flere døre)"), lille("data", "Data-/antenneudtag"), lille("roeg", "Røgalarm, 230 V med batteri"), lille("udelampe", "Udvendig lampe, IP44"), lille("udestik", "Udvendigt stik, IP44"), lille("tavle", "Eltavle med HPFI"), { svg: `<rect x="-120" y="-85" width="240" height="170" fill="#fff" stroke="#111" stroke-width="20"/><text y="38" font-size="100" text-anchor="middle" font-weight="700">MS</text>`, t: "Målerskab ude, stikledning stiplet" }];
const VENT_SIG = (v) => [{ svg: `<circle r="120" fill="#fff" stroke="#1d6fd6" stroke-width="30"/><path d="M-70 0H70M0 -70V70" stroke="#1d6fd6" stroke-width="30"/>`, t: v?.naturlig ? "Frisk luft, ventil i væg eller vindue (l/s)" : "Indblæsning (l/s)" }, { svg: `<circle r="120" fill="#fff" stroke="#c0392b" stroke-width="30"/><path d="M-70 0H70" stroke="#c0392b" stroke-width="30"/>`, t: v?.naturlig ? "Aftræk over tag (l/s)" : "Udsugning (l/s)" }, ...(v?.naturlig ? [] : [{ svg: `<rect x="-130" y="-130" width="260" height="260" rx="30" fill="#e8f1fb" stroke="#1d6fd6" stroke-width="26"/>`, t: v?.aggregat ? `Aggregat (${v.aggregat.rum})` : "Aggregat" }, ...(v?.kanaler?.length ? [{ svg: `<line x1="-200" y1="0" x2="200" y2="0" stroke="#1d6fd6" stroke-width="130" opacity=".28"/><line x1="-200" y1="0" x2="200" y2="0" stroke="#1d6fd6" stroke-width="14" stroke-dasharray="110 70"/>`, t: "Kanal i rigtig bredde, med Ø og l/s" }, { svg: `<rect x="-170" y="-95" width="340" height="190" fill="#fff" stroke="#1d6fd6" stroke-width="22"/><path d="M-170 95L170 -95" stroke="#1d6fd6" stroke-width="16"/>`, t: "Lyddæmper ved aggregatet" }] : [])])];

/** Installationsplan som tegning: planen som gråt underlag, el-symboler og/eller ventilation. lag: { el, vent }. */
export function installSVG(m, el, vent, { lag = { el: true, vent: true }, title = "Installationer" } = {}) {
  if (!(m.walls || []).length) return ""; const fs = 285; let s = underlag(m, { fs });
  if (lag.vent && vent) {
    const a = vent.aggregat;
    const KF = { udsug: "#c0392b", indbl: "#1d6fd6", afkast: "#8e44ad", indtag: "#1e8449" };
    for (const q of vent.kanaler || []) { const c = KF[q.art], [p0, p1] = q.pts, L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2, lod = Math.abs(p1[0] - p0[0]) < Math.abs(p1[1] - p0[1]);
      s += `<line x1="${p0[0].toFixed(0)}" y1="${(-p0[1]).toFixed(0)}" x2="${p1[0].toFixed(0)}" y2="${(-p1[1]).toFixed(0)}" stroke="${c}" stroke-width="${q.dim}" opacity=".28"/>` + streg(q.pts, c, 14, "110 70");
      if (q.ude) s += `<circle cx="${q.ude[0].toFixed(0)}" cy="${(-q.ude[1]).toFixed(0)}" r="150" fill="#fff" stroke="${c}" stroke-width="30"/><text x="${(q.ude[0] + (q.n?.[0] || 0) * 260 + (Math.abs(q.n?.[0] || 0) < 0.5 ? 220 : 0)).toFixed(0)}" y="${(-q.ude[1] - (q.n?.[1] || 0) * 320 + 60).toFixed(0)}"${(q.n?.[0] || 0) < -0.5 ? ' text-anchor="end"' : ""} font-size="${fs * 0.65}" fill="${c}" font-weight="600">${esc(q.til)} Ø${q.dim}</text>`;
      else if (L > (q.hoved ? 1300 : 1700)) s += `<text x="${mx.toFixed(0)}" y="${(-my).toFixed(0)}" dy="${lod ? 0 : q.art === "udsug" ? -q.dim / 2 - 50 : q.dim / 2 + fs * 0.6}" font-size="${fs * 0.58}" text-anchor="middle" fill="${c}"${lod ? ` transform="rotate(-90 ${mx.toFixed(0)} ${(-my).toFixed(0)}) translate(0 ${-q.dim / 2 - 40})"` : ""} paint-order="stroke" stroke="#fff" stroke-width="36">Ø${q.dim}${q.hoved ? ` · ${Math.round(q.ls)} l/s` : ""}</text>`; }
    if (a && !vent.naturlig) for (const art of vent.type === "balanceret" ? ["udsug", "indbl"] : ["udsug"]) { const y = -(a.y + (art === "udsug" ? 110 : -110)); for (const sd of [-1, 1]) if ((vent.kanaler || []).some((q) => q.art === art && q.hoved && !q.ude && (sd < 0 ? Math.min(q.pts[0][0], q.pts[1][0]) < a.x - 60 : Math.max(q.pts[0][0], q.pts[1][0]) > a.x + 60))) s += `<rect x="${a.x + sd * 520 - 200}" y="${y - 115}" width="400" height="230" fill="#fff" stroke="${KF[art]}" stroke-width="22"/><path d="M${a.x + sd * 520 - 200} ${y + 115}L${a.x + sd * 520 + 200} ${y - 115}" stroke="${KF[art]}" stroke-width="16"/>`; }
    for (const p of vent.punkter) { const c = p.type === "udsug" ? "#c0392b" : "#1d6fd6"; s += `<g${maerke(p.id, p.x, p.y)}><circle cx="${p.x}" cy="${-p.y}" r="170" fill="#fff" stroke="${c}" stroke-width="34"/><path d="M${p.x - 90} ${-p.y}H${p.x + 90}${p.type === "udsug" ? "" : `M${p.x} ${-p.y - 90}V${-p.y + 90}`}" stroke="${c}" stroke-width="34"/><text x="${p.x}" y="${-p.y + 170 + fs}" font-size="${fs * 0.75}" fill="${c}" text-anchor="middle" font-weight="600">${p.ls} l/s</text></g>`; }
    if (a && !vent.naturlig) s += `<g${maerke("agg", a.x, a.y)}><rect x="${a.x - 300}" y="${-a.y - 300}" width="600" height="600" rx="60" fill="#e8f1fb" stroke="#1d6fd6" stroke-width="30"/><text x="${a.x}" y="${-a.y + 60}" font-size="170" text-anchor="middle" fill="#1d6fd6" font-weight="700">VENT</text></g>`;
  }
  if (lag.el && el) {
    for (const [a, b] of el.traek || []) { const mx = (a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.12, my = (a[1] + b[1]) / 2 - (b[0] - a[0]) * 0.12; s += `<path d="M${a[0]} ${-a[1]}Q${mx.toFixed(0)} ${(-my).toFixed(0)} ${b[0]} ${-b[1]}" fill="none" stroke="#6b7280" stroke-width="12" stroke-dasharray="70 55"/>`; }
    s += el.punkter.map(sym).join("");
    if (el.stik) { const [a, b, c] = el.stik.pts; s += streg(el.stik.pts, "#111", 30, "220 110") + `<rect x="${a[0] - 170}" y="${-a[1] - 120}" width="340" height="240" fill="#fff" stroke="#111" stroke-width="22"/><text x="${a[0]}" y="${-a[1] + 50}" font-size="130" text-anchor="middle" font-weight="700" fill="#111">MS</text><text x="${((b[0] + c[0]) / 2 + 200).toFixed(0)}" y="${(-(b[1] + c[1]) / 2).toFixed(0)}" font-size="${fs * 0.6}" fill="#111" paint-order="stroke" stroke="#fff" stroke-width="36">Stikledning i jord til skel · ${String(el.stik.m).replace(".", ",")} m</text>`; }
    if (el.tavle) s += `<text x="${el.tavle.x}" y="${-el.tavle.y + 330}" font-size="150" text-anchor="middle" font-weight="700" fill="#111">EL</text>`;
  }
  const sig = [...(lag.el && el ? EL_SIG : []), ...(lag.vent && vent ? [...(lag.el && el ? [{ h: "Ventilation" }] : []), ...VENT_SIG(vent)] : [])];
  const under = [lag.el && el && `El: ${el.total.stik} stik · ${el.total.lamper} lampeudtag · ${el.total.afbrydere} afbrydere · ${el.total.grupper} grupper · ${el.total.roegalarmer} røgalarm${el.total.roegalarmer === 1 ? "" : "er"}`, lag.vent && vent && `Ventilation: ${vent.system} · ${String(vent.krav_ls).replace(".", ",")} l/s (${vent.m3h} m³/h)`, "Forslag. El udføres af autoriseret elinstallatør. Ventilationen dimensioneres endeligt af montøren."].filter(Boolean);
  return ark(m, s, { titel: title, sig, under, fs, bredSig: 22, ekstra: lag.el && el?.stik ? el.stik.pts : [] }).replace("<svg ", '<svg class="cad-install" ');
}
