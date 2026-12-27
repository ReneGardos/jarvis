import test from "node:test";
import assert from "node:assert/strict";
import { traceToModel } from "../plan-trace.js";
import { HUS } from "./plantrace.test.js";
import * as F from "../finishes.js";
import { applyOps, editWithAI, looksLikeEdit } from "../cad-ops.js";
import { CATALOG, itemBox } from "../cad-items.js";
import { validateModel } from "../cad.js";
import { FAM } from "../familier.js";
import { kasser } from "../omraade.js";

const hus = () => traceToModel(HUS, { aspect: 1300 / 1390 });
const noAI = async () => { throw new Error("AI må ikke kaldes"); };

test("standard: dansk design giver lys eg i stuen og klinker + fliser i badet", () => {
  const m = hus(), stue = F.finishOf(m, "Stue"), bad = F.finishOf(m, "Bad");
  assert.equal(F.stilOf(m), "dansk"); assert.equal(stue.G.art, "planke"); assert.equal(bad.G.art, "klinke"); assert.equal(bad.V.art, "flise");
});

test("ord uden AI: klinker i badet, sildeben i stuen, grønne vægge", async () => {
  let m = hus();
  let r = await editWithAI(noAI, m, "læg sildeben i stuen"); assert.ok(r.changed, r.tekst); m = r.m;
  assert.equal(F.finishOf(m, "Stue").gulv, "sildeben"); assert.notEqual(F.finishOf(m, "Spisestue 1").gulv, "sildeben");
  r = await editWithAI(noAI, m, "sorte klinker i badeværelset"); assert.ok(r.changed, r.tekst); m = r.m;
  assert.equal(F.finishOf(m, "Bad").gulv, "klinke_sort");
  r = await editWithAI(noAI, m, "mal værelse 1 grøn"); assert.ok(r.changed, r.tekst); m = r.m;
  assert.equal(F.finishOf(m, "Værelse 1").vaeg, "groen"); assert.equal(F.finishOf(m, "Værelse 1").gulv, F.finishOf(hus(), "Værelse 1").gulv);
  r = await editWithAI(noAI, m, "trægulv i hele huset"); assert.ok(r.changed, r.tekst);
  assert.equal(F.finishOf(r.m, "Køkken").gulv, "eg"); assert.equal(F.finishOf(r.m, "Bad").gulv, "klinke_sort", "vådrum får ikke trægulv ved 'hele huset'");
  assert.ok(looksLikeEdit("læg klinker i badet", m)); assert.ok(looksLikeEdit("indret huset i dansk design", m));
});

test("indret i dansk design: møbler i rigtige mål, intet oven i hinanden eller uden for rummet", async () => {
  const r = await editWithAI(noAI, hus(), "indret hele huset i dansk design"); assert.ok(r.changed, r.tekst);
  const m = r.m, rooms = F.roomsOf(m); assert.ok(validateModel(m).ok !== false);
  assert.ok(m.items.length > 15, "huset er møbleret: " + m.items.length);
  for (const t of m.items) { const c = CATALOG[t.type]; assert.ok(c, t.type); if (t.fam) { const f = FAM[t.fam].maal; assert.ok(t.w >= f.w[0] && t.w <= f.w[1] && t.d >= f.d[0] && t.d <= f.d[1], t.navn); } else if (t.type !== "taeppe" && t.type !== "bruser") { assert.equal(t.w, c.w); assert.equal(t.d, c.d); } }
  const solid = m.items.filter((t) => !/taeppe|pendel/.test(t.type) && t.fam !== "gardin");
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) { assert.ok(!kasser(solid[i]).some((a) => kasser(solid[j]).some((b) => a.x0 < b.x1 - 45 && a.x1 > b.x0 + 45 && a.y0 < b.y1 - 45 && a.y1 > b.y0 + 45)), `${solid[i].type} står oven i ${solid[j].type}`); }
  assert.ok(m.items.some((t) => t.type === "pendel") && m.items.some((t) => /taeppe|gulvlampe|plante/.test(t.type)) && m.items.some((t) => t.fam === "gardin"), "det ekstra er med");
  assert.ok(rooms.length >= 8);
});

