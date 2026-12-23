import { test } from "node:test";
import assert from "node:assert/strict";
import { W, H, applyOps, bareOpen, bounds, cleanMotion, cleanShape, color, describe, emptyScene, fileName, frameAt, outline, parseOps, partialAdds, pushUndo, ribbon,
  sketchIntent, sketchPrompt, to3d, wantsSketch } from "../sketch.js";

test("tegn … åbner lærredet – byggetegninger gør ikke", () => {
  for (const t of ["Tegn en raket", "Jarvis, kan du tegne en raket?", "tegn mig en kat", "Mal et hus med rødt tag", "Lav en tegning af en bil", "åbn paint", "skitsér en båd"]) assert.ok(wantsSketch(t), t);
  for (const t of ["Tegn det", "tegn den igen", "tegn det i 3D", "tegn huset", "tegn plantegningen", "tegn en carport på 6x3", "tegn en tilbygning", "hvad er klokken", "vis mine tegninger", "jeg kan godt lide at tegne"]) assert.ok(!wantsSketch(t), t);
});

test("bare at åbne lærredet tegner ikke noget tilfældigt", () => {
  for (const t of ["tegn", "åbn paint", "tegn noget for mig", "åbn lærredet"]) assert.ok(bareOpen(t), t);
  for (const t of ["tegn en raket", "mal en sol", "hvad er klokken"]) assert.ok(!bareOpen(t), t);
});

test("på lærredet: 3D, video, fortryd, forfra, gem, stop – resten er tegning", () => {
  const m = (t) => sketchIntent(t).mode;
  for (const t of ["Lav det om til 3D", "lav den om til en 3D-tegning", "3D", "lav det i 3d", "vis den i 3D"]) assert.equal(m(t), "3d", t);
  for (const t of ["Lav det om til en video", "lav en video af det", "lav det til en film", "nu skal den have en video", "animér den"]) assert.equal(m(t), "video", t);
  assert.equal(m("tilbage til 2D"), "2d"); assert.equal(m("fortryd"), "undo"); assert.equal(m("start forfra"), "clear");
  assert.equal(m("gem"), "save"); assert.equal(m("stop"), "stop"); assert.equal(m(""), "none");
  for (const t of ["Giv den røde finner", "Tilføj tre vinduer", "gør flammerne større", "en astronaut ved siden af"]) assert.equal(m(t), "draw", t);
});

test("figurer gøres sikre: ukendte typer, farver og tal", () => {
  assert.equal(cleanShape({ kind: "script", x: 1 }), null);
  assert.equal(cleanShape({ kind: "polygon", points: [[0, 0], [1, 1]] }), null);
  const r = cleanShape({ kind: "rect", x: "50", y: 9e9, w: -5, fill: "rød", stroke: "url(javascript:x)" }, "a");
  assert.equal(r.x, 50); assert.equal(r.y, H + 200); assert.equal(r.w, 1); assert.equal(r.fill, "#e53935"); assert.equal(r.stroke, "none");
  assert.equal(color("#ABC"), "#abc"); assert.equal(color("<b>"), "#90caf9");
  const t = cleanShape({ kind: "text", text: "Hej", x: 10, y: 10 }); assert.equal(t.fill, "#ffffff");
  assert.equal(cleanShape({ kind: "circle", cx: 1, cy: 1, r: 5, fill: "none" }).stroke, "#e3f2fd");   // aldrig usynlig
});

test("ændringer bygger videre: tilføj, ret, fjern – og ids er unikke", () => {
  let s = emptyScene();
  let r = applyOps(s, parseOps('Her: ```json\n{"title":"Raket","add":[{"id":"krop","kind":"rect","x":450,"y":200,"w":100,"h":300},{"id":"krop","kind":"circle","cx":500,"cy":250,"r":20},{"kind":"bad"}]}\n```'));
  s = r.scene;
  assert.equal(s.title, "Raket"); assert.equal(s.shapes.length, 2); assert.deepEqual(r.added.length, 2);
  assert.notEqual(s.shapes[0].id, s.shapes[1].id);
  r = applyOps(s, { update: [{ id: "krop", fill: "#ff0000" }, { id: "findes-ikke", fill: "#00ff00" }], remove: [s.shapes[1].id], add: [{ kind: "polygon", id: "finne", points: [[450, 500], [400, 560], [450, 540]] }] });
  assert.equal(r.scene.shapes.find((x) => x.id === "krop").fill, "#ff0000");
  assert.equal(r.scene.shapes.length, 2); assert.deepEqual(r.changed, ["krop"]); assert.equal(r.removed.length, 1);
  assert.equal(s.shapes.find((x) => x.id === "krop").fill, "#90caf9", "den gamle scene er urørt (fortryd virker)");
  assert.equal(applyOps(s, { clear: true }).scene.shapes.length, 0);
  assert.equal(applyOps(s, null).scene.shapes.length, 2);
  assert.equal(parseOps("ingen json"), null);
  const many = applyOps(emptyScene(), { add: Array.from({ length: 400 }, () => ({ kind: "circle", r: 3 })) });
  assert.equal(many.scene.shapes.length, 300);
});

