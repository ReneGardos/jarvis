import { test } from "node:test";
import assert from "node:assert/strict";
import { sinceLast, sinceLastHtml, scoreBadge, snapshotValue, valueStats, valueHistHtml, checkup, checkupHtml, regimeHtml, thesisHtml, scoreMoves, scoreMovesHtml, whatIf, whatIfHtml, digestHtml, scoreBlock, stress, stressHtml, backtestHtml, breakdownHtml, budChatHtml, budHtml, filterIdeas, heatHtml, riskHtml, budTeaser, budText, filterNews, ideaCard, pickRecord, priceMap, snapshotPicks } from "../invest-bud.js";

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

test("avanceret: score del for del, filtre, varmekort, efterprøvning og risiko", () => {
  const mk = (symbol, navn, klasse, score, risiko, d1) => ({ symbol, navn, klasse, score, risiko, type: "Momentum", kurs: 10, valuta: "USD", afkast_1d: d1, grunde: [], advarsler: [], dele: { "Momentum 3 mdr.": 9.5, Trend: 8, Udsving: -3.2, Overophedet: 0 } });
  const alle = [mk("NVDA", "Nvidia", "amerikansk aktie", 84, "Middel", 2.6), mk("novo", "Novo", "dansk aktie", 70, "Lav", -0.8), mk("btc", "Bitcoin", "krypto", 66, "Høj", 3.1), mk("MSFT", "Microsoft", "amerikansk aktie", 61, "Lav", 0.1),
    mk("vestas", "Vestas", "dansk aktie", 30, "Høj", -3.4), mk("TSLA", "Tesla", "amerikansk aktie", 25, "Høj", -1.2)];
  const res = { bud: alle.slice(0, 4), svage: alle.slice(4), alle, univers: 6, forbehold: "en målt rangliste, ikke en anbefaling", metode: "m",
    efterproevning: { perioder: 3, slog_snittet: 2, top_snit_pct: 2.1, alle_snit_pct: 1.2, forskel_pct: 0.9, top_antal: 5, raekke: [{ maaneder_siden: 3, top_pct: 4, alle_pct: 2 }, { maaneder_siden: 2, top_pct: -1, alle_pct: 0.5 }, { maaneder_siden: 1, top_pct: 3.3, alle_pct: 1.1 }] } };
  const d = breakdownHtml(alle[0].dele);
  assert.match(d, /Sådan er scoren regnet/); assert.match(d, /\+9,5/); assert.match(d, /-3,2|−3,2/); assert.doesNotMatch(d, /Overophedet/);   // dele på 0 vises ikke
  assert.deepEqual(filterIdeas(res, { klasse: "dk" }).bud.map((i) => i.symbol), ["novo"]);
  assert.deepEqual(filterIdeas(res, { klasse: "dk" }).svage.map((i) => i.symbol), ["vestas"]);
  assert.deepEqual(filterIdeas(res, { risiko: "Lav" }).bud.map((i) => i.symbol), ["novo", "MSFT"]);
  assert.equal(filterIdeas(res, { klasse: "krypto", risiko: "Lav" }).bud.length, 0);
  assert.equal(filterIdeas(res, {}).filtreret, false);
  const h = heatHtml(res);
  assert.match(h, /Varmekort/); assert.match(h, /class="ivh-t u2" data-open="NVDA"/); assert.match(h, /class="ivh-t d2" data-open="vestas"/); assert.match(h, /class="ivh-t h0" data-open="MSFT"/);
  assert.equal(heatHtml({ alle: alle.slice(0, 3) }), "");
  const b = backtestHtml(res.efterproevning);
  assert.match(b, /2 af 3/); assert.match(b, /klarede toppen sig bedre/); assert.match(b, /ikke regnet handelsomkostninger/); assert.equal((b.match(/<rect/g) || []).length, 6);
  assert.match(backtestHtml({ ...res.efterproevning, forskel_pct: -0.4, slog_snittet: 1 }), /INGEN tydelig fordel/);
  const side = budHtml(res, { filter: { klasse: "us", risiko: "alle" } });
  assert.match(side, /data-bud-k="us" aria-pressed="true"/); assert.match(side, /Nvidia/); assert.equal((side.match(/class="ivb-dele"/g) || []).length, 3); assert.match(side, /Holder opskriften\?/); assert.match(side, /ikke en anbefaling/);
  assert.match(budHtml(res, { filter: { klasse: "krypto", risiko: "Lav" } }), /Ingen af de 0 papirer i dette udsnit/);
  const r = riskHtml({ udsving_pct: 24.3, vaerste_dag_95_pct: 2.41, stoerste_fald_pct: -18.2, beta: 1.12, dage: 250, spredning_gevinst_pct: 22, forbehold: "Regnet på det seneste års kurser",
    bidrag: [{ symbol: "NVDA", vaegt_pct: 40, udsving_pct: 45, andel_af_risiko_pct: 71 }, { symbol: "novo", vaegt_pct: 60, udsving_pct: 22, andel_af_risiko_pct: 29 }],
    foelges_ad: [{ a: "NVDA", b: "novo", korrelation: 0.62 }], modsat: [], mangler: ["XYZ"] }, { nvda: "Nvidia" });
  for (const must of [/24 %/, /middel/, /−2,4 %/, /-18 %|−18 %/, /1,12/, /Nvidia/, /71 %/, /fylder 40 %/, /Nvidia og novo \(0,62\)/, /ca\. 22 %/, /XYZ/, /250 handelsdage/]) assert.match(r, must);
  assert.equal(riskHtml(null), "");
});

