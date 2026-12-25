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
  const n0 = m.items.length; r = applyOp(m, { op: "moebel", rum: "Udhus", type: "reol" }); assert.ok(!r.fejl, r.fejl); assert.equal(r.m.items.length, n0 + 1);
  const inUdhus = (mm) => { const b = findRoom(namedRooms(mm), "Udhus").bbox; return mm.items.filter((t) => t.x > b.x0 && t.x < b.x1 && t.y > b.y0 && t.y < b.y1).length; };
  r = applyOp(r.m, { op: "fjern_moebel", rum: "Udhus" }); assert.ok(!r.fejl, r.fejl); assert.equal(inUdhus(r.m), 0);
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
  const d = describeModel(hus()); assert.ok(d.length < 4500, "kort: " + d.length); assert.match(d, /\[(dør|vindue) \d+cm/); assert.match(d, /Møbler: /); assert.match(d, /- Bad: \d,\d × \d,\d m/); assert.match(d, /øst: Værelse/);
});

test("billedhjælp tåler, at genkendelsen mislykkes (før gik chatten ned med 'id.kategori')", async () => {
  const IH = await import("../image-help.js");
  assert.deepEqual(IH.riskOf(null, "hvad er det"), []); assert.ok(IH.riskOf(null, "skift stikkontakten").includes("el")); assert.equal(IH.isPlanImage(null), false); assert.equal(IH.helpQuery(null, "fix"), "");
});

test("sæt et rum til en bestemt størrelse", () => {
  const m = hus(), b0 = findRoom(namedRooms(m), "Bad").bbox, r = applyOp(m, { op: "stoerrelse", rum: "Bad", bredde: 3000 });
  assert.ok(!r.fejl, r.fejl); const b = findRoom(namedRooms(r.m), "Bad").bbox; assert.ok(Math.abs(b.x1 - b.x0 - 3000) < 60, "bredde " + (b.x1 - b.x0)); assert.equal(b.y1 - b.y0, b0.y1 - b0.y0);
  assert.match(applyOp(m, { op: "stoerrelse", rum: "Bad" }).fejl, /Hvor stort/);
});
test("flyt og udvid et vindue; rammer det hjørnet, siger Jarvis det", () => {
  let m = hus(), r = applyOp(m, { op: "fjern_aabning", rum: "Stue", side: "øst", alle: true }); if (!r.fejl) m = r.m;
  r = applyOp(m, { op: "vindue", rum: "Stue", side: "øst", bredde: 1000 }); assert.ok(!r.fejl, r.fejl); m = r.m;
  const win = (mm) => { for (const w of mm.walls) for (const o of w.openings) if (o.width === 1000 || o.width === 1400) return o; };
  const p0 = win(m).pos; r = applyOp(m, { op: "flyt_aabning", rum: "Stue", side: "øst", type: "vindue", mm: 300 }); assert.ok(!r.fejl, r.fejl); assert.equal(Math.abs(win(r.m).pos - p0), 300);
  r = applyOp(m, { op: "aabning_bredde", rum: "Stue", side: "øst", type: "vindue", bredde: 1400 }); assert.ok(!r.fejl, r.fejl); assert.equal(win(r.m).width, 1400);
  assert.match(applyOp(m, { op: "flyt_aabning", rum: "Stue", side: "øst", type: "vindue", mm: 5000 }).fejl, /kan ikke flyttes/);
});
test("møbler: ryd, indret, flyt og drej", () => {
  let m = hus(), r = applyOp(m, { op: "ryd_moebler", rum: "Værelse 1" }); assert.ok(!r.fejl, r.fejl); const n1 = r.m.items.length; assert.ok(n1 < m.items.length);
  r = applyOp(r.m, { op: "indret", rum: "Værelse 1" }); assert.ok(!r.fejl, r.fejl); assert.ok(r.m.items.length > n1);
  const bed = (mm) => { const b = findRoom(namedRooms(mm), "Værelse 1").bbox; return mm.items.find((t) => /seng/.test(t.type) && t.x > b.x0 && t.x < b.x1 && t.y > b.y0 && t.y < b.y1); };
  const y0 = bed(r.m).y, rot0 = bed(r.m).rot || 0; let q = applyOp(r.m, { op: "flyt_moebel", rum: "Værelse 1", type: bed(r.m).type, retning: "syd", mm: 300 }); assert.ok(!q.fejl, q.fejl); assert.ok(bed(q.m).y <= y0);
  q = applyOp(r.m, { op: "drej_moebel", rum: "Værelse 1", type: bed(r.m).type }); assert.equal(bed(q.m).rot, (rot0 + 90) % 360);
});

