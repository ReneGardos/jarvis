import test from "node:test";
import assert from "node:assert/strict";
import { roomsFromPixels, labelRegions } from "../plan-pixels.js";
import { traceToModel, traceSummary } from "../plan-trace.js";
import { detectRooms } from "../cad-plan.js";
import { applyBuild, layersOf, thicknessOf } from "../cad-build.js";

// Et tegnet hus (600 × 440 px): 4 rum + åbent køkken/alrum i L-form, døråbninger, et vindue (tynde streger mellem vægender),
// et blåt bad, et møbel i tynd streg, tekst-lignende småstreger og et stiplet "overdækket" areal udenfor.
function tegning() {
  const W = 600, H = 440, g = new Uint8Array(W * H).fill(255), box = (x0, y0, x1, y1, v) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * W + x] = v; };
  box(50, 50, 549, 389, 228);                                   // gulv
  box(50, 50, 549, 59, 20); box(50, 380, 549, 389, 20); box(50, 50, 59, 389, 20); box(540, 50, 549, 389, 20);   // ydervægge (10 px)
  box(200, 50, 205, 220, 20); box(50, 215, 330, 220, 20);        // bad | værelse, og væggen under dem
  box(325, 50, 330, 389, 20);                                    // lang lodret væg midt i huset
  box(330, 240, 430, 245, 20);                                   // vægstump: køkken/alrum bliver L-formet
  box(60, 60, 199, 214, 165);                                    // blåt badeværelsesgulv
  box(100, 215, 150, 220, 228); box(240, 215, 290, 220, 228); box(325, 280, 330, 330, 228);   // tre døråbninger
  box(400, 50, 500, 59, 228); box(400, 51, 500, 51, 120); box(400, 58, 500, 58, 120);         // vindue i nordvæggen: to tynde streger
  box(70, 70, 110, 71, 120); box(70, 70, 71, 150, 120); box(110, 70, 111, 150, 120); box(70, 150, 110, 151, 120);   // badekar i tynd streg
  for (let x = 380; x < 460; x += 7) box(x, 150, x + 1, 160, 40);                                // "tekst"
  for (let x = 560; x < 598; x += 12) box(x, 100, x + 6, 100, 60);                               // stiplet linje udenfor
  return { g, W, H };
}
const NAVNE = { rum: [{ navn: "BAD", x: 215, y: 310, maal: ["2,80m"] }, { navn: "VÆRELSE", x: 440, y: 310 }, { navn: "STUE", x: 310, y: 700 }, { navn: "KØKKEN", x: 730, y: 320, maal: [] }, { navn: "ALRUM", x: 800, y: 720 }, { navn: "CARPORT", x: 960, y: 230 }], inventar: [{ type: "badekar", x: 150, y: 250, lodret: true }], ude: ["Overdækket"] };

test("rummene findes ud fra væggene: rigtige kanter, åbninger lukket, farvet gulv og tynde streger forstyrrer ikke", () => {
  const { g, W, H } = tegning(), px = roomsFromPixels(g, W, H);
  assert.ok(px, "fandt vægge"); assert.ok(px.T >= 5 && px.T <= 10, "vægtykkelse " + px.T); assert.equal(px.regions.length, 4, JSON.stringify(px.regions.map((r) => r.bbox)));
  const bad = px.regions[px.label(130, 130)]; [60, 60, 200, 215].forEach((v, i) => assert.ok(Math.abs([bad.bbox.x0, bad.bbox.y0, bad.bbox.x1, bad.bbox.y1][i] - v) <= 1, "badets kant " + i));
  const kok = px.regions[px.label(440, 130)]; assert.equal(kok.rects.length, 2, "køkken/alrum er L-formet: " + JSON.stringify(kok.rects)); assert.equal(px.label(440, 320), px.label(440, 130));
  assert.equal(px.label(575, 100), -1, "det stiplede areal udenfor er ikke et rum"); assert.equal(roomsFromPixels(new Uint8Array(100).fill(255), 10, 10), null);
});
test("navne fra AI'en sættes på rummene; et åbent rum med to navne får begge – uden væg imellem", () => {
  const { g, W, H } = tegning(), px = roomsFromPixels(g, W, H), tr = labelRegions(px, NAVNE);
  assert.deepEqual(tr.tabt, ["Carport"], "navn uden for huset tegnes ikke"); assert.equal(tr.unavngivne, 0);
  assert.deepEqual([...new Set(tr.rum.map((r) => r.navn))].sort(), ["Alrum", "Bad", "Køkken", "Stue", "Værelse"]);
  const m = traceToModel(tr, { aspect: W / H }); assert.ok(m); const rooms = detectRooms(m);
  assert.equal(rooms.length, 4, "fire lukkede rum"); assert.equal(m.labels.length, 5, "fem navne"); assert.equal(m.meta.rum, 5);
  const bad = rooms.find((r) => r.name === "Bad"); assert.ok(Math.abs((bad.bbox.x1 - bad.bbox.x0) - 2800 * 1.045) < 320, "målestok fra badets 2,80 m: " + (bad.bbox.x1 - bad.bbox.x0));
  assert.ok(m.items.some((i) => i.type === "badekar")); assert.match(traceSummary(m, tr), /målt direkte på billedets vægge .* ikke lukkede rum \(ikke tegnet\): Carport/);
});
test("hele vejen: billede → rum fra vægge → navne fra AI → model (i browseren; her uden billede bruges reserven)", async () => {
  const D = await import("../drawing-import.js"); let n = 0;
  const out = await D.traceFromImage(async () => (++n, "ingen json"), "x"); assert.equal(out, null); assert.ok(n >= 1);
});

