import test from "node:test";
import assert from "node:assert/strict";
import { confirmText, watchCall } from "../phone.js";

test("opkald: dialogen viser nummer, første sætning, stemme og pris-advarsel", () => {
  const t = confirmText({ to: "+4533445566", first_sentence: "Hej, det er Renés AI-assistent, der ringer på vegne af René.", voice: "Renés stemme", from: "+4511223344", max_minutes: 10 }, "Bestil bord til 4 fredag kl. 19");
  assert.match(t, /^Ring til \+4533445566\?/);
  assert.match(t, /AI-assistent/); assert.match(t, /Renés stemme/); assert.match(t, /\+4511223344/); assert.match(t, /koster pr\. minut/);
});

test("opkald: følges til det er slut, og der meldes kun én gang", async () => {
  let n = 0; const seen = [];
  await new Promise((res) => watchCall("c1", (v) => { seen.push(v); res(); }, { every: 5, get: async () => ({ done: ++n >= 3, summary: "Bord bestilt" }) }));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(seen.length, 1); assert.equal(seen[0].summary, "Bord bestilt"); assert.equal(n, 3);
});
