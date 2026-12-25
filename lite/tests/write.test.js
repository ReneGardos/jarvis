import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWriteOps, blankDoc, describeDoc, dictate, docFileName, wantsWrite, writeIntent, writePrompt } from "../write.js";
import { cleanDesign, designCss, docHtml, normalizeDoc } from "../docs.js";

test("skriv … / lav en pdf / diktér åbner Skriv – andre ting gør ikke", () => {
  for (const t of ["Skriv en tekst om vores nye rengøringsservice", "Lav et pdf dokument til kunderne", "diktér", "Jarvis, kan du skrive et brev til udlejer", "åbn skriveren", "skriv et referat af mødet", "skriv en artikel om grill"]) assert.ok(wantsWrite(t), t);
  for (const t of ["design en folder", "lav en invitation til julefrokost", "skriv en besked til Mette", "hvad er klokken", "lav et tilbud til Hansen", "tegn en raket", "skriv til Peter at jeg kommer"]) assert.ok(!wantsWrite(t), t);
});

test("på Skriv-siden: pdf, fortryd, nyt, diktat, design – resten skrives", () => {
  const m = (t, o) => writeIntent(t, o).mode;
  for (const t of ["gem som pdf", "lav det til en pdf", "print", "udskriv det", "eksportér som pdf"]) assert.equal(m(t), "pdf", t);
  assert.equal(m("fortryd"), "undo"); assert.equal(m("nyt dokument"), "new"); assert.equal(m("stop"), "stop");
  assert.deepEqual(writeIntent("diktér: Kære Mette"), { mode: "dictate-on", rest: "Kære Mette" });
  assert.equal(m("stop diktat"), "dictate-off");
  assert.deepEqual(writeIntent("gør det elegant"), { mode: "design", tema: "elegant" });
  assert.equal(writeIntent("skift til moderne design").tema, "moderne");
  for (const t of ["Tilføj et afsnit om priser", "Gør indledningen kortere", "skriv det mere moderne og kortere i hele teksten om alt det her"]) assert.equal(m(t), "write", t);
  assert.deepEqual(writeIntent("vi ses på fredag", { dictating: true }), { mode: "dictate", rest: "vi ses på fredag" });
  assert.equal(m("gem som pdf", { dictating: true }), "pdf", "kommandoer virker også under diktat");
});

test("diktat skriver ordret og forstår små kommandoer", () => {
  let d = blankDoc(1);
  d = dictate(d, "kære Mette");
  d = dictate(d, "Tak for sidst.");
  assert.equal(d.sections.length, 1); assert.equal(d.sections[0].md, "Kære Mette Tak for sidst.");
  d = dictate(d, "ny overskrift: priser og vilkår");
  assert.equal(d.sections[1].title, "Priser og vilkår");
  d = dictate(d, "punkt gratis fragt"); d = dictate(d, "punkt 30 dages returret");
  assert.deepEqual(d.sections[2].items, ["Gratis fragt", "30 dages returret"]);
  d = dictate(d, "slet sidste sætning"); assert.deepEqual(d.sections[2].items, ["Gratis fragt"]);
  d = dictate(d, "nyt afsnit"); d = dictate(d, "Det var alt. Hilsen René.");
  d = dictate(d, "slet sidste sætning");
  assert.equal(d.sections.at(-1).md, "Det var alt.");
  const before = blankDoc(1); dictate(before, "hej"); assert.equal(before.sections.length, 0, "det gamle dokument er urørt (fortryd)");
});

test("AI'ens ændringer: tilføj, ret, fjern, indsæt efter, design – intet HTML slipper igennem", () => {
  let d = blankDoc(1);
  let r = applyWriteOps(d, { title: "Brev til udlejer", type: "juridisk_brev", design: { tema: "elegant" },
    add: [{ kind: "text", title: "Indledning", md: "Hej <script>alert(1)</script>" }, { kind: "list", title: "Fejl", items: ["Varmen", "Vinduet"] }, { kind: "bad" }] });
  d = r.doc;
  assert.equal(d.title, "Brev til udlejer"); assert.equal(d.type, "juridisk_brev"); assert.equal(d.design.tema, "elegant");
  assert.equal(d.sections.length, 2, "et tomt afsnit af ukendt type droppes"); assert.deepEqual(r.added, [0, 1]);
  assert.doesNotMatch(docHtml(d), /<script>alert/);
  r = applyWriteOps(d, { update: [{ nr: 1, md: "Kort indledning." }, { nr: 99, md: "x" }], add: [{ kind: "text", title: "Krav", md: "Ret det.", efter: 1 }] });
  assert.equal(r.doc.sections[0].md, "Kort indledning."); assert.equal(r.doc.sections[0].title, "Indledning");
  assert.equal(r.doc.sections[1].title, "Krav"); assert.deepEqual(r.added, [1]); assert.deepEqual(r.changed, [0]);
  r = applyWriteOps(r.doc, { remove: [1], update: [{ nr: 3, items: ["Varmen"] }] });
  assert.equal(r.doc.sections.length, d.sections.length); assert.deepEqual(r.changed, [1]);
  assert.equal(applyWriteOps(d, { type: "metode" }).doc.type, "juridisk_brev");
  assert.equal(applyWriteOps(d, null).doc.sections.length, d.sections.length);
});

test("prompten beskriver dokumentet med numre, så AI'en retter i stedet for at skrive forfra", () => {
  const d = applyWriteOps(blankDoc(1), { title: "Folder", add: [{ kind: "text", title: "Om os", md: "Vi gør rent." }] }).doc;
  assert.match(describeDoc(d), /1\. \[text\] "Om os" Vi gør rent\./);
  const [sys, user] = writePrompt(d, "tilføj priser");
  assert.match(sys.content, /Byg VIDERE/); assert.match(user.content, /tilføj priser/); assert.match(user.content, /Titel: Folder/);
  assert.equal(docFileName({ title: "Brev / udlejer?" }), "Brev  udlejer");
});

test("design: temaer, farve og forside i dokumentets HTML", () => {
  assert.equal(cleanDesign(null), null);
  assert.deepEqual(cleanDesign({ tema: "x", farve: "red" }), { tema: "klassisk", farve: "#1b1f24", forside: false });
  assert.match(designCss({ tema: "farverig", farve: "#ff0000", forside: true }), /background:linear-gradient\(160deg,#ff0000/);
  const d = normalizeDoc({ title: "T", design: { tema: "moderne", farve: "#123456" }, sections: [{ md: "x" }] });
  assert.match(docHtml(d), /h2\{color:#123456\}/);
  assert.doesNotMatch(docHtml(normalizeDoc({ title: "T", sections: [{ md: "x" }] })), /h2\{color:/);
});
