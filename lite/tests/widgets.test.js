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
  await assert.rejects(LIB.websearch.load({ q: "x" }, { ...ctx(ff), search: null }), /Ingen nyheder/);
});

test("søjlediagram er tilgængeligt og håndterer nul", () => {
  const svg = bars([0, 0], ["a", "b"]);
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-label="a: 0, b: 0"/);
});

import { normPlace, parsePlaces, priceArea, tzSearch, isTz, parseRepos, dateChips, suggestFor, placeFromCoords } from "../widget-lib.js";

test("steder: tekst og koordinater, forslag sorteret med Danmark først", async () => {
  assert.deepEqual(normPlace("Aarhus"), { name: "Aarhus" });
  assert.deepEqual(normPlace({ name: "Odense", lat: 55.39591, lon: 10.38831 }), { name: "Odense", lat: 55.3959, lon: 10.3883 });
  assert.equal(normPlace({ name: "x", lat: 999, lon: 1 }).lat, undefined);
  assert.equal(normPlace(""), null);
  const p = parsePlaces({ results: [{ name: "Aarhus", country: "Østrig", country_code: "AT", latitude: 1, longitude: 2 },
    { name: "Aarhus", admin1: "Region Midtjylland", country: "Danmark", country_code: "DK", latitude: 56.15, longitude: 10.21 }] });
  assert.equal(p[0].sub, "Region Midtjylland, Danmark");
  assert.equal(cleanCfg("weather", { city: { name: "Skagen", lat: 57.72, lon: 10.58 } }).city.lat, 57.72);
  assert.deepEqual(cleanCfg("weather", {}).city, { name: "København" });
  assert.equal(priceArea(10.2), "DK1"); assert.equal(priceArea(12.5), "DK2");
  const fake = async () => ({ ok: true, json: async () => ({ nr: "8000", navn: "Aarhus C" }) });
  assert.deepEqual(await placeFromCoords(56.15, 10.2, fake), { name: "Aarhus C", lat: 56.15, lon: 10.2 });
  const down = async () => { throw new Error("offline"); };
  assert.equal((await placeFromCoords(1, 2, down)).name, "Din placering");
});

test("vejret bruger koordinater direkte uden at slå byen op", async () => {
  const urls = [];
  const f = async (u) => { urls.push(u); return { ok: true, json: async () => ({ current: {}, daily: { time: [] } }) }; };
  await LIB.weather.load({ city: { name: "Skagen", lat: 57.72, lon: 10.58 } }, { fetch: f, now: NOW });
  assert.equal(urls.length, 1); assert.match(urls[0], /latitude=57\.72/);
});

test("tidszoner, repos, datoer og forslag til dig", () => {
  assert.equal(tzSearch("tok")[0].value, "Asia/Tokyo");
  assert.ok(isTz("America/New_York")); assert.ok(!isTz("Mars/Olympus"));
  assert.equal(cleanCfg("clock", { tz: "Mars/Olympus" }).tz, "");
  assert.deepEqual(parseRepos([{ name: "jarvis", full_name: "ReneGardos/jarvis", language: "JavaScript" }, { name: "web", full_name: "ReneGardos/web" }], "jar").map((r) => r.value), ["ReneGardos/jarvis"]);
  const d = dateChips(NOW);
  assert.equal(d[0].label, "Juleaften"); assert.equal(d[0].fill.label, "Juleaften"); assert.equal(d.at(-2).value, "2026-12-12");
  assert.equal(cleanCfg("countdown", { date: "24/12" }).date, "");
  const s = suggestFor({ settings: { wlPlace: { name: "Aarhus", lat: 56.15, lon: 10.21 } }, business: { invoices: [{}] } }, { existing: ["holidays"] });
  assert.equal(s[0].type, "mynews");
  assert.equal(s[1].type, "weather"); assert.equal(s[1].cfg.city.name, "Aarhus");
  assert.ok(s.some((x) => x.type === "revenue"));
  assert.equal(s.find((x) => x.type === "elpris").cfg.area, "DK1");
  assert.ok(!s.some((x) => x.type === "holidays"));
});

import { parseIntent, teaser } from "../widget-lib.js";