test("stresstest, måling på papirsiden og dagens temaer", () => {
  const r = { vaerste_dag_95_pct: 2.4, stoerste_fald_pct: -18, beta: 1.5 };
  assert.deepEqual(stress(r, 100000).map((x) => x.kr), [-2400, -15000, -30000, -45000, -18000]);
  assert.equal(stress({ ...r, beta: 4 }, 1000).at(-2).kr, -1000);                       // aldrig mere end hele beholdningen
  assert.equal(stress({ vaerste_dag_95_pct: 2, stoerste_fald_pct: -5 }, 1000).length, 2);  // uden beta: ingen markedsfald
  assert.deepEqual(stress(r, 0), []);
  const h = stressHtml(r, 100000);
  assert.match(h, /Markedet falder 20 %/); assert.match(h, /-30\.000 kr\.|−30\.000 kr\./); assert.match(h, /det kan gå værre/);
  const res = { alle: [{ symbol: "NVDA", key: "nvda", score: 84, type: "Momentum", risiko: "Middel", grunde: ["Op 42 % på et år"], advarsler: ["RSI 80"], dele: { Trend: 8 } }, { symbol: "TSLA", key: "tsla", score: 24, type: "Svag", risiko: "Høj" }] };
  const b = scoreBlock(res, "nvda");
  for (const must of [/84 af 100/, /nr\. 1 af 2/, /Op 42 %/, /RSI 80/, /Sådan er scoren regnet/, /ikke en anbefaling/]) assert.match(b, must);
  assert.match(scoreBlock(res, "TSLA"), /ivb-meter lav/); assert.equal(scoreBlock(res, "AAPL"), ""); assert.equal(scoreBlock(null, "x"), "");
  const d = digestHtml({ metode: "AI", forbehold: "Læs artiklen", temaer: [{ tema: "Renter og inflation", antal: 2, resume: "Flere centralbanker ventes at sænke renten.", overskrifter: [{ titel: "Fed <cut>", url: "https://a", kilde: "MarketWatch" }] }, { tema: "Krypto", antal: 1, overskrifter: [{ titel: "Bitcoin", url: "https://b" }] }] });
  for (const must of [/Dagens temaer/, /2 overskrifter/, /1 overskrift</, /Flere centralbanker/, /Fed &lt;cut&gt;/, /skrevet af AI/, /rel="noopener"/]) assert.match(d, must);
  assert.equal(digestHtml({ temaer: [] }), "");
});

