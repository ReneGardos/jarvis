import { test } from "node:test";
import assert from "node:assert/strict";
import { isEditRequest, splitForEdit, editPrompt, cleanEdited, changeSummary, editedName, docxFromText, bodyXml, crc32, zipStore } from "../docwrite.js";
import { readBytes, unzip } from "../docread.js";

test("genkender ønsker om at ÆNDRE dokumentet – ikke spørgsmål til det", () => {
  for (const t of ["Ret stavefejlene", "ret stavefejl og komma", "Skriv det om, så det er mere formelt", "Oversæt til engelsk", "Kan du forkorte den til én side?",
    "Gør teksten kortere", "Omskriv afsnit 3", "Korrekturlæs dokumentet", "Erstat Byg ApS med Tømrer Hansen", "Tilføj en klausul om dagbod", "Fjern alle navne",
    "Lav den om til et brev", "ok, ret de fejl", "Vil du redigere indledningen", "Ændr datoen til 1. marts", "Opdater priserne med 10 %"])
    assert.ok(isEditRequest(t), t);
  for (const t of ["Hvad står der på side 3?", "Hvad skal jeg ændre?", "Analysér dokumentet", "Hvor stor er dagboden?", "Opsummer kontrakten", "Er der fejl i den?",
    "Bør jeg rette noget?", "Hvordan skriver man en klausul om dagbod?", "", "Tak"])
    assert.ok(!isEditRequest(t), t);
});

test("lange dokumenter deles på afsnit, aldrig over grænsen", () => {
  const text = Array.from({ length: 30 }, (_, i) => `# Afsnit ${i + 1}\n\n${"Tekst om noget vigtigt. ".repeat(40)}`).join("\n\n");
  const parts = splitForEdit(text, 6000);
  assert.ok(parts.length >= 6);
  assert.ok(parts.every((p) => p.length <= 6000), Math.max(...parts.map((p) => p.length)));
  assert.equal(parts.join("\n\n"), text);                          // intet tabes
  assert.ok(parts.slice(1).every((p) => p.startsWith("# Afsnit")), "deler ved overskrifter");
  const giant = "ord ".repeat(5000);
  assert.ok(splitForEdit(giant, 6000).every((p) => p.length <= 6000));
  assert.deepEqual(splitForEdit("kort"), ["kort"]);
});

test("instruks og oprydning af AI-svaret", () => {
  const m = editPrompt("Ret stavefejl", { i: 1, text: "Hej verden" }, 3);
  assert.match(m[0].content, /del 2 af 3/);
  assert.match(m[0].content, /Opfind ikke nye fakta/);
  assert.match(m[1].content, /Instruks: Ret stavefejl[\s\S]*<<<DEL\nHej verden\nDEL>>>/);
  assert.equal(cleanEdited("```markdown\n# Titel\nTekst\n```"), "# Titel\nTekst");
  assert.equal(cleanEdited("Her er den rettede tekst:\n\nHej verden"), "Hej verden");
  assert.equal(cleanEdited("<<<DEL\nHej\nDEL>>>"), "Hej");
});

test("oversigt over ændringer og nyt filnavn", () => {
  const s = changeSummary("A er her.\n\nB er her.\n\nC er her.", "A er her.\n\nB er rettet.\n\nC er her.\n\nD er ny.");
  assert.deepEqual(s, { paragraphs: 4, unchanged: 2, changed: 2, removed: 1, wordsBefore: 9, wordsAfter: 12 });
  assert.equal(editedName("kontrakt.pdf"), "kontrakt (redigeret).docx");
  assert.equal(editedName("kontrakt (redigeret).docx"), "kontrakt (redigeret).docx");
  assert.equal(editedName("Tilbud v2.DOCX"), "Tilbud v2 (redigeret).docx");
});

test("Word-fil: gyldig zip (CRC), kan læses igen med samme opbygning", async () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const text = "# Tilbud\n\nKære **Hansen** & Co <test>\n\n## Priser\n\n| Post | Beløb |\n|---|---|\n| Tag | 85.000 kr. |\n\n- Stilladser\n- Oprydning\n\n1. Første\n2. Anden\n\n[Side 2]\n\nÆøå – slut.";
  const bytes = docxFromText(text, { title: "Tilbud" });
  const files = await unzip(bytes);
  for (const k of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/_rels/document.xml.rels", "docProps/core.xml"]) assert.ok(files.has(k), k);
  assert.match(files.get("word/document.xml"), /Hansen<\/w:t>/);
  assert.match(files.get("word/document.xml"), /&amp; Co &lt;test&gt;/);
  assert.match(files.get("docProps/core.xml"), /<dc:title>Tilbud<\/dc:title>/);
  const back = (await readBytes("t.docx", bytes)).text;
  assert.equal(back, "# Tilbud\n\nKære Hansen & Co <test>\n\n## Priser\n\n| Post | Beløb |\n| Tag | 85.000 kr. |\n\n- Stilladser\n\n- Oprydning\n\n1. Første\n\n2. Anden\n\n[Side 2]\n\nÆøå – slut.");
  assert.equal(bodyXml(""), "<w:p/>");
  assert.match(bodyXml("**fed** og *kursiv*"), /<w:b\/><\/w:rPr><w:t xml:space="preserve">fed<\/w:t>[\s\S]*<w:i\/>/);
});

test("zip uden komprimering kan pakkes ud af læseren", async () => {
  const z = zipStore({ "a.txt": "hej æøå", "b/c.xml": "<x/>" });
  const f = await unzip(z);
  assert.equal(f.get("a.txt"), "hej æøå"); assert.equal(f.get("b/c.xml"), "<x/>");
});
