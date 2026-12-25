import { test } from "node:test";
import assert from "node:assert/strict";
import { cardFacts, cardTarget } from "../card-page.js";

test("tryk på et kort: rigtig side hvis den findes, ellers kortside", () => {
  assert.equal(cardTarget("invoices"), "firma");
  assert.equal(cardTarget("inbox"), "mail");
  assert.equal(cardTarget("cw:1", { kind: "lib", type: "topcustomers" }), "firma");
  assert.equal(cardTarget("cw:2", { kind: "lib", type: "weather" }), null);
  assert.equal(cardTarget("cw:3", { kind: "note" }), null);
  assert.equal(cardTarget("cw:4", { kind: "tasks" }), "tasks");
  assert.equal(cardTarget("ukendt"), null);
});

test("kortsiden beskriver kortet: type, kategori, indstillinger og hvornår det blev hentet", () => {
  const f = Object.fromEntries(cardFacts({ kind: "lib", type: "weather", cfg: { city: { name: "Aarhus", lat: 56, lon: 10 } } }, 1000, 1000 + 5 * 60000));
  assert.equal(f.Type, "Vejr"); assert.equal(f.Kategori, "Fra nettet"); assert.equal(f.By, "Aarhus"); assert.equal(f.Opdateret, "for 5 min. siden");
  const e = Object.fromEntries(cardFacts({ kind: "lib", type: "elpris", cfg: { area: "DK1" } }));
  assert.match(e["Område"], /Vest for Storebælt/);
  assert.deepEqual(cardFacts(null), [["Type", "Fast kort"]]);
  assert.equal(Object.fromEntries(cardFacts({ kind: "note" })).Type, "Note");
});

import { agoText } from "../card-page.js";
import { aqiName, cheapestWindow, DETAIL, rainLine, ticks, workdaysUntil } from "../widget-detail.js";
import { LIB, pctText, price, weatherIcon } from "../widget-lib.js";

test("tal på kortene: små beløb får decimaler, og en ændring på nul får intet minus", () => {
  assert.equal(price(316252.4), "316.252 kr."); assert.equal(price(401.3), "401,30 kr."); assert.equal(price(1.234), "1,234 kr."); assert.equal(price(null), "–");
  assert.equal(pctText(-0.02), "0,0 %"); assert.equal(pctText(1.44), "+1,4 %"); assert.equal(pctText(-1.5), "−1,5 %"); assert.equal(pctText(undefined), "");
});
test("vejrsiden siger i én sætning, hvornår det regner", () => {
  const h = (a) => a.map((mm, i) => ({ t: `2026-12-22T${String(10 + i).padStart(2, "0")}:00`, mm, prob: mm ? 80 : 5 }));
  assert.equal(rainLine(h([0, 0, 1, 1])), "Tørt nu – nedbør fra kl. 12");
  assert.equal(rainLine(h([1, 1, 0])), "Nedbør nu – tørt fra kl. 12");
  assert.equal(rainLine(h([0, 0])), "Tørvejr de næste 12 timer");
});
test("elpris: billigste sammenhængende 3 timer, også hen over midnat", () => {
  const H = (p, d = 20) => p.map((kwh, i) => ({ hour: `2026-12-${22 + Math.floor((d + i) / 24)}T${String((d + i) % 24).padStart(2, "0")}`, kwh }));
  const w = cheapestWindow(H([5, 2, 1, 1, 4]));
  assert.deepEqual([w.from, w.to, w.start], ["21", "00", 1]);
  assert.equal(cheapestWindow(H([1, 2])), null);
});
test("nedtælling tæller hverdage uden weekend og helligdage", () => {
  assert.equal(workdaysUntil("2026-12-31", new Date(2026, 11, 22)), 4);   // 23., 28., 29. og 30.
  assert.equal(workdaysUntil("2026-12-20", new Date(2026, 11, 22)), 0);
});
test("akser, luftkvalitet, vejrikoner og alder", () => {
  assert.deepEqual(ticks(0, 1, 3), [0, 0.5, 1]); assert.equal(ticks(3, 3).length > 0, true);
  assert.equal(aqiName(34), "Rimelig"); assert.equal(aqiName(null), "Ukendt");
  for (const c of [0, 2, 3, 45, 53, 63, 73, 81, 95]) assert.match(weatherIcon(c), /^<svg class="wx"/);
  assert.equal(agoText(1000, 1000 + 5 * 60000), "opdateret for 5 min. siden"); assert.equal(agoText(null), "");
});
test("hver stor kortside hører til en korttype, og de lokale kan tegnes med det samme", () => {
  for (const k of Object.keys(DETAIL)) assert.ok(LIB[k], k);
  const ctx = { now: new Date(2026, 11, 22, 15) };
  for (const [k, c] of [["countdown", { label: "<b>Ferie", date: "2027-02-06" }], ["countdown", {}], ["holidays", {}], ["clock", { tz: "" }]]) {
    const html = DETAIL[k].render(DETAIL[k].load(c, ctx), c); assert.ok(html.length > 40); assert.ok(!html.includes("<b>Ferie"), "tekst escapes");
  }
});

