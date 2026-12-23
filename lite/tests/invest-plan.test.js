import { test } from "node:test";
import assert from "node:assert/strict";
import { averagesText, bySymbol, fanSvg, normPlan, savings, savingsHtml, targetHtml, targetPlan } from "../invest-plan.js";
import { chartSvg } from "../invest.js";

const P = bySymbol([{ sym: "NVDA", navn: "Nvidia", vaerdi_dkk: 5000 }, { sym: "nvda", navn: "Nvidia", vaerdi_dkk: 1000 }, { sym: "novo", navn: "Novo <b>", vaerdi_dkk: 4000 }, { sym: "x", vaerdi_dkk: null }]);

test("målfordeling: samme papir samles, og indskud fordeles uden salg", () => {
  assert.deepEqual(P.map((p) => [p.key, p.vaerdi]), [["nvda", 6000], ["novo", 4000]]);
  const t = targetPlan(P, { nvda: 50, novo: 50 }, 0);
  assert.ok(t.ok); assert.deepEqual(t.rows.map((r) => r.forskel), [-1000, 1000]); assert.equal(t.stoerst, 10);
  const i = targetPlan(P, { nvda: 50, novo: 50 }, 1000);                       // 11.000 i alt → novo mangler 1.500, nvda ligger 500 over
  assert.deepEqual(i.rows.map((r) => r.nye), [0, 1000]);
  const s = targetPlan(P, { nvda: 55, novo: 45 }, 10001); assert.equal(s.rows.reduce((x, r) => x + r.nye, 0), 10001);   // hver krone fordeles
  assert.equal(targetPlan(P, { nvda: 50, novo: 30 }).ok, false); assert.equal(targetPlan([], {}).ok, false);
  const h = targetHtml(P, { nvda: 50, novo: 50 }, 1000);
  for (const must of [/mangler 1\.500 kr\./, /ligger 500 kr\. over/, /uden at sælge noget/, /Novo &lt;b&gt;/, /Jarvis vælger ikke målet/, /skat, som ikke er med/]) assert.match(h, must);
  assert.match(targetHtml(P, { nvda: 50, novo: 30 }), /mangler 20,0/); assert.doesNotMatch(targetHtml(P, {}), /Afstand til dit mål/); assert.match(targetHtml([]), /Mine papirer/);
});

test("opsparing: stemmer med renteformlen uden udsving, er stabil og siger sine antagelser", () => {
  const f = 1.06 ** (1 / 12); let v = 10000; for (let m = 0; m < 120; m++) v = v * f + 1000;
  const fast = savings({ start: 10000, md: 1000, aar: 10, afkast: 6, udsving: 0, omk: 0 });
  assert.ok(Math.abs(fast.slut.midt - v) < 2, `${fast.slut.midt} ~ ${v}`); assert.equal(fast.slut.lav, fast.slut.hoej); assert.equal(fast.slut.ind, 130000); assert.equal(fast.tab_pct, 0); assert.equal(fast.omk_kr, 0);
  const a = savings({ start: 0, md: 1000, aar: 15 }), b = savings({ start: 0, md: 1000, aar: 15, afkast: 6, udsving: 15, omk: 0.5 });
  assert.deepEqual(a.slut, b.slut); assert.ok(a.slut.lav < a.slut.midt && a.slut.midt < a.slut.hoej); assert.ok(a.omk_kr > 0 && a.nutid < a.slut.midt);
  const e = savings({ start: 100000, md: 0, aar: 1, afkast: 6, udsving: 15, omk: 0 }).slut;       // lognormal: 10 %- og 90 %-grænsen kan regnes i hånden
  const s = 0.15 / 1.06, mu = Math.log(1.06) - s * s / 2; for (const [k, z] of [["lav", -1.2816], ["hoej", 1.2816]]) assert.ok(Math.abs(e[k] / (100000 * Math.exp(mu + s * z)) - 1) < 0.02, k);
  assert.deepEqual(normPlan({ start: "50.000", md: "1.500", aar: "99", afkast: "7,5", udsving: "", omk: "-1" }), { start: 50000, md: 1500, aar: 40, afkast: 7.5, udsving: 15, omk: 0 });
  const h = savingsHtml({}); for (const must of [/ikke en prognose/, /uden skat/, /dårligt forløb/, /name="afkast"/, /class="baand"/]) assert.match(h, must); assert.doesNotMatch(h + fanSvg(a.aar), /NaN|undefined/);
  const t0 = performance.now(); savings({ aar: 40, md: 777 }); assert.ok(performance.now() - t0 < 1500);
});

test("gennemsnitslinjer på grafen", () => {
  const p = [[1e9, 100], [1e9 + 86400, 101], [1e9 + 172800, 110]], snit = { 50: [null, 99, 100], 200: [98, 100, 99] };
  const g = chartSvg(p, { snit }); assert.match(g, /class="snit s50" d="M/); assert.match(g, /class="snit s200"/); assert.doesNotMatch(chartSvg(p, { snit: { 50: [1] } }), /class="snit/); assert.doesNotMatch(chartSvg(p), /class="snit/);
  const t = averagesText(p, snit); assert.match(t, /\+10,00 % fra 50-dages snittet og \+11,11 % fra 200-dages/); assert.match(t, /gik over 200-dages linjen/);
  assert.equal(averagesText(p, null), "");
});
