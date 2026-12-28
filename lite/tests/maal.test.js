import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../maal.js";
import { namedRooms } from "../cad-ops.js";
import { validateModel } from "../cad.js";
import { boardIntent, emptyBoard, newPanel, wantsBoard } from "../bord.js";
import { wish } from "../say.js";

test("mål, som de siges", () => {
  const L = (t, o) => M.parseMaal(t, o).list;
  assert.deepEqual(L("80 gange 30 gange 200"), [800, 300, 2000]); assert.deepEqual(L("120 x 60 cm"), [1200, 600]); assert.deepEqual(L("fire gange fem meter", { hus: true }), [4000, 5000]); assert.deepEqual(L("2 meter gange 90 centimeter"), [2000, 900]); assert.deepEqual(L("to en halv gange tre meter", { hus: true }), [2500, 3000]); assert.deepEqual(L("4,5 × 3,2 m", { hus: true }), [4500, 3200]);
  const x = M.parseMaal("1,2 meter bred og 2,1 meter høj"); assert.deepEqual([x.w, x.h], [1200, 2100]); assert.equal(M.parseMaal("dybden skal være 40").d, 400); assert.equal(M.parseMaal("et hus på hundrede tyve kvadratmeter", { hus: true }).m2 > 0, true); assert.equal(M.parseMaal("120 kvadratmeter").m2, 120);
});
test("milimeter til meter omregning", () => {
  assert.equal(M.mmTilMeter(1500), 1.5);
  assert.equal(M.mmTilMeter("2500"), 2.5);
  assert.equal(M.mmTilMeter(0), 0);
  assert.equal(M.mmTilMeter("ugyldig"), 0);
});
test("hvornår er det rigtige mål – og hvornår en almindelig tegning?", () => {
  for (const [t, k] of [["tegn et hus på 120 kvadratmeter med tre værelser", "hus"], ["design et hus", "hus"], ["tegn et rum på 4 gange 5 meter", "skal"], ["byg en carport på 6 gange 4 meter", "skal"], ["tegn en reol på 80 gange 30 gange 200", "ting"], ["lav et skrivebord", "ting"], ["byg et hundehus på 100 x 70 x 80 cm", "ting"],
    ["tegn et hus", ""], ["tegn en raket", ""], ["tegn en stol", ""], ["lav en graf med a 1 og b 2", ""], ["lav en flyer", ""], ["lav en plantegning for Skovvej 4", ""], ["lav en faktura på 500 kr", ""], ["lav et billede af et hus på 100 m2", ""]]) assert.equal(M.maalKind(t), k, t);
  assert.ok(wantsBoard(wish("Jeg vil gerne have, at du tegner et hus på 120 m2"))); assert.ok(wantsBoard("tegn en reol på 80 gange 200")); assert.ok(!wantsBoard("tegn et hus"));
});
test("tingene får præcis de mål, der blev sagt", () => {
  for (const k of Object.keys(M.TING)) for (const f of [0.8, 1, 1.3]) { const T = M.TING[k].std, q = { ...M.tingFromWords("en " + k), w: Math.round(T[0] * f), d: Math.round(T[1] * f), h: Math.round(T[2] * f) }, parts = M.tingParts(q), b = M.tingBox(parts); assert.ok(Math.abs(b.size[0] - q.w) <= 56 && Math.abs(b.size[2] - q.h) <= 1 && Math.abs(b.size[1] - q.d) <= 60, `${k} ${b.size}`); assert.ok(parts.every((p) => p.size.every((v) => v > 0) && p.at[2] >= 0), k); }
  const s = M.tingFromWords("en reol på 80 gange 30 gange 200 i eg med fem hylder"); assert.deepEqual([s.w, s.d, s.h, s.hylder, s.materiale], [800, 300, 2000, 5, "eg"]); assert.deepEqual(M.tingBox(M.tingParts(s)).size, [800, 300, 2000]);
  assert.match(M.tingSVG(s), /B 800 × D 300 × H 2000 mm/); assert.ok(M.cutList(M.tingParts(s)).includes("2 stk. side: 2000 × 300 × 18 mm"));
});
test("ret tingen med ord", () => {
  const s = M.tingFromWords("en reol på 80 gange 30 gange 200"), e = (t) => M.editTing(s, t)?.spec;
  assert.equal(e("gør den 90 cm bred").w, 900); assert.equal(e("20 cm højere").h, 2200); assert.equal(e("5 centimeter dybere").d, 350); assert.equal(e("en hylde mere").hylder, s.hylder + 1); assert.equal(e("gør den hvid").materiale, "hvid"); assert.equal(e("den skal være 1,8 meter høj").h, 1800); assert.equal(M.editTing(s, "hvad koster den"), null);
  const f = M.parseTing('{"navn":"Hundehus","parts":[{"type":"box","n":"væg","size":[1000,20,600],"at":[0,0,50]},{"type":"cylinder","n":"stolpe","r":30,"h":700,"at":[0,300,50]}]}'); assert.equal(f.h, 700); assert.equal(M.editTing(f, "gør den 2 meter bred").spec.w, 2000); assert.equal(M.tingBox(M.editTing(f, "gør den 2 meter bred").spec.parts).size[0], 2000); assert.equal(M.parseTing("øh"), null);
});
test("huse: arealet og ydermålene passer, og planen er gyldig", () => {
  for (const [t, m2] of [["tegn et hus på 120 kvadratmeter med tre værelser og to bad", 120], ["tegn et sommerhus på 80 m2", 80], ["tegn et hus på 200 m2 med 5 værelser", 200], ["tegn et hus på 60 m2", 60]]) { const h = M.husFromWords(t); assert.ok(h, t); assert.ok(Math.abs(M.husMaal(h.m).m2 - m2) < 0.6, `${t}: ${M.husMaal(h.m).m2}`); assert.equal(validateModel(h.m).errors.length, 0); assert.ok(namedRooms(h.m).length >= 4); }
  const a = M.husMaal(M.husFromWords("tegn et hus på 14 gange 9 meter").m); assert.deepEqual([a.w, a.d], [14000, 9000]); const r = M.husMaal(M.husFromWords("tegn et rum på 4 gange 5 meter").m); assert.deepEqual([r.w, r.d], [4000, 5000]);
  const n = namedRooms(M.husFromWords("tegn et hus på 140 m2 med 4 værelser").m).filter((q) => /værelse/i.test(q.navn)).length; assert.equal(n, 4);
});
test("ret huset med ord, uden AI", () => {
  const m = M.husFromWords("tegn et hus på 120 kvadratmeter med tre værelser og to bad").m, run = (t) => { const o = M.husOps(t, m); assert.ok(o, t); const r = M.runHus(m, o); assert.deepEqual(r.fejl, [], t); return r.m; }, room = (q, n) => namedRooms(q).find((x) => x.navn.startsWith(n));
  const s = room(run("gør stuen 5 meter bred"), "Stue"); assert.ok(Math.abs(s.bbox.x1 - s.bbox.x0 - 5000) < 60, String(s.bbox.x1 - s.bbox.x0)); const k0 = room(m, "Køkken"), k = room(run("gør køkkenet 50 cm bredere"), "Køkken"); assert.ok(Math.abs(k.bbox.x1 - k.bbox.x0 - (k0.bbox.x1 - k0.bbox.x0) - 500) < 60);
  assert.equal(run("fladt tag").roof.type, "flat"); assert.equal(run("to etager").floors, 2); assert.equal(run("loftshøjden skal være 2,7 meter").wallHeight, 2700); run("sæt en dør mellem køkkenet og stuen"); assert.ok(run("sæt en sofa i stuen").items.some((i) => i.type === "sofa")); assert.ok(namedRooms(run("tilføj et værelse")).length > namedRooms(m).length); run("flyt stuens væg mod syd 50 cm ud");
  const c = M.husFromWords("byg et skur på 3 x 2 m").m; assert.equal(M.husMaal(M.runHus(c, M.husOps("gør det 4 meter bredt", c)).m).w, 4000); assert.equal(M.husOps("hvad er klokken", m), null); assert.equal(M.husOps("tegn en raket", m), null);
});
test("på bordet: hus, facade, hologram, tag af, stykliste", () => {
  const h = M.husFromWords(
    "tegn et hus på 100 m2"
  );
  let b = newPanel(emptyBoard(), {
    kind: "hus",
    title: "Hus",
    model: h.m,
  }).board;
  const it = (t) => boardIntent(t, b)?.[0];
  assert.deepEqual(it("vis det som hologram"), {
    op: "holo",
    id: "p1",
  });
  assert.equal(it("vis facaden mod nord").side, "nord");
  assert.equal(it("tag taget af").tag, false);
  assert.equal(it("vis det i 3d").mode, "3d");
  assert.equal(it("gem det som dxf").as, "dxf");
  assert.equal(it("gør den større"), undefined);
  b = newPanel(b, {
    kind: "ting",
    title: "Reol",
    spec: M.tingFromWords("en reol"),
  }).board;
  assert.deepEqual(it("lav en stykliste"), {
    op: "cut",
    id: "p2",
  });
  assert.equal(
    boardIntent("tegn en reol på 80 gange 200", b)[0].kind,
    "ting"
  );
  assert.equal(
    boardIntent("vis mit hus i 3d", emptyBoard())[0].mine,
    true
  );
});
