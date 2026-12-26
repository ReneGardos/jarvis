import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../cad-edit.js";
import { detectRooms } from "../cad-plan.js";
import { validateModel } from "../cad.js";
import { aendring, naesteSkridt, naesteMedAI } from "../cad-naeste.js";
import { genkend, udfoer, forenkl } from "../cad-pen.js";
import { fangMere, skaeringer } from "../cad-fang.js";

const tom = () => ({ name: "Test", wallHeight: 2600, walls: [], labels: [], roof: { type: "gable", pitch: 25 } });
const hus = () => E.addRect(tom(), [0, 0], [10000, 8000], "ext");
const delt = () => E.addWall(hus(), [5000, 0], [5000, 8000], "int");
const doere = (m) => m.walls.reduce((n, w) => n + (w.openings || []).filter((o) => o.type === "door").length, 0);
const vinduer = (m) => m.walls.reduce((n, w) => n + (w.openings || []).filter((o) => o.type === "window").length, 0);
// En rystet håndtegnet streg mellem punkter
const streg = (pkt, ryst = 40, trin = 120) => { const ud = []; let s = 7; const r = () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 2 * ryst; }; for (let i = 1; i < pkt.length; i++) { const [a, b] = [pkt[i - 1], pkt[i]], n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / trin)); for (let k = 0; k <= n; k++) ud.push([a[0] + ((b[0] - a[0]) * k) / n + r(), a[1] + ((b[1] - a[1]) * k) / n + r()]); } return ud; };

