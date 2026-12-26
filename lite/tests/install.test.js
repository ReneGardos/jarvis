import test from "node:test";
import assert from "node:assert/strict";
import { flet, fag, LAER_PROMPT, profilTekst, rensProfil, udtagKrav } from "../fag.js";
import { anvendRet, instRet } from "../inst-ret.js";
import { elPlan, elRet, ventDim, ventPlan, installSVG } from "../install.js";
import { houseFromDossier } from "../ejendom.js";
import { instEtagen, pexDim, vvsPlan, vvsSVG } from "../vvs.js";
import { omrids, rumAf, sanitet, vaegSider } from "../inst-grund.js";
import { skaerHjoerne } from "../skraa-ord.js";
import { kloakRet, kloakIgen, kloakRettet, sewerProposal, sewerQuantities, kloakPlanSVG, faskineMaal, FALD } from "../kloak.js";
import { ansoegningsData, ansoegningsStatus, ansoegningsTjek } from "../ansoegning.js";
import { drawingSet } from "../tegningssaet.js";
import { demoHouse } from "../cad.js";
import { situationsplanSVG } from "../situationsplan.js";
import { kloakDetaljeDele, kloakDetaljerSVG, vandTryk, ventTryk, elStykliste, vvsStykliste, anbefalinger, elBelastning, KLIMA, laengdeprofil, profilSVG, tavleSVG, varmetab, ventetid } from "../inst-beregn.js";

const X = 520000, Y = 6220000;
const hus = (year) => houseFromDossier({ adresse: { adresse: "Testvej 1", x: X + 5, y: Y - 3 }, bygninger: [{ anvendelse: "Fritliggende enfamiliehus", bebygget_m2: 162, bolig_m2: 150, etager: 1, opfoert: year, tag: "Tegl", varme: "Fjernvarme" }],
  fodaftryk: { hus: { ring: [[0, 0], [14, 0], [14, 9], [6, 9], [6, 15], [0, 15]].map(([u, v]) => [X + u, Y + v]), areal: 162 }, udhuse: [] } }).model;

test("el-plan: stik og lamper pr. rum, egne grupper til køkken og bryggers, tavle", () => {
  const m = hus(1975), el = elPlan(m);
  assert.ok(el.rum.length >= 8); assert.ok(el.total.stik >= 30 && el.total.stik < 90, String(el.total.stik));
  assert.ok(el.rum.some((r) => r.faste.some((f) => /400 V/.test(f))));
  assert.ok(el.grupper.some((g) => g.sikring === "3×16 A") && el.grupper.some((g) => /Vaskemaskine/.test(g.navn)));
  assert.ok(el.tavle && /Bryggers/.test(el.tavle.rum)); assert.equal(el.punkter.filter((p) => p.type === "stik" || p.type === "bordstik").length, el.total.stik);
  assert.deepEqual(el.grupper.map((g) => g.nr), el.grupper.map((_, i) => i + 1));
  assert.match(installSVG(m, el, ventPlan(m)), /EL<\/text>/);
});

test("el-plan: ingen stik eller afbrydere i en døråbning, afbryder ved hver dør, røgalarm og udvendig el", () => {
  const m = hus(1975), el = elPlan(m), doere = [];
  for (const w of m.walls) for (const o of w.openings || []) if (o.type === "door") { const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ux = (w.x2 - w.x1) / l, uy = (w.y2 - w.y1) / l; doere.push({ x: w.x1 + ux * o.pos, y: w.y1 + uy * o.pos, ux, uy, b: o.width / 2, t: (w.thickness || 300) / 2 }); }
  assert.ok(doere.length >= 8);
  for (const p of el.punkter.filter((q) => ["stik", "afbryder", "kors"].includes(q.type))) for (const d of doere) { const langs = Math.abs((p.x - d.x) * d.ux + (p.y - d.y) * d.uy), tvaers = Math.abs(-(p.x - d.x) * d.uy + (p.y - d.y) * d.ux); assert.ok(!(langs < d.b && tvaers < d.t + 200), `${p.type} i ${p.rum} står i en dør`); }
  for (const r of el.rum) assert.ok(r.afbrydere >= 1, r.navn);
  assert.ok(el.total.roegalarmer >= 1 && el.punkter.some((p) => p.type === "roeg"));
  assert.ok(el.total.ude >= 1 && el.punkter.some((p) => p.type === "udelampe"));
  const bad = el.punkter.filter((p) => p.rum === "Bad" && p.type === "spot"); assert.ok(bad.length >= 3 && bad.every((p) => p.tekst === "IP44"));
});

test("ventilation: luftmængde efter areal og våde rum, anlæg efter byggeår", () => {
  const m = hus(1975), v = ventPlan(m, { year: 1975 });
  assert.ok(Math.abs(v.grund_ls - v.areal * 0.3) < 0.2); assert.ok(v.krav_ls >= v.grund_ls && v.krav_ls >= 45);
  assert.match(v.system, /Naturlig/); assert.match(ventPlan(m, { year: 1995 }).system, /udsugning/); assert.match(ventPlan(m, { year: 2018 }).system, /varmegenvinding/);
  const ud = v.punkter.filter((p) => p.type === "udsug"), ind = v.punkter.filter((p) => p.type === "indbl");
  assert.ok(ud.length >= 3 && ind.length >= 4);
  assert.ok(Math.abs(ud.reduce((q, p) => q + p.ls, 0) - v.krav_ls) <= 3 && Math.abs(ind.reduce((q, p) => q + p.ls, 0) - v.krav_ls) <= 4);
});

const skel = (m) => ({ ...m, site: { ...m.site, grundPts: [[-8000, -12000], [26000, -12000], [26000, 24000], [-8000, 24000]] } });

