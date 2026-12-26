// Tagetage: 1,5 m-reglen (BR18 § 455), ståhøjde, og at arealet følger med i ansøgningen. Valmtage skal regnes som valmtage.
import test from "node:test";
import assert from "node:assert/strict";
import { husFraTekst } from "../arkitekt-ord.js";
import { ansoegningsData, ansoegningsTjek } from "../ansoegning.js";
import { detailSectionSVG } from "../cad-build.js";
import { facade, mesh3d } from "../cad.js";
import { houseFromDossier } from "../ejendom.js";
import { applyOps } from "../cad-ops.js";
import { outerBox } from "../cad-plan.js";
import { arealer } from "../myndighed.js";
import { roofHeightAt, roofPlan } from "../roof3d.js";
import { iBrug, saetTagetage, tagetage } from "../tagetage.js";
import { drawingSet, setPdf } from "../tegningssaet.js";

const hus = (type = "gable", pitch = 45, m = husFraTekst("Tegn et hus på 120 m² med tre værelser og et bad").m) => ({ ...m, roof: { ...m.roof, type, pitch } });
const grund = (m) => { const b = outerBox(m); return { ...m, site: { grundPts: [[b.minX - 9000, b.minY - 9000], [b.maxX + 9000, b.minY - 9000], [b.maxX + 9000, b.maxY + 9000], [b.minX - 9000, b.maxY + 9000]] } }; };
const punkt = (m, id) => ansoegningsTjek(m).find((q) => q.id === id);

test("valmtag: højden i hvert hjørne af taget er den samme som i 3D", () => {
  for (const p of [25, 45]) { const m = hus("hip", p), pl = roofPlan(m), M = mesh3d(m); for (const f of M.groups.roof) for (const v of M.faces[f].v) { const [x, y, z] = M.vertices[v], h = roofHeightAt(m, pl, x, y); if (h != null) assert.ok(Math.abs(h - z) < 1, `${x},${y}: ${h} mod ${z}`); } }
});
test("1,5 m-reglen: sadeltag er bredde × længde, valm giver mindre, fladt giver intet", () => {
  const m = hus(), b = outerBox(m), T = tagetage(m), kort = Math.min(b.w, b.d), lang = Math.max(b.w, b.d), F = T.flader.flat(), k = b.w >= b.d ? 1 : 0, bredde = Math.max(...F.map((p) => p[k])) - Math.min(...F.map((p) => p[k]));
  assert.ok(bredde > 2000 && bredde < kort); assert.ok(Math.abs(T.areal - (bredde * lang) / 1e6) < 0.3, `${T.areal}`); assert.ok(T.staa > 0 && T.staa < T.areal);
  assert.ok(Math.abs(T.areal - tagetage(hus("gable", 30)).areal) > 10); assert.ok(tagetage(hus("hip")).areal < T.areal - 5); assert.equal(tagetage(hus("flat")), null); assert.equal(tagetage(hus("gable", 5)), null);
});
test("ansøgningen: tagetagen tæller som etage og areal, og et loft uden brug nævnes", () => {
  const m = grund(hus()), D0 = ansoegningsData(m), n = grund(saetTagetage(hus(), "ny")), D = ansoegningsData(n), T = tagetage(n); assert.equal(D0.etager, 1); assert.equal(D.etager, 2); assert.ok(Math.abs(D.medregnet - D0.medregnet - T.areal) < 0.11); assert.ok(D.pct > D0.pct);
  assert.match(punkt(m, "tagetage").text, /også selv om det ikke bruges/); assert.equal(punkt(n, "tagetage").level, "ok"); assert.equal(punkt(n, "tagetage-rum").level, "warn"); assert.equal(punkt(n, "tagetage-tag").level, "warn"); assert.equal(punkt(grund(saetTagetage(hus("gable", 25), "ny")), "tagetage").level, "bad");
  assert.equal(punkt({ ...n, build: { ...(n.build || {}), roof: "varmtag" } }, "tagetage-tag"), undefined); assert.equal(arealer(n).raekker.at(-1).efter, T.areal);
  const gl = arealer({ ...saetTagetage(hus(), "findes"), meta: { eksisterende: true } }).raekker.at(-1); assert.equal(gl.foer, gl.efter); assert.equal(iBrug(saetTagetage(n, "")), false); assert.equal(iBrug({ ...n, roof: { ...n.roof, type: "flat" } }), false);
});
test("tegninger: eget ark, plan 1,5 m over gulv i snittet, og PDF uden fejl", async () => {
  for (const type of ["gable", "hip"]) { const m = grund(saetTagetage(hus(type), "ny")), A = drawingSet(m, { images: false, kun: "ansoegning" }).ark, a = A.find((q) => q.nr === "A-18"); assert.ok(a, "A-18 mangler"); assert.match(a.svg, /BR18 § 455/); for (const q of A) assert.doesNotMatch(q.svg, /NaN|undefined/, q.nr); assert.match(detailSectionSVG(m, {}), /1,5 m over gulv/); assert.match(detailSectionSVG(m, {}), /Gulv, tagetage/); assert.ok((await setPdf(m, { kun: "ansoegning" })).pdf); }
  assert.ok(!drawingSet(grund(hus()), { images: false, kun: "ansoegning" }).ark.some((q) => q.nr === "A-18")); assert.doesNotMatch(detailSectionSVG(hus(), {}), /1,5 m over gulv/);
});
test("med ord: tagetagen slås til og fra", () => {
  const r = applyOps(hus(), [{ op: "tagetage", brug: "ny" }]).m; assert.equal(r.roof.tagetage, "ny"); assert.equal(applyOps(r, [{ op: "tagetage", brug: "nej" }]).m.roof.tagetage, undefined); const f = applyOps(hus("flat"), [{ op: "tagetage", brug: "ny" }]); assert.ok(!f.m?.roof?.tagetage);
});
test("vinkelhus med valmtag: silhuetten er høj hele vejen langs rygningen", () => {
  const X = 500000, Y = 6200000, R = [[0, 0], [16, 0], [16, 8], [8, 8], [8, 15], [0, 15]].map(([a, b]) => [X + a, Y + b]), m0 = houseFromDossier({ adresse: { adresse: "Testvej 1", x: X + 5, y: Y + 5 }, bygninger: [{ bolig_m2: 184, bebygget_m2: 184, etager: 1, opfoert: 1975, anvendelse_kode: "120" }], matrikel: null, omrids_manuelt: R, fodaftryk: null, salg: {} }).model;
  const f = facade({ ...m0, roof: { ...m0.roof, type: "hip", pitch: 45 } }, "east"), oppe = f.outline.filter((p) => Math.abs(p[1] - f.top) < 5).map((p) => p[0]); assert.ok(Math.max(...oppe) - Math.min(...oppe) > 5000, JSON.stringify(f.outline));
});
