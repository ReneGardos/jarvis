import { test } from "node:test";
import assert from "node:assert/strict";
import { areaChart, computeKpis, delta, donut, inboxList, kpiStrip, mailTime, monthly, niceMax, sparkline } from "../dash-pro.js";
import { attentionPills, placeNewCards } from "../dashboard.js";

const NOW = new Date("2026-12-06T20:00:00");
const ST = {
  tasks: [{ title: "a", done: false, due: "2026-12-05T10:00:00Z" }, { title: "b", done: false }, { title: "c", done: true, doneAt: NOW.getTime() }],
  business: { invoices: [
    { dato: "2026-12-01", status: "sendt", linjer: [{ antal: 10, pris: 400 }] },
    { dato: "2026-11-10", status: "betalt", linjer: [{ antal: 8, pris: 400 }] },
    { dato: "2026-11-15", status: "sendt", linjer: [{ antal: 2, pris: 400 }] },
    { dato: "2026-12-03", status: "kladde", linjer: [{ antal: 99, pris: 999 }] }],
    jobs: [{ dato: "2026-12-06", timer: 3 }, { dato: "2026-12-09", timer: 2 }, { dato: "2026-12-20", timer: 9 }] },
};

test("nøgletal: omsætning, udestående, opgaver og vagter – uden kladder og opfundne tal", () => {
  const k = computeKpis(ST, NOW);
  assert.equal(k.revenue.value, 5000); assert.equal(Math.round(k.revenue.delta), 0);
  assert.equal(k.unpaid.count, 2); assert.equal(k.unpaid.value, 6000); assert.equal(k.unpaid.overdue, 1);
  assert.equal(k.tasks.open, 2); assert.equal(k.tasks.late, 1); assert.equal(k.tasks.done14, 1); assert.equal(k.tasks.series.length, 14);
  assert.equal(k.week.count, 2); assert.equal(k.week.hours, 5);
  const e = computeKpis({}, NOW);
  assert.equal(e.revenue.value, 0); assert.equal(e.revenue.delta, null); assert.equal(e.hasBusiness, false);
  assert.match(kpiStrip(e), /Omsætning[\s\S]*–/);
  assert.equal(delta(5, 0), null);
  assert.equal(monthly(ST.business, NOW, 3).length, 3);
});

test("nøgletal: mail viser ventetilstand, tal eller vagter når mail ikke er forbundet", () => {
  const k = computeKpis(ST, NOW);
  assert.match(kpiStrip(k, { mailUnread: null }), /kpi-skel/);
  assert.match(kpiStrip(k, { mailUnread: 4 }), /Ulæst mail[\s\S]*>4</);
  assert.match(kpiStrip(k), /Ugens vagter/);
  assert.match(kpiStrip(k), /1 over frist/);
});

test("grafer: pæne akser, tilgængelige og sikre", () => {
  assert.equal(niceMax(33563), 50000); assert.equal(niceMax(0), 1); assert.equal(niceMax(180), 200);
  const c = areaChart([{ name: "Faktureret", values: [1, 2, 3] }, { name: "<b>", values: [0, 1, 1] }], ["jul", "aug", "sep"], { W: 500 });
  assert.match(c, /role="img"/); assert.match(c, /viewBox="0 0 500 150"/); assert.match(c, /&lt;b&gt;/); assert.doesNotMatch(c, /<b>/);
  assert.match(donut([{ label: "Betalt", value: 3, cls: "ok" }, { label: "Sendt", value: 1, cls: "warn" }], { center: "1" }), /stroke-dasharray/);
  assert.doesNotMatch(donut([{ label: "Betalt", value: 0, cls: "ok" }]), /class="seg/);
  assert.equal(sparkline([1]), "");
});

test("indbakke: initialer, ulæst-markering, tider og tom tilstand", () => {
  const html = inboxList([{ from_name: "Nordic Kontor ApS", subject: "Tilbud", date: "2026-12-06T18:20:00", unread: true },
    { from: "maria@x.dk", subject: "<script>", date: "2026-12-05T09:00:00", unread: false }], NOW);
  assert.match(html, />NK</); assert.match(html, /class="dot"/); assert.match(html, /&lt;script&gt;/);
  assert.equal(mailTime("2026-12-05T09:00:00", NOW), "i går");
  assert.equal(mailTime("2026-12-06T18:20:00", NOW), "18.20");
  assert.match(inboxList([], NOW), /tom/);
});

test("forsiden: knapper for det der haster, og nye kort lægges efter I dag én gang", () => {
  const p = attentionPills({ overdue: [1], dueToday: [], jobsToday: [1, 2], unpaid: [1] });
  assert.deepEqual(p.map((x) => x.text), ["1 overskredet", "2 vagter i dag", "1 ubetalt"]);
  assert.deepEqual(placeNewCards(["today", "agents", "runs", "inbox", "money"]), ["today", "inbox", "money", "agents", "runs"]);
  assert.deepEqual(placeNewCards(["agents", "today", "inbox"], ["inbox"], ["inbox"]), ["agents", "today", "inbox"]);
});

import { icon } from "../dash-pro.js";
import { isEmptyCard } from "../dashboard.js";
test("design: ikoner til alle kort og tomme faste kort skjules", () => {
  assert.match(icon("weather"), /<svg[^>]*aria-hidden="true"/); assert.match(icon("ukendt"), /<rect/);
  assert.equal(isEmptyCard("chats", { chats: [], runs: [] }), true);
  assert.equal(isEmptyCard("runs", { chats: [], runs: [{}] }), false);
  assert.equal(isEmptyCard("today", { chats: [], runs: [] }), false);
});
