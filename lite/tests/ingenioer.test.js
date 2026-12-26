// Bygningsingeniøren: formlerne er tjekket mod håndregnede facit, og svarene er ærlige om, hvad de ikke dækker.
import { test } from "node:test";
import assert from "node:assert/strict";
import { husFraTekst } from "../arkitekt-ord.js";
import { applyOps } from "../cad-ops.js";
import { demoHouse } from "../cad.js";
import { beregn, bjaelke, gitterkraefter, loes, planBaerende, sneform, spaend, vaelgBjaelke, valgAf, vindtryk } from "../ingenioer.js";
import { truss } from "../konstruktion.js";
import { drawingSet } from "../tegningssaet.js";

const near = (a, b, p = 0.01) => assert.ok(Math.abs(a - b) <= Math.abs(b) * p + 1e-9, `${a} ≠ ${b}`), TEKST = ["Tegn et hus på 180 m² i to etager med fire værelser", "Tegn et nordisk hus på 170 m² i to etager med fire værelser", "Tegn et moderne hus på 170 m² med tre værelser og garage", "Tegn et hus på 120 m² med tre værelser"], HUSE = TEKST.map((t) => husFraTekst(t).m), D = (r, id) => r.dele.find((d) => d.id === id);

test("bjælke: moment, spænding, forskydning og nedbøjning som i hånden", () => {
  // 45 × 195 C24, L = 4 m, g = 0,3 og q = 0,9 kN/m: p = 1,65; M = 3,30 kNm; W = 285.188 mm³ → 11,57 N/mm²; fm,d = 0,8·24/1,35 = 14,22
  const r = bjaelke({ L: 4, g: 0.3, q: 0.9, b: 45, h: 195 }); near(r.p, 1.65); near(r.M, 3.3); near(r.sm, 11.57); near(r.fm, 14.22); near(r.uM, 0.814); near(r.V, 3.3);
  near(r.wq, (5 * 0.9 * 4000 ** 4) / (384 * 11000 * ((45 * 195 ** 3) / 12))); near(r.wq, 9.81, 0.01); assert.ok(r.util >= r.uN && r.uN > 0.9);
  assert.ok(bjaelke({ L: 4, g: 0.3, q: 0.9, b: 45, h: 145 }).util > 1); const v = vaelgBjaelke({ L: 4, g: 0.3, q: 0.9 }); assert.equal(v.h, 195); assert.ok(v.util <= 1); near(bjaelke({ L: 3, g: 2, q: 0.1, b: 45, h: 195 }).p, 2.4, 0.001);   // kun egenlast bestemmer: 1,2·g
});
test("vind og sne: kendte tal", () => {
  const w = vindtryk(24, "II", 8); near(w.vm, 0.19 * Math.log(160) * 24); near(w.qp, 0.801, 0.01); assert.ok(vindtryk(24, "III", 8).qp < w.qp && vindtryk(27, "II", 8).qp > w.qp); assert.equal(vindtryk(24, "III", 2).qp, vindtryk(24, "III", 5).qp);
  assert.deepEqual([0, 10, 25, 45, 60].map((a) => sneform(a)).map((s) => [+s.mu.toFixed(2), +s.fyg.toFixed(2)]), [[0.8, 0.8], [0.8, 1], [0.8, 1.2], [0.4, 0.6], [0, 0]]);
});
test("gitterspær: ligevægt i alle knuder og samme reaktion som i hånden", () => {
  const T = truss({ type: "gable", spaend: 8000, haeldning: 30 }, { udhaeng: 400 }), r = gitterkraefter(T.knuder, 400, 2, 2, 0.5); near(r.RA, (2 * 8.8 + 0.5 * 8) / 2); near(r.RA, r.RB); const K = ["A", "B", "C", "D", "E", "F", "T"];
  for (const k of K) { let x = 0, y = 0; for (const s of r.staenger) if (s.p === k || s.q === k) { const o = s.p === k ? s.q : s.p, d = [T.knuder[o][0] - T.knuder[k][0], T.knuder[o][1] - T.knuder[k][1]], l = Math.hypot(...d); x += (s.N * d[0]) / l; y += (s.N * d[1]) / l; } assert.ok(Math.abs(x) < 1e-6, `vandret i ${k}`); if (k === "C" || k === "D") near(y, (0.5 * 8) / 3, 0.001); }
  const fod = r.staenger.find((s) => s.p === "C" && s.q === "D"); near(fod.N, ((r.RA - 2 * 0.4) * 4 - (2 * 4 * 4) / 2 - ((0.5 * 8) / 3) * (8 / 6) - 0 + 2 * 0.4 * 0 - ((0.5 * 8) / 6) * 4) / (4 * Math.tan(Math.PI / 6)), 0.02); assert.ok(r.staenger.filter((s) => s.art === "hoved").every((s) => s.N < 0) && r.staenger.filter((s) => s.art === "fod").every((s) => s.N > 0));
  assert.deepEqual(loes([[2, 0], [0, 4]], [2, 8]), [1, 2]); assert.equal(loes([[1, 1], [1, 1]], [1, 2]), null);
});
test("spænd: korteste retning, og en indervæg på midten halverer spændet", () => {
  const r = { x0: 0, x1: 10000, y0: 0, y1: 8000 }, w = { x1: 0, y1: 4000, x2: 10000, y2: 4000, type: "int", thickness: 108, openings: [] }; assert.deepEqual([spaend([], r).dir, spaend([], r).L], ["y", 8000]); assert.equal(spaend([w], r).L, 4000); assert.equal(spaend([{ ...w, x2: 3000 }], r).L, 8000, "en kort væg bærer ikke");
});
test("alle huse: hele rapporten kan regnes, uden huller, og bærende vægge hænger sammen med spændet", () => {
  for (const [i, m] of [...HUSE, demoHouse()].entries()) {
    const f = JSON.stringify(m), r = beregn(m), s = JSON.stringify(r); assert.equal(JSON.stringify(m), f, "tegningen ændres ikke"); assert.ok(!/NaN|undefined|Infinity/.test(s.replace(/"util":null/g, "")), TEKST[i]); for (const id of ["last", "tag", "vaeg", "overligger", "fund", "stab", "varme", "effekt"]) assert.ok(D(r, id)?.svar, `${TEKST[i]}: ${id}`); assert.match(r.forbehold, /ikke en statisk dokumentation/);
    assert.doesNotMatch(s, /er sikkert at|garanter|må gerne bygges/i); if (m.floors > 1) { assert.ok(D(r, "daek")); assert.equal(r.vaegge.some((w) => w.baerer && w.hvad === "etagedækket"), r.daek.L < Math.min(r.daek.rect.x1 - r.daek.rect.x0, r.daek.rect.y1 - r.daek.rect.y0) - 100); }
    for (const w of r.vaegge.filter((w) => w.baerer)) assert.ok(w.aabninger.length && w.aabninger.every((a) => a.bjaelke && a.tryk > 0)); const p = planBaerende(m, r); assert.ok(!/NaN|undefined/.test(p)); assert.match(p, /Bærer ikke efter beregningen/);
  }
});
test("loft til kip: hviler kipbjælken på en indervæg, står væggen som bærende", () => {
  for (const t of ["Tegn et nordisk hus på 150 m² med tre værelser og garage", "Tegn et nordisk hus på 170 m² i to etager med fire værelser"]) { const m = husFraTekst(t).m, r = beregn(m), k = D(r, "kip"); assert.ok(k, t); const paa = /Hviler på (\d+)/.exec(JSON.stringify(k.linjer)); assert.equal(r.vaegge.filter((w) => /kipbjælken/.test(w.hvad)).length, paa ? +paa[1] : 0, t);
    // Punktlasten fra kipbjælken deles ligeligt mellem åbningens to ender
    const V = +/"([\d,]+) kN"\](?:,|\]).*$/.exec(JSON.stringify(k.linjer.at(-1)) + ",")[1].replace(",", "."); for (const w of r.vaegge.filter((w) => w.hvad === "kipbjælken")) for (const a of w.aabninger) assert.ok(a.tryk > V * 0.98 && a.tryk < V + 3, `${a.tryk} mod ${V}`); }
});
test("dine valg slår igennem: blød bund, vestkysten og villakvarter", () => {
  const m = HUSE[0], a = beregn(m), bl = beregn({ ...m, ing: { jord: "bloed" } }), ve = beregn({ ...m, ing: { vb: "27" } }), vi = beregn({ ...m, ing: { terraen: "III" } }); assert.equal(D(bl, "fund").status, "for"); assert.match(D(bl, "fund").svar, /pæle/); assert.ok(D(ve, "stab").util > D(a, "stab").util * 1.2 && D(vi, "stab").util < D(a, "stab").util); assert.ok(ve.loefter > a.loefter); assert.deepEqual(valgAf({ ing: { vb: "99" } }), { vb: "24", terraen: "II", jord: "ukendt" });
  assert.throws(() => beregn({ walls: [] }), /ingen tegning/);
});
test("større last og længere spænd giver aldrig en mindre bjælke", () => {
  let f = 0; for (const L of [2, 3, 4, 5, 6]) { const r = vaelgBjaelke({ L, g: 0.5, q: 1.5 }); const W = r.n * r.b * r.h * r.h; assert.ok(W >= f, `${L} m`); f = W; } assert.equal(vaelgBjaelke({ L: 14, g: 20, q: 40 }), null, "for stort: intet gæt");
});
test("tegningssættet får ark K-30 og K-31, og energien følger BR18 § 264", () => {
  const S = drawingSet(HUSE[0]), a = S.ark.find((x) => x.nr === "K-30"); assert.match(a.svg, /Ingeniør|overslag/); assert.match(a.svg, /ikke en statisk dokumentation/); assert.ok(S.ark.some((x) => x.nr === "K-31")); const e = beregn(HUSE[3]).energi; near(e.krav, 12 + 6 / e.E + 300 / e.A); near(e.ramme, 30 + 1000 / e.A); assert.ok(e.kW > 1.5 && e.kW < 8);
  const to = applyOps(HUSE[3], [{ op: "etager", antal: 2 }]).m; assert.ok(D(beregn(to), "daek"), "ny etage regnes med");
});
test("huse med skrå vægge: alle tal er rigtige tal, taget har en højde, og forbeholdet står der", async () => {
  const { karnap, skaerHjoerne } = await import("../skraa-ord.js"), P = [[0, 0], [9000, 0], [14000, 5000], [9800, 9200], [6000, 5400], [0, 5400]], fri = { units: "mm", wallHeight: 2500, labels: [], roof: { type: "gable", pitch: 30, overhang: 400 }, walls: P.map((p, i) => ({ x1: p[0], y1: p[1], x2: P[(i + 1) % 6][0], y2: P[(i + 1) % 6][1], thickness: 300, type: "ext", openings: [] })) }, kasse = { ...fri, walls: [[0, 0, 9000, 0], [9000, 0, 9000, 6000], [9000, 6000, 0, 6000], [0, 6000, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] })) };
  for (const m of [fri, { ...fri, roof: { type: "flat" } }, karnap(kasse, 0).m, skaerHjoerne(kasse, [9000, 6000], 2000).m]) { const r = beregn(m); assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(r))); assert.ok(!r.dele.some((d) => d.linjer.some((l) => /–$| – (?:m|kN)/.test(String(l[2])))), "tomme tal"); assert.ok(Number.isFinite(r.loefter)); assert.ok(r.dele.every((d) => d.util == null || Number.isFinite(d.util))); assert.match(r.antagelser[0], /skrå ydervægge/); }
  assert.ok(!/skrå ydervægge/.test(beregn(kasse).antagelser.join()));
});
