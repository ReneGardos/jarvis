import test from "node:test";
import assert from "node:assert/strict";
import { approvalText, fristTekst, hurtigFrist, plain, prioNavn } from "../opgaver.js";

const NU = new Date(2026, 11, 27, 18, 3);

test("godkendelser er sætninger, også de gamle med rå kode", () => {
  const raw = { tool: "board_post", args: { tekst: "Indbakke **gennemgået**", type: "note" }, summary: "board_post({'tekst': 'Indbakke **gennemgået**', 'type': 'note'})" };
  assert.equal(approvalText(raw), "Skriv på tavlen: Indbakke gennemgået");
  assert.equal(approvalText({ tool: "mail_send", summary: "Send tilbud til Hansen" }), "Send tilbud til Hansen");
  assert.equal(approvalText({ tool: "ny_ting", args: {}, summary: "" }), "Ny ting");
  assert.equal(plain("**Fed** `x`"), "Fed x");
});

test("frister", () => {
  assert.equal(fristTekst(hurtigFrist("idag", new Date(2026, 11, 27, 10, 0)), NU), "I dag kl. 17.00");
  assert.equal(fristTekst(hurtigFrist("idag", NU), NU), "I dag kl. 19.03");
  assert.equal(fristTekst(hurtigFrist("imorgen", NU), NU), "I morgen kl. 9.00");
  assert.match(fristTekst(hurtigFrist("uge", NU), NU), /3\. jan\.? 2027 kl\. 9\.00$/);
  assert.equal(hurtigFrist("", NU), null); assert.equal(fristTekst("x"), "");
  assert.equal(prioNavn(1), "Høj"); assert.equal(prioNavn(undefined), "Normal");
});
