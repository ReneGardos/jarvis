import test from "node:test";
import assert from "node:assert/strict";
import * as O from "../objekt.js";
import * as S from "../skema.js";
import * as V from "../vaegopslag.js";
import { bounds, doorSwing, estimate, mesh3d, validateModel, wallGeom } from "../cad.js";
import { detectRooms } from "../cad-plan.js";
import { itemBox } from "../cad-items.js";
import { roomsOf } from "../finishes.js";
import { projectName } from "../cad-projects.js";

const byg = async (t) => { const r = await O.objektFraTekst(t); assert.ok(r, t); return r; };
test("rum får præcis de indvendige mål, man siger – og intet tag", async () => {
  for (const [t, b, d, navn] of [["tegn et badeværelse på 2,4 x 2,5 m", 2400, 2500, "Badeværelse"], ["kan du tegne et værelse på 3x4 m?", 3000, 4000, "Værelse"], ["lav et køkken 3,2 m bred og 4,1 m lang", 3200, 4100, "Køkken"], ["tegn et gæstetoilet 100 x 160 cm", 1000, 1600, "Toilet"], ["lav et vinrum på 2 gange 3 meter", 2000, 3000, "Vinrum"]]) {
    const { m } = await byg(t), [r] = detectRooms(m); assert.equal(r.name, navn); assert.ok(Math.abs(r.bbox.x1 - r.bbox.x0 - b) <= 2 && Math.abs(r.bbox.y1 - r.bbox.y0 - d) <= 2, `${t}: ${JSON.stringify(r.bbox)}`);
    assert.equal(validateModel(m).ok, true); assert.equal(estimate(m).roofArea, 0); assert.equal(mesh3d(m).groups.roof, undefined); assert.ok(O.erInde(m)); assert.ok(O.skjulteFaner(m).includes("tag"));
  }
  const h = (await byg("badeværelse 2x3 med loftshøjde 2,3 m")).m; assert.equal(h.wallHeight, 2300); assert.equal(detectRooms(h)[0].area, 6);
});
test("skur, garage og carport får udvendige mål og eget tag", async () => {
  for (const [t, b, d, tag] of [["tegn et skur på 3x4 meter", 3000, 4000, "mono"], ["tegn en garage 4 x 7 m med sadeltag", 4000, 7000, "gable"], ["lav en dobbeltcarport", 6500, 6000, "flat"]]) {
    const { m } = await byg(t), q = bounds(m), k = m.walls[0].thickness; assert.ok(Math.abs(q.w + k - b) <= 2 && Math.abs(q.d + k - d) <= 2, t); assert.equal(m.roof.type, tag); assert.ok(validateModel(m).ok); assert.ok(mesh3d(m).groups.roof?.length); assert.equal(O.erInde(m), false); assert.deepEqual(O.skjulteFaner(m), []);
  }
  assert.ok((await byg("tegn en garage")).m.walls.some((w) => w.openings.some((o) => o.style === "garage")));
});
test("alle typer kan bygges, inventaret står inde i rummet og ikke oven i hinanden", async () => {
  for (const [, l] of O.VALG) for (const k of l) { if (k === "hus") continue; const r = await O.objektFraValg(k), m = r.m; assert.ok(validateModel(m).ok, k); const R = detectRooms(m), I = m.items.filter((t) => !/taeppe|pendel/.test(t.type)).map(itemBox); assert.ok(R.length, k);
    if (k !== "lejlighed" && k !== "alrum" && k !== "stue") for (const b of I) assert.ok(b.x0 >= R[0].bbox.x0 - 1 && b.x1 <= R[0].bbox.x1 + 1 && b.y0 >= R[0].bbox.y0 - 1 && b.y1 <= R[0].bbox.y1 + 1, k + " uden for");
    for (let i = 0; i < I.length; i++) for (let j = i + 1; j < I.length; j++) assert.ok(!(I[i].x0 < I[j].x1 - 5 && I[i].x1 > I[j].x0 + 5 && I[i].y0 < I[j].y1 - 5 && I[i].y1 > I[j].y0 + 5), `${k}: to ting oven i hinanden`); }
});
test("lejlighed: areal, antal værelser og intet tag", async () => {
  const r = await byg("tegn en lejlighed på 75 m2 med 2 værelser"), m = r.m; assert.ok(Math.abs(((bounds(m).w + 398) * (bounds(m).d + 398)) / 1e6 - 75) < 2); assert.equal(estimate(m).roofArea, 0); assert.equal(m.meta.objekt.type, "lejlighed"); assert.ok(!O.skjulteFaner(m).includes("forbedr")); assert.match(projectName(m), /^Lejlighed/);
  assert.equal(detectRooms((await byg("lav en 3-værelses lejlighed")).m).filter((q) => /værelse/i.test(q.name)).length, 2);
});
test("det, der ikke er et nyt rum, bliver ikke taget", () => {
  for (const t of ["lav et vindue i badeværelset", "tegn en raket", "lav et badeværelse mere i huset", "tegn huset Skovvej 4, 8800 Viborg", "byg et skur på grunden", "hvad koster et badeværelse?", "flyt døren i værelset", "tegn et hus på 140 m2", "lav et billede af et badeværelse", ""]) assert.equal(O.findObjekt(t), null, t);
});
test("ønsker i sætningen følges: badekar, to vaske, uden vindue, dør mod øst", async () => {
  const a = (await byg("badeværelse 2x3 med badekar og to vaske")).m; assert.ok(a.items.some((t) => t.type === "badekar") && a.items.some((t) => t.type === "vaskeskab") && !a.items.some((t) => t.type === "haandvask"));
  const b = (await byg("tegn et værelse 3x4 uden vindue med dør mod øst")).m, o = b.walls.flatMap((w) => w.openings.map((x) => [w, x])); assert.equal(o.length, 1); assert.ok(o[0][0].x1 === o[0][0].x2 && o[0][0].x1 > 1000);
});
test("skema: ret ét felt, flere på én gang, og afvis det umulige", async () => {
  let m = (await byg("tegn en lejlighed på 75 m2 med 2 værelser")).m; const v = S.raekker(m, "aabninger").filter((r) => r.art === "window"); assert.ok(v.length >= 3 && v.every((r) => r.nr[0] === "V" && r.rum));
  const r = S.retFlere(m, "aabninger", v.map((q) => q.id), "height", 1000); assert.equal(r.ok, v.length, r.fejl.join()); assert.ok(S.raekker(r.m, "aabninger").filter((q) => q.art === "window").every((q) => q.height === 1000)); m = r.m;
  assert.throws(() => S.ret(m, "vaegge", "w0", "thickness", 5), /mellem/); assert.throws(() => S.ret(m, "aabninger", v[0].id, "hs", "1"), /kun døre/); assert.throws(() => S.ret(m, "vaegge", "w0", "nr", 3));
  const L = S.raekker(m, "vaegge")[0].laengde, n = S.ret(m, "vaegge", "w0", "baerende", "ja"); assert.equal(n.walls[0].baerende, "ja"); assert.ok(L > 1000);
  const bad = S.raekker(m, "rum").find((q) => /bad/i.test(q.navn)), n2 = S.ret(m, "rum", bad.id, "navn", "Spa"); assert.ok(S.raekker(n2, "rum").some((q) => q.navn === "Spa")); assert.equal(S.raekker(S.ret(m, "rum", bad.id, "gulv", "tern"), "rum").find((q) => q.id === bad.id).gulv, "tern");
  assert.match(S.csv(m, "aabninger"), /^Mærke;Rum;Type/); assert.equal(S.raekker(S.sletFlere(m, "aabninger", [v[0].id, v[1].id]), "aabninger").length, S.raekker(m, "aabninger").length - 2);
  const h = S.ret(m, "vaegge", "w" + m.walls.findIndex((w) => w.type === "int" && !w.openings.length), "h", 1200); assert.ok(h.walls.some((w) => w.h === 1200)); assert.ok(validateModel(h).ok);
});
test("flere ad gangen: ramme, flyt, kopiér, drej, slet", async () => {
  const m = (await byg("tegn et værelse på 3x4 m")).m, alt = S.iFirkant(m, [-500, -500], [5000, 6000]); assert.equal(alt.size, 4 + m.items.length);
  const f = S.flytValgte(m, alt, 1000, 0).m; assert.equal(bounds(f).minX, bounds(m).minX + 1000); assert.equal(f.labels[0].x, m.labels[0].x + 1000); assert.equal(detectRooms(f)[0].area, 12);
  const k = S.flytValgte(m, alt, 6000, 0, { kopi: true }); assert.equal(k.m.walls.length, 8); assert.equal(detectRooms(k.m).length, 2); assert.equal(k.valgt.size, alt.size);
  const d = S.drejValgte(m, alt); assert.ok(Math.abs(bounds(d).w - bounds(m).d) < 3); assert.equal(S.sletValgte(m, new Set(["i:" + m.items[0].id])).items.length, m.items.length - 1); assert.throws(() => S.flytValgte(m, new Set(), 1, 1));
});
test("dørens slag: hængsel, retning, dobbelt og skyde", () => {
  const w = { x1: 0, y1: 0, x2: 4000, y2: 0 }, g = wallGeom(w), a = [1000, 0], b = [1900, 0], o = { width: 900 }, spids = (x) => doorSwing(x, a, b, g)[0][1];
  assert.deepEqual(spids(o).map(Math.round), [1000, -900]); assert.deepEqual(spids({ ...o, hs: true }).map(Math.round), [1900, -900]); assert.deepEqual(spids({ ...o, vend: true }).map(Math.round), [1000, 900]);
  assert.equal(doorSwing({ ...o, slag: "dobbelt" }, a, b, g).length, 4); const s = doorSwing({ ...o, slag: "skyde" }, a, b, g).flat(); assert.ok(s.every((p) => Math.abs(p[1]) < 200)); assert.ok(doorSwing({ ...o, slag: "fold", hs: true }, a, b, g).length);
});
test("vægopslag: rigtige mål, spejlvendt korrekt, og fliser regnes", async () => {
  const m = (await byg("tegn et badeværelse på 2,4 x 2,8 m")).m, r = roomsOf(m)[0], n = V.opslag(m, r, "n"), e = V.opslag(m, r, "e"), s = V.opslag(m, r, "s"); assert.equal(n.bredde, 2400); assert.equal(e.bredde, 2800); assert.equal(n.hoejde, 2500);
  assert.equal(n.aabninger.filter((q) => q.type === "window").length, 1); const d = s.aabninger.find((q) => q.type === "door"); assert.ok(d.u0 > 1200, "døren sidder mod vest – set indefra mod syd er det til højre");
  assert.ok(V.SIDER.flatMap(([q]) => V.opslag(m, r, q).ting).length >= 3); assert.match(V.opslagSVG(m, r, "n"), />2400</); assert.match(V.fliseTekst(m, r, "n"), /25 rækker/);
  // håndvask og bruser står ikke foran et vindue
  for (const [q] of V.SIDER) { const o = V.opslag(m, r, q); for (const t of o.ting.filter((x) => x.front && /haandvask|vaskeskab|bruser/.test(x.type))) assert.ok(!o.aabninger.some((x) => x.type === "window" && x.u0 < t.u1 && x.u1 > t.u0), t.type); }
});
test("ramme: mod højre kun det, der er helt inde – mod venstre alt, den rører", async () => {
  const m = (await byg("tegn et værelse på 3x4 m tomt")).m; assert.equal(m.items.length, 0); const a = [-500, -500], b = [1500, 1500]; assert.equal(S.iFirkant(m, a, b).size, 0); assert.equal(S.iFirkant(m, b, a).size, 2);
});

