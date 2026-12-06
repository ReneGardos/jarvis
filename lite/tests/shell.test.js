// Sidemenuen bygges ud fra menuens egne knapper.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSheet } from "../shell.js";

function fakeSheet(spec) {
  const nodes = [];
  for (const [title, items] of spec) {
    nodes.push({ classList: { contains: (c) => c === "sheet-cat" }, textContent: title });
    const buttons = items.map(([id, label, hint, hidden]) => ({
      dataset: { tool: id }, hidden: !!hidden, classList: { contains: () => false },
      querySelector: (q) => (q === "small" ? { textContent: hint } : { outerHTML: `<svg data-i="${id}"></svg>` }),
      childNodes: [{ nodeType: 3, textContent: label }], textContent: label + hint,
    }));
    nodes.push({ classList: { contains: () => false }, querySelectorAll: () => buttons });
  }
  return { querySelectorAll: () => nodes };
}

test("sidemenu: grupper og punkter fra menu-arket, skjulte springes over", () => {
  const g = readSheet(fakeSheet([["Virksomhed", [["company", "Agent-HQ", "En agent til hver post"], ["bills", "Regninger", "Forfald"]]],
    ["Byggeri", [["tegning", "Tegning", "CAD", true]]], ["Tom", []]]));
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].items.map((i) => [i.id, i.label, i.hint]), [["company", "Agent-HQ", "En agent til hver post"], ["bills", "Regninger", "Forfald"]]);
  assert.match(g[0].items[0].icon, /svg/);
});
