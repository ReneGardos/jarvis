// Sidemenuen bygges ud fra menuens egne knapper.
import { test } from "node:test";
import assert from "node:assert/strict";
import { railGrupper } from "../shell.js";
import { saml } from "../samling.js";

const it = (tool, navn = tool) => ({ tool, navn, tip: "tip " + tool, ikon: "cube" });

test("sidemenu: én linje pr. familie, resten foldet ud under, og adgang respekteres", () => {
  const cats = saml([{ cat: "Dig", items: ["dag", "tasks", "bills"].map((t) => it(t)) }, { cat: "Indstillinger", items: ["more", "account", "users"].map((t) => it(t)) }], { custom: [{ id: "c_1", label: "Min" }] });
  let g = railGrupper(cats);
  assert.deepEqual(g.map((x) => x.title), ["Dig", "Jarvis"]);
  assert.deepEqual([g[0].items[0].id, g[0].items[0].label, g[0].items[0].under.map((u) => u.id)], ["dag", "Din dag", ["tasks", "bills"]]);
  assert.deepEqual(g[1].items.map((x) => x.id), ["users"], "Indstillinger og Konto står fast nederst, så kun resten vises");
  g = railGrupper(cats, (t) => t === "tasks");
  assert.deepEqual([g.length, g[0].items[0].id, g[0].items[0].under.length], [1, "tasks", 0]);
});
