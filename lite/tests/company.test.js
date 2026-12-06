// 4.4: agent-virksomhed, regninger, e-Boks/SMS og de nye chat-handlinger.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addBill, billSummary, looksLikeBill, makeBill, parseBill, payText } from "../bills.js";
import { BY_KEY, DEPARTMENTS, groupAgents, lastLine, localSignals, suggestHires } from "../company.js";
import { filterTasks, MORE_ACTIONS } from "../chat-more.js";
import { ACTIONS, controlHelpFor, describe, isAuto, PAGES, runControl } from "../chat-actions.js";
import { state } from "../core.js";
import { COLLECTIONS } from "../sync.js";

const NOW = new Date("2026-12-07T09:00:00Z");

test("regninger: beløb, FI-kode og forfald findes – og intet gættes", () => {
  const t = "Ørsted\nAt betale: 1.234,50 kr.\nSidste rettidige betalingsdag 09-12-2026\n+71<000012345678901+87654321<";
  assert.deepEqual(parseBill(t), { fi: "+71<000012345678901+87654321<", beloeb: 1234.5, forfald: "2026-12-09", kreditor: "Ørsted" });
  assert.deepEqual(parseBill("Tak for sidst"), { kreditor: "Tak for sidst" });
  assert.equal(parseBill("Beløb 299 kr, forfald 31.02.2027").forfald, undefined);   // ugyldig dato → ingen dato
  assert.throws(() => makeBill({ tekst: "Hej" }), /hverken beløb eller FI/);
  const b = makeBill({ tekst: t, kilde: "eboks" });
  assert.equal(b.status, "ubetalt"); assert.equal(b.kilde, "eboks");
  const r1 = addBill([], b), r2 = addBill(r1.list, makeBill({ tekst: t }));
  assert.equal(r2.duplicate, true); assert.equal(r2.list.length, 1);
  assert.match(payText(b), /Indbetalingskort: \+71<000012345678901\+87654321<\nBeløb: 1\.234,50 kr\.\nBetalingsdato: 2026-12-09/);
});

test("regninger: overblik over forfaldne og kommende", () => {
  const list = [{ kreditor: "A", beloeb: 100, forfald: "2026-12-01", status: "ubetalt" }, { kreditor: "B", beloeb: 50, forfald: "2026-12-10", status: "ubetalt" },
    { kreditor: "C", beloeb: 70, forfald: "2027-02-01", status: "ubetalt" }, { kreditor: "D", beloeb: 999, forfald: "2026-12-01", status: "betalt" }];
  const s = billSummary(list, NOW);
  assert.deepEqual([s.late.length, s.soon.length, s.open.length, s.total], [1, 1, 3, 220]);
  assert.equal(s.open[0].kreditor, "A");
  assert.ok(looksLikeBill({ subject: "Din faktura fra TDC" }) && !looksLikeBill({ subject: "Middag på lørdag?" }));
});

test("agent-firma: katalog med en post til hver del af virksomheden", () => {
  assert.ok(DEPARTMENTS.length >= 20);
  for (const k of ["direktor", "salg", "marketing", "kundeservice", "bogholder", "drift", "hr", "jura", "it", "data", "sekretaer"]) assert.ok(BY_KEY[k], k);
  const g = groupAgents([{ id: 1, department: "salg" }, { id: 2, department: "direktor" }, { id: 3, group: "Egne" }]);
  assert.deepEqual(g.map((x) => x.group), ["Ledelse", "Salg & marketing", "Egne"]);
  assert.match(lastLine({ proactive: true }), /vågner selv/);
  assert.match(lastLine({ last: { status: "waiting_approval", goal: "Send rykker" } }), /^Venter på dig: Send rykker/);
  const order = suggestHires([{ key: "hr" }, { key: "bogholder" }, { key: "direktor" }], [{ dept: "bogholder" }]);
  assert.equal(order[0].key, "bogholder");
});