test("Jarvis forstår hvad du skriver og vælger selv kort og opsætning", () => {
  const D = new Date("2026-12-06T10:00:00");
  const top = (q) => parseIntent(q, D)[0];
  assert.deepEqual(top("vejret i Aarhus").cfg, { city: "Aarhus" });
  assert.equal(top("vejret i Aarhus").title, "Vejr · Aarhus");
  assert.deepEqual(top("hvad koster strøm i jylland").cfg, { area: "DK1" });
  assert.deepEqual(top("euro og dollar").cfg, { symbols: ["EUR", "USD"] });
  assert.deepEqual(top("dage til jul").cfg, { label: "Juleaften", date: "2026-12-24" });
  assert.equal(top("klokken i New York").cfg.tz, "America/New_York");
  assert.deepEqual(top("nyheder om robotstøvsugere").cfg, { q: "robotstøvsugere" });
  assert.equal(top("ReneGardos/jarvis commits").cfg.show, "commits");
  assert.equal(top("pollen i odense").type, "air");
  assert.equal(top("bitcoin og eth").cfg.coins.length, 2);
  assert.equal(top("min omsætning").type, "revenue");
  const q = top("Hvilke kunder skylder penge?");
  assert.equal(q.type, "ai"); assert.equal(q.title, "Hvilke kunder skylder penge");
  assert.deepEqual(parseIntent("asdf qwerty", D), []);
  assert.deepEqual(parseIntent("", D), []);
});

test("resuméer til forslag", () => {
  assert.equal(teaser("weather", { g: { name: "Odense" }, j: { current: { temperature_2m: 3.2, weather_code: 61 } } }), "3° og let regn i Odense");
  assert.equal(teaser("holidays", [{ name: "Juleaften", n: 18 }]), "Juleaften om 18 dage");
  assert.equal(teaser("weather", null), "");
});

import { profileTopics, mergeNews, timeAgo, NEWS_API } from "../widget-lib.js";

test("Mine nyheder: emner findes selv ud fra profil, firma og hukommelse", () => {
  const st = { settings: { profile: { firma: "Success Cleaning ApS (erhvervsrengøring)", om: "Bor i Midtjylland. Tømrer. AI-integrerede løsninger og BR18." },
    newsTopics: ["tagrenovering"], newsMuted: ["byggebranchen"] }, memories: [{ content: "René overvejer at købe en elbil" }] };
  const t = profileTopics(st, 10);
  assert.equal(t[0], "tagrenovering");
  assert.ok(t.includes('"Success Cleaning"')); assert.ok(t.includes("rengøringsbranchen")); assert.ok(t.includes("BR18 bygningsreglement"));
  assert.ok(t.includes("elbiler")); assert.ok(!t.includes("byggebranchen"));
  assert.deepEqual(profileTopics({}), []);
  assert.deepEqual(cleanCfg("mynews", { topics: ["a", "elbiler", "elbiler", "x".repeat(99)] }).topics, ["elbiler", "x".repeat(60)]);
});

test("Mine nyheder: dubletter samles, flere emner = mere relevant, nyeste først", () => {
  const now = Date.parse("2026-12-06T20:00:00Z");
  const m = mergeNews([
    { topic: "rengøring", items: [{ title: "Ny overenskomst for rengøring", url: "https://a", date: "2026-12-06T18:00:00Z" }, { title: "Gammel nyhed", url: "https://b", date: "2026-12-01T10:00:00Z" }] },
    { topic: "byggeri", items: [{ title: "Ny overenskomst for rengøring!", url: "https://c", date: "2026-12-06T18:00:00Z" }, { title: "Frisk byggenyhed", url: "https://d", date: "2026-12-06T19:30:00Z" }] },
  ], now);
  assert.equal(m.length, 3);
  assert.deepEqual(m[0].topics, ["rengøring", "byggeri"]);
  assert.equal(m[1].title, "Frisk byggenyhed");
  assert.equal(timeAgo("2026-12-06T17:00:00Z", now), "3 t.");
  assert.equal(timeAgo("2026-12-06T19:58:00Z", now), "2 min.");
  assert.equal(timeAgo(null, now), "");
});

