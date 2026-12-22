import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../imagegen.js";
import { nearestAspect, requestImage, AI_TIERS } from "../imgedit-ui.js";

const JPG = new Uint8Array(4000).fill(7);
const imgRes = () => new Response(JPG, { status: 200, headers: { "content-type": "image/jpeg" } });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
globalThis.FileReader ??= class { readAsDataURL(b) { b.arrayBuffer().then((buf) => { this.result = `data:${b.type};base64,` + Buffer.from(buf).toString("base64"); this.onload(); }); } };

test("størrelser: 64-trin til Horde, formatet bevares", () => {
  assert.deepEqual(G.dims("1:1"), { w: 1024, h: 1024 });
  const d = G.dims("16:9", 1, 64, 1024); assert.equal(d.w % 64, 0); assert.equal(d.h % 64, 0); assert.ok(d.w > d.h && d.w <= 1024);
  const p = G.dims("9:16", 1, 16, 1536); assert.ok(p.h > p.w);
});

test("Pollinations-adresse: renset prompt, FLUX, uden logo, privat", () => {
  const u = G.pollinationsUrl("Et hus/i Aarhus? #1", { aspect: "16:9", s: 42 });
  assert.ok(u.startsWith(G.POLLINATIONS)); assert.doesNotMatch(u.slice(G.POLLINATIONS.length).split("?")[0], /[\/?#]/);
  assert.match(u, /model=flux/); assert.match(u, /nologo=true/); assert.match(u, /private=true/); assert.match(u, /seed=42/);
});

test("Horde-bestilling: fotomodeller, negativ prompt, anonym grænse og img2img", () => {
  const p = G.hordePayload("a photo of a dog", { aspect: "4:5" });
  assert.deepEqual(p.models, G.HORDE_PHOTO); assert.match(p.prompt, / ### .*cartoon/);
  assert.ok(p.params.width * p.params.height <= 1024 * 1024 * 1.05); assert.equal(p.nsfw, false); assert.equal(p.source_image, undefined);
  const e = G.hordePayload("orange sky", { source: "AAAA", strength: 2 });
  assert.equal(e.source_processing, "img2img"); assert.equal(e.source_image, "AAAA"); assert.equal(e.params.denoising_strength, 0.9);
});

test("Horde-status tolkes", () => {
  assert.deepEqual(G.hordeState({ done: false, wait_time: 90, queue_position: 3 }), { done: false, wait: 90, position: 3, processing: 0 });
  assert.equal(G.hordeState({ generations: [{ img: "https://r2/x.webp", model: "Juggernaut XL" }] }).url, "https://r2/x.webp");
  assert.match(G.hordeState({ faulted: true }).error, /kunne ikke/);
  assert.match(G.hordeState({ is_possible: false }).error, /Ingen ledige/);
  assert.match(G.hordeState({ generations: [{ censored: true }] }).error, /filtreret/);
});

test("makeImage: Pollinations først", async () => {
  const urls = [];
  const r = await G.makeImage("a red barn", { fetchImpl: async (u) => { urls.push(u); return imgRes(); } });
  assert.match(r.image, /^data:image\/jpeg;base64,/); assert.match(r.source, /Pollinations/); assert.equal(urls.length, 1);
});

test("makeImage: Pollinations kræver nøgle → AI Horde overtager", async () => {
  const calls = [];
  const f = async (u, init = {}) => {
    calls.push([u, init.method || "GET"]);
    if (u.startsWith(G.POLLINATIONS)) return new Response("", { status: 402 });
    if (u.endsWith("/generate/async")) { const b = JSON.parse(init.body); assert.equal(init.headers.apikey, G.HORDE_ANON); assert.ok(b.models.length); return json({ id: "abc" }); }
    if (u.includes("/generate/check/")) return json({ done: true });
    if (u.includes("/generate/status/")) return json({ done: true, generations: [{ img: "https://r2.example/abc.webp", model: "Juggernaut XL" }] });
    if (u === "https://r2.example/abc.webp") return imgRes();
    throw new Error("uventet " + u);
  };
  const st = [];
  const r = await G.makeImage("a dog", { fetchImpl: f, onStatus: (t) => st.push(t) }).catch((e) => e);
  assert.ok(!(r instanceof Error), String(r)); assert.match(r.source, /Juggernaut XL/); assert.match(r.tried[0], /nøgle/);
  assert.ok(st.some((t) => /AI Horde/.test(t)));
});

test("makeImage: redigering går altid til Horde med billedet; tydelig fejl når alt fejler", async () => {
  let body;
  const f = async (u, init = {}) => {
    if (u.endsWith("/generate/async")) { body = JSON.parse(init.body); return json({ message: "Too many requests" }, 429); }
    return new Response("", { status: 500 });
  };
  await assert.rejects(G.makeImage("orange sky", { image: "data:image/jpeg;base64,QUJD", fetchImpl: f }), /Ingen gratis billedtjeneste.*Too many/);
  assert.equal(body.source_image, "QUJD");
  await assert.rejects(G.makeImage("x"), /Beskriv/);
});

test("photoPrompt bruger chat-AI'en og falder tilbage til teksten", async () => {
  assert.equal(await G.photoPrompt("en hund", async () => "A photorealistic photo of a dog, 35mm"), "A photorealistic photo of a dog, 35mm");
  assert.equal(await G.photoPrompt("en hund", async () => { throw new Error("nede"); }), "en hund");
  assert.equal(await G.photoPrompt("en hund", null), "en hund");
});

test("Billeder-siden: gratis niveauer, nærmeste format og requestImage", async () => {
  assert.deepEqual(AI_TIERS.map((t) => t[0]), ["auto", "kvalitet"]);
  assert.equal(nearestAspect(1920, 1080), "16:9"); assert.equal(nearestAspect(1080, 1350), "4:5");
  let got;
  const j = await requestImage({ prompt: "hus", tier: "kvalitet", aspect: "3:2" }, { generate: async () => "A photo of a house", makeImage: async (p, o) => { got = { p, o }; return { image: "data:image/jpeg;base64,AA", source: "AI Horde · Juggernaut XL" }; } });
  assert.equal(got.p, "A photo of a house"); assert.equal(got.o.mode, "kvalitet"); assert.equal(got.o.aspect, "3:2");
  assert.equal(j.images[0], "data:image/jpeg;base64,AA"); assert.match(j.model, /Horde/);
});

test("chatten: image_make kører af sig selv, og hjælpeteksten kommer med ved billedønsker", async () => {
  const C = await import("../chat-actions.js");
  assert.equal(C.isAuto({ tool: "image_make" }), true);
  assert.match(C.controlHelpFor("lav et realistisk billede af en hund på stranden", []), /"tool":"image_make"/);
  assert.match(C.controlHelpFor("gør himlen orange (vedhæftet billede)", []), /image_make/);
  const r = await C.runControl({ tool: "image_make", prompt: "" }, { api: {} });
  assert.equal(r.ok, false);
  assert.match(C.resultHtml({ ok: true, text: "Færdigt", gal: "g1" }), /data-gal="g1"/);
});
