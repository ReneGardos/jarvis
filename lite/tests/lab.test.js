// Engineering Lab: geometri, normtal, beregninger, FEM, adskillelse, kollision, tegninger, filer, projekter og sprog.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "../lab-geo.js";
import * as D from "../lab-dele.js";
import * as C from "../lab-calc.js";
import * as P from "../lab-projekt.js";
import * as O from "../lab-ord.js";
import { byg, rensFri, rensParam, SKABELONER } from "../lab-modeller.js";
import { adskil, forskydning, kollisioner, samlevejledning } from "../lab-skil.js";
import { ramme } from "../lab-fem.js";
import { KRAEVES, manglerNavne, PROFILNAVNE } from "../lab-vil.js";
import { felter, MATERIALER } from "../lab-mat.js";
import { pasning, projicer, rapport, skaereDXF, SYN, tegningssaet } from "../lab-tegn.js";
import * as X from "../lab-eksport.js";
import { sheetsToPdf } from "../svg-pdf.js";
import { validateDXF } from "./dxfcheck.js";
import { parseSTEP } from "../bim.js";
import { openEdges } from "../print3d-geo.js";
import { zipNames } from "../zip.js";
const naer = (a, b, t = 1e-3) => assert.ok(Math.abs(a - b) <= Math.abs(b) * t + 1e-9, `${a} ≠ ${b}`), netVol = (l) => { let v = 0; const p = l.net.pos; for (let i = 0; i < p.length; i += 9) v += (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) / 6; return v; };
const TYPER = ["gearkasse", "bjaelke", "spaer", "loeftebuk", "kabinet"], S = Object.fromEntries(TYPER.map((t) => [t, byg(t, t === "bjaelke" ? { huller: 3 } : {})]));

