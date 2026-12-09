import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { POST, OPTIONS, TIERS, EDIT_TIERS, sizeFor, mimeOf, enhancePrompt } from "../api/image.js";
import { _resetBuckets } from "../api/_guard.js";

const ORIGIN = "https://renegardos.github.io";
const JPG = "/9j/4AAQSkZJRgABAQ";
let calls = [];
const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
function fake(gw) {
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body); calls.push({ url, body, auth: init.headers.Authorization });
    if (url.includes("groq")) return ok({ choices: [{ message: { content: "A photorealistic photo of a window cleaner in Aarhus, 35mm lens" } }] });
    return gw(url, body);
  };
}
const post = (body, { origin = ORIGIN, ip = "9.9.9.9", headers = {} } = {}) =>
  new Request("https://x/api/image", { method: "POST", headers: { "Content-Type": "application/json", origin, "x-forwarded-for": ip, ...headers }, body: JSON.stringify(body) });

beforeEach(() => {
  _resetBuckets(); calls = [];
  process.env.GROQ_KEY = "g"; process.env.AI_GATEWAY_API_KEY = "gw";
  fake(() => ok({ data: [{ b64_json: JSON.slice(0) }] }));
});

test("image: fremmede afsendere afvises og når aldrig gatewayen", async () => {
  const r = await POST(post({ prompt: "hus" }, { origin: "https://evil.example" }));
  assert.equal(r.status, 403); assert.equal(calls.length, 0);
  const pre = await OPTIONS(new Request("https://x/api/image", { method: "OPTIONS", headers: { origin: ORIGIN } }));
  assert.equal(pre.status, 204);
});

test("image: 'foto' forbedrer prompten og bruger den bedste fotomodel", async () => {
  fake(() => ok({ data: [{ b64_json: JPG }] }));
  const r = await POST(post({ prompt: "vinduespudser i Aarhus", aspect: "16:9" }));
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.model, TIERS.foto[0][0]);
  assert.match(j.images[0], /^data:image\/jpeg;base64,/); assert.match(j.prompt, /photorealistic/);
  const gw = calls.find((c) => c.url.includes("ai-gateway"));
  assert.ok(gw.url.endsWith("/images/generations")); assert.equal(gw.body.size, "1536x1024"); assert.equal(gw.body.quality, "medium");
  assert.equal(gw.auth, "Bearer gw"); assert.equal(gw.body.response_format, undefined);
});

test("image: klienten kan ikke vælge model; ukendt niveau → foto", async () => {
  fake(() => ok({ data: [{ b64_json: JPG }] }));
  await POST(post({ prompt: "hus", tier: "dyr/hemmelig", model: "evil/model", enhance: false }));
  const gw = calls.find((c) => c.url.includes("ai-gateway"));
  assert.equal(gw.body.model, TIERS.foto[0][0]); assert.equal(calls.filter((c) => c.url.includes("groq")).length, 0);
});

test("image: reserve-model når den første ikke findes, stop ved 401", async () => {
  let n = 0;
  fake((url, b) => (++n === 1 ? new Response('{"error":"model not found"}', { status: 404 }) : ok({ data: [{ b64_json: JPG }] })));
  const j = await (await POST(post({ prompt: "hus", enhance: false }))).json();
  assert.equal(j.model, TIERS.foto[1][0]);
  calls = []; fake(() => new Response("unauthorized", { status: 401 }));
  const r = await POST(post({ prompt: "hus", enhance: false }, { ip: "8.8.8.8" }));
  assert.equal(r.status, 502); assert.match((await r.json()).error, /afviste adgangen/);
  assert.equal(calls.filter((c) => c.url.includes("ai-gateway")).length, 1);
});

test("image: Nano Banana via chat og redigering med billede", async () => {
  fake(() => ok({ choices: [{ message: { content: "Her", images: [{ type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo" } }] } }] }));
  const j = await (await POST(post({ prompt: "gør himlen orange", tier: "nano", image: "data:image/jpeg;base64," + JPG }))).json();
  assert.equal(j.edited, true); assert.equal(j.model, EDIT_TIERS.nano[0][0]); assert.match(j.images[0], /^data:image\/png/);
  const gw = calls.find((c) => c.url.includes("ai-gateway"));
  assert.ok(gw.url.endsWith("/chat/completions")); assert.deepEqual(gw.body.modalities, ["text", "image"]);
  assert.equal(gw.body.messages[0].content[1].image_url.url.slice(0, 22), "data:image/jpeg;base64");
});

test("image: validering, kredit opbrugt og rate limiting", async () => {
  assert.equal((await POST(post({ prompt: "" }))).status, 400);
  assert.equal((await POST(post({ prompt: "x y", image: "data:text/html;base64,PHNjcmlwdD4=" }))).status, 400);
  fake(() => new Response('{"error":"insufficient credits"}', { status: 402 }));
  assert.equal((await POST(post({ prompt: "hus", enhance: false }, { ip: "7.7.7.7" }))).status, 402);
  fake(() => ok({ data: [{ b64_json: JPG }] }));
  let last; for (let i = 0; i < 16; i++) last = await POST(post({ prompt: "hus", enhance: false }, { ip: "6.6.6.6" }));
  assert.equal(last.status, 429);
});

test("image: størrelser og filtyper", async () => {
  assert.equal(sizeFor("openai/gpt-image-2", "9:16"), "1024x1536");
  assert.equal(sizeFor("openai/gpt-image-2", "1:1"), "1024x1024");
  assert.equal(sizeFor("bfl/flux-3.1-image", "16:9"), "1360x768");
  assert.equal(sizeFor("bfl/flux-3.1-image", "1:1", "bedst"), "1456x1456");
  assert.equal(mimeOf("iVBORw0"), "image/png"); assert.equal(mimeOf("UklGRiQ"), "image/webp"); assert.equal(mimeOf(JPG), "image/jpeg");
  delete process.env.GROQ_KEY; assert.equal(await enhancePrompt("hus"), "hus");
});