// Renés plantegning (23. dec.): vinduer tegnet som et gråt bånd blev til døre, fed tekst og dørblade gav falske døre, og hoveddøren blev et vindue.
function tegning2() {
  const W = 600, H = 440, g = new Uint8Array(W * H).fill(255), box = (x0, y0, x1, y1, v) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * W + x] = v; };
  const skraa = (x0, y0, n, dx, dy, t = 5) => { for (let k = 0; k < n; k++) box(x0 + k * dx, y0 + k * dy, x0 + k * dx + t - 1, y0 + k * dy + t - 1, 20); };
  box(50, 50, 549, 389, 228);
  box(50, 50, 549, 59, 20); box(50, 380, 549, 389, 20); box(50, 50, 59, 389, 20); box(540, 50, 549, 389, 20);   // ydervægge (10 px)
  box(300, 50, 305, 389, 20); box(50, 215, 300, 220, 20);                                                       // indervægge
  // Vindue som bånd i sydvæggen: lysegråt bånd med en tynd streg i hver kant – midten er tom
  box(120, 380, 220, 389, 215); box(120, 381, 220, 382, 120); box(120, 387, 220, 388, 120);
  // Indvendig dør med dørblad (tyk skrå streg) i den vandrette indervæg
  box(150, 215, 200, 220, 228); skraa(152, 176, 34, 1, 1);
  // Hoveddør i nordvæggen: tærskel-streger som et vindue, men med dørblad
  box(400, 50, 450, 59, 228); box(400, 51, 450, 51, 120); box(400, 58, 450, 58, 120); skraa(400, 62, 36, 1, 1);
  // Fed tekst tæt på en væg (tykke, korte streger) – må ikke blive til en dør mellem teksten og væggen
  for (let x = 330; x < 400; x += 11) { box(x, 300, x + 3, 312, 30); box(x, 300, x + 8, 303, 30); }
  return { g, W, H };
}
test("døre og vinduer fra billedet: bånd-vinduer er vinduer, dørblad afgør døren, og tekst giver ingen dør", () => {
  const { g, W, H } = tegning2(), px = roomsFromPixels(g, W, H), o = px.openings;
  const ved = (x, y) => o.filter((q) => Math.abs(q.x - x) < 30 && Math.abs(q.y - y) < 12);
  assert.deepEqual(ved(170, 385).map((q) => q.kind), ["window"], "sydvinduet er ét vindue – ikke også en dør: " + JSON.stringify(ved(170, 385)));
  assert.deepEqual(ved(175, 217).map((q) => q.kind), ["door"], "den indvendige dør");
  assert.deepEqual(ved(425, 55).map((q) => q.kind), ["door"], "hoveddøren med tærskel-streger er en dør, fordi der står et dørblad: " + JSON.stringify(ved(425, 55)));
  assert.equal(o.length, 3, "ingen falske åbninger ved teksten eller dørbladene: " + JSON.stringify(o));
});