test("L-formet rum: hakket skæres i det nævnte hjørne, arealet passer, og tegningen er gyldig", async () => {
  const { detectRooms } = await import("../cad-plan.js"), { validateModel } = await import("../cad.js");
  const r = await (await import("../objekt.js")).objektFraTekst("tegn en L-formet stue på 6 x 5 m med hak på 2 x 2 i nordøst"); assert.ok(r, "forstået"); assert.equal(r.m.walls.filter((w) => w.type !== "int").length, 6); assert.ok(validateModel(r.m).ok, JSON.stringify(validateModel(r.m).errors || ""));
  const rum = detectRooms(r.m); assert.equal(rum.length, 1); assert.ok(Math.abs(rum[0].area - 26) < 0.6, `areal ${rum[0].area}`); assert.match(r.tekst, /L-formet stue.*26/); assert.match(r.antagelser.join(" "), /nordøst/);
  const u = await (await import("../objekt.js")).objektFraTekst("tegn et l-formet kontor 4 x 4 m"); assert.equal(u.m.walls.length, 6); assert.match(u.antagelser.join(" "), /ikke nævnt/); assert.ok(validateModel(u.m).ok);
});
test("carport står på stolper hele vejen rundt, og et skur bagest kan bestilles", async () => {
  const { validateModel } = await import("../cad.js"), c = await (await import("../objekt.js")).objektFraTekst("tegn en carport på 3,5 x 6 m"); assert.ok(validateModel(c.m).ok); for (const w of c.m.walls) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), aaben = w.openings.reduce((s, o) => s + o.width, 0); assert.ok(aaben / L > 0.8, `væg ${L}: ${aaben}`); assert.ok(w.openings.every((o) => o.open && o.height >= c.m.wallHeight - 200)); }
  const s = await (await import("../objekt.js")).objektFraTekst("tegn en carport på 3,5 x 7 m med skur"); assert.ok(validateModel(s.m).ok); assert.equal(s.m.walls.length, 5); assert.equal(s.m.walls[2].openings.length, 0); assert.ok(s.m.labels.some((l) => l.text === "Skur")); assert.match(s.antagelser.join(" "), /Skuret/);
});
