import { test } from "node:test";
import assert from "node:assert/strict";
import { needsWeb, webQuery, wantsAnalysis, RUN_RULE, findRun, runMarkdown, resultPrompt, parseCSV } from "../smart.js";
import { reactBody, findArtifacts, artifactDoc, fileName } from "../artifacts.js";

test("needsWeb: aktuelle ting søges, tidløse gør ikke", () => {
  for (const t of ["Hvad koster en iPhone 17 Pro?", "Hvad er renten på et fastforrentet lån lige nu?", "hvem er statsminister",
    "Hvornår åbner Bauhaus i Viborg?", "hvad er de nyeste regler for carporte i 2026?", "Hvad er bitcoin kursen i dag", "Hvordan ser vejret ud i Aarhus i morgen?"])
    assert.ok(needsWeb(t), t);
  for (const t of ["hej", "Skriv et digt om efterår", "Forklar hvad en spær er", "Hvad betyder U-værdi?", "beregn arealet af 4 x 5 m", "Oversæt dette til engelsk: god morgen"])
    assert.ok(!needsWeb(t), t);
});

test("webQuery fjerner fyldord", () => {
  assert.equal(webQuery("Hvad er renten på et fastforrentet lån lige nu?"), "renten fastforrentet lån");
  assert.equal(webQuery("hvem er det?"), "hvem er det");
});

test("wantsAnalysis: tal, data og filer", () => {
  assert.ok(wantsAnalysis("Beregn ydelsen på et lån på 2.000.000 kr over 30 år med 4,5 % rente"));
  assert.ok(wantsAnalysis("Hvad er gennemsnittet?", [{ name: "salg.csv" }]));
  assert.ok(wantsAnalysis("", [{ name: "tal.xlsx" }]));
  assert.ok(!wantsAnalysis("Hvordan har du det?"));
  assert.ok(!wantsAnalysis("Beregn", []));
  assert.match(RUN_RULE, /js-kør/);
});

test("findRun / runMarkdown / resultPrompt", () => {
  const t = "Jeg regner det ud:\n\n```js-kør\nconsole.log(2+2)\n```\n";
  const r = findRun(t);
  assert.equal(r.code, "console.log(2+2)"); assert.equal(r.before, "Jeg regner det ud:");
  assert.equal(findRun("```js\nx\n```"), null);
  assert.match(runMarkdown("x", { out: "4" }), /^```analyse\nx\n```\n```resultat\n4\n```$/);
  assert.match(runMarkdown("x", { error: "ReferenceError: y", out: "" }), /FEJL: ReferenceError/);
  assert.match(resultPrompt({ out: "4" }, 1, 2), /kørsel 1[\s\S]*én rettet/);
  assert.match(resultPrompt({ out: "4" }, 2, 2), /ikke køre mere/);
});

test("parseCSV: komma, semikolon med danske tal, citationstegn", () => {
  assert.deepEqual(parseCSV("a,b\n1,x\n2.5,\"y, z\"\n"), [{ a: 1, b: "x" }, { a: 2.5, b: "y, z" }]);
  assert.deepEqual(parseCSV("﻿vare;beløb\nsøm;1.234,50\nskruer;12\n"), [{ vare: "søm", beløb: 1234.5 }, { vare: "skruer", beløb: 12 }]);
  assert.deepEqual(parseCSV("kun overskrift"), []);
});

test("React-artefakter: genkendes, imports væk, export default → __App", () => {
  const code = 'import React, { useState } from "react";\nimport "./x.css";\nexport default function Teller() {\n  const [n, setN] = useState(0);\n  return <button onClick={() => setN(n + 1)}>{n}</button>;\n}';
  const a = findArtifacts("```jsx Teller\n" + code + "\n```")[0];
  assert.equal(a.kind, "react"); assert.equal(a.title, "Teller");
  const b = reactBody(code);
  assert.doesNotMatch(b, /import/); assert.match(b, /__App = Teller;/); assert.match(b, /^var \{useState/);
  assert.match(reactBody("const App = () => <div/>;\nexport default App;"), /__App = App;/);
  assert.match(reactBody("export default () => <div/>"), /const __Default = \(\) =>[\s\S]*__App = __Default;/);
  assert.match(reactBody("export const X = 1;\nfunction App(){return <p/>}"), /^const X = 1;/m);
  const doc = artifactDoc(a);
  assert.match(doc, /react@18/); assert.match(doc, /babel/); assert.doesNotMatch(doc, /<\/script>[^<]*Teller[^<]*<\/script>/);
  assert.equal(fileName(a), "teller.jsx");
  assert.equal(findArtifacts("```jsx\nconst x = 1;\n```").length, 0);
});
