import test from "node:test";
import assert from "node:assert/strict";
import { parseTrace, parseMeasure, scaleFromMeasures, traceToModel, traceSummary, refineTrace, mergeTrace, foundList } from "../plan-trace.js";
import { validateModel, estimate, mesh3d } from "../cad.js";
import { detectRooms } from "../cad-plan.js";

// Renés rigtige plantegning (1300 × 1390 px), aflæst som en billedmodel ville gøre det: firkanter i pixels med små huller ved væggene
const px = (navn, x0, y0, x1, y1, maal = []) => ({ navn, x0: Math.round(x0 / 1.3), y0: Math.round(y0 / 1.39), x1: Math.round(x1 / 1.3), y1: Math.round(y1 / 1.39), maal });
export const HUS = { rum: [
  px("BAD", 22, 658, 245, 932, ["2,51m", "3,44m"]), px("VÆRELSE", 252, 658, 606, 932, ["4,21m", "3,46m"]), px("SPISESTUE", 614, 658, 1218, 932, ["7,16m", "3,37m"]),
  px("STUE", 752, 348, 1068, 652, ["4,00m"]), px("UDHUS", 560, 348, 744, 650, ["2,28m"]),
  px("GANG", 250, 942, 736, 1036, ["6,05m", "1,11m"]), px("ENTRÉ", 532, 1042, 736, 1300, ["3,51m"]),
  px("VÆRELSE", 22, 942, 245, 1300, ["2,51m", "4,11m"]), px("VÆRELSE", 256, 1044, 474, 1300, ["2,89m", "2,91m"]), px("WC", 482, 1156, 585, 1300, ["1,51m"]),
  px("KØKKEN", 744, 942, 958, 1300, ["2,50m", "4,02m"]), px("SPISESTUE", 964, 942, 1218, 1124, ["2,01m"]), px("BRYGGERS", 964, 1132, 1218, 1300, ["2,81m", "2,00m"]) ],
  doere: [{ x: 500, y: 935 / 1.39 }], vinduer: [{ x: 700, y: 250, b: 230 }], ude: ["Overdækket"] };

