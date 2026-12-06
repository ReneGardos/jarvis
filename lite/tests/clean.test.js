import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../clean-ops.js";
import { upsertEmployee } from "../biz-ops.js";

const base = () => {
  const b = { customers: [], employees: [], jobs: [], invoices: [] };
  upsertEmployee(b, { navn: "Maja", timeloen: 160 }); upsertEmployee(b, { navn: "Ali", timeloen: 170 });
  return b;
};

test("datoer: ugedag og mandag", () => {
  assert.equal(C.weekday("2026-12-07"), 1);       // mandag
  assert.equal(C.weekday("2026-12-13"), 7);       // søndag
  assert.equal(C.monday("2026-12-10"), "2026-12-07");
  assert.equal(C.addDays("2026-12-31", 1), "2027-01-01");
});

test("faste aftaler: ugentlig, hver 14. dag og månedlig", () => {
  const b = base();
  const w = C.addAgreement(b, { kunde: "Byg ApS", frekvens: "hver uge", ugedag: "tirsdag", tid: "7.30", timer: "2,5", pris: 400, start: "2026-12-01" }).agreement;
  assert.deepEqual(C.occurrences(w, "2026-12-01", "2026-12-31"), ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]);
  assert.equal(w.tid, "07:30"); assert.equal(w.timer, 2.5);
  const t = C.addAgreement(b, { kunde: "Kontor Øst", frekvens: "hver 14. dag", ugedag: 3, timer: 3, pris: 9000, pris_type: "fast", start: "2026-12-02" }).agreement;
  assert.deepEqual(C.occurrences(t, "2026-12-10", "2027-01-10"), ["2026-12-16", "2026-12-30"]);
  const m = C.addAgreement(b, { kunde: "Butik", frekvens: "månedlig", ugedag: "fredag", timer: 4, pris: 450, start: "2026-12-01" }).agreement;
  assert.deepEqual(C.occurrences(m, "2026-12-01", "2027-02-28"), ["2026-12-04", "2027-01-01", "2027-02-05"]);
  assert.equal(C.visitValue(w), 1000);                         // 2,5 t × 400
  assert.equal(C.visitValue(t), Math.round(9000 / (26 / 12)));  // fast månedspris fordelt
  assert.throws(() => C.addAgreement(b, { kunde: "X", timer: 0 }), /timer/);
});

test("besøg genereres uden dubletter, ugeplan og auto-fordeling", () => {
  const b = base();
  C.addAgreement(b, { kunde: "A", ugedag: 1, tid: "08:00", timer: 5, pris: 400, start: "2026-12-07" });
  C.addAgreement(b, { kunde: "B", ugedag: 1, tid: "09:00", timer: 4, pris: 400, start: "2026-12-07" });
  C.addAgreement(b, { kunde: "C", ugedag: 1, tid: "14:00", timer: 2, pris: 400, start: "2026-12-07", medarbejder: "Maja" });
  assert.equal(C.generateJobs(b, "2026-12-07", "2026-12-13"), 3);
  assert.equal(C.generateJobs(b, "2026-12-07", "2026-12-13"), 0);
  let p = C.weekPlan(b, "2026-12-09");
  assert.equal(p.uden.length, 2); assert.match(p.advarsler.join(), /mangler en medarbejder/);
  assert.equal(C.autoAssign(b, "2026-12-09"), 2);
  p = C.weekPlan(b, "2026-12-09");
  assert.equal(p.uden.length, 0);
  const maja = p.people.find((x) => x.navn === "Maja"), ali = p.people.find((x) => x.navn === "Ali");
  assert.equal(maja.timer[0] + ali.timer[0], 11);
  assert.ok(maja.timer[0] <= 8 && ali.timer[0] <= 8);
  assert.equal(p.advarsler.length, 0);
});

test("overbooking og overlap opdages", () => {
  const b = base();
  C.addAgreement(b, { kunde: "A", ugedag: 2, tid: "08:00", timer: 5, pris: 400, start: "2026-12-07", medarbejder: "Ali" });
  C.addAgreement(b, { kunde: "B", ugedag: 2, tid: "12:00", timer: 4, pris: 400, start: "2026-12-07", medarbejder: "Ali" });
  C.generateJobs(b, "2026-12-07", "2026-12-13");
  const w = C.weekPlan(b, "2026-12-08").advarsler.join(" | ");
  assert.match(w, /Ali har 9 timer tirsdag/); assert.match(w, /overlapper/);
});

