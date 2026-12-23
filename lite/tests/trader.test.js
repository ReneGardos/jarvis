import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor } from "../chat-actions.js";
import { needsActions } from "../budget.js";
import { simulate, positionSize, setupOf, rsi, checkAlerts, newPaper, paperTrade, paperValue, closesOf, rng, _clearCache } from "../trader.js";

// 300 dages kurs: svag stigning + faste udsving (ingen tilfældighed i testdata)
const serie = (n = 300, start = 100, drift = 0.0005) => Array.from({ length: n }, (_, i) => +(start * (1 + drift) ** i * (1 + 0.015 * Math.sin(i * 1.7) + 0.01 * Math.cos(i * 0.37))).toFixed(4));
const seneste = (c) => Object.fromEntries(c.map((x, i) => [new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10), x]));
const apiFor = (map) => ({ calls: [], async get(p) { this.calls.push(p); const s = new URLSearchParams(p.split("?")[1]).get("symbol").toLowerCase(); if (!map[s]) throw new Error("ukendt"); return { symbol: { navn: map[s].navn, yahoo: s.toUpperCase() }, seneste: seneste(map[s].c) }; } });
const reset = () => { state.settings.trader = undefined; _clearCache(); };

test("tidsmaskinen: andele summer til 100, samme frø giver samme svar, og et fjernere mål rammes sjældnere", () => {
  const c = serie(), e = c.at(-1);
  const a = simulate({ closes: c, entry: e, stop: e * 0.97, target: e * 1.03, dage: 10 });
  assert.ok(a.ok); assert.equal(a.runs, 10000); assert.equal(a.retning, "køb");
  assert.ok(Math.abs(a.p_maal + a.p_stop + a.p_ingen - 100) < 0.2);
  assert.deepEqual(a, simulate({ closes: c, entry: e, stop: e * 0.97, target: e * 1.03, dage: 10 }));
  const langt = simulate({ closes: c, entry: e, stop: e * 0.97, target: e * 1.12, dage: 10 });
  assert.ok(langt.p_maal < a.p_maal);
  assert.equal(a.rr, 1); assert.equal(a.break_even_pct, 50); assert.equal(langt.rr, 4);
});

test("tidsmaskinen afviser umulige niveauer og for kort historik; short virker", () => {
  const c = serie(), e = c.at(-1);
  assert.equal(simulate({ closes: c, entry: e, stop: e * 1.02, target: e * 1.05 }).ok, false);
  assert.equal(simulate({ closes: c.slice(0, 20), entry: e, stop: e * 0.9, target: e * 1.1 }).ok, false);
  const s = simulate({ closes: c, entry: e, stop: e * 1.03, target: e * 0.97 });
  assert.ok(s.ok); assert.equal(s.retning, "short");
});

test("generatoren giver tal i [0,1)", () => { const r = rng(3); for (let i = 0; i < 1000; i++) { const x = r(); assert.ok(x >= 0 && x < 1); } });

test("risiko: 1 % af 100.000 med 5 kr. til stop = 200 stk., men loftet på 25 % af kontoen skærer ned", () => {
  const r = positionSize({ konto: 100000, risiko_pct: 1, entry: 100, stop: 95, target: 110 });
  assert.equal(r.antal, 200); assert.equal(r.max_tab, 1000); assert.equal(r.rr, 2); assert.equal(r.advarsler.length, 0);
  const l = positionSize({ konto: 100000, risiko_pct: 1, entry: 500, stop: 499, target: 501 });
  assert.equal(l.antal, 50);                                   // 25.000 / 500
  assert.ok(l.advarsler.some((x) => /25 %/.test(x)) && l.advarsler.some((x) => /Gevinst\/risiko/.test(x)));
  assert.ok(positionSize({ konto: 1000, risiko_pct: 1, entry: 800, stop: 700 }).advarsler.some((x) => /for lille/.test(x)));
  assert.ok(positionSize({ konto: "100.000".replace(".", ""), risiko_pct: "5", entry: "100,5", stop: 99 }).advarsler.some((x) => /risikerer/.test(x)));
  assert.equal(positionSize({ konto: 1000, entry: 10, stop: 10 }).ok, false);
});

