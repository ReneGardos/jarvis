import test from "node:test";
import assert from "node:assert/strict";
import { HUS } from "./plantrace.test.js";
import { traceToModel } from "../plan-trace.js";
import { validateModel, mesh3d, demoHouse } from "../cad.js";
import { namedRooms } from "../cad-ops.js";
import { storeForslag, basePlan, planDiff, scopeOf, planSvg, roleOf, modernScore, haveside, medHaveside, forskel, lignerHinanden, koekkenFlyt, OMBYG_PRISER, PRISKILDER } from "../plan-improve.js";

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
test("Renés hus får seks idéer med 3–4 varianter hver (Køkkenet flytter: mindst 2, resten ligner dem i de andre idéer)", () => {
  assert.deepEqual(F.map((I) => I.id), ["familie", "aaben", "flest", "koekken", "hjemme", "minimal"]);
  for (const I of F) assert.ok(I.varianter.length >= (I.id === "koekken" ? 2 : 3) && I.varianter.length <= 4, `${I.titel}: ${I.varianter.length} varianter`);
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
      assert.ok(v.vaegge >= 3, navn + " ændrer for lidt: " + v.vaegge);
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
      if (inde.some((t) => t.type === "koekkenoe")) oer++; if (inde.some((t) => t.type === "spisebord")) borde++; if (inde.some((t) => t.type === "sofa")) sofaer++;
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
