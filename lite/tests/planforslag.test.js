import { normalizeProgram } from "../plan.js";
import { programToModel } from "../plan.js";
import { completeInterior } from "../interior.js";
import { applyOps } from "../cad-ops.js";
import test from "node:test";
import assert from "node:assert/strict";
import { HUS } from "./plantrace.test.js";
import { traceToModel } from "../plan-trace.js";
import { validateModel, mesh3d, demoHouse } from "../cad.js";
import { namedRooms } from "../cad-ops.js";
import { storeForslag, basePlan, planDiff, scopeOf, planSvg, roleOf, modernScore, haveside, medHaveside, forskel, lignerHinanden, koekkenFlyt, OMBYG_PRISER, PRISKILDER, bygSelv, afOensker, harOensker, medOensker, planStil, medStil, STILE, VALG, STD_VALG, DANSKE, pladsAf, klargoer, hvorforIngen } from "../plan-improve.js";

const hus = () => traceToModel(HUS, { aspect: 1300 / 1390 });
// To andre huse, tegnet som en aflæsning i meter: et aflangt parcelhus (18 × 8 m) og et lille hus (10 × 7,5 m)
const skitse = (W, D, rum) => traceToModel({ rum: rum.map(([navn, x0, y0, x1, y1]) => ({ navn, x0: Math.round((x0 / W) * 1000), y0: Math.round((y0 / D) * 1000), x1: Math.round((x1 / W) * 1000), y1: Math.round((y1 / D) * 1000), maal: [`${(x1 - x0).toFixed(2).replace(".", ",")}m`, `${(y1 - y0).toFixed(2).replace(".", ",")}m`] })) }, { aspect: W / D });
const aflangt = () => skitse(18, 8, [["STUE", 0, 0, 6.5, 4.2], ["SPISESTUE", 6.5, 0, 10.5, 4.2], ["SOVEVÆRELSE", 10.5, 0, 14.5, 4.2], ["VÆRELSE", 14.5, 0, 18, 4.2], ["GANG", 4, 4.2, 18, 5.4], ["KØKKEN", 0, 4.2, 4, 8], ["BRYGGERS", 4, 5.4, 6.5, 8], ["ENTRÉ", 6.5, 5.4, 9, 8], ["BAD", 9, 5.4, 11.5, 8], ["WC", 11.5, 5.4, 13, 8], ["VÆRELSE", 13, 5.4, 15.5, 8], ["VÆRELSE", 15.5, 5.4, 18, 8]]);
const lille = () => skitse(10, 7.5, [["STUE", 0, 0, 5.5, 4.2], ["VÆRELSE", 5.5, 0, 10, 4.2], ["KØKKEN", 0, 4.2, 3.6, 7.5], ["ENTRÉ", 3.6, 4.2, 5.5, 7.5], ["BAD", 5.5, 4.2, 7.6, 7.5], ["KAMMER", 7.6, 4.2, 10, 7.5]]);

const m = hus(), F = storeForslag(m), alle = F.flatMap((I) => I.varianter.map((v) => ({ I, v })));
const HUSE = [["Renés hus", m, F], ["aflangt parcelhus", aflangt()], ["lille hus", lille()]].map(([navn, mm, f]) => ({ navn, m: mm, F: f || storeForslag(mm) }));
const store = (f) => f.filter((I) => I.id !== "minimal").flatMap((I) => I.varianter.map((v) => ({ I, v })));
const find = (f, re) => store(f).find(({ v }) => re.test(v.navn))?.v;
// Har rummet en dør? En åbning af typen dør i en væg langs rummets kant.
const harDoer = (mm, r) => mm.walls.some((w) => (w.openings || []).some((o) => { if (o.type !== "door") return false; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), x = w.x1 + ((w.x2 - w.x1) / L) * o.pos, y = w.y1 + ((w.y2 - w.y1) / L) * o.pos, b = r.bbox;
  return x > b.x0 - 400 && x < b.x1 + 400 && y > b.y0 - 400 && y < b.y1 + 400 && (Math.abs(x - b.x0) < 400 || Math.abs(x - b.x1) < 400 || Math.abs(y - b.y0) < 400 || Math.abs(y - b.y1) < 400); }));
const iRum = (mm, re, t) => namedRooms(mm).some((r) => re.test(r.name) && t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1);

