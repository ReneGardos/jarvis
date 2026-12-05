import { test } from "node:test";
import assert from "node:assert/strict";
import { gatherSources, splitSuggestions } from "../research.js";
import { rewritePrompt } from "../pages-ui.js";
import { runControl } from "../chat-actions.js";

test("forslag efter svaret skilles fra og vises som knapper", () => {
  const r = splitSuggestions("Trappen får 16 trin.\n\nForslag: Hvad med en kvartsvingstrappe? | Lav en materialeliste | Tjek BR18-kravene");
  assert.equal(r.text, "Trappen får 16 trin.");
  assert.deepEqual(r.forslag, ["Hvad med en kvartsvingstrappe?", "Lav en materialeliste", "Tjek BR18-kravene"]);
  assert.deepEqual(splitSuggestions("Bare et svar").forslag, []);
  assert.equal(splitSuggestions("Svar\n**Forslag:** A1b | B2c").forslag.length, 2);
});

test("research: rigtig websøgning bruges når den findes (med kilder)", async () => {
  const out = await gatherSources("BR18 U-værdi", async () => ({ answer: "Ydervægge: 0,30 W/m²K", sources: [{ title: "BR18", url: "https://www.bygningsreglementet.dk/x", snippet: "krav" }, { title: "Rockwool", url: "https://rockwool.dk/y" }] }));
  assert.equal(out[0].text, "Ydervægge: 0,30 W/m²K");
  assert.equal(out[1].kilde, "bygningsreglementet.dk");
  assert.equal(out.length, 3);
});

test("dokument: omskriv kun det markerede", () => {
  const [sys, user] = rewritePrompt("Hele teksten her", "markeret del", "gør det kortere");
  assert.match(sys.content, /KUN det markerede/);
  assert.match(user.content, /Markeret tekst:\nmarkeret del/);
  assert.match(user.content, /Instruks: gør det kortere/);
});

test("chat kan selv søge på nettet", async () => {
  const deps = { go() {}, applyAction: () => "", isConnected: () => true, confirm: () => true,
    api: { search: async (q) => ({ answer: `Svar om ${q}`, sources: [{ title: "Kilde <1>", url: "https://a.dk" }] }) } };
  const r = await runControl({ tool: "web_search", q: "elpris i dag" }, deps);
  assert.ok(r.ok);
  assert.equal(r.text, "Svar om elpris i dag");
  assert.match(r.html, /Kilde &lt;1&gt;/);
  assert.equal((await runControl({ tool: "web_search", q: "x" }, { ...deps, isConnected: () => false })).ok, false);
});