test("gør et rum til udestue: glaspartier i ydervæggene og markeret som tilbygning", () => {
  const m = hus(), r = applyOp(m, { op: "udestue", rum: "Stue" }); assert.ok(!r.fejl, r.fejl);
  const glas = r.m.walls.flatMap((w) => w.openings).filter((o) => o.glasvaeg); assert.ok(glas.length >= 2, "glaspartier: " + glas.length); assert.ok(glas.every((o) => o.height === 1900 && o.sill === 200));
  assert.deepEqual(r.m.meta.tilbygning, ["Stue"]); assert.ok(validateModel(r.m).ok); assert.match(applyOp(m, { op: "udestue", rum: "Gang" }).fejl, /ingen ydervæg/);
});

// Åbent, vinklet rum: stue øverst + spisestue nedenunder uden væg imellem (som på Renés tegning), og et bad ved siden af
const vinkel = () => traceToModel({ rum: [{ navn: "Stue", x0: 500, y0: 100, x1: 800, y1: 400, gruppe: 1, maal: ["4,00m"] }, { navn: "Spisestue", x0: 300, y0: 400, x1: 900, y1: 700, gruppe: 1 }, { navn: "Bad", x0: 100, y0: 400, x1: 300, y1: 700, gruppe: 2 }] }, { furnish: false });
test("del et åbent, vinklet rum ved knækket – så stue og spisestue bliver hvert sit rum", () => {
  const m = vinkel(); assert.equal(detectRooms(m).length, 2); const åben = namedRooms(m).find((r) => r.area * 1e6 < (r.bbox.x1 - r.bbox.x0) * (r.bbox.y1 - r.bbox.y0) * 0.9);
  const r = applyOp(m, { op: "del_rum", rum: åben.navn }); assert.ok(!r.fejl, r.fejl); assert.match(r.tekst, /delt med en væg på 4,\d m med dør/);
  const rooms = detectRooms(r.m); assert.equal(rooms.length, 3); assert.deepEqual(rooms.map((x) => x.name).sort(), ["Bad", "Spisestue", "Stue"]); assert.ok(validateModel(r.m).ok);
  assert.match(applyOp(m, { op: "del_rum", rum: "Bad" }).fejl, /ren firkant/);
});
test("udestue får eget fladt tag, når den dækker en fløj", async () => {
  const { roofPlan } = await import("../roof3d.js"); let m = applyOp(vinkel(), { op: "del_rum", rum: namedRooms(vinkel()).find((r) => r.area * 1e6 < (r.bbox.x1 - r.bbox.x0) * (r.bbox.y1 - r.bbox.y0) * 0.9).navn }).m;
  m = { ...m, roof: { type: "gable", pitch: 25, overhang: 400 } }; const før = roofPlan(m).parts; assert.ok(før.length >= 2 && før.every((p) => p.kind !== "flat"));
  const r = applyOp(m, { op: "udestue", rum: "Stue" }); assert.ok(!r.fejl, r.fejl); assert.equal(r.m.roofParts.length, 1);
  const efter = roofPlan(r.m).parts; assert.equal(efter.filter((p) => p.kind === "flat").length, 1); assert.equal(efter[0].kind, "gable", "hovedhuset beholder sit tag");
});

