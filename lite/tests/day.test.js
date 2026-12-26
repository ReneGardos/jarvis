import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDay, daySpeech, hideTill, homeBodyHtml, moveTask, pageBodyHtml, planPrompt, rate, ringHtml, segments, toneOf } from "../day.js";

const now = new Date(2026, 11, 22, 9);
const st = (x = {}) => ({ settings: {}, tasks: [], bills: [], business: {}, ...x });
const T = (id, due, title = id) => ({ id, title, due });

test("Din dag: det, der haster, først – resten under Længere fremme", () => {
  const d = buildDay(st({ tasks: [T("sen", "2026-12-20"), T("idag", "2026-12-22"), T("snart", "2026-12-25"), T("fjern", "2027-03-01"), { id: "uden", title: "x" }],
    bills: [{ id: "r1", kreditor: "Norlys", beloeb: 1200, forfald: "2026-12-22", status: "ubetalt" }, { id: "r2", kreditor: "TDC", beloeb: 300, forfald: "2026-12-30" }, { id: "r3", kreditor: "Betalt", beloeb: 1, forfald: "2026-12-22", status: "betalt" }] }), now);
  assert.deepEqual(d.nu.map((x) => x.key), ["regning:r1", "opgave:sen", "opgave:idag"]);
  assert.deepEqual(d.frem.map((x) => x.key), ["opgave:snart", "regning:r2"]);
  assert.match(d.nu[1].sub, /for 2 dage siden/); assert.equal(d.nu[0].title, "Norlys: 1.200 kr.");
  for (const x of [...d.nu, ...d.frem]) assert.ok(x.why && x.act.label && (x.act.go || x.act.ask || x.act.done || x.act.assign), x.key);
});
test("Din dag: vagter uden medarbejder, aftaler og mail fra egne kunder – anden mail nævnes ikke", () => {
  const s = st({ business: { employees: [{ id: "e", navn: "Maria" }], customers: [{ id: "k", navn: "Holm", email: "Info@holm.dk" }], jobs: [{ id: "j1", kunde: "k", dato: "2026-12-22", tid: "08:30", status: "planlagt" }, { id: "j2", kunde: "k", dato: "2026-12-22", medarbejder: "e", status: "aflyst" }] } });
  const d = buildDay(s, now, { events: [{ id: "a", title: "Møde", start: new Date(2026, 11, 22, 13).toISOString(), end: new Date(2026, 11, 22, 14).toISOString() }, { id: "b", title: "Overstået", start: new Date(2026, 11, 22, 7).toISOString(), end: new Date(2026, 11, 22, 8).toISOString() }],
    mails: [{ uid: "1", from: "info@holm.dk", subject: "Hej", unread: true }, { uid: "2", from: "reklame@x.dk", subject: "Tilbud!", unread: true }, { uid: "3", from: "info@holm.dk", subject: "Læst", unread: false }] });
  assert.deepEqual(d.nu.map((x) => x.key), ["besoeg:j1", "kalender:a:2026-12-22", "mail:1"]);
  assert.match(d.nu[0].sub, /kl\. 8\.30/);
});
test("Din dag: en aftale lige efter midnat er stadig noget, der sker nu", () => {
  const e = (id, h) => ({ id, title: id, start: new Date(2026, 11, 23, h, 5).toISOString(), end: new Date(2026, 11, 23, h + 1, 5).toISOString() });
  const d = buildDay(st({}), new Date(2026, 11, 22, 23, 59), { events: [e("tidlig", 0), e("frokost", 12)] });
  assert.deepEqual(d.nu.map((x) => x.title), ["tidlig"]); assert.match(d.nu[0].sub, /morgen/i); assert.deepEqual(d.frem.map((x) => x.title), ["frokost"]);
});
test("Din dag: et tryk kan aldrig sende et mailudkast, og flere forfaldne fakturaer er én ting", () => {
  const inv = (nr) => ({ id: "i" + nr, nr, kunde: "k", dato: "2026-11-01", status: "sendt", linjer: [{ antal: 1, pris: 100 }] });
  const d = buildDay(st({ settings: { leads: { list: [{ id: "l", navn: "Nordic", status: "udkast" }] } }, business: { customers: [{ id: "k", navn: "Holm" }], invoices: [inv(1), inv(2)] } }), now);
  const all = [...d.nu, ...d.frem]; assert.ok(!JSON.stringify(all).includes("send mailen"));
  assert.equal(all.find((x) => x.kind === "lead").act.ask, "vis lead Nordic");
  assert.equal(all.filter((x) => x.kind === "faktura").length, 1); assert.match(all.find((x) => x.kind === "faktura").title, /^2 fakturaer/);
});
test("Din dag: skjul gælder til i morgen, og 'vis mindre' flytter rækkefølgen uden at gemme det, der haster", () => {
  const s = st({ tasks: [T("a", "2026-12-22")], bills: [{ id: "r", kreditor: "N", beloeb: 1, forfald: "2026-12-24" }] });
  s.settings.dag = hideTill({}, "opgave:a", now);
  assert.deepEqual([buildDay(s, now).nu.length, buildDay(s, now).skjult], [1, 1]);
  assert.equal(buildDay(s, new Date(2026, 11, 23, 0, 5)).nu.some((x) => x.key === "opgave:a"), true);
  s.settings.dag = rate(rate(rate({}, "opgave", -1), "opgave", -1), "opgave", -1);
  assert.equal(s.settings.dag.vaegt.opgave, -2);
  const d = buildDay(s, now); assert.deepEqual(d.nu.map((x) => x.kind), ["regning", "opgave"]); assert.deepEqual(d.mindre, ["opgave"]);
});
test("Din dag: flyt til i morgen beholder fristens form, og datoer regnes i lokal tid", () => {
  assert.equal(moveTask(T("a", "2026-12-20"), now).due, "2026-12-23");
  const f = moveTask(T("a", new Date(2026, 11, 20, 8).toISOString()), now).due; assert.ok(f.includes("T")); assert.equal(new Date(f).getDate(), 23);
  assert.match(buildDay(st({ tasks: [T("a", new Date(2026, 11, 22, 0, 10).toISOString())] }), now).nu[0].sub, /i dag/);
});
test("Din dag: tom dag, oplæsning og tekst, der ikke kan bryde siden", () => {
  const tom = buildDay({}, now); assert.match(homeBodyHtml(tom, null), /Intet haster/); assert.match(pageBodyHtml(tom, null), /Intet haster/); assert.match(daySpeech(tom, "René", now), /^Godmorgen René\. Intet haster/);
  const d = buildDay(st({ tasks: ["1", "2", "3", "4", "5"].map((i) => T(i, "2026-12-22", `<img src=x>${i}`)) }), now), h = homeBodyHtml(d, d.nu[1].key);
  assert.ok(!(h + pageBodyHtml(d, null) + ringHtml(d, null)).includes("<img")); assert.equal(h.match(/class="rx-row/g).length, 3); assert.match(h, /Hele dagen \(5\)/); assert.match(h, /<h2>&lt;img src=x&gt;2</);
  assert.match(daySpeech(d, "", now), /Der er 5 ting.*Og 1 til\./); assert.match(planPrompt(d), /Find ikke på nye opgaver/);
});
test("Reaktoren: ét segment pr. ting i dag, klaret er tændt, og lyset følger, hvor meget det haster", () => {
  const d = buildDay(st({ tasks: [T("sen", "2026-12-20"), T("idag", "2026-12-22"), T("snart", "2026-12-25"), { id: "f", title: "F", done: true, doneAt: now.getTime() }] }), now), g = segments(d, "opgave:idag");
  assert.deepEqual(g.map((x) => [x.state, x.tone]), [["done", "cool"], ["off", "hot"], ["on", "warm"]]);
  assert.match(ringHtml(d, null), /aria-label="1 af 3 klaret i dag"/); assert.equal(toneOf(null), "cool"); assert.equal(toneOf(d.frem[0]), "cool");
  assert.equal(segments(buildDay({}, now), null)[0].state, "calm");
  for (const n of [1, 2, 14]) for (const x of segments({ klaret: [], nu: Array.from({ length: n }, (_, i) => ({ key: "k" + i, score: 60 })) }, "k0")) assert.ok(!/NaN|undefined/.test(x.d));
});
