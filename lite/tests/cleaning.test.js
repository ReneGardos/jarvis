import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../cleaning.js";

const base = () => C.ensure({ customers: [{ id: "c1", navn: "Byg ApS" }], employees: [{ id: "e1", navn: "Lone", timeloen: 180 }] });

test("fast aftale planlægger besøg idempotent og rigtige ugedage", () => {
  const b = base();
  C.upsertContract(b, { kunde: "Byg ApS", ydelse: "Kontorrengøring", frekvens: "ugentlig", ugedag: 3, timer: 2, medarbejder: "Lone", maanedspris: 4000, start: "2026-12-01" });
  const n = C.planVisits(b, "2026-12-01", "2026-12-31");
  assert.equal(n, 5); // onsdage: 2, 9, 16, 23, 30
  assert.ok(b.jobs.every((j) => new Date(j.dato + "T12:00:00Z").getUTCDay() === 3));
  assert.equal(C.planVisits(b, "2026-12-01", "2026-12-31"), 0);
  assert.equal(C.visitDates({ frekvens: "daglig", start: "2026-12-07" }, "2026-12-07", "2026-12-13").length, 5);
  assert.equal(C.visitDates({ frekvens: "14dage", ugedag: 1, start: "2026-12-07" }, "2026-12-07", "2027-01-04").length, 3);
  assert.throws(() => C.upsertContract(b, { kunde: "X" }), /månedspris/);
});

test("månedsfaktura for fast pris og for timeaftale (registrerede timer)", () => {
  const b = base();
  C.upsertContract(b, { kunde: "Byg ApS", frekvens: "ugentlig", ugedag: 1, maanedspris: 4000, start: "2026-11-01" });
  C.upsertContract(b, { kunde: "Kiosk", ydelse: "Vinduespolering", frekvens: "maanedlig", ugedag: 2, timer: 1.5, timepris: 400, start: "2026-11-01" });
  C.planVisits(b, "2026-11-01", "2026-11-30");
  const vj = b.jobs.find((j) => j.beskrivelse === "Vinduespolering");
  b.time.push({ id: "t", medarbejder: "e1", job: vj.id, start: Date.parse("2026-11-03T08:00:00Z"), slut: Date.parse("2026-11-03T10:00:00Z") });
  vj.status = "udført";
  const inv = C.invoiceContracts(b, "2026-11");
  assert.equal(inv.length, 2);
  const timeInv = inv.find((i) => i.linjer[0].pris === 400);
  assert.equal(timeInv.linjer[0].antal, 2);
  assert.equal(C.invoiceContracts(b, "2026-11").length, 0, "faktureres ikke to gange");
});

test("stempling, løn og overtid", () => {
  const b = base();
  b.jobs.push({ id: "j1", medarbejder: "e1", dato: "2026-12-07", status: "planlagt", kunde: "c1", timer: 2 });
  const t0 = Date.parse("2026-12-07T07:00:00Z");
  C.clockIn(b, "Lone", { now: t0 });
  assert.throws(() => C.clockIn(b, "Lone", { now: t0 }), /allerede/);
  const r = C.clockOut(b, "Lone", { now: t0 + 2.5 * 3600e3, pauseMin: 30 });
  assert.equal(r.timer, 2);
  assert.equal(b.jobs[0].status, "udført");
  for (let d = 8; d <= 11; d++) b.time.push({ id: "x" + d, medarbejder: "e1", start: Date.parse(`2026-12-${String(d).padStart(2, "0")}T06:00:00Z`), slut: Date.parse(`2026-12-${String(d).padStart(2, "0")}T16:00:00Z`) });
  const p = C.payroll(b, "2026-12-01", "2026-12-31")[0];
  assert.equal(p.timer, 42); assert.equal(p.overtid, 5);
  assert.equal(p.brutto, 37 * 180 + 5 * 270);
});

test("kvalitetskontrol giver score og rapport", () => {
  const b = base();
  const i = C.addInspection(b, { kunde: "Byg ApS", punkter: [{ tekst: "Gulve", ok: true }, { tekst: "Toiletter", ok: false, note: "Kalk" }, { tekst: "Køkken", ok: true }, { tekst: "Spejle", ok: true }] });
  assert.equal(i.score, 75);
  assert.deepEqual(C.qualityByCustomer(b)[0].afvigelser, ["Toiletter"]);
  const html = C.inspectionReportHTML(b, i);
  assert.ok(html.includes("75 %") && html.includes("Kalk") && html.includes("#D4AF37"));
});

test("rentabilitet finder kunder der taber penge", () => {
  const b = base();
  b.customers.push({ id: "c2", navn: "Dyr kunde" });
  b.invoices.push({ id: "i1", nr: 1001, kunde: "c1", dato: "2026-11-30", linjer: [{ tekst: "x", antal: 1, pris: 4000 }], status: "sendt" });
  b.invoices.push({ id: "i2", nr: 1002, kunde: "c2", dato: "2026-11-30", linjer: [{ tekst: "x", antal: 1, pris: 1000 }], status: "sendt" });
  b.jobs.push({ id: "a", kunde: "c1", medarbejder: "e1", dato: "2026-11-10", timer: 8, status: "udført" });
  b.jobs.push({ id: "b", kunde: "c2", medarbejder: "e1", dato: "2026-11-10", timer: 6, status: "udført" });
  const p = C.profitability(b, "2026-11-01", "2026-11-30");
  assert.equal(p[0].kunde, "Dyr kunde"); assert.equal(p[0].status, "taber");
  assert.equal(p[1].db, 4000 - 8 * 180 * 1.25); assert.equal(p[1].timepris, 500);
});
