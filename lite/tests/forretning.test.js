import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor, describe } from "../chat-actions.js";
import { scoreJournal, trackRecord, marketHtml } from "../forretning.js";

const RES = {
  plan: { navn: "Vinduespolering Pro", slogan: "Rene vinduer", resume: "Abonnement.", feedback: "Churn om vinteren.", eksperimenter: [{ test: "Landingsside", succeskriterie: "20 tilmeldinger" }], _kilder: [{ title: "DST", url: "https://dst.dk" }] },
  model: { antagelser: { model: "abonnement", pris: 199, nye_kunder_md: 20, vaekst_pct_md: 6, churn_pct_md: 2.5, cac: 300, faste_md: 4000 },
    resume: { aar: [{ aar: 1, omsaetning: 300000, ebitda: -50000 }, { aar: 2, omsaetning: 900000, ebitda: 100000 }, { aar: 3, omsaetning: 2000000, ebitda: 600000 }], break_even_maaned: 14, kapitalbehov: 120000, ltv_cac: 5.3 } },
  scenarier: { pessimistisk: { omsaetning_aar3: 900000, break_even_maaned: null }, forventet: { omsaetning_aar3: 2000000, break_even_maaned: 14 } },
  idetest: { total: 66, dom: "Lovende, men test de svage punkter", svageste: ["Konkurrence", "Skalerbarhed", "Betalingsvilje"], kriterier: [{ kriterium: "Problem", score: 7, begrundelse: "Reelt" }] },
};

test("forretningsplan fra chatten: kalder serveren, gemmer planen og viser mappe-knap", async () => {
  state.settings.bizPlans = [];
  const calls = [];
  const api = { post: async (p, body, o) => { calls.push([p, body, o]); return RES; } };
  const r = await runControl({ tool: "business_plan", ide: "Abonnement på vinduespolering for villaer" }, { api, isConnected: () => true });
  assert.ok(r.ok, r.text);
  assert.equal(calls[0][0], "/api/business/plan");
  assert.ok(calls[0][2].timeoutMs > 200000);                    // lang opgave → lang timeout
  assert.match(r.text, /idé-score 66\/100/);
  assert.match(r.html, /data-bizzip=/);
  assert.match(r.html, /Ærlig feedback/);
  assert.equal(state.settings.bizPlans.length, 1);
  assert.match(controlHelpFor("hvad hvis prisen er 249 i forretningsplanen"), /Aktiv forretningsplan: Vinduespolering Pro/);
  const bad = await runControl({ tool: "business_plan", ide: "x" }, { api, isConnected: () => true });
  assert.equal(bad.ok, false);
  assert.equal((await runControl({ tool: "business_plan", ide: "god idé her" }, { api, isConnected: () => false })).ok, false);   // kræver login
});

test("hvad hvis: kun ændringerne sendes, resten genbruges", async () => {
  let sent;
  const api = { post: async (p, body) => { sent = [p, body]; return { antagelser: { ...body.antagelser }, resume: { ...RES.model.resume, aar: [RES.model.resume.aar[0], RES.model.resume.aar[1], { aar: 3, omsaetning: 2500000, ebitda: 800000 }] }, scenarier: {} }; } };
  const r = await runControl({ tool: "business_update", aendringer: { pris: 249 } }, { api, isConnected: () => true });
  assert.equal(sent[0], "/api/business/model");
  assert.equal(sent[1].antagelser.pris, 249); assert.equal(sent[1].antagelser.cac, 300);
  assert.match(r.text, /\+500\.000 kr/);
  assert.equal(describe({ tool: "business_update", aendringer: { pris: 249 } }), "pris 249");
});

