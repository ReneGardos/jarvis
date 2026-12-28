import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../indret-auto.js";
import * as D from "../del-rum.js";
import * as F from "../finishes.js";
import * as L from "../lofte.js";
import { FAM, dele, nyFam } from "../familier.js";
import { kasser } from "../omraade.js";
import { husFraTekst } from "../arkitekt-ord.js";
import { editWithAI, looksLikeEdit } from "../cad-ops.js";
import { validateModel } from "../cad.js";
import { traceToModel } from "../plan-trace.js";
import { fotoScene } from "../foto-blender.js";
import { HUS } from "./plantrace.test.js";

const tom = (m) => ({ ...m, items: (m.items || []).filter((t) => t.type === "trappe") }), HUSE = { rene: tom(traceToModel(HUS, { aspect: 1300 / 1390 })), lille: tom(husFraTekst("Tegn et hus på 90 m² med to værelser").m), stort: tom(husFraTekst("Tegn et hus på 200 m² med fire værelser, kontor og to bade").m) };
const over = (a, b) => a.x0 < b.x1 - 45 && a.x1 > b.x0 + 45 && a.y0 < b.y1 - 45 && a.y1 > b.y0 + 45, tung = (t) => !/^(taeppe|pendel|gulvlampe)$/.test(t.type) && t.fam !== "gardin", noAI = async () => { throw new Error("AI må ikke kaldes"); };

test("hele huset: hvert rum får det, det skal bruge, intet står oven i andet, og man kan komme fra dør til dør", () => {
  for (const [n, m0] of Object.entries(HUSE)) for (const stil of Object.keys(F.STILE)) { const u = A.indretHus(m0, { stil, hjem: { ...A.HJEM, barn: 1, teen: 1 } }), R = F.roomsOf(u.m); assert.equal(u.m.finish.stil, stil); assert.equal(u.m.walls, u.m.walls); assert.deepEqual(u.m.walls, m0.walls, "væggene røres ikke");
    const T = u.m.items.filter(tung); T.forEach((a, i) => T.slice(i + 1).forEach((b) => assert.ok(!kasser(a).some((p) => kasser(b).some((q) => over(p, q))), `${n} ${stil}: ${a.navn || a.type} står i ${b.navn || b.type}`)));
    for (const r of R) { const i = u.m.items.filter((t) => t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1), har = (re) => i.some((t) => re.test(`${t.fam || ""} ${t.type}`)), sl = A.slagsAf(r.name); if (sl === "bad" || sl === "wc") assert.ok(har(/toilet/), `${n}: ${r.name} uden toilet`); if (sl === "sove") assert.ok(har(/seng/), r.name); if (sl === "koekken" || sl === "alrum") assert.ok(har(/koekken/), r.name); if (sl === "stue") assert.ok(har(/sofa/), r.name); const g = A.gang(u.m, r); if (g.doere && i.length) assert.ok(g.naaet >= Math.min(g.doere, 1), `${n}: ${r.name}`); } } });
test("hvem bor her: værelserne fordeles efter børn, og et valgt formål gælder", () => {
  const m = HUSE.stort, R = F.roomsOf(m), V = (h, b) => Object.fromEntries(A.fordelRum(R, { ...A.HJEM, ...h }, b)); assert.deepEqual(Object.values(V({ teen: 1, barn: 1, baby: 1 })).sort(), ["baby", "barn", "teen"]); assert.ok(Object.values(V({ teen: 1, motion: true })).includes("motion"));
  const b = V({ barn: 1 }, { "Værelse 2": "kontor" }); assert.equal(b["Værelse 2"], "kontor"); assert.ok(Object.values(b).includes("barn")); const u = A.indretHus(m, { hjem: { ...A.HJEM, baby: 1, barn: 1, teen: 1 } }); assert.ok(u.m.items.some((t) => t.fam === "tremmeseng") && u.m.items.some((t) => t.fam === "boerneseng")); assert.deepEqual(A.hjemOf(u.m).baby, 1); });