test("rute, tidsregistrering, løn, dækningsbidrag og månedsfaktura", () => {
  const b = base();
  b.customers.push({ id: "k1", navn: "Byg ApS", adresse: "Vestergade 1, 5000 Odense" });
  C.addAgreement(b, { kunde: "Byg ApS", ugedag: 1, tid: "08:00", timer: 2, pris: 400, start: "2026-12-07", medarbejder: "Maja", noter: "Nøgle i boks 1234" });
  C.addAgreement(b, { kunde: "Kontor Øst", adresse: "Østergade 2, 5000 Odense", ugedag: 1, tid: "11:00", timer: 3, pris: 6000, pris_type: "fast", start: "2026-12-07", medarbejder: "Maja" });
  C.generateJobs(b, "2026-12-01", "2026-12-31");
  const r = C.route(b, "2026-12-07", "Maja");
  assert.deepEqual(r.stops.map((s) => s.kunde), ["Byg ApS", "Kontor Øst"]);
  assert.match(r.maps, /^https:\/\/www\.google\.com\/maps\/dir\/Vestergade/);
  assert.equal(r.stops[0].noter, "Nøgle i boks 1234");
  const j = b.jobs.find((x) => x.dato === "2026-12-07" && x.tid === "08:00");
  C.clock(b, j.id, "start", 0); C.clock(b, j.id, "stop", 2.4 * 36e5);
  assert.equal(j.faktisk_timer, 2.5); assert.equal(j.status, "udført");
  assert.throws(() => C.clock(b, "nej", "stop"), /findes ikke/);
  b.jobs.filter((x) => x.dato.startsWith("2026-12") && x.dato <= "2026-12-21").forEach((x) => { if (x.status === "planlagt") x.status = "udført"; });
  const pay = C.payroll(b, "2026-12-01", "2026-12-31");
  const maja = pay.rows[0];
  assert.equal(maja.timer, 2.5 + 2 * 2 + 3 * 3);               // faktisk 2,5 + to planlagte à 2 + tre à 3
  assert.equal(maja.i_alt, Math.round(maja.timer * 160 * 1.125));
  assert.equal(maja.afvigelse_timer, 0.5);
  const db = C.customerProfit(b, "2026-12-01", "2026-12-31");
  const byg = db.rows.find((x) => x.kunde === "Byg ApS");
  assert.equal(byg.omsaetning, 3 * 800);
  assert.equal(byg.loen, Math.round((2.5 + 2 + 2) * 160 * 1.125));
  const inv = C.invoiceMonth(b, "2026-12");
  assert.equal(inv.length, 2);
  const fast = b.invoices.find((i) => i.linjer[0].tekst.startsWith("Fast rengøring"));
  assert.equal(fast.linjer.length, 1); assert.equal(fast.linjer[0].pris, 6000);
  const tim = b.invoices.find((i) => !i.linjer[0].tekst.startsWith("Fast"));
  assert.equal(tim.linjer.reduce((s, l) => s + l.antal * l.pris, 0), (2.5 + 2 + 2) * 400);
  assert.equal(b.jobs.filter((x) => x.status === "faktureret").length, 6);
  assert.equal(C.invoiceMonth(b, "2026-12").length, 0);         // intet faktureres to gange
});

import { runControl } from "../chat-actions.js";
import { state } from "../core.js";
test("chatten opretter en fast aftale og viser ugeplanen", async () => {
  state.business = { customers: [], employees: [{ id: "e1", navn: "Maja", timeloen: 160 }], jobs: [], invoices: [] };
  const r = await runControl({ tool: "agreement_create", kunde: "Byg ApS", frekvens: "ugentlig", ugedag: "mandag", tid: "08:00", timer: 2, pris: 400, medarbejder: "Maja" }, { isConnected: () => false });
  assert.ok(r.ok, r.text); assert.match(r.text, /besøg lagt ind/);
  assert.ok(state.business.jobs.length >= 4);
  const w = await runControl({ tool: "week_plan" }, { isConnected: () => false });
  assert.match(w.text, /Maja/);
});
