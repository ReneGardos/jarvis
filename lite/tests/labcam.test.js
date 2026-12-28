// Jarvis Labs – fremstilling: metode, råd, fræsebane, prøvekørsel og G-kode.
import { test } from "node:test";
import assert from "node:assert/strict";
import { byg, SKABELONER } from "../lab-modeller.js";
import { cirkel, inde, lagLegeme, poly, rekt } from "../lab-geo.js";
import * as C from "../lab-cam.js";
import { visning } from "../lab-makker.js";

const del = (lag, x = {}) => ({ navn: x.navn || "Prøve", mat: x.mat || "alu", legemer: [lagLegeme(lag, { tvaer: x.tvaer || [] })], ...x });
const plade = (h = 8, huller = [], x) => del([{ h, ydre: rekt(120, 80, 8), huller }], x);
/** Læs G-koden, som en maskine gør: husk den sidste X, Y, Z og den sidste bevægelse. */
function laes(tekst) { const ud = []; let g = null, p = { x: null, y: null, z: null }, f = null, s = null; for (const l of tekst.split("\n")) { const t = l.replace(/\([^)]*\)/g, "").trim(); if (!t || t === "%") continue; const G = [...t.matchAll(/([A-Z])(-?\d*\.?\d+|-?\d+\.)/g)].map((m) => [m[1], Number(m[2])]); let ny = false; for (const [k, v] of G) { if (k === "G" && (v === 0 || v === 1)) g = v; if (k === "F") f = v; if (k === "S") s = v; if ("XYZ".includes(k)) { p = { ...p, [k.toLowerCase()]: v }; ny = true; } } if (ny) ud.push({ ...p, g, f, s, linje: l }); } return ud; }