test("Mine nyheder: henter pr. emne, viser emne-filtre og falder tilbage til websøgning", async () => {
  const urls = [];
  const f = async (u) => { urls.push(u); const q = new URL(u).searchParams.get("q");
    return { ok: true, json: async () => ({ items: q === "tom" ? [] : [{ title: `Nyt om ${q}`, url: "https://x.dk/" + encodeURIComponent(q), source: "DR", date: "2026-12-06T09:00:00Z" }] }) }; };
  const d = await LIB.mynews.load({ topics: ["elbiler", "BR18"], count: 8 }, { fetch: f, now: NOW, state: {} });
  assert.equal(d.items.length, 2); assert.ok(urls.every((u) => u.startsWith(NEWS_API)));
  const html = LIB.mynews.render(d);
  assert.match(html, /data-news-filter="elbiler"/); assert.match(html, /Nyt om BR18/); assert.match(html, /Opsummér for mig/);
  const fb = await LIB.mynews.load({ topics: ["tom"], count: 8 }, { fetch: f, now: NOW, state: {}, search: async () => ({ sources: [{ title: "Fra nettet", url: "https://www.dr.dk/a" }] }) });
  assert.equal(fb.items[0].source, "dr.dk");
  await assert.rejects(LIB.mynews.load({ topics: [], count: 8 }, { fetch: f, now: NOW, state: {} }), /interesser/);
});

import { widgetAsk, builtinFor } from "../widget-lib.js";
test("chatten: kort-bestillinger genkendes – og almindelige beskeder gør ikke", () => {
  assert.deepEqual(widgetAsk("læg vejret i Aarhus på forsiden"), { action: "add", subject: "vejret i Aarhus" });
  assert.deepEqual(widgetAsk("tilføj nyheder til dashboardet"), { action: "add", subject: "nyheder" });
  assert.deepEqual(widgetAsk("Lav et kort med mine fakturaer"), { action: "add", subject: "mine fakturaer" });
  assert.deepEqual(widgetAsk("kan du sætte bitcoin på min forside?"), { action: "add", subject: "bitcoin" });
  assert.deepEqual(widgetAsk("Jeg vil gerne have et kort med nyt om robotstøvsugere på forsiden"), { action: "add", subject: "nyt om robotstøvsugere" });
  assert.deepEqual(widgetAsk("fjern elpris fra forsiden"), { action: "remove", subject: "elpris" });
  for (const q of ["hvad er vejret i dag", "lav en faktura til Nordic", "lav en side om mit firma", "tilføj en opgave: ring til Ole", "vis mig nyheder"]) assert.equal(widgetAsk(q), null, q);
  assert.equal(builtinFor("mine fakturaer"), "invoices"); assert.equal(builtinFor("min indbakke"), "inbox"); assert.equal(builtinFor("vejret"), null);
});

import { goalProgress, pingUrl } from "../widget-lib.js";
test("mål: fremdrift og prognose for omsætning, opgaver og vagter", () => {
  const now = new Date("2026-12-10T12:00:00");
  const st = { business: { invoices: [{ dato: "2026-12-02", status: "sendt", linjer: [{ antal: 40, pris: 400 }] }, { dato: "2026-12-03", status: "kladde", linjer: [{ antal: 99, pris: 999 }] }],
    jobs: [{ dato: "2026-12-08" }, { dato: "2026-12-11" }, { dato: "2026-12-20" }] },
    tasks: [{ done: true, doneAt: new Date("2026-12-09T10:00:00").getTime() }, { done: true, doneAt: new Date("2026-12-01T10:00:00").getTime() }] };
  const g = goalProgress(st, { metric: "omsaetning", target: 50000 }, now);
  assert.equal(g.value, 20000); assert.equal(Math.round(g.forecast), 62000); assert.equal(g.onTrack, true); assert.equal(g.money, true);
  assert.equal(goalProgress(st, { metric: "opgaver", target: 10 }, now).value, 1);
  assert.equal(goalProgress(st, { metric: "vagter", target: 5 }, now).value, 2);
  assert.match(LIB.goal.render(g), /40%/);
  assert.equal(parseIntent("mål på 60.000 i omsætning")[0].cfg.target, 60000);
});
test("hjemmeside-status: oppe med svartid, nede ved fejl", async () => {
  assert.equal((await pingUrl("https://a.dk", async () => ({}))).up, true);
  assert.equal((await pingUrl("https://b.dk", async () => { throw new Error("x"); })).up, false);
  await assert.rejects(LIB.uptime.load({ urls: "http://usikker.dk" }, { fetch: async () => ({}) }), /https/);
});