test("ligner billedet en plantegning? huse ja – foto og tekstside nej", async () => {
  const { planLikeness } = await import("../plan-pixels.js");
  // et lille hus: fire rum mellem tykke vægge på hvid baggrund
  const W = 400, H = 300, g = new Uint8Array(W * H).fill(250), box = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * W + x] = 20; };
  box(40, 40, 360, 48); box(40, 252, 360, 260); box(40, 40, 48, 260); box(352, 40, 360, 260); box(196, 40, 204, 260); box(40, 146, 360, 154);
  const p = planLikeness(g, W, H); assert.equal(p.plan, true, JSON.stringify(p)); assert.equal(p.rum, 4);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const foto = new Uint8Array(W * H); for (let i = 0; i < foto.length; i++) foto[i] = 60 + ((i % W) / W) * 120 + rnd() * 40;
  assert.equal(planLikeness(foto, W, H).plan, false);
  const side = new Uint8Array(W * H).fill(250); for (let y = 30; y < 270; y += 12) for (let x = 30; x < 370; x++) if (rnd() > 0.35) side[y * W + x] = 30;
  assert.equal(planLikeness(side, W, H).plan, false); assert.equal(planLikeness(null, 0, 0).plan, false);
});

test("indrammede kort på en liste er ikke sikkert en plantegning (ingen døre og vinduer)", async () => {
  const { planLikeness } = await import("../plan-pixels.js"); const W = 500, H = 700, g = new Uint8Array(W * H).fill(245);
  for (let k = 0; k < 5; k++) for (let y = 40 + k * 130; y < 150 + k * 130; y++) for (let x = 30; x < 470; x++) if (y < 44 + k * 130 || y > 145 + k * 130 || x < 34 || x > 465) g[y * W + x] = 40;
  assert.equal(planLikeness(g, W, H).sikker, false);
});

// ---------------- Præcis aflæsning (26. dec.) ----------------
// Et hus som de fleste plantegninger: TYKKE ydervægge (16 px) og TYNDE indervægge (6 px), en gang med vægge, der støder til (T-samlinger),
// døre tegnet med tyndt dørblad og bue, vinduer som tre tynde streger, et åbent hul uden dør og trykte arealer. 1 px = 20 mm.
function hus({ graa = false, maal = true } = {}) {
  const W = 700, H = 500, g = new Uint8Array(W * H).fill(255), v = graa ? 150 : 20, box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * W + x] = c; };
  const prik = (x, y) => box(Math.round(x), Math.round(y), Math.round(x) + 1, Math.round(y) + 1, 100);
  // dør: hul fra a til b langs væggen; blad fra hængslet vinkelret ud (dx, dy) og en kvart bue over til den anden karm
  const doer = (hx, hy, ax, ay, dx, dy, r) => { for (let k = 0; k <= r; k++) prik(hx + dx * k, hy + dy * k); for (let d = 0; d <= 90; d += 2) { const a = (d * Math.PI) / 180; prik(hx + ax * r * Math.cos(a) + dx * r * Math.sin(a), hy + ay * r * Math.cos(a) + dy * r * Math.sin(a)); } };
  box(50, 50, 649, 65, v); box(50, 434, 649, 449, v); box(50, 50, 65, 449, v); box(634, 50, 649, 449, v);   // ydervægge 16 px
  box(66, 200, 633, 205, v); box(66, 270, 633, 275, v);                                                       // gangens to vægge (6 px)
  box(250, 66, 255, 199, v); box(440, 66, 445, 199, v); box(350, 276, 355, 433, v);                           // vægge, der støder til gangen
  box(120, 200, 164, 205, 255); doer(120, 199, 1, 0, 0, -1, 44);       // dør til A: hængsel i venstre karm, slår op (nord)
  box(300, 200, 344, 205, 255); doer(344, 199, -1, 0, 0, -1, 44);      // dør til B: hængsel i højre karm, slår op
  box(500, 200, 544, 205, 255); doer(500, 199, 1, 0, 0, -1, 44);       // dør til C
  box(150, 270, 194, 275, 255); doer(194, 276, -1, 0, 0, 1, 44);       // dør til D: hængsel i højre karm, slår ned (syd)
  box(450, 270, 509, 275, 255);                                        // åbent hul til E (ingen dør)
  box(50, 216, 65, 260, 255); doer(66, 216, 0, 1, 1, 0, 44);           // hoveddør i vestvæggen: hængsel øverst, slår ind i gangen
  for (const [x0, x1, y0] of [[310, 389, 50], [120, 199, 50], [150, 249, 434], [420, 579, 434]]) { box(x0, y0, x1, y0 + 15, 255); for (const d of [1, 7, 14]) box(x0, y0 + d, x1, y0 + d + 1, 100); }   // vinduer: tre tynde streger
  box(90, 90, 150, 91, 110); box(90, 90, 91, 170, 110); box(150, 90, 151, 170, 110); box(90, 170, 150, 171, 110);   // en seng i tynd streg
  const rum = [["Værelse", 66, 66, 249, 199], ["Kontor", 256, 66, 439, 199], ["Soveværelse", 446, 66, 633, 199], ["Gang", 66, 206, 633, 269], ["Køkken", 66, 276, 349, 433], ["Stue", 356, 276, 633, 433]];
  const navne = { rum: rum.map(([navn, x0, y0, x1, y1]) => ({ navn, x: Math.round(((x0 + x1) / 2 / W) * 1000), y: Math.round(((y0 + y1) / 2 / H) * 1000), ...(maal ? { m2: (((x1 - x0 + 1) * (y1 - y0 + 1) * 400) / 1e6).toFixed(1).replace(".", ",") } : {}) })) };
  return { g, W, H, navne };
}
// hængslets plads og den side, døren slår ud til, som de står i modellen (mm, y opad)
const slagAf = (w, o) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, s = o.vend ? -1 : 1, h = o.hs ? o.pos + o.width / 2 : o.pos - o.width / 2; return { hx: w.x1 + ux * h, hy: w.y1 + uy * h, nx: uy * s, ny: -ux * s }; };
const doereI = (m) => m.walls.flatMap((w) => w.openings.filter((o) => o.type === "door").map((o) => ({ w, o, x: w.x1 + ((w.x2 - w.x1) * o.pos) / Math.hypot(w.x2 - w.x1, w.y2 - w.y1), y: w.y1 + ((w.y2 - w.y1) * o.pos) / Math.hypot(w.x2 - w.x1, w.y2 - w.y1) })));