test("forslag til ét rum: flere forskellige, bedste først, og kun det rum ændres", () => {
  const m = A.indretHus(HUSE.stort).m, B = A.rumForslag(m, "Stue", { antal: 6 }); assert.ok(B.length >= 4); assert.equal(new Set(B.map((b) => b.id)).size, B.length); for (let i = 1; i < B.length; i++) assert.ok(B[i - 1].p >= B[i].p); const r = F.roomsOf(m).find((x) => x.name === "Stue"), n = A.brugBud(m, "Stue", B[2]), ude = (q) => q.items.filter((t) => !(t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1)); assert.deepEqual(ude(n), ude(m)); assert.equal(A.nuI(n, r), B[2].id); assert.ok(!A.egneI(n, r)); assert.ok(B.some((b) => b.zoner >= 2), "det store rum deles i zoner"); });
test("egne møbler bliver stående, når rummet skal beholdes", () => { const m = HUSE.stort, r = F.roomsOf(m).find((x) => x.name === "Stue"), n = { ...m, items: [{ id: "min", type: "sofa", w: 2400, d: 900, rot: 0, x: (r.bbox.x0 + r.bbox.x1) / 2, y: (r.bbox.y0 + r.bbox.y1) / 2 }] }; assert.ok(A.egneI(n, r)); const u = A.indretHus(n, { behold: ["Stue"] }); assert.deepEqual(u.m.items.filter((t) => t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1).map((t) => t.id), ["min"]); });
test("del et rum: væg og dør, begge rum kan nås, navne bevares, og et opholdsrum får vindue", () => {
  for (const [rum, id] of [["Stue", "kontor"], ["Stue", "vaer"], ["Køkken-alrum", "bad"]]) { const m = HUSE.stort, S = D.delForslag(m, rum, { slags: id }); assert.ok(S.length >= 2, `${rum} ${id}`); for (const x of S) { const R = F.roomsOf(x.m); assert.equal(R.length, F.roomsOf(m).length + 1); assert.ok(validateModel(x.m).ok); assert.ok(R.some((r) => r.name === rum), "det gamle navn er der stadig"); assert.ok(!R.some((r) => r.name === "Rum")); for (const navn of [x.navn, x.restNavn]) { const r = R.find((q) => q.name === navn); assert.ok(r, navn); assert.ok(A.doereTil(x.m, r).length, `${navn} kan ikke nås`); } if (id !== "bad") assert.ok(A.vinduerI(x.m, R.find((q) => q.name === x.navn)).length); } assert.ok(D.faerdig(S[0]).items.length >= 3); }
  assert.deepEqual(D.delForslag(HUSE.stort, "Entré", { slags: "sove" }), []); });
test("læg sammen og skil af", () => {
  const m = HUSE.stort, a = F.roomsOf(m), x = D.laegSammen(m, "Værelse 1", "Værelse 2"), R = F.roomsOf(x.m); assert.equal(R.length, a.length - 1); assert.match(x.advarsel, /bærende/); const sum = a.filter((r) => /Værelse [12]/.test(r.name)).reduce((s, r) => s + r.area, 0); assert.ok(R.some((r) => Math.abs(r.area - sum) < 1)); assert.match(D.laegSammen(m, "Bad 1", "Stue").fejl, /ingen indervæg/); assert.ok(D.naboer(m, "Stue").some((n) => n.navn === "Køkken-alrum"));
  const s = D.skilAf(m, "Stue", 1); assert.equal(s.m.items.at(-1).fam, "rumdeler"); const r = a.find((q) => q.name === "Stue"), g = A.gang(s.m, r); assert.equal(g.naaet, g.doere); assert.match(D.skilAf(m, "Bad 1").fejl, /for lille/); });