test("chatten genkender rettelser til tegningen – men ikke almindelige spørgsmål eller nye huse", async () => {
  const { looksLikeEdit, editWithAI } = await import("../cad-ops.js"); const m = hus();
  for (const t of ["flyt badets østvæg 50 cm", "Sæt et vindue i stuen mod syd", "fjern væggen mellem køkken og spisestue", "gør stuen til en udestue", "del stuen", "drej sofaen", "lav huset i to etager", "gør bryggerset større"]) assert.ok(looksLikeEdit(t, m), t);
  for (const t of ["hvad koster et nyt tag?", "hej", "tegn et hus på Danmarksgade 31, 7430 Ikast", "hvordan er vejret", "sæt en alarm kl. 7", "lav en byggesag for adressen"]) assert.ok(!looksLikeEdit(t, m), t);
  assert.ok(!looksLikeEdit("flyt badets østvæg", null)); assert.ok(!looksLikeEdit("flyt badets østvæg", { walls: [] }));
  const ja = await editWithAI(async (msgs) => { assert.match(msgs[0].content, /HUSET LIGE NU:[\s\S]*- Bad:/); return JSON.stringify({ aendringer: [{ op: "flyt_vaeg", rum: "Bad", side: "øst", mm: 500 }], svar: "ok" }); }, m, "flyt badets østvæg 50 cm");
  assert.ok(ja.changed); assert.match(ja.tekst, /✓ Bad: væggen mod øst er flyttet 50 cm ud/); assert.ok(validateModel(ja.m).ok);
  const nej = await editWithAI(async () => JSON.stringify({ aendringer: [], svar: "Hvilket værelse mener du?" }), m, "gør værelset større"); assert.equal(nej.changed, false); assert.equal(nej.tekst, "Hvilket værelse mener du?"); assert.equal(nej.m, m);
});

test("grund og udhuse fra kortet kan drejes, spejlvendes, fjernes og omdøbes med ord", async () => {
  const { looksLikeEdit } = await import("../cad-ops.js"); const m = { ...hus(), site: { adresse: "x", frame: { theta: 0 }, grundPts: [[-5000, -5000], [25000, -5000], [25000, 20000], [-5000, 20000]], udhuse: [{ type: "Skur 1", pts: [[-4000, -4000], [-1000, -4000], [-1000, -1000], [-4000, -1000]] }, { type: "Garage", pts: [[18000, 12000], [24000, 12000], [24000, 18000], [18000, 18000]] }] } };
  const b0 = m.site.udhuse[0].pts[0]; let r = applyOp(m, { op: "spejl_grund", akse: "øst-vest" }); assert.ok(!r.fejl, r.fejl); assert.notEqual(r.m.site.udhuse[0].pts[0][0], b0[0]); assert.equal(r.m.site.udhuse[0].pts[0][1], b0[1]); assert.equal(r.m.site.frame, undefined); assert.deepEqual(r.m.walls, m.walls);
  r = applyOp(m, { op: "drej_grund", grader: 180 }); const back = applyOp(r.m, { op: "drej_grund", grader: 180 }); assert.deepEqual(back.m.site.grundPts, m.site.grundPts, "to halve omgange giver udgangspunktet");
  r = applyOp(m, { op: "fjern_udhus", navn: "skur" }); assert.ok(!r.fejl, r.fejl); assert.deepEqual(r.m.site.udhuse.map((u) => u.type), ["Garage"]);
  r = applyOp(m, { op: "omdoeb_udhus", navn: "Garage", til: "Carport" }); assert.equal(r.m.site.udhuse[1].type, "Carport"); assert.match(applyOp(m, { op: "fjern_udhus", navn: "drivhus" }).fejl, /På grunden står: Skur 1, Garage/);
  assert.match(applyOp(hus(), { op: "spejl_grund" }).fejl, /sæt adressen på først/); assert.match(describeModel(m), /På grunden \(fra kortet\): skel tegnet; bygninger: Skur 1, Garage/);
  for (const t of ["spejlvend grunden", "drej grunden 90 grader", "fjern skur 2", "garagen er en carport, omdøb den"]) assert.ok(looksLikeEdit(t, m), t);
});

