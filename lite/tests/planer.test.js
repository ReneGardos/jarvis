import { test } from "node:test";
import assert from "node:assert/strict";
import { afsaetningsplan, fagplaner, friForDoere, hjoerner, indretningsplan, maalplan } from "../planer.js";
import { husModel, husSomFoer, normalizeProgram, planSVG, programToModel, vendNS } from "../plan.js";
import { fagArk, siderArk, siderDXF, vilHaveSider } from "../alle-sider.js";
import { boks, svgStreger } from "../svg-dxf.js";
import { detectRooms, outerBox } from "../cad-plan.js";
import { plan2d } from "../cad.js";
import { itemBox } from "../cad-items.js";
import { furnish } from "../finishes.js";
import { husFraTekst } from "../arkitekt-ord.js";
import { applyOps } from "../cad-ops.js";
const hus = (t = "Tegn et hus på 140 m² med tre værelser og et bad") => husFraTekst(t).m, TEKST = ["Tegn et hus på 80 m² med to værelser", "Tegn et hus på 140 m² med tre værelser og et bad", "Tegn et hus på 180 m² med fire værelser og to bade", "Tegn et hus på 180 m² i to etager med fire værelser", "Tegn et hus på 160 m² med tre værelser og garage"];
const midte = (m, re) => { const R = detectRooms(m).filter((r) => re.test(r.name)); return R.reduce((s, r) => s + (r.bbox.y0 + r.bbox.y1) / 2, 0) / R.length; };