const MKT = {
  symbol: { type: "krypto", id: "bitcoin", navn: "BTC" }, kilde: "CoinGecko (USD)",
  teknisk: { kurs: 91000, dato: "2026-12-06", afkast: { "1m": -4.2, "1aar": 30.1 }, rsi14: 41.2, rsi_tekst: "neutral", volatilitet_pct: 48, trend: "sidelæns/blandet" },
  backtest: { ok: true, horisont_dage: 20, test_punkter: 40, traeffer_pct: 52, naivt_pct: 55, fordel_pp: -3, paalidelig: false, sandsynlighed_op: 58, vigtigst: [{ faktor: "afkast 3 md", retning: "op" }] },
  nyheder: { score: 0.2, metode: "AI", items: [{ titel: "Bitcoin ETF inflows", url: "https://x", kilde: "x.com", sentiment: 0.5 }] },
  vurdering: { retning: "neutral (usikker)", sandsynlighed_op: 58, noter: ["Signalet har ingen dokumenteret fordel her"], forbehold: "Ikke investeringsrådgivning." },
  historik: [{ d: "2026-11-01", c: 95000 }, { d: "2026-12-06", c: 91000 }], seneste: { "2026-12-06": 91000 },
};

test("markedsanalyse: ærlig vurdering, nyheder og logbog", async () => {
  state.settings.marketJournal = [];
  const api = { get: async (p) => { assert.match(p, /symbol=btc/); return MKT; } };
  const r = await runControl({ tool: "market_analyze", symbol: "btc" }, { api, isConnected: () => true });
  assert.ok(r.ok);
  assert.match(r.text, /ingen pålidelig fordel/);
  assert.match(r.html, /Ikke investeringsrådgivning/);
  assert.match(r.html, /Bitcoin ETF inflows/);
  assert.equal(state.settings.marketJournal.length, 1);
  await runControl({ tool: "market_analyze", symbol: "btc" }, { api, isConnected: () => true });
  assert.equal(state.settings.marketJournal.length, 1);              // én vurdering pr. dag
  assert.match(controlHelpFor("hvad sker der med bitcoin"), /market_analyze/);
});

test("markedsanalyse i chatten: ét kort i stedet for en tekstvæg, med knapper og ærligt signal", async () => {
  state.settings.marketJournal = [];
  const api = { get: async () => MKT };
  const r = await runControl({ tool: "market_analyze", symbol: "btc" }, { api, isConnected: () => true });
  assert.equal(r.lead, "", "den lange tekst er kun til modellen – kortet viser tallene");
  assert.match(r.html, /class="ec mkc"/); assert.match(r.html, /class="ec-kpis"/); assert.match(r.html, /Målt signal/);
  assert.match(r.html, /data-mk="open:btc"/); assert.match(r.html, /data-mk="watch:btc"/); assert.match(r.html, /data-mk="sim:btc"/);
  assert.match(r.html, /Ingen pålidelig fordel<\/b> – brug det ikke som købssignal/);
  assert.doesNotMatch(r.html, /style="/, "ingen inline-stil i kortet");
  const { resultHtml } = await import("../chat-actions.js");
  assert.doesNotMatch(resultHtml(r).replace(r.html, ""), /RSI/, "teksten til modellen vises ikke oven på kortet");
  const { marketHtml } = await import("../forretning.js");
  const tom = marketHtml({ symbol: { navn: "<b>X</b>" }, teknisk: {}, vurdering: {}, nyheder: { items: [{ titel: "<img onerror=1>", url: 'javascript:"x"', kilde: "k" }] } }, null, "x");
  assert.doesNotMatch(tom, /<b>X<\/b>|<img/); assert.match(tom, /Kurs/);
});

test("logbog: gamle vurderinger scores når horisonten er passeret", () => {
  const j = [{ key: "bitcoin", dato: "2026-10-01", kurs: 80000, p_op: 60, horisont_dage: 20 }, { key: "bitcoin", dato: "2026-12-01", kurs: 90000, p_op: 40, horisont_dage: 20 },
    { key: "aapl", dato: "2026-10-01", kurs: 200, p_op: 70, horisont_dage: 20 }];
  const s = scoreJournal(j, "bitcoin", { "2026-10-29": 85000, "2026-11-02": 86000 }, "2026-12-06");
  assert.equal(s.scored, 1); assert.equal(s.hits, 1);
  assert.equal(j[0].udfald, "op"); assert.equal(j[1].udfald, undefined);     // ikke forfalden endnu
  assert.deepEqual(trackRecord(j), { antal: 1, ramt: 1, pct: 100 });
  assert.match(marketHtml(MKT, { antal: 3, ramt: 2, pct: 67 }), /2 af 3 tidligere vurderinger/);
});