test("opsætninger: udbrud over 20-dages top, oversolgt ved lav RSI, og forslag til stop under / mål over kursen", () => {
  const flad = Array.from({ length: 60 }, (_, i) => 100 + (i % 2));
  const ud = setupOf([...flad, 106]);
  assert.equal(ud.type, "udbrud"); assert.ok(ud.stop < 106 && ud.maal > 106);
  const fald = Array.from({ length: 60 }, (_, i) => 200 - i * 1.5);
  assert.equal(rsi(fald), 0); assert.equal(setupOf(fald).type, "oversolgt");
  assert.equal(setupOf(flad.slice(0, 10)), null);
});

test("alarmer udløses kun én gang og kun den rigtige vej", () => {
  const al = [{ key: "a", retning: "over", graense: 100 }, { key: "b", retning: "under", graense: 50 }, { key: "c", retning: "over", graense: 10, ramt: "2026-12-01" }];
  assert.deepEqual(checkAlerts(al, { a: 101, b: 60, c: 99 }).map((x) => x.key), ["a"]);
  assert.deepEqual(checkAlerts(al, { a: 99, b: 50 }).map((x) => x.key), ["b"]);
});

test("papirkonto: køb, gennemsnitskurs, salg med gevinst, og man kan ikke bruge flere penge end man har", () => {
  let a = newPaper(10000);
  a = paperTrade(a, { key: "x", navn: "X", side: "koeb", antal: 10, kurs: 100 }).acc;
  a = paperTrade(a, { key: "x", navn: "X", side: "koeb", antal: 10, kurs: 200 }).acc;
  assert.equal(a.pos.x.snit, 150); assert.equal(a.kontant, 7000);
  assert.match(paperTrade(a, { key: "x", side: "koeb", antal: 100, kurs: 200 }).fejl, /højst købe 35/);
  assert.match(paperTrade(a, { key: "y", navn: "Y", side: "saelg", antal: 1, kurs: 5 }).fejl, /ingen Y/);
  const s = paperTrade(a, { key: "x", side: "saelg", antal: 20, kurs: 180 });
  assert.equal(s.gevinst, 600); assert.equal(s.acc.kontant, 10600); assert.equal(s.acc.pos.x, undefined);
  const v = paperValue(a, { x: 300 });
  assert.equal(v.total, 13000); assert.equal(Math.round(v.afkast_pct), 30);
  assert.deepEqual(closesOf({ "2026-01-02": 2, "2026-01-01": 1, "2026-01-03": 0 }), [1, 2]);
});

