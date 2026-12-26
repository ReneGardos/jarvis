// Tegningerne til byggeansøgningen: det samme hus skal give de samme højder på alle tegninger, og kontrollen skal fange det, en kommune ville afvise.
import test from "node:test";
import assert from "node:assert/strict";
import { bounds, facade, section, stacked, wallGeom } from "../cad.js";
import { detailSectionSVG } from "../cad-build.js";
import { vaegEnder } from "../cad-plan.js";
import { addExtension, houseFromDossier, removeExtension } from "../ejendom.js";
import { husFraTekst } from "../arkitekt-ord.js";
import { applyOps } from "../cad-ops.js";
import { facadeAabninger, facadeProjekt, tegningsTjek } from "../projekttegning.js";
import { arealer, hoejdeTjek, myndighedsTjek, nytOgGammelt, redningsmaal, rumTjek, skelVedFacade } from "../myndighed.js";
import { bedsteSnit, vaelgSnit } from "../snitvalg.js";
import { drawingSet, setPdf } from "../tegningssaet.js";
import { situationsplanSVG } from "../situationsplan.js";

const X = 500000, Y = 6200000, RING = [[0, 0], [16, 0], [16, 8], [8, 8], [8, 15], [0, 15]];
const vinkel = () => houseFromDossier({ adresse: { adresse: "Testvej 1", x: X + 5, y: Y + 5 }, bygninger: [{ bolig_m2: 184, bebygget_m2: 184, etager: 1, opfoert: 1975, anvendelse_kode: "120" }], matrikel: { grundareal: 1080, omrids: [[-6, -8], [24, -8], [24, 28], [-6, 28]].map(([a, b]) => [X + a, Y + b]) }, omrids_manuelt: RING.map(([a, b]) => [X + a, Y + b]), fodaftryk: null, salg: {} }).model;
const hus = () => husFraTekst("Tegn et hus på 120 m² med tre værelser og et bad").m;
const grund = (m, v = 6000, h = 6000) => { const b = bounds(m); return { ...m, site: { ...(m.site || {}), grundPts: [[b.minX - v, b.minY - 9000], [b.maxX + h, b.minY - 9000], [b.maxX + h, b.maxY + 9000], [b.minX - v, b.maxY + 9000]] } }; };
const kote = (svg, navn) => +new RegExp(`>([+−±])([\\d,]+) ${navn}<`).exec(svg)[2].replace(",", ".") * 1000;