test("næste skridt: tom tegning foreslår et hus, og forslaget giver et lukket rum", () => {
  const f = naesteSkridt(tom()); assert.equal(f[0].id, "start-hus");
  const m = f[0].brug(tom()); assert.equal(m.walls.length, 4); assert.equal(detectRooms(m).length, 1); assert.ok(validateModel(m).ok);
});
test("næste skridt: midt i en række vægge lukkes rummet med ét tryk – også når der mangler to vægge", () => {
  let m = E.addWall(tom(), [0, 0], [6000, 0], "ext"); m = E.addWall(m, [6000, 0], [6000, 4000], "ext");
  const to = naesteSkridt(m, { tool: "ext", start: [6000, 4000], chainStart: [0, 0] });
  assert.equal(to.length, 1); assert.equal(to[0].id, "luk"); assert.equal(to[0].linjer.length, 2);
  assert.deepEqual(to[0].linjer[0][1], [0, 4000], "hjørnet går videre, ikke tilbage hen over den sidste væg");
  const lukket = to[0].brug(m); assert.equal(lukket.walls.length, 4); assert.equal(detectRooms(lukket).length, 1);
  m = E.addWall(m, [6000, 4000], [0, 4000], "ext");
  const en = naesteSkridt(m, { tool: "ext", start: [0, 4000], chainStart: [0, 0] });
  assert.equal(en[0].linjer.length, 1); assert.equal(detectRooms(en[0].brug(m)).length, 1);
  assert.equal(naesteSkridt(m, { tool: "ext", start: [0, 0], chainStart: [0, 0] }).length, 0, "ingen forslag, når man står på startpunktet");
  const en1 = E.addWall(tom(), [0, 0], [5000, 0], "ext");
  assert.equal(naesteSkridt(en1, { tool: "ext", start: [5000, 0], chainStart: [0, 0] }).length, 0, "én væg: vejen tilbage ville ligge oven på væggen selv");
});
test("næste skridt: rum uden dør får et dørforslag, og rum uden lys får et vindue, der dækker 10 %", () => {
  const m = delt(), f = naesteSkridt(m, { maks: 6 });
  const d = f.find((q) => q.id.startsWith("doer-")); assert.ok(d, "dørforslag: " + f.map((q) => q.id).join(","));
  const m2 = d.brug(m); assert.equal(doere(m2), 1); assert.equal(doere(m), 0, "den oprindelige tegning er urørt");
  const l = naesteSkridt(m2, { maks: 6 }).find((q) => q.id.startsWith("lys-")); assert.ok(l, "vinduesforslag"); assert.match(l.hvorfor, /m² glas/);
  let m3 = l.brug(m2); assert.equal(vinduer(m3), 1);
  // 40 m² gulv kræver ca. 4 m² glas: forslaget bliver ved, til der er nok – og forsvinder så
  for (let n = 0; n < 4; n++) { const igen = naesteSkridt(m3, { maks: 6 }).find((q) => q.id === l.id); if (!igen) break; m3 = igen.brug(m3); }
  assert.ok(!naesteSkridt(m3, { maks: 6 }).some((q) => q.id === l.id), "forslaget forsvinder, når rummet har lys nok"); assert.ok(vinduer(m3) >= 2);
});
test("næste skridt: et hul mellem to vægender lukkes, og en løs ende kan forlænges", () => {
  let m = tom(); for (const [a, b] of [[[0, 0], [8000, 0]], [[8000, 0], [8000, 6000]], [[8000, 6000], [0, 6000]], [[0, 6000], [0, 2000]]]) m = E.addWall(m, a, b, "ext");
  const f = naesteSkridt(m).find((q) => q.id.startsWith("hul-") || q.id.startsWith("forl-")); assert.ok(f, "forslag om hullet");
  assert.equal(detectRooms(f.brug(m)).length, 1);
  const m2 = E.addWall(hus(), [4000, 8000], [4000, 3000], "int"), g = naesteSkridt(m2).find((q) => q.id.startsWith("forl-")); assert.ok(g); assert.match(g.tekst, /3,00? m/);
  assert.equal(detectRooms(g.brug(m2)).length, 2);
});
test("næste skridt efter et vindue: midt i væggen, og ét mere magen til", () => {
  const fra = hus(), til = E.addOpening(fra, 0, 2000, "window"), s = aendring(fra, til);
  assert.deepEqual(s, { slags: "aabning", i: 0, j: 0 });
  const f = naesteSkridt(til, { sidste: s, maks: 8 }), midt = f.find((q) => q.id === "midt-0"), magen = f.find((q) => q.id === "magen-0");
  assert.equal(midt.brug(til).walls[0].openings[0].pos, 5000);
  const to = magen.brug(til).walls[0].openings; assert.equal(to.length, 2); assert.equal(to[1].pos, 8000);
  const j = naesteSkridt(magen.brug(til), { sidste: { slags: "aabning", i: 0, j: 1 }, maks: 8 }).find((q) => q.id === "jaevnt-0");
  assert.deepEqual(j.brug(magen.brug(til)).walls[0].openings.map((o) => o.pos), [3333, 6667]);
  assert.deepEqual(aendring(tom(), E.addWall(tom(), [0, 0], [3000, 0])), { slags: "vaeg", i: 0 });
});
test("næste skridt med AI: kun forslag, der kan udføres, kommer med – og modellen finder ikke selv på mål", async () => {
  const m = delt(), svar = JSON.stringify({ forslag: [{ tekst: "Sæt et vindue i rummet mod syd", aendringer: [{ op: "vindue", rum: "Rum 1", side: "syd", bredde: 1500 }] }, { tekst: "Byg en pool", aendringer: [{ op: "findes_ikke" }] }, { tekst: "", aendringer: [] }] });
  const f = await naesteMedAI(async () => "Her er mit svar: " + svar, m);
  assert.equal(f.length, 1); assert.ok(f[0].ai); assert.equal(vinduer(f[0].brug(m)), 1);
  assert.deepEqual(await naesteMedAI(async () => "vrøvl", m), []);
});