import { siteStats } from "../widget-detail.js";
import { checkSites, goalItems, goalProgress, uptimeLog } from "../widget-lib.js";

test("mål: ugen går fra mandag til søndag i lokal tid, og siden viser præcis det, der tæller med", () => {
  const now = new Date(2026, 11, 22, 15), job = (dato) => ({ dato, kunde: "a" });   // tirsdag
  const st = { business: { customers: [{ id: "a", navn: "Holm" }], jobs: ["2026-12-20", "2026-12-21", "2026-12-27", "2026-12-28"].map(job) } };
  const { days, items } = goalItems(st, { metric: "vagter" }, now);
  assert.deepEqual([days[0], days.at(-1), days.length], ["2026-12-21", "2026-12-27", 7]);
  assert.equal(goalProgress(st, { metric: "vagter", target: 5 }, now).value, 2); assert.equal(items.length, 2); assert.equal(items[0].title, "Holm");
  const m = { business: { invoices: [{ nr: 1, dato: "2026-12-01", status: "sendt", linjer: [{ antal: 2, pris: 100 }] }, { nr: 2, dato: "2026-12-02", status: "kladde", linjer: [{ antal: 9, pris: 100 }] }] } };
  const d = DETAIL.goal.load({ metric: "omsaetning", target: 1000 }, { state: m, now });
  assert.equal(d.pts.at(-1).y, 250); assert.equal(d.g.value, 250); assert.equal(d.left, 9); assert.equal(d.days.length, 31);
});
test("hjemmeside-status gemmer målingerne på enheden og regner typisk svartid ud", async () => {
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  await checkSites(["https://a.dk"], async () => ({}), { store, now: 1 });
  await checkSites(["https://a.dk"], async () => { throw new Error("x"); }, { store, now: 2 });
  const l = uptimeLog("https://a.dk", store); assert.equal(l.length, 2); assert.equal(l[1][1], 0); assert.ok(l[0][1] >= 1);
  const s = siteStats([[1, 100], [2, 0], [3, 300], [4, 200]]); assert.deepEqual([s.typ, s.pct, s.n, s.downs], [200, 75, 4, [2]]);
  assert.deepEqual(uptimeLog("https://a.dk", { getItem: () => "ødelagt" }), []);
});
test("arbejdskortenes sider kan tegnes helt tomme, og et tryk på et udkast sender aldrig noget", () => {
  const now = new Date(2026, 11, 22, 15), ctx = { state: { settings: {}, business: {} }, now };
  for (const k of ["goal", "revenue", "venter", "leadpipe", "tilbudkonv", "papirkonto"]) { const h = DETAIL[k].render(DETAIL[k].load({ metric: "omsaetning", target: 10 }, ctx), {}); assert.ok(!/undefined|NaN/.test(h), k); }
  const h = DETAIL.venter.render({ items: [{ type: "lead", vigtig: 2, titel: "Udkast til Holm", sig: "send mailen til Holm" }], w: {} });
  assert.match(h, /data-wask="vis lead Holm"/); assert.ok(!h.includes("send mailen"));
});