test("vinkelhus: facade, snit og højdekontrol er enige om kippen", () => {
  const m = vinkel(), tops = ["south", "east", "north", "west"].map((s) => Math.round(facade(stacked(m), s).top)); assert.equal(new Set(tops).size, 1, tops.join());
  const [A, B] = vaelgSnit(m), a = detailSectionSVG(m, { axis: A.axis, frac: A.frac }), b = detailSectionSVG(m, { axis: B.axis, frac: B.frac });
  assert.ok(Math.abs(kote(a, "Kip") - tops[0]) < 5, `snit ${kote(a, "Kip")} mod facade ${tops[0]}`); assert.ok(kote(b, "Tag i snittet") <= tops[0] + 5, "snittet på langs kan ikke være højere end kippen"); assert.equal(Math.round(hoejdeTjek(m).maks), tops[0] + 150);
});
test("snittet går aldrig langs en væg, og brugerens egne snit gælder", () => {
  for (const m of [hus(), vinkel(), applyOps(hus(), [{ op: "etager", antal: 2 }]).m]) for (const s of vaelgSnit(m)) { const b = bounds(m), v = s.axis === "x" ? b.minX + b.w * s.frac : b.minY + b.d * s.frac; for (const w of m.walls) if (Math.abs(s.axis === "x" ? w.x1 - w.x2 : w.y1 - w.y2) < 5) assert.ok(Math.abs((s.axis === "x" ? w.x1 : w.y1) - v) > (w.thickness || 100) / 2 + 150, "snit i en væg"); }
  const egne = [{ axis: "x", frac: 0.2 }, { axis: "y", frac: 0.7 }]; assert.deepEqual(vaelgSnit({ ...hus(), sections: egne }), egne);
  const til = addExtension(hus(), { side: "S", width: 6000, depth: 4000 }).model, q = bedsteSnit(til, "x"), b = bounds(til), v = b.minX + b.w * q.frac; assert.ok(v > til.annex.x0 && v < til.annex.x1, "snittet går gennem tilbygningen");
});
test("ydermål er hele tal, og vinduer i samme væg går ikke ind over hinanden", () => {
  const m = vinkel(), b = bounds(m), t = m.walls[0].thickness; assert.equal(b.w + t, 16000); assert.equal(b.d + t, 15000);
  const h = hus(), hb = bounds(h), ht = h.walls[0].thickness; assert.ok(Math.abs((hb.w + ht) / 10 - Math.round((hb.w + ht) / 10)) < 0.01, String(hb.w + ht));
  for (const w of m.walls) { const O = [...(w.openings || [])].sort((p, q) => p.pos - q.pos); for (let i = 1; i < O.length; i++) assert.ok(O[i].pos - O[i].width / 2 >= O[i - 1].pos + O[i - 1].width / 2, "overlap"); }
});
test("indervægge stopper ved ydervæggens inderside", () => {
  const m = hus(); let n = 0; for (const w of m.walls.filter((q) => q.type === "int")) { const g = wallGeom(w), [a, b] = vaegEnder(m, w, g); assert.ok(b > a); if (Math.min(Math.abs(w.x1), Math.abs(w.x2)) < 1 && Math.abs(w.y1 - w.y2) < 1) { n++; assert.ok(Math.abs((Math.abs(w.x1) < 1 ? a : g.len - b) - m.walls[0].thickness / 2) < 1); } } assert.ok(n > 0);
});
test("skråt højdegrænseplan: hvert punkt på taget måles mod nærmeste skel", () => {
  const m = hus(), fri = hoejdeTjek(grund(m)), taet = hoejdeTjek(grund(m, 800)); assert.ok(fri.margin > 0); assert.ok(taet.margin < 0 && taet.punkt.d < 1500, JSON.stringify(taet));
  assert.ok(Math.abs(taet.punkt.graense - 1.4 * taet.punkt.d) < 1); assert.equal(myndighedsTjek(grund(m, 800)).find((q) => q.id === "skraa").level, "bad"); assert.equal(hoejdeTjek(m).margin, null);
  const s = skelVedFacade(grund(m, 3000, 7000), "south"), n = skelVedFacade(grund(m, 3000, 7000), "north"), t = m.walls[0].thickness / 2; assert.ok(Math.abs(s.venstre - (3000 - t)) < 2 && Math.abs(s.hoejre - (7000 - t)) < 2); assert.equal(n.venstre, s.hoejre);
  assert.match(facadeProjekt(grund(m, 800), "south"), /overskredet/); assert.match(facadeProjekt(grund(m), "south"), /er overholdt/);
});
test("redningsåbning: 0,5 × 0,6 m, tilsammen 1,5 m, højst 1,2 m over gulv", () => {
  const m = hus(); assert.equal(redningsmaal(m, { width: 600, height: 600, sill: 900 }).ok, false); assert.equal(redningsmaal(m, { width: 1200, height: 1200, sill: 900 }).ok, true); assert.equal(redningsmaal(m, { width: 1200, height: 1200, sill: 1300 }).ok, false);
  assert.ok(rumTjek(m).rum.filter((r) => r.kind === "vaer").every((r) => r.redning)); const uden = { ...m, walls: m.walls.map((w) => ({ ...w, openings: (w.openings || []).map((o) => (o.type === "window" ? { ...o, height: 500 } : o)) })) };
  const q = myndighedsTjek(uden).find((x) => x.id === "redning"); assert.equal(q.level, "bad"); assert.match(q.text, /Værelse/); assert.ok(tegningsTjek(uden).some((x) => x.navn === "Redningsåbninger" && x.status === "mangler"));
});
test("tilbygning: nyt og eksisterende skilles ad, arealer før og efter, og facaden viser kun det, man kan se", () => {
  const m0 = hus(), m = grund(addExtension(m0, { side: "S", width: 6000, depth: 4000 }).model); assert.deepEqual(nytOgGammelt(m), { ny: true, eksisterende: true, blandet: true }); assert.equal(nytOgGammelt(m0).eksisterende, false);
  const A = arealer(m); assert.ok(A.foer > 110 && A.nyt > 20 && Math.abs(A.foer + A.nyt - A.efter) < 0.2, JSON.stringify(A));
  const V = rumTjek(m).rum; assert.ok(V.filter((x) => /Værelse/.test(x.navn)).every((x) => !x.udgang), "åbningen til tilbygningen er ikke en udgang"); assert.ok(V.find((x) => x.navn === "Tilbygning").redning);
  const f = facadeProjekt(m, "south"); assert.match(f, />NYT</); assert.match(f, />EKSISTERENDE</); assert.ok(!facadeAabninger(m, "south").some((o) => o.dor), "gennembrydningen inde i huset kan ikke ses udefra"); assert.match(situationsplanSVG(m), /Ny tilbygning/); assert.match(situationsplanSVG(grund(m0)), /Ny bygning/);
  const t = m0.walls[0].thickness / 2, syd = m.walls.find((w) => w.type === "ext" && w.phase !== "ny" && Math.abs(w.y1) < 1 && Math.abs(w.y2) < 1), g = wallGeom(syd); for (const o of syd.openings.filter((q) => q.type === "window")) { const x = syd.x1 + g.ux * o.pos; assert.ok(x + o.width / 2 <= m.annex.x0 - t || x - o.width / 2 >= m.annex.x1 + t, "vindue bag tilbygningens væg"); }
  assert.deepEqual(removeExtension(m).walls.map((w) => (w.openings || []).length), m0.walls.map((w) => (w.openings || []).length), "vinduerne kommer igen, når tilbygningen fjernes");
});
test("ansøgningssættet: højder, tagplan og redning er med, i A3, og alle ark bliver til PDF", async () => {
  for (const m of [vinkel(), grund(hus()), grund(addExtension(hus(), { side: "S", width: 6000, depth: 4000 }).model), grund(applyOps(hus(), [{ op: "etager", antal: 2 }]).m), grund(applyOps(hus(), [{ op: "tag", type: "fladt" }]).m)]) {
    const S = drawingSet(m, { images: false, kun: "ansoegning" }), nr = S.ark.map((a) => a.nr); for (const k of ["B-01", "A-01", "A-02", "A-10", "A-19", "A-20", "A-30", "A-31", "A-40", "A-50"]) assert.ok(nr.includes(k), `${k} mangler: ${nr} · ${S.mangler}`); assert.equal(new Set(nr).size, nr.length);
    for (const a of S.ark) { assert.doesNotMatch(a.svg, /NaN|undefined|Infinity/, a.nr); assert.deepEqual([a.w, a.h], [420, 297]); assert.match(a.svg, /MYNDIGHEDSTEGNING/); }
  }
  const r = await setPdf(vinkel(), { kun: "ansoegning" }); assert.equal(Buffer.from(r.pdf.slice(0, 4)).toString("latin1"), "%PDF"); assert.ok(section(vinkel()).top > 4000);
});