test("alle indbyggede dele: aldrig skåret for meget, intet hurtigt træk nede i emnet, og det hele bliver fræset", () => {
  let n = 0; for (const t of Object.keys(SKABELONER).filter((k) => !["fri", "udstoedning"].includes(k))) for (const d of Object.values(byg(t, {}).dele)) { const m = C.metode(d); assert.ok(m.k && m.navn && m.hvorfor, d.navn); if (!["fraes", "laser"].includes(m.k)) continue; const P = C.program(d, { maskine: "center" }); if (!P.ok) { assert.ok(P.grund.length > 10); continue; } const p = C.proevekoer(P, 150); assert.ok(p.for < 0.02, `${t} ${d.navn}: ${p.for}`); assert.ok(!p.hurtigNede, d.navn); assert.ok(p.rest < 0.02, `${d.navn}: ${p.rest}`); n++; } assert.ok(n >= 8, String(n));
});
test("afstanden fra fræserens midte til delen er aldrig under radius – regnet uden om motoren selv", () => {
  const d = plade(10, [rekt(40, 20, 6, 10, 5), cirkel(4, -40, 20)]), P = C.program(d, { maskine: "center" }); assert.ok(P.ok); const q = d.legemer[0].lag[0], r = P.vaerktoej.find((t) => t.slags === "fraes").D / 2; for (let i = 1; i < P.bane.length; i++) { const a = P.bane[i - 1], b = P.bane[i]; if (b.t !== 1 || a.t !== 1 || (a.z >= 0 && b.z >= 0)) continue; for (const f of [0, 0.5, 1]) { const x = a.x + (b.x - a.x) * f + P.b[0], y = a.y + (b.y - a.y) * f + P.b[1]; for (let v = 0; v < 12; v++) { const p = [x + Math.cos(v / 12 * 2 * Math.PI) * (r - 0.02), y + Math.sin(v / 12 * 2 * Math.PI) * (r - 0.02)]; assert.ok(!(inde(p, q.ydre) && !q.huller.some((h) => inde(p, h))), `(${x}, ${y})`); } } }
});
test("lomme i blok: bunden rammer den rigtige dybde, og tårne får lov at stå", () => {
  const Y = rekt(100, 60, 5), d = del([{ h: 6, ydre: Y, huller: [] }, { h: 8, ydre: Y, huller: [rekt(60, 30, 6)] }]), P = C.program(d, { maskine: "center" }), p = C.proevekoer(P); assert.ok(p.for < 0.02 && p.rest < 0.01, JSON.stringify(p)); assert.ok(P.op.some((o) => /lommer/.test(o.navn)) && P.op.at(-1).navn === "Skær delen fri");
  const o = P.op[0], dyb = Math.min(...P.bane.slice(o.fra, o.til).map((b) => b.z)); assert.ok(Math.abs(dyb + 8) < 1e-9, String(dyb));
  const T = del([{ h: 5, ydre: Y }, { h: 10, ydre: cirkel(12) }]), Q = C.program(T, { maskine: "center" }), q = C.proevekoer(Q); assert.ok(q.for < 0.02 && q.rest < 0.01, JSON.stringify(q));
});
test("noget på undersiden: delen vendes. Noget på begge sider: der siges nej med en grund", () => {
  const Y = rekt(80, 60, 5), L = { h: 5, ydre: Y, huller: [rekt(30, 20, 5)] }, M = { h: 6, ydre: Y, huller: [] }; const P = C.program(del([L, M]), { maskine: "center" }); assert.ok(P.ok && P.vendt && C.proevekoer(P).for < 0.02); const N = C.program(del([L, M, L])); assert.equal(N.ok, false); assert.match(N.grund, /begge sider/);
});
test("værktøj: den største fræser, der når ind i hjørnerne, og standardhuller bores i små trin", () => {
  const D = (r) => C.program(plade(6, [rekt(40, 30, r)]), { maskine: "center" }).vaerktoej.find((t) => t.slags === "fraes").D; assert.ok(D(6.5) > D(2.1), `${D(6.5)} ${D(2.1)}`);
  const P = C.program(plade(20, [cirkel(3, 0, 0), cirkel(3, 30, 0), cirkel(4.13, -30, 0)]), { maskine: "center" }), b = P.vaerktoej.filter((t) => t.slags === "bor"); assert.deepEqual(b.map((t) => t.D), [6]); const o = P.op.find((q) => /^Bor 2 huller Ø6/.test(q.navn)); assert.ok(o); const z = P.bane.slice(o.fra, o.til); for (let i = 1; i < z.length; i++) if (!z[i].hurtig) assert.ok(z[i - 1].z - z[i].z < 6.01, "for dybt i ét hug");
});
test("store huller skæres fri langs kanten, og broer holder både delen og proppen", () => {
  const P = C.program(plade(8, [cirkel(25)]), { maskine: "center" }), o = P.op.find((q) => /store hul/.test(q.navn)); assert.ok(o); for (const q of [o, P.op.at(-1)]) { const z = P.bane.slice(q.fra, q.til).filter((b) => b.z < -6).map((b) => b.z); assert.ok(z.some((v) => v > -7.5) && z.some((v) => v < -8), q.navn); } const U = C.program(plade(8), { maskine: "center", tapper: false }), u = U.op.at(-1), sidst = U.bane.slice(u.fra, u.til).filter((b) => b.z < -7.6); assert.ok(sidst.every((b) => b.z < -7.6)); assert.ok(U.tid < P.tid);
});
test("G-koden er det samme program: læst igen giver den samme bane, og kun ASCII", () => {
  const d = plade(8, [rekt(40, 20, 6), cirkel(4, 45, 25)], { navn: "Bæreplade (øverst)" }); for (const maskine of ["bord", "center"]) { const P = C.lavProgram(d, { maskine }), F = C.gkode(P, "Løftebuk æøå"); assert.ok(P.ok); assert.equal(F.length, maskine === "bord" ? P.op.filter((o, i) => !i || o.t !== P.op[i - 1].t).length : 1); const ops = P.op, L = F.flatMap((f) => laes(f.tekst));
    for (const f of F) { assert.match(f.navn, /^[a-z0-9_-]+\.nc$/); assert.ok(/^[\x20-\x7e\n]*$/.test(f.tekst), "kun ASCII"); assert.match(f.tekst, /G21 G90 G17 G94/); assert.match(f.tekst, /S\d+ M3/); assert.match(f.tekst, /M5\nM30/); assert.ok(!/NaN|undefined|Infinity/.test(f.tekst)); for (const l of f.tekst.split("\n")) assert.ok((l.match(/\(/g) || []).length <= 1, l); assert.equal(/M6/.test(f.tekst), maskine === "center"); }
    const skaer = L.filter((q) => q.g === 1), vent = P.bane.filter((q) => !q.hurtig); assert.ok(skaer.every((q) => q.f > 0 && q.s > 0 && q.x != null && q.y != null)); assert.ok(Math.abs(Math.min(...L.map((q) => q.z)) - Math.min(...P.bane.map((q) => q.z))) < 1e-3); assert.ok(ops.length >= 2); const sidste = (A) => [A.at(-1).x, A.at(-1).y].map((v) => Math.round(v * 100)); assert.deepEqual(sidste(skaer), sidste(vent));
    let a = L[0]; for (const q of L.slice(1)) { if (q.g === 0 && Math.min(a.z, q.z) < 0) assert.ok(a.x === q.x && a.y === q.y, `hurtigt på tværs nede i emnet: ${q.linje}`); a = q; } }
});
test("metoden passer til delen, og rådene peger på det svære", () => {
  assert.equal(C.metode(plade(8, [], { mat: "s235" })).k, "laser"); assert.equal(C.metode(plade(30, [], { mat: "s235" })).k, "fraes"); assert.equal(C.metode(del([{ h: 60, ydre: cirkel(10) }, { h: 20, ydre: cirkel(6) }])).k, "drej"); assert.equal(C.metode({ ...plade(), koeb: true }).k, "koeb"); assert.equal(C.metode(del([{ h: 900, ydre: rekt(40, 40) }])).k, "sav"); assert.equal(C.metode({ ...plade(), mat: "c24" }).k, "sav");
  const R = (d) => C.raad(d).map((r) => r.titel).join("|"); assert.match(R(plade(8, [cirkel(5, 53, 0)])), /tæt på kanten/); assert.match(R(plade(8, [cirkel(5, 0, 0), cirkel(5, 10.8, 0)])), /Tynd væg/); assert.match(R(plade(12, [cirkel(3)], { mat: "s235" })), /mindre end pladens tykkelse/); assert.match(R(plade(30, [cirkel(1.5)])), /Dybe huller/); assert.match(R(Object.values(byg("konsol", {}).dele).find((d) => d.legemer[0].tvaer?.length)), /fra siden/); assert.equal(C.raad(plade(8, [cirkel(3)])).length, 0);
});
test("skæredata holder sig inden for maskinen, og hårde materialer går langsommere", () => {
  for (const mk of Object.keys(C.MASKINER)) for (const sk of Object.keys(C.SKAER)) for (const D of C.FRAESERE) for (const s of ["fraes", "bor"]) { const q = C.data(D, sk, mk, s), M = C.MASKINER[mk]; assert.ok(q.n >= M.min && q.n <= M.omdr && q.f >= 20 && q.f <= M.fmax && q.ap > 0 && q.ae < D, `${mk} ${sk} ${D}`); } assert.ok(C.data(8, "rustfri", "center").n < C.data(8, "alu", "center").n);
});
test("trekanter og skæve plader kan fræses, og for store eller høje dele afvises", () => {
  const P = C.program(del([{ h: 6, ydre: poly([[0, 0], [150, 0], [0, 90]]) }]), { maskine: "center" }); assert.ok(P.ok && C.proevekoer(P).for < 0.02); assert.match(C.program(del([{ h: 6, ydre: rekt(1500, 400) }])).grund, /1\.200/); assert.match(C.program(del([{ h: 80, ydre: rekt(100, 100) }])).grund, /høj/);
});
test("chatten åbner siden", () => { for (const t of ["vis fremstilling", "lav et fræseprogram", "Fræs den", "hvordan laver jeg den?"]) assert.deepEqual(visning(t), { k: "side", v: "fremstil" }, t); });