test("score i bevægelse og hvad nu hvis", () => {
  const res = { alle: [{ symbol: "A", navn: "Alfa", score: 70, score_uge_siden: 58, score_aendring: 12 }, { symbol: "B", navn: "Beta", score: 60, score_uge_siden: 58, score_aendring: 2 }, { symbol: "C", navn: "Ceres", score: 30, score_uge_siden: 41, score_aendring: -11 }, { symbol: "D", navn: "Delta", score: 55, score_uge_siden: 50, score_aendring: 5 }, { symbol: "E", navn: "Uden", score: 50 }] };
  const m = scoreMoves(res);
  assert.deepEqual(m.op.map((i) => i.symbol), ["A", "D"]); assert.deepEqual(m.ned.map((i) => i.symbol), ["C"]);
  const h = scoreMovesHtml(res);
  assert.match(h, /score 58 → 70/); assert.match(h, /\+12/); assert.match(h, /-11/); assert.match(h, /ikke et løfte/); assert.doesNotMatch(h, /Beta/);
  assert.equal(scoreMovesHtml({ alle: [res.alle[1], res.alle[4]] }), "");
  const foer = { udsving_pct: 24.3, vaerste_dag_95_pct: 2.41, beta: 1.12, spredning_gevinst_pct: 22 }, efter = { udsving_pct: 20.1, vaerste_dag_95_pct: 2.0, beta: 1.12, spredning_gevinst_pct: 31 };
  const w = whatIf(foer, efter);
  assert.deepEqual(w.map((r) => r.bedre), [true, true, null, true]);
  assert.equal(whatIf(efter, foer)[0].bedre, false); assert.deepEqual(whatIf(null, efter), []);
  const wh = whatIfHtml({ sym: "novo", kr: 10000, foer, efter }, "Novo Nordisk");
  for (const must of [/10\.000 kr\. i Novo Nordisk/, /sænker udsvingene/, /24,3/, /20,1/, /class="up"/, /siger intet om, hvorvidt købet er en god idé/]) assert.match(wh, must);
  assert.match(whatIfHtml({ sym: "x", kr: 1, foer: efter, efter: foer }), /øger udsvingene/);
});

