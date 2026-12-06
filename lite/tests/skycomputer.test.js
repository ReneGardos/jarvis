import { test } from "node:test";
import assert from "node:assert/strict";
import { runControl, controlHelpFor, OWNER_TOOLS, describe } from "../chat-actions.js";
import { resultHtml } from "../skycomputer.js";

const R = { status: "godkend", tekst: "Jarvis vil trykke på »Bestil« på Pizza.dk. Må jeg?", live_url: "https://6080-x.e2b.app/vnc.html?a=1", view_url: "https://6080-x.e2b.app/vnc.html?view_only=1",
  billede: "data:image/jpeg;base64,AAAA", side: { url: "https://pizza.dk/kurv", titel: "Kurv" }, trin: [{ handling: "goto", beskrivelse: "åbner pizza.dk", resultat: "ok" }], tid_tilbage_min: 52 };

test("skycomputer: chatten starter en opgave og viser godkendelse, live-visning og skærmbillede", async () => {
  let sent;
  const api = { post: async (p, body, o) => { sent = [p, body, o]; return R; } };
  const r = await runControl({ tool: "cloud_pc", opgave: "Bestil en margherita til levering" }, { api, isConnected: () => true, isOwner: () => true });
  assert.ok(r.ok);
  assert.equal(sent[0], "/api/cloudpc/run");
  assert.equal(sent[1].opgave, "Bestil en margherita til levering");
  assert.ok(sent[2].timeoutMs > 200000);
  assert.match(r.text, /Venter på dit ja/);
  assert.match(r.html, /data-skypc="ja"/);
  assert.match(r.html, /Se skærmen live/);
  assert.match(r.html, /Tag over selv/);
  assert.match(r.html, /cmp-shot/);
});

test("skycomputer: kun ejeren, kræver login, godkend/stop sendes rigtigt", async () => {
  assert.ok(OWNER_TOOLS.has("cloud_pc"));
  const api = { post: async (p, body) => (p.endsWith("/stop") ? { tekst: "Skycomputeren er slukket." } : { ...R, status: "faerdig", tekst: "Bestilt", body }) };
  assert.equal((await runControl({ tool: "cloud_pc", opgave: "x" }, { api, isConnected: () => true, isOwner: () => false })).ok, false);
  assert.equal((await runControl({ tool: "cloud_pc", opgave: "x" }, { api, isConnected: () => false, isOwner: () => true })).ok, false);
  const g = await runControl({ tool: "cloud_pc", godkend: true }, { api, isConnected: () => true, isOwner: () => true });
  assert.match(g.text, /Færdig: Bestilt/);
  const s = await runControl({ tool: "cloud_pc", stop: true }, { api, isConnected: () => true, isOwner: () => true });
  assert.match(s.text, /slukket/);
  assert.equal(describe({ tool: "cloud_pc", godkend: false }), "afvist");
  assert.match(controlHelpFor("find billigste flybillet til Rom på nettet"), /cloud_pc/);
});

test("skycomputer: E2B-nøgle mangler giver vejledning", async () => {
  const api = { post: async () => { throw new Error("Skycomputeren kræver en E2B-nøgle: opret en gratis konto på e2b.dev"); } };
  const r = await runControl({ tool: "cloud_pc", opgave: "x" }, { api, isConnected: () => true, isOwner: () => true });
  assert.equal(r.ok, false); assert.match(r.text, /e2b\.dev/);
  assert.doesNotMatch(resultHtml({ status: "faerdig" }), /data-skypc="ja"/);
});