test("Troldtekt og andre lofter: stil, eget valg, mængder, højde og ord uden AI", async () => {
  let m = F.setStil(HUSE.stort, "trae"); assert.equal(F.finishOf(m, "Stue").loft, "trold_natur"); assert.equal(F.finishOf(m, "Bad 1").loft, "gips"); const T = F.materialList(m).find((x) => x.slags === "loft" && x.key === "trold_natur"); assert.ok(T.stk >= Math.ceil(T.m2 / 0.72) && T.laegter > T.m2); assert.equal(T.format, "60 × 120 cm");
  let r = await editWithAI(noAI, HUSE.stort, "sort troldtekt i stuen"); assert.ok(r.changed, r.tekst); assert.equal(F.finishOf(r.m, "Stue").loft, "trold_sort"); assert.equal(F.finishOf(r.m, "Kontor").loft, "gips"); r = await editWithAI(noAI, HUSE.stort, "sæt troldtæk i hele huset"); assert.equal(F.finishOf(r.m, "Kontor").loft, "trold_natur"); assert.ok(looksLikeEdit("troldtekt i stuen, sæt det op", HUSE.stort));
  assert.deepEqual(L.friHoejde(2340, "trold_hvid"), { mm: 2290, ok: false }); assert.ok(F.lavtLoft({ ...m, wallHeight: 2330 }).length); m = F.setFinish(m, "Stue", { loft: "bjaelker" }); assert.equal(F.finishOf(m, "Stue").loft, "bjaelker"); for (const k of Object.keys(L.LOFTE)) assert.doesNotMatch(L.loftProeve(k, "a"), /NaN|undefined/);
  const S = await fotoScene(F.setFinish(F.setStil(HUSE.lille, "trae"), "Stue", { loft: "bjaelker" }), { billeder: ["gade"] }); assert.ok(S.dele.some((d) => d.mat.startsWith("loft_Troldtekt")) && S.dele.some((d) => d.mat === "loftbjaelke")); });
test("med ord: indret i stil, del, skil af og læg sammen", async () => {
  let r = await editWithAI(noAI, HUSE.stort, "indret huset i nordisk stil"); assert.ok(r.changed, r.tekst); assert.equal(r.m.finish.stil, "trae"); assert.ok(r.m.items.length > 40); r = await editWithAI(noAI, HUSE.stort, "indret i japandi"); assert.equal(r.m.finish.stil, "japandi");
  r = await editWithAI(noAI, HUSE.stort, "lav et kontor i stuen"); assert.ok(r.changed, r.tekst); assert.equal(F.roomsOf(r.m).length, F.roomsOf(HUSE.stort).length + 1); r = await editWithAI(noAI, HUSE.stort, "del stuen i to"); assert.ok(r.changed, r.tekst); r = await editWithAI(noAI, HUSE.stort, "skil stuen af med lameller"); assert.ok(r.m.items.some((t) => t.fam === "rumdeler")); r = await editWithAI(noAI, HUSE.stort, "læg værelse 1 og værelse 2 sammen"); assert.ok(r.changed, r.tekst); assert.equal(D.rumOrd("flyt sofaen 30 cm", HUSE.stort), null); assert.equal(D.rumOrd("lav et skab på 120 cm i entréen", HUSE.stort), null); });
test("de nye møbler har mindst to størrelser og flere dele", () => { for (const k of ["ovalbord", "vaegreol", "tvvaeg", "entremoebel", "boerneseng", "tremmeseng", "puslebord", "haevebord", "vasketaarn", "gardin", "lampe", "spejl", "hjoernebaenk", "klaver", "rumdeler", "boernehjoerne", "udemoebel", "motion", "dyr"]) { assert.ok(FAM[k].str.length >= 2, k); assert.ok(dele(nyFam(k)).length >= 2, k); } });

test("\"Læg køkken og stue sammen\" rammer også et køkken-alrum", async () => {
  const { husFraTekst } = await import("../arkitekt-ord.js"), { rumOrd } = await import("../del-rum.js"), m = husFraTekst("Tegn et hus på 160 m² med tre værelser og to bade").m;
  for (const t of ["læg køkken og stue sammen", "læg stuen sammen med køkkenet"]) { const r = rumOrd(t, m); assert.ok(r, t); assert.match(r.tekst, /Køkken-alrum|køkken-alrum/); } });
