import test from "node:test";
import assert from "node:assert/strict";
import * as J from "../jura.js";
import { runLegal } from "../jura-run.js";
import { ACTIONS, controlHelpFor, describe, isAuto, runControl } from "../chat-actions.js";
import { DOC_TYPES, guessDocType } from "../docs.js";
import { state } from "../core.js";

const LOOKUP = {
  omraade: "Leje",
  laws: [{ navn: "Lejeloven", url: "https://www.retsinformation.dk/eli/lta/2024/927", paragraffer: [
    { nr: "§ 34", text: "Udlejeren kan kræve et depositum på højst 3 måneders leje." },
    { nr: "§ 187", text: "Istandsættelse ved fraflytning skal opgøres inden 2 uger." }] }],
  sources: [{ title: "Huslejenævn om depositum", url: "https://example.dk/a", snippet: "…" }, { title: "Farlig", url: "javascript:alert(1)", snippet: "x" }],
};

test("sourceList nummererer paragraffer og webkilder og smider usikre links væk", () => {
  const l = J.sourceList(LOOKUP);
  assert.equal(l.length, 4);
  assert.deepEqual(l.map((s) => s.title).slice(0, 2), ["Lejeloven § 34", "Lejeloven § 187"]);
  assert.equal(l[3].url, "");
  assert.match(J.sourcesText(l), /\[1\] Lejeloven § 34/);
  assert.match(J.sourcesText([]), /ikke verificerede/);
});

test("verifyRef godtager kun henvisninger, der står i kilderne", () => {
  const l = J.sourceList(LOOKUP);
  assert.equal(J.verifyRef("Lejeloven § 34", 1, l).ok, true);
  assert.equal(J.verifyRef("Lejeloven § 187", 0, l).ok, true);           // ingen kildenummer, men står i kilderne
  assert.equal(J.verifyRef("Lejeloven § 99", 1, l).ok, false);           // forkert § til kilden
  assert.equal(J.verifyRef("Straffeloven § 276", 0, l).ok, false);       // opfundet/ikke hentet
  assert.equal(J.verifyRef("Huslejenævnets praksis", 3, l).ok, true);    // webkilde
});

test("normalizeAnalysis renser AI'ens svar og markerer uverificerede regler", () => {
  const raw = { omraade: "Leje", kort: "Du har krav på dit depositum.", styrke: "stærk",
    regler: [{ ref: "Lejeloven § 34", forklaring: "maks 3 mdr", kilde: 1 }, { ref: "Lejeloven § 999", forklaring: "opfundet" }, { forklaring: "uden ref" }],
    frister: [{ hvad: "Udlejers opgørelse", dato: "2099-01-15", kilde: 2 }, { hvad: "Klage", dage: 30, fra: "opgørelsen" }, { hvad: "Dårlig dato", dato: "15/1" }],
    muligheder: [{ titel: "Skriv til udlejer", plus: "billigt", minus: "langsomt" }], breve: ["juridisk_brev", "virus"], advokat: { anbefales: "true", hvorfor: "stort beløb" } };
  const r = J.normalizeAnalysis(raw, J.sourceList(LOOKUP));
  assert.equal(r.regler.length, 2);
  assert.equal(r.regler[0].ok, true); assert.ok(r.regler[0].url.startsWith("https://www.retsinformation.dk"));
  assert.equal(r.regler[1].ok, false);
  assert.equal(r.frister[2].dato, "");
  assert.deepEqual(r.breve, ["juridisk_brev"]);
  assert.equal(r.advokat.anbefales, true);
  assert.equal(J.normalizeAnalysis(null).styrke, "uklar");
});

test("frister med dato bliver til opgaver – gamle frister springes over", () => {
  const t = J.deadlineTasks([{ hvad: "Klag", dato: "2099-02-01" }, { hvad: "For sent", dato: "2000-01-01" }, { hvad: "Uden dato", dage: 14 }], { now: new Date("2026-12-07") });
  assert.deepEqual(t, [{ title: "Frist: Klag", due: "2099-02-01T09:00" }]);
});

test("HTML-kortene escaper alt og viser frister og advokat-råd", () => {
  const r = J.normalizeAnalysis({ kort: "<img src=x onerror=alert(1)>", regler: [{ ref: "Lejeloven § 34", kilde: 1 }, { ref: "Opdigtet § 1" }],
    frister: [{ hvad: "Snart", dato: "2026-12-10" }], advokat: { anbefales: true, hvorfor: "børn" } }, J.sourceList(LOOKUP));
  const h = J.analysisHtml(r, { now: new Date("2026-12-07T10:00:00Z"), tasks: 1 });
  assert.doesNotMatch(h, /<img/); assert.match(h, /&lt;img/);
  assert.match(h, /ikke verificeret/); assert.match(h, /om 3 dage/); assert.match(h, /haster/); assert.match(h, /Advokatvagten/);
  assert.match(h, /ikke advokat/);
});

test("kontraktgennemgang sorterer alvorlige punkter først", () => {
  const r = J.normalizeContract({ risici: [{ vilkaar: "Lav", alvor: "lav" }, { vilkaar: "Høj", alvor: "høj", ref: "Lejeloven § 34", kilde: 1 }, { vilkaar: "Ukendt", alvor: "?" }] }, J.sourceList(LOOKUP));
  assert.deepEqual(r.risici.map((x) => x.vilkaar), ["Høj", "Ukendt", "Lav"]);
  assert.equal(r.risici[0].ok, true); assert.equal(r.risici[1].alvor, "middel");
  assert.match(J.contractHtml(r), /🔴/);
});