test("kernen: rumfang er eksakt, og legemerne er lukkede", () => {
  naer(G.lagLegeme([{ h: 10, ydre: G.rekt(40, 20), huller: [G.cirkel(4)] }]).volumen, 8000 - Math.PI * 160); naer(G.drejLegeme([G.bue(0, 0, 5, -Math.PI / 2, 0), G.bue(0, 0, 5, 0, Math.PI / 2), { a: [0, 5], b: [0, -5] }]).volumen, (4 / 3) * Math.PI * 125, 1e-3);
  const t = G.lagLegeme([{ h: 200, ydre: G.rekt(60, 60), huller: [G.rekt(50, 50)] }], { tvaer: [{ p: [0, -100], dir: [0, 1], z: 50, d: 20, vaegge: 2 }] }); naer(t.volumen, (3600 - 2500) * 200 - Math.PI * 100 * 10); assert.ok(G.lukket(t)); assert.equal(openEdges({ tris: t.net.pos }), 0);
  assert.ok(G.iMaterialet(t, [28, 0, 100])); assert.ok(!G.iMaterialet(t, [0, 0, 100])); assert.ok(!G.iMaterialet(t, [0, -28, 50]));
});
test("kernen siger fra i stedet for at lave ugyldig geometri", () => {
  assert.throws(() => G.lagLegeme([{ h: 100, ydre: G.rekt(50, 50) }], { tvaer: [{ p: [0, -40], dir: [0, 1], z: 2, d: 20 }] }), /for tæt på en kant/); assert.throws(() => G.lagLegeme([{ h: 100, ydre: G.rekt(50, 50) }], { tvaer: [{ p: [0, -40], dir: [0, 1], z: 300, d: 5 }] }), /uden for emnet/); assert.throws(() => G.lagLegeme([{ h: 0, ydre: G.rekt(5, 5) }]), /højde/);
  assert.throws(() => byg("bjaelke", { huller: 2, hulD: 200 }), /flangens/); assert.throws(() => byg("gearkasse", { m: 1 }), /for småt/);
});
test("stålprofiler: areal og inertimoment regnet af konturen passer med profiltabellerne", () => {
  for (const [n, A, I] of [["IPE80", 7.64, 80.1], ["IPE200", 28.5, 1943], ["IPE300", 53.8, 8356], ["HEB140", 43, 1509], ["HEB200", 78.1, 5696]]) { const f = G.flade(D.profilKontur(n)); naer(f.A / 100, A, 2e-3); naer(f.Ix / 1e4, I, 1e-3); } assert.ok(Object.keys(D.PROFILER).every((k) => PROFILNAVNE.test(k)));
});
test("FEM mod håndformler: bjælke med last og gitter med led", () => {
  const E = 210000, I = 1.943e7, r = ramme({ noder: [{ x: 0, y: 0, fast: [1, 1, 0] }, { x: 2500, y: 0, P: [0, -10000] }, { x: 5000, y: 0, fast: [0, 1, 0] }], elementer: [0, 1].map((i) => ({ a: i, b: i + 1, E, A: 2850, I, q: [0, -2] })) });
  naer(r.maksFlyt, (5 * 2 * 5000 ** 4) / (384 * E * I) + (10000 * 5000 ** 3) / (48 * E * I), 1e-6); naer(Math.abs(r.elem[0].M), (2 * 5000 ** 2) / 8 + (10000 * 5000) / 4, 1e-6); naer(r.reaktion[0][1], 10000, 1e-6);
  const g = ramme({ noder: [{ x: 0, y: 0, fast: [1, 1, 0] }, { x: 3000, y: 4000, P: [0, -10000] }, { x: 6000, y: 0, fast: [0, 1, 0] }], elementer: [[0, 1], [1, 2], [0, 2]].map(([a, b]) => ({ a, b, E, A: 1000, I: 1e5, led: [1, 1] })) }); naer(g.elem[0].N, -6250, 1e-6); naer(g.elem[2].N, 3750, 1e-6);
  assert.throws(() => ramme({ noder: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], elementer: [{ a: 0, b: 1, E, A: 100, I: 1e4 }] }), /ikke stabil/);
});
test("beregninger: kendte facit, inddata, formel og kilde på alle", () => {
  naer(C.lejeLiv(14.8, 2000, 1000), (7.4 ** 3 * 1e6) / 60000, 1e-9); const k = S.bjaelke.regn.find((q) => q.id === "nedboej"), sim = S.bjaelke.sim.maksFlyt; naer(sim, Number(k.res.replace(/[^\d,]/g, "").replace(",", ".")), 5e-3); naer(C.lewis(20), 0.322); assert.match(C.regnFri("led", { U: 12, Uf: 2, n: 1, I: 20 }).res, /^560/); assert.equal(C.regnFri("kabel", { U: 230, I: 16, L: 100, S: 1.5, faser: 1 }).ok, false);
  for (const s of Object.values(S)) for (const q of s.regn) { assert.ok(q.ind.length && q.formel && q.kilder.length && q.res, q.navn); assert.ok(["foreloebig", "simuleret"].includes(q.status), "Jarvis må aldrig selv sætte verificeret eller godkendt"); if (q.udnyt != null) assert.ok(Number.isFinite(q.udnyt), q.navn); }
  const T1 = (9550 * 1.5) / 1450; assert.match(S.gearkasse.regn[0].res, new RegExp(C.tal(T1 * 4).replace(".", "\\."))); assert.ok(byg("bjaelke", { L: 12000, p: 20 }).regn.some((q) => q.ok === false));
});
test("materialer: alle har kilde, og mangler vises i stedet for at blive gættet", () => { for (const [k, m] of Object.entries(MATERIALER)) { assert.ok(m.kilde.length, k); assert.ok(felter(m).length > 6); } assert.equal(felter(MATERIALER.nbr).find((f) => f.k === "rho").vaerdi, "ikke oplyst"); assert.equal(MATERIALER.c24.fm, 24); assert.equal(MATERIALER.s235.fy, 235); });
test("alle skabeloner: lukkede dele, ingen kollision, kan samles, stykliste og vægt stemmer", () => {
  for (const [t, s] of Object.entries(S)) { for (const d of Object.values(s.dele)) for (const l of d.legemer) { assert.ok(G.lukket(l), `${t} ${d.id}`); naer(netVol(l), l.volumen, 0.045); } assert.deepEqual(kollisioner(s), [], t); const A = adskil(s); assert.deepEqual(A.laast, [], t); assert.equal(s.stykliste.reduce((a, r) => a + r.antal, 0), s.komp.length); naer(s.stykliste.reduce((a, r) => a + (r.samlet || 0), 0), s.masse); assert.ok(samlevejledning(s, A).every((x) => !x.fejl)); }
});
test("tilfældige mål: enten en gyldig konstruktion eller en forklaring – aldrig en ødelagt model", () => {
  let fr = 11, ok = 0; const r = () => (fr = (fr * 16807) % 2147483647) / 2147483647; for (const t of TYPER) for (let i = 0; i < 14; i++) { const p = {}; for (const q of SKABELONER[t].param) { if (r() < 0.5) continue; if (q.valg) { const k = Object.keys(q.valg); p[q.k] = k[Math.floor(r() * k.length)]; } else p[q.k] = q.min + (q.max - q.min) * r() ** 2; } let s; try { s = byg(t, p); } catch (e) { assert.match(e.message, /[a-zæøå]{4,}.*\./i); assert.ok(!/undefined|not a|reading/.test(e.message), e.message); continue; } assert.ok(Object.values(s.dele).every((d) => d.legemer.every(G.lukket)), `${t} ${JSON.stringify(p)}`); assert.deepEqual(kollisioner(s), [], `${t} ${JSON.stringify(p)}`); assert.equal(adskil(s).laast.length, 0, `${t} ${JSON.stringify(p)}`); ok++; } assert.ok(ok > 45, String(ok));
});
test("kollisionskontrollen finder en fejl: tandhjul i forkert indgreb", () => { const s = byg("gearkasse", {}), k = s.komp.find((q) => q.del === "hjul1"); k.M = G.gange(k.M, G.drejOm([0, 0, 1], Math.PI / 21)); assert.ok(kollisioner(s).some((q) => [s.komp[q.a].del, s.komp[q.b].del].sort().join() === "hjul1,hjul2")); });
test("skil ad: 0 = samlet, 1 = alle dele fri af hinanden, skruerne først og ud ad deres egen akse", () => {
  const s = S.gearkasse, A = adskil(s); s.komp.forEach((_, i) => { assert.deepEqual(forskydning(A, i, 0), [0, 0, 0]); forskydning(A, i, 1).forEach((v, j) => assert.ok(Math.abs(v - A.offset[i][j]) < 1e-6)); }); assert.ok(A.trin[0].komp.every((i) => s.dele[s.komp[i].del].fast)); assert.equal(s.komp[A.bund].del, "hus"); assert.ok(A.trin.some((t) => t.gruppe), "aksel og kile tages ud samlet");
  const ud = byg("gearkasse", {}); ud.komp.forEach((k, i) => { k.at = G.add(k.at, A.offset[i]); k.lo = G.add(k.lo, A.offset[i]); k.hi = G.add(k.hi, A.offset[i]); }); assert.deepEqual(kollisioner(ud), []);
});
test("tegninger: rigtige projektioner i målestok, skjulte linjer, snit, mål og pasninger", () => {
  const d = G.lagLegeme([{ h: 10, ydre: G.rekt(40, 20), huller: [G.cirkel(4)] }]), T = [{ legemer: [d], M: G.ID, at: [0, 0, 0] }], top = projicer(T, SYN.top), front = projicer(T, SYN.front, { skjulte: true }); naer(top.hi[0] - top.lo[0], 40); naer(top.hi[1] - top.lo[1], 20); assert.equal(front.streger.length, 4); assert.equal(front.skjulte.length, 2); const sn = projicer(T, SYN.front, { snit: { p: [0, 0, 0] } }); assert.equal(sn.snit.length, 1);
  assert.equal(pasning(20, "k6"), "k6 (+0,015/+0,002)"); assert.equal(pasning(35, "H7"), "H7 (+0,025/0)");
  const s = S.gearkasse, A = adskil(s), L = tegningssaet(s, A.offset, { projekt: "Test", dato: "1.1.2027" }); assert.ok(L.length >= 12); for (const q of L) { const v = validateDXF(q.ark.dxf()); assert.ok(v.ok, `${q.navn}: ${v.errors}`); assert.ok(!/NaN|undefined|Infinity/.test(q.ark.svg()), q.navn); for (const p of q.ark.p) for (const [x, y] of p.t === "l" ? p.P : [[p.x, p.y]]) assert.ok(x > 0 && y > 0 && x < q.ark.w && y < q.ark.h, `${q.navn} går ud over papiret`); }
  const ak = L.find((q) => q.id === "del-aksel1").ark.svg(); assert.match(ak, /k6 \(\+0,012\/\+0,001\)/); assert.match(ak, /Kilenot/); assert.match(L.find((q) => q.id === "eksploderet").ark.svg(), /Cylinderskrue/); for (const t of ["bjaelke", "spaer", "loeftebuk", "kabinet"]) for (const q of tegningssaet(S[t], adskil(S[t]).offset, {})) assert.ok(!/NaN|undefined/.test(q.ark.svg()), t + q.navn);
  assert.ok(validateDXF(skaereDXF(S.bjaelke.dele.endeplade)).ok); assert.match(skaereDXF(S.bjaelke.dele.endeplade), /CIRCLE/); assert.equal(skaereDXF(S.gearkasse.dele.aksel1), null);
});
test("tegningerne følger parametrene", () => { const f = (L) => tegningssaet(byg("bjaelke", { L }), null, {}, { kun: "del-bjaelke" })[0].ark.svg(); assert.match(f(4000), />4\.000</); assert.match(f(5200), />5\.200</); assert.doesNotMatch(f(5200), />4\.000</); });
test("filer: STEP uden løse ender, lukket STL, GLB, 3MF, Excel, PDF og hele pakken", async () => {
  const p = P.nyt("gearkasse", {}, { beskrivelse: "Prøve æøå" }), s = byg(p.type, P.param(p)), A = adskil(s), st = X.tilSTEP(s), M = parseSTEP(st); for (const m of st.matchAll(/#(\d+)(?=[,)])/g)) assert.ok(M.has(Number(m[1])), `#${m[1]} findes ikke`); const n = (t) => (st.match(new RegExp(`=${t}\\(`, "g")) || []).length; assert.equal(n("NEXT_ASSEMBLY_USAGE_OCCURRENCE"), s.komp.length); assert.equal(n("MANIFOLD_SOLID_BREP"), Object.values(s.dele).reduce((a, d) => a + d.legemer.length, 0)); assert.ok(n("CYLINDRICAL_SURFACE") > 50 && n("TOROIDAL_SURFACE") && n("CONICAL_SURFACE")); assert.ok(/^[\x20-\x7e\n]*$/.test(st));
  const stl = X.tilSTL(s, { del: "aksel1" }), dv = new DataView(stl.buffer); assert.equal(stl.length, 84 + 50 * dv.getUint32(80, true)); const glb = X.tilGLB(s), g = new DataView(glb.buffer); assert.equal(g.getUint32(0, true), 0x46546c67); assert.equal(g.getUint32(8, true), glb.length); const j = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + g.getUint32(12, true)))); assert.equal(j.nodes.length, s.komp.length + 1);
  const z = await X.pakke(s, A, p, P.metaAf(p)), N = zipNames(z.zip); for (const e of ["kilde/projekt.json", ".step", ".pdf", ".xlsx", "stykliste.csv", "LAES-MIG.txt", "skaering-1-1"]) assert.ok(N.some((x) => x.includes(e)), e); const pdf = await sheetsToPdf(rapport(s, samlevejledning(s, A), P.metaAf(p)).map((a) => ({ svg: a.svg(), w: a.w, h: a.h }))); assert.equal(String.fromCharCode(...pdf.slice(0, 5)), "%PDF-");
});
test("projekter: revisioner, fortryd, gren, status og projektfil", () => {
  let p = P.nyt("bjaelke", { L: 5000 }); p = P.ret(p, { L: 6000 }); p = P.ret(p, { mat: "s355" }); assert.equal(p.ver[p.cur].rev, "C"); assert.match(p.ver[1].tekst, /Længde: 5000 mm → 6000 mm/); assert.equal(P.ret(p, { L: 6000 }), p); p = P.gaaTil(p, 0); assert.equal(P.param(p).L, 5000); p = P.ret(p, { L: 7000 }); assert.equal(p.ver.length, 2); assert.equal(p.ver[1].rev, "D", "et revisionsbogstav bruges aldrig to gange");
  assert.throws(() => P.saetStatus(p, "godkendt", ""), /fagperson/); p = P.saetStatus(p, "godkendt", "Ing. Hansen"); assert.equal(p.status, "godkendt"); assert.equal(P.ret(p, { L: 7100 }).status, "foreloebig"); const g = P.dupliker(p, { gren: true }); assert.notEqual(g.id, p.id); assert.equal(g.fra.rev, "D"); assert.equal(g.status, "foreloebig");
  const f = P.fraFil(JSON.stringify({ format: "jarvis-engineering-lab", projekt: p })); assert.equal(P.param(f).L, 7000); assert.equal(f.status, "foreloebig", "en fil kan ikke medbringe en godkendelse"); assert.throws(() => P.fraFil('{"format":"andet"}'), /ikke et projekt/);
});
test("sprog: dansk og engelsk, tal med enheder, og ingen kapring af andre opgaver", () => {
  assert.deepEqual(O.vilLab("I want to design a mechanical gearbox."), { type: "gearkasse", param: {} }); assert.deepEqual(manglerNavne("gearkasse", {}), ["effekt", "omdrejninger ind", "udveksling"]); assert.deepEqual(O.vilLab("Design en gearkasse på 3 kW, 1450 o/min, udveksling 5:1, 20.000 timer").param, { P: 3, n1: 1450, i: 5, Lh: 20000 }); assert.deepEqual(O.vilLab("konstruer en løftebuk til 1 ton, 3 m bred og 2,8 m høj").param, { last: 1000, B: 3000, H: 2800 }); assert.equal(O.vilLab("I want to design a new mechanical lifting system.").type, "loeftebuk"); assert.equal(O.vilLab("design a timber roof structure").type, "spaer"); assert.deepEqual(O.vilLab("lav et kabinet på 12x8x4 cm").param, { L: 120, B: 80, H: 40 });
  for (const t of ["hvad er et gear?", "skift gear", "lav et billede af en gearkasse", "Lav en gearkasse til min bil", "tegn et spær på huset", "tegn et hus på 120 m2", "lav et tilbud på rengøring", "skriv en tekst om stålbjælker"]) assert.equal(O.vilLab(t), null, t);
  for (const [t, k] of Object.entries(KRAEVES)) assert.deepEqual(Object.keys(k).sort(), SKABELONER[t].param.filter((q) => q.kraeves).map((q) => q.k).sort(), t);
  assert.deepEqual(O.retOrd("sæt længden til 5 m", "bjaelke", { L: 4000 }).patch, { L: 5000 }); assert.deepEqual(O.retOrd("gør den længere", "bjaelke", { L: 4000 }).patch, { L: 4800 }); assert.deepEqual(O.retOrd("brug S355 og HEB160", "bjaelke", {}).patch, { profil: "HEB160", mat: "s355" }); assert.equal(O.retOrd("fordækslet skal være rødt", "gearkasse", {}).patch, null); assert.equal(O.retOrd("kapacitet 5 ton", "loeftebuk", { last: 500 }).graenser.length, 1);
});
test("AI-svar bliver renset: ukendte former, HTML og vanvittige tal kommer ikke igennem", () => {
  const o = O.laesFri('Her: {"navn":"<b>Bænk</b>","dele":[{"form":"kasse","maal":[1e99,-5,"x"],"mat":"kryptonit"},{"form":"script"},{"form":"roer","d":50,"t":900,"h":100}]} tak'); assert.equal(o.dele.length, 2); assert.equal(o.dele[0].mat, "s235"); assert.deepEqual(o.dele[0].maal, [30000, 0.5, 100]); assert.ok(o.dele[1].t < 25); assert.ok(!/[<>]/.test(o.navn)); assert.ok(byg("fri", { model: o }).komp.length === 2); assert.equal(O.laesFri("nej"), null); assert.throws(() => byg("fri", {}), /ingen dele/);
  assert.deepEqual(O.laesRet('{"patch":{"KA":1.5,"ond":1},"svar":"ok"}', "gearkasse").patch, { KA: 1.5 }); assert.equal(rensParam("gearkasse", { P: 9999 }).P, 30); assert.equal(rensFri(null).dele.length, 0); const p = P.nyt("gearkasse", {}); assert.match(O.specialistPrompt(O.SPECIALISTER[2], O.fakta(p, S.gearkasse)), /Find aldrig selv på mål[\s\S]*Tandhjul – fladetryk/);
});

