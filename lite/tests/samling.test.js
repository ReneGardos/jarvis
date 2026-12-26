// Værktøjerne samlet i familier: intet må forsvinde, og hver side skal kende sine naboer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DUBLET, FAMILIER, HUBS, KATEGORIER, faner, forsideFor, maerke, passer, saml } from "../samling.js";
import { laesKnap, medSeneste } from "../menu-layout.js";
import { find } from "../viden-ui.js";
import { genvejsfrist, grupper } from "../opgaver-ui.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const D = []; for (const m of html.matchAll(/class="sheet-cat">([^<]+)<|<button data-tool="([a-z0-9]+)">(.*?)<\/button>/g)) { if (m[1]) D.push({ cat: m[1], items: [] }); else D.at(-1).items.push(laesKnap({ tool: m[2], html: m[3] })); }
const alle = D.flatMap((c) => c.items.map((i) => i.tool));

test("hvert værktøj i index.html står præcis ét sted i menuen", () => {
  const vist = saml(D).flatMap((c) => c.items).flatMap((f) => f.alle.map((i) => i.tool));
  assert.deepEqual([...vist].sort(), alle.filter((t) => !DUBLET[t]).sort());
  assert.ok(D.flatMap((c) => c.items).every((i) => i.navn && !/<|&amp;/.test(i.navn)));
  for (const f of FAMILIER) { assert.ok(KATEGORIER.includes(f.cat), f.id); for (const t of f.alle) assert.ok(alle.includes(t), `${t} findes ikke i index.html`); }
});

test("et nyt værktøj får sin egen familie, og skjulte og egne genveje følger med", () => {
  const ny = [...D, { cat: "Jarvis Labs", items: [{ tool: "labny", navn: "Værksted", tip: "3D", ikon: "gear" }] }];
  const f = saml(ny).flatMap((c) => c.items).find((x) => x.navn === "Jarvis Labs"); assert.deepEqual(f.alle.map((i) => i.tool), ["labny"]);
  const s = saml(D, { hidden: ["dag", "lab"], custom: [{ id: "c_1", label: "Min" }] }).flatMap((c) => c.items);
  assert.ok(!s.some((x) => x.id === "f-lab")); assert.equal(forsideFor(s.find((x) => x.id === "f-dag")), "status"); assert.ok(s.some((x) => x.custom));
});

test("faner: kun rigtige sider, kun det brugeren må, og ingen linje med én fane", () => {
  const sider = ["indbakke", "mail", "reply", "company", "routines", "shortcuts", "tegning"];
  assert.deepEqual(faner("mail", { sider }).alle.map((x) => x.navn), ["Samlet indbakke", "Mail", "Svar på besked"]);
  assert.equal(faner("agents", { sider }).nu, "company");
  assert.equal(faner("tegning", { sider }), null); assert.equal(faner("mail", { sider, maa: (t) => t === "mail" }), null); assert.equal(faner("home", { sider }), null);
  for (const h of HUBS) assert.equal(faner(h, { sider }), null);
});

test("søgning finder på navn, hjælpetekst og andre ord", () => {
  const i = D.flatMap((c) => c.items), g = i.find((x) => x.tool === "grafik");
  assert.ok(passer("canva plakat", g) && !passer("canva beton", g) && passer("todo", i.find((x) => x.tool === "tasks")));
});

test("mærkat viser kun rigtige tal", () => {
  const nu = new Date(2026, 11, 26, 12);
  assert.equal(maerke("f-dag", { tasks: [] }, nu), null);
  assert.equal(maerke("f-dag", { tasks: [{ due: new Date(2026, 11, 25).toISOString() }, {}] }, nu).tekst, "1 over tid");
  assert.equal(maerke("f-dag", { tasks: [{}, { done: true }] }, nu).tekst, "1 åben opgave");
  assert.deepEqual(medSeneste(["a", "b"], "b"), ["b", "a"]);
});

test("opgaver: grupper efter frist, og genveje giver en frist i fremtiden", () => {
  const nu = new Date(2026, 11, 26, 14), t = (d) => ({ due: d && d.toISOString(), priority: 2 });   // en lørdag
  assert.deepEqual(grupper([t(new Date(2026, 11, 26, 9)), t(new Date(2026, 11, 26, 20)), t(new Date(2026, 11, 27, 9)), t(new Date(2027, 0, 3)), t(null), { done: true }], nu).map(([n, l]) => [n, l.length]),
    [["Over tid", 1], ["I dag", 1], ["I morgen", 1], ["Senere", 1], ["Uden frist", 1]]);
  assert.equal(genvejsfrist("idag", nu), "2026-12-26T17:00"); assert.equal(genvejsfrist("imorgen", nu), "2026-12-27T09:00"); assert.equal(genvejsfrist("uge", nu), "2026-12-28T09:00");
  assert.equal(genvejsfrist("idag", new Date(2026, 11, 26, 23, 30)), "2026-12-26T23:59"); assert.equal(genvejsfrist("uge", new Date(2026, 11, 28, 8)), "2027-01-04T09:00");
});

test("viden: søgning i alle ord og emne", () => {
  const l = [{ title: "Terrasse", text: "fald 20 promille", category: "Byg" }, { title: "Pris", text: "timepris" }];
  assert.equal(find(l, { q: "fald terrasse" }).length, 1); assert.equal(find(l, { kat: "Andet" })[0].title, "Pris"); assert.equal(find(l, { q: "fald", kat: "Andet" }).length, 0);
});