test("pen: en rystet streg bliver en lige væg – ydervæg på tom tegning, indervæg inde i huset", () => {
  const g = genkend(streg([[130, 80], [5960, 210]]), tom(), { px: 10 });
  assert.equal(g.slags, "vaeg"); assert.equal(g.type, "ext"); assert.equal(g.a[1], g.b[1], "vandret"); assert.ok(Math.abs(g.b[0] - g.a[0] - 5850) < 200);
  const h = hus(), i = genkend(streg([[4020, 90], [3950, 7930]]), h, { px: 10 });
  assert.equal(i.slags, "vaeg"); assert.equal(i.type, "int"); assert.deepEqual([i.a[1], i.b[1]].sort((a, b) => a - b), [0, 8000], "enderne lander præcist på ydervæggene");
  const r = udfoer(h, i); assert.equal(detectRooms(r.m).length, 2); assert.match(r.tekst, /Indervæg 8,0 m/);
});
test("pen: streg med knæk bliver vægge i træk, og en runding bliver et rum", () => {
  const g = genkend(streg([[0, 0], [6000, 60], [6050, 4000]]), tom(), { px: 10 });
  assert.equal(g.slags, "kaede"); assert.equal(g.pts.length, 3); assert.equal(udfoer(tom(), g).m.walls.length, 2);
  const lukket = genkend(streg([[0, 0], [6000, 0], [6000, 4000], [0, 4000], [80, 150]]), tom(), { px: 10 });
  assert.ok(lukket.slags === "rum" || lukket.lukket, lukket.slags); assert.equal(detectRooms(udfoer(tom(), lukket).m).length, 1);
  // En cirkel-agtig runding inde i huset = et rum med indervægge
  const rund = []; for (let a = 0; a <= 6.4; a += 0.15) rund.push([3000 + 1500 * Math.cos(a), 4000 + 1200 * Math.sin(a)]);
  const k = genkend(rund, hus(), { px: 10 }); assert.equal(k.slags, "rum"); assert.equal(k.type, "int");
  assert.match(udfoer(hus(), k).tekst, /Rum 3,0 × 2,4 m/);
});
test("pen: kort streg på tværs af en væg er en dør, streg langs væggen er et vindue", () => {
  const m = delt();
  const d = genkend(streg([[4500, 3000], [5500, 3040]], 20), m, { px: 10 }); assert.equal(d.slags, "doer"); assert.equal(d.i, 4); assert.ok(Math.abs(d.pos - 3000) < 100);
  assert.equal(doere(udfoer(m, d).m), 1);
  const v = genkend(streg([[2000, 30], [3500, -40]], 20), m, { px: 10 }); assert.equal(v.slags, "vindue"); assert.equal(v.i, 0); assert.equal(v.bredde, 1500);
  const r = udfoer(m, v); assert.equal(r.m.walls[0].openings[0].width, 1500); assert.match(r.tekst, /Vindue 150 cm/);
});
test("pen: kruseduller sletter det, de dækker – et vindue før væggen", () => {
  const m = delt(), krus = (x0, x1, y) => streg([[x0, y - 300], [x1, y + 300], [x0, y + 250], [x1, y - 280], [x0, y - 200], [x1, y + 260]], 10);
  const g = genkend(krus(4600, 5400, 4000), m, { px: 10 }); assert.equal(g.slags, "slet"); assert.deepEqual(g.vaegge, [4]);
  assert.equal(udfoer(m, g).m.walls.length, 4);
  const mv = E.addOpening(m, 0, 3000, "window"), g2 = genkend(krus(2500, 3500, 0), mv, { px: 10 });
  assert.deepEqual(g2.aabninger, [[0, 0]]); assert.equal(g2.vaegge.length, 0);
  const r = udfoer(mv, g2); assert.equal(vinduer(r.m), 0); assert.equal(r.m.walls.length, 5); assert.match(r.tekst, /1 åbning slettet/);
  assert.equal(genkend(krus(20000, 21000, 20000), m, { px: 10 }), null, "kruseduller i det tomme gør ingenting");
});
test("pen: en prik eller et lille ryk forstås ikke, og fejl siges i klar tekst", () => {
  assert.equal(genkend([[0, 0], [20, 10]], tom(), { px: 10 }), null);
  assert.throws(() => udfoer(tom(), null), /forstod jeg ikke/);
  assert.equal(forenkl(streg([[0, 0], [5000, 0]], 30), 100).length, 2);
});

test("fang: skæring mellem vægge, vinkelret fra startpunktet og flugt med et hjørne", () => {
  let m = E.addWall(tom(), [0, 3000], [9000, 3000], "int"); m = E.addWall(m, [4000, 0], [4000, 7000], "int");
  assert.deepEqual(skaeringer(m), [[4000, 3000]]);
  assert.deepEqual(fangMere([4100, 2950], m, { tol: 200 }), { p: [4000, 3000], kind: "kryds", spor: [] });
  const v = fangMere([6100, 3100], m, { tol: 200, fra: [6000, 6000] }); assert.equal(v.kind, "vinkelret"); assert.deepEqual(v.p, [6000, 3000]);
  const s = fangMere([8950, 6950], m, { tol: 200 }); assert.equal(s.kind, "spor"); assert.deepEqual(s.p, [9000, 7000]); assert.equal(s.spor.length, 2);
  assert.equal(fangMere([20000, 20000], m, { tol: 200 }), null);
  assert.equal(fangMere([8950, 6950], m, { tol: 200, spor: false }), null);
});

