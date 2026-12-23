import test from "node:test";
import assert from "node:assert/strict";
import { traceToModel } from "../plan-trace.js";
import { HUS } from "./plantrace.test.js";
import { applyOp, applyOps, namedRooms, findRoom, describeModel, parseOps, sideOf } from "../cad-ops.js";
import { validateModel } from "../cad.js";
import { detectRooms } from "../cad-plan.js";

const hus = () => traceToModel(HUS, { aspect: 1300 / 1390 });
const areaOf = (m, navn) => findRoom(namedRooms(m), navn).area;
const count = (m, t) => m.walls.reduce((n, w) => n + (w.openings || []).filter((o) => (t === "door") === (o.type === "door")).length, 0);

test("rum med samme navn får numre, og sider forstås på flere måder", () => {
  const n = namedRooms(hus()).map((r) => r.navn);
  for (const k of ["Værelse 1", "Værelse 2", "Værelse 3", "Spisestue 1", "Spisestue 2", "Bad", "Køkken"]) assert.ok(n.includes(k), k + " i " + n.join(","));
  assert.equal(sideOf("østvæggen"), "e"); assert.equal(sideOf("Højre"), "e"); assert.equal(sideOf("nord"), "n"); assert.equal(sideOf("skrå"), null);
});
test("flyt en væg: rummet bliver større, naboen mindre, og huset hænger stadig sammen", () => {
  const m = hus(), a0 = areaOf(m, "Bad"), n0 = detectRooms(m).length, r = applyOp(m, { op: "flyt_vaeg", rum: "Bad", side: "øst", mm: 500 });
  assert.ok(!r.fejl, r.fejl); assert.match(r.tekst, /Bad: væggen mod øst er flyttet 50 cm ud/);
  assert.ok(areaOf(r.m, "Bad") > a0 + 1.2, "bad større"); assert.equal(detectRooms(r.m).length, n0, "ingen rum forsvandt"); assert.ok(validateModel(r.m).ok);
  assert.equal(areaOf(m, "Bad"), a0, "den oprindelige model er urørt");
});
test("ydervæg kan flyttes ud, og et rum kan ikke klemmes helt sammen", () => {
  const m = hus(), r = applyOp(m, { op: "flyt_vaeg", rum: "Stue", side: "nord", mm: 1000 }); assert.ok(!r.fejl, r.fejl); assert.ok(areaOf(r.m, "Stue") > areaOf(m, "Stue") + 2.5);
  assert.match(applyOp(m, { op: "flyt_vaeg", rum: "Wc", side: "øst", mm: -5000 }).fejl, /under 80 cm/);
});
test("døre og vinduer: sæt i, sæt mellem to rum, og fjern igen", () => {
  let m = hus(); const w0 = count(m, "win"), d0 = count(m, "door");
  let r = applyOp(m, { op: "vindue", rum: "Stue", side: "øst", bredde: 1500 }); assert.ok(!r.fejl, r.fejl); m = r.m; assert.equal(count(m, "win"), w0 + 1);
  r = applyOp(m, { op: "fjern_aabning", rum: "Stue", side: "øst", type: "vindue" }); assert.ok(!r.fejl, r.fejl); assert.equal(count(r.m, "win"), w0);
  r = applyOp(m, { op: "doer", mellem: ["Værelse 2", "Værelse 3"] }); assert.ok(!r.fejl, r.fejl); assert.equal(count(r.m, "door"), d0 + 1);
  assert.match(applyOp(m, { op: "vindue", rum: "Gang", side: "nord" }).fejl, /ikke plads|ydervæg/);
});
test("fjern væggen mellem to rum: de bliver ét rum", () => {
  const m = hus(), n0 = detectRooms(m).length, r = applyOp(m, { op: "fjern_vaeg", mellem: ["Køkken", "Spisestue 2"] });
  assert.ok(!r.fejl, r.fejl); assert.equal(detectRooms(r.m).length, n0 - 1); assert.match(applyOp(m, { op: "fjern_vaeg", mellem: ["Bad", "Bryggers"] }).fejl, /ingen indervæg/);
});
test("omdøb, møbler, tag og etager – og ukendte rum forklares med de rigtige navne", () => {
  let m = hus(), r = applyOp(m, { op: "omdoeb", rum: "Værelse 2", til: "Kontor" }); assert.ok(!r.fejl, r.fejl); assert.ok(namedRooms(r.m).some((x) => x.navn === "Kontor"));
  r = applyOp(m, { op: "moebel", rum: "Stue", type: "sofa" }); assert.ok(!r.fejl, r.fejl); assert.equal(r.m.items.length, 1);
  r = applyOp(r.m, { op: "fjern_moebel", rum: "Stue" }); assert.equal(r.m.items.length, 0);
  r = applyOp(m, { op: "tag", type: "valmtag", haeldning: 35 }); assert.equal(r.m.roof.type, "hip"); assert.equal(r.m.roof.pitch, 35);
  assert.equal(applyOp(m, { op: "etager", antal: 2 }).m.floors, 2);
  assert.match(applyOp(m, { op: "omdoeb", rum: "Vinkælder", til: "x" }).fejl, /kan ikke finde rummet .*Bad/);
});
test("flere ændringer i ét svar; det der ikke kan lade sig gøre, forklares, resten udføres", () => {
  const { ops, svar } = parseOps('Her: {"aendringer":[{"op":"flyt_vaeg","rum":"Bad","side":"øst","mm":300},{"op":"omdoeb","rum":"Loft","til":"x"},{"skrot":1}],"svar":"Gjort."}');
  assert.equal(ops.length, 2); assert.equal(svar, "Gjort.");
  const out = applyOps(hus(), ops); assert.equal(out.gjort.length, 1); assert.equal(out.fejl.length, 1); assert.ok(out.changed);
  assert.deepEqual(parseOps("vrøvl").ops, []);
});
test("beskrivelsen til AI'en er kort og nævner rum, mål og naboer", () => {
  const d = describeModel(hus()); assert.ok(d.length < 2600, "kort: " + d.length); assert.match(d, /- Bad: \d,\d × \d,\d m/); assert.match(d, /øst: Værelse/);
});

test("billedhjælp tåler, at genkendelsen mislykkes (før gik chatten ned med 'id.kategori')", async () => {
  const IH = await import("../image-help.js");
  assert.deepEqual(IH.riskOf(null, "hvad er det"), []); assert.ok(IH.riskOf(null, "skift stikkontakten").includes("el")); assert.equal(IH.isPlanImage(null), false); assert.equal(IH.helpQuery(null, "fix"), "");
});