test("svindeltjek: ukendte værdier bliver 'uklar'", () => {
  assert.equal(J.normalizeScam({ risiko: "meget" }).risiko, "uklar");
  const h = J.scamHtml(J.normalizeScam({ risiko: "høj", tegn: ["Link til falsk MitID"] }), { navn: "X ApS", cvr: "12345678", url: "https://datacvr.virk.dk/x" });
  assert.match(h, /Høj risiko/); assert.match(h, /X ApS/);
});

test("prompterne har reglerne: kun hentede kilder, lovlige mål, dagens dato", () => {
  const m = J.analysisMessages({ situation: "Udlejer vil ikke betale depositum", list: J.sourceList(LOOKUP), now: new Date("2026-12-07") });
  assert.match(m[0].content, /Opfind ALDRIG/); assert.match(m[0].content, /lovlig/); assert.match(m[0].content, /2026-12-07/); assert.match(m[0].content, /Lejeloven § 34/);
  assert.match(J.contractMessages({ text: "x".repeat(20000) })[1].content.length < 9600 ? "ok" : "lang", /ok/);
});

test("juridiske brevtyper findes i dokumentmotoren", () => {
  for (const t of J.LEGAL_DOC_TYPES) assert.ok(DOC_TYPES[t], t);
  assert.equal(guessDocType("skriv en indsigelse mod inkasso"), "indsigelse");
  assert.equal(guessDocType("lav en klage til huslejenævnet"), "klage");
  assert.equal(guessDocType("lav en opskrift"), "opskrift");
});

test("chatten: jura-værktøjerne er kendte, kører automatisk og vises kun når det handler om jura", () => {
  for (const t of ["law_lookup", "case_analyze", "contract_review", "legal_letter", "case_list", "scam_check", "company_check"]) { assert.ok(ACTIONS[t], t); assert.ok(isAuto({ tool: t }), t); }
  assert.ok(controlHelpFor("min udlejer vil beholde mit depositum").includes("case_analyze"));
  assert.ok(controlHelpFor("er denne sms svindel?").includes("scam_check"));
  assert.ok(!controlHelpFor("hvad er klokken").includes("case_analyze"));
  assert.match(describe({ tool: "legal_letter", type: "klage", titel: "Depositum" }), /klage: Depositum/);
});

const fakeAi = (answers) => { const calls = []; const fn = async (messages, opts) => { calls.push({ messages, opts }); const a = answers[Math.min(calls.length - 1, answers.length - 1)]; return typeof a === "string" ? a : JSON.stringify(a); }; fn.calls = calls; return fn; };

test("case_analyze: slår op, gemmer sagen og lægger frister i Opgaver", async () => {
  state.cases = []; state.tasks = [];
  const created = [];
  const deps = { isConnected: () => true, api: { get: async (p) => { assert.match(p, /^\/api\/legal\/lookup\?q=/); return LOOKUP; } },
    applyAction: (a) => { created.push(a); state.tasks.push({ title: a.title, due: a.due }); return "ok"; },
    generate: fakeAi([{ omraade: "Leje", kort: "Du kan kræve pengene tilbage.", regler: [{ ref: "Lejeloven § 34", kilde: 1 }], frister: [{ hvad: "Send krav", dato: "2099-01-01" }] }]) };
  const r = await runLegal({ tool: "case_analyze", situation: "Jeg flyttede 1. november og udlejer vil ikke betale mit depositum på 30.000 kr tilbage." }, deps);
  assert.equal(r.ok, true);
  assert.equal(state.cases.length, 1); assert.equal(state.cases[0].omraade, "Leje");
  assert.deepEqual(created.map((x) => x.title), ["Frist: Send krav"]);
  assert.match(r.html, /retsinformation\.dk/);
  // samme frist igen giver ikke en dublet
  await runLegal({ tool: "case_analyze", situation: "Jeg flyttede 1. november og udlejer vil ikke betale mit depositum tilbage." }, deps);
  assert.equal(created.length, 1);
});

test("law_lookup uden login svarer stadig, men siger at intet er kontrolleret", async () => {
  const r = await runLegal({ tool: "law_lookup", q: "hvad siger loven om depositum" }, { isConnected: () => false, generate: fakeAi(["**Kort:** højst 3 måneders leje."]) });
  assert.equal(r.ok, true); assert.match(r.text, /Log ind/); assert.match(r.html, /højst 3 måneders leje/);
});

test("contract_review bruger den vedhæftede fil", async () => {
  const ai = fakeAi([{ type: "Lejekontrakt", kort: "Et par punkter.", risici: [{ vilkaar: "§ 11: lejer betaler al maling", alvor: "høj" }] }]);
  const r = await runLegal({ tool: "contract_review" }, { isConnected: () => false, generate: ai, files: () => [{ name: "kontrakt.pdf", text: "Lejekontrakt ".repeat(40) }] });
  assert.equal(r.ok, true); assert.match(r.text, /1 punkt/); assert.match(ai.calls[0].messages[1].content, /kontrakt\.pdf/);
  const none = await runLegal({ tool: "contract_review" }, { isConnected: () => false, generate: ai, files: () => [] });
  assert.equal(none.ok, false);
});

test("runControl sender jura-værktøjerne videre", async () => {
  state.cases = [];
  const r = await runControl({ tool: "case_list" }, { isConnected: () => false });
  assert.equal(r.ok, true); assert.match(r.text, /Ingen sager/);
});