test("mål læses i meter uanset skrivemåde", () => {
  assert.equal(parseMeasure("3,46m"), 3.46); assert.equal(parseMeasure("346 cm"), 3.46); assert.equal(parseMeasure("3460"), 3.46); assert.equal(parseMeasure("H:2,25m"), 0);
});
test("svaret fra AI'en renses: vendte hjørner, tal uden for billedet og skrot", () => {
  const t = parseTrace('```json\n{"rum":[{"navn":"stue","x0":500,"y0":400,"x1":100,"y1":100},{"navn":"x","x0":"a"},{"navn":"prik","x0":1,"y0":1,"x1":3,"y1":3}],"doere":[{"x":1,"y":2},{"x":"?"}]}\n```');
  assert.equal(t.rum.length, 1); assert.deepEqual([t.rum[0].x0, t.rum[0].y0, t.rum[0].x1, t.rum[0].y1], [100, 100, 500, 400]); assert.equal(t.rum[0].navn, "Stue"); assert.equal(t.doere.length, 1);
});
test("målestokken findes ud fra de trykte mål, selv om nogle mål hører til en anden led", () => {
  const s = scaleFromMeasures(parseTrace(HUS).rum.map((r) => ({ ...r, x0: r.x0 * (1300 / 1390), x1: r.x1 * (1300 / 1390) })));
  assert.ok(s > 13 && s < 19, "ca. 16 mm pr. promille af billedhøjden: " + s);
});
test("Renés hus: alle rum med, rigtig størrelse og form – ikke et opdigtet kvadrat", () => {
  const m = traceToModel(HUS, { aspect: 1300 / 1390 });
  assert.ok(m, "model bygget"); const v = validateModel(m); assert.ok(v.ok, JSON.stringify(v.errors || v));
  const rooms = detectRooms(m); assert.equal(rooms.length, 13, "13 lukkede rum: " + rooms.map((r) => r.name).join(","));
  const q = estimate(m); assert.ok(q.footprintArea > 125 && q.footprintArea < 160, "ca. 140 m²: " + q.footprintArea);
  const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), W = Math.max(...xs) - Math.min(...xs), D = Math.max(...ys) - Math.min(...ys);
  assert.ok(W > 13500 && W < 16000, "ca. 14 m bred: " + W); assert.ok(D > 10500 && D < 13000, "ca. 11 m dyb med stuen: " + D);
  assert.ok(m.walls.filter((w) => w.type === "ext").length >= 8, "huset er ikke en firkant – stue og udhus springer frem");
  const bad = rooms.find((r) => r.name === "Bad"); assert.ok(bad && bad.area > 7.5 && bad.area < 10.5, "bad ca. 8,6 m²: " + bad?.area);
  assert.equal(m.labels.filter((l) => l.text === "Værelse").length, 3);
});
test("hvert rum får en dør, opholdsrum får vindue, og huset kan bygges i 3D", () => {
  const m = traceToModel(HUS, { aspect: 1300 / 1390 });
  const doors = m.walls.reduce((n, w) => n + w.openings.filter((o) => o.type === "door").length, 0), wins = m.walls.reduce((n, w) => n + w.openings.filter((o) => o.type !== "door").length, 0);
  assert.ok(doors >= 10, "døre: " + doors); assert.ok(wins >= 7, "vinduer: " + wins);
  for (const w of m.walls) for (const o of w.openings) assert.ok(o.pos - o.width / 2 >= 100 && o.pos + o.width / 2 <= Math.hypot(w.x2 - w.x1, w.y2 - w.y1) - 100, "åbning inden for væggen");
  assert.ok(mesh3d(m).vertices.length > 100); assert.match(traceSummary(m, HUS), /13 rum .* målestok fra de trykte mål .* udeladt: Overdækket/);
});
test("et L-formet rum tegnet som to firkanter helt op ad hinanden bliver ét rum", () => {
  const m = traceToModel({ rum: [{ navn: "Stue", x0: 100, y0: 100, x1: 500, y1: 400, maal: ["4,00m"] }, { navn: "Stue", x0: 100, y0: 400, x1: 300, y1: 700 }, { navn: "Bad", x0: 304, y0: 404, x1: 500, y1: 700 }] });
  assert.equal(detectRooms(m).length, 2); assert.equal(m.labels.length, 2);
});
test("inventar tegnet på planen sættes i det rigtige rum, og resten møbleres efter rumtype", () => {
  const t = { ...HUS, inventar: [{ type: "badekar", x: 45, y: 520, lodret: true }, { type: "toilet", x: 170, y: 505 }, { type: "S", x: 1, y: 1 }, { type: "koekken", x: 590, y: 800, lodret: true }, { type: "sofa", x: 5, y: 5 }] };
  const m = traceToModel(t, { aspect: 1300 / 1390 }), bad = detectRooms(m).find((r) => r.name === "Bad").bbox, inBad = m.items.filter((i) => i.x > bad.x0 && i.x < bad.x1 && i.y > bad.y0 && i.y < bad.y1);
  assert.equal(m.meta.inventarAflaest, 3, "tre gyldige ting inden for et rum"); assert.ok(inBad.some((i) => i.type === "badekar") && inBad.some((i) => i.type === "toilet"));
  assert.ok(m.items.length > 12, "resten af huset er møbleret: " + m.items.length); assert.match(traceSummary(m, t), /stk\. inventar \(3 aflæst fra tegningen\)/);
  assert.equal(traceToModel(t, { aspect: 1300 / 1390, furnish: false }).items.length, 0);
});
test("uden mål på tegningen bruges det kendte areal, og for få rum giver ingen model", () => {
  const t = { rum: HUS.rum.map((r) => ({ ...r, maal: [] })) }, m = traceToModel(t, { aspect: 1300 / 1390, area: 140 });
  assert.ok(Math.abs(estimate(m).footprintArea - 140) < 12); assert.equal(m.meta.maalFundet, false); assert.equal(traceToModel({ rum: [HUS.rum[0]] }), null);
});

