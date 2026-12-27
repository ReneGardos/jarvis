// Tagetagens indretning: forslaget skal give rum, man kan stå og redde sig ud af, og planen skal med på alle tegninger.
import test from "node:test";
import assert from "node:assert/strict";
import { husFraTekst } from "../arkitekt-ord.js";
import { ansoegningsTjek } from "../ansoegning.js";
import { applyOps } from "../cad-ops.js";
import { facadeProSVG, outerBox } from "../cad-plan.js";
import { floorsOf } from "../cad.js";
import { drejHus } from "../drej-hus.js";
import { antalPlaner, harLoft, levelView, mergeLevel, planNavn, stairRise } from "../levels.js";
import { foreslaaLoft, loftFraTekst, loftRum, loftTjek, saetPaaTag, tagRedning } from "../loft.js";
import { hoejdeTjek, rumTjek } from "../myndighed.js";
import { facadeAabninger } from "../projekttegning.js";
import { hoejdeI, saetTagetage, tagdele, tagetage, tagflader } from "../tagetage.js";
import { drawingSet, setPdf } from "../tegningssaet.js";

const hus = (t = "Tegn et hus på 160 m² med fire værelser", type = "gable", pitch = 45) => { const m = husFraTekst(t).m; return { ...m, roof: { ...m.roof, type, pitch } }; }, forslag = (...a) => foreslaaLoft(hus(...a)).m;