test("figurerne kommer frem, mens AI'en skriver", () => {
  const full = '{"title":"Raket","add":[{"id":"krop","kind":"rect","x":1,"y":2,"w":3,"h":4,"label":"a {b} \\"c\\""},{"id":"spids","kind":"polygon","points":[[1,2],[3,4],[5,6]]},{"id":"vin';
  const a = partialAdds(full);
  assert.equal(a.length, 2); assert.equal(a[1].id, "spids"); assert.equal(a[0].label, 'a {b} "c"');
  assert.deepEqual(partialAdds('{"title":"x"'), []);
  assert.equal(partialAdds('{"add":[{"kind":"circle"}],"motion":[{"ids":["*"]}]}').length, 1);
});

test("prompten beskriver tegningen, så AI'en bygger videre", () => {
  const s = applyOps(emptyScene(), { title: "Raket", add: [{ id: "krop", kind: "rect", x: 450, y: 200, w: 100, h: 300, label: "krop" }] }).scene;
  const [sys, user] = sketchPrompt(s, "giv den finner");
  assert.match(sys.content, /Byg VIDERE/); assert.doesNotMatch(sys.content, /motion/);
  assert.match(user.content, /krop rect \(krop\) x450 y200 w100 h300/); assert.match(user.content, /giv den finner/);
  assert.match(sketchPrompt(s, "video", { video: true })[0].content, /"motion"/);
  assert.match(describe(applyOps(emptyScene(), { add: [{ kind: "text", text: "Hej", x: 1, y: 2 }] }).scene), /"Hej"/);
});

test("omrids og 3D: hver figur bliver en klods centreret om midten", () => {
  assert.equal(outline({ kind: "rect", x: 0, y: 0, w: 10, h: 20 }).length, 4);
  assert.ok(outline({ kind: "rect", x: 0, y: 0, w: 10, h: 20, r: 3 }).length > 4);
  assert.equal(outline({ kind: "circle", cx: 0, cy: 0, r: 5 }, 12).length, 12);
  assert.equal(ribbon([[0, 0], [10, 0]], 4).length, 4);
  assert.deepEqual(ribbon([[0, 0], [10, 0]], 4)[0], [0, 2]);
  const s = applyOps(emptyScene(), { add: [{ kind: "rect", x: 400, y: 200, w: 200, h: 300, depth: 60 }, { kind: "circle", cx: 500, cy: 300, r: 30 }, { kind: "text", text: "x" }, { kind: "line", points: [[0, 0], [10, 10]] }] }).scene;
  const m = to3d(s);
  assert.equal(m.parts.length, 3, "tekst springes over");
  const b = m.parts[0].points; const xs = b.map((p) => p[0]), ys = b.map((p) => p[1]);
  assert.equal(Math.min(...xs) + Math.max(...xs), 0 + (m.parts[0].points[0][0] + m.parts[0].points[1][0]));
  assert.ok(Math.max(...ys) > 0 && Math.min(...ys) < 0, "y vendt og centreret");
  assert.ok(m.parts[1].z > m.parts[0].z, "detaljer ligger foran");
  const bb = bounds(s); assert.ok(bb.w > 0 && bb.h > 0);
  assert.deepEqual(bounds(emptyScene()).w, W);
});

test("video: figurerne tegnes frem, og bevægelser flytter dem", () => {
  let s = applyOps(emptyScene(), { add: [{ id: "krop", kind: "rect", x: 450, y: 300, w: 100, h: 200 }, { id: "flamme", kind: "circle", cx: 500, cy: 520, r: 20 }] }).scene;
  let f = frameAt(s, 0); assert.ok(f.get("flamme").alpha < 1);
  f = frameAt(s, 5); assert.equal(f.get("krop").alpha, 1); assert.equal(f.get("krop").dy, 0);
  s = applyOps(s, { motion: [{ ids: ["*"], dy: -900, from: 1, to: 5 }, { ids: ["flamme"], wiggle: 4, from: 0, to: 5 }, { ids: ["nope"], dx: 1 }], seconds: 6 }).scene;
  assert.equal(s.motion.length, 2, "ukendte figurer droppes");
  assert.equal(frameAt(s, 0.5).get("krop").dy, 0);
  assert.ok(Math.abs(frameAt(s, 5).get("krop").dy + 900) < 1e-6);
  assert.ok(frameAt(s, 3).get("krop").dy < -100);
  assert.notEqual(frameAt(s, 2).get("flamme").dx, 0);
  assert.equal(cleanMotion([{ ids: ["*"], from: 5, to: 2 }], [])[0].to, 6, "til ≥ fra");
});