test("næste skridt: rum uden navn får et gæt efter størrelsen, og et navngivet tomt rum kan indrettes", () => {
  let m = E.addOpening(delt(), 4, 4000, "door", { width: 900 });   // to rum på 40 m² med dør imellem
  const n = naesteSkridt(m, { maks: 8 }).filter((q) => q.id.startsWith("navn-"));
  assert.equal(n.length, 2); assert.equal(n[0].tekst, "Kald rummet Stue");
  m = n[0].brug(m); assert.equal(m.labels.length, 1);
  const n2 = naesteSkridt(m, { maks: 8 }); assert.equal(n2.find((q) => q.id.startsWith("navn-")).tekst, "Kald rummet Alrum", "huset har allerede en stue");
  const lille = E.addWall(E.addWall(hus(), [2000, 0], [2000, 2200], "int"), [0, 2200], [2000, 2200], "int");
  assert.ok(naesteSkridt(lille, { maks: 8 }).some((q) => q.tekst === "Kald rummet Bad"), "4,4 m² ligner et bad");
  const i = n2.find((q) => q.id === "indret-Stue"); assert.ok(i, "indret: " + n2.map((q) => q.id).join(",")); assert.match(i.hvorfor, /møbler/);
  const m3 = i.brug(m); assert.ok(m3.items.length > 0); assert.ok(!naesteSkridt(m3, { maks: 8 }).some((q) => q.id === "indret-Stue"));
});
test("vaner: det, du bruger, kommer først – det, du altid afviser, forsvinder – men huller og 'luk rummet' bliver", async () => {
  const { laer, ranger, regel } = await import("../cad-naeste.js");
  assert.equal(regel("doer-Stue"), "doer");
  let v = {}; for (let i = 0; i < 3; i++) v = laer(v, "navn-1-2", false); v = laer(v, "lys-Stue", true); v = laer(v, "hul-1-2", false); v = laer(v, "hul-1-2", false); v = laer(v, "hul-3-4", false);
  assert.deepEqual(v, { navn: [0, 3], lys: [1, 0], hul: [0, 3] });
  const F = [{ id: "navn-5-5" }, { id: "doer-Bad" }, { id: "lys-Bad" }, { id: "hul-0-1" }];
  assert.deepEqual(ranger(F, v).map((f) => f.id), ["hul-0-1", "lys-Bad", "doer-Bad"]);
  assert.deepEqual(ranger(F, {}).map((f) => f.id), ["hul-0-1", "navn-5-5", "doer-Bad", "lys-Bad"], "uden vaner: huller først, ellers som de kom");
  assert.deepEqual(ranger(F, laer(v, "navn-9-9", true)).map((f) => f.id).includes("navn-5-5"), true, "bruger man reglen én gang, kommer den igen");
});
test("lagvisninger: faste sæt, genkendelse af det aktive, og egne visninger", async () => {
  const L = await import("../cad-lag.js"), alt = Object.fromEntries(L.LAG.map((k) => [k, true]));
  assert.deepEqual(L.VISNINGER.map((v) => v.id), ["alt", "myndighed", "arbejde", "indretning", "rent"]);
  assert.equal(L.aktiv(alt), "alt");
  const my = L.brug({ ...alt, ark: true, photo: false }, "myndighed"); assert.equal(my.vis, "maal");
  assert.deepEqual([my.lag.dims, my.lag.rooms, my.lag.items, my.lag.axes, my.lag.ark], [true, true, false, false, true], "møbler og akser fra; grunden røres ikke");
  assert.equal(L.aktiv(my.lag), "myndighed"); assert.equal(L.aktiv({ ...my.lag, grid: true }), null, "selv ændret = ingen fast visning");
  assert.equal(L.brug(alt, "rent").lag.dims, false);
  let egne = L.gem([], "El-plan", { ...my.lag, tags: true }, "teknisk"); assert.equal(egne[0].id, "egen-el-plan"); assert.match(egne[0].hvad, /Mærker/);
  assert.equal(L.aktiv({ ...my.lag, tags: true }, egne), "egen-el-plan"); assert.equal(L.brug(alt, "egen-el-plan", egne).vis, "teknisk");
  egne = L.gem(egne, "el-plan", alt); assert.equal(egne.length, 1, "samme navn overskriver");
  assert.throws(() => L.gem(egne, "Rent", alt), /fast visning/); assert.throws(() => L.gem(egne, " ", alt), /navn/); assert.throws(() => L.brug(alt, "findes-ikke"), /findes ikke/);
  assert.deepEqual(L.slet(egne, "egen-el-plan"), []);
});
test("fang: skæringerne regnes kun én gang pr. tegning", () => {
  const m = E.addWall(E.addWall(tom(), [0, 3000], [9000, 3000], "int"), [4000, 0], [4000, 7000], "int");
  assert.equal(skaeringer(m), skaeringer(m)); assert.notEqual(skaeringer(m), skaeringer(structuredClone(m)));
});

