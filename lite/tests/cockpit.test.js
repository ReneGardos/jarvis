import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDay, focusHtml, gauges, gaugesHtml, talkHtml, TALK_LABEL } from "../day.js";

const now = new Date(2026, 11, 22, 10);
const inv = (nr, dato, status, pris) => ({ id: "i" + nr, nr, kunde: "k", dato, status, linjer: [{ antal: 1, pris }] });
const firma = { customers: [{ id: "k", navn: "Holm" }], invoices: [inv(1, "2026-12-05", "sendt", 8000), inv(2, "2026-12-20", "betalt", 20000), inv(3, "2026-11-10", "betalt", 10000)] };

test("målerne: kun rigtige tal – omsætning, udestående, opgaver og det, serveren har svaret", () => {
  const s = { business: firma, tasks: [{ id: "a", done: false, due: "2026-12-20" }, { id: "b", done: false }, { id: "c", done: true, doneAt: now.getTime() - 864e5 }], settings: {} };
  const g = gauges(s, now, { mails: [{ unread: true }, { unread: false }], approvals: [{}, {}], online: true });
  assert.deepEqual(g.map((x) => x.key), ["oms", "ude", "opg", "agt"]);
  assert.equal(g[0].value, "35k"); assert.match(g[0].sub, /^▲ 180 %$/);            // 28.000 kr. + moms mod 12.500 sidste måned
  assert.equal(g[1].value, "10k"); assert.equal(g[1].sub, "1 over frist"); assert.equal(g[1].tone, "hot");
  assert.equal(g[2].value, "2"); assert.equal(g[2].sub, "1 over frist");
  assert.equal(g[3].value, "2"); assert.equal(g[3].sub, "venter på dig"); assert.equal(g[3].go, "agents");
});

test("målerne: uden firma og uden server vises kun det, der findes – og serveren siges som ikke forbundet", () => {
  const g = gauges({ tasks: [{ id: "a", done: false }] }, now, { online: false });
  assert.deepEqual(g.map((x) => x.key), ["opg", "srv"]); assert.equal(g[1].value, "–");
  assert.deepEqual(gauges({}, now, { online: true, mails: [] }).map((x) => `${x.key}=${x.value}`), ["opg=0", "mail=0"]);   // ingen opdigtede tal
  const h = gaugesHtml(gauges({ business: firma, tasks: [] }, now, { online: true }));
  assert.match(h.left, /data-go="firma"/); assert.match(h.right, /Udestår/); assert.ok(!/undefined|NaN/.test(h.left + h.right));
});

test("samtalen på forsiden: stemmen vinder over det skrevne, og tom samtale viser kun vejledningen", () => {
  assert.deepEqual(talkHtml({}, null), { label: TALK_LABEL.off, html: "" });
  const t = talkHtml({ on: false }, { du: "Hvad skal jeg nå?", jarvis: "", busy: true });
  assert.equal(t.label, "Tænker …"); assert.match(t.html, /ck-dots/); assert.match(t.html, /data-talk="clear"/);
  const v = talkHtml({ on: true, phase: "speaking", du: "Hej <b>", jarvis: "Godmorgen" }, { du: "gammelt", jarvis: "gammelt" });
  assert.match(v.label, /Jarvis taler/); assert.match(v.html, /Hej &lt;b&gt;/); assert.ok(!v.html.includes("gammelt")); assert.match(v.html, /data-talk="stop"/);
  assert.match(talkHtml({}, { du: "x", jarvis: "y", pending: true }).html, /kræver dit ja/);
});

test("Jarvis gør mere selv: en ledig medarbejder foreslås til vagten uden folk, og rykkere skrives som udkast", () => {
  const b = { employees: [{ id: "e1", navn: "Maria Jensen" }, { id: "e2", navn: "Ahmed" }], customers: [{ id: "k", navn: "Holm" }],
    jobs: [{ id: "j1", kunde: "k", dato: "2026-12-22", status: "planlagt" }, { id: "j2", kunde: "k", dato: "2026-12-22", medarbejder: "e1", status: "planlagt" }],
    invoices: [inv(1, "2026-11-01", "sendt", 100), inv(2, "2026-11-01", "sendt", 100)] };
  const d = buildDay({ business: b, tasks: [], settings: {} }, now), all = [...d.nu, ...d.frem];
  const vagt = all.find((x) => x.key === "besoeg:j1");
  assert.deepEqual(vagt.act, { label: "Sæt Ahmed på", assign: { job: "j1", emp: "e2", navn: "Ahmed" } });   // Maria har allerede en vagt den dag
  assert.match(vagt.sub, /Ahmed er fri/); assert.match(focusHtml(vagt), /data-do="assign"/); assert.match(focusHtml(vagt), /data-do="alt">Vælg selv/);
  const fak = all.find((x) => x.key === "faktura:forfaldne");
  assert.equal(fak.act.label, "Skriv rykkere"); assert.match(fak.act.ask, /send ikke noget/); assert.equal(fak.alt.go, "company");
  b.jobs.push({ id: "j3", kunde: "k", dato: "2026-12-22", medarbejder: "e2", status: "planlagt" });           // nu er ingen fri
  assert.deepEqual([...buildDay({ business: b, tasks: [], settings: {} }, now).nu].find((x) => x.key === "besoeg:j1").act, { label: "Sæt en på", go: "firma" });
});