test("3D-styrke: udkraget bjælke, plade med hul og egensvingning følger teorien", async () => {
  const G = await import("../lab-geo.js"), { regnDel } = await import("../lab-fem3d.js"), flade = (L, n, o) => L.brep.F.findIndex((f) => f.surf.t === "pl" && G.dot(f.surf.n, n) > 0.99 && Math.abs(G.dot(G.sub(f.surf.o, o), n)) < 1e-6), E = 210000;
  const B = G.lagLegeme([{ h: 300, ydre: G.rekt(20, 30) }]), r = regnDel(B, { fast: [flade(B, [0, 0, -1], [0, 0, 0])], last: [{ F: flade(B, [0, 0, 1], [0, 0, 300]), kraft: [0, -1000, 0] }], m: { E, rho: 7850 }, maal: 1000, egen: true }), I = (20 * 30 ** 3) / 12, Is = (30 * 20 ** 3) / 12;
  assert.ok(Math.abs(r.maksU / ((1000 * 300 ** 3) / (3 * E * I)) - 1) < 0.02, `udbøjning ${r.maksU}`); assert.ok(Math.abs(r.hz / ((3.516 / (2 * Math.PI)) * Math.sqrt((E * Is) / (7.85e-9 * 600 * 300 ** 4))) - 1) < 0.02, `Hz ${r.hz}`);
  const P = G.lagLegeme([{ h: 8, ydre: G.rekt(200, 80), huller: [G.cirkel(10)] }]), h = regnDel(P, { fast: [flade(P, [-1, 0, 0], [-100, 0, 0])], last: [{ F: flade(P, [1, 0, 0], [100, 0, 0]), kraft: [64000, 0, 0] }], m: { E, rho: 7850 }, maal: 9000 }); assert.ok(h.maksS > 240 && h.maksS < 380, `hul ${h.maksS} mod 324`);   // Kt efter Heywood
  assert.throws(() => regnDel(B, { fast: [], last: [], m: { E } }), /holdes fast/); assert.throws(() => regnDel(B, { fast: [0], last: [], m: { E: null } }), /elasticitetsmodul/);
});
test("3D-styrke: groft og fint net er enige på konsollen", async () => {
  const { job } = await import("../lab-arbejder.js"), { byg, rensParam } = await import("../lab-modeller.js"), G = await import("../lab-geo.js"), p = rensParam("konsol", { t: 10 }), k = byg("konsol", p).komp[0], L = byg("konsol", p).dele.konsol.legemer[0], F = (n, d) => L.brep.F.findIndex((f) => f.surf.t === "pl" && G.ret(k.M, f.surf.n)[1] * n > 0.99 && Math.abs(G.flyt(k.M, k.at, f.surf.o)[1] - d) < 0.01), Mt = [0, 1, 2].map((i) => [0, 1, 2].map((j) => k.M[j][i]));
  const [a, b] = [3000, 9000].map((maal) => job({ slags: "fem", type: "konsol", param: p, del: "konsol", krav: { fast: [F(-1, 0)], last: [{ F: F(1, 160), kraft: G.ret(Mt, [0, 0, -500]) }], m: { E: 70000, rho: 2700 }, maal } })); assert.ok(Math.abs(a.maksU / b.maksU - 1) < 0.05, `${a.maksU} / ${b.maksU}`); assert.ok(b.maksU > 1.4 && b.maksU < 1.7 && b.maksS > 55 && b.maksS < 80, `${b.maksU} ${b.maksS}`); assert.equal(a.sv.length * 3, a.pos.length);
});
test("Optimering: den letteste opfylder alle krav, og kun de frie mål ændres", async () => {
  const { optimer } = await import("../lab-opt.js"), { byg, rensParam } = await import("../lab-modeller.js");
  for (const [t, frie] of [["konsol", ["t", "h"]], ["loeftebuk", ["profil", "rb"]], ["bjaelke", ["profil", "mat"]]]) { const p = rensParam(t, {}), r = optimer(t, p, frie), s = byg(t, r.bedste.param); assert.ok(s.regn.every((k) => k.ok !== false), t); assert.ok(r.punkter.filter((q) => q.ok).every((q) => q.m >= r.top[0].masse - 1e-9 || r.bedste.masse >= q.m)); for (const k of Object.keys(p)) if (!frie.includes(k)) assert.equal(r.bedste.param[k], p[k], `${t}.${k}`); if (r.nu.ok) assert.ok(r.bedste.masse <= r.nu.masse + 1e-9); }
  assert.throws(() => optimer("flange", {}, ["DN"]), /ingen styrkekrav/);
});
test("Planetgear: tandtal går op, momentet passer, og tænderne går fri hele vejen rundt", async () => {
  const { byg, planetTal } = await import("../lab-modeller.js"), { kollisioner } = await import("../lab-skil.js"), G = await import("../lab-geo.js");
  for (let i = 3; i <= 8; i += 0.5) { let z; try { z = planetTal(i); } catch { continue; } assert.equal(z.zr, z.zs + 2 * z.zp); assert.equal((z.zs + z.zr) % 3, 0); assert.ok(Math.abs(z.i - i) < 0.35, `${i} → ${z.i}`); }
  const s = byg("planetgear", {}), vinkler = [0.05, 0.31, 1.7]; assert.equal(s.komp.filter((k) => /planethjul/i.test(k.navn)).length, 3);
  for (const v of vinkler) { const d = { ...s, komp: s.komp.map((k) => { let M = k.M, at = [...k.at]; for (const w of k.dreje || []) { const R = G.drejOm([0, 1, 0], v * w.v), q = G.ret(R, at.map((x, j) => x - w.o[j])); M = G.gange(R, M); at = q.map((x, j) => x + w.o[j]); } return { ...k, M, at }; }) }; assert.deepEqual(kollisioner(d), [], `vinkel ${v}`); }
});
test("Labs: egen del i menuen, også i en menu brugeren selv har indrettet", async () => {
  const { pinLabs, applyLayout } = await import("../menu-layout.js"), T = ["lab", "labny", "labskitse", "labstyrke", "labopt", "labtegn", "labregn", "labmat", "labhold", "print3d"], std = [{ cat: "Web og apps", items: [{ tool: "code" }] }, { cat: "Ingeniørafdeling", items: T.map((tool) => ({ tool })) }, { cat: "Byggeri og bolig", items: [{ tool: "tegning" }] }], lay = { order: { "Byggeri og bolig": ["lab", "tegning"] }, hidden: ["lab"], catOrder: ["Web og apps", "Byggeri og bolig"] };
  assert.equal(pinLabs(lay), true); assert.equal(pinLabs(lay), false); const ud = applyLayout(std, lay); assert.deepEqual(ud.map((c) => c.cat), ["Web og apps", "Ingeniørafdeling", "Byggeri og bolig"]); assert.deepEqual(ud[1].items.map((i) => i.tool), T);
  const { serverAccess } = await import("../core.js"); for (const t of T.slice(0, -1)) assert.equal(serverAccess(t, { role: "bruger", features: [] }), serverAccess("tegning", { role: "bruger", features: [] }), t);
});
test("Skitse: rumfang som håndregning, lukkede legemer og klare afvisninger", async () => {
  const { konturer, rensSkitse, skitseLegeme, START } = await import("../lab-form.js"), { lukket } = await import("../lab-geo.js"), { byg, rensParam } = await import("../lab-modeller.js"), P = await import("../lab-projekt.js"), pi = Math.PI, om = { t: "rekt", x: 0, y: 0, w: 100, h: 60, r: 0 }, ns = (v, f, n) => assert.ok(Math.abs(v / f - 1) < 0.001, `${n}: ${v} mod ${f}`);
  ns(skitseLegeme(START, 12).volumen, (120 * 80 - (4 - pi) * 100 - 4 * pi * 4.5 ** 2 - pi * 144) * 12 + pi * (22 ** 2 - 144) * 18, "start");
  const lom = skitseLegeme({ former: [om, { t: "rekt", x: 0, y: 0, w: 60, h: 30, r: 5, op: "ned", m: 6 }, { t: "cirkel", x: 0, y: 0, d: 10, op: "ned", m: 0 }, { t: "cirkel", x: 20, y: 0, d: 6, op: "ned", m: 3 }] }, 10); ns(lom.volumen, 60000 - (1800 - (4 - pi) * 25) * 6 - pi * 25 * 4 - pi * 9 * 3, "lomme"); assert.ok(lukket(lom));
  const dr = skitseLegeme({ former: [{ t: "poly", P: [[8, 0], [30, 0], [30, 10], [15, 10], [15, 40], [8, 40]] }] }, 5, "drej"); ns(dr.volumen, pi * ((30 ** 2 - 64) * 10 + (15 ** 2 - 64) * 30), "drej"); assert.ok(lukket(dr)); assert.equal(konturer({ t: "cirkel", x: 30, y: 0, d: 5, n: 6, ring: 1 }).length, 6);
  for (const [former, re] of [[[], /omrids/], [[om, { t: "cirkel", x: 50, y: 0, d: 10 }], /ud over kanten/], [[om, { t: "cirkel", x: 0, y: 0, d: 10 }, { t: "cirkel", x: 6, y: 0, d: 10 }], /krydser/], [[om, { t: "cirkel", x: 0, y: 0, d: 20 }, { t: "cirkel", x: 0, y: 0, d: 10 }], /helt igennem/], [[{ t: "poly", P: [[0, 0], [50, 50], [50, 0], [0, 50]] }], /krydser sig selv/]]) assert.throws(() => skitseLegeme({ former }, 10), re);
  assert.deepEqual(rensSkitse({ former: [{ t: "ond" }, null, { t: "poly", P: [["<b>", 0]] }] }).former, []); const p = P.nyt("skitse", {}), q = P.ret(p, { model: { former: [om] } }); assert.equal(q.ver.length, 2); assert.match(q.ver[1].tekst, /Former i skitsen: 4 → 1/); assert.equal(P.ret(q, { model: { former: [om] } }), q); assert.equal(byg("skitse", rensParam("skitse", {})).komp.length, 1); assert.equal(P.fraFil(JSON.stringify({ format: "jarvis-engineering-lab", version: 1, projekt: q })).ver.length, 2);
});