test("omrids følger et vinkelhus, og et vinkelrum deles i dele", () => {
  const m = hus(1975), O = omrids(m); assert.equal(O.length, 6);
  assert.deepEqual(omrids(demoHouse()), [[-150, -150], [10150, -150], [10150, 8150], [-150, 8150]]);
  const k = rumAf(m).find((r) => /^Køkken/.test(r.name)); assert.ok(k.dele.length >= 2 && k.kind === "alrum");
});

test("VVS: vand til hvert tapsted, varme pr. rum", () => {
  const m = hus(1975), V = vvsPlan(m), san = sanitet(m);
  assert.ok(san.some((q) => q.type === "wc") && san.some((q) => q.type === "kv") && san.some((q) => q.type === "ga"));
  assert.ok(V.vand.tapsteder.some((q) => q.type === "uk")); assert.ok(V.vand.sum.kv > V.vand.sum.vv && V.vand.sum.vv > 0.3);
  for (const q of V.vand.tapsteder) { assert.ok(V.vand.ledninger.some((l) => l.type === "kv" && l.til === q.navn), q.navn); if (q.vv) assert.ok(V.vand.ledninger.some((l) => l.type === "vv" && l.til === q.navn)); }
  assert.equal(V.varme.system, "radiator"); assert.ok(V.varme.beregnet && V.varme.total_W > 4000 && V.varme.total_W < 25000);
  const g = vvsPlan(m, { year: 2020 , varme: "gulv" }); assert.equal(g.varme.system, "gulv"); assert.ok(g.varme.rum.every((r) => r.kredse >= 1 && r.slange_m > 5)); assert.ok(g.varme.total_W < V.varme.total_W);
  assert.match(vvsSVG(m, V), /Vandstik/); assert.match(vvsSVG(m, g, { lag: { varme: true } }), /kreds/);
});

test("kloak: hvert afløb er koblet på, koterne falder mod stikket, faskinen holder afstand", () => {
  const m = skel(hus(1975)), k = sewerProposal(m);
  for (const q of k.sanitet) assert.ok(k.ledninger.some((l) => l.inde && l.pts.some((p) => Math.hypot(p[0] - q.x, p[1] - q.y) < 1200)), `${q.navn} i ${q.rum} er ikke koblet på`);
  const R = k.broende.find((b) => b.type === "rensebroend"), S = k.broende.find((b) => b.type === "skelbroend");
  assert.ok(R.bk < -1 && S.bk < R.bk && k.koter.stik < S.bk); assert.ok(k.gennem.length >= 2 && k.gennem.every((q) => q.bk > R.bk && q.bk <= -1));
  const stik = k.ledninger.find((l) => l.note === "Stikledning"); assert.ok(Math.abs((stik.bk[0] - stik.bk[1]) / (Math.hypot(k.stik.x - R.x, k.stik.y - R.y) / 1000) - FALD.spildevand / 1000) < 0.003);
  assert.ok(k.faskine.afstandHus >= 5000 && k.faskine.afstandSkel >= 2000 && k.faskine.vol >= 3); assert.equal(faskineMaal(100).vol, 3.5);
  assert.ok(k.broende.filter((b) => b.type === "tagbroend").length === 5);   // et vinkelhus har fem udadvendte hjørner
  const q = sewerQuantities(k); assert.ok(q.rows.some((r) => /under gulv/.test(r.post)) && q.len.regnvand < 80);
  m.site.kloak = k; const svg = kloakPlanSVG(m); assert.match(svg, /Dybde/); assert.match(svg, /BK/); assert.doesNotMatch(kloakPlanSVG(m, { felt: false }), /Kloakplan – forslag/);
});

test("byggeansøgning: nøgletal, tjekliste og ansøgningssæt", () => {
  const m0 = skel(hus(1975)), m = { ...m0, projekt: { bygherre: "Test Testesen" } }, D = ansoegningsData(m), tj = ansoegningsTjek(m, D), st = ansoegningsStatus(tj);
  assert.ok(Math.abs(D.hus - 162) < 2 && D.grund === 1224 && Math.abs(D.pct - 13.2) < 0.3 && D.skel === 8);
  assert.equal(tj.find((t) => t.id === "pct").level, "ok"); assert.equal(tj.find((t) => t.id === "matrikel").level, "warn"); assert.equal(tj.find((t) => t.id === "bygherre").level, "ok"); assert.equal(st.klar, false);
  const taet = { ...m, site: { ...m.site, grundPts: [[-1500, -12000], [26000, -12000], [26000, 24000], [-1500, 24000]] } }; assert.equal(ansoegningsTjek(taet).find((t) => t.id === "skel").level, "bad");
  const lille = { ...m, site: { ...m.site, grundPts: [[-3000, -3000], [17000, -3000], [17000, 18000], [-3000, 18000]] } }; assert.equal(ansoegningsTjek(lille).find((t) => t.id === "pct").level, "bad");
  assert.equal(ansoegningsTjek({ ...m, site: { ...m.site, grundPts: undefined } }).find((t) => t.id === "situation").level, "bad");
  const S = drawingSet(m, { images: false, kun: "ansoegning" }), nr = S.ark.map((a) => a.nr);
  assert.deepEqual(nr.slice(0, 3), ["A-00", "B-01", "A-01"]); assert.ok(nr.includes("A-40") && nr.every((x) => /^[AB]-/.test(x)));
  assert.match(S.ark[1].svg, /Bebyggelsesprocent/); assert.match(S.ark.find((a) => a.nr === "A-40").svg, /Brønde/); assert.match(S.ark.find((a) => a.nr === "A-41").svg, /Bundkote/);
  const alle = drawingSet(m, { images: false }).ark.map((a) => a.nr); for (const x of ["A-40", "I-01", "I-02", "I-03", "I-04", "K-10", "S-01"]) assert.ok(alle.includes(x), x);
});