test("fra chatten: scan, simulering, risiko, alarm og papirhandel – uden nogen ordre-kald til serveren", async () => {
  reset();
  const op = serie(), ned = Array.from({ length: 120 }, (_, i) => 300 - i * 1.2);
  const api = apiFor({ novo: { navn: "Novo Nordisk", c: op }, tsla: { navn: "Tesla", c: ned } });
  const deps = { api, isConnected: () => true };
  const sc = await runControl({ tool: "trade_scan", symboler: ["novo", "tsla", "findesikke"] }, deps);
  assert.ok(sc.ok, sc.text); assert.match(sc.html, /Novo Nordisk/); assert.match(sc.html, /Kunne ikke hente: findesikke/); assert.match(sc.text, /Tesla: Oversolgt/);
  assert.deepEqual(state.settings.trader.watch, ["novo", "tsla", "findesikke"]);
  const før = api.calls.length;
  const sim = await runControl({ tool: "trade_sim", symbol: "novo" }, deps);
  assert.ok(sim.ok, sim.text); assert.match(sim.text, /afspillet 10000 gange/); assert.match(sim.html, /Rammer målet/);
  assert.equal(api.calls.length, før);                          // genbruger kurserne fra scannet
  const risk = await runControl({ tool: "trade_risk", symbol: "novo", konto: 50000, risiko_pct: 1, stop: op.at(-1) * 0.95 }, deps);
  assert.ok(risk.ok, risk.text); assert.match(risk.text, /køb højst \d+ stk/);
  const al = await runControl({ tool: "trade_alert", symbol: "novo", over: 1 }, deps);
  assert.match(al.text, /allerede ramt/);
  assert.match((await runControl({ tool: "trade_alert" }, deps)).text, /ALARM: Novo Nordisk er over 1/);
  assert.match((await runControl({ tool: "trade_alert" }, deps)).text, /Ingen alarmer udløst/);   // kun én gang
  const buy = await runControl({ tool: "trade_paper", koeb: "novo", antal: 5 }, deps);
  assert.match(buy.text, /Købt 5 stk\. Novo Nordisk .* på PAPIR/); assert.match(buy.html, /Legepenge/);
  const sell = await runControl({ tool: "trade_paper", saelg: "novo", antal: "alt" }, deps);
  assert.match(sell.text, /Solgt 5 stk/); assert.equal(Object.keys(state.settings.trader.paper.pos).length, 0);
  // Kort i stedet for tekstvæg: tallene står i kortet, teksten er kun til modellen
  for (const r of [sc, sim, risk]) { assert.equal(r.lead, ""); assert.match(r.html, /class="ec trc"/); assert.doesNotMatch(r.html, /bl-kpis|<table/); }
  assert.match(sc.html, /data-mk="sim:tsla"/, "opsætninger kan testes med ét tryk"); assert.match(sc.html, /ec-pill ok">Oversolgt/);
  assert.match(sim.html, /<svg class="trd-bar"/); assert.doesNotMatch(sim.html + sc.html + risk.html, /style="/, "ingen inline-stil i kortene"); assert.match(sim.html, /data-mk="ask:Hvor mange Novo Nordisk må jeg købe/); assert.match(sim.html, /Positiv forventning|Negativ forventning|Omkring nul/);
  assert.match(risk.html, /Køb højst/); assert.match(buy.lead, /Købt 5 stk/); assert.match(buy.html, /Åbne positioner <em>1<\/em>/);
  const liste = await runControl({ tool: "trade_alert" }, deps);
  assert.match(liste.html, /Kursalarmer/); assert.match(liste.html, /Ramt/);
  const { newsHtml } = await import("../trader.js");
  const nh = newsHtml("<b>X</b>", { score: -0.5, opsummering: "Sum" }, [{ titel: "<img onerror=1>", url: "javascript:alert(1)", kilde: "k" }, { titel: "God", url: "https://a.dk/x", sentiment: 0.6 }], "x");
  assert.doesNotMatch(nh, /<b>X<\/b>|<img|javascript:/); assert.match(nh, /Overvejende negativ/); assert.match(nh, /href="https:\/\/a\.dk\/x"/); assert.match(nh, /data-mk="open:x"/);
  assert.equal((await runControl({ tool: "trade_paper", koeb: "novo", antal: 1e9 }, deps)).ok, false);
  assert.ok(api.calls.every((p) => p.startsWith("/api/markets/analyze")));                        // kun kurser – aldrig ordrer
});

test("chatten får trader-værktøjerne ved de rigtige ord – og ikke ved småsnak", () => {
  for (const t of ["scan mine aktier for udbrud", "simulér novo med stop 600", "sæt en kursalarm på tesla", "køb 10 novo på papirkontoen", "tidsmaskinen på bitcoin"]) {
    assert.ok(needsActions(t), t); assert.match(controlHelpFor(t), /trade_sim/, t);
  }
  assert.doesNotMatch(controlHelpFor("hvad er klokken"), /trade_sim/);
});

test("kursalarmer synkroniseres, og en halvt udfyldt Trader-post fra en anden enhed vælter ikke noget", async () => {
  const { COLLECTIONS } = await import("../sync.js");
  const st = { settings: {} };
  assert.deepEqual(COLLECTIONS.alerts.get(st), []);
  COLLECTIONS.alerts.set(st, [{ id: "x", key: "novo", navn: "Novo", retning: "over", graense: 800 }]);
  assert.equal(st.settings.trader.alerts.length, 1); assert.equal(COLLECTIONS.alerts.key, "settings");
  COLLECTIONS.alerts.set(st, null); assert.deepEqual(st.settings.trader.alerts, []);
  reset(); state.settings.trader = { alerts: [{ id: "x", key: "novo", symbol: "novo", navn: "Novo", retning: "over", graense: 1 }] };   // kun alarmer – ingen konto eller liste
  const api = apiFor({ novo: { navn: "Novo Nordisk", c: serie() } }), deps = { api, isConnected: () => true };
  assert.ok((await runControl({ tool: "trade_paper" }, deps)).ok); assert.ok((await runControl({ tool: "trade_scan", symboler: ["novo"] }, deps)).ok);
  const a = await runControl({ tool: "trade_alert", symbol: "novo", over: 5 }, deps);
  assert.ok(a.ok, a.text); assert.ok(state.settings.trader.alerts.every((x) => x.id));
});
