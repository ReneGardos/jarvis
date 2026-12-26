import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as K from "../teknik.js";
import { controlHelpFor, describe, runControl } from "../chat-actions.js";
import { needsActions } from "../budget.js";

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const tetra = (d = 0) => { const a = [d, 0, 0], b = [d + 10, 0, 0], c = [d, 20, 0], e = [d, 0, 30]; return [a, c, b, a, b, e, b, c, e, a, e, c].flat(); };
function stl(v) { const n = v.length / 9, b = new ArrayBuffer(84 + n * 50), d = new DataView(b); d.setUint32(80, n, true); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) d.setFloat32(84 + i * 50 + 12 + k * 4, v[i * 9 + k], true); return b; }

test("teknik: STL deles i de stykker, der ikke hænger sammen, med rigtige mål", () => {
  const P = K.modelParts(stl([...tetra(), ...tetra(50)]), "STL");
  assert.equal(P.length, 2); assert.deepEqual(P[0].size, [10, 20, 30]); assert.equal(P[1].name, "Del 2");
  const txt = new TextEncoder().encode("solid x\nfacet normal 0 0 0\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid").buffer;
  assert.equal(K.modelParts(txt, "STL")[0].tris.length, 9);
  assert.throws(() => K.parseSTL(new TextEncoder().encode("ikke en model").buffer), /STL/);
});

test("teknik: OBJ beholder delenes navne og tåler negative indeks", () => {
  const P = K.modelParts(new TextEncoder().encode("o Aksel\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Hus\nv 0 0 5\nv 1 0 5\nv 0 1 5\nf -3/1 -2/2 -1/3\n").buffer, "OBJ");
  assert.deepEqual(P.map((p) => p.name), ["Aksel", "Hus"]);
  assert.throws(() => K.parseOBJ("v 0 0 0\nf 1 2 9"), /OBJ/);
});

test("teknik: adskillelse flytter delene væk fra midten og lader modellen være samlet ved 0", () => {
  const whole = { size: [100, 10, 10], mid: [50, 5, 5] };
  assert.deepEqual(K.explodeOffset({ mid: [90, 5, 5], index: 1 }, whole, 0), [0, 0, 0]);
  assert.ok(K.explodeOffset({ mid: [90, 5, 5], index: 1 }, whole, 1)[0] > 0 && K.explodeOffset({ mid: [10, 5, 5], index: 0 }, whole, 1)[0] < 0);
  assert.ok(K.explodeOffset({ mid: [50, 5, 5], index: 2 }, whole, 1)[0] > 0, "dele inde i hinanden skilles langs den længste led");
});

const F = (o) => ({ id: 1, kind: "function", name: "", text: "Tømmer maskinen", status: "hypothesis", evidence: [], ...o });
test("teknik: status og kilde vises altid, og farlige links og HTML slipper ikke igennem", () => {
  assert.match(K.factHTML(F()), /AI-antagelse[\s\S]*Ingen kilde/);
  const h = K.factHTML(F({ status: "manufacturer", text: "<img onerror=x>", evidence: [{ url: "javascript:alert(1)", title: "<b>x</b>", origin: "manufacturer", quote: "drain pump" }] }));
  assert.ok(!h.includes("<img onerror") && !h.includes("javascript:") && !h.includes("<b>x</b>")); assert.match(h, /Fra fabrikanten[\s\S]*drain pump/);
  assert.match(K.identityHTML({ name: "X", status: "probable", confidence: 0.63, evidence: [{ text: "Læst på skilt", weight: 0.5 }], conflicts: ["Uenige"] }), /63 %[\s\S]*Læst på skilt[\s\S]*Uenige/);
});

