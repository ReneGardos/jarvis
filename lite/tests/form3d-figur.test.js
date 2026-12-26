// Naturtro figurer: hele, i ét stykke, kan stå, og kan findes, farves og rettes med ord.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkForm, cleanForm, meshForm } from "../form3d.js";
import { FIGURER, figur, figurNavn } from "../form3d-figur.js";
import { TEGNINGER, tegning } from "../form3d-flade.js";
import { formFromWords, parseForm, scaleForm, wantsForm } from "../form3d-ord.js";
import * as C from "../print3d-core.js";

const net = (s, res = 100) => checkForm(meshForm(s, { res })), ord = (t) => formFromWords(wantsForm(`lav en 3d-model af ${t}`));
test("alle figurer er lukkede, i ét stykke, kan stå og har fornuftig størrelse", () => {
  assert.equal(FIGURER.length, 48); for (const f of FIGURER) { const s = figur(f), c = net(s); assert.equal(c.open, 0, f); assert.equal(c.pieces, 1, f); assert.ok(c.stands, f); assert.ok(Math.max(...c.size) > 30 && Math.max(...c.size) < 260, `${f} ${c.size}`); assert.ok(s.parts.length < 260, f); }
});
test("figurerne findes med almindelige ord, også bøjet, men ikke i andre ord", () => {
  assert.equal(figurNavn("tigeren"), "tiger"); assert.equal(figurNavn("Hvalp"), "hund"); assert.equal(figurNavn("racerbil"), "sportsvogn"); for (const w of ["hundeskål", "bilnøgle", "katteholder", "kop", "", null]) assert.equal(figurNavn(w), "", w);
  const h = ord("en sort hest på 15 cm"); assert.ok(h.figur); assert.equal(h.navn, "Hest"); assert.ok(Math.abs(Math.max(...net(h).size) - 150) < 4, net(h).size); assert.equal(h.parts[0].color, ord("en sort hest").parts[0].color); assert.notEqual(h.parts[0].color, ord("en hest").parts[0].color);
  assert.match(wantsForm("lav en 3d-model af en tiger med hat på").rest, /hat/); assert.equal(wantsForm("lav en tiger"), null);   // i den almindelige chat skal man sige, at det er 3D
});
test("tegninger er farver, ikke form, og følger størrelsen", () => {
  for (const t of TEGNINGER) { const [p] = cleanForm([{ type: "ball", size: [40, 40, 40], at: [0, 0, 20], color: "#ffffff", farve2: "#000000", tegning: t, tegnstr: 8, tegnz: 20 }]); assert.equal(p.tegning, t); const g = tegning(p), S = new Set(); for (let i = 0; i < 900; i++) S.add(JSON.stringify(g((i % 30) - 15, ((i * 7) % 40) - 20, (i / 900) * 40))); assert.ok(S.size > 1, t); }
  assert.equal(cleanForm([{ type: "ball", r: 9, tegning: "vrøvl" }])[0].tegning, undefined); const s = { parts: cleanForm([{ type: "ball", r: 9, tegning: "striber", tegnstr: 4, farve2: "#000000" }]) }; assert.equal(scaleForm(s, 2).parts[0].tegnstr, 8);
});
test("mønstre med ord", () => {
  const s = figur("hest"), a = C.lavTegning(s, "giv den hvide striber"); assert.equal(a.spec.parts.find((p) => p.name === "krop").tegning, "striber"); assert.ok(a.spec.parts.filter((p) => p.tegning === "striber").length > 2); assert.ok(!C.lavTegning(a.spec, "fjern striberne").spec.parts.some((p) => p.tegning === "striber"));
  assert.equal(C.lavTegning(s, "gør den rød"), null); assert.equal(C.lavTegning(s, "hvor mange striber har en zebra?"), null);
});
test("AI'en kan bruge en figur og bygge videre på den", () => {
  const r = parseForm(JSON.stringify({ navn: "Politihund", figur: "hund", valg: { farve: "#333333" }, add: [{ name: "kasket", type: "cyl", r: 9, h: 4, at: [0, -30, 70] }], svar: "Klar" }), null); assert.equal(r.spec.navn, "Politihund"); assert.equal(r.spec.parts.at(-1).name, "kasket"); assert.ok(r.spec.parts.length > 20);
});
