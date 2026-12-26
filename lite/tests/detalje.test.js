import test from "node:test";
import assert from "node:assert/strict";
import * as D from "../detalje.js";
import { toDXF } from "../cad.js";
import { sheetSVG } from "../cad-plan.js";
import { levelView, mergeLevel } from "../levels.js";
import { flytValgte, drejValgte, sletValgte, iFirkant } from "../skema.js";
const hus = () => ({ name: "T", height: 2500, walls: [[0, 0, 6000, 0], [6000, 0, 6000, 4000], [6000, 4000, 0, 4000], [0, 4000, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, type: "ext", thickness: 400, openings: [] })), items: [], labels: [{ x: 3000, y: 2000, text: "Stue" }], roof: { type: "sadel", pitch: 30, overhang: 400 } });
const T = (m, e) => D.tilfoej(m, e);

test("linje: tegn, forlæng, sæt længde og vinkel, flyt punkt", () => {
  let { m, id } = T(hus(), { k: "linje", pts: [[0, 0], [1000, 0]] }); m = D.saetLinje(m, id, { l: 2000 }); assert.deepEqual(m.detalje[0].pts[1], [2000, 0]); m = D.saetLinje(m, id, { v: 90 }); assert.deepEqual(m.detalje[0].pts[1], [0, 2000]);
  m = D.forlaeng(m, id, [500, 2000]); assert.equal(D.linjeMaal(m.detalje[0]).l, 2500); m = D.flytPunkt(m, id, 0, [0, 500]); assert.equal(D.linjeMaal(m.detalje[0]).l, 2000); assert.throws(() => T(hus(), { k: "linje", pts: [[0, 0], [1, 0]] }));
});
test("skravering holder sig inden for fladen, også i en L-form", () => {
  const f = [[0, 0], [4000, 0], [4000, 2000], [2000, 2000], [2000, 4000], [0, 4000]];
  for (const moenster of Object.keys(D.MOENSTRE)) { const { linjer, prikker } = D.skraveringLinjer({ pts: f, moenster, afst: 150 }); if (moenster === "prikker") assert.ok(prikker.length > 50); else if (moenster !== "massiv") assert.ok(linjer.length > 10, moenster);
    for (const p of [...linjer.map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), ...prikker]) assert.ok(p[0] >= -1 && p[1] >= -1 && p[0] <= 4001 && p[1] <= 4001 && !(p[0] > 2001 && p[1] > 2001), `${moenster} ${p}`); }
  assert.ok(D.skraveringLinjer({ pts: [[0, 0], [90000, 0], [90000, 90000], [0, 90000]], moenster: "skraa", afst: 20 }).linjer.length <= 1600);
});
test("lag: skjul, lås, slet flytter indholdet til Detaljer", () => {
  let m = D.nytLag(hus(), "El"), r = T(m, { k: "cirkel", pts: [[1000, 1000]], r: 300, lag: "El" }); m = r.m; assert.throws(() => D.nytLag(m, "el")); assert.equal(D.synlige(D.retLag(m, "El", { vis: false })).length, 0);
  const l = D.retLag(m, "El", { laas: true }); assert.throws(() => D.flytDetalje(l, r.id, 10, 0), /låst/); assert.equal(D.sletLag(m, "El").detalje[0].lag, "Detaljer"); assert.throws(() => D.sletLag(m, "Detaljer"));
});
test("papir og DXF har det tegnede med, og tekst undslippes", () => {
  let m = D.nytLag(hus(), "El & lys"); m = T(m, { k: "note", pts: [[1000, 1000], [2000, 1500]], tekst: "Ny <dør>\nEI30", lag: "El & lys" }).m; m = T(m, { k: "linje", pts: [[0, 0], [3000, 0]], stil: "stiplet" }).m; m = T(m, { k: "skravering", pts: [[0, 0], [1000, 0], [1000, 1000]] }).m;
  const s = sheetSVG(m, {}); const svg = typeof s === "string" ? s : s.svg; assert.match(svg, /Ny &lt;dør&gt;/); assert.match(svg, /stroke-dasharray/);
  const d = toDXF(m), n = +d.match(/LAYER\s+70\s+(\d+)/)[1]; assert.equal((d.match(/0\nLAYER\n2\n/g) || []).length, n); assert.match(d, /EL_LYS/); assert.match(d, /EI30/); assert.ok(!/NaN|undefined/.test(d + svg));
});
test("etager: detaljer følger deres egen etage, lag er fælles", () => {
  let m = { ...hus(), floors: 2, levels: { 1: { walls: hus().walls, items: [], labels: [] } } }; m = T(m, { k: "linje", pts: [[0, 0], [1000, 0]] }).m; let v = levelView(m, 1); assert.equal((v.detalje || []).length, 0);
  v = D.nytLag(T(v, { k: "cirkel", pts: [[500, 500]], r: 100 }).m, "VVS"); const u = mergeLevel(m, 1, v); assert.equal(u.detalje[0].k, "linje"); assert.equal(u.levels[1].detalje[0].k, "cirkel"); assert.ok(u.lag.some((l) => l.navn === "VVS")); assert.equal(levelView(u, 1).detalje.length, 1);
});
test("komponent: gem markerede, sæt ind drejet, markér, flyt og slet samlet", () => {
  let m = hus(); m.items.push({ id: "a", type: "sofa", x: 1000, y: 1000, w: 2000, d: 900, rot: 0 }); const r = T(m, { k: "rekt", pts: [[0, 0], [2000, 1500]] }); m = r.m; const k = D.komponentAf(m, new Set(["i:a", "d:" + r.id]), "Hygge"); assert.equal(k.ting.length + k.streger.length, 2);
  const x = D.indsaetKomponent(m, k, [4000, 2000], 90); assert.equal(x.m.items.length, 2); assert.equal(x.m.items[1].rot, 90); assert.equal(x.valgt.size, 2); assert.notEqual(x.m.items[1].id, "a"); const b = D.boks(x.m.detalje[1]); assert.ok(Math.abs(b.x1 - b.x0 - 1500) < 2);
  const f = flytValgte(x.m, x.valgt, 100, 0); assert.equal((f.m || f).items[1].x, x.m.items[1].x + 100); assert.ok(drejValgte(x.m, x.valgt)); const s = sletValgte(x.m, x.valgt); assert.equal(s.items.length, 1); assert.equal(s.detalje.length, 1); assert.ok(iFirkant(m, [-500, -500], [2500, 2500], false).has("d:" + r.id));
  assert.throws(() => D.egenTing({ navn: "", w: 600, d: 600, h: 900 })); assert.throws(() => D.egenTing({ navn: "x", w: 1, d: 600, h: 900 })); const e = D.indsaetKomponent(hus(), D.egenTing({ navn: "Brændeovn", w: 500, d: 450, h: 1100 }), [1000, 1000]).m.items[0]; assert.equal(e.navn, "Brændeovn"); assert.equal(e.h, 1100);
});
test("bue, vinkelmål og revisionssky: geometri, papir og DXF", () => {
  let m = hus(), b = T(m, { k: "bue", pts: [[0, 0], [1000, 1000], [2000, 0]] }); m = b.m; const q = D.bueData(m.detalje[0]); assert.ok(Math.abs(q.r - 1000) < 1 && Math.abs(q.c[0] - 1000) < 1 && Math.abs(q.c[1]) < 1 && Math.abs(q.l - Math.PI * 1000) < 2);
  const bb = D.boks(m.detalje[0]); assert.ok(Math.abs(bb.y1 - 1000) < 2 && bb.y0 > -2); assert.equal(D.bueData({ pts: [[0, 0], [5, 0], [10, 0]] }), null);
  assert.equal(D.vinkelMaal({ pts: [[0, 0], [1000, 0], [0, 1000]] }).grader, 90); assert.equal(D.vinkelMaal({ pts: [[0, 0], [1000, 0], [1000, -1000]] }).grader, 45);
  m = T(m, { k: "vinkel", pts: [[0, 0], [2000, 0], [2000, 2000]] }).m; const s = T(m, { k: "sky", pts: [[1000, 1000], [3000, 2500]] }); m = s.m; const r = D.nyRev(m, "Dør <flyttet>", new Date("2026-12-25")); m = D.retDetalje(r.m, s.id, { rev: r.b }); assert.equal(r.b, "A"); assert.equal(D.nyRev(m).b, "B");
  const sb = D.boks(m.detalje[2]); assert.ok(sb.x0 < 1000 && sb.x1 > 3000 && sb.x1 < 3300, "skyens buer går lidt uden for firkanten");
  const ark = sheetSVG(m, {}), svg = typeof ark === "string" ? ark : ark.svg; assert.match(svg, /Rev\./); assert.match(svg, /25\.12\.2026/); assert.match(svg, /Dør &lt;flyttet&gt;/); assert.match(svg, /45°/);
  const d = toDXF(m); assert.match(d, /45%%d/); assert.match(d, /\nA\n/); assert.ok(!/NaN|undefined/.test(d + svg)); assert.equal(D.retRev(m, "A", "x").rev[0].tekst, "x");
});
test("parallel, række, spejl og skalér", () => {
  let m = hus(), l = T(m, { k: "linje", pts: [[0, 0], [1000, 0], [1000, 1000]] }); let p = D.parallel(l.m, l.id, 200); assert.deepEqual(p.m.detalje[1].pts, [[0, 200], [800, 200], [800, 1000]]); p = D.parallel(l.m, l.id, -200); assert.deepEqual(p.m.detalje[1].pts, [[0, -200], [1200, -200], [1200, 1000]]);
  const c = T(m, { k: "cirkel", pts: [[0, 0]], r: 500 }); assert.equal(D.parallel(c.m, c.id, 100).m.detalje[1].r, 600); assert.throws(() => D.parallel(c.m, c.id, -495)); const f = T(m, { k: "rekt", pts: [[0, 0], [1000, 500]] }); assert.deepEqual(D.parallel(f.m, f.id, 100).m.detalje[1].pts, [[-100, -100], [1100, 600]]);
  const bu = T(m, { k: "bue", pts: [[0, 0], [1000, 1000], [2000, 0]] }); assert.ok(Math.abs(D.bueData(D.parallel(bu.m, bu.id, 500).m.detalje[1]).r - 1500) < 2); assert.throws(() => D.parallel(T(m, { k: "note", pts: [[0, 0]], tekst: "x" }).m, "nej", 5));
  const r = D.raekke(l.m, l.id, 4, 500, 0); assert.equal(r.m.detalje.length, 4); assert.deepEqual(r.m.detalje[3].pts[0], [1500, 0]); assert.throws(() => D.raekke(l.m, l.id, 1, 500)); assert.throws(() => D.raekke(l.m, l.id, 3, 0, 0));
  assert.deepEqual(D.spejl(l.m, l.id, "x").detalje[0].pts, [[1000, 0], [0, 0], [0, 1000]]); assert.deepEqual(D.spejl(l.m, l.id, "y").detalje[0].pts, [[0, 1000], [1000, 1000], [1000, 0]]); assert.equal(D.skaler(c.m, c.id, 2).detalje[0].r, 1000);
  assert.ok(Math.abs(D.areal({ k: "skravering", pts: [[0, 0], [2000, 0], [2000, 1000], [0, 1000]] }) - 2) < 1e-9);
});
test("trim, forlæng og hjørne på frie streger", () => {
  let m = { ...hus(), walls: [] }; const a = T(m, { k: "linje", pts: [[0, 0], [4000, 0]] }); m = a.m; m = T(m, { k: "linje", pts: [[1000, -500], [1000, 500]] }).m; m = T(m, { k: "linje", pts: [[3000, -500], [3000, 500]] }).m;
  let t = D.trim(m, a.id, [2000, 0]); assert.equal(t.detalje.length, 4); assert.deepEqual(t.detalje[0].pts, [[0, 0], [1000, 0]]); assert.deepEqual(t.detalje[1].pts, [[3000, 0], [4000, 0]]); assert.equal(t.detalje[0].id, a.id);
  t = D.trim(m, a.id, [200, 0]); assert.equal(t.detalje.length, 3); assert.deepEqual(t.detalje[0].pts, [[1000, 0], [4000, 0]]);
  const fri = T({ ...hus(), walls: [] }, { k: "linje", pts: [[0, 0], [1000, 0]] }); assert.throws(() => D.trim(fri.m, fri.id, [500, 0]), /krydser ikke/);
  // firkant klippes mellem to kryds og bliver til én åben streg
  let f = T({ ...hus(), walls: [] }, { k: "rekt", pts: [[0, 0], [2000, 1000]] }); const fm = T(f.m, { k: "linje", pts: [[500, -500], [500, 1500]] }).m, fm2 = T(fm, { k: "linje", pts: [[1500, -500], [1500, 1500]] }).m, kl = D.trim(fm2, f.id, [1000, 0]); assert.equal(kl.detalje[0].k, "linje"); assert.equal(kl.detalje.length, 3); assert.ok(Math.abs(D.linjeMaal(kl.detalje[0]).l - 5000) < 2);
  // forlæng til en væg og til en anden streg
  const h = hus(), e = T(h, { k: "linje", pts: [[1000, 2000], [3000, 2000]] }), x = D.forlaengTil(e.m, e.id, [2900, 2000]); assert.deepEqual(x.detalje[0].pts[1], [5800, 2000]); assert.deepEqual(D.forlaengTil(e.m, e.id, [1100, 2000]).detalje[0].pts[0], [200, 2000]);
  assert.throws(() => D.forlaengTil(fri.m, fri.id, [900, 0]), /ikke noget at forlænge/);
  // hjørne: to streger, der ikke når hinanden, og to, der krydser
  let q = T({ ...hus(), walls: [] }, { k: "linje", pts: [[0, 0], [1000, 0]] }), q2 = T(q.m, { k: "linje", pts: [[2000, 500], [2000, 1500]] }), hj = D.hjoerne(q2.m, q.id, q2.id, [900, 0], [2000, 600]); assert.deepEqual(hj.detalje[0].pts, [[0, 0], [2000, 0]]); assert.deepEqual(hj.detalje[1].pts, [[2000, 0], [2000, 1500]]);
  const p1 = T({ ...hus(), walls: [] }, { k: "linje", pts: [[0, 0], [1000, 0]] }), p2 = T(p1.m, { k: "linje", pts: [[0, 500], [1000, 500]] }); assert.throws(() => D.hjoerne(p2.m, p1.id, p2.id), /parallelle/); assert.throws(() => D.hjoerne(p2.m, p1.id, p1.id));
});
test("noter og mål på snit og facader: kommer på arket, i DXF, og kan rammes", async () => {
  const { facadeProSVG } = await import("../cad-plan.js"), { detailSectionSVG, snitArk } = await import("../cad-build.js"), { facadeDXF } = await import("../cad.js"); let m = hus(); const foer = facadeProSVG(m, "south").length;
  assert.equal(D.maalData({ pts: [[0, 0], [6000, 100], [3000, 3000]] }).l, 6000); assert.equal(D.maalData({ pts: [[0, 0], [6000, 2500], [7000, 1000]] }).l, 2500, "ved siden af måles lodret"); assert.equal(D.maalData({ pts: [[0, 0], [0, 2500], [-500, 9000]] }).l, 2500);
  m = D.noterPaa(m, "f:south", (q) => D.tilfoej(q, { k: "note", pts: [[1000, 1000], [2000, 3500]], tekst: "Ny <tegl>" }).m); m = D.noterPaa(m, "f:south", (q) => D.tilfoej(q, { k: "maal", pts: [[0, 0], [6400, 0], [3000, -700]] }).m); m = D.noterPaa(m, "s:A", (q) => D.tilfoej(q, { k: "note", pts: [[500, 500]], tekst: "Isolering" }).m);
  const s = facadeProSVG(m, "south"); assert.match(s, /Ny &lt;tegl&gt;/); assert.match(s, />6400</); assert.ok(s.trim().endsWith("</svg>") && s.length > foer); assert.doesNotMatch(facadeProSVG(m, "north"), /tegl/);
  assert.match(detailSectionSVG(m, { title: "Snit A-A" }), /Isolering/); assert.doesNotMatch(detailSectionSVG(m, { title: "Snit B-B" }), /Isolering/); assert.equal(snitArk({ title: "Snit A-A", detail: 2 }), "s:d2");
  const d = facadeDXF(m, "south"), n = +d.match(/LAYER\s+70\s+(\d+)/)[1]; assert.match(d, /\n6400\n/); assert.equal((d.match(/0\nLAYER\n2\n/g) || []).length, n); assert.ok(!/NaN|undefined/.test(d + s));
  const q = { detalje: m.noter["f:south"] }; assert.equal(D.naerDel(q, [2100, 3520], 50), q.detalje[0].id); assert.equal(D.naerDel(q, [3000, -720], 50), q.detalje[1].id); assert.equal(D.naerDel(q, [9000, 9000], 50), "");
  let t = D.noterPaa(m, "s:A", () => ({ detalje: [] })); assert.ok(!t.noter["s:A"]); t = D.noterPaa(t, "f:south", () => ({ detalje: [] })); assert.equal(t.noter, undefined);
});
test("noter på en facade og et snit kommer med i tegningssættet", async () => {
  const { drawingSet } = await import("../tegningssaet.js"); let m = D.noterPaa(hus(), "f:south", (q) => D.tilfoej(q, { k: "note", pts: [[1000, 1000], [2000, 3500]], tekst: "Facadepuds" }).m); m = D.noterPaa(m, "s:B", (q) => D.tilfoej(q, { k: "note", pts: [[500, 500]], tekst: "Radonspærre" }).m);
  const alt = drawingSet(m, { images: false }).ark.map((a) => a.svg || a.body).join(""); assert.match(alt, /Facadepuds/); assert.match(alt, /Radonspærre/);
});
