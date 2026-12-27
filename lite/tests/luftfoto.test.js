import test from "node:test";
import assert from "node:assert/strict";
import { gemFoto, glemFotos, fotoNu, hentFoto, pixels, uskarpt } from "../luft-foto.js";

test("uskarpt: reserven kendes på feltet og på kilden, statens foto er skarpt", () => {
  assert.equal(uskarpt({ skarp: false }), true); assert.equal(uskarpt({ skarp: true, kilde: "Esri" }), false);
  assert.equal(uskarpt({ kilde: "Luftfoto: Esri World Imagery-fliser" }), true); assert.equal(uskarpt({ kilde: "Luftfoto: GeoDanmark" }), false); assert.equal(uskarpt(null), false);
  assert.equal(pixels(40), 1152); assert.equal(pixels(50), 1429); assert.equal(pixels(120), 1600);
});

test("når fotos glemmes, svarer en gammel hentning ikke med et foto, der er væk", async () => {
  const f = { x: 1, y: 2, r: 40 }; let fyldt = true;
  globalThis.location = { href: "http://x.test/" };
  globalThis.caches = { open: async () => ({ match: async () => (fyldt ? { json: async () => ({ data: "data:image/jpeg;base64,AAAA", bbox: [0, 0, 1, 1] }) } : null), put: async () => {} }), delete: async () => { fyldt = false; } };
  assert.ok(await hentFoto(f)); assert.ok(fotoNu(f)); await glemFotos(); assert.equal(fotoNu(f), null);
  const igen = await hentFoto(f); assert.ok(!igen || fotoNu(f), "et foto, der gives tilbage, skal også være i hukommelsen");
  await gemFoto(f, { data: "data:image/jpeg;base64,AAAA", bbox: [0, 0, 1, 1] }); assert.ok(fotoNu(f));
});
