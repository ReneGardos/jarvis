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

test("rækkefølge: Nano Banana (hvis forbundet) → Cloudflare → AI Horde → Pollinations", () => {
  assert.deepEqual(G.plan({}), ["cloudflare", "horde", "pollinations"]);
  assert.deepEqual(G.plan({ puter: true }), ["puter", "cloudflare", "horde", "pollinations"]);
  assert.deepEqual(G.plan({ mode: "hurtig" }), ["cloudflare", "pollinations", "horde"]);
  assert.deepEqual(G.plan({ edit: true }), ["horde"]);
  assert.deepEqual(G.plan({ edit: true, puter: true }), ["puter", "horde"]);
});

test("makeImage: Cloudflare via Jarvis-serveren først", async () => {
  const urls = [];
  const r = await G.makeImage("a red barn", { usePuter: false, aspect: "16:9", fetchImpl: async (u, init = {}) => {
    urls.push(u); const b = JSON.parse(init.body); assert.equal(b.aspect, "16:9"); assert.equal(b.tier, "hurtig");
    return json({ images: ["data:image/jpeg;base64,/9j/AA"], model: "flux-1-schnell" });
  } });
  assert.equal(urls[0], G.FREE_API); assert.match(r.source, /FLUX.*Cloudflare/); assert.equal(r.image, "data:image/jpeg;base64,/9j/AA");
});

test("makeImage: Cloudflare ikke sat op → AI Horde, og Pollinations som sidste udvej", async () => {
  const calls = [];
  const f = async (u, init = {}) => {
    calls.push(u);
    if (u === G.FREE_API) return json({ error: "not_configured" }, 501);
    if (u.endsWith("/generate/async")) { const b = JSON.parse(init.body); assert.equal(init.headers.apikey, G.HORDE_ANON); assert.ok(b.models.length); return json({ id: "abc" }); }
    if (u.includes("/generate/check/")) return json({ done: true });
    if (u.includes("/generate/status/")) return json({ done: true, generations: [{ img: "https://r2.example/abc.webp", model: "Juggernaut XL" }] });
    if (u === "https://r2.example/abc.webp") return imgRes();
    throw new Error("uventet " + u);
  };
  const st = [];
  const r = await G.makeImage("a dog", { usePuter: false, fetchImpl: f, onStatus: (t) => st.push(t) });
  assert.match(r.source, /Juggernaut XL/); assert.deepEqual(r.tried, []);       // "ikke sat op" er ikke en fejl
  // Horde fejler → Pollinations
  const g = async (u, init = {}) => (u === G.FREE_API ? json({ error: "not_configured" }, 501) : u.startsWith(G.POLLINATIONS) ? imgRes() : json({ message: "busy" }, 503));
  const r2 = await G.makeImage("a cat", { usePuter: false, fetchImpl: g });
  assert.match(r2.source, /Pollinations/); assert.match(r2.tried[0], /AI Horde/);
});

test("makeImage: Nano Banana via Puter – laver og redigerer, kvote brugt → næste", async () => {
  let opts;
  const puter = { ai: { txt2img: async (p, o) => { opts = o; return { src: "data:image/png;base64,iVBORw0KGgo" }; } } };
  const r = await G.makeImage("a house", { puter, fetchImpl: async () => { throw new Error("må ikke kaldes"); } });
  assert.match(r.source, /Nano Banana/); assert.equal(opts.model, G.PUTER_MODELS.auto); assert.equal(r.image, "data:image/png;base64,iVBORw0KGgo");
  await G.makeImage("make the sky orange", { puter, image: "data:image/webp;base64,UklGR", fetchImpl: async () => { throw new Error("nej"); } });
  assert.equal(opts.input_image, "UklGR"); assert.equal(opts.input_image_mime_type, "image/webp");
  const tom = { ai: { txt2img: async () => { throw { error: { message: "Insufficient funds" } }; } } };
  const r3 = await G.makeImage("a house", { puter: tom, fetchImpl: async (u) => (u === G.FREE_API ? json({ images: ["data:image/jpeg;base64,/9j/"], model: "lucid-origin" }) : imgRes()) });
  assert.match(r3.tried[0], /kvote er brugt/); assert.match(r3.source, /Leonardo/);
});

test("makeImage: redigering uden Puter går til Horde med billedet; tydelig fejl når alt fejler", async () => {
  let body;
  const f = async (u, init = {}) => {
    if (u.endsWith("/generate/async")) { body = JSON.parse(init.body); return json({ message: "Too many requests" }, 429); }
    return new Response("", { status: 500 });
  };
  await assert.rejects(G.makeImage("orange sky", { usePuter: false, image: "data:image/jpeg;base64,QUJD", fetchImpl: f }), /Ingen gratis billedtjeneste.*Too many/);
  assert.equal(body.source_image, "QUJD");
  await assert.rejects(G.makeImage("x"), /Beskriv/);
});

test("photoPrompt bruger chat-AI'en og falder tilbage til teksten", async () => {
  assert.equal(await G.photoPrompt("en hund", async () => "A photorealistic photo of a dog, 35mm"), "A photorealistic photo of a dog, 35mm");
  assert.equal(await G.photoPrompt("en hund", async () => { throw new Error("nede"); }), "en hund");
  assert.equal(await G.photoPrompt("en hund", null), "en hund");
});

test("Billeder-siden: gratis niveauer, nærmeste format og requestImage", async () => {
  assert.deepEqual(AI_TIERS.map((t) => t[0]), ["auto", "hurtig", "kvalitet"]);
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