test("tykke ydervægge og tynde indervægge: alle rum findes, og gangen deles ikke ved de vægge, der støder til den", () => {
  const { g, W, H } = hus(), px = roomsFromPixels(g, W, H);
  assert.equal(px.regions.length, 6, "seks rum (før: ét – indervæggene blev smidt væk som tynde streger): " + JSON.stringify(px.regions.map((r) => r.bbox)));
  assert.ok(px.Tint >= 5 && px.Tint <= 7, "tynd væg " + px.Tint);
  const gang = px.regions[px.label(350, 238)]; assert.deepEqual([gang.bbox.x0, gang.bbox.x1], [66, 634], "gangen er ét rum i hele husets længde");
  const d = px.openings.filter((o) => o.kind === "door"), v = px.openings.filter((o) => o.kind === "window");
  assert.equal(d.length, 6, "fem døre og ét åbent hul: " + JSON.stringify(d.map((o) => [Math.round(o.x), Math.round(o.y), o.leaf])));
  assert.equal(d.filter((o) => o.leaf).length, 5, "dørblad og bue fundet, selv om de er tegnet med tynde streger"); assert.equal(v.length, 4, "vinduer tegnet som tre tynde streger");
  assert.ok(v.every((o) => !o.vertical), "ingen vægkant er blevet til et vindue");
});
test("modellen er målt på billedet: vægge midt i de tegnede vægge, tykkelser, målestok fra trykte arealer, døres bredde og slag, vinduers bredde", () => {
  const { g, W, H, navne } = hus(), tr = labelRegions(roomsFromPixels(g, W, H), navne), m = traceToModel(tr, { aspect: W / H, furnish: false });
  assert.ok(m && m.meta.maaltPaaBilledet); assert.equal(m.meta.maalFra, "trykte mål"); assert.equal(detectRooms(m).length, 6);
  const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), bred = Math.max(...xs) - Math.min(...xs), dyb = Math.max(...ys) - Math.min(...ys);
  assert.ok(Math.abs(bred - 11680) <= 40 && Math.abs(dyb - 7680) <= 40, `huset er 11,68 × 7,68 m midt i ydervæggene: ${bred} × ${dyb}`);
  const tyk = (t) => [...new Set(m.walls.filter((w) => w.type === t).map((w) => w.thickness))];
  assert.ok(tyk("ext").every((t) => Math.abs(t - 320) <= 20) && tyk("int").every((t) => Math.abs(t - 120) <= 20), `ydervæg 320 og indervæg 120 mm: ${tyk("ext")} / ${tyk("int")}`);
  // …og opbygningen er valgt, så lagene tilsammen har den tegnede tykkelse (ellers lagde Tegning sin standardvæg på 398 mm ind)
  assert.equal(m.build.ext, "hulmur"); assert.equal(thicknessOf(layersOf(m.build, "ext")), tyk("ext")[0]); assert.ok(Math.abs(thicknessOf(layersOf(m.build, "int")) - 120) <= 8);
  assert.deepEqual(applyBuild(m, {}).walls.map((w) => w.thickness), m.walls.map((w) => w.thickness), "Tegning ændrer ikke tykkelserne, når huset åbnes");
  assert.ok(m.walls.some((w) => w.type === "int" && Math.abs(w.y1 - w.y2) < 1 && Math.abs(Math.max(...ys) - w.y1 - (203 - 58) * 20) <= 30), "gangens nordvæg ligger 2,90 m fra ydervæggens midte");
  const d = doereI(m), x0 = Math.min(...xs), y1 = Math.max(...ys), ved = (px, py) => d.find((q) => Math.hypot(q.x - x0 - (px - 58) * 20, y1 - q.y - (py - 58) * 20) < 250);
  assert.equal(d.length, 6); assert.equal(d.filter((q) => q.o.open).length, 1, "hullet uden dør er en åben passage"); assert.equal(d.filter((q) => q.o.gaet).length, 0, "ingen gættede døre");
  const A = ved(142, 203), B = ved(322, 203), D = ved(172, 273), F = ved(58, 238); assert.ok(A && B && D && F, "dørene sidder, hvor de er tegnet");
  assert.ok(Math.abs(A.o.width - 900) <= 40 && Math.abs(F.o.width - 900) <= 40, `dørhullet er 0,90 m: ${A.o.width}, ${F.o.width}`);
  const sA = slagAf(A.w, A.o), sB = slagAf(B.w, B.o), sD = slagAf(D.w, D.o), sF = slagAf(F.w, F.o);
  assert.ok(sA.ny > 0.9 && sA.hx < A.x, "dør A: hængsel i vestkarmen, slår mod nord"); assert.ok(sB.ny > 0.9 && sB.hx > B.x, "dør B: hængsel i østkarmen, slår mod nord");
  assert.ok(sD.ny < -0.9 && sD.hx > D.x, "dør D: hængsel i østkarmen, slår mod syd"); assert.ok(sF.nx > 0.9 && sF.hy > F.y, "hoveddøren: hængsel i nordkarmen, slår ind i gangen");
  const v = m.walls.flatMap((w) => w.openings.filter((o) => o.type === "window")); assert.equal(v.length, 4, "kun de fire tegnede vinduer – ingen gættede");
  assert.deepEqual(v.map((o) => Math.round(o.width / 100) * 100).sort((a, b) => a - b), [1600, 1600, 2000, 3200]); assert.match(traceSummary(m, tr), /målt direkte på billedets vægge – også vægtykkelser, dørenes bredde og slag og vinduernes bredde/);
});
test("uden trykte mål sættes målestokken efter dørenes bredde, og grå vægge læses også", () => {
  const u = hus({ maal: false }), mu = traceToModel(labelRegions(roomsFromPixels(u.g, u.W, u.H), u.navne), { aspect: u.W / u.H, furnish: false });
  assert.equal(mu.meta.maalFra, "dørenes bredde"); const xs = mu.walls.flatMap((w) => [w.x1, w.x2]), bred = Math.max(...xs) - Math.min(...xs); assert.ok(Math.abs(bred - 11680) / 11680 < 0.04, "inden for 4 %: " + bred);
  assert.match(traceSummary(mu, { pixel: true }), /anslået ud fra dørenes bredde/);
  const gr = hus({ graa: true }), px = roomsFromPixels(gr.g, gr.W, gr.H); assert.equal(px.regions.length, 6, "grå vægge"); assert.equal(px.openings.filter((o) => o.kind === "door" && o.leaf).length, 5);
});
test("et skævt billede rettes op, før væggene måles", async () => {
  const { retOp, drejNavne } = await import("../plan-pixels.js"), { g, W, H, navne } = hus(), a = (2 * Math.PI) / 180, skaev = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dx = x - W / 2, dy = y - H / 2, sx = Math.round(dx * Math.cos(a) - dy * Math.sin(a) + W / 2), sy = Math.round(dx * Math.sin(a) + dy * Math.cos(a) + H / 2); if (sx >= 0 && sy >= 0 && sx < W && sy < H) skaev[y * W + x] = g[sy * W + sx]; }
  assert.equal(retOp(g, W, H).vinkel, 0, "et lige billede røres ikke");
  const ret = retOp(skaev, W, H); assert.ok(Math.abs(Math.abs(ret.vinkel) - 2) <= 0.2, "fundet vinkel: " + ret.vinkel);
  const px = roomsFromPixels(ret.gray, W, H); assert.equal(px.regions.length, 6); assert.ok(px.openings.filter((o) => o.kind === "door").length >= 5);
  // AI'en peger på det skæve billede; punkterne flyttes med over i det rettede
  const skaevNavne = { rum: navne.rum.map((r) => { const dx = (r.x / 1000) * W - W / 2, dy = (r.y / 1000) * H - H / 2; return { ...r, x: ((dx * Math.cos(-a) - dy * Math.sin(-a) + W / 2) / W) * 1000, y: ((dx * Math.sin(-a) + dy * Math.cos(-a) + H / 2) / H) * 1000 }; }) };
  const tr = labelRegions(px, drejNavne(skaevNavne, ret, W, H)); assert.deepEqual([...new Set(tr.rum.map((r) => r.navn))].sort(), ["Gang", "Kontor", "Køkken", "Soveværelse", "Stue", "Værelse"]); assert.equal(tr.tabt.length, 0);
});

