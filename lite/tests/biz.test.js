import { test } from "node:test";
import assert from "node:assert/strict";
import * as biz from "../biz-ops.js";
import { describe, parseControl, runControl } from "../chat-actions.js";
import { state } from "../core.js";

test("kunder: findes trods stavning og oprettes ikke to gange", () => {
  const b = biz.ensure({});
  assert.equal(biz.upsertCustomer(b, { navn: "Byg ApS", tlf: "12345678" }).created, true);
  assert.equal(biz.upsertCustomer(b, { navn: "byg aps", email: "info@byg.dk" }).created, false);
  assert.equal(b.customers.length, 1);
  assert.equal(b.customers[0].email, "info@byg.dk");
  assert.equal(biz.findByName(b.customers, "byg").navn, "Byg ApS");
  assert.throws(() => biz.upsertCustomer(b, { navn: " " }), /navn/);
});

test("faktura: moms, unikke numre, ny kunde oprettes og pris kræves", () => {
  const b = biz.ensure({ invoices: [{ id: "x", nr: 1005, linjer: [], status: "betalt" }] });
  const r = biz.addInvoice(b, { kunde: "Lone Jensen", linjer: [{ tekst: "Tømrerarbejde", antal: 12, pris: 450 }, { tekst: "Kørsel", antal: 1, pris: 300 }] });
  assert.equal(r.invoice.nr, 1006);
  assert.deepEqual(r.totals, { ex: 5700, moms: 1425, total: 7125 });
  assert.equal(r.createdCustomer, true);
  assert.throws(() => biz.addInvoice(b, { kunde: "Lone", linjer: [{ tekst: "x", antal: 1 }] }), /pris/);
  assert.throws(() => biz.addInvoice(b, { linjer: [{ tekst: "x", pris: 1 }] }), /kunde/);
  assert.equal(biz.setInvoiceStatus(b, 1006, "sendt").status, "sendt");
  assert.throws(() => biz.setInvoiceStatus(b, 1006, "slettet"));
  assert.match(biz.overview(b), /1 sendt og ubetalt \(7\.125 kr\. inkl\. moms\)/);
});

test("opgaver → faktura for udførte timer", () => {
  const b = biz.ensure({});
  biz.upsertCustomer(b, { navn: "Byg ApS" });
  biz.addJob(b, { kunde: "Byg ApS", timer: 3, beskrivelse: "Montering", dato: "2026-12-01" });
  biz.addJob(b, { kunde: "Byg ApS", timer: 2, beskrivelse: "Oprydning", dato: "2026-12-02" });
  biz.setJobStatus(b, "montering", "udført");
  const r = biz.invoiceFromJobs(b, "byg", 400);
  assert.equal(r.jobs, 1);
  assert.equal(r.totals.ex, 1200);
  assert.equal(b.jobs.find((j) => j.beskrivelse === "Montering").status, "faktureret");
  assert.throws(() => biz.invoiceFromJobs(b, "byg", 400), /Ingen udførte/);
});

test("chatten styrer Firma", async () => {
  state.business = biz.ensure({});
  const deps = { go() {}, applyAction: () => "", isConnected: () => false, confirm: () => true, api: {} };
  const acts = parseControl('```json\n{"tool":"invoice_create","kunde":"Hansen","linjer":[{"tekst":"Rengøring","antal":4,"pris":375}]}\n```');
  assert.match(describe(acts[0]), /Hansen: 1 linje\(r\), 1\.875 kr\. inkl\. moms/);
  const r = await runControl(acts[0], deps);
  assert.ok(r.ok);
  assert.match(r.text, /Faktura #1001 til Hansen: 1\.500 kr\. \+ moms = 1\.875 kr\./);
  assert.equal(state.business.customers[0].navn, "Hansen");
  const o = await runControl({ tool: "firma_overview", kunde: "hansen" }, deps);
  assert.match(o.text, /\*\*Hansen\*\*/);
});
