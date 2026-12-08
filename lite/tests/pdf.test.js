import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPdf, invoicePdf, pdfString, toBase64 } from "../pdf.js";
import { runControl } from "../chat-actions.js";
import * as biz from "../biz-ops.js";
import { state } from "../core.js";

const ascii = (b) => Array.from(b, (c) => String.fromCharCode(c)).join("");

test("PDF-tekst: danske bogstaver, parenteser og ukendte tegn", () => {
  assert.equal(pdfString("Ål (test)"), "(\\305l \\(test\\))");
  assert.equal(pdfString("æøå"), "(\\346\\370\\345)");
  assert.equal(pdfString("– €"), "(\\226 \\200)");
  assert.equal(pdfString("😀"), "(?)");
});

test("PDF-struktur: gyldig header, xref peger på objekterne, slutter med EOF", () => {
  const s = ascii(buildPdf([{ t: "text", x: 50, y: 50, s: "Hej" }, { t: "line", x1: 0, y1: 0, x2: 10, y2: 10 }]));
  assert.ok(s.startsWith("%PDF-1.4"));
  assert.ok(s.trimEnd().endsWith("%%EOF"));
  const xref = +s.match(/startxref\n(\d+)/)[1];
  assert.equal(s.slice(xref, xref + 4), "xref");
  const offs = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => +m[1]);
  offs.forEach((o, i) => assert.equal(s.slice(o, o + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
});

test("faktura-PDF indeholder beløb og moms", () => {
  const s = ascii(invoicePdf({ nr: 1007, dato: "2026-12-05", linjer: [{ tekst: "Rengøring", antal: 4, pris: 375 }] }, { navn: "Hansen" }, { cvr: "12345678" }));
  assert.match(s, /FAKTURA/);
  assert.match(s, /Nr\. 1007/);
  assert.match(s, /1\.500,00 kr\./);
  assert.match(s, /375,00 kr\./);
  assert.match(s, /1\.875,00 kr\./);
  assert.match(s, /CVR 12345678/);
  assert.ok(toBase64(new Uint8Array([37, 80, 68, 70])) === "JVBERg==");
});

test("chat: send faktura som PDF – kræver mail, bekræftelse og markerer sendt", async () => {
  state.business = biz.ensure({});
  biz.addInvoice(state.business, { kunde: "Byg ApS", linjer: [{ tekst: "Tømrer", antal: 2, pris: 450 }] });
  const sent = [];
  const deps = { go() {}, applyAction: () => "", isConnected: () => true, confirm: () => true,
    api: { mail: { send: async (b) => sent.push(b) } } };
  const miss = await runControl({ tool: "invoice_send", nr: 1001 }, deps);
  assert.equal(miss.ok, false);
  assert.match(miss.text, /mangler Byg ApS e-mail/);
  assert.equal((await runControl({ tool: "invoice_send", nr: 1001, to: "a@byg.dk" }, { ...deps, confirm: () => false })).ok, false);
  const r = await runControl({ tool: "invoice_send", nr: 1001, to: "a@byg.dk" }, deps);
  assert.ok(r.ok);
  assert.equal(sent[0].attachments[0].filename, "faktura-1001.pdf");
  assert.ok(sent[0].attachments[0].content_b64.startsWith("JVBERi0xLjQ"));   // %PDF-1.4
  assert.equal(state.business.invoices[0].status, "sendt");
  assert.equal(state.business.customers[0].email, "a@byg.dk");               // huskes til næste gang
  await runControl({ tool: "company_set", navn: "Success Cleaning ApS", cvr: "12345678", frist: "14" }, deps);
  assert.deepEqual(state.settings.company, { navn: "Success Cleaning ApS", cvr: "12345678", frist: 14 });
});

test("tilbud med skjulte tal: linjeteksten og totalen er med, men ikke antal og stykpris", () => {
  const txt = (pdf) => Array.from(pdf, (c) => String.fromCharCode(c)).join("");
  const doc = { nr: 101, dato: "2026-12-07", linjer: [{ tekst: "Nyt tag", antal: 3, pris: 4321 }] };
  const vis = txt(invoicePdf(doc, { navn: "Hansen" }, {}, { kind: "tilbud" })), skjul = txt(invoicePdf({ ...doc, skjulTal: true }, { navn: "Hansen" }, {}, { kind: "tilbud" }));
  assert.match(vis, /Antal/); assert.match(vis, /4\.321/);
  assert.doesNotMatch(skjul, /Antal/); assert.doesNotMatch(skjul, /4\.321,00/); assert.match(skjul, /Nyt tag/); assert.match(skjul, /12\.963/);
});
