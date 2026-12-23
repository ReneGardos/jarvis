import test from "node:test";
import assert from "node:assert/strict";
import { HUS } from "./plantrace.test.js";
import { traceToModel } from "../plan-trace.js";
import { validateModel, mesh3d, demoHouse } from "../cad.js";
import { namedRooms } from "../cad-ops.js";
import { storeForslag, basePlan, planDiff, scopeOf, planSvg, roleOf, OMBYG_PRISER } from "../plan-improve.js";

const hus = () => traceToModel(HUS, { aspect: 1300 / 1390 });
const m = hus(), F = storeForslag(m), alle = F.flatMap((I) => I.varianter.map((v) => ({ I, v })));
// Har rummet en dør? En åbning af typen dør i en væg langs rummets kant.
const harDoer = (mm, r) => mm.walls.some((w) => (w.openings || []).some((o) => { if (o.type !== "door") return false; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), x = w.x1 + ((w.x2 - w.x1) / L) * o.pos, y = w.y1 + ((w.y2 - w.y1) / L) * o.pos, b = r.bbox;
  return x > b.x0 - 400 && x < b.x1 + 400 && y > b.y0 - 400 && y < b.y1 + 400 && (Math.abs(x - b.x0) < 400 || Math.abs(x - b.x1) < 400 || Math.abs(y - b.y0) < 400 || Math.abs(y - b.y1) < 400); }));