test("fri plads: et spisebord tæt på væggen bliver meldt som trangt, med mål", () => {
  let m = hus(); m.items = [];
  const r = F.roomsOf(m).find((x) => x.name === "Spisestue 1"), B = r.bbox;
  m.items.push({ id: "a", type: "spisebord", x: B.x0 + 900 + 450, y: (B.y0 + B.y1) / 2, w: 1800, d: 900, rot: 90 });   // 45 cm fra vestvæggen
  const cl = F.clearances(m), w = cl.find((c) => c.rum === "Spisestue 1" && c.side === "w");
  assert.ok(w, "vestsiden er målt"); assert.ok(Math.abs(w.mm - 900) < 120, "målt " + w.mm); 
  m.items[0].x = B.x0 + 450 + 450; const w2 = F.clearances(m).find((c) => c.rum === "Spisestue 1" && c.side === "w");
  assert.equal(w2.status, "trang"); assert.ok(Math.abs(w2.mm - 450) < 120);
  assert.match(F.roomFit(m)["Spisestue 1"].tekst, /Trangt: \d+ cm/);
  assert.match(F.clearanceSVG(F.clearances(m)), /\d+ cm/);
});

test("vægflader: huller til døre og vinduer skæres fra, og mængderne regnes", () => {
  const m = hus(), bad = F.roomsOf(m).find((x) => x.name === "Bad"), sk = F.wallSkins(m, bad), H = m.wallHeight || 2600;
  const omkreds = 2 * ((bad.bbox.x1 - bad.bbox.x0) + (bad.bbox.y1 - bad.bbox.y0)) / 1000, fuld = omkreds * H / 1000, a = F.skinArea(sk);
  assert.ok(a > fuld * 0.6 && a < fuld, `vægareal ${a.toFixed(1)} af ${fuld.toFixed(1)}`);
  const list = F.materialList(m), kl = list.find((x) => x.slags === "gulv" && x.art === "klinke"), fl = list.find((x) => x.slags === "vaeg" && x.art === "flise");
  assert.ok(kl.stk > 0 && kl.koeb > kl.m2 && kl.rum.includes("Bad")); assert.ok(fl.stk > 100);
  const gulv = list.filter((x) => x.slags === "gulv").reduce((s, x) => s + x.m2, 0); assert.ok(gulv > 100 && gulv < 190, "gulv i alt " + gulv);
});

test("plantegning: gulvmønstre i rigtigt mål, og enkle flader når man er zoomet langt ud", () => {
  const m = F.setFinish(hus(), ["Stue"], { gulv: "sildeben" }), rooms = F.roomsOf(m);
  const near = F.floorsSVG(m, rooms, { px: 8 }), far = F.floorsSVG(m, rooms, { px: 120 });
  assert.match(near.defs, /patternTransform="rotate\(45\)"/); assert.match(near.defs, /width="600" height="600"/);
  assert.ok(far.defs.length < near.defs.length / 3); assert.ok((near.rects.match(/<rect/g) || []).length >= rooms.length);
});

test("stil og omdøbning: egne valg følger rummet, og stilen skifter resten", () => {
  let m = F.setFinish(hus(), ["Bad"], { gulv: "tern" });
  m = applyOps(m, [{ op: "omdoeb", rum: "Bad", til: "Badeværelse" }, { op: "stil", stil: "moerk" }]).m;
  assert.equal(F.finishOf(m, "Badeværelse").gulv, "tern"); assert.equal(F.finishOf(m, "Stue").gulv, "eg_roeget");
  const fejl = applyOps(m, [{ op: "gulv", rum: "Stue", materiale: "guld" }]); assert.equal(fejl.changed, false); assert.match(fejl.fejl[0], /kender jeg ikke/);
});