test("markedsklima, for og imod og tjek af beholdningen", () => {
  const k = regimeHtml({ navn: "Modvind", bredde_pct: 20, optrend: 6, nedtrend: 15, steget_3m: 9, antal: 30, snit_score: 44, tekst: "Mange i nedtrend." });
  for (const must of [/Markedsklima/, /class="iv-chg down">Modvind/, /6 af 30/, /15 i nedtrend/, /Mange i nedtrend/]) assert.match(k, must);
  assert.equal(regimeHtml(null), "");
  const t = thesisHtml({ metode: "AI", kort: "Stærk trend.", forbehold: "Ikke en anbefaling", for: [{ tekst: "Hævet <mål>", kilde: { titel: "Novo hæver", url: "https://a" } }], imod: [], hold_oeje: ["Regnskab 5/2"] });
  for (const must of [/For og imod/, /Hævet &lt;mål&gt;/, /href="https:\/\/a"/, /betyder ikke, at der ingen risiko er/, /Regnskab 5\/2/, /Skrevet af AI/, /Ikke en anbefaling/]) assert.match(t, must);
  assert.match(thesisHtml({ metode: "tal", for: [], imod: [{ tekst: "RSI 80" }] }), /AI svarede ikke/);
  const risk = { udsving_pct: 38, beta: 1.5, spredning_gevinst_pct: 6, bidrag: [{ symbol: "NVDA", vaegt_pct: 45, andel_af_risiko_pct: 72 }, { symbol: "TSLA", vaegt_pct: 30, andel_af_risiko_pct: 20 }, { symbol: "novo", vaegt_pct: 25, andel_af_risiko_pct: 8 }],
    foelges_ad: [{ a: "NVDA", b: "TSLA", korrelation: 0.81 }, { a: "NVDA", b: "novo", korrelation: 0.3 }] };
  const res = { klima: { navn: "Modvind" }, alle: [{ symbol: "TSLA", navn: "Tesla", score: 28 }, { symbol: "NVDA", navn: "Nvidia", score: 80 }] };
  const f = checkup(risk, res, { nvda: "Nvidia", tsla: "Tesla" });
  assert.deepEqual(f.map((x) => x.titel), ["Ét papir fylder meget", "Store udsving", "Risikoen er skævt fordelt", "Papirer, der følges ad", "Lille effekt af spredningen", "Følsom over for markedet", "Papirer med lav score", "Markedet er i modvind"]);
  assert.match(f[0].tekst, /Nvidia udgør 45 %/); assert.match(f[3].tekst, /Nvidia og Tesla/); assert.doesNotMatch(f[3].tekst, /novo/); assert.match(f[6].tekst, /Tesla \(28\)/); assert.match(f[6].tekst, /ikke en opfordring til at sælge/);
  const ro = checkup({ udsving_pct: 14, beta: 0.9, spredning_gevinst_pct: 30, bidrag: [1, 2, 3, 4, 5].map((i) => ({ symbol: `S${i}`, vaegt_pct: 20, andel_af_risiko_pct: 20 })), foelges_ad: [] });
  assert.equal(ro.length, 1); assert.equal(ro[0].niveau, 0); assert.match(ro[0].tekst, /ikke en garanti/);
  assert.equal(checkup({ udsving_pct: 20, bidrag: [{ symbol: "A", vaegt_pct: 100, andel_af_risiko_pct: 100 }] })[0].titel, "Kun ét papir");
  assert.deepEqual(checkup(null), []);
  const h = checkupHtml(f);
  assert.match(h, /Jarvis' tjek af min beholdning/); assert.match(h, /class="n2"/); assert.match(h, /ikke råd om at købe eller sælge/);
});

test("værdi over tid: ét tal pr. dag, statistik og kort", () => {
  let h = snapshotValue([], 100000.4, "2026-12-20");
  h = snapshotValue(h, 101000, "2026-12-20");                     // samme dag: overskrives
  assert.deepEqual(h, [{ dato: "2026-12-20", v: 101000 }]);
  assert.equal(snapshotValue(h, 101000, "2026-12-20"), h);          // uændret → samme liste (intet at gemme)
  assert.equal(snapshotValue(h, 0, "2026-12-21"), h);
  h = snapshotValue(snapshotValue(h, 104000, "2026-12-21"), 99000, "2026-12-22");
  const st = valueStats(h);
  assert.equal(st.kr, -2000); assert.equal(st.pct, -2); assert.equal(st.bedste.kr, 3000); assert.equal(st.vaerste.kr, -5000); assert.equal(st.fra_top_pct, -4.8); assert.equal(st.dage, 3);
  assert.equal(valueStats(h.slice(0, 1)), null);
  const html = valueHistHtml(h);
  for (const must of [/Værdi over tid/, /-2\.000 kr/, /\+3\.000 kr/, /-5\.000 kr/, /ikke et rent afkast/, /<svg/]) assert.match(html, must);
  assert.match(valueHistHtml(h.slice(0, 1)), /Kurven kommer/); assert.equal(valueHistHtml([]), "");
  let lang = []; for (let k = 0; k < 450; k++) lang = snapshotValue(lang, 1000 + k, `d${k}`);
  assert.equal(lang.length, 400);
});

test("chat-værktøjerne market_thesis og portfolio_check", async () => {
  const { runControl, controlHelpFor } = await import("../chat-actions.js");
  const { state } = await import("../core.js");
  const T = { navn: "Novo Nordisk", score: 71, kort: "Stærk trend.", for: [{ tekst: "Over 200-dages snit" }], imod: [{ tekst: "Store udsving" }], hold_oeje: [], metode: "AI", forbehold: "Ikke en anbefaling om at købe eller sælge." };
  const r = await runControl({ tool: "market_thesis", symbol: "novo" }, { api: { get: async (p) => { assert.equal(p, "/api/markets/thesis?symbol=novo"); return T; } }, isConnected: () => true });
  assert.ok(r.ok); assert.match(r.text, /FOR: Over 200-dages snit\. IMOD: Store udsving/); assert.match(r.html, /For og imod/); assert.match(r.html, /data-mk="open:novo"/);
  assert.equal((await runControl({ tool: "market_thesis" }, { api: {}, isConnected: () => true })).ok, false);
  state.settings.invest = { holdings: [] };
  const tom = await runControl({ tool: "portfolio_check" }, { api: {}, isConnected: () => true });
  assert.equal(tom.ok, false); assert.match(tom.html, /tab:mine/);
  state.settings.invest = { holdings: [{ id: "1", sym: "NVDA", antal: 10, kurs: 100 }] };
  const sent = [];
  const api = { get: async (p) => { sent.push(p); return { kurser: [{ symbol: "NVDA", key: "nvda", navn: "Nvidia", kurs: 200, valuta: "USD", aendring_pct: 1 }, { symbol: "DKK=X", key: "dkk=x", kurs: 7, valuta: "DKK" }] }; },
    post: async (p, b) => { sent.push([p, b]); return { udsving_pct: 40, vaerste_dag_95_pct: 3.1, stoerste_fald_pct: -30, beta: 1.6, dage: 250, spredning_gevinst_pct: 0, bidrag: [{ symbol: "NVDA", vaegt_pct: 100, udsving_pct: 40, andel_af_risiko_pct: 100 }], foelges_ad: [], modsat: [], mangler: [] }; } };
  const c = await runControl({ tool: "portfolio_check" }, { api, isConnected: () => true });
  assert.ok(c.ok, c.text); assert.match(sent[0], /quotes\?symbols=NVDA%2CDKK%3DX/); assert.deepEqual(sent[1], ["/api/markets/risk", { positioner: [{ sym: "NVDA", vaerdi: 14000 }] }]);
  assert.match(c.text, /Kun ét papir/); assert.match(c.text, /ingen råd om at købe eller sælge/); assert.match(c.html, /Jarvis' tjek/); assert.match(c.html, /Stresstest/); assert.doesNotMatch(c.html, /data-form="hvis"/);
  assert.match(controlHelpFor("tjek min portefølje for risiko"), /portfolio_check/);
});

test("nyt siden sidst og score-mærke på listen", () => {
  const hist = [{ dato: "2026-12-21", bud: [{ sym: "X", navn: "Gammel", score: 60 }] }, { dato: "2026-12-22", bud: [{ sym: "NVDA", navn: "Nvidia", kurs: 100, score: 80 }, { sym: "TSLA", navn: "Tesla", kurs: 50, score: 66 }] }, { dato: "2026-12-23", bud: [{ sym: "Y", navn: "I dag", score: 1 }] }];
  const res = { bud: [{ symbol: "NVDA", navn: "Nvidia", score: 82 }, { symbol: "novo", navn: "Novo", score: 70 }], alle: [{ symbol: "NVDA", key: "nvda", score: 82 }, { symbol: "novo", score: 70 }, { symbol: "TSLA", score: 38 }] };
  const d = sinceLast(hist, res, "2026-12-23");
  assert.equal(d.dato, "2026-12-22"); assert.deepEqual(d.nye.map((x) => x.sym), ["novo"]); assert.deepEqual(d.ude, [{ sym: "TSLA", navn: "Tesla", score_foer: 66, score: 38 }]);
  const h = sinceLastHtml(d);
  assert.match(h, /Nyt siden mandag|Nyt siden tirsdag/); assert.match(h, /Novo <small>score 70/); assert.match(h, /Tesla <small>66 → 38/); assert.match(h, /ikke at det skal sælges/);
  assert.equal(sinceLast([], res), null); assert.equal(sinceLast(hist.slice(2), res, "2026-12-23"), null);
  assert.equal(sinceLastHtml({ dato: "2026-12-22", nye: [], ude: [] }), "");
  assert.match(scoreBadge(res, "nvda"), /ivb-badge up[^>]*>82</); assert.match(scoreBadge(res, "TSLA"), /ivb-badge down/); assert.equal(scoreBadge(res, "AAPL"), ""); assert.equal(scoreBadge(null, "x"), "");
});

test("nyheder om mine papirer: almindelige første ord fanger ikke alt", () => {
  const n = ["Danske boligejere sparer", "Danske Bank ansætter", "Apple på vej op"].map((titel) => ({ titel }));
  assert.deepEqual(filterNews(n, "mine", ["Danske Bank A/S", "Apple Inc."]).map((x) => x.titel), ["Danske Bank ansætter", "Apple på vej op"]);
});