// Et tegnet billede: to rum side om side med 8 px tykke vægge og en døråbning i skillevæggen
function billede() {
  const W = 400, H = 300, g = new Uint8Array(W * H).fill(235), rect = (x0, y0, x1, y1, v = 20) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * W + x] = v; };
  rect(40, 40, 360, 47); rect(40, 253, 360, 260); rect(40, 40, 47, 260); rect(353, 40, 360, 260); rect(196, 40, 203, 260); rect(196, 120, 203, 160, 235);   // ydervægge, skillevæg, døråbning
  rect(60, 60, 110, 62, 150);   // et møbel i tynd grå streg – må ikke forveksles med en væg
  return { g, W, H };
}
test("vægge måles på billedet: skæve firkanter fra AI'en rettes ind til midten af væggen", () => {
  const { g, W, H } = billede(), skaev = { rum: [{ navn: "Stue", x0: 135, y0: 180, x1: 470, y1: 820, maal: ["4,00m"] }, { navn: "Køkken", x0: 525, y0: 170, x1: 880, y1: 840 }] };
  const f = refineTrace(skaev, g, W, H); assert.equal(f.rettet, 8);
  const px = (r) => [r.x0 * W / 1000, r.y0 * H / 1000, r.x1 * W / 1000, r.y1 * H / 1000].map((v) => Math.round(v * 2) / 2);
  assert.deepEqual(px(f.rum[0]), [43.5, 43.5, 199.5, 256.5]); assert.deepEqual(px(f.rum[1]), [199.5, 43.5, 356.5, 256.5]);
  assert.equal(f.rum[0].x1, f.rum[1].x0, "de to rum deler nu præcis samme væg");
  const m = traceToModel(f, { aspect: W / H, furnish: false }); assert.equal(detectRooms(m).length, 2); assert.equal(m.walls.filter((w) => w.type === "int").length, 1);
});
test("uden billede, eller hvor der ingen væg er i nærheden, lades aflæsningen være", () => {
  const { g, W, H } = billede(), t = { rum: [{ navn: "Stue", x0: 600, y0: 400, x1: 700, y1: 600 }, { navn: "Bad", x0: 135, y0: 180, x1: 470, y1: 820 }] };
  assert.equal(refineTrace(t, null, 0, 0).rettet, 0); const f = refineTrace(t, g, W, H);
  assert.deepEqual([f.rum[0].x0, f.rum[0].y0, f.rum[0].x1, f.rum[0].y1], [600, 400, 700, 600], "firkant midt i et rum røres ikke");
});

test("anden gennemgang: manglende rum lægges til, gentagelser af fundne rum springes over", () => {
  const første = { ...HUS, rum: HUS.rum.filter((r) => !/WC|BRYGGERS/.test(r.navn)) };
  assert.match(foundList(første), /Værelse ×3/); assert.doesNotMatch(foundList(første), /Wc/);
  const ekstra = { rum: [HUS.rum.find((r) => r.navn === "WC"), HUS.rum.find((r) => r.navn === "BRYGGERS"), { ...HUS.rum[0], navn: "Badeværelse" }] };
  const t = mergeTrace(første, ekstra); assert.deepEqual(t.tilfoejet, ["Wc", "Bryggers"]); assert.equal(t.rum.length, 13);
  const m = traceToModel(t, { aspect: 1300 / 1390 }); assert.equal(detectRooms(m).length, 13); assert.match(traceSummary(m, t), /fundet i anden gennemgang: Wc, Bryggers/);
  assert.deepEqual(mergeTrace(første, "vrøvl").tilfoejet, []);
});

test("hele vejen fra billede: første aflæsning, anden gennemgang, model og fejlsøgningsrapport", async () => {
  const D = await import("../drawing-import.js"); const calls = [];
  const første = { ...HUS, rum: HUS.rum.filter((r) => r.navn !== "WC") };
  const generate = async (msgs) => { calls.push(msgs[0].content.slice(0, 30)); return calls.length === 1 ? JSON.stringify(første) : JSON.stringify({ rum: [HUS.rum.find((r) => r.navn === "WC")] }); };
  const out = await D.traceFromImage(generate, "data:image/jpeg;base64,xx");
  assert.equal(calls.length, 2); assert.ok(out?.model); assert.equal(detectRooms(out.model).length, 13); assert.match(out.summary, /anden gennemgang: Wc/);
  const rep = D.lastTraceReport(); assert.equal(rep.ai.length, 12); assert.deepEqual(rep.anden_runde, ["Wc"]); assert.equal(rep.rum_efter.length, 13); assert.equal(rep.fejl, null);
  assert.equal(await D.traceFromImage(async () => "ingen json", "x"), null);
});

