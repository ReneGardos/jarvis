import test from "node:test";
import assert from "node:assert/strict";
import { bredereVinduer, findBedste, karakter, MAAL, punktSVG } from "../find-bedste.js";
import { husFraTekst } from "../arkitekt-ord.js";
import { applyOps } from "../cad-ops.js";
import { validateModel, wallGeom } from "../cad.js";
import { faneFraTekst, modeltjek, noegle } from "../analyse.js";

const hus = (t) => applyOps(husFraTekst(t).m, [{ op: "indret" }]).m, HUSE = ["Tegn et hus på 140 m² med tre værelser", "Tegn et hus på 180 m² i to etager med fire værelser"].map(hus), koer = (m, maa) => { const g = findBedste(m, maa); let r, n = 0; do { r = g.next(); n++; } while (!r.done); return { ...r.value, n }; };

test("bredere vinduer rammer hverken hjørner, vægge eller hinanden, og originalen røres ikke", () => {
  for (const m of HUSE) { const foer = JSON.stringify(m), { m: x, antal } = bredereVinduer(m, 1.5); assert.equal(JSON.stringify(m), foer); assert.ok(antal > 0); assert.deepEqual(validateModel(x).errors, []);
    const E = x.walls.filter((w) => w.type !== "int"); for (const [w, O] of [...E.map((w) => [w, w.openings]), ...Object.values(x.levels || {}).flatMap((l) => (l.ext || []).map((O, i) => [E[i], O]))]) { const L = wallGeom(w).len, s = [...(O || [])].sort((a, b) => a.pos - b.pos); s.forEach((o, i) => { assert.ok(o.pos - o.width / 2 >= 0 && o.pos + o.width / 2 <= L); if (i) assert.ok(o.pos - o.width / 2 >= s[i - 1].pos + s[i - 1].width / 2, "overlap"); }); }
    const slem = (q) => modeltjek(q).filter((f) => f.slem > 1).length; assert.ok(slem(x) <= slem(m) + 1, "ingen vægge i vinduerne"); }
});
test("søgningen finder løsninger, der er bedre på det, man vægter, og tallene passer til huset", () => {
  for (const m of HUSE) { const S = koer(m); assert.ok(S.proevet >= 8 && S.punkter.length === S.proevet); assert.ok(S.n > 4, "den fortæller undervejs, hvor langt den er"); assert.deepEqual(S.bedste.flatMap((q) => q.maal).sort(), Object.keys(MAAL).sort());
    for (const q of S.bedste) { assert.deepEqual(validateModel(q.model).errors, []); assert.deepEqual(noegle(q.model), q.tal, "tallene er regnet på det færdige hus"); assert.equal(q.model.labels.length, m.labels.length, "rummene er de samme"); for (const k of q.maal) assert.ok(karakter(q.tal, S.nu, MAAL[k].v) >= karakter(S.nu, S.nu, MAAL[k].v) - 0.02, k); }
    const F = (k) => S.bedste.find((q) => q.maal.includes(k)).tal; assert.ok(F("klima").klima <= S.nu.klima); assert.ok(F("lys").dagslys >= S.nu.dagslys); assert.ok(F("pris").pris <= S.nu.pris); assert.doesNotMatch(punktSVG(S), /NaN|undefined|Infinity/); }
});
test("det, man låser, bliver ikke ændret", () => {
  const m = HUSE[0], vaegge = (x) => JSON.stringify(x.walls.map((w) => [w.x1, w.y1, w.x2, w.y2, w.thickness])), A = koer(m, { retning: false, vinduer: true, materialer: false }); for (const q of A.bedste) { assert.equal(vaegge(q.model), vaegge(m)); assert.deepEqual(q.model.build, m.build); }
  const B = koer(m, { retning: false, vinduer: false, materialer: true }); for (const q of B.bedste) assert.deepEqual(q.model.walls.map((w) => (w.openings || []).map((o) => o.width)), m.walls.map((w) => (w.openings || []).map((o) => o.width))); assert.ok(B.bedste.every((q) => !q.valg.some((v) => /drejet|vinduer/.test(v)))); assert.equal(faneFraTekst("find den bedste løsning"), "var");
});