test("huset lægges i et net: 13 rum med roller, ude er ude – og nettet kan få ekstra linjer i faste moduler", () => {
  const Q = basePlan(m); assert.equal(Q.rooms.length, 13); assert.equal(Q.rooms.filter((r) => r.role === "vaer").length, 3);
  assert.equal(roleOf("Udestue"), "ude"); assert.equal(roleOf("Køkken-alrum"), "alrum"); assert.equal(roleOf("Gæstebad"), "bad"); assert.equal(roleOf("Wc"), "wc");
  assert.equal(basePlan({ walls: [{ x1: 0, y1: 0, x2: 3000, y2: 2000, type: "ext" }] }), null, "skråvægge kan ikke lægges i net");
  const M = basePlan(m, { modul: 600 }); assert.ok(M.g.xs.length > Q.g.xs.length + 8 && M.g.ys.length > Q.g.ys.length + 5, "flere netlinjer");
  assert.equal(M.rooms.length, 13); assert.deepEqual(M.rooms.map((r) => r.navn), Q.rooms.map((r) => r.navn));
  for (const arr of [M.g.xs, M.g.ys]) for (let i = 1; i < arr.length; i++) assert.ok(arr[i] - arr[i - 1] >= 250 && arr[i] - arr[i - 1] <= 900, "moduler på 0,3–0,9 m: " + (arr[i] - arr[i - 1]));
});
test("Renés hus får syv idéer med 3–6 varianter hver (Køkkenet flytter: mindst 2, resten ligner dem i de andre idéer)", () => {
  assert.deepEqual(F.map((I) => I.id), ["familie", "aaben", "flest", "koekken", "klassisk", "hjemme", "minimal"]);
  for (const I of F) assert.ok(I.varianter.length >= (I.id === "koekken" ? 2 : 3) && I.varianter.length <= 6, `${I.titel}: ${I.varianter.length} varianter`);
  assert.ok(alle.length >= 26, "mindst 26 forslag i alt: " + alle.length); assert.ok(storeForslag(m, { max: 4 }).every((I) => I.varianter.length <= 4));
  for (const v of F.find((I) => I.id === "koekken").varianter) { assert.ok(v.omfang.koekkenFlyttet, v.navn); assert.match(v.passer, /nye vand- og afløbsføringer/); }
  assert.equal(new Set(alle.map(({ v }) => v.id)).size, alle.length);
});
test("varianterne i en idé er tydeligt forskellige: mindst 2 m væg til forskel, eller køkkenet står et andet sted", () => {
  for (const H of HUSE) for (const I of H.F.filter((x) => x.id !== "minimal")) for (let i = 0; i < I.varianter.length; i++) for (let j = i + 1; j < I.varianter.length; j++) { const a = I.varianter[i], b = I.varianter[j], f = forskel(a.m, b.m);
    assert.ok(!lignerHinanden(a.m, b.m) && (f.m >= 2 || f.koekken), `${H.navn} – ${I.titel}: “${a.navn}” og “${b.navn}” ligner hinanden (${f.m} m)`); }
  assert.deepEqual(forskel(m, m), { m: 0, navne: 0, koekken: false }); assert.ok(lignerHinanden(m, m));
});
test("hvert stort forslag er et gyldigt hus – på tre forskellige huse: alle rum med dør, ydervæggene står, vådrum flyttes ikke, kan bygges i 3D", () => {
  for (const H of HUSE) { const ext0 = H.m.walls.filter((w) => w.type !== "int").map((w) => [w.x1, w.y1, w.x2, w.y2].join()), l = store(H.F);
    assert.ok(l.length >= (H.navn === "lille hus" ? 3 : 8), `${H.navn}: ${l.length} store forslag`);
    for (const { I, v } of l) { const navn = `${H.navn} – ${I.titel} – ${v.navn}`;
      const val = validateModel(v.m); assert.ok(val.ok, navn + ": " + JSON.stringify(val.errors));
      assert.ok(v.vaegge >= 3 || v.omfang.vaegVaek + v.omfang.vaegNy >= 4 || (l.length < 14 && v.vaegge + v.omfang.doere >= 1), `${navn} ændrer for lidt: ${v.vaegge} vægstykker`);
      assert.deepEqual(v.m.walls.filter((w) => w.type !== "int").map((w) => [w.x1, w.y1, w.x2, w.y2].join()), ext0, navn + ": ydervæggene er flyttet");
      const rooms = namedRooms(v.m); assert.equal(rooms.length, v.rum.length, navn);
      for (const r of rooms) assert.ok(harDoer(v.m, r), `${navn}: ${r.navn} har ingen dør`);
      for (const w of v.m.walls) for (const o of w.openings || []) assert.ok(o.pos - o.width / 2 >= 60 && o.pos + o.width / 2 <= Math.hypot(w.x2 - w.x1, w.y2 - w.y1) - 60, navn + ": åbning i et hjørne");
      for (const w of v.m.walls) { const os = [...(w.openings || [])].sort((p, q) => p.pos - q.pos); for (let i = 1; i < os.length; i++) assert.ok(os[i].pos - os[i].width / 2 >= os[i - 1].pos + os[i - 1].width / 2, navn + ": åbninger overlapper"); }
      assert.ok(mesh3d(v.m).vertices.length > 100, navn + " kan bygges i 3D");
      assert.ok(v.passer.length > 40 && v.punkter.length >= 2, navn + " har forklaring");
      // bad og wc ligger, hvor de lå
      for (const r of rooms.filter((x) => ["bad", "wc"].includes(roleOf(x.name)))) assert.ok(namedRooms(H.m).some((o) => ["bad", "wc"].includes(roleOf(o.name)) && r.x > o.bbox.x0 - 200 && r.x < o.bbox.x1 + 200 && r.y > o.bbox.y0 - 200 && r.y < o.bbox.y1 + 1500), navn + ": vådrum er flyttet");
      assert.ok(!v.omfang.vaadFlyttet, navn + ": vådrum flyttet");
      // køkkenet flyttes kun, når forslaget siger det og sætter pris på
      if (v.omfang.koekkenFlyttet) { assert.match(v.punkter.join(" "), /Køkkenet flyttes fra .* nye vand- og afløbsføringer/, navn); assert.ok(v.omfang.poster.some((p) => /vand og afløb/.test(p.post) && p.hoej > 0), navn + ": køkkenflytning uden pris"); }
      else assert.ok(!/Køkkenet flyttes/.test(v.punkter.join(" ")), navn);
      // møblerne står inde i huset og ikke oven i hinanden i køkken-alrummet
      for (const t of v.m.items.filter((x) => ["koekken", "koekkenoe", "spisebord", "sofa"].includes(x.type))) assert.ok(rooms.some((r) => t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1), navn + ": " + t.type + " står uden for rummene");
    } }
  for (const { I, v } of store(F)) assert.ok(v.m.items.length >= 12, `${I.titel} – ${v.navn} er møbleret: ${v.m.items.length}`);
  for (const I of F.filter((x) => x.id !== "minimal")) assert.ok(I.varianter[0].vaegge >= 4, I.titel + ": første variant har mindst 4 ændrede indervægge");
});
test("opholdsrum har vindue, og værelser er store nok til en seng", () => {
  for (const H of HUSE) for (const { I, v } of store(H.F)) for (const r of v.rum) {
    if (r.role === "vaer" || r.role === "sove") assert.ok(r.m2 >= 6.8, `${H.navn} – ${I.titel} – ${v.navn}: ${r.navn} er kun ${r.m2} m²`);
    if (r.role === "alrum") assert.ok(r.m2 >= 19, `${H.navn} – ${I.titel} – ${v.navn}: alrum ${r.m2} m²`);
    if (r.role === "bad") assert.ok(r.m2 >= 3.2, `${H.navn} – ${I.titel} – ${v.navn}: ${r.navn} ${r.m2} m²`);
  }
});
test("familiehuset: køkken-alrum, soveværelse med dør til bad, børnebad hvor wc'et lå", () => {
  const v = F[0].varianter[0], n = v.rum.map((r) => r.navn);
  assert.ok(n.includes("Køkken-alrum") && n.includes("Soveværelse") && n.includes("Børnebad") && n.includes("Walk-in"), n.join());
  assert.ok(!n.includes("Wc") && !n.includes("Køkken")); assert.match(v.passer, /uden at flytte vand og afløb/); assert.ok(v.score.efter > v.score.foer);
  assert.ok(v.m.items.some((t) => t.type === "koekken") && v.m.items.some((t) => t.type === "seng2") && v.m.items.filter((t) => t.type === "garderobe").length >= 2);
});
test("nye væglinjer: en væg rykkes 0,5–1,5 m, og et stort rum deles – begge steder står væggen, hvor der ingen væglinje er i dag", () => {
  const linjer = (mm, v) => mm.walls.filter((w) => (Math.abs(w.x1 - w.x2) <= 5) === v).map((w) => (v ? w.x1 : w.y1)), nyLinje = (v2) => v2.diff.nye.filter((w) => { const lod = w.x1 === w.x2; return !linjer(m, lod).some((k) => Math.abs(k - (lod ? w.x1 : w.y1)) < 300); });
  const stor = find(F, /Stort soveværelse/); assert.ok(stor, "variant med rykket væg");
  assert.match(stor.punkter.join(" "), /rykkes 0,[5-9] m|rykkes 1,[0-5] m/); assert.ok(nyLinje(stor).length >= 1, "væggen står på en ny linje");
  const sov = stor.rum.find((r) => r.navn === "Soveværelse"); assert.ok(sov.m2 >= 14.5, "soveværelset er vokset: " + sov.m2);
  const lige = find(F, /Lige store/); assert.ok(lige); assert.match(lige.punkter.join(" "), /rykkes 0,\d m, så det mindste værelse går fra 8,3 til (9|1\d),\d m²/);
  // delt rum: 60/40
  for (const H of HUSE.slice(0, 2)) { const v = find(H.F, /^Nyt (værelse|kontor) af/); assert.ok(v, H.navn + ": variant med delt rum"); const tx = v.punkter.join(" "), andel = +tx.match(/deles med en ny væg \((\d+)\/(\d+)\)/)?.[2];
    assert.ok(andel >= 30 && andel <= 48, H.navn + ": ca. 60/40, fik " + andel); assert.match(tx, /Væggen står, hvor der ingen væg er i dag/); assert.ok(v.rum.some((r) => r.ny && ["vaer", "kontor"].includes(r.role) && r.m2 >= 7.5), H.navn + ": nyt rum med mål"); }
});
test("køkkenet kan flyttes: nyt køkken-alrum mod haven, det gamle køkken bliver værelse – og vand og afløb er sagt og prissat", () => {
  const v = find(F, /Køkkenet flyttes mod haven/); assert.ok(v, "variant med flyttet køkken"); const k0 = m.items.find((t) => t.type === "koekken"), k1 = v.m.items.filter((t) => t.type === "koekken");
  assert.equal(k1.length, 1); assert.ok(Math.hypot(k1[0].x - k0.x, k1[0].y - k0.y) > 2000, "køkkenet står et nyt sted"); assert.ok(iRum(v.m, /alrum/i, k1[0]), "det nye køkken står i alrummet");
  assert.ok(iRum(v.m, /værelse/i, k0), "det gamle køkken er blevet værelse"); assert.ok(v.m.items.some((t) => t.type === "seng1" && Math.hypot(t.x - k0.x, t.y - k0.y) < 2500), "med seng");
  const s = v.omfang; assert.ok(s.koekkenFlyttet && s.koekken.m >= 1 && s.koekken.m < 8, "rørføring i meter: " + s.koekken?.m); assert.deepEqual(koekkenFlyt(m, v.m), s.koekken); assert.equal(koekkenFlyt(m, F[0].varianter[0].m), null);
  const post = s.poster.filter((p) => /Køkkenet flyttes|Rørføring|El til det nye køkken|tages ned/.test(p.post)); assert.equal(post.length, 4); assert.ok(post.every((p) => p.kilde && p.hoej > p.lav));
  assert.match(post[0].kilde, /Handyhand/); assert.ok(post.slice(1).every((p) => p.kilde === "skøn"), "resten er mærket skøn"); assert.match(s.noter.join(" "), /nye vand- og afløbsføringer .* VVS-installatør/); assert.notEqual(s.grad, "let");
  assert.match(v.passer, /Det kræver nye vand- og afløbsføringer \(ca\. \d/); assert.match(v.punkter[0], /^Køkkenet flyttes fra køkken til spisestue 1, så køkken-alrummet ligger ud mod haven \(nord\)/);
  assert.match(planSvg(v.m, { diff: v.diff }), /#fb923c/); assert.match(planSvg(m, { diff: v.diff, side: "foer" }), /Køkkenet flyttes/); assert.doesNotMatch(planSvg(F[0].varianter[0].m, { diff: F[0].varianter[0].diff }), /#fb923c/);
  assert.ok(PRISKILDER.some(([, u]) => /vandroer-til-nyt-koekken/.test(u)));
  // de to andre huse får også en variant med flyttet køkken; alle andre varianter lader køkkenet stå
  for (const H of HUSE.slice(1)) assert.ok(store(H.F).some(({ v: x }) => x.omfang.koekkenFlyttet), H.navn + ": ingen variant flytter køkkenet");
  for (const { v: x } of store(F).filter(({ v: y }) => !y.omfang.koekkenFlyttet)) { const k = x.m.items.find((t) => t.type === "koekken"); assert.ok(k && Math.hypot(k.x - k0.x, k.y - k0.y) < 50, x.navn + ": køkkenet står, hvor det stod"); }
});
test("køkken-alrummet møbleres om: køkkenø eller halvø, spisebord og sofagruppe i hver sin zone – ikke foran døre", () => {
  const boks = (t) => { const q = (t.rot || 0) % 180 === 90, w = q ? t.d : t.w, d = q ? t.w : t.d; return { x0: t.x - w / 2, y0: t.y - d / 2, x1: t.x + w / 2, y1: t.y + d / 2 }; };
  for (const H of HUSE) { let oer = 0, borde = 0, sofaer = 0, n = 0;
    for (const { I, v } of store(H.F)) { const A = namedRooms(v.m).find((r) => /alrum/i.test(r.name)); if (!A) continue; n++; const inde = v.m.items.filter((t) => t.x > A.bbox.x0 && t.x < A.bbox.x1 && t.y > A.bbox.y0 && t.y < A.bbox.y1), navn = `${H.navn} – ${I.titel} – ${v.navn}`;
      assert.ok(inde.some((t) => t.type === "koekken"), navn + ": alrum uden køkken");
      if (inde.some((t) => t.type === "koekkenoe")) oer++; if (inde.some((t) => t.type === "spisebord")) borde++; if (inde.some((t) => t.type === "sofa") || v.rum.some((r) => ["stue", "spise"].includes(r.role))) sofaer++;   // enten i alrummet eller i en særskilt stue
      assert.match(v.punkter.join(" "), /Køkken-alrummet indrettes i zoner: køkken/, navn);
      // ø, spisebord og sofa står ikke oven i hinanden og ikke foran en dør
      const tunge = inde.filter((t) => ["koekkenoe", "spisebord", "sofa", "koekken"].includes(t.type)).map((t) => ({ t, b: boks(t) }));
      for (let i = 0; i < tunge.length; i++) for (let j = i + 1; j < tunge.length; j++) { const a = tunge[i].b, b = tunge[j].b; assert.ok(!(a.x0 < b.x1 - 10 && a.x1 > b.x0 + 10 && a.y0 < b.y1 - 10 && a.y1 > b.y0 + 10), `${navn}: ${tunge[i].t.type} og ${tunge[j].t.type} overlapper`); }
      const doere = v.m.walls.flatMap((w) => (w.openings || []).filter((o) => o.type === "door").map((o) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); return { x: w.x1 + ((w.x2 - w.x1) / L) * o.pos, y: w.y1 + ((w.y2 - w.y1) / L) * o.pos }; }));
      for (const { t, b } of tunge.filter((x) => x.t.type !== "koekken")) assert.ok(!doere.some((d) => d.x > b.x0 - 500 && d.x < b.x1 + 500 && d.y > b.y0 - 500 && d.y < b.y1 + 500), `${navn}: ${t.type} står foran en dør`); }
    assert.ok(n >= 3, H.navn); assert.ok(oer >= 1, H.navn + ": ingen køkkenø/halvø"); assert.ok(borde >= n - 1, H.navn + `: spisebord i ${borde} af ${n}`); if (H.navn !== "lille hus") assert.ok(sofaer >= n - 1, H.navn + `: sofa i ${sofaer} af ${n}`); }
  const v = F[0].varianter[0]; assert.match(v.punkter.join(" "), /køkken med halvø, spiseplads og sofagruppe/); assert.ok(v.m.items.some((t) => t.type === "koekkenoe" && t.halvoe)); assert.equal(v.indret.oe, "halvø");
  assert.equal(find(F, /Køkkenet flyttes mod haven/).indret.oe, "ø");
});
test("vinduer og døre i ydervæg: nyt hul prissættes for sig, et større vindue for sig – og et nyt værelse får lys", () => {
  let nye = 0, udv = 0;
  for (const H of HUSE) for (const { I, v } of store(H.F)) { const s = v.omfang, navn = `${H.navn} – ${I.titel} – ${v.navn}`; assert.equal(s.nyeHuller + s.udvidede, s.glas, navn); nye += s.nyeHuller; udv += s.udvidede;
    assert.equal(s.poster.some((p) => /^Nyt hul i ydermur/.test(p.post)), s.nyeHuller > 0, navn); assert.equal(s.poster.some((p) => /vindueshul gøres større/.test(p.post)), s.udvidede > 0, navn);
    if (s.nyeHuller) { assert.match(s.noter.join(" "), /overligger .* byggetilladelse/, navn); assert.match(v.punkter.join(" "), /nyt hul i ydermuren/, navn); }
    // opholdsrum og værelser har glas
    for (const r of namedRooms(v.m).filter((x) => ["vaer", "sove", "kontor", "alrum", "stue"].includes(roleOf(x.name)))) { const b = r.bbox; assert.ok(v.m.walls.some((w) => w.type !== "int" && (w.openings || []).some((o) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), x = w.x1 + ((w.x2 - w.x1) / L) * o.pos, y = w.y1 + ((w.y2 - w.y1) / L) * o.pos; return x > b.x0 - 400 && x < b.x1 + 400 && y > b.y0 - 400 && y < b.y1 + 400; })), `${navn}: ${r.navn} har hverken vindue eller dør i ydervæg`); } }
  assert.ok(nye >= 3 && udv >= 3, `nye huller ${nye}, udvidede ${udv}`);
  const a = HUSE[1], v = find(a.F, /^Nyt værelse af/); assert.ok(v.omfang.nyeHuller >= 1); assert.match(v.punkter.join(" "), /får nyt vindue mod (nord|syd|øst|vest) \(nyt hul i ydermuren\) – ellers får rummet ikke lys nok/);
  assert.deepEqual(OMBYG_PRISER.glas_udvid_stk.pris, [1700, 3800]); assert.match(OMBYG_PRISER.glas_stk.kilde, /Handyhand/);
  const d = planDiff(m, F[0].varianter[0].m); assert.ok([...d.nytGlas, ...d.nyeYderdoere].every((o) => typeof o.udvidet === "boolean"));
});
test("gangen: nye værelser får dør fra gang eller entré, når det kan lade sig gøre – ellers siges det", () => {
  const v = find(F, /alle rum fra gangen/); assert.ok(v, "variant, hvor gangen forlænges"); const tx = v.punkter.join(" ");
  assert.match(tx, /Gangen forlænges gennem det gamle køkken \(\d,\d m² mere gang\)/); assert.match(tx, /lægges til bryggerset/);
  const gang = (mm) => namedRooms(mm).filter((r) => /gang|entr/i.test(r.name)), sove = namedRooms(v.m).filter((r) => ["vaer", "sove"].includes(roleOf(r.name))); assert.ok(sove.length >= 4, "4 værelser: " + sove.length);
  // hvert værelse har en dør i en væg, det deler med gang eller entré
  const doere = v.m.walls.filter((w) => w.type === "int").flatMap((w) => (w.openings || []).filter((o) => o.type === "door").map((o) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); return { x: w.x1 + ((w.x2 - w.x1) / L) * o.pos, y: w.y1 + ((w.y2 - w.y1) / L) * o.pos }; }));
  const ved = (r, d) => d.x > r.bbox.x0 - 250 && d.x < r.bbox.x1 + 250 && d.y > r.bbox.y0 - 250 && d.y < r.bbox.y1 + 250;
  for (const r of sove) assert.ok(doere.some((d) => ved(r, d) && gang(v.m).some((g) => ved(g, d))), r.navn + " har ikke dør fra gang/entré");
  assert.ok(gang(v.m).reduce((s, r) => s + r.area, 0) > gang(m).reduce((s, r) => s + r.area, 0) + 2, "gangen er blevet længere");
  // hvor gangen ikke kan føres hen, står det i teksten
  const stue = find(F, /Stuen bliver værelse/); assert.match(stue.punkter.join(" "), /nås fra opholdsrummet – gangen kan ikke føres derhen uden at dele et rum i to/);
});
test("havesiden: gættes, kan vælges og gemmes i tegningen, og styrer terrassedøren", () => {
  assert.deepEqual(haveside(m), { side: "n", kilde: "gæt", navn: "nord" }); assert.equal(haveside({ walls: [] }).side, null);
  const syd = medHaveside(m, "s"); assert.equal(syd.meta.haveside, "s"); assert.equal(m.meta.haveside, undefined, "tegningen ændres ikke på stedet"); assert.deepEqual(haveside(syd), { side: "s", kilde: "valgt", navn: "syd" });
  assert.equal(medHaveside(m, "x").meta.haveside, undefined);
  // grunden: mest grund mod øst → haven gættes mod øst; valget går forud
  const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), X0 = Math.min(...xs), X1 = Math.max(...xs), Y0 = Math.min(...ys), Y1 = Math.max(...ys);
  const grund = { ...m, site: { grundPts: [[X0 - 3000, Y0 - 4000], [X1 + 25000, Y0 - 4000], [X1 + 25000, Y1 + 5000], [X0 - 3000, Y1 + 5000]] } };
  assert.equal(haveside(grund).side, "e"); assert.equal(haveside(grund).kilde, "grund"); assert.equal(haveside(medHaveside(grund, "w")).side, "w");
  // terrassedøren følger havesiden (nord = større y)
  const yderdoer = (v) => v.diff.nyeYderdoere.filter((o) => o.glas);   // glasdør til terrassen (bryggersdøren er ikke af glas)
  const n1 = F[0].varianter.find((v) => /Stuen med i alrummet/.test(v.navn)); assert.ok(yderdoer(n1).some((o) => o.y > Y1 - 300), "haven mod nord: terrassedør i nordvæggen");
  const FS = storeForslag(syd), s1 = FS[0].varianter[0]; assert.ok(yderdoer(s1).some((o) => o.y < Y0 + 300), "haven mod syd: terrassedør i sydvæggen"); assert.match(s1.punkter.join(" "), /mod syd \(haven\)/);
  assert.ok(!store(FS).some(({ v }) => v.omfang.koekkenFlyttet), "køkkenet ligger allerede mod haven (syd) – det flyttes ikke væk");
  assert.deepEqual(storeForslag(m, { haveside: "s" }).map((I) => I.varianter.map((v) => v.navn)), FS.map((I) => I.varianter.map((v) => v.navn)));
  assert.match(planSvg(s1.m, { diff: s1.diff, have: "s" }), />HAVE</); assert.doesNotMatch(planSvg(s1.m, { diff: s1.diff }), />HAVE</);
});
test("moderne-tjekket: et børnebad tæller som bad, og et forslag, der mister point, siger hvorfor", () => {
  const b = F[0].varianter[0]; assert.ok(modernScore(b.m).punkter.find((p) => p.id === "bade").ok, "bad + børnebad = to toiletter");
  for (const H of HUSE) for (const { I, v } of store(H.F)) { assert.ok(Array.isArray(v.score.vundet) && Array.isArray(v.score.tabt)); for (const t of v.score.tabt) assert.ok(t.fordi.length > 10 && t.tekst.length > 10, `${I.titel} – ${v.navn}: ${t.id} uden forklaring`);
    if (v.score.efter < v.score.foer) assert.ok(v.score.tabt.length > 0, `${H.navn} – ${I.titel} – ${v.navn} falder uden forklaring`); }
  const flest = F.find((I) => I.id === "flest"), taber = flest.varianter.filter((v) => v.score.tabt.length); assert.ok(taber.length >= 1, "mindst én variant af Flest værelser mister point");
  assert.ok(taber.every((v) => v.score.tabt.every((t) => ["gang", "suite"].includes(t.id))), taber.map((v) => v.score.tabt.map((t) => t.id).join()).join(" | "));
  assert.match(taber[0].score.tabt.find((t) => t.id === "gang").fordi, /flere rum med egen dør kræver mere gang/);
});
test("forskellen måles på væglinjerne: en afkortet væg tæller kun med det stykke, der er væk", () => {
  const v = F[0].varianter[0], d = planDiff(m, v.m);
  assert.ok(d.vaek.every((w) => w.len >= 250) && d.vaek.reduce((s, w) => s + w.len, 0) < 14000, "kun de fjernede stykker – ikke hele den lange væg");
  const d0 = planDiff(m, m); assert.equal(d0.vaek.length + d0.nye.length + d0.nyeDoere.length + d0.nytGlas.length, 0); assert.equal(d0.koekken, null);
});
test("pris og omfang: interval i kr., arbejdsgrad, bærende væg og vådrum nævnes", () => {
  const s = F[0].varianter[0].omfang;
  assert.ok(s.lav > 50000 && s.hoej > s.lav && s.hoej < 1500000, `${s.lav}–${s.hoej}`); assert.equal(s.grad, "stor");
  assert.ok(s.baerende.length >= 1 && s.vaadrum.length === 1 && !s.vaadFlyttet && !s.koekkenFlyttet);
  assert.ok(s.poster.every((p) => p.kilde && p.hoej >= p.lav) && s.poster.some((p) => p.kunHvis)); assert.match(s.noter.join(" "), /ingeniør/); assert.match(s.noter.join(" "), /Køkkenet bliver stående/);
  const let_ = F.find((I) => I.id === "minimal").varianter.find((v) => !v.omfang.vaegVaek)?.omfang; assert.ok(let_ && let_.grad === "let" && !let_.baerende.length);
  assert.deepEqual(OMBYG_PRISER.vaadrum_m2.pris, [30000, 40000]); assert.equal(scopeOf(m, m).lav, 0);
  for (const [k, p] of Object.entries(OMBYG_PRISER)) assert.ok(p.kilde && p.pris[1] >= p.pris[0], k + " har kilde eller er mærket skøn");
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
  assert.ok(HUSE[1].F.filter((I) => I.id !== "minimal").length >= 3, "aflangt parcelhus: " + HUSE[1].F.map((I) => I.id)); assert.ok(HUSE[2].F.filter((I) => I.id !== "minimal").length >= 2, "lille hus: " + HUSE[2].F.map((I) => I.id));
});

