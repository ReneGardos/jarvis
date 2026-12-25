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