const D = { id: 4, symptom: "Larmer", outcome: "open", causes: [{ name: "Blokeret filter", level: "probable", why: "Brummer", checks: ["Se efter"], professional_checks: ["Mål på motoren"], evidence: [] }, { name: "Slidt leje", level: "possible", tested: "ruled_out", why: "x", evidence: [] }] };
test("teknik: fejl vises som hypoteser, og fagmandens arbejde står for sig", () => {
  const h = K.diagnosisHTML(D);
  assert.match(h, /Ingen er bekræftet/); assert.match(h, /Kontrollér selv[\s\S]*Se efter[\s\S]*Kun for en fagmand[\s\S]*Mål på motoren/); assert.match(h, /Udelukket/);
  assert.ok(!/>Bekræftet</.test(h)); assert.equal(K.diagnosisHTML(null), "");
  const p = K.planHTML({ cause: "Blokeret filter", cause_level: "probable", difficulty: "let", solution: "Rens", steps: ["Åbn"], parts: [{ name: "Pumpe", part_number: "" }], safety: [] }, { id: 4 });
  assert.match(p, /delnummer ikke fundet/); assert.match(p, /ikke på fabrikantens/);
});

test("teknik: principskitsen har kun rigtige dele, og CAD-kortet siger, hvad filen ikke viser", () => {
  const s = K.systemSVG([{ id: 1, name: "Motor" }, { id: 2, name: "Pumpe" }], [{ from: "Motor", to: "Pumpe", how: "rem" }, { from: "Motor", to: "Findes ikke" }]);
  assert.equal((s.match(/<path/g) || []).length, 1); assert.match(s, /data-comp="2"/); assert.equal(K.systemSVG([{ name: "Motor" }]), "");
  const c = K.cadHTML({ name: "m.step", format: "STEP", units: "mm", size: null, parts: [], assembly: [{ parent: "A", child: "B", count: 2 }, { parent: "B", child: "A", count: 1 }, { parent: "Top", child: "A", count: 1 }], limits: ["Fladerne vises ikke"] }, 3);
  assert.match(c, /Top[\s\S]*2 stk\.[\s\S]*Fladerne vises ikke/); assert.ok(!c.includes("data-view3d"), "STEP kan ikke vises i 3D");
  assert.match(K.cadHTML({ name: "m.stl", format: "STL", size: [1, 2, 3] }, 3), /data-view3d="3"/);
});

test("teknik: chatten kan slå tidligere viden op og siger ærligt, når den mangler", async () => {
  for (const t of ["Hvad ved du om min vaskemaskine?", "Har du set den fejl før på pumpen?", "Find en reservedel til motoren"]) { assert.ok(needsActions(t), t); assert.ok(controlHelpFor(t, []).includes("engineering_lookup"), t); }
  assert.match(describe({ tool: "engineering_lookup", q: "pumpe" }), /pumpe/);
  const got = []; const api = { get: async (p) => { got.push(p); return { objects: [{ id: 7, name: "Nordvask", status_label: "Genkendt", documented: 3 }], results: [{ object: "Nordvask", component: "Pumpe", kind_label: "Funktion", name: "", text: "Tømmer", status_label: "Fra fabrikanten", evidence: [] }] }; } };
  const r = await runControl({ tool: "engineering_lookup", q: "vaskemaskine æ" }, { api, isConnected: () => true, isOwner: () => true });
  assert.ok(r.ok); assert.match(r.text, /Fra fabrikanten/); assert.match(r.html, /data-teknik-obj="7"/); assert.match(got[0], /q=vaskemaskine%20%C3%A6/);
  const none = await K.runTeknik({ q: "ukendt" }, { get: async () => ({ objects: [], results: [] }) });
  assert.match(none.text, /ikke undersøgt/);
});

test("teknik: siden kan findes i menuen og ligger i appens lager", () => {
  assert.ok(src("index.html").includes('data-tool="teknik"') && src("index.html").includes("teknik.css"));
  for (const f of ["teknik.css", "teknik.js", "teknik-3d.js", "teknik-ui.js"]) assert.ok(src("sw.js").includes(`"${f}"`), f);
  assert.equal((src("app.js").match(/"teknik"/g) || []).length, 3);
});