test("agent-firma: samme signaler som serveren, også uden forbindelse", () => {
  const s = {
    business: {
      customers: [{ id: "c1", navn: "Byg ApS", email: "b@x.dk" }, { id: "c2", navn: "Lone" }],
      employees: [{ id: "e1", navn: "Mia" }],
      invoices: [{ nr: 1001, kunde: "c1", dato: "2026-11-01", status: "sendt", linjer: [{ antal: 10, pris: 400 }] },
        { nr: 1003, kunde: "c2", dato: "2026-11-30", status: "kladde", linjer: [{ antal: 1, pris: 100 }] }],
      jobs: [{ id: "j1", kunde: "c1", dato: "2026-12-08", status: "planlagt", medarbejder: "" }, { id: "j3", kunde: "c2", status: "udført" }],
    },
    tasks: [{ id: "t1", title: "Ring", due: "2026-12-06T10:00:00Z", done: false }],
    bills: [{ id: "b1", kreditor: "Ørsted", beloeb: 1234.5, forfald: "2026-12-09", status: "ubetalt" }],
  };
  const kinds = localSignals(s, NOW).map((x) => x.kind);
  for (const k of ["invoice_overdue", "invoice_draft_old", "jobs_unassigned", "jobs_uninvoiced", "tasks_overdue", "bill_due", "customer_missing_email", "employee_missing_wage"]) assert.ok(kinds.includes(k), k);
  assert.match(localSignals(s, NOW)[0].title, /5\.000 kr\./);
  assert.deepEqual(localSignals({}, NOW), []);
  assert.ok(COLLECTIONS.bills, "regninger synkroniseres, så server-agenterne kan se dem");
});

test("chat: alle funktioner kan bruges fra chatten", () => {
  for (const k of Object.keys(MORE_ACTIONS)) assert.ok(ACTIONS[k], k);
  for (const p of ["company", "bills", "firma", "code", "shortcuts"]) assert.ok(PAGES[p], p);
  assert.equal(isAuto({ tool: "bill_list" }), true);
  assert.equal(isAuto({ tool: "sms_send" }), false);
  assert.equal(isAuto({ tool: "approval_decide" }), false);
  assert.equal(describe({ tool: "company_hire", poster: ["bogholder", "salg"] }), "Bogholder, Salgschef");
  assert.equal(describe({ tool: "approval_decide", id: 4, svar: "ja" }), "#4 → godkend");
  // værktøjsteksten følger samtalen
  assert.ok(controlHelpFor("betal min regning fra Ørsted").includes("bill_add"));
  assert.ok(controlHelpFor("ansæt en bogholder").includes("company_hire"));
  assert.ok(controlHelpFor("læs mine sms").includes("sms_read"));
  assert.ok(!controlHelpFor("hej").includes("sms_send"));
  assert.deepEqual(filterTasks([{ title: "a", done: false, due: "2026-12-01T10:00:00Z" }, { title: "b", done: true }, { title: "c", done: false }], "over tid", NOW).map((t) => t.title), ["a"]);
});

test("chat: opgaver, regninger og genveje udføres lokalt; private ting kun for ejeren", async () => {
  const saved = { tasks: state.tasks, bills: state.bills, shortcuts: state.settings.shortcuts };
  state.tasks = [{ id: "1", title: "Ring til revisor", done: false }];
  state.bills = [];
  const deps = { isConnected: () => false, isOwner: () => true, go: () => {}, confirm: () => true, api: {} };
  let r = await runControl({ tool: "task_done", title: "revisor" }, deps);
  assert.ok(r.ok && state.tasks[0].done);
  r = await runControl({ tool: "bill_add", tekst: "TDC\nAt betale 299,00 kr\nForfald 20.12.2026" }, deps);
  assert.ok(r.ok, r.text); assert.equal(state.bills[0].beloeb, 299); assert.equal(state.bills[0].forfald, "2026-12-20");
  r = await runControl({ tool: "bill_paid", kreditor: "tdc" }, deps);
  assert.ok(r.ok); assert.equal(state.bills[0].status, "betalt");
  r = await runControl({ tool: "shortcut_create", trigger: "Fokus nu", trin: ["åbn opgaver", "timer 25 min"] }, deps);
  assert.ok(r.ok, r.text);
  r = await runControl({ tool: "shortcut_create", trigger: "x", trin: ["skriv et digt"] }, deps);
  assert.ok(!r.ok && /Ikke lynkommandoer/.test(r.text));
  r = await runControl({ tool: "company_status" }, deps);
  assert.ok(r.ok && /serveren/.test(r.text));
  r = await runControl({ tool: "sms_send", to: "12345678", text: "hej" }, deps);
  assert.ok(!r.ok && /Log ind/.test(r.text));
  r = await runControl({ tool: "bill_list" }, { ...deps, isOwner: () => false });
  assert.ok(!r.ok && /ejeren/.test(r.text));
  r = await runControl({ tool: "open_page", page: "bills" }, { ...deps, isOwner: () => false });
  assert.ok(!r.ok);
  Object.assign(state, { tasks: saved.tasks, bills: saved.bills }); state.settings.shortcuts = saved.shortcuts;
});

