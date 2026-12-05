import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../floorplan.js";
import { toIFC, toDXF, validateModel, estimate } from "../cad.js";

const CASES = [
  "tegn et hus på 10×8 m med stue, køkken, 2 værelser og bad",
  "plantegning af et hus på 150 m2 med køkken-alrum, stue, soveværelse, 3 værelser, 2 badeværelser, bryggers og entré, valmtag",
  "lille sommerhus 6x7 m",
  "hus med garage, stue, køkken, 3 værelser, bad, toilet og kontor, 18 x 9 m",
  "lav en plantegning over et hus",
];

test("parseProgram læser mål, areal, rum med antal og tag", () => {
  const p = F.parseProgram("Hus 12,5 x 9 m, 140 m2, køkken-alrum, stue, tre værelser, 2 badeværelser, bryggers, valmtag 25°");
  assert.equal(p.width, 12500); assert.equal(p.depth, 9000); assert.equal(p.area, 140);
  const n = (t) => p.rooms.filter((r) => r.type === t).length;
  assert.equal(n("alrum"), 1); assert.equal(n("stue"), 1); assert.equal(n("vaerelse"), 3); assert.equal(n("bad"), 2); assert.equal(n("bryggers"), 1);
  assert.equal(n("koekken"), 0, "køkken-alrum tælles ikke også som køkken");
  assert.deepEqual(p.roof, { type: "hip", pitch: 25 });
  assert.equal(F.parseProgram("soveværelse og badeværelse").rooms.map((r) => r.type).join(), "sove,bad");
});

for (const c of CASES) {
  test(`planløsning er gyldig og komplet: ${c.slice(0, 40)}`, () => {
    const m = F.planFromText(c);
    const v = validateModel(m);
    assert.deepEqual(v.errors, []);
    // Hvert rum har mindst én dør på sin kant
    for (const r of m.rooms) {
      const has = m.walls.some((w) => w.openings.some((o) => {
        if (o.type !== "door") return false;
        const horiz = Math.abs(w.y1 - w.y2) < 1;
        const x = horiz ? Math.min(w.x1, w.x2) + (w.x2 >= w.x1 ? o.pos : Math.max(w.x1, w.x2) - Math.min(w.x1, w.x2) - o.pos) : w.x1;
        const y = horiz ? w.y1 : Math.min(w.y1, w.y2) + (w.y2 >= w.y1 ? o.pos : Math.max(w.y1, w.y2) - Math.min(w.y1, w.y2) - o.pos);
        return x >= r.x0 - 1 && x <= r.x1 + 1 && y >= r.y0 - 1 && y <= r.y1 + 1;
      }));
      assert.ok(has, `${r.name} mangler en dør`);
    }
    // Åbninger overlapper ikke på samme væg
    for (const w of m.walls) for (let i = 1; i < w.openings.length; i++) assert.ok(w.openings[i].pos - w.openings[i].width / 2 >= w.openings[i - 1].pos + w.openings[i - 1].width / 2, "åbninger overlapper");
    // Rum-genkendelse finder alle rum med rigtige navne
    const found = F.detectRooms(m).map((r) => r.name).sort();
    assert.deepEqual(found, m.rooms.map((r) => r.name).sort());
    // Eksport virker stadig
    assert.ok(toIFC(m).includes("IFCWALL")); assert.ok(toDXF(m).includes("EOF")); assert.ok(estimate(m).windows > 0);
    // SVG er velformet nok til at blive vist
    const svg = F.planSVG(m);
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>") && !svg.includes("NaN") && !svg.includes("undefined"));
  });
}

test("ydermål svarer til det ønskede og opholdsrum opfylder 10 %-reglen", () => {
  const m = F.planFromText("hus 10x8 m med stue, køkken, 2 værelser og bad");
  const ob = F.outerBox(m);
  assert.equal(ob.w, 10000); assert.equal(ob.d, 8000);
  for (const r of m.rooms.filter((x) => ["stue", "koekken", "sove", "vaerelse"].includes(x.type))) {
    const net = ((r.x1 - r.x0 - 100) * (r.y1 - r.y0 - 100)) / 1e6;
    let glass = 0;
    for (const w of m.walls.filter((x) => x.type === "ext")) for (const o of w.openings) {
      const horiz = Math.abs(w.y1 - w.y2) < 1;
      const x = horiz ? (w.x2 > w.x1 ? w.x1 + o.pos : w.x1 - o.pos) : w.x1, y = horiz ? w.y1 : (w.y2 > w.y1 ? w.y1 + o.pos : w.y1 - o.pos);
      if (x >= r.x0 - 1 && x <= r.x1 + 1 && y >= r.y0 - 1 && y <= r.y1 + 1) glass += (o.width * o.height * (o.type === "door" ? 0.6 : 0.75)) / 1e6;
    }
    assert.ok(glass >= net * 0.1 - 0.05, `${r.name}: glas ${glass.toFixed(2)} m² < 10 % af ${net.toFixed(1)} m²`);
  }
});

test("ret planen med ord", () => {
  const m = F.planFromText("hus 10x8 med stue, køkken, 2 værelser og bad");
  const stue = (mm) => F.planSummary(mm).rooms.find((r) => r.name === "Stue").area;
  const bigger = F.layoutPlan(F.applyEdit(m.meta.spec, "gør stuen større").program);
  assert.ok(stue(bigger) > stue(m));
  const office = F.applyEdit(m.meta.spec, "tilføj et kontor");
  assert.ok(F.layoutPlan(office.program).rooms.some((r) => r.type === "kontor"));
  const resized = F.layoutPlan(F.applyEdit(m.meta.spec, "huset skal være 14x9 m").program);
  assert.equal(F.outerBox(resized).w, 14000);
  assert.equal(F.applyEdit(m.meta.spec, "noget helt andet").changes.length, 0);
});

test("rum-genkendelse virker også på håndtegnede modeller", async () => {
  const { demoHouse } = await import("../cad.js");
  const rooms = F.detectRooms(demoHouse());
  // Demohuset har kun tre indervægsstykker: venstre side og øverste højre rum hænger sammen → 2 lukkede områder
  assert.equal(rooms.length, 2);
  const net = rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(net > 65 && net < 80, `nettoareal ${net}`);
});

test("AI-program tolkes sikkert", () => {
  const p = F.programFromAI('{"bredde_m":9,"dybde_m":12,"rum":[{"type":"stue"},{"type":"hack"},{"type":"bad","areal_m2":7}]}');
  assert.equal(p.width, 12000); assert.equal(p.rooms.length, 2); assert.equal(p.rooms[1].area, 7);
  assert.equal(F.programFromAI("ikke json").rooms.length, 0);
});
