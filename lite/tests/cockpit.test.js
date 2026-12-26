import { test } from "node:test";
import assert from "node:assert/strict";
import { gauges, gaugesHtml, talkHtml, TALK_LABEL } from "../cockpit.js";
import { buildDay, focusHtml } from "../day.js";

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
