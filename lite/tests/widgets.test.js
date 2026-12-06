import { test } from "node:test";
import assert from "node:assert/strict";
import { LIB, agentSuccess, bars, cleanCfg, danishHolidays, daysUntil, isoWeek, nextHolidays, parseCoins, parseElpris, parseFx, pick,
  renderSource, revenueByMonth, tasksDoneByDay, topCustomers, upcomingJobs, WIDGET_SPEC_HELP } from "../widget-lib.js";
import { widgetFrom, CONTROL_HELP } from "../chat-actions.js";

const NOW = new Date("2026-12-05T15:00:00");
const res = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });

test("kortbibliotek: alle typer har titel, kategori, load og render", () => {
  assert.ok(Object.keys(LIB).length >= 20);
  for (const [k, s] of Object.entries(LIB)) {
    assert.ok(s.title && s.cat && s.desc, k);
    assert.equal(typeof s.load, "function", k);
    assert.equal(typeof s.render, "function", k);
  }
});

test("elpris: kvarterpriser samles til timepriser i kr./kWh", () => {
  const h = parseElpris({ records: [
    { TimeDK: "2026-12-05T17:00:00", DayAheadPriceDKK: 1000 }, { TimeDK: "2026-12-05T17:15:00", DayAheadPriceDKK: 2000 },
    { TimeDK: "2026-12-05T18:00:00", DayAheadPriceDKK: 500 }, { HourDK: "2026-12-05T19:00:00", SpotPriceDKK: 300 }, { TimeDK: "x" }] });
  assert.deepEqual(h.map((x) => x.hour), ["2026-12-05T17", "2026-12-05T18", "2026-12-05T19"]);
  assert.equal(h[0].kwh, 1.5);
  assert.equal(h[1].kwh, 0.5);
});

test("valuta og krypto parses uden at opfinde tal", () => {
  const fx = parseFx({ rates: { EUR: 0.134, USD: 0.15 } });
  assert.ok(Math.abs(fx[0].dkk - 7.4627) < 0.001);
  assert.deepEqual(parseCoins({ bitcoin: { dkk: 600000, dkk_24h_change: -2 } }, ["bitcoin", "ethereum"]).map((c) => c.id), ["bitcoin"]);
});

test("helligdage beregnes korrekt (påske 2027 = 28. marts)", () => {
  const h = danishHolidays(2027);
  assert.equal(h.find((x) => x.name === "Påskedag").date, "2027-03-28");
  assert.equal(h.find((x) => x.name === "Kristi himmelfartsdag").date, "2027-05-06");
  assert.equal(h.find((x) => x.name === "2. pinsedag").date, "2027-05-17");
  assert.equal(nextHolidays(NOW)[0].name, "Juleaften");
  assert.equal(isoWeek(new Date("2026-12-05")), 49);
  assert.equal(daysUntil("2026-12-24", NOW), 19);
  assert.equal(daysUntil("", NOW), null);
});

test("analyser: omsætning, kunder, vagter, opgaver og agenter", () => {
  const b = { customers: [{ id: "a", navn: "Alfa" }, { id: "b", navn: "Beta" }],
    invoices: [{ kunde: "a", dato: "2026-12-01", status: "betalt", linjer: [{ antal: 2, pris: 400 }] },
      { kunde: "b", dato: "2026-11-10", status: "sendt", linjer: [{ antal: 1, pris: 2000 }] },
      { kunde: "b", dato: "2026-12-02", status: "kladde", linjer: [{ antal: 1, pris: 9999 }] }],
    jobs: [{ kunde: "a", dato: "2026-12-07" }, { kunde: "b", dato: "2026-12-20" }, { kunde: "a", dato: "2026-12-06", status: "faktureret" }] };
  const m = revenueByMonth(b, NOW, 3);
  assert.equal(m.length, 3);
  assert.equal(m[2].sum, 1000); assert.equal(m[2].paid, 1000); assert.equal(m[1].sum, 2500);
  assert.deepEqual(topCustomers(b).map((c) => c.name), ["Beta", "Alfa"]);
  assert.deepEqual(upcomingJobs(b, NOW).map((j) => j.kundeNavn), ["Alfa"]);
  const days = tasksDoneByDay([{ done: true, doneAt: NOW.getTime() }, { done: true }, { done: false, doneAt: NOW.getTime() }], NOW);
  assert.equal(days.length, 14); assert.equal(days.at(-1).n, 1);
  const a = agentSuccess([{ steps: [{ agent: "research", status: "done" }, { agent: "research", status: "failed" }] }]);
  assert.equal(a[0].rate, 0.5);
});