test("udskil: et skur, der er tegnet som rum i huset, tages ud og står på grunden", async () => {
  const { houseFromDossier } = await import("../ejendom.js"); const { validateModel } = await import("../cad.js");
  const { detectRooms } = await import("../cad-plan.js"); const { editWithAI: edit, looksLikeEdit: lle, namedRooms: nr } = await import("../cad-ops.js");
  // hus 9 × 11 m med et langt skur mod øst og et lille mod nord – kortet har dem som ét omrids, og husets areal kendes ikke
  const ring = [[0, 0], [9, 0], [9, 5], [19.5, 5], [19.5, 9.7], [9, 9.7], [9, 11], [12.9, 11], [12.9, 13.4], [7, 13.4], [7, 11], [0, 11]].map(([x, y]) => [527000 + x, 6254000 + y]);
  const m0 = houseFromDossier({ adresse: { adresse: "Testvej 1" }, bygninger: [], fodaftryk: { hus: { ring }, udhuse: [] } }).model;
  const rooms = nr(m0), wing = rooms.filter((r) => r.bbox.x0 > 8500).sort((a, b) => b.area - a.area)[0];
  assert.ok(wing, "der er et rum i den østlige fløj: " + rooms.map((r) => r.navn).join(", "));
  const text = `${wing.navn} er et skur`; assert.ok(lle(text, m0));
  const r = await edit(async () => { throw new Error("ingen AI"); }, m0, text); assert.ok(r.changed, r.tekst);
  const m = r.m, ext = m.walls.filter((w) => w.type !== "int"), maxX = Math.max(...ext.flatMap((w) => [w.x1, w.x2])), minX = Math.min(...ext.flatMap((w) => [w.x1, w.x2]));
  assert.ok(maxX - minX < 13500, "huset er smallere nu: " + (maxX - minX)); assert.equal(m.site.udhuse.length, 1); assert.match(m.site.udhuse[0].type, /Udhus|Skur/);
  assert.ok(!nr(m).some((q) => q.navn === wing.navn && q.bbox.x0 > 8500), "rummet er væk fra boligen");
  // huset er stadig lukket: ingen rum er blevet "ude"
  const before = detectRooms(m0).length, after = detectRooms(m).length; assert.equal(after, before - 1, `rum før ${before}, efter ${after}`);
  assert.ok(validateModel(m).ok !== false);
});

test("udskil: ét stort rum, der går fra huset og ud i fløjen – kun fløjen tages ud", async () => {
  const { applyOps: ap, namedRooms: nr } = await import("../cad-ops.js"); const { validateModel } = await import("../cad.js");
  const W = (x1, y1, x2, y2, type = "ext") => ({ x1, y1, x2, y2, type, thickness: type === "ext" ? 300 : 100, openings: [] });
  // hus 9 × 8 m med en fløj 6 × 4 m mod øst; stuen (øst i huset) og fløjen er ét rum
  const m0 = { units: "mm", wallHeight: 2500, roof: { type: "gable", pitch: 25 }, items: [],
    walls: [W(0, 0, 9000, 0), W(9000, 0, 9000, 2000), W(9000, 2000, 15000, 2000), W(15000, 2000, 15000, 6000), W(15000, 6000, 9000, 6000), W(9000, 6000, 9000, 8000), W(9000, 8000, 0, 8000), W(0, 8000, 0, 0), W(4500, 0, 4500, 8000, "int")],
    labels: [{ x: 2000, y: 4000, text: "Køkken" }, { x: 11000, y: 4000, text: "Stue" }] };
  assert.equal(nr(m0).length, 2);
  const o = ap(m0, [{ op: "udskil", rum: "Stue", type: "skur" }]); assert.ok(o.changed, o.fejl.join(" "));
  const rs = nr(o.m), stue = rs.find((r) => r.navn === "Stue");
  assert.ok(stue && stue.bbox.x1 < 9100 && stue.bbox.x0 > 4400, "stuen er der stadig, men kun inde i huset"); assert.equal(rs.length, 2);
  assert.equal(o.m.site.udhuse.length, 1); assert.ok(Math.abs(o.m.site.udhuse[0].areal - 22) < 4, "skuret er ca. 6 × 4 m: " + o.m.site.udhuse[0].areal);
  assert.ok(Math.max(...o.m.walls.flatMap((w) => [w.x1, w.x2])) <= 9000); assert.match(o.gjort[0], /stikker ud fra huset/);
  assert.ok(validateModel(o.m).ok !== false);
});
