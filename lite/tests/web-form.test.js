import { test } from "node:test";
import assert from "node:assert/strict";
import { FORM_FILE, FORM_JS, connectForms, connectedTo, countForms } from "../web-form.js";
import { newProject } from "../web-core.js";
import { insertSection } from "../web-sections.js";
import { auditSite, tags } from "../web-edit.js";
import { slimProject, fullProject, COLLECTIONS, merge3 } from "../sync.js";
import { applyLayout, pinWebstudio } from "../menu-layout.js";

const URL1 = "https://jarvis-backend-gilt-seven.vercel.app/api/form/abcdefghijkmnpqrstuv";
test("kontaktformularer kobles til Jarvis – søgefelter, kurv og apps gør ikke", () => {
  new Function(FORM_JS);
  for (const k of ["premium", "landing", "firma"]) {
    const p = newProject("x", k); if (!countForms(p.files)) insertSection(p.files, "index.html", "kontakt");
    const n = countForms(p.files); assert.ok(n >= 1, k); assert.equal(connectForms(p.files, URL1), n); assert.equal(connectedTo(p.files), URL1);
    const page = Object.keys(p.files).find((f) => /\.html$/.test(f) && p.files[f].includes("data-jarvis-form")), h = p.files[page];
    assert.match(h, /<form[^>]*method="post"/); assert.match(h, /name="_hjemmeside"/); assert.doesNotMatch(h, /onsubmit=/); assert.ok(p.files[FORM_FILE]);
    assert.ok(h.indexOf("form.js") < (h.indexOf("script.js") < 0 ? 1e9 : h.indexOf("script.js")), k + ": form.js først");
    const form = h.slice(h.indexOf("<form"), h.indexOf("</form>")); for (const m of form.matchAll(/<(input|textarea|select)\b[^>]*>/g)) assert.match(m[0], /\sname="/);
    const once = { ...p.files }; connectForms(p.files, URL1); assert.deepEqual(p.files, once, "gentagelse ændrer intet");
    assert.ok(!auditSite(p.files).issues.some((x) => x.id === "form" && x.page === page)); assert.equal(tags(h).filter((t) => !t.self && !t.close).length, tags(h).filter((t) => t.close).length);
  }
  for (const k of ["pwa", "mobilapp", "shop", "spil"]) assert.equal(countForms(newProject("x", k).files), 0, k);
  assert.equal(countForms({ "a.html": '<form><input type="password"><textarea></textarea></form>' }), 0);
  for (const bad of ["javascript:alert(1)", "http://x.dk/api/form/abcdefghijkmnpqrstuv", 'https://x.dk/api/form/a"b']) assert.equal(connectForms(newProject("x", "premium").files, bad), 0);
});

test("projekter deles uden versioner, og billeder forsvinder aldrig", () => {
  const img = "data:image/webp;base64," + "A".repeat(30000), small = "data:image/png;base64,AA";
  const p = { id: "w1", name: "x", updatedAt: 1, files: { "index.html": "a", "img/a.webp": img, "img/s.png": small }, published: { "index.html": "a", "img/a.webp": img }, checkpoints: [{ id: "c" }], redo: [] };
  const s = slimProject(p); assert.deepEqual(s.mangler, ["img/a.webp"]); assert.ok(!s.checkpoints && !s.files["img/a.webp"] && s.files["img/s.png"]); assert.ok(JSON.stringify(s).length < 1000); assert.ok(p.files["img/a.webp"], "originalen er urørt");
  // en anden enhed retter teksten og sender den tilbage
  const other = fullProject(s, undefined); assert.deepEqual(other.mangler, ["img/a.webp"]); const back = slimProject({ ...other, updatedAt: 2, files: { ...other.files, "index.html": "b" }, checkpoints: [1] }); assert.deepEqual(back.mangler, ["img/a.webp"]);
  const st = { projects: [p] }, c = COLLECTIONS.projects, m = merge3(c.get(st), [back], {}, c.kind); c.set(st, m.items);
  assert.equal(st.projects[0].files["index.html"], "b"); assert.equal(st.projects[0].files["img/a.webp"], img); assert.equal(st.projects[0].published["img/a.webp"], img); assert.deepEqual(st.projects[0].checkpoints, [{ id: "c" }]); assert.ok(!st.projects[0].mangler);
  assert.deepEqual(slimProject({ id: 1, name: "gammelt" }), { id: 1, name: "gammelt" });
});

test("Webstudiet kommer øverst i en tilpasset menu – én gang", () => {
  const D = [{ cat: "Web og apps", items: [{ tool: "code", html: "" }, { tool: "apps", html: "" }] }, { cat: "Dig", items: [{ tool: "mail", html: "" }] }, { cat: "Skab", items: [{ tool: "bord", html: "" }] }];
  const lay = { hidden: ["code", "mail"], order: { Skab: ["code", "bord"], Dig: ["mail"] }, catOrder: ["Dig", "Skab"], custom: [] };
  assert.ok(pinWebstudio(lay)); const r = applyLayout(D, lay); assert.equal(r[0].cat, "Web og apps"); assert.equal(r[0].items[0].tool, "code"); assert.deepEqual(lay.hidden, ["mail"]);
  lay.hidden.push("code"); assert.ok(!pinWebstudio(lay), "bagefter bestemmer brugeren selv"); assert.ok(lay.hidden.includes("code"));
  const tom = { order: {}, hidden: [], catOrder: [], custom: [] }; pinWebstudio(tom); assert.equal(applyLayout(D, tom)[0].items[0].tool, "code");
});
