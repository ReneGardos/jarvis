// Funktioner i chattens +-menu: alle typer er gyldige, beregnere findes, sider findes, og rettigheder overholdes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAT_FUNCTIONS, visibleFunctions } from "../functions.js";
import { TOOL_LABELS } from "../core.js";

const CALCS = ["uvaerdi", "trappe", "materialer", "dagslys", "ventilation", "co2", "adresse", "vejr", "rengtilbud", "rengtjek"];
const appSrc = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const views = (appSrc.match(/const RENDER = \{([\s\S]*?)\};/)?.[1] || "").match(/(?:^|[\s,{])([a-z]+):/g).map((x) => x.replace(/[\s,{:]/g, ""));

test("funktioner: unikke id'er, gyldige typer og tekst hvor det kræves", () => {
  const ids = CHAT_FUNCTIONS.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const f of CHAT_FUNCTIONS) {
    assert.ok(["calc", "view", "ask", "send", "attach", "research"].includes(f.kind), f.id);
    if (f.kind === "ask" || f.kind === "send") assert.ok(f.text && f.text.length > 3, f.id);
    if (f.kind === "ask") assert.match(f.text, /[\s:]$/, `${f.id}: skal slutte, så man kan skrive videre`);
    if (f.kind === "calc") assert.ok(CALCS.includes(f.id), `${f.id} har ingen beregner`);
    if (f.kind === "view") assert.ok(views.includes(f.id), `${f.id} findes ikke som side`);
    if (f.perm) assert.ok(TOOL_LABELS[f.perm], `${f.id}: ukendt rettighed ${f.perm}`);
  }
});

test("funktioner: dækker mere end byggeri", () => {
  const cats = new Set(CHAT_FUNCTIONS.map((f) => f.cat));
  for (const c of ["Mail og beskeder", "Planlægning", "Firma og økonomi", "Byggeri", "Web, apps og kode", "Agenter og Jarvis"]) assert.ok(cats.has(c), c);
  assert.ok(CHAT_FUNCTIONS.length >= 40);
});

test("funktioner: en bruger ser kun det, den har adgang til", () => {
  const owner = visibleFunctions(true, () => true);
  assert.equal(owner.length, CHAT_FUNCTIONS.length);
  const user = visibleFunctions(false, (k) => k === "rengtilbud");
  assert.ok(user.some((f) => f.id === "rengtilbud"));
  assert.ok(!user.some((f) => f.id === "mail_check" || f.id === "uvaerdi" || f.id === "invoice_new"));
  assert.ok(user.some((f) => f.id === "research"));   // altid tilladt
});