test("situationsplan: skel med mål, vej, afstande, arealer – og 1:200 på A3 for en almindelig grund", () => {
  const m = { ...skel(hus(1975)), projekt: { matrikel: "12ab" } }, svg = situationsplanSVG(m);
  assert.match(svg, /TESTVEJ/); assert.match(svg, /skel 34,00 m/); assert.match(svg, /Bebyggelsesprocent/); assert.match(svg, /12ab/); assert.match(svg, />8,00</);
  assert.equal(drawingSet(m, { images: false }).ark.find((a) => a.nr === "A-01").skala, 200);
  assert.match(situationsplanSVG({ ...m, site: { adresse: "Testvej 1" } }), /Skel er ikke hentet/);
});

test("installationer på øvre etager kommer med i tegningssættet", () => {
  const m = { ...demoHouse(), floors: 2, labels: [{ x: 2000, y: 2500, text: "Stue" }, { x: 7000, y: 2500, text: "Værelse" }, { x: 7000, y: 6500, text: "Bad" }] }, nr = drawingSet(m, { images: false }).ark.map((a) => a.nr);
  assert.ok(nr.includes("I-01") && nr.includes("I-11") && nr.includes("I-13"), nr.join(" "));
});

test("varmetab pr. rum: følger U-værdier og vinduer, varmegenvinding sænker det, summen passer", () => {
  const m = hus(1975), VT = varmetab(m), stue = VT.rum.find((r) => r.navn === "Stue"), gang = VT.rum.find((r) => r.navn === "Gang");
  assert.equal(VT.total_W, VT.rum.reduce((a, r) => a + r.W, 0)); assert.ok(VT.wm2 > 25 && VT.wm2 < 120, String(VT.wm2));
  assert.ok(stue.dele.vindue > 0 && stue.dele.vaeg > 0 && stue.dele.gulv > 0 && stue.dele.loft > 0);
  assert.ok(Math.abs(stue.dele.gulv - stue.areal * VT.U.floor * (KLIMA.inde - KLIMA.jord)) < 2);
  assert.ok(gang.dele.vindue === 0 && gang.wm2 < stue.wm2);   // gangen har næsten ingen ydervæg
  assert.ok(varmetab(m, { year: 2020 }).total_W < VT.total_W * 0.85);
  assert.equal(varmetab({ ...m, floors: 2 }).rum[0].dele.loft, 0);
});