test("Dine steder: det, du bruger mest og senest, kommer først – ét enkelt besøg flytter ikke rundt på noget", async () => {
  const { topPlaces } = await import("../patterns.js"), { quickLinks } = await import("../dashboard.js");
  const nu = now.getTime(), d = 864e5, e = (v, dage, k = "view") => ({ t: nu - dage * d, k, v });
  const log = [e("tegning", 0.1), e("tegning", 0.2), e("tegning", 2), e("lab", 5, "tool"), e("lab", 6, "tool"), e("lab", 8, "tool"), e("invest", 1), e("home", 0.1), e("home", 0.2), e("gammel", 40), e("gammel", 41), e("ask", 0.1, "ask"), e("ask", 0.1, "ask")];
  assert.deepEqual(topPlaces(log, { now: nu }).map((p) => p.key), ["tegning", "lab"]);   // invest kun én gang, forsiden tæller ikke, for gammelt tæller ikke
  const info = (k) => ({ tegning: ["ruler", "Tegning"], lab: ["cube", "Jarvis Labs"] }[k] || null);
  const q = quickLinks(log, info, nu);
  assert.deepEqual(q.slice(0, 3).map((x) => [x[0], x[3]]), [["tegning", true], ["lab", true], ["chat", false]]);
  assert.equal(q.filter((x) => x[0] === "tegning").length, 1); assert.ok(q.some((x) => x[0] === "live"));   // intet står to gange, og de faste er der stadig
  assert.deepEqual(quickLinks([], info, nu).map((x) => x[3]), Array(9).fill(false));
});

test("Stationer: kortene deles i grupper, tomme grupper vises ikke, og én gruppe giver ingen faner", async () => {
  const { stationOf, stationTabs } = await import("../dashboard.js");
  assert.equal(stationOf("quick"), null); assert.equal(stationOf("invoices"), "penge"); assert.equal(stationOf("cw:x", "ana"), "penge"); assert.equal(stationOf("cw:x", "net"), "mine");
  const t = stationTabs(["quick", "today", "money", "invoices", "agents", "cw:1"], "penge", () => "net", { penge: true });
  assert.deepEqual(t.tabs.map((x) => `${x.id}:${x.n}`), ["nu:1", "penge:2", "agenter:1", "mine:1", "alt:5"]); assert.equal(t.cur, "penge"); assert.equal(t.tabs[1].dot, true);
  assert.equal(stationTabs(["quick", "today", "money"], "post").cur, "nu");               // den gemte station findes ikke mere → den første
  assert.deepEqual(stationTabs(["quick", "today", "chats"], "nu"), { cur: "alt", tabs: [] });
});

test("Agenter ved kernen: lav risiko kan godkendes eller afvises med ét tryk, høj risiko skal ses igennem først", () => {
  const appr = [{ id: 7, agent: "Marketing", summary: "sende et opslag", risk: 1, reason: "Planlagt til kl. 12" }, { id: 8, agent: "Økonomi", summary: "betale en regning", risk: 3 }];
  const d = buildDay({ tasks: [], settings: {} }, now, { approvals: appr }), all = [...d.nu, ...d.frem];
  const lav = all.find((x) => x.title.includes("Marketing")), hoj = all.find((x) => x.title.includes("Økonomi"));
  assert.deepEqual(lav.act, { label: "Godkend", approve: 7 }); assert.equal(lav.deny, 7); assert.equal(lav.sub, "Planlagt til kl. 12");
  const h = focusHtml(lav); assert.match(h, /data-do="approve">Godkend/); assert.match(h, /data-do="deny">Afvis/); assert.match(h, /Se detaljerne/);
  assert.equal(hoj.act.go, "agents"); assert.equal(hoj.act.approve, undefined); assert.ok(!/data-do="approve"/.test(focusHtml(hoj)));
});
