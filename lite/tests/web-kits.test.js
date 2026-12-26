import { test } from "node:test";
import assert from "node:assert/strict";
import { BRANCHES, KITS, art, baseContent, branchOf, buildSite, contentMessages, kitOrder, mergeContent } from "../web-kits.js";
import { KINDS, PLAY_TEMPLATES, startFor } from "../web-play.js";
import { TEMPLATES, kindOf, newProject, parsePlan, systemPrompt } from "../web-core.js";
import { auditSite, tags } from "../web-edit.js";
import { applyTheme, canTheme, contrast } from "../web-theme.js";
import { countForms } from "../web-form.js";
import { buildDoc } from "../web-preview.js";
import { ensureFx } from "../web-fx.js";

test("hvert udseende giver en gyldig, tilgængelig side med brugerens oplysninger", () => {
  const c = baseContent({ name: 'Bo & "Søn"', about: "Vi er <b>tømrere</b>", phone: "+45 12 34 56 78", mail: "bo@x.dk", place: "8800 Viborg" });
  for (const k of Object.keys(KITS)) {
    const f = buildSite(c, k); ensureFx(f); const h = f["index.html"], r = auditSite(f);
    assert.ok(r.score >= 97, `${k} ${r.score} ${JSON.stringify(r.issues)}`); assert.deepEqual(buildDoc(f).warnings, [], k);
    assert.equal(tags(h).filter((t) => !t.self && !t.close).length, tags(h).filter((t) => t.close).length, k); assert.match(h, /href="tel:\+4512345678"/); assert.match(h, /Bo &amp; "Søn"/); assert.doesNotMatch(h, /<b>tømrere/);
    assert.equal((h.match(/<h1\b/g) || []).length, 1); assert.equal(countForms(f), 1, k); assert.ok(canTheme(f)); assert.ok(applyTheme({ ...f }, { theme: "nat" }));
    for (const m of h.matchAll(/src="(img\/[^"]+)"/g)) assert.ok(f[m[1]], m[1]);
    const v = Object.fromEntries([...KITS[k].vars.matchAll(/--([\w-]+): (#\w+)/g)].map((m) => [m[1], m[2]]));
    for (const [a, b] of [["ink", "bg"], ["ink", "card"], ["ink", "soft"], ["muted", "bg"]]) assert.ok(contrast(v[a], v[b]) >= 4.5, `${k} ${a}/${b}`); assert.ok(contrast("#ffffff", v.brand) >= 4.5, k);
  }
  const p = buildSite(c, "farver", { forside: "data:image/webp;base64,AAAA" }); assert.ok(p["img/forside.webp"] && !p["img/forside.svg"]); assert.match(p["index.html"], /img\/forside\.webp/);
  for (const a of ["lys", "buer", "fliser", "blade", "bjerge", "raster", "plan", "former"]) { assert.equal(art(a, 3, ["#111", "#222", "#333", "#444"]), art(a, 3, ["#111", "#222", "#333", "#444"])); assert.doesNotMatch(art(a, 3, ["#111", "#222", "#333", "#444"]), /NaN|undefined/); }
});

test("branchen genkendes, og forslagene opfinder ikke noget om kunden", () => {
  for (const [t, id] of [["Success Cleaning", "rengoering"], ["Tømrer i Viborg", "haandvaerk"], ["pizza og burger", "mad"], ["frisør", "velvaere"], ["webshop med smykker", "butik"], ["fotograf", "kreativ"], ["noget helt andet", "andet"]]) assert.equal(branchOf(t).id, id, t);
  assert.equal(kitOrder("rengøring")[0], "farver"); assert.equal(kitOrder("x").length, Object.keys(KITS).length); assert.equal(new Set(kitOrder("tømrer")).size, Object.keys(KITS).length);
  for (const b of BRANCHES) { assert.equal(b.ydelser.length, 4); assert.equal(b.trin.length, 3); assert.equal(b.faq.length, 3); for (const x of [...b.ydelser, ...b.trin, ...b.faq]) assert.ok(x.t && x.b, b.id); assert.doesNotMatch(JSON.stringify([b.loefte, b.under, b.ydelser, b.trin, b.faq]), /\d+ års|garanti for|certificer|\d+ kr/); }
});

test("AI'ens tekster flettes kun ind, når de passer i formen", () => {
  const c = baseContent({ name: "X", about: "rengøring" });
  assert.match(contentMessages(c, "a")[0].content, /Opfind aldrig/); assert.equal(mergeContent(c, "ikke json"), null);
  const four = Array.from({ length: 4 }, (_, i) => ({ t: "Y" + i, b: "z" })), m = mergeContent(c, "```json\n" + JSON.stringify({ loefte: "<script>x</script>Nyt", ydelser: four, trin: [{ t: "a" }], foto: ["a", 3, "c"], under: 5 }) + "\n```");
  assert.equal(m.loefte, "xNyt"); assert.deepEqual(m.ydelser, four); assert.equal(m.trin, c.trin); assert.equal(m.foto, c.foto); assert.equal(m.under, c.under);
});

test("spil og programmer: udgangspunkt, type og vejledning", () => {
  assert.deepEqual(Object.keys(KINDS), ["side", "app", "spil", "program"]);
  for (const [k, i, t] of [["spil", "et bilspil i 3D", "loeb3d"], ["spil", "slå sten ned med en bold", "murbryder"], ["program", "et program til tilbud", "tilbud"], ["program", "tavle til opgaver", "tavle"], ["app", "vaner", "mobilapp"], ["side", "x", "tom"]]) { assert.equal(startFor(k, i), t); assert.ok(TEMPLATES[t]); }
  for (const [k, t] of Object.entries(PLAY_TEMPLATES)) { const p = newProject("x", k); assert.equal(p.type, t.kind); assert.equal(kindOf(k), t.kind); assert.ok(auditSite(p.files).score >= 85, k + JSON.stringify(auditSite(p.files))); }
  assert.match(systemPrompt(newProject("x", "loeb3d")), /engine\.js/); assert.doesNotMatch(systemPrompt(newProject("x", "premium")), /engine\.js/);
  assert.equal(parsePlan('{"files":[{"path":"engine.js","action":"edit"}]}', newProject("x", "loeb3d").files).files.length, 0, "motoren kan ikke overskrives");
  assert.match(buildDoc({ "index.html": '<img src="a.svg">', "a.svg": "<svg>'</svg>" }).html, /src="data:image\/svg\+xml/);
});
