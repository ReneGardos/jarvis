import { test } from "node:test";
import assert from "node:assert/strict";
import { makeZip, zipNames, crc32 } from "../zip.js";
import { caseFiles, buildZip, br18Checks, caseFacts, applicationText } from "../case-folder.js";
import { houseFromDossier, addExtension } from "../ejendom.js";

const D = { adresse: { adresse: "Skovvej 4, 8800 Viborg", kommune: "Viborg" }, matrikel: { grundareal: 820, matrikelnr: "9h", ejerlav: "Viborg Bygrunde" },
  byggeret: { bebygpct: 30, rest_m2: 82 }, bygninger: [{ bolig_m2: 142, bebygget_m2: 150, opfoert: 1972, tag: "Tegl", ydervaeg: "Mursten" }],
  plan: { lokalplan: { nr: "123", navn: "Skovvej" } }, vurdering: [{ type: "mulighed", tekst: "Ledig byggeret ca. 82 m²." }], dokumenter: [{ titel: "LER", url: "https://ler.dk" }] };

test("zip: CRC og filnavne", () => {
  assert.equal(crc32(new TextEncoder().encode("hello")), 0x3610a686);
  const z = makeZip([{ name: "a/æble.txt", data: "hej" }, { name: "b.bin", data: new Uint8Array([1, 2, 3]) }]);
  assert.deepEqual(zipNames(z), ["a/æble.txt", "b.bin"]);
});

test("sagsmappe: tre formål, tegninger, CAD, lister og data", () => {
  const m = addExtension(houseFromDossier(D).model, { side: "S", width: 4000, depth: 3500 }).model;
  const f = caseFacts(D, m);
  assert.ok(f.tilbygning > 10 && f.bebygget_efter > f.bebygget_foer && f.pct_efter > f.pct_foer);
  assert.ok(br18Checks(f).some((c) => /Bebyggelsesprocent/.test(c.tekst)));
  assert.match(applicationText(f, m, D), /Tilbygning til enfamiliehus/);
  for (const purpose of ["projekt", "ansoegning", "tilbud"]) {
    const { files, base } = caseFiles({ d: D, m, purpose, company: { navn: "Testbyg ApS" }, extras: [{ name: "plan-1972.pdf", data: new Uint8Array([37, 80, 68, 70]) }] });
    const names = files.map((x) => x.name);
    assert.ok(names.some((n) => n.endsWith("rapport.html")), purpose);
    assert.ok(names.some((n) => n.includes("tegninger/02 Plantegning")) && names.some((n) => n.endsWith(".dxf")) && names.some((n) => n.endsWith(".csv")), purpose);
    assert.ok(names.some((n) => n.endsWith("arkiv/plan-1972.pdf")));
    assert.equal(names.some((n) => n.includes("Ansøgningstekst")), purpose === "ansoegning");
    assert.ok(base.startsWith("skovvej-4-8800-viborg"));
    const html = files.find((x) => x.name.endsWith("rapport.html")).data;
    assert.ok(html.includes("<svg") && html.includes("Skovvej 4") && html.includes("inkl. moms"));
    if (purpose === "tilbud") assert.ok(html.includes("Forbehold") && html.includes("Testbyg ApS"));
  }
  const z = buildZip({ d: D, m, purpose: "projekt" }); assert.ok(z.zip.length > 5000 && z.name.endsWith(".zip") && z.count > 8);
  assert.throws(() => caseFiles({ m: { walls: [] } }), /tegning/);
});

import { footArea } from "../case-folder.js";
test("bebygget areal: ydermål, L-hus pr. del", () => {
  const sq = { walls: [[0, 0, 10000, 0], [10000, 0, 10000, 8000], [10000, 8000, 0, 8000], [0, 8000, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 400, type: "ext" })) };
  assert.equal(footArea(sq), 87.4, "10,4 × 8,4");
  const L = { ...sq, roofParts: [{ x0: 0, y0: 0, x1: 10000, y1: 5000 }, { x0: 0, y0: 5000, x1: 4000, y1: 8000 }] };
  assert.ok(footArea(L) < 75);
});
