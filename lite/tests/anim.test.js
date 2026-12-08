import { test } from "node:test";
import assert from "node:assert/strict";
import { ANIMS, byId, drawFrame, norm, pick, W, H } from "../anim.js";
import { needsActions } from "../budget.js";
import { controlHelpFor } from "../chat-actions.js";

// Et falsk canvas: alle kald er tilladt, measureText svarer med en bredde, og vi tæller hvad der tegnes.
function fakeCtx() {
  const calls = { fillText: [], n: 0 };
  return new Proxy({ calls }, { get(t, k) { if (k in t) return t[k]; if (k === "measureText") return (s) => ({ width: String(s).length * 12 }); if (k === "fillText") return (s) => { calls.fillText.push(String(s)); calls.n++; };
    return typeof k === "string" && /^[a-z]/.test(k) && !["font", "fillStyle", "strokeStyle", "lineWidth", "globalAlpha", "textAlign", "textBaseline", "lineJoin", "lineCap", "shadowColor", "shadowBlur"].includes(k) ? () => { calls.n++; } : undefined; }, set(t, k, v) { t[k] = v; return true; } });
}

test("der er 30 skabeloner med unikke id'er, navne, varighed og et eksempel", () => {
  assert.equal(ANIMS.length, 30); assert.equal(new Set(ANIMS.map((a) => a.id)).size, 30); assert.equal(new Set(ANIMS.map((a) => a.navn)).size, 30);
  for (const a of ANIMS) { assert.ok(a.sek >= 3 && a.sek <= 8, a.id); assert.ok(a.eks.titel, a.id); assert.equal(typeof a.draw, "function"); }
  assert.equal(W / H, 9 / 16);
});

test("alle 30 tegner uden fejl – med eksempel, tomme felter og skæve input – i start, midte og slut", () => {
  const input = [{}, { titel: "", punkter: [], tal: [] }, { titel: "x".repeat(200), under: "y".repeat(200), punkter: Array(20).fill("Et meget langt punkt der ikke kan være der"), tal: "1 2 3 4 5 6 7 8 9 10 11" },
    { titel: "Én", punkter: ["kun ét"], tal: [0] }, { tal: [-5, -5, -5] }, { titel: "<b>&</b>", tal: "abc" }];
  for (const a of ANIMS) for (const raw of input) for (const p of [0, 0.01, 0.33, 0.5, 0.77, 1]) {
    const c = fakeCtx();
    assert.doesNotThrow(() => a.draw(c, p, norm(raw, a.eks)), `${a.id} p=${p} ${JSON.stringify(raw).slice(0, 40)}`);
    assert.ok(c.calls.n > 0, a.id);
  }
});

test("brugerens tekst kommer med på det færdige billede, og tomme felter får eksemplet", () => {
  const c = fakeCtx(); drawFrame(c, "taeller", 1, { titel: "kunder i år", tal: "1.250" });
  assert.ok(c.calls.fillText.includes("1.250")); assert.ok(c.calls.fillText.includes("kunder i år"));
  const d = fakeCtx(); drawFrame(d, "kvittering", 1, {}); assert.ok(d.calls.fillText.includes("44.000"));       // 18.500 + 24.000 + 1.500
  assert.equal(drawFrame(fakeCtx(), "findes-ikke", 0.5, {}).id, ANIMS[0].id);                                    // ukendt id → første skabelon
  assert.doesNotThrow(() => drawFrame(fakeCtx(), "graf", NaN, null));
});

test("input ryddes op: danske tal, linjeskift, højst 6 punkter og 8 tal", () => {
  const n = norm({ titel: " Hej ", punkter: "a\nb; c", tal: "1.250 3,5 x 7" }, {});
  assert.deepEqual(n.punkter, ["a", "b", "c"]); assert.deepEqual(n.tal, [1250, 3.5, 7]);
  assert.equal(norm({ punkter: Array(9).fill("p") }, {}).punkter.length, 6); assert.equal(norm({ tal: Array(12).fill(1) }, {}).tal.length, 8);
  assert.deepEqual(norm({}, { titel: "T", under: "U", tal: [1] }), { titel: "T", under: "U", punkter: [], tal: [1] });
  assert.equal(norm({ titel: "Min" }, { under: "eksempel" }).under, "");                                         // egen titel → eksemplets undertekst følger ikke med
});

test("skabelonen findes ud fra almindelige ord, og chatten får værktøjet", () => {
  for (const [t, id] of [["lav en klaptavle med afgang", "klaptavle"], ["graf over omsætningen", "graf"], ["tæl op til 365", "taeller"], ["et hologram af projektet", "hologram"], ["før og efter billede", "foer_efter"], ["neonskilt", "neon"]]) assert.equal(pick(t), id, t);
  assert.equal(pick("noget helt andet"), null); assert.equal(byId("isbjerg").navn, "Isbjerg");
  for (const t of ["lav en animation med klaptavle", "animér mine tal"]) { assert.ok(needsActions(t), t); assert.match(controlHelpFor(t), /"tool":"animate"/, t); }
  assert.doesNotMatch(controlHelpFor("hvad er klokken"), /"tool":"animate"/);
});

test("videoformat, filnavn og tal der tæller op i forsidekortene", async () => {
  const { pickMime, fileName, animateTool } = await import("../anim-ui.js");
  assert.equal(pickMime((m) => m === "video/webm"), "video/webm"); assert.equal(pickMime((m) => m.startsWith("video/mp4")), "video/mp4;codecs=avc1");
  assert.equal(pickMime(() => false), ""); assert.equal(pickMime(() => { throw new Error("x"); }), "");
  assert.equal(fileName(byId("foer_efter"), "mp4"), "før-og-efter.mp4");
  let gik = "";
  const r = await animateTool({ beskrivelse: "en klaptavle", titel: "AFGANG 09:30" }, { go: (p) => (gik = p) });
  assert.ok(r.ok); assert.equal(gik, "animationer"); assert.match(r.text, /Klaptavle/);
  const { state } = await import("../core.js"); assert.equal(state.settings.anim.id, "klaptavle"); assert.equal(state.settings.anim.data.titel, "AFGANG 09:30");
  const { splitNumber } = await import("../widget-ui.js");
  assert.deepEqual(splitNumber("100.600"), { pre: "", val: 100600, dec: 0, post: "" }); assert.deepEqual(splitNumber("50 %"), { pre: "", val: 50, dec: 0, post: " %" });
  assert.deepEqual(splitNumber("+10,5 %"), { pre: "+", val: 10.5, dec: 1, post: " %" }); assert.equal(splitNumber("–"), null); assert.equal(splitNumber("1"), null);
});