test("chat: agent-handlinger går til serveren", async () => {
  const calls = [];
  const api = {
    customAgents: { list: async () => [{ id: 7, name: "Bogholder", department: "bogholder", base_agent: "bookkeeping", role: "Bogholderi", reports_to: 1 }],
      update: async (id, body) => { calls.push(["update", id, body.autonomy]); return body; } },
    jobs: { create: async (goal, agent, run, cid) => { calls.push(["job", goal, agent, cid]); return { id: 99 }; } },
    post: async (path, body) => { calls.push(["post", path, body]); return path.endsWith("/hire") ? { count: 2, created: [{ name: "Bogholder" }, { name: "Salgschef" }] } : { ok: true }; },
    get: async () => [],
  };
  const deps = { isConnected: () => true, isOwner: () => true, go: () => {}, confirm: () => true, api };
  let r = await runControl({ tool: "company_hire", poster: ["bogholder", "salg"], autonomi: "assist" }, deps);
  assert.ok(r.ok && /2 agent/.test(r.text));
  assert.deepEqual(calls[0], ["post", "/api/company/hire", { keys: ["bogholder", "salg"], autonomy: "assist" }]);
  r = await runControl({ tool: "company_hire", poster: ["skurk"] }, deps);
  assert.ok(!r.ok);
  r = await runControl({ tool: "agent_task", agent: "bogholder", opgave: "Send rykkere" }, deps);
  assert.ok(r.ok); assert.deepEqual(calls.find((c) => c[0] === "job"), ["job", "Send rykkere", "bookkeeping", 7]);
  r = await runControl({ tool: "agent_autonomy", agent: "Bogholder", niveau: "auto" }, deps);
  assert.ok(r.ok); assert.deepEqual(calls.find((c) => c[0] === "update"), ["update", 7, "auto"]);
  r = await runControl({ tool: "approval_decide", id: 3, svar: "nej" }, deps);
  assert.ok(r.ok && /afvist/.test(r.text)); assert.ok(calls.some((c) => c[1] === "/api/approvals/3/reject"));
});

test("Agent-HQ: graf over 14 dage og trin i klart sprog", async () => {
  const { sparkBars, stepText } = await import("../company.js");
  const h = Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, jobs: i % 4, done: i % 2 }));
  const svg = sparkBars(h);
  assert.equal((svg.match(/class="sb-all"/g) || []).length, 14);
  assert.match(svg, /2026-12-04: 3 opgaver, 1 færdige/);
  assert.equal(sparkBars([]), "");
  assert.equal(stepText({ tool: "team_ask", args: { spørgsmål: [{ agent: "bogholder" }, { agent: "salg" }] }, ok: true }), "Spurgte kolleger: bogholder, salg");
  assert.equal(stepText({ tool: "mail_send", ok: true, approval: 4 }), "Sendte mail – venter på dit ja");
  assert.equal(stepText({ kind: "plan", plan: ["A", "B"] }), "Plan: A → B");
});

test("Agent-HQ: næste tjek-ind, statussætning og forslag", async () => {
  const { nextRun, upcoming, statusLine, suggestions } = await import("../company.js");
  const from = new Date(2026, 11, 7, 6, 50);             // mandag 06:50 lokal tid
  assert.equal(nextRun("0 7 * * 1-5", from).toString(), new Date(2026, 11, 7, 7, 0).toString());
  assert.equal(nextRun("0 7,13,18 * * *", new Date(2026, 11, 7, 7, 30)).getHours(), 13);
  assert.equal(nextRun("0 9 * * 1-5", new Date(2026, 11, 5, 10, 0)).getDay(), 1);    // lørdag → mandag
  assert.equal(nextRun("0 8 25 * *", from).getDate(), 25);
  assert.equal(nextRun("forkert"), null);
  const up = upcoming([{ name: "A", heartbeat: "0 9 * * *" }, { name: "B", heartbeat: "30 6 * * *" }, { name: "C", heartbeat: "" }], from);
  assert.deepEqual(up.map((x) => x.a.name), ["A", "B"]);
  assert.equal(statusLine({ kpi: { waiting: 2, busy: 1 }, history: [{ done: 3 }] }, 8),
    "Godmorgen. 2 ting venter på dit ja, 1 agent arbejder lige nu og 3 opgaver er klaret i dag.");
  assert.equal(statusLine({ kpi: {}, history: [], signals: [] }, 20), "Godaften. Alt er roligt.");
  assert.ok(suggestions({ signals: [{ kind: "invoice_overdue" }] }).includes("Følg op på ubetalte fakturaer"));
});
