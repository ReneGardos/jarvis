import test from "node:test";
import assert from "node:assert/strict";
import { nearestAspect, requestImage, IMAGE_API, AI_TIERS } from "../imgedit-ui.js";

test("billedserverens adresse og niveauer", () => {
  assert.match(IMAGE_API, /\/api\/image$/);
  assert.deepEqual(AI_TIERS.map((t) => t[0]), ["hurtig", "foto", "bedst", "nano", "nano-pro"]);
});

test("nearestAspect finder nærmeste format", () => {
  assert.equal(nearestAspect(1920, 1080), "16:9"); assert.equal(nearestAspect(1080, 1350), "4:5");
  assert.equal(nearestAspect(1000, 1000), "1:1"); assert.equal(nearestAspect(1024, 1536), "2:3");
});

test("requestImage sender niveau og billede og giver forståelige fejl", async () => {
  let sent;
  const ok = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return new Response(JSON.stringify({ images: ["data:image/jpeg;base64,/9j/"], model: "openai/gpt-image-2" })); };
  const j = await requestImage({ prompt: "hus", tier: "nano", aspect: "16:9", image: "data:image/jpeg;base64,/9j/" }, ok);
  assert.equal(j.model, "openai/gpt-image-2"); assert.equal(sent.url, IMAGE_API);
  assert.deepEqual(sent.body, { prompt: "hus", tier: "nano", aspect: "16:9", enhance: true, image: "data:image/jpeg;base64,/9j/" });
  await assert.rejects(requestImage({ prompt: "hus" }, async () => new Response('{"error":"Kreditten er brugt op"}', { status: 402 })), /Kreditten/);
  await assert.rejects(requestImage({ prompt: "hus" }, async () => new Response("", { status: 429 })), /For mange/);
});