test("døre: er de aflæst på billedets vægge, tegnes kun dem – ingen gættede døre", () => {
  const doors = (m) => m.walls.flatMap((w) => (w.openings || []).filter((o) => o.type === "door"));
  // AI-skitse (ikke pixels): én dør er set, resten af rummene får en gættet dør – og de er mærket
  const skitse = traceToModel(HUS, { aspect: 1300 / 1390 });
  assert.ok(doors(skitse).length > 3); assert.equal(doors(skitse).filter((o) => o.gaet).length, skitse.meta.doereGaet); assert.ok(skitse.meta.doereGaet >= 3);
  assert.equal(skitse.meta.doereTegnet, 1); assert.match(traceSummary(skitse), /heraf \d+ sat af Jarvis/);
  // Samme hus aflæst på pixels: kun den ene dør, der står på tegningen
  const pixel = traceToModel({ ...HUS, pixel: true }, { aspect: 1300 / 1390 });
  // … plus hoveddøren i entréen, fordi huset ellers ingen yderdør havde (mærket som sat af Jarvis)
  assert.equal(doors(pixel).length, 2); assert.equal(doors(pixel).filter((o) => o.hoved).length, 1); assert.equal(pixel.meta.doereGaet, 1); assert.equal(pixel.meta.doereTegnet, 1);
  assert.ok(validateModel(pixel).ok);
  // Fandt pixel-aflæsningen slet ingen døre, gættes der stadig (ellers stod huset helt uden døre)
  assert.ok(doors(traceToModel({ ...HUS, doere: [], pixel: true }, { aspect: 1300 / 1390 })).length > 3);
});

test("hoveddør: findes ingen yderdør, bliver entréens vindue til døren", () => {
  const ext = (m) => m.walls.filter((w) => w.type === "ext").flatMap((w) => w.openings);
  // Pixel-aflæsning med én indvendig dør og et "vindue" i entréens ydervæg (entréen ligger 532–736 × 1042–1300 px; ydervæggen er i bunden)
  const t = { ...HUS, pixel: true, vinduer: [{ x: 634 / 1.3, y: 1300 / 1.39, b: 80 }] };
  const m = traceToModel(t, { aspect: 1300 / 1390 }), d = ext(m).filter((o) => o.type === "door");
  assert.equal(d.length, 1); assert.equal(d[0].hoved, true); assert.equal(d[0].gaet, true); assert.ok(d[0].width >= 800 && d[0].width <= 1000);
  assert.equal(m.meta.doereGaet, 1); assert.ok(validateModel(m).ok);
  // Er der allerede en yderdør, røres vinduet ikke
  const m2 = traceToModel({ ...t, doere: [...HUS.doere, { x: 634 / 1.3, y: 1300 / 1.39, yder: true }] }, { aspect: 1300 / 1390 });
  assert.equal(ext(m2).filter((o) => o.hoved).length, 0); assert.equal(ext(m2).filter((o) => o.type === "door").length, 1);
});

test("dørhul uden dørblad: vindue i en ydervæg, åben passage i en indervæg; entréen får sin dør, selv om huset har en anden yderdør", () => {
  const all = (m) => m.walls.flatMap((w) => (w.openings || []).map((o) => ({ ...o, wt: w.type })));
  // Hul uden blad i sydvæggen ud for køkkenet (744–958 px) og i væggen mellem gang og entré (x = 736, y 942–1036)
  const t = { ...HUS, pixel: true, doere: [...HUS.doere, { x: 850 / 1.3, y: 1300 / 1.39, b: 60, blad: false }, { x: 736 / 1.3, y: 990 / 1.39, b: 60, blad: false }, { x: 1218 / 1.3, y: 1216 / 1.39, yder: true }],
    vinduer: [{ x: 634 / 1.3, y: 1300 / 1.39, b: 40 }] };
  const m = traceToModel(t, { aspect: 1300 / 1390 }), o = all(m);
  assert.ok(validateModel(m).ok);
  assert.equal(o.filter((q) => q.open).length, 1); assert.equal(o.find((q) => q.open).wt, "int");                 // åben passage, ikke en dør
  const yd = o.filter((q) => q.type === "door" && q.wt === "ext");
  assert.equal(yd.length, 2, "bryggersdøren og hoveddøren – hullet i sydvæggen er blevet et vindue");
  assert.equal(yd.filter((q) => q.hoved).length, 1);
  assert.equal(m.meta.doereTegnet, 2);                                                                             // den indvendige dør og bryggersdøren; passagen tæller ikke
});