test("forslag: alle opholdsrum har 2,3 m over 3,5 m², redningsåbning og 10 % dagslys, og der er trappe op", () => {
  for (const a of [["Tegn et hus på 120 m² med tre værelser og et bad"], [], ["Tegn et hus på 160 m² med fire værelser", "gable", 50]]) { const m = forslag(...a), R = loftRum(m); assert.ok(R.filter((r) => r.kind === "vaer").length >= 2, JSON.stringify(R.map((r) => r.navn))); assert.ok(R.some((r) => r.navn === "Bad")); assert.ok(R.some((r) => r.navn === "Gang")); assert.ok(R.filter((r) => r.kind === "vaer").every((r) => r.staa >= 3.5));
    for (const r of rumTjek(m, floorsOf(m)).rum.filter((q) => q.kind === "vaer")) { assert.ok(r.redning, r.navn); assert.ok(r.pct >= 10, `${r.navn} ${r.pct}`); } assert.ok(loftTjek(m).every((q) => q.level === "ok"), JSON.stringify(loftTjek(m).filter((q) => q.level !== "ok"))); assert.ok(tagdele(m).every((d) => !d.fejl)); assert.equal(new Set(R.map((r) => r.navn)).size, R.length); }
});
test("forslag: valmtag, to etager, for lavt tag og fladt tag", () => {
  const v = forslag(undefined, "hip", 50); assert.ok(tagdele(v).length > 3 && tagdele(v).every((d) => !d.fejl)); assert.equal((v.levels.tag.ext || []).flat().length, 0, "ingen gavlvinduer på valmtag");
  const to = forslag("Tegn et hus på 140 m² i to etager med tre værelser"); assert.equal(antalPlaner(to), 3); assert.ok(to.levels[1].items.some((t) => t.type === "trappe")); assert.equal(loftTjek(to).find((q) => q.id === "loft-trappe").level, "ok");
  assert.match(foreslaaLoft(hus(undefined, "gable", 20)).fejl, /stejlere/); assert.match(foreslaaLoft(hus(undefined, "flat", 2)).fejl, /fladt/);
});
test("planen for tagetagen kan rettes og gemmes, uden at etagerne røres", () => {
  const m = forslag(), k = floorsOf(m); assert.equal(planNavn(m, k), "Tagetage"); assert.equal(stairRise(m, 0), 2900); const v = levelView(m, k); assert.ok(v._loft); const n = mergeLevel(m, k, { ...v, labels: v.labels.map((l) => (l.text === "Værelse 1" ? { ...l, text: "Kontor" } : l)) }); assert.ok(loftRum(n).some((r) => r.navn === "Kontor")); assert.deepEqual(n.walls, m.walls); assert.equal(n.levels[1], undefined);
  const uden = saetTagetage(m, ""); assert.equal(harLoft(uden), false); assert.equal(antalPlaner(uden), 1); assert.equal(levelView(uden, 1), uden); assert.equal(tagflader(uden).length, 0);
  assert.equal(levelView(saetTagetage(hus(), "ny"), 1).walls.filter((w) => w.type === "int").length, 0, "tom tagetage får ikke stuens vægge");
});
test("kvist: øger areal og ståhøjde, regnes med i højdekontrollen og ses på facaden", () => {
  const m = forslag(), r = saetPaaTag({ ...m, levels: { tag: { ...m.levels.tag, items: [] } } }, { type: "kvist", rum: "Værelse 2" }); assert.ok(r.m, r.fejl); const d = tagdele(r.m)[0]; assert.equal(d.type, "kvist"); assert.equal(d.fejl, ""); assert.ok(d.top > d.front + 700); assert.ok(tagRedning(d).ok, JSON.stringify(tagRedning(d)));
  const uden = { ...m, levels: { tag: { ...m.levels.tag, items: [] } } }; assert.ok(tagetage(r.m).areal > tagetage(uden).areal); assert.ok(hoejdeI(r.m)((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2) >= 2300);
  const b = outerBox(m), g = (q) => ({ ...q, site: { grundPts: [[b.minX - 5200, b.minY - 5200], [b.maxX + 5200, b.minY - 5200], [b.maxX + 5200, b.maxY + 5200], [b.minX - 5200, b.maxY + 5200]] } }); assert.ok(hoejdeTjek(g(r.m)).margin <= hoejdeTjek(g(uden)).margin);
  const side = { "0,-1": "south", "0,1": "north", "1,0": "east", "-1,0": "west" }[d.dir.map((v) => v + 0).join()], tael = (q) => facadeProSVG(q, side).split("<polygon").length; assert.ok(tael(r.m) >= tael(uden) + 4);
});
test("med ord: tagvinduer, kvist og indretning", () => {
  assert.deepEqual(loftFraTekst("indret tagetagen"), { op: "indret_tagetage" }); assert.deepEqual(loftFraTekst("sæt to tagvinduer i badet mod syd"), { op: "paa_tag", type: "tagvindue", antal: 2, rum: "bad", side: "syd" }); assert.equal(loftFraTekst("lav en kvist på værelse 1").rum, "værelse 1"); assert.equal(loftFraTekst("sæt et vindue i stuen"), null); assert.equal(loftFraTekst("hvad koster en kvist?"), null);
  const r = applyOps(hus(), [{ op: "indret_tagetage" }]); assert.ok(r.m.levels.tag.walls.length > 3, r.fejl.join()); assert.match(saetPaaTag(hus(), {}).fejl, /ikke i brug/); assert.match(saetPaaTag(r.m, { rum: "Vinkælder" }).fejl, /intet|ikke noget rum/);
});
test("tegningssættet: plan, dagslys, skema og facader har tagetagen med, og PDF'en kan laves", async () => {
  const m = forslag(), A = drawingSet(m, { images: false }).ark, find = (nr) => A.find((a) => a.nr === nr); assert.match(find("A-18").svg, /Rum i tagetagen/); assert.ok(find("A-51")); assert.match(find("S-01").svg, /Tagvindue/); for (const a of A) assert.doesNotMatch(a.svg, /NaN|undefined/, a.nr);
  assert.ok(["south", "north", "east", "west"].some((s) => facadeAabninger(m, s).some((o) => o.kode.startsWith("T.V")))); assert.ok((await setPdf(m, { kun: "ansoegning" })).pdf); assert.equal(ansoegningsTjek(m).find((q) => q.id === "tagetage-rum").level, "ok");
});
test("huset drejes: tagetagen følger med", () => { const m = forslag(), r = drejHus(m, 90); assert.ok(r.m, r.fejl); assert.ok(tagdele(r.m).every((d) => !d.fejl), JSON.stringify(tagdele(r.m).map((d) => d.fejl))); assert.equal(loftRum(r.m).length, loftRum(m).length); });
