import { test } from "node:test";
import assert from "node:assert/strict";
import { detalje, detaljeDXF, detaljer, skraver, vaegdata, ydervaegge } from "../detaljer.js";
import { br18Ark, br18Ret, br18Status, br18Tjek, friBredde } from "../br18-tjek.js";
import { detaljeArk, siderArk, siderDXF } from "../alle-sider.js";
import { CONSTRUCTIONS } from "../cad-build.js";
import { TYPER } from "../vaegtyper.js";
import { husFraTekst } from "../arkitekt-ord.js";
import { objektFraTekst } from "../objekt.js";
import { applyOps } from "../cad-ops.js";
const hus = (t = "Tegn et hus på 140 m² med tre værelser og et bad") => husFraTekst(t).m, find = (T, navn) => T.find((q) => q.navn === navn);

test("detaljer: huset får dem, der passer til det", () => {
  const ids = detaljer(hus()).map((d) => d.id); assert.deepEqual(ids, ["sokkel", "yderdoer", "tagfod", "kip", "vinduebund", "vinduetop", "vindueside", "hjoerne", "indervaeg", "vaadrum"]);
  const to = applyOps(hus(), [{ op: "etager", antal: 2 }]).m; assert.ok(detaljer(to).some((d) => d.id === "etagedaek")); const flad = { ...hus(), roof: { type: "flat", overhang: 300 } }; flad.build = { ...flad.build, roof: "fladt" }; assert.ok(!detaljer(flad).some((d) => d.id === "kip")); assert.match(detalje(flad, "tagfod").svg, /Sternkapsel/);
  assert.deepEqual(detaljer(objektFraTekst("tegn et badeværelse på 2 x 3 m")?.m || { walls: [] }), []);
});
test("detaljer: alle kombinationer af væg, tag og gulv kan tegnes, og husets egne lag står på dem", () => {
  for (const ext of Object.keys(CONSTRUCTIONS.ext)) for (const roof of Object.keys(CONSTRUCTIONS.roof)) for (const floor of Object.keys(CONSTRUCTIONS.floor)) { const m = hus(); m.build = { ...m.build, ext, roof, floor }; if (roof === "fladt") m.roof = { type: "flat", overhang: 300 }; for (const d of detaljer(m)) { assert.doesNotMatch(d.svg, /NaN|undefined|Infinity/, `${ext}/${roof}/${floor}/${d.id}`); assert.ok(d.noter.length >= 3, d.id); } }
  const m = hus(), V = vaegdata(m, ydervaegge(m)[0]), s = detalje(m, "sokkel").noter.join("|"); for (const l of V.lag.filter((q) => q.d >= 5)) assert.ok(s.includes(l.navn.replace(/ \(.*/, "")), l.navn);
});
test("detaljer: alle vægtyper fra biblioteket kan bruges", () => { for (const t of Array.isArray(TYPER) ? TYPER : Object.entries(TYPER).map(([id, q]) => ({ id, ...q }))) { const m = hus(); for (const w of m.walls) if (w.type !== "int") w.vt = t.id; for (const id of ["sokkel", "tagfod", "vinduebund", "vinduetop", "vindueside", "hjoerne", "etagedaek"]) assert.doesNotMatch(detalje(m, id).svg, /NaN|undefined|Infinity/, `${t.id}/${id}`); } });
test("skravering holder sig inden for fladen", () => { for (const q of skraver([[0, 0], [100, 0], [100, 40], [0, 40]], 45, 7)) for (const [x, y] of q) assert.ok(x > -0.01 && x < 100.01 && y > -0.01 && y < 40.01); });
test("ark: forside, kontrol og detaljer er med, og plan og snit peger på de rigtige ark", () => {
  const m = hus(), { ark, nej } = siderArk(m), N = ark.map((a) => a.nr); assert.deepEqual(nej, []); assert.equal(N[0], "A-00"); assert.equal(new Set(N).size, N.length); assert.ok(N.includes("B-01"));
  for (const a of ark) assert.ok(ark[0].svg.includes(`>${a.nr}<`), `${a.nr} står på tegningslisten`); const D = detaljeArk(m); for (const d of D) { assert.ok(N.includes(d.nr)); assert.equal(d.ark.skala, 5, d.nr); }
  const nr = (id) => D.find((d) => d.ids.includes(id)).nr, plan = ark.find((a) => a.nr === "A-10").svg, snit = ark.find((a) => a.nr === "A-30").svg; for (const id of ["yderdoer", "vinduebund", "hjoerne", "vaadrum", "indervaeg"]) assert.ok(plan.includes(`>${nr(id)}<`), id); for (const id of ["sokkel", "tagfod"]) assert.ok(snit.includes(`>${nr(id)}<`), id);
  assert.ok(!siderArk(m, { valgt: ["plan0"] }).ark[0].svg.includes(">D-2"), "én tegning alene peger ikke på ark, der ikke er med");
});
test("BR18: huse, Jarvis selv tegner, overholder det, der kan måles", () => { for (const t of ["Tegn et hus på 80 m² med to værelser", "Tegn et hus på 100 m² med to værelser", "Tegn et hus på 140 m² med tre værelser og et bad", "Tegn et hus på 180 m² med fire værelser og to bade"]) assert.deepEqual(br18Tjek(hus(t)).filter((q) => q.status === "nej").map((q) => `${t}: ${q.navn} ${q.tekst}`), []); });
test("BR18: smalle døre, smal gang og for lidt lys bliver fundet og rettet", () => {
  const m = hus(); for (const w of m.walls) for (const o of w.openings || []) { if (o.type === "door" && w.type === "int" && !o.open) o.width = 750; if (o.type === "window" && o.width > 700) o.width = 700; }
  const T = br18Tjek(m); assert.equal(find(T, "Indvendige døre").status, "nej"); assert.ok(T.some((q) => q.par === "§ 379" && q.status === "nej")); const r = br18Ret(m), E = br18Tjek(r.m); assert.equal(find(E, "Indvendige døre").status, "ok"); assert.ok(br18Status(E).nej < br18Status(T).nej); assert.ok(r.rettet.length >= 2); assert.equal(m.walls.flatMap((w) => w.openings || []).filter((o) => o.width === 750).length > 0, true, "den gamle tegning er urørt");
  for (const w of r.m.walls) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), O = [...(w.openings || [])].sort((a, b) => a.pos - b.pos); O.forEach((o, i) => { assert.ok(o.pos - o.width / 2 >= 0 && o.pos + o.width / 2 <= L); if (i) assert.ok(o.pos - o.width / 2 >= O[i - 1].pos + O[i - 1].width / 2); }); }
  assert.equal(friBredde({ type: "int" }, { width: 900 }), 790); assert.equal(friBredde({ type: "ext" }, { width: 900 }), 740);
});
test("BR18: det, en tegning ikke kan afgøre, bliver ikke kaldt i orden", () => { const T = br18Tjek(hus()); for (const n of ["Energiramme", "Tæthed", "Radon", "Statik", "Røgalarmer", "Niveaufri adgang", "Kuldebroer"]) assert.equal(find(T, n).status, "tjek", n); assert.match(find(T, "Energiramme").krav, /37,1|37,2/); const m = hus(); m.build = { ...m.build, ext: "skurvaeg" }; assert.equal(find(br18Tjek(m), "Ydervæg").status, "nej"); assert.ok(br18Ark(m).length >= 1); });
test("DXF: detaljerne er med på egne lag, og laglisten passer", () => { const t = siderDXF(hus()), n = +/LAYER\n70\n(\d+)/.exec(t)[1]; assert.equal((t.slice(0, t.indexOf("ENTITIES")).match(/\n0\nLAYER\n2\n/g) || []).length, n); assert.match(t, /\n8\nDETALJE\n/); assert.doesNotMatch(t, /NaN|undefined/); assert.match(detaljeDXF(detalje(hus(), "kip"), 0, 0), /LINE/); });