test("skrå vægge: addWall beholder vinklen, når det er slået til – ellers lægges væggen stadig lige", () => {
  const lige = E.addWall(tom(), [0, 0], [3000, 2000]).walls[0]; assert.equal(lige.y2, 0, "som før: vandret");
  const skraa = E.addWall(tom(), [0, 0], [3000, 2000], "ext", undefined, { skraa: true }).walls[0]; assert.deepEqual([skraa.x2, skraa.y2], [3000, 2000]);
  assert.throws(() => E.addWall(tom(), [0, 0], [50, 50], "ext", undefined, { skraa: true }), /mindst/);
});
test("polar sporing: tæt på en hel vinkel låses retningen og længden rundes; ellers er vinklen fri", async () => {
  const { polar } = await import("../cad-fang.js");
  const a = polar([0, 0], [2950, 3060]); assert.equal(a.laast, true); assert.equal(a.vinkel, 45); assert.ok(Math.abs(a.p[0] - a.p[1]) < 0.2); assert.ok(Math.abs(Math.hypot(...a.p) - 4250) < 1);
  assert.deepEqual(polar([1000, 1000], [5003, 1040]).p, [5000, 1000], "næsten vandret bliver vandret");
  const f = polar([0, 0], [4000, 1500]); assert.equal(f.laast, false); assert.equal(f.vinkel, 20.6); assert.deepEqual(f.p, [4000, 1500]);
  assert.equal(polar([0, 0], [0, -3000]).vinkel, 270);
});
test("skrå vægge med pen, i 'luk rummet', i forslag om lys og i tjeklisten", async () => {
  const skraaStreg = streg([[500, 500], [3500, 3500]], 30);
  const u = genkend(skraaStreg, tom(), { px: 10 }); assert.ok(u.a[0] === u.b[0] || u.a[1] === u.b[1], "uden skrå vægge rettes stregen til en akse");
  const g = genkend(skraaStreg, tom(), { px: 10, skraa: true }); assert.equal(g.skraa, true); assert.ok(Math.abs((g.b[1] - g.a[1]) - (g.b[0] - g.a[0])) < 2, "45°");
  const w = udfoer(tom(), g).m.walls[0]; assert.ok(Math.abs(w.x2 - w.x1) > 2500 && Math.abs(w.y2 - w.y1) > 2500);
  assert.equal(genkend(streg([[0, 0], [5000, 150]]), tom(), { px: 10, skraa: true }).skraa, undefined, "en næsten vandret streg er stadig vandret");
  // Luk rummet: med skrå vægge går den sidste væg lige hjem
  let m = E.addWall(tom(), [0, 0], [6000, 0], "ext"); m = E.addWall(m, [6000, 0], [6000, 4000], "ext");
  const luk = naesteSkridt(m, { tool: "ext", start: [6000, 4000], chainStart: [0, 0], skraa: true })[0]; assert.equal(luk.linjer.length, 1);
  const tre = luk.brug(m); assert.equal(tre.walls.length, 3); assert.equal(detectRooms(tre).length, 1, "en trekant er et rum");
  // Et vindue i en skrå ydervæg tæller som rummets glas
  const W = (x1, y1, x2, y2, type = "ext") => ({ x1, y1, x2, y2, type, thickness: type === "ext" ? 300 : 108, openings: [] });
  const hus8 = { ...tom(), walls: [W(0, 0, 3000, 0), W(3000, 0, 5000, 2000), W(5000, 2000, 5000, 4000), W(5000, 4000, 0, 4000), W(0, 4000, 0, 0)], labels: [{ x: 2000, y: 2000, text: "Stue" }] };
  hus8.walls[0].openings.push({ type: "door", pos: 1500, width: 900, height: 2100, sill: 0 });
  const foer = naesteSkridt(hus8, { maks: 8 }).find((q) => q.id === "lys-Stue"); assert.ok(foer, "uden vindue mangler stuen lys");
  hus8.walls[1].openings.push({ type: "window", pos: 1400, width: 1800, height: 1300, sill: 800 });
  assert.ok(!naesteSkridt(hus8, { maks: 8 }).some((q) => q.id === "lys-Stue"), "2,3 m² glas i den skrå væg er nok til 18 m²");
  const { myndighedsTjek } = await import("../myndighed.js");
  const p = myndighedsTjek(hus8).find((q) => q.id === "skraavaeg"); assert.equal(p.level, "warn"); assert.match(p.text, /1 væg er ikke vandret eller lodret/);
  assert.ok(!myndighedsTjek(hus()).some((q) => q.id === "skraavaeg"));
});
