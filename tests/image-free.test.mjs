import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import handler, { sizeFor, readImage, MODELS } from "../api/image-free.js";
import { _resetBuckets } from "../api/_guard.js";

const ORIGIN = "https://renegardos.github.io";
let calls = [];
const post = (body, { origin = ORIGIN, ip = "9.9.9.9" } = {}) =>
  new Request("https://x/api/image-free", { method: "POST", headers: { "Content-Type": "application/json", origin, "x-forwarded-for": ip }, body: JSON.stringify(body) });

beforeEach(() => {
  _resetBuckets(); calls = [];
  process.env.CF_ACCOUNT_ID = "acc"; process.env.CF_AI_TOKEN = "tok";
  globalThis.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization }); return new Response(JSON.stringify({ result: { image: "/9j/4AAQ" } }), { headers: { "content-type": "application/json" } }); };
});

test("image-free: fremmede afvises; uden nøgler svares 501 not_configured", async () => {
  assert.equal((await handler(post({ prompt: "hus" }, { origin: "https://evil.example" }))).status, 403);
  delete process.env.CF_AI_TOKEN;
  const r = await handler(post({ prompt: "hus" }));
  assert.equal(r.status, 501); assert.equal((await r.json()).error, "not_configured"); assert.equal(calls.length, 0);
});

test("image-free: hurtig = FLUX schnell, kvalitet = Lucid Origin med størrelse", async () => {
  let j = await (await handler(post({ prompt: "a red barn", aspect: "16:9" }))).json();
  assert.match(calls[0].url, /accounts\/acc\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/); assert.equal(calls[0].auth, "Bearer tok");
  assert.equal(j.images[0], "data:image/jpeg;base64,/9j/4AAQ"); assert.equal(j.model, "flux-1-schnell");
  j = await (await handler(post({ prompt: "a red barn", aspect: "16:9", tier: "kvalitet", model: "@cf/evil" }))).json();
  assert.match(calls[1].url, /lucid-origin$/); assert.ok(calls[1].body.width > calls[1].body.height); assert.equal(j.model, "lucid-origin");
});

test("image-free: kvote brugt → 429, fejl → reserve-model, validering", async () => {
  globalThis.fetch = async () => new Response('{"errors":[{"message":"daily free allocation of 10,000 neurons exceeded"}]}', { status: 400 });
  assert.equal((await handler(post({ prompt: "hus" }))).status, 429);
  let n = 0;
  globalThis.fetch = async (url) => (++n === 1 ? new Response("oops", { status: 500 }) : new Response(JSON.stringify({ result: { image: "iVBORw0" } })));
  const j = await (await handler(post({ prompt: "hus", tier: "kvalitet" }, { ip: "1.1.1.1" }))).json();
  assert.equal(j.model, "flux-1-schnell"); assert.match(j.images[0], /^data:image\/png/);
  assert.equal((await handler(post({ prompt: "x" }, { ip: "2.2.2.2" }))).status, 400);
});

test("image-free: størrelser og rå billedsvar", async () => {
  assert.deepEqual(sizeFor("1:1"), { w: 1024, h: 1024 });
  const p = sizeFor("9:16"); assert.ok(p.h > p.w && p.w % 16 === 0);
  const raw = await readImage(new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "content-type": "image/png" } }));
  assert.equal(raw, "data:image/png;base64,iVBORw==");
  assert.equal(MODELS.hurtig[0].body({ prompt: "p", seed: 1 }).steps, 6);
});