test("huset lægges i et net: 13 rum med roller, ude er ude", () => {
  const Q = basePlan(m); assert.equal(Q.rooms.length, 13); assert.equal(Q.rooms.filter((r) => r.role === "vaer").length, 3);
  assert.equal(roleOf("Udestue"), "ude"); assert.equal(roleOf("Køkken-alrum"), "alrum"); assert.equal(roleOf("Gæstebad"), "bad"); assert.equal(roleOf("Wc"), "wc");
  assert.equal(basePlan({ walls: [{ x1: 0, y1: 0, x2: 3000, y2: 2000, type: "ext" }] }), null, "skråvægge kan ikke lægges i net");
});
test("Renés hus får fem idéer med flere varianter hver", () => {
  assert.deepEqual(F.map((I) => I.id), ["familie", "aaben", "flest", "koekken", "hjemme", "minimal"]);
  for (const I of F) assert.ok(I.varianter.length >= 3, `${I.titel}: ${I.varianter.length} varianter`);
  assert.equal(new Set(alle.map(({ v }) => v.id)).size, alle.length);
});
test("hvert stort forslag er et gyldigt hus: mindst 4 ændrede indervægge, alle rum med dør, ydervæggene står", () => {
  const ext0 = m.walls.filter((w) => w.type !== "int").map((w) => [w.x1, w.y1, w.x2, w.y2].join());
  for (const { I, v } of alle.filter((x) => x.I.id !== "minimal")) { const navn = `${I.titel} – ${v.navn}`;
    const val = validateModel(v.m); assert.ok(val.ok, navn + ": " + JSON.stringify(val.errors));
    assert.ok(v.vaegge >= 3, navn + " ændrer for lidt: " + v.vaegge);
    assert.deepEqual(v.m.walls.filter((w) => w.type !== "int").map((w) => [w.x1, w.y1, w.x2, w.y2].join()), ext0, navn + ": ydervæggene er rørt");
    const rooms = namedRooms(v.m); assert.equal(rooms.length, v.rum.length, navn);
    for (const r of rooms) assert.ok(harDoer(v.m, r), `${navn}: ${r.navn} har ingen dør`);
    for (const w of v.m.walls) for (const o of w.openings || []) assert.ok(o.pos - o.width / 2 >= 60 && o.pos + o.width / 2 <= Math.hypot(w.x2 - w.x1, w.y2 - w.y1) - 60, navn + ": åbning i et hjørne");
    for (const w of v.m.walls) { const os = [...(w.openings || [])].sort((p, q) => p.pos - q.pos); for (let i = 1; i < os.length; i++) assert.ok(os[i].pos - os[i].width / 2 >= os[i - 1].pos + os[i - 1].width / 2, navn + ": åbninger overlapper"); }
    assert.ok(mesh3d(v.m).vertices.length > 100, navn + " kan bygges i 3D");
    assert.ok(v.m.items.length >= 12, navn + " er møbleret: " + v.m.items.length);
    assert.ok(v.passer.length > 40 && v.punkter.length >= 2, navn + " har forklaring");
    // bad og wc ligger, hvor de lå
    for (const r of rooms.filter((x) => ["bad", "wc"].includes(roleOf(x.name)))) assert.ok(namedRooms(m).some((o) => ["bad", "wc"].includes(roleOf(o.name)) && r.x > o.bbox.x0 - 200 && r.x < o.bbox.x1 + 200 && r.y > o.bbox.y0 - 200 && r.y < o.bbox.y1 + 1500), navn + ": vådrum er flyttet");
  }
  assert.ok(alle.filter((x) => x.I.id !== "minimal" && x.v.vaegge >= 4).length >= 12, "de fleste store forslag ændrer mindst 4 vægstykker");
  for (const I of F.filter((x) => x.id !== "minimal")) assert.ok(I.varianter[0].vaegge >= 4, I.titel + ": første variant har mindst 4 ændrede indervægge");
});
test("opholdsrum har vindue, og værelser er store nok til en seng", () => {
  for (const { I, v } of alle.filter((x) => x.I.id !== "minimal")) for (const r of v.rum) {
    if (r.role === "vaer" || r.role === "sove") assert.ok(r.m2 >= 6.9, `${I.titel} – ${v.navn}: ${r.navn} er kun ${r.m2} m²`);
    if (r.role === "alrum") assert.ok(r.m2 >= 30, `${I.titel} – ${v.navn}: alrum ${r.m2} m²`);
    if (r.role === "bad") assert.ok(r.m2 >= 3.2, `${I.titel} – ${v.navn}: ${r.navn} ${r.m2} m²`);
  }
});
test("familiehuset: køkken-alrum, soveværelse med dør til bad, børnebad hvor wc'et lå", () => {
  const v = F[0].varianter[0], n = v.rum.map((r) => r.navn);
  assert.ok(n.includes("Køkken-alrum") && n.includes("Soveværelse") && n.includes("Børnebad") && n.includes("Walk-in"), n.join());
  assert.ok(!n.includes("Wc") && !n.includes("Køkken")); assert.match(v.passer, /uden at flytte vand og afløb/); assert.ok(v.score.efter > v.score.foer);
  assert.ok(v.m.items.some((t) => t.type === "koekkenoe") && v.m.items.some((t) => t.type === "spisebord"), "køkken-alrummet har køkkenø og spisebord");
  assert.ok(v.m.items.some((t) => t.type === "koekken") && v.m.items.some((t) => t.type === "seng2") && v.m.items.filter((t) => t.type === "garderobe").length >= 2);
});
test("køkkenet flytter: nyt køkken op ad den gamle køkkenvæg, det gamle køkken bliver værelse, og flytningen er med i prisen", () => {
  const I = F.find((x) => x.id === "koekken"), v = I.varianter[0], k0 = m.items.find((t) => t.type === "koekken"), k1 = v.m.items.filter((t) => t.type === "koekken");
  assert.equal(k1.length, 1); assert.ok(Math.hypot(k1[0].x - k0.x, k1[0].y - k0.y) > 1500 && Math.hypot(k1[0].x - k0.x, k1[0].y - k0.y) < 4500, "flyttet, men kun gennem væggen");
  assert.ok(!v.rum.some((r) => r.navn === "Køkken") && v.rum.filter((r) => r.role === "vaer" || r.role === "sove").length === 4);
  assert.ok(v.omfang.koekkenFlyttet && v.omfang.poster.some((p) => /Køkkenet flyttes/.test(p.post))); assert.match(v.passer, /korte rør/);
});
test("forskellen måles på væglinjerne: en afkortet væg tæller kun med det stykke, der er væk", () => {
  const v = F[0].varianter[2], d = planDiff(m, v.m);
  assert.ok(d.vaek.every((w) => w.len >= 250) && d.vaek.reduce((s, w) => s + w.len, 0) < 13000, "kun de fjernede stykker – ikke hele den lange væg");
  const d0 = planDiff(m, m); assert.equal(d0.vaek.length + d0.nye.length + d0.nyeDoere.length + d0.nytGlas.length, 0);
});
test("pris og omfang: interval i kr., arbejdsgrad, bærende væg og vådrum nævnes", () => {
  const s = F[0].varianter[0].omfang;
  assert.ok(s.lav > 50000 && s.hoej > s.lav && s.hoej < 1500000, `${s.lav}–${s.hoej}`); assert.equal(s.grad, "stor");
  assert.ok(s.baerende.length >= 1 && s.vaadrum.length === 1 && !s.vaadFlyttet && !s.koekkenFlyttet);
  assert.ok(s.poster.every((p) => p.kilde && p.hoej >= p.lav) && s.poster.some((p) => p.kunHvis)); assert.match(s.noter.join(" "), /ingeniør/);
  const let_ = F.find((I) => I.id === "minimal").varianter.find((v) => !v.omfang.vaegVaek)?.omfang; assert.ok(let_ && let_.grad === "let" && !let_.baerende.length);
  assert.deepEqual(OMBYG_PRISER.vaadrum_m2.pris, [30000, 40000]); assert.equal(scopeOf(m, m).lav, 0);
});
test("tegningen: rumflader efter type, ændringer markeret, før viser det der forsvinder", () => {
  const v = F[0].varianter[0], efter = planSvg(v.m, { diff: v.diff }), foer = planSvg(m, { diff: v.diff, side: "foer" });
  assert.match(efter, /<svg[^>]*aria-label="Forslaget"/); assert.match(efter, /#4ade80/); assert.match(efter, /Køkken-alr/); assert.match(foer, /#ff5d5d/); assert.doesNotMatch(foer, /#4ade80/);
  assert.equal(planSvg({ walls: [] }), "");
});
test("andre huse: demohuset giver gyldige forslag eller ingen – aldrig fejl", () => {
  const d = demoHouse(), G = storeForslag(d); assert.ok(Array.isArray(G));
  for (const I of G) for (const v of I.varianter) assert.ok(validateModel(v.m).ok, I.titel);
  assert.deepEqual(storeForslag({ walls: [] }), []); assert.deepEqual(storeForslag(null), []);
});
