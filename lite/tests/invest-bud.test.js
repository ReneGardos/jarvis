import { test } from "node:test";
import assert from "node:assert/strict";
import { budChatHtml, budHtml, budTeaser, budText, filterNews, ideaCard, pickRecord, priceMap, snapshotPicks } from "../invest-bud.js";

const idea = (o = {}) => ({ symbol: "NVDA", key: "nvda", navn: "NVDA", klasse: "amerikansk aktie", score: 81, type: "Momentum", risiko: "Middel", kurs: 188.4, afkast_3m: 14.2, afkast_1aar: 41.5,
  grunde: ["Op 42 % på et år", "Over både 50- og 200-dages snit (optrend)"], advarsler: ["RSI 80 – steget meget på kort tid"], spark: [1, 2, 3], ...o });
const RES = { bud: [idea(), idea({ symbol: "novo", navn: "Novo", score: 70, risiko: "Lav", kurs: 400, klasse: "dansk aktie" })], svage: [idea({ symbol: "TSLA", navn: "TSLA", score: 22, type: "Svag", risiko: "Høj", grunde: [], advarsler: ["Ned 20 % på 3 måneder"] })],
  alle: [{ symbol: "NVDA", navn: "NVDA", score: 81, kurs: 188.4, risiko: "Middel" }, { symbol: "novo", navn: "Novo", score: 70, kurs: 400, risiko: "Lav" }, { symbol: "TSLA", navn: "TSLA", score: 22, kurs: 300, risiko: "Høj" }],
  tilbageblik: { dage: 63, top_antal: 5, top_snit_pct: 6.1, alle_snit_pct: 2.0, bund_snit_pct: -4.0, antal: 28, top: [] }, univers: 28, sprunget_over: 2, tid: 1766410000, metode: "Score 0–100 …", forbehold: "En målt rangliste, ikke en anbefaling." };

test("dagens bud gemmes én gang pr. dag, og regnskabet tæller kun tidligere dage", () => {
  let h = snapshotPicks([], RES, "2026-12-20");
  h = snapshotPicks(h, RES, "2026-12-20");
  assert.equal(h.length, 1); assert.deepEqual(h[0].bud.map((b) => [b.sym, b.kurs]), [["NVDA", 188.4], ["novo", 400]]);
  assert.equal(pickRecord(h, priceMap(RES), "2026-12-20").antal, 0);                        // samme dag tæller ikke
  const nu = { nvda: 207.24, novo: 380 };                                                    // +10 % og −5 %
  const r = pickRecord(h, nu, "2026-12-23");
  assert.equal(r.antal, 2); assert.equal(r.snit_pct, 2.5); assert.equal(r.positive_pct, 50); assert.equal(r.dage, 1);
  assert.deepEqual(r.rows.map((x) => [x.sym, x.pct]), [["NVDA", 10], ["novo", -5]]);
  assert.equal(snapshotPicks(h, { bud: [] }, "2026-12-24").length, 1);                       // ingen bud → intet gemmes
  assert.equal(Array.from({ length: 120 }, (_, i) => `2026-01-${i}`).reduce((a, d) => snapshotPicks(a, RES, d), []).length, 90);
});

test("bud-fanen viser grunde, advarsler, risiko, tilbageblik, svageste og forbehold", () => {
  const html = budHtml(RES, { record: pickRecord(snapshotPicks([], RES, "2026-12-20"), { nvda: 207.24, novo: 380 }, "2026-12-23") });
  for (const t of ["Jarvis' bud lige nu", "Op 42 % på et år", "RSI 80", "Risiko: Middel", "Holdt opskriften sidst?", "+6,10 %", "Svagest lige nu", "ikke en anbefaling", "Sådan er Jarvis' bud gået", "+2,50 %", "data-bud-sim=\"NVDA\"", "2 papirer kunne ikke måles"]) assert.ok(html.includes(t), t);
  assert.doesNotMatch(html, /style=/);
  assert.match(budHtml(null, { busy: true }), /gennemgår/); assert.match(budHtml(null, { fejl: "Nede" }), /Prøv igen/);
  assert.match(budHtml({ ...RES, bud: [] }), /Ingen papirer scorer højt nok/);
  assert.match(budHtml({ ...RES, tilbageblik: { ...RES.tilbageblik, top_snit_pct: 1 } }), /IKKE bedre/);
  assert.match(budTeaser(RES), /data-tab="bud"/); assert.match(ideaCard(idea({ navn: "<b>x" }), 1), /&lt;b&gt;x/);
});

test("chatten: kort med knapper der virker uden for siden, og tekst der ikke lover noget", () => {
  const html = budChatHtml(RES);
  assert.match(html, /data-mk="open:NVDA"/); assert.match(html, /data-mk="watch:novo"/); assert.doesNotMatch(html, /data-open=/);
  const txt = budText(RES);
  assert.match(txt, /ikke en anbefaling/); assert.match(txt, /1\. NVDA – score 81, risiko middel: Op 42 % på et år; .*OBS RSI 80/); assert.match(txt, /Tilbageblik/);
  assert.match(budText({ bud: [], univers: 28 }), /Ingen papirer/);
});

test("nyhedsfilter: danske, internationale og overskrifter om egne papirer", () => {
  const n = [{ titel: "Novo stiger efter opjustering", sprog: "da" }, { titel: "Stocks rally as Nvidia beats", sprog: "en" }, { titel: "Renten falder" , sprog: "da" }, { titel: "Innovation i medico" }];
  assert.equal(filterNews(n, "da").length, 2); assert.equal(filterNews(n, "int").length, 2); assert.equal(filterNews(n, "alle").length, 4);
  assert.deepEqual(filterNews(n, "mine", ["novo", "NVIDIA Corporation", "V"]).map((x) => x.titel.slice(0, 6)), ["Novo s", "Stocks"]);   // "Innovation" matcher ikke "novo"
});

test("chat-værktøjet market_ideas: kort + tekst, dagens bud gemmes, og knappen åbner fanen", async () => {
  const { runControl } = await import("../chat-actions.js");
  const { state } = await import("../core.js");
  state.settings.trader = { watch: ["novo", "NVDA"] }; state.settings.invest = {};
  const seen = [];
  const r = await runControl({ tool: "market_ideas" }, { api: { get: async (p) => { seen.push(p); return RES; } }, isConnected: () => true });
  assert.ok(r.ok, r.text); assert.match(seen[0], /^\/api\/markets\/ideas\?symbols=novo%2CNVDA$/);
  assert.match(r.html, /data-mk="tab:bud"/); assert.match(r.text, /ikke en anbefaling/);
  assert.equal(state.settings.invest.bud.length, 1);
});