// Byggesagstegninger: væggene er to tynde streger (evt. skraveret), ikke fyldte. Her laves hus() om: kun væggens omrids på 2 px bliver stående.
function dobbelt({ skraver = false } = {}) {
  const h = hus(), { g, W, H } = h, vaeg = (x, y) => x >= 0 && y >= 0 && x < W && y < H && g[y * W + x] === 20, ud = new Uint8Array(g);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (vaeg(x, y) && vaeg(x - 2, y) && vaeg(x + 2, y) && vaeg(x, y - 2) && vaeg(x, y + 2) && vaeg(x - 2, y - 2) && vaeg(x + 2, y + 2) && vaeg(x - 2, y + 2) && vaeg(x + 2, y - 2)) ud[y * W + x] = skraver && (x + y) % 8 === 0 ? 110 : 255;
  return { ...h, g: ud };
}
test("vægge tegnet som to tynde streger (også skraverede) læses som vægge: samme hus, samme døre og vinduer", async () => {
  const { fyldDobbelt } = await import("../plan-pixels.js");
  for (const skraver of [false, true]) {
    const { g, W, H, navne } = dobbelt({ skraver }), px = roomsFromPixels(g, W, H); assert.ok(px.dobbeltstreg, "genkendt som dobbeltstreg");
    assert.equal(px.regions.length, 6, `seks rum (skravering: ${skraver}): ` + JSON.stringify(px.regions.map((r) => r.bbox)));
    assert.equal(px.openings.filter((o) => o.kind === "door" && o.leaf).length, 5); assert.equal(px.openings.filter((o) => o.kind === "window").length, 4);
    const m = traceToModel(labelRegions(px, navne), { aspect: W / H, furnish: false }), xs = m.walls.flatMap((w) => [w.x1, w.x2]), bred = Math.max(...xs) - Math.min(...xs);
    assert.ok(Math.abs(bred - 11680) <= 60, "bredden midt i ydervæggene: " + bred); assert.ok(m.walls.filter((w) => w.type === "ext").every((w) => Math.abs(w.thickness - 320) <= 30), "ydervæggens tykkelse er afstanden mellem stregerne");
  }
  const f = hus(); assert.equal(fyldDobbelt(f.g, f.W, f.H), null, "fyldte vægge røres ikke");
  const tomt = new Uint8Array(400 * 300).fill(255); for (let y = 40; y < 260; y += 12) for (let x = 40; x < 360; x++) tomt[y * 400 + x] = 60;   // en linjeret side
  assert.ok(!(roomsFromPixels(tomt, 400, 300)?.regions.length >= 3), "linjeret papir er ikke et hus");
});