test("filnavn og fortryd-stak", () => {
  assert.equal(fileName({ title: "Rød raket!" }, "png"), "rød-raket.png");
  assert.equal(fileName({ title: "" }, "mp4"), "tegning.mp4");
  let st = []; for (let i = 0; i < 40; i++) st = pushUndo(st, i);
  assert.equal(st.length, 30); assert.equal(st[0], 10);
});

// ---------- Tale & tegning 8: ting med egne rammer ----------
test("ting: dele i 0-100 inde i rammen passer sammen og flyttes/skaleres/drejes samlet", async () => {
  const m = await import("../sketch.js");
  let r = m.applyOps(m.emptyScene(), { objects: [{ name: "Raket", box: [400, 80, 200, 520] }], add: [
    { group: "raket", id: "krop", kind: "rect", x: 30, y: 22, w: 40, h: 56 }, { group: "raket", id: "vindue", kind: "circle", cx: 50, cy: 40, r: 9 },
    { group: "raket", id: "spids", kind: "polygon", points: [[30, 22], [50, 0], [70, 22]] }] });
  let sc = r.scene;
  assert.deepEqual(Object.keys(sc.objects), ["raket"]); assert.equal(sc.last, "raket");
  let v = m.resolve(sc), by = (id) => v.find((s) => s.id === id);
  assert.deepEqual([by("krop").x, by("krop").y, by("krop").w], [460, 80 + 0.22 * 520, 80]);
  assert.equal(by("vindue").kind, "circle"); assert.equal(by("vindue").r, 18, "cirklen er rund (r i % af bredden)");
  assert.deepEqual(by("spids").points[1], [500, 80]);
  // flyt + større: delene følger med og bevarer forholdet
  sc = m.applyOps(sc, { transform: [{ name: "raketten", dx: -200, scale: 0.5 }] }).scene;
  v = m.resolve(sc);
  const f = sc.objects.raket;
  assert.deepEqual([f.x + f.w / 2, f.y + f.h, f.w, f.h], [300, 600, 100, 260], "mindre: bunden bliver på jorden");
  const mid = m.applyOps(sc, { transform: [{ name: "raket", scale: 2, anchor: "center" }] }).scene.objects.raket;
  assert.deepEqual([mid.x + mid.w / 2, mid.y + mid.h / 2], [300, 470]);
  const corner = m.applyOps(sc, { transform: [{ name: "raket", scale: 2, anchor: "corner" }] }).scene.objects.raket;
  assert.deepEqual([corner.x, corner.y, corner.w], [f.x, f.y, 200]);
  assert.equal(v.find((s) => s.id === "vindue").r, 9);
  // drej 90°: rektangler bliver polygoner, ingen dele forsvinder
  sc = m.applyOps(sc, { transform: [{ name: "raket", rotate: 90 }] }).scene;
  v = m.resolve(sc); assert.equal(v.length, 3); assert.ok(v.every((s) => s.kind === "polygon"));
  const b = m.bounds(m.view(sc)); assert.ok(b.w > b.h, "drejet raket ligger ned");
  // spejlvend og fjern hele tingen ved navn
  sc = m.applyOps(sc, { transform: [{ name: "raket", flip: true }] }).scene; assert.equal(sc.objects.raket.flip, true);
  r = m.applyOps(sc, { remove: ["raketten"] });
  assert.equal(r.scene.shapes.length, 0); assert.deepEqual(r.scene.objects, {}); assert.equal(r.removed.length, 3);
});