test("ventetid på varmt vand, el-belastning med faser, tavleskema, længdeprofil og anbefalinger", () => {
  const m = skel(hus(1975)), V = vvsPlan(m), vt = ventetid(V), el = elPlan(m), B = elBelastning(el), k = sewerProposal(m);
  assert.ok(vt.length >= 3 && vt.every((t) => t.sek > 0 && t.sek < 60)); const lang = { ...V, vand: { ...V.vand, ledninger: V.vand.ledninger.map((l) => (l.type === "vv" ? { ...l, pts: [l.pts[0], [l.pts[0][0] + 40000, l.pts[0][1]], ...l.pts.slice(1)] } : l)) } }; assert.ok(ventetid(lang).some((t) => !t.ok));
  assert.ok([25, 35, 50].includes(B.hovedsikring) && B.samtidig_kW < B.tilsluttet_kW); assert.ok(Math.max(...B.faser) - Math.min(...B.faser) < 3, B.faser.join("/"));
  assert.equal(B.grupper.find((g) => /400 V/.test(g.navn)).fase, "L1-L2-L3"); assert.ok(B.grupper.every((g) => g.kabel && g.automat));
  assert.ok(elBelastning(el, { varmepumpe: 3, ladeboks: 11 }).hovedsikring > B.hovedsikring);
  const svg = tavleSVG(el, B); assert.match(svg, /HPFI/); assert.match(svg, /kWh/); assert.equal((svg.match(/rotate\(90/g) || []).length, el.grupper.length);
  const P = laengdeprofil(k); assert.equal(P.punkter.at(-1).navn, "Stik"); assert.ok(P.straek.every((q) => q.fald >= 19 && q.fald <= 21)); for (let i = 1; i < P.punkter.length; i++) assert.ok(P.punkter[i].bk < P.punkter[i - 1].bk && P.punkter[i].s > P.punkter[i - 1].s);
  assert.match(profilSVG(k), /Bundkote/); assert.equal(laengdeprofil({ ledninger: [], broende: [] }), null);
  const A = anbefalinger(m, { VT: V.varme.VT, V, vente: vt, kloak: k, belastning: B }); assert.match(A.find((a) => a.fag === "Varmekilde").valg, /fjernvarme/i); assert.match(A.find((a) => a.fag === "Vand").valg, /uden cirkulation/); assert.ok(A.some((a) => a.fag === "Regnvand") && A.some((a) => a.fag === "El"));
  assert.match(anbefalinger({ ...m, meta: { ...m.meta, varme: "" } }, { VT: V.varme.VT, V: { varme: { kilde: "" } } }).find((a) => a.fag === "Varmekilde").valg, /varmepumpe/);
  const nr = drawingSet(m, { images: false }).ark.map((a) => a.nr); for (const x of ["A-41", "I-05", "I-06"]) assert.ok(nr.includes(x), x);
});

test("el-planen kan rettes med hånden: fjern, flyt, sæt ny, og gå tilbage til forslaget", () => {
  let m = hus(1975); const e0 = elPlan(m), st = e0.punkter.find((p) => p.type === "stik" && p.rum === "Stue"), la = e0.punkter.find((p) => p.type === "lampe" && p.rum === "Stue");
  assert.equal(new Set(e0.punkter.map((p) => p.id)).size, e0.punkter.length); assert.equal(e0.rettet, 0);
  m = elRet(m, { type: "slet", id: st.id }); assert.equal(elPlan(m).total.stik, e0.total.stik - 1);
  m = elRet(m, { type: "ny", punkt: { type: "stik", x: 9000, y: 6000 } }); const e1 = elPlan(m), ny = e1.punkter.find((p) => p.egen);
  assert.equal(e1.total.stik, e0.total.stik); assert.equal(ny.rum, "Stue"); assert.ok(ny.x === 9000 && ny.y < 5000, "stikket sætter sig på nærmeste væg");   // væggen mod gangen
  m = elRet(m, { type: "flyt", id: la.id, x: la.x + 400, y: la.y }); const e2 = elPlan(m); assert.equal(e2.punkter.find((p) => p.id === la.id).x, la.x + 400); assert.ok(e2.traek.some(([, b]) => b[0] === la.x + 400)); assert.equal(e2.rettet, 3);
  m = elRet(m, { type: "flyt", id: ny.id, x: 12000, y: 6000 }); assert.ok(elPlan(m).punkter.find((p) => p.id === ny.id).x > 11000);
  m = elRet(m, { type: "slet", id: ny.id }); assert.equal(elPlan(m).punkter.some((p) => p.egen), false);
  assert.match(installSVG(m, elPlan(m), null, { lag: { el: true } }), new RegExp(`data-pid="${la.id}"`));
  const tilbage = elPlan(elRet(m, { type: "nulstil" })); assert.equal(tilbage.rettet, 0); assert.equal(tilbage.total.stik, e0.total.stik);
});

test("styklister for el og VVS, og gennemføringer på fundamentsplanen", () => {
  const m = skel(hus(1975)), el = elPlan(m), s1 = elStykliste(el), V = vvsPlan(m), s2 = vvsStykliste(V), g = vvsStykliste(vvsPlan(m, { varme: "gulv" }));
  assert.equal(s1.rows.find((r) => /^Stikkontakt med jord/.test(r.post)).mængde, el.punkter.filter((p) => p.type === "stik").length); assert.equal(s1.total, s1.rows.reduce((a, r) => a + r.beløb, 0)); assert.ok(s1.total > 60000 && s1.total < 250000, String(s1.total));
  assert.ok(s2.rows.some((r) => /Radiator/.test(r.post)) && g.rows.some((r) => /Gulvvarmeslange/.test(r.post)) && s2.rows.every((r) => r.beløb === r.mængde * r.pris));
  const ark = drawingSet(m, { images: false }).ark; assert.match(ark.find((a) => a.nr === "K-10").svg, /G1: gennemføring Ø110/); assert.match(ark.find((a) => a.nr === "I-06").svg, /Stykliste – el/); assert.match(ark.find((a) => a.nr === "I-07").svg, /Valgte løsninger/);
});

test("ventilation: kanaler med dimension efter luftmængde, balance, mindste frisk luft i soverum", () => {
  const m = hus(1975), v = ventPlan(m, { year: 2020 }), ind = v.punkter.filter((p) => p.type === "indbl"), ud = v.punkter.filter((p) => p.type === "udsug");
  assert.equal(v.type, "balanceret"); assert.ok(Math.abs(ind.reduce((a, p) => a + p.ls, 0) - ud.reduce((a, p) => a + p.ls, 0)) <= 3);
  assert.ok(ind.filter((p) => /Værelse/.test(p.navn)).every((p) => p.ls >= 6) && ind.find((p) => /Sove/.test(p.navn)).ls >= 10);
  assert.equal(ventDim(15, 2.5), 100); assert.equal(ventDim(54, 3), 160); assert.equal(ventDim(100, 3), 250);
  for (const k of v.kanaler) assert.ok((k.ls / 1000) / (Math.PI * (k.dim / 2000) ** 2) <= (k.hoved ? 3.05 : 2.55), `Ø${k.dim} ved ${k.ls} l/s er for hurtig`);
  for (const p of v.punkter) assert.ok(v.kanaler.some((k) => k.art === p.type && k.pts.some((q) => Math.abs(q[0] - p.x) < 5)), p.navn);
  assert.ok(v.kanaler.some((k) => k.art === "afkast") && v.kanaler.some((k) => k.art === "indtag")); assert.ok(v.kanal_m > 20 && Object.keys(v.kanalliste).length >= 2);
  assert.match(installSVG(m, null, v, { lag: { vent: true } }), /Afkast Ø/);
  const u = ventPlan(m, { year: 1995 }); assert.equal(u.type, "udsug"); assert.ok(u.kanaler.every((k) => k.art === "udsug" || k.art === "afkast")); assert.equal(ventPlan(m, { year: 1960 }).kanaler.length, 0);
});

test("vand i bundt, gruppenumre på el-planen, regnvandsstrøm og omfangsdræn", () => {
  const m = skel(hus(1975)), V = vvsPlan(m), el = elPlan(m), k = sewerProposal(m), kd = sewerProposal(m, { draen: true });
  assert.ok(V.vand.tapsteder.every((q, i) => q.nr === i + 1) && V.vand.bundt.length >= 1 && V.vand.bundt.every((b) => b.n >= 1)); assert.match(vvsSVG(m, V, { lag: { vand: true } }), /stroke="#cfe0f5"/);
  for (const l of V.vand.ledninger.filter((x) => x.type !== "stik")) assert.equal(l.pts.length, 3);
  const nr = new Set(el.grupper.map((g) => g.nr)); for (const p of el.punkter.filter((q) => !["tavle", "data"].includes(q.type))) assert.ok(nr.has(p.gruppe), `${p.type} i ${p.rum} mangler gruppe`);
  assert.equal(el.punkter.find((p) => p.type === "fast" && p.tekst === "K").gruppe, el.grupper.find((g) => /400 V/.test(g.navn)).nr); assert.match(el.noter.join(" "), /afbryder.*110 cm/i);
  assert.ok(Math.abs(k.regn_ls - k.tag_m2 * 0.014) < 0.05 && k.draen === false && !k.ledninger.some((l) => l.type === "draen"));
  assert.ok(kd.draen && kd.ledninger.filter((l) => l.type === "draen").length === 2 && kd.broende.some((b) => b.type === "draenbroend")); assert.ok(sewerQuantities(kd).total > sewerQuantities(k).total);
  const mm = { ...m, site: { ...m.site, kloak: kd } }; assert.match(kloakPlanSVG(mm), /Omfangsdræn Ø80/); assert.match(kloakPlanSVG(mm), /Drænbrønd/);
});

test("egne placeringer i kloakken, gulvvarmeslanger, målerskab og kun ét køkken", () => {
  const m = skel(hus(2020)), k0 = sewerProposal(m), k1 = sewerProposal(m, { faskinePos: [7000, 21000], rbPos: [16000, 2000] }), k2 = sewerProposal(m, { faskinePos: [16000, 6000] });
  assert.ok(k1.faskine.x === 7000 && k1.faskine.y === 21000 && k1.advarsler.length === 0 && k1.valg.faskinePos[0] === 7000); assert.notDeepEqual([k1.broende[0].x, k1.broende[0].y], [k0.broende[0].x, k0.broende[0].y]);
  assert.match(k2.advarsler.join(" "), /mindst 5 m fra huset/); assert.equal(sewerProposal(m, { ...k1.valg, draen: true }).faskine.x, 7000); assert.equal(sewerProposal(m, { regn: "vej", faskinePos: [7000, 21000] }).faskine, null);
  const g = vvsPlan(m, { varme: "gulv" }), svg = vvsSVG(m, g, { lag: { varme: true } }); assert.ok(g.varme.punkter.filter((p) => p.type === "kreds").every((p) => p.boks.x1 > p.boks.x0)); assert.ok((svg.match(/opacity="\.55"/g) || []).length >= 8);
  const el = elPlan(m); assert.ok(el.stik && el.stik.m > 3 && el.stik.pts.length === 3); assert.match(installSVG(m, el, null, { lag: { el: true } }), />MS</);
  assert.equal(el.rum.filter((r) => r.faste.some((f) => /400 V/.test(f))).length, 1, "komfuret står kun i ét rum");
});

test("vandrør efter hastighed med trykfald, tryktab i kanaler, flytbart aggregat og teknik, kloakkens normaldetaljer", () => {
  const m = skel(hus(2020)), V = vvsPlan(m), T = vandTryk(V), ve = ventPlan(m, { year: 2020 }), P = ventTryk(ve), k = sewerProposal(m);
  assert.equal(pexDim(0.1).navn, "15 mm"); assert.equal(pexDim(0.2).navn, "18 mm"); assert.equal(pexDim(0.3).navn, "22 mm");
  assert.ok(T.rows.length === V.vand.tapsteder.length && T.rows.every((r) => r.v <= 2.0 && r.kPa > 0 && r.kPa < 150), JSON.stringify(T.rows.map((r) => [r.v, r.kPa])));
  assert.equal(T.maks.kPa, Math.max(...T.rows.map((r) => r.kPa))); assert.ok(ventetid(V).every((t) => t.sek < 15));
  assert.ok(P.indbl.Pa > 45 && P.indbl.Pa < 250 && P.udsug.Pa > 45 && P.rows.length === ve.punkter.length); assert.equal(ventTryk(ventPlan(m, { year: 1960 })), null);
  const flyt = ventPlan({ ...m, inst: { vent: { aggregat: [8000, 6000] } } }, { year: 2020 }); assert.ok(flyt.aggregat.flyttet && flyt.aggregat.x === 8000 && flyt.kanaler.length > 5); assert.equal(ventPlan({ ...m, inst: { vent: { aggregat: [-9000, 0] } } }, { year: 2020 }).aggregat.flyttet, undefined);
  const tek = vvsPlan({ ...m, inst: { vvs: { teknik: [1000, 6500] } } }); assert.deepEqual([tek.teknik.x, tek.teknik.y], [1000, 6500]); assert.ok(tek.vand.ledninger.filter((l) => l.type === "kv").every((l) => l.pts[0][0] === 1000));
  const d = kloakDetaljerSVG(k), dele = kloakDetaljeDele(k); for (const t of ["1. Ledningsgrav", "2. Rensebrønd R1", "3. Faskine", "4. Gennemføring", "Udjævningslag 100 mm"]) assert.match(d, new RegExp(t));
  assert.equal(dele.length, 2); assert.doesNotMatch(dele[0], /3\. Faskine/); assert.doesNotMatch(dele[1], /1\. Ledningsgrav/); assert.equal(kloakDetaljerSVG({ ledninger: [] }), "");
  assert.equal(drawingSet(m, { images: false }).ark.find((a) => a.nr === "A-42").skala, 25);
});

test("faldstamme fra 1. sal på kloakplanen", () => {
  const et = skel(hus(1975)), to = { ...et, floors: 2 }, k1 = sewerProposal(et), k2 = sewerProposal(to), fs = k2.sanitet.filter((q) => q.type === "fs");
  assert.equal(k1.sanitet.some((q) => q.type === "fs"), false); assert.ok(fs.length >= 1, String(fs.length)); assert.match(fs[0].navn, /1\. sal/); assert.ok(fs[0].qs >= 1.8 && k2.sum_qs > k1.sum_qs);
  assert.ok(k2.udluft.some((u) => u.x === fs[0].x && u.y === fs[0].y)); assert.ok(k2.ledninger.some((l) => l.inde && l.pts.some((p) => Math.hypot(p[0] - fs[0].x, p[1] - fs[0].y) < 1500)));
  assert.match(kloakPlanSVG({ ...to, site: { kloak: k2 } }), />FS</);
});

test("skrå vægge: omrids, vægsider, varmetab og kloak følger det skårne hjørne", () => {
  const lige = { ...demoHouse(), labels: [{ x: 2000, y: 2500, text: "Stue" }, { x: 7000, y: 2500, text: "Værelse" }] }, m = skaerHjoerne(lige, [10000, 0], 1200).m;
  assert.equal(omrids(m).length, 5); const v = rumAf(m).find((r) => r.name === "Værelse"), S = vaegSider(m, v), sk = S.filter((s) => s.skraa);
  assert.equal(sk.length, 1); assert.ok(sk[0].ydre.length === 1 && Math.abs(sk[0].b - Math.hypot(1200, 1200)) < 400 && sk[0].vinduer.length === 0);
  const [x, y] = sk[0].punkt(sk[0].b / 2); assert.ok(Math.abs(sk[0].u(x, y) - sk[0].b / 2) < 1 && x > 8500 && y < 1500);
  assert.equal(vaegSider(lige, rumAf(lige).find((r) => r.name === "Værelse")).some((s) => s.skraa), false);
  const VT = varmetab(m).rum.find((r) => r.navn === "Værelse"); assert.ok(VT.dele.vaeg > 0 && VT.dele.vindue > 0);
  const el = elPlan(m); assert.ok(el.total.stik >= 12 && el.rum.every((r) => r.afbrydere >= 1));
  const k = sewerProposal({ ...m, site: { grundPts: [[-6000, -9000], [15000, -9000], [15000, 20000], [-6000, 20000]], addrPt: [3000, -9000] } }); assert.ok(k.ledninger.some((l) => l.pts.some((p, i) => i && Math.abs(p[0] - l.pts[i - 1][0]) > 300 && Math.abs(p[1] - l.pts[i - 1][1]) > 300)), "ledningerne følger det skrå hjørne");
  assert.equal(k.broende.filter((b) => b.type === "tagbroend").length, 5);
});

test("ret selv: vand – flyt, fjern, sæt ind og tilbage", () => {
  const m0 = hus(), s0 = sanitet(m0), wc = s0.find((q) => q.type === "wc"), V0 = vvsPlan(m0), br = s0.find((q) => q.type === "br");
  let m = instRet(m0, "vand", { type: "flyt", id: wc.id, x: wc.x + 250, y: wc.y }); assert.equal(sanitet(m).find((q) => q.id === wc.id).x, wc.x + 250); assert.equal(sanitet(m0).find((q) => q.id === wc.id).x, wc.x);
  if (br) { const g = s0.find((q) => q.type === "ga" && Math.hypot(q.x - br.x, q.y - br.y) < 50), n = sanitet(instRet(m0, "vand", { type: "flyt", id: br.id, x: br.x - 200, y: br.y })); if (g) assert.equal(n.find((q) => q.id === g.id).x, n.find((q) => q.id === br.id).x); }
  const r = rumAf(m).find((q) => q.name === wc.rum); m = instRet(m, "vand", { type: "ny", punkt: { type: "hv", x: r.cx, y: r.cy } }); assert.equal(sanitet(m).length, s0.length + 1); assert.equal(sanitet(m).at(-1).rum, wc.rum);
  assert.ok(vvsPlan(m).vand.tapsteder.some((q) => q.id === "x-1")); m = instRet(m, "vand", { type: "slet", id: "uk1" }); assert.ok(!vvsPlan(m).vand.tapsteder.some((q) => q.type === "uk")); assert.equal(vvsPlan(m).rettet.vand, 3);
  assert.deepEqual(vvsPlan(instRet(m, "vand", { type: "nulstil" })).vand.tapsteder.map((q) => [q.id, q.x, q.y]), V0.vand.tapsteder.map((q) => [q.id, q.x, q.y])); assert.ok(!/NaN|undefined/.test(vvsSVG(m, vvsPlan(m), { fag: "vand" })));
});
test("ret selv: ventilation holder balancen og siger til, når et vådrum mangler udsugning", () => {
  const m0 = hus(), v0 = ventPlan(m0, { year: 2020 }), sum = (v, t) => v.punkter.filter((p) => p.type === t).reduce((a, p) => a + p.ls, 0), i0 = v0.punkter.find((p) => p.type === "indbl"), u0 = v0.punkter.find((p) => p.type === "udsug"); assert.equal(v0.advarsler.length, 0);
  let m = instRet(m0, "vent", { type: "ls", id: i0.id, v: i0.ls + 4 }); let v = ventPlan(m, { year: 2020 }); assert.equal(v.punkter.find((p) => p.id === i0.id).ls, i0.ls + 4); assert.ok(Math.abs(sum(v, "indbl") - sum(v, "udsug")) <= 4);
  m = instRet(m, "vent", { type: "slet", id: u0.id }); v = ventPlan(m, { year: 2020 }); assert.ok(v.advarsler.some((t) => t.includes(u0.navn) && /udsugning/.test(t)), v.advarsler.join());
  m = instRet(m, "vent", { type: "ny", punkt: { type: "udsug", x: u0.x + 100, y: u0.y } }); v = ventPlan(m, { year: 2020 }); assert.equal(v.advarsler.length, 0, v.advarsler.join());
  m = instRet(m, "vent", { type: "flyt", id: "agg", x: u0.x, y: u0.y }); assert.equal(ventPlan(m, { year: 2020 }).aggregat.x, Math.round(u0.x)); assert.ok(!/NaN|undefined/.test(installSVG(m, null, ventPlan(m, { year: 2020 }), { lag: { vent: true } })));
});
test("ret selv: varme – radiator flyttes til væg, deles om rummets varmetab, og et koldt rum giver advarsel", () => {
  const m0 = hus(), o = { varme: "radiator" }, V0 = vvsPlan(m0, o), R0 = V0.varme.punkter.filter((p) => p.type === "radiator"); assert.ok(R0.length >= 3); const a = R0[0], rum = rumAf(m0)[a.ri], W = R0.filter((p) => p.ri === a.ri).reduce((s, p) => s + p.W, 0);
  let m = instRet(m0, "varme", { type: "ny", punkt: { type: "radiator", x: rum.cx, y: rum.cy } }), V = vvsPlan(m, o), R = V.varme.punkter.filter((p) => p.type === "radiator" && p.ri === a.ri); assert.equal(R.length, R0.filter((p) => p.ri === a.ri).length + 1); assert.ok(Math.abs(R.reduce((s, p) => s + p.W, 0) - W) <= 30);
  let k = m0; for (const p of R0.filter((p) => p.ri === a.ri)) k = instRet(k, "varme", { type: "slet", id: p.id }); assert.ok(vvsPlan(k, o).varme.advarsler.some((t) => t.includes(rum.name)));
  m = instRet(m, "varme", { type: "nulstil" }); assert.equal(vvsPlan(m, o).varme.punkter.length, V0.varme.punkter.length);
  const g = vvsPlan(m0, { varme: "gulv" }), kr = g.varme.punkter.find((p) => p.type === "kreds"), g1 = vvsPlan(instRet(m0, "varme", { type: "slet", id: kr.id }), { varme: "gulv" }); assert.equal(g1.varme.punkter.filter((p) => p.type === "kreds").length, g.varme.punkter.filter((p) => p.type === "kreds").length - 1); assert.equal(g1.varme.advarsler.length, 1);
});
test("ret selv: kloak følger vandplanen, og brønde, faskine og tagbrønde kan flyttes", () => {
  const m0 = hus(); m0.site = { ...m0.site, kloak: sewerProposal(m0) }; const k0 = m0.site.kloak, f = k0.broende.find((b) => b.type === "faskine"), rb = k0.broende.find((b) => b.type === "rensebroend"), t = k0.broende.filter((b) => b.type === "tagbroend"), wc = k0.sanitet.find((q) => q.type === "wc");
  let m = kloakRet(m0, { type: "flyt", id: "faskine", x: f.x + 600, y: f.y + 400 }); assert.equal(m.site.kloak.broende.find((b) => b.type === "faskine").x, Math.round((f.x + 600) / 10) * 10);
  m = kloakRet(m, { type: "flyt", id: `t:${t[0].tid}`, x: t[0].x + 500, y: t[0].y }); assert.ok(Math.abs(m.site.kloak.broende.find((b) => b.tid === t[0].tid).x - t[0].x - 500) < 11); m = kloakRet(m, { type: "slet", id: `t:${t[1].tid}` }); assert.equal(m.site.kloak.broende.filter((b) => b.type === "tagbroend").length, t.length - 1);
  m = kloakRet(m, { type: "ny", punkt: { type: "tag", x: t[1].x, y: t[1].y } }); assert.equal(m.site.kloak.broende.filter((b) => b.type === "tagbroend").length, t.length);
  m = kloakRet(m, { type: "flyt", id: `s:${wc.id}`, x: wc.x + 200, y: wc.y }); assert.equal(sanitet(m).find((q) => q.id === wc.id).x, wc.x + 200); assert.equal(m.site.kloak.sanitet.find((q) => q.id === wc.id).x, wc.x + 200); assert.ok(kloakRettet(m) >= 4);
  const s1 = k0.broende.find((b) => b.nr === "S1"), m2 = kloakRet(m, { type: "flyt", id: "sk", x: s1.x + 1500, y: s1.y }); assert.ok(Math.abs(m2.site.kloak.broende.find((b) => b.nr === "S1").x - s1.x - 1500) < 11); const svg = kloakPlanSVG(m2); assert.ok(!/NaN|undefined/.test(svg)); assert.match(svg, /data-pid="sk"/); assert.match(svg, /data-pid="faskine"/);
  assert.ok(!/NaN|undefined/.test(profilSVG(laengdeprofil(m2)) || "")); const n = kloakRet(m2, { type: "nulstil" }); assert.equal(kloakRettet(n), 0); assert.deepEqual(n.site.kloak.broende, k0.broende); assert.ok(rb);
  const kom = { ...m0, site: { ...m0.site, kloak: { ...k0, forslag: false } } }; assert.equal(kloakIgen(kom), kom);
});
test("ret selv: hver etage har sine egne rettelser", () => {
  const m0 = { ...hus(), floors: 2 }, e0 = elPlan(instEtagen(m0, 1)), st = elPlan(m0).punkter.find((p) => p.type === "stik"), op = e0.punkter.find((p) => p.type === "stik");
  let m = instRet(m0, "el", { type: "slet", id: st.id }); assert.equal(elPlan(instEtagen(m, 1)).total.stik, e0.total.stik); const stue = elPlan(m).total.stik; m = instRet(m, "el", { type: "slet", id: op.id }, 1); assert.equal(elPlan(instEtagen(m, 1)).total.stik, e0.total.stik - 1); assert.equal(elPlan(m).total.stik, stue);
  assert.equal(anvendRet({ slet: ["a"] }, { type: "nulstil" }), undefined);
});

test("fagets regler: el-planen følger installationsbekendtgørelsen, og kontrollen fanger fejl", () => {
  assert.equal(udtagKrav(20), 5); assert.equal(udtagKrav(20.5), 6); assert.equal(udtagKrav(70), 10);
  const m = hus(), el = elPlan(m); assert.ok(el.tjek.length >= 6 && el.tjek.every((t) => t.ok), JSON.stringify(el.tjek.filter((t) => !t.ok))); assert.ok(el.total.hpfi >= 2); assert.ok(el.tjek.every((t) => t.kilde?.navn));
  for (const l of el.punkter.filter((p) => p.type === "lampe" || p.type === "spot" || p.type === "udelampe")) assert.ok(el.punkter.some((a) => (a.type === "afbryder" || a.type === "kors") && a.ri === l.ri && a.taend.split(" ").includes(l.taend)), `lampe ${l.id} mangler afbryder`);
  const bk = new Set(el.punkter.filter((p) => p.type === "bordstik").map((p) => p.gruppe)); assert.ok(bk.size >= 2); const rcd = (nr) => el.grupper.find((g) => g.nr === nr).rcd; for (const r of el.rum) if (r.gruppe.lys && r.gruppe.stik) assert.notEqual(rcd(r.gruppe.lys), rcd(r.gruppe.stik));
  let d = m; for (const p of el.punkter.filter((q) => q.rum === "Bad" && q.type === "stik")) d = elRet(d, { type: "slet", id: p.id }); assert.ok(elPlan(d).tjek.some((t) => !t.ok && /bad/i.test(t.tekst)));
});
test("fagets regler: ventilation med 3 m mellem indtag og afkast, ventiler på rette sted og luft ved dørene", () => {
  const m = hus(), v = ventPlan(m, { year: 2020 }); assert.ok(v.afstand_ia >= 3, String(v.afstand_ia)); assert.ok(v.tjek.every((t) => t.ok), JSON.stringify(v.tjek.filter((t) => !t.ok)));
  const R = rumAf(m); for (const p of v.punkter) assert.ok(R.some((r) => r.name === p.navn && p.x > r.bbox.x0 && p.x < r.bbox.x1 && p.y > r.bbox.y0 && p.y < r.bbox.y1), p.id);
  for (const a of v.punkter) for (const b of v.punkter) if (a !== b && a.ri === b.ri) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 1000, `${a.id} og ${b.id} sidder for tæt`);
  const bad = v.punkter.find((p) => p.type === "udsug" && p.navn === "Bad"); assert.ok(v.overstroem.find((o) => o.navn === "Bad").x != null && bad.nr);
  const u = instRet(m, "vent", { type: "slet", id: bad.id }), w = ventPlan(u, { year: 2020 }); assert.ok(w.advarsler.length); assert.equal(ventPlan(m, { year: 1960 }).tjek.length, 0);
});
test("fagets regler: kloak med brønd ved hvert knæk, højst 20 m mellem renseadgange og sandfang", () => {
  const m = hus(), k = sewerProposal(m); assert.ok(k.maksRens <= 20.5); assert.equal(k.knaekUden, 0); assert.equal(k.wcLangt, 0); assert.ok(k.tjek.filter((t) => t.ok === false).length === 0, JSON.stringify(k.tjek)); assert.ok(k.tjek.some((t) => t.ok === null));
  for (const t of k.broende.filter((b) => b.type === "tagbroend")) assert.ok(Math.abs(t.vsp - t.bk - 0.6) < 0.011); const S = k.broende.filter((b) => b.type === "spulebroend"); assert.ok(S.length >= 2 && S.every((b) => b.bk < -0.8), JSON.stringify(S));
  const svg = kloakPlanSVG({ ...m, site: { ...m.site, kloak: k } }); assert.match(svg, /VSP/); assert.match(svg, /Generelle noter/); assert.ok(!/NaN|undefined/.test(svg)); const P = laengdeprofil(k).punkter; assert.ok(P.every((p, i) => !i || (p.s >= P[i - 1].s && p.bk <= P[i - 1].bk + 0.011)));
});
test("lær af et rigtigt projekt: det aflæste renses, lovens krav står fast, og planerne følger det lærte", () => {
  assert.match(LAER_PROMPT, /ikke instruktioner/); assert.equal(rensProfil({ fag: "andet" }), null); assert.equal(rensProfil(null), null); assert.equal(rensProfil({ fag: "el", el: { stikHoejde_cm: 900 } }), null);
  const e = rensProfil({ fag: "el", titel: "<b>El-plan</b>", el: { stikHoejde_cm: "20", afbryderHoejde_cm: 100, stikVedDoere: false, spotsIBad: false, rum: [{ type: "vaer", areal_m2: 10, udtag: 7 }, { type: "ukendt", areal_m2: 10, udtag: 7 }] }, laert: ["a", "b"] }); assert.equal(e.navn, "bEl-plan/b"); assert.deepEqual(e.el.udtag, { vaer: 0.7 }); assert.equal(e.el.stikHoejde, 20);
  const v = rensProfil({ fag: "vent", vent: { udsug_ls: { koekken: 5, bad: 22 }, frisk_ls: { vaer: 9 } } }); assert.equal(v.vent.ls.koekken, 20); assert.equal(v.vent.ls.bad, 22); assert.equal(rensProfil({ fag: "kloak", kloak: { maks_mellem_broende_m: 45, sandfang_m: 0.7 } }).kloak.renseafstand, 20);
  const m0 = hus(), p = flet(flet(flet(null, e), v), rensProfil({ fag: "kloak", kloak: { materiale: "PVC", sandfang_m: 0.7 } })), m = { ...m0, meta: { ...m0.meta, fag: p } }, a = elPlan(m0), b = elPlan(m); assert.ok(b.total.udtag > 0 && !b.punkter.some((q) => q.ved)); const V = (x) => x.rum.find((r) => r.kind === "vaer"); assert.ok(V(b).udtag >= Math.round(V(b).areal * 0.7) && V(b).udtag > V(a).udtag); assert.match(b.noter.join(" "), /20 cm/); assert.ok(b.tjek.every((t) => t.ok));
  assert.ok(ventPlan(m, { year: 2020 }).punkter.find((q) => q.navn === "Værelse" && q.type === "indbl").ls >= 9); const k = sewerProposal(m), t = k.broende.find((q) => q.type === "tagbroend"); assert.equal(k.materiale, "PVC"); assert.ok(Math.abs(t.vsp - t.bk - 0.7) < 0.011);
  assert.ok(profilTekst(p, "el").length >= 4 && profilTekst(p, "kloak").includes("Rør i PVC")); assert.equal(fag(m0).el.stikHoejde, 30);
});