test("data fra en adresse: sti, tal, liste og graf", () => {
  const j = { data: { items: [{ name: "A", n: 3 }, { name: "B", n: 7 }], total: 42 } };
  assert.equal(pick(j, "data.items.1.name"), "B");
  assert.match(renderSource(j, { path: "data.total", show: "tal", label: "I alt", unit: "stk" }), /42 stk/);
  const l = renderSource(j, { path: "data.items", show: "liste", label: "name", value: "n" });
  assert.match(l, /A/); assert.match(l, /7/);
  assert.match(renderSource(j, { path: "data.items", show: "graf", label: "name", value: "n" }), /<rect/);
  assert.match(renderSource(j, { path: "findes.ikke", show: "liste" }), /Ingen data/);
  assert.match(renderSource({ x: "<script>" }, { path: "x", show: "tal" }), /&lt;script&gt;/);
});

test("opsætning renses: kun kendte felter, https, grænser", () => {
  assert.deepEqual(cleanCfg("fx", { symbols: ["EUR", "XXX"], hack: 1 }), { symbols: ["EUR"] });
  assert.equal(cleanCfg("source", { url: "http://evil" }).url, "");
  assert.equal(cleanCfg("hn", { count: 999 }).count, 12);
  assert.equal(cleanCfg("elpris", { area: "DK9" }).area, "DK2");
  assert.deepEqual(cleanCfg("findes-ikke", {}), {});
});

test("chatten kan lave ethvert kort: biblioteks-typer og simple typer", () => {
  const w = widgetFrom({ tool: "widget_create", type: "github", title: "Jarvis-repo", repo: "ReneGardos/jarvis", show: "commits" });
  assert.equal(w.kind, "lib"); assert.equal(w.type, "github"); assert.equal(w.cfg.repo, "ReneGardos/jarvis"); assert.equal(w.cfg.show, "commits");
  const a = widgetFrom({ type: "ai", title: "Fokus", cfg: { q: "Hvad haster?", sources: ["opgaver", "firma"] } });
  assert.deepEqual(a.cfg.sources, ["opgaver", "firma"]);
  const n = widgetFrom({ kind: "checklist", title: "Indkøb", items: ["mælk", "brød"] });
  assert.equal(n.kind, "checklist"); assert.equal(n.items.length, 2);
  assert.match(CONTROL_HELP, /elpris/); assert.match(WIDGET_SPEC_HELP, /github/);
});

test("net-kort henter og tegner med falsk fetch (vejr, elpris, github, valuta)", async () => {
  const fake = (map) => async (url) => { const k = Object.keys(map).find((x) => url.includes(x)); return k ? res(map[k]) : res({}, false, 404); };
  const ctx = (f) => ({ fetch: f, now: NOW, state: {} });
  const wf = fake({ "geocoding-api": { results: [{ latitude: 55.7, longitude: 12.6, name: "København" }] },
    "api.open-meteo.com": { current: { temperature_2m: 4.2, apparent_temperature: 1, weather_code: 3, wind_speed_10m: 20 },
      daily: { time: ["2026-12-05", "2026-12-06"], weather_code: [3, 61], temperature_2m_min: [1, 2], temperature_2m_max: [5, 6], sunrise: ["2026-12-05T08:20"], sunset: ["2026-12-05T15:40"] } } });
  const html = LIB.weather.render(await LIB.weather.load({ city: "København" }, ctx(wf)));
  assert.match(html, /4,2°/); assert.match(html, /Overskyet/);

  const ef = fake({ DayAheadPrices: { records: [{ TimeDK: "2026-12-05T15:00:00", DayAheadPriceDKK: 900 }, { TimeDK: "2026-12-05T16:00:00", DayAheadPriceDKK: 300 }] } });
  const e = LIB.elpris.render(await LIB.elpris.load({ area: "DK2" }, ctx(ef)), { area: "DK2" });
  assert.match(e, /0,90/); assert.match(e, /Billigst: kl\. 16/);

  const gf = fake({ "/actions/runs": { workflow_runs: [{ status: "completed", conclusion: "success" }] }, "/commits": [{ commit: { message: "Nye kort\n\nmere", author: { date: "2026-12-05T10:00:00Z" } } }],
    "/issues": [], "repos/ReneGardos/jarvis": { open_issues_count: 2, stargazers_count: 1, pushed_at: "2026-12-05T10:00:00Z", html_url: "https://github.com/ReneGardos/jarvis" } });
  const g = LIB.github.render(await LIB.github.load({ repo: "ReneGardos/jarvis", show: "overblik" }, ctx(gf)), { repo: "ReneGardos/jarvis", show: "overblik" });
  assert.match(g, /Grøn/); assert.match(g, /Nye kort/);
  await assert.rejects(LIB.github.load({ repo: "ikke et repo" }, ctx(gf)), /ejer\/navn/);

  const ff = fake({ "frankfurter.dev": { date: "2026-12-05", rates: { EUR: 0.134 } } });
  assert.match(LIB.fx.render(await LIB.fx.load({ symbols: ["EUR"] }, ctx(ff))), /7,463/);
  await assert.rejects(LIB.websearch.load({ q: "x" }, { ...ctx(ff), search: null }), /Log ind/);
});

test("søjlediagram er tilgængeligt og håndterer nul", () => {
  const svg = bars([0, 0], ["a", "b"]);
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-label="a: 0, b: 0"/);
});