test("ting: beskrivelsen til AI'en viser rammer, dele og den sidste ting", async () => {
  const m = await import("../sketch.js");
  const sc = m.applyOps(m.emptyScene(), { objects: [{ name: "hus", box: [100, 300, 250, 250] }], add: [{ group: "hus", id: "mur", kind: "rect", x: 0, y: 30, w: 100, h: 70 }, { id: "streg", kind: "line", points: [[0, 0], [10, 10]] }] }).scene;
  const d = m.describe(sc);
  assert.match(d, /TING hus: box \[100,300,250,250\] ← den sidste/); assert.match(d, /mur rect x0 y30 w100 h70/); assert.match(d, /LØSE FIGURER/);
  const p = m.sketchPrompt(sc, "tegn et træ ved siden af huset")[0].content;
  assert.match(p, /"transform"/); assert.match(p, /0 til 100/); assert.match(p, /PRÆCIS/);
  // dele med en ukendt ting bliver løse figurer i stedet for at forsvinde
  const r = m.applyOps(m.emptyScene(), { add: [{ group: "sol", kind: "circle", cx: 100, cy: 100, r: 40 }] });
  assert.equal(r.scene.shapes.length, 1); assert.equal(r.scene.shapes[0].group, undefined);
  // gamle tegninger uden ting virker som før
  const old = { title: "", bg: "#000", shapes: [{ id: "a", kind: "rect", x: 1, y: 2, w: 3, h: 4, fill: "#fff", stroke: "none" }], motion: [] };
  assert.deepEqual(m.resolve(old), old.shapes);
  assert.equal(m.applyOps(old, { add: [{ kind: "circle", cx: 1, cy: 1, r: 1 }] }).scene.shapes.length, 2);
});

test("hurtige kommandoer: flyt, større, mindre, drej, spejlvend og slet uden AI", async () => {
  const m = await import("../sketch.js");
  const sc = m.applyOps(m.emptyScene(), { objects: [{ name: "raket", box: [400, 80, 200, 520] }, { name: "hus", box: [100, 300, 250, 250] }],
    add: [{ group: "raket", id: "k", kind: "rect", x: 0, y: 0, w: 100, h: 100 }, { group: "hus", id: "v", kind: "rect", x: 0, y: 0, w: 100, h: 100 }] }).scene;
  const q = (t) => m.quickOps(t, sc)?.ops ?? null;
  assert.deepEqual(q("Flyt raketten til venstre."), { transform: [{ name: "raket", dx: -90, dy: 0 }] });
  assert.deepEqual(q("flyt huset lidt til højre"), { transform: [{ name: "hus", dx: 45, dy: 0 }] });
  assert.deepEqual(q("flyt den lidt op"), { transform: [{ name: "hus", dx: 0, dy: -45 }] }, "den = den sidste ting");
  assert.deepEqual(q("gør raketten større"), { transform: [{ name: "raket", scale: 1.3 }] });
  assert.ok(q("gør den lidt mindre").transform[0].scale < 1);
  assert.deepEqual(q("gør den dobbelt så stor"), { transform: [{ name: "hus", scale: 2 }] });
  assert.deepEqual(q("gør huset bredere"), { transform: [{ name: "hus", sw: 1.3 }] });
  assert.deepEqual(q("drej raketten 45 grader"), { transform: [{ name: "raket", rotate: 45 }] });
  assert.deepEqual(q("drej den til venstre"), { transform: [{ name: "hus", rotate: -15 }] });
  assert.deepEqual(q("spejlvend huset"), { transform: [{ name: "hus", flip: true }] });
  assert.deepEqual(q("slet huset"), { remove: ["hus"] });
  assert.deepEqual(q("læg raketten i midten"), { transform: [{ name: "raket", to: [500, 350] }] });
  assert.deepEqual(q("flyt den øverst til højre").transform[0].to, [800, 140]);
  for (const t of ["gør raketten rød", "tegn et træ ved siden af huset", "flyt bilen til venstre", "tegn en sol"]) assert.equal(q(t), null, t);
  assert.equal(m.quickOps("gør den større", m.emptyScene()), null, "intet tegnet endnu");
});

test("streaming: ting og dele kan læses, mens AI'en stadig skriver", async () => {
  const m = await import("../sketch.js");
  const raw = '{"title":"Raket","objects":[{"name":"raket","box":[400,80,200,520]}],"add":[{"group":"raket","id":"krop","kind":"rect","x":30,"y":22,"w":40,"h":56},{"group":"raket","id":"sp';
  assert.deepEqual(m.partialList(raw, "objects"), [{ name: "raket", box: [400, 80, 200, 520] }]);
  assert.equal(m.partialAdds(raw).length, 1);
  const sc = m.applyOps(m.emptyScene(), { objects: m.partialList(raw, "objects"), add: m.partialAdds(raw) }).scene;
  assert.equal(m.resolve(sc)[0].x, 460);
});
