import { test } from "node:test";
import assert from "node:assert/strict";
import { fejlTekst, fejlArt, fejlTilfoej, fejlRapport, enhedNavn } from "../fejl.js";

test("fejl: én kort linje uanset hvordan fejlen kommer", () => {
  assert.equal(fejlTekst({ message: "x is not defined", filename: "https://a/b/cad-ui.js?v=3", lineno: 12 }), "x is not defined (cad-ui.js:12)");
  assert.equal(fejlTekst({ reason: new TypeError("Importing a module script failed.") }), "Importing a module script failed.");
  assert.equal(fejlTekst({ reason: "bare tekst" }), "bare tekst");
  assert.equal(fejlTekst({}), "Ukendt fejl");
  assert.equal(fejlTekst({ reason: { message: "a\n  b   c" } }), "a b c");
  assert.ok(fejlTekst({ message: "y".repeat(900) }).length <= 240);
});

test("fejl: støj glemmes, netværk gemmes stille, rigtige fejl vises", () => {
  assert.equal(fejlArt("ResizeObserver loop limit exceeded"), "stoej");
  assert.equal(fejlArt("Script error."), "stoej");
  assert.equal(fejlArt(""), "stoej");
  assert.equal(fejlArt("Load failed"), "stille");                       // Safari uden net
  assert.equal(fejlArt("NotAllowedError: mikrofon"), "stille");
  assert.equal(fejlArt("Importing a module script failed."), "vis");    // det, der får et tryk til "ikke at gøre noget" på iPad
  assert.equal(fejlArt("Failed to fetch dynamically imported module: https://x/cad-ui.js"), "vis");   // Chrome – selv om der står "Failed to fetch"
  assert.equal(fejlArt("undefined is not an object (evaluating 'a.b')"), "vis");
});

test("fejl: samme fejl tælles op, og listen holdes på 30", () => {
  let l = [];
  l = fejlTilfoej(l, { tid: "2026-12-24T10:00:00Z", side: "tegning", tekst: "A" });
  l = fejlTilfoej(l, { tid: "2026-12-24T10:00:05Z", side: "tegning", tekst: "A" });
  assert.equal(l.length, 1); assert.equal(l[0].antal, 2); assert.equal(l[0].tid, "2026-12-24T10:00:05Z");
  l = fejlTilfoej(l, { tid: "t", side: "chat", tekst: "A" }); assert.equal(l.length, 2);   // anden side = egen linje
  for (let i = 0; i < 40; i++) l = fejlTilfoej(l, { tid: "t", side: "s", tekst: "F" + i });
  assert.equal(l.length, 30); assert.equal(l.at(-1).tekst, "F39");
  assert.deepEqual(fejlTilfoej(null, { tekst: "x" }).length, 1);
});

test("fejl: rapporten har version, enhed og nyeste fejl øverst", () => {
  const r = fejlRapport([{ tid: "2026-12-24T10:00:00.000Z", side: "tegning", tekst: "A", antal: 1 }, { tid: "2026-12-24T11:30:00.000Z", side: "hologram", tekst: "B", antal: 3 }], { version: 374, enhed: "iPad Safari 17.5" });
  assert.deepEqual(r.split("\n"), ["Jarvis v374 · iPad Safari 17.5", "2026-12-24 11:30 · hologram · B (×3)", "2026-12-24 10:00 · tegning · A"]);
  assert.match(fejlRapport([], { version: 1 }), /Ingen fejl gemt/);
});

test("fejl: enheden genkendes – også en iPad, der melder sig som Mac", () => {
  assert.equal(enhedNavn("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", 5), "iPad Safari 17.5");
  assert.equal(enhedNavn("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", 0), "Mac Safari 17.5");
  assert.equal(enhedNavn("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", 5), "iPhone Safari 18.1");
  assert.match(enhedNavn("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"), /^Windows Chrome 131/);
});