// ---------- Flere muligheder: rum for sig, byg selv, ønsker og stil ----------
const gyldig = (v, navn) => { assert.ok(validateModel(v.m).ok, navn); for (const r of namedRooms(v.m)) assert.ok(harDoer(v.m, r), `${navn}: ${r.navn} har ingen dør`); assert.ok(mesh3d(v.m).vertices.length > 100, navn); assert.ok(!v.omfang.vaadFlyttet, navn + ": vådrum flyttet"); };
test("rum for sig: væggene mellem stue og spisestue fjernes, køkkenet beholder sin dør, og stuen indrettes i zoner", () => {
  const I = F.find((x) => x.id === "klassisk"), v = I.varianter.find((x) => /Én stor stue/.test(x.navn)); assert.ok(v, I.varianter.map((x) => x.navn).join());
  const n = v.rum.map((r) => r.navn); assert.ok(n.includes("Køkken") && n.includes("Stue") && !n.includes("Køkken-alrum") && !n.some((x) => /Spisestue/.test(x)), n.join());
  assert.ok(v.rum.find((r) => r.navn === "Stue").m2 >= 40); assert.ok(v.omfang.vaegVaek >= 5 && !v.omfang.koekkenFlyttet); assert.match(v.punkter.join(" "), /fjernes – én stue på \d+,\d m² med spiseplads, sofagruppe/); assert.match(v.passer, /lukke døren for støj og mados/);
  const S = namedRooms(v.m).find((r) => r.name === "Stue"), inde = v.m.items.filter((t) => t.x > S.bbox.x0 && t.x < S.bbox.x1 && t.y > S.bbox.y0 && t.y < S.bbox.y1).map((t) => t.type); assert.ok(inde.includes("spisebord") && inde.includes("sofa"), inde.join());
  const k0 = m.items.find((t) => t.type === "koekken"); assert.ok(v.m.items.some((t) => t.type === "koekken" && t.x === k0.x && t.y === k0.y), "køkkenet står urørt");
});
test("ret et forslag / byg selv: hvert valg bygger et gyldigt hus, og det, der ikke kan lade sig gøre, meldes tilbage", () => {
  assert.ok(VALG.length >= 12 && VALG.every((x) => x.id in STD_VALG && (x.type === "ja" || x.muligheder.length >= 2)));
  // et forslags egne valg giver samme rum igen
  const v0 = F[0].varianter[0]; assert.ok(v0.valg.suite && v0.valg.walkin && v0.valg.bad2 && v0.valg.alrum === "direct" && v0.valg.koekken === "bliv", JSON.stringify(v0.valg));
  const igen = bygSelv(m, v0.valg); assert.deepEqual(igen.ikke, []); assert.deepEqual(igen.v.rum.map((r) => r.navn).sort(), v0.rum.map((r) => r.navn).sort()); assert.equal(igen.v.id, "egen-1");
  // slå walk-in fra og større soveværelse til
  const a = bygSelv(m, { ...v0.valg, walkin: false, ryk: true }).v; gyldig(a, "ryk"); assert.ok(!a.rum.some((r) => r.navn === "Walk-in") && a.rum.find((r) => r.navn === "Soveværelse").m2 >= 14.5);
  // flyt køkkenet
  const b = bygSelv(m, { koekken: "flyt", gamle: "kontor", suite: true }); gyldig(b.v, "flyt"); assert.ok(b.v.omfang.koekkenFlyttet && b.v.rum.some((r) => r.navn === "Kontor") && b.v.valg.koekken === "flyt" && b.v.valg.gamle === "kontor");
  // intet alrum, én stor stue – og et valg, der ikke kan lade sig gøre i dette hus
  const c = bygSelv(m, { alrum: "ingen", stue: true, delVaer: true }); gyldig(c.v, "stue"); assert.ok(c.v.rum.some((r) => r.navn === "Køkken") && c.ikke.some((x) => /Stort værelse deles/.test(x)), c.ikke.join());
  // vinkelkøkken: i det lille hus står køkkenet i et hjørne; hvor det ikke gør, siges det
  const d = bygSelv(m, { vinkel: true }); gyldig(d.v, "vinkel"); assert.ok(d.v.indret.oe === "vinkel" ? d.v.m.items.some((t) => t.vinkel) : d.ikke.some((x) => /Vinkelkøkken/.test(x)));
  let vinkler = 0; for (const H of HUSE) for (const hs of ["n", "s", "e", "w"]) { const r = bygSelv(H.m, { vinkel: true }, { haveside: hs }); if (r.v) { gyldig(r.v, H.navn + " vinkel"); if (r.v.indret.oe === "vinkel") { vinkler++; assert.equal(koekkenFlyt(H.m, r.v.m), null, "vinkelbenet tæller ikke som flyttet køkken"); assert.match(r.v.punkter.join(" "), /vinkelkøkken/); } } }
  assert.ok(vinkler >= 1, "mindst ét hus får vinkelkøkken (kræver et hjørne uden dør)");
  // alle enkeltvalg på alle tre huse: gyldigt hus eller en forklaring – aldrig fejl
  for (const H of HUSE) for (const x of VALG) for (const val of x.type === "ja" ? [true] : x.muligheder.map(([k]) => k)) { const r = bygSelv(H.m, { [x.id]: val, ...(x.id === "stue" ? { alrum: "ingen" } : {}), ...(["walkin", "ryk"].includes(x.id) ? { suite: true } : {}) }); if (r.v) gyldig(r.v, `${H.navn}: ${x.id}=${val}`); else assert.ok(r.ikke.length >= 1 && /hænger huset ikke sammen/.test(r.ikke[r.ikke.length - 1]), `${H.navn}: ${x.id}=${val}`); }
  assert.equal(bygSelv({ walls: [] }).v, null); assert.equal(bygSelv(null).v, null);
});
test("stort værelse deles i to: begge får ydervæg og dør (aflangt parcelhus)", () => {
  const H = { m: skitse(18, 8, [["STUE", 0, 0, 6.5, 4.2], ["SPISESTUE", 6.5, 0, 9.5, 4.2], ["SOVEVÆRELSE", 9.5, 0, 14.5, 4.2], ["VÆRELSE", 14.5, 0, 18, 4.2], ["GANG", 4, 4.2, 18, 5.4], ["KØKKEN", 0, 4.2, 4, 8], ["BRYGGERS", 4, 5.4, 6.5, 8], ["ENTRÉ", 6.5, 5.4, 9, 8], ["BAD", 9, 5.4, 11.5, 8], ["WC", 11.5, 5.4, 13, 8], ["KAMMER", 13, 5.4, 18, 8]]) }, r = bygSelv(H.m, { delVaer: true });
  assert.ok(bygSelv(HUSE[1].m, { delVaer: true }).ikke.some((x) => /deles/.test(x)), "4 m bredt soveværelse kan ikke blive to værelser – det siges"); assert.ok(r.v && !r.ikke.length, r.ikke.join()); gyldig(r.v, "delt");
  const foer = namedRooms(H.m).filter((x) => ["vaer", "sove"].includes(roleOf(x.name))).length, efter = r.v.rum.filter((x) => ["vaer", "sove"].includes(x.role)); assert.equal(efter.length, foer + 1); assert.ok(efter.every((x) => x.m2 >= 6.8)); assert.match(r.v.punkter.join(" "), /deles i to værelser med en ny væg/);
});
test("ønsker: forslagene måles mod det, brugeren vil have, og de bedste står først", () => {
  assert.equal(harOensker({}), false); assert.equal(harOensker({ vaer: 4 }), true); assert.equal(medOensker(m, {}).meta.planOensker, undefined); assert.equal(medOensker(m, { vaer: 4 }).meta.planOensker.vaer, 4); assert.equal(m.meta.planOensker, undefined);
  const o = { vaer: 4, bad2: true, koekken: "bliv", maxPris: 600000 }, L = afOensker(F, o); assert.equal(L.length, alle.length); assert.ok(L[0].alle && L.filter((x) => x.alle).length >= 2, "mindst to forslag opfylder det hele");
  for (const x of L.filter((y) => y.alle)) { assert.ok(x.v.rum.filter((r) => ["vaer", "sove"].includes(r.role)).length >= 4 && x.v.rum.filter((r) => r.role === "bad").length >= 2 && !x.v.omfang.koekkenFlyttet && x.v.omfang.hoej <= 600000, x.v.navn); assert.equal(x.opfyldt.length, 4); }
  for (let i = 1; i < L.length; i++) assert.ok(L[i].mangler.length >= L[i - 1].mangler.length, "sorteret efter færrest mangler");
  assert.match(L[L.length - 1].mangler.join(), /kun \d værelser|kun ét bad|køkkenet flyttes|op til/);
  assert.ok(afOensker(F, { koekken: "flyt" })[0].v.omfang.koekkenFlyttet); assert.ok(afOensker(F, { kontor: true, suite: true })[0].alle);
});
test("stil: nordisk sætter de åbne forslag først, klassisk sætter rum for sig først – og hvert forslag siger hvorfor", () => {
  assert.deepEqual(Object.keys(STILE), ["nordisk", "klassisk", "familie"]); assert.equal(planStil(m).id, null); assert.deepEqual(planStil(medStil(m, "nordisk")), { id: "nordisk", kilde: "valgt" }); assert.equal(medStil(m, "x").meta.planStil, undefined);
  assert.equal(planStil({ ...m, design: { facade: "trae_sort", window: { style: "fag1" } } }).id, "nordisk"); assert.equal(planStil({ ...m, design: { window: { style: "dannebrog" } } }).id, "klassisk"); assert.deepEqual(planStil({ ...m, finish: { stil: "lys" } }), { id: "nordisk", kilde: "indretning" }); assert.equal(planStil({ ...m, finish: { stil: "klassisk" } }).id, "klassisk"); assert.equal(planStil(medStil({ ...m, finish: { stil: "klassisk" } }, "familie")).id, "familie");
  assert.ok(alle.every(({ v }) => v.stil.id === null && v.stil.point === 0), "uden stil: ingen stilpoint");
  const N = storeForslag(medStil(m, "nordisk")), K = storeForslag(m, { stil: "klassisk" }), Fa = storeForslag(m, { stil: "familie" });
  const top = N[0].varianter[0]; assert.ok(top.stil.point >= 4 && top.rum.some((r) => r.role === "alrum") && top.stil.fordi.some((x) => /ét rum/.test(x)), JSON.stringify(top.stil)); assert.notEqual(N[0].id, "klassisk");
  assert.equal(K[0].id, "klassisk"); assert.ok(K[0].varianter[0].stil.point >= 4 && K[0].varianter[0].stil.fordi.some((x) => /rum for sig/.test(x)));
  assert.ok(Fa[0].varianter[0].stil.fordi.some((x) => /værelser|bade|eget bad/.test(x)));
  for (const G of [N, K, Fa]) { assert.equal(G[G.length - 1].id, "minimal"); for (const I of G) for (let i = 1; i < I.varianter.length; i++) if (I.id !== "minimal") assert.ok(I.varianter[i].stil.point <= I.varianter[i - 1].stil.point, I.titel + " er sorteret efter stil"); for (const I of G) for (const v of I.varianter) { assert.ok(v.stil.point >= 0 && v.stil.point <= 5); assert.ok(validateModel(v.m).ok); } }
  // nordisk: mere glas i opholdsrummene end uden stil
  const glas = (G) => G.filter((I) => I.id !== "minimal").reduce((s, I) => s + I.varianter.reduce((q, v) => q + v.omfang.glasM2, 0), 0) / G.filter((I) => I.id !== "minimal").reduce((s, I) => s + I.varianter.length, 0); assert.ok(glas(N) >= glas(F), `nordisk ${glas(N)} mod ${glas(F)}`);
});
test("danske løsninger: Bolius' typiske ombygninger står med kilde og peger på et sted i fanen", () => {
  assert.ok(DANSKE.punkter.length >= 6 && DANSKE.punkter.every(([a, b]) => a.length > 15 && b.length > 5)); assert.ok(DANSKE.kilder.every(([t, u]) => /^https:\/\/www\.bolius\.dk\//.test(u) && t.startsWith("Bolius")));
});

test("plads: rummenes indvendige mål og det trangeste sted – også på tegningen, så forslaget kan vurderes før det sættes ind", () => {
  const v = find(F, /Køkkenet flyttes mod haven/), p = pladsAf(v.m); assert.equal(p.rum.length, v.rum.filter((r) => r.role !== "ude").length);
  const sov = p.rum.find((r) => r.navn === "Soveværelse"); assert.ok(sov.b >= 3500 && sov.b <= 4300 && sov.d >= 2900 && sov.d <= 3600, `${sov.b} × ${sov.d}`); assert.ok(Math.abs((sov.b * sov.d) / 1e6 - sov.m2) < 1.2, "mål og areal hænger sammen");
  const al = p.rum.find((r) => r.navn === "Køkken-alrum"); assert.equal(al.b, 0, "vinklet rum har ikke ét mål"); assert.ok(["ok", "smal", "trang"].includes(al.status) && al.tekst.length > 10);
  assert.ok(p.rum.find((r) => r.navn === "Gang").b > 5000, "en lang gang er stadig en firkant");
  assert.equal(p.smalle, p.steder.filter((c) => c.status !== "ok").length); assert.ok(p.steder.every((c) => c.mm >= 0 && c.rum));
  const med = planSvg(v.m, { diff: v.diff, plads: true }), uden = planSvg(v.m, { diff: v.diff }); assert.match(med, /\d,\d × \d,\d m</); assert.doesNotMatch(uden, /\d,\d × \d,\d m</); assert.ok(med.length > uden.length);
  if (p.smalle) assert.match(med, /\d+ cm/);
  assert.deepEqual(pladsAf({ walls: [] }), { rum: [], steder: [], smalle: 0 });
  for (const H of HUSE) for (const { v: x } of store(H.F)) { const q = pladsAf(x.m); assert.ok(q.rum.length >= 4 && q.rum.every((r) => r.m2 > 0)); }
});

// ---------------- Tegninger, som de ser ud i virkeligheden: forslagene må ikke forsvinde på grund af småting ----------------
const antal = (f) => f.reduce((n, I) => n + I.varianter.length, 0), aendret = (fn) => { const x = hus(); fn(x); return x; };
const gyldige = (f, navn) => { for (const { I, v } of store(f)) { const n = `${navn} – ${I.titel} – ${v.navn}`; assert.ok(validateModel(v.m).ok, n); for (const r of namedRooms(v.m)) assert.ok(harDoer(v.m, r) || (r.rects || []).some((bbox) => harDoer(v.m, { bbox })), `${n}: ${r.navn} har ingen dør`); assert.ok(v.passer.length > 15 && !/undefined|NaN/.test(v.passer + v.punkter.join(" ")), n + ": " + v.passer); } };
test("skæve vægge, for korte vægge, en skrå væg og manglende rumnavne giver stadig mange forslag – og det siges, hvad der er rettet", () => {
  const T = { "lidt skæve vægge": [(x) => x.walls.forEach((w, i) => { if (i % 3 === 0) { if (Math.abs(w.x1 - w.x2) < 5) w.x2 += 30; else w.y2 += 30; } }), /skæv/], "vægge slutter for kort": [(x) => { for (const w of x.walls) if (w.type === "int") { if (Math.abs(w.x1 - w.x2) < 5) w.y2 += w.y2 > w.y1 ? -150 : 150; else w.x2 -= 150; } }, /sluttede/],
    "en skrå indervæg": [(x) => x.walls.push({ x1: 9200, y1: 8300, x2: 10200, y2: 9300, thickness: 108, type: "int", openings: [] }), /skrå/], "ingen rumnavne": [(x) => { x.labels = []; }, /gættet/], "køkkenet har intet navn": [(x) => { x.labels = x.labels.filter((l) => l.text !== "Køkken"); }, /gættet: køkken/] };
  for (const [navn, [fn, re]] of Object.entries(T)) { const x = aendret(fn), foer = JSON.stringify(x), f = storeForslag(x); assert.ok(antal(f) >= 25, `${navn}: kun ${antal(f)} forslag`); assert.match(klargoer(x).noter.join(" "), re, navn); assert.equal(JSON.stringify(x), foer, navn + ": den gemte tegning er rørt"); gyldige(f, navn); }
  assert.equal(klargoer(m).m, m, "en ren tegning ændres ikke"); assert.deepEqual(klargoer(m).noter, []);
});
test("et lille bad eller værelse, der bliver stående, koster ikke forslagene", () => {
  const x = skitse(14, 8, [["STUE", 0, 0, 5, 4], ["SPISESTUE", 5, 0, 8.5, 4], ["VÆRELSE", 8.5, 0, 11.5, 4], ["VÆRELSE", 11.5, 0, 14, 4], ["KØKKEN", 0, 5, 4, 8], ["GANG", 0, 4, 14, 5], ["ENTRÉ", 4, 5, 6.5, 8], ["BAD", 6.5, 5, 7.9, 7], ["DEPOT", 6.5, 7, 7.9, 8], ["VÆRELSE", 7.9, 5, 10, 8], ["VÆRELSE", 10, 5, 14, 8]]);
  const f = storeForslag(x); assert.ok(antal(f) >= 5 && store(f).length >= 3, "forslag: " + antal(f)); gyldige(f, "små rum");
});
test("får huset ingen forslag, siges den konkrete grund", () => {
  assert.match(hvorforIngen(demoHouse()), /kun 2 lukkede rum/); assert.match(hvorforIngen({ walls: [] }), /ingen vægge/); assert.match(hvorforIngen(aendret((x) => { const w = x.walls.find((q) => q.type !== "int"); w.x2 += 1500; w.y2 -= 1500; })), /skrå ydervæg/);
});
test("huset har åbent køkken i forvejen: der er stadig mange store forslag", () => {
  const x = applyOps(hus(), [{ op: "fjern_vaeg", mellem: ["Køkken", "Spisestue 1"] }]).m, f = storeForslag(x); assert.ok(store(f).length >= 14, "store forslag: " + store(f).length); gyldige(f, "åbent køkken");
});
test("aflange parcelhuse: få, lange vægge tæller i meter – værelser lægges sammen, gangen kortes, entréen og hoveddøren bliver, og der er højst ét soveværelse", () => {
  const prog = (rum) => completeInterior(programToModel(normalizeProgram({ rum }))).model, r = (navn, antal) => ({ navn, antal });
  for (const [navn, x, min] of [["70'er-hus", prog(["Entré", "Køkken", "Stue", "Spisestue", "Bad", "Toilet", "Bryggers", "Soveværelse"].map((n) => r(n)).concat(r("Værelse", 3))), 15], ["nyere hus", prog(["Entré", "Bryggers", "Køkken-alrum", "Stue", "Bad", "Toilet", "Soveværelse"].map((n) => r(n)).concat(r("Værelse", 2))), 10]]) {
    const f = storeForslag(x); assert.ok(antal(f) >= min, `${navn}: ${antal(f)} forslag`); gyldige(f, navn); const vs = store(f).map(({ v }) => v);
    assert.ok(vs.some((v) => v.valg.slaa) && vs.some((v) => v.valg.kortgang), navn + ": de nye greb er med");
    for (const v of vs) { assert.ok(v.rum.filter((q) => q.role === "sove").length <= 1, `${navn} – ${v.navn}: to soveværelser`); assert.ok(v.rum.some((q) => q.role === "entre"), `${navn} – ${v.navn}: entréen er væk`); }
  }
  const v = bygSelv(hus(), { slaa: true }).v; assert.ok(v && v.valg.slaa && /lægges sammen/.test(v.punkter.join(" ")), "byg selv kan lægge værelser sammen");
});