test("fagplaner: fem slags for hver hustype, uden tomme tal, og de kan være på papiret", () => {
  for (const t of TEKST) { const m = hus(t), P = fagplaner(m); assert.equal(P.length, (m.floors === 2 || m.levels ? 2 : 1) * 4 + 1, t); for (const p of P) assert.doesNotMatch(p.tegn(50), /NaN|undefined|Infinity/, `${t}: ${p.navn}`); const { ud, nej } = fagArk(m); assert.deepEqual(nej, [], t); assert.equal(new Set(ud.map((a) => a.nr)).size, P.length); }
  const { ark } = siderArk(hus()); for (const nr of ["P-10", "P-20", "P-30", "P-40", "P-50"]) { assert.ok(ark.some((a) => a.nr === nr), nr); assert.ok(ark[0].svg.includes(`>${nr}<`), "på tegningslisten"); }
});
test("målplan: hvert rums bredde og dybde står på tegningen", () => { const m = hus(), s = maalplan(m); for (const r of detectRooms(m)) for (const v of [r.bbox.x1 - r.bbox.x0, r.bbox.y1 - r.bbox.y0]) assert.ok([-1, 0, 1].some((d) => s.includes(`>${Math.round(v) + d}<`)), `${r.name} ${v}`); });
test("afsætning: hjørner og diagonaler passer med husets ydermål", () => {
  const m = hus(), b = outerBox(m), H = hjoerner(m); assert.equal(H.length, 4); assert.deepEqual([H[0].X, H[0].Y], [0, 0]); assert.ok(Math.abs(Math.max(...H.map((h) => h.X)) - b.w) <= 1 && Math.abs(Math.max(...H.map((h) => h.Y)) - b.d) <= 1); assert.ok(afsaetningsplan(m).includes((Math.hypot(b.w, b.d) / 1000).toFixed(3).replace(".", ",")) || afsaetningsplan(m).includes((Math.hypot(H[2].X, H[2].Y) / 1000).toFixed(3).replace(".", ",")));
  const v = hjoerner(applyOps(hus(), [{ op: "tilbyg", side: "s", bredde: 5000, dybde: 3000 }]).m); assert.ok(v.length >= 4);
});
test("indretning: intet i forslaget står, hvor en dør svinger, og ingen møbler ligger oven i hinanden", () => {
  for (const t of TEKST) { const m0 = hus(t), m = friForDoere(furnish(m0, {}).m), B = plan2d(m).doors.map((g) => ({ x0: Math.min(...g.map((p) => p[0])), x1: Math.max(...g.map((p) => p[0])), y0: Math.min(...g.map((p) => p[1])), y1: Math.max(...g.map((p) => p[1])) })).filter((d) => d.x1 - d.x0 > 200 && d.y1 - d.y0 > 200); for (const q of m.items) { if (/^(taeppe|pendel|trappe|loftslem)$/.test(q.type)) continue; const b = itemBox(q); assert.ok(!B.some((d) => b.x0 < d.x1 - 25 && b.x1 > d.x0 + 25 && b.y0 < d.y1 - 25 && b.y1 > d.y0 + 25), `${t}: ${q.type}`); } assert.ok(m.items.some((q) => /^seng/.test(q.type)) || m0.levels, t); }
  const egen = { ...hus(), items: [{ id: "a", type: "sofa", x: 9000, y: 2500, w: 2400, d: 900, rot: 0 }] }; assert.doesNotMatch(indretningsplan(egen), /forslag/, "egne møbler vises, som de står");
});
test("nye huse: stue og køkken mod syd, soverum mod nord, og dørene slår ind i rummene", () => {
  for (const t of TEKST.filter((q) => !/etager/.test(q))) { const m = hus(t); assert.ok(midte(m, /stue|alrum/i) < midte(m, /værelse/i), t); }
  const p = normalizeProgram({ rum: ["Entré", "Køkken-alrum", "Stue", "Bad", "Soveværelse", "Værelse"].map((navn) => ({ navn })) }), raa = programToModel(p), ny = husModel(p), to = vendNS(vendNS(raa)); assert.deepEqual(to.walls.map((w) => [w.x1, w.y1, w.x2, w.y2]), raa.walls.map((w) => [w.x1, w.y1, w.x2, w.y2])); assert.equal(planSVG(ny), planSVG(raa), "rumtegningen i chatten er den samme");
  assert.ok(midte(husSomFoer(p, raa), /stue|alrum/i) > midte(husSomFoer(p, raa), /værelse/i), "et ældre hus bliver ikke vendt, når rummene rettes"); assert.ok(midte(husSomFoer(p, ny), /stue|alrum/i) < midte(husSomFoer(p, ny), /værelse/i));
});
test("ord: planerne kan bestilles ved navn", () => { for (const s of ["vis målplanen", "hent loftplan", "lav en gulvplan", "vis afsætningsplan"]) assert.ok(vilHaveSider(s), s); for (const s of ["læg klinker på gulvet i badet", "gør loftet højere"]) assert.ok(!vilHaveSider(s), s); });
test("huse i to etager: stuen mod syd, entréen mod nord, og trappen passer stadig", () => { for (const t of ["Tegn et hus på 180 m² i to etager med fire værelser", "Tegn et hus på 140 m² i to etager med tre værelser"]) { const m = hus(t); assert.ok(midte(m, /stue/i) < midte(m, /entré/i), t); assert.ok(m.levels[1].ext.length === m.walls.filter((w) => w.type !== "int").length); } });
test("DXF: planerne ligger på egne lag med rigtige tekster, og alle lag er anmeldt", () => {
  const t = siderDXF(hus()), hoved = t.slice(0, t.indexOf("ENTITIES")), lag = new Set([...hoved.matchAll(/\n0\nLAYER\n2\n([^\n]+)/g)].map((q) => q[1])); for (const k of ["PLAN-MAAL", "PLAN-INDRETNING", "PLAN-GULV", "PLAN-LOFT", "PLAN-AFSAETNING", "FACADE", "SNIT"]) { assert.ok(lag.has(k), [...lag].join()); assert.ok(t.includes(`\n8\n${k}\n`), k); } assert.ok(lag.has("PLAN-MAAL-TEKST")); assert.doesNotMatch(t, /NaN|undefined|Infinity/); assert.equal((t.match(/\n0\nPOLYLINE\n/g) || []).length, (t.match(/\n0\nSEQEND\n/g) || []).length);
  const l = t.slice(t.indexOf("ENTITIES\n") + 9).split("\n"); for (let i = 0; i + 1 < l.length - 1; i += 2) assert.match(l[i].trim(), /^\d+$/, `linje ${i}: ${l[i]}`);
  const S = svgStreger('<svg><g transform="translate(100 0) rotate(90)"><rect x="0" y="0" width="10" height="20" fill="#fff" stroke="#000"/></g><rect width="5" height="5" fill="#eee"/><text x="3" y="4" font-size="10" text-anchor="middle">Å</text></svg>'); assert.equal(S.length, 2); { const b = boks([S[0]]); assert.deepEqual([b.x0, b.y0, b.x1, b.y1 + 0], [80, -10, 100, 0]); }; assert.equal(S[1].a, "middle");
});
