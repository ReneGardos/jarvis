import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../imgedit.js";

const img = (w, h, fn) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = fn(x, y); d.set([r, g, b, 255], (y * w + x) * 4); } return { width: w, height: h, data: d }; };
const px = (im, x, y) => [...im.data.subarray((y * im.width + x) * 4, (y * im.width + x) * 4 + 4)];
const meanLuma = (im) => { let s = 0; for (let i = 0; i < im.data.length; i += 4) s += (im.data[i] + im.data[i + 1] + im.data[i + 2]) / 3; return s / (im.data.length / 4); };

test("normalize gør vilkårlige værdier sikre", () => {
  const e = E.normalize({ brightness: 500, rotate: -90, filter: "hack", crop: "16:9", text: { text: "  Hej ", color: "red" }, format: "gif", quality: 7 });
  assert.equal(e.brightness, 100); assert.equal(e.rotate, 270); assert.equal(e.filter, "none");
  assert.deepEqual(e.crop, { aspect: "16:9" }); assert.equal(e.text.text, "Hej"); assert.equal(e.text.color, "#ffffff");
  assert.equal(e.format, "jpeg"); assert.equal(e.quality, 1);
  assert.deepEqual(E.normalize({ crop: { x: 0.9, y: 0, w: 0.5, h: 2 } }).crop, { x: 0.9, y: 0, w: 0.09999999999999998, h: 1 });
  assert.ok(E.isIdentity({})); assert.ok(!E.isIdentity({ contrast: 5 }));
});

test("cropRect centrerer efter format", () => {
  assert.deepEqual(E.cropRect(400, 300, { aspect: "1:1" }), { x: 50, y: 0, w: 300, h: 300 });
  assert.deepEqual(E.cropRect(300, 400, { aspect: "16:9" }), { x: 0, y: 115, w: 300, h: 169 });
  assert.deepEqual(E.cropRect(100, 100, { x: 0.1, y: 0.2, w: 0.5, h: 0.5 }), { x: 10, y: 20, w: 50, h: 50 });
});

test("orient drejer og spejler korrekt", () => {
  const a = img(3, 2, (x, y) => [x * 10 + y, 0, 0]);
  const r = E.orient(a, 90);                       // med uret: øverste venstre → øverste højre
  assert.equal(r.width, 2); assert.equal(r.height, 3);
  assert.equal(px(r, 1, 0)[0], px(a, 0, 0)[0]);
  assert.equal(px(r, 0, 0)[0], px(a, 0, 1)[0]);
  const r180 = E.orient(a, 180); assert.equal(px(r180, 0, 0)[0], px(a, 2, 1)[0]);
  const r270 = E.orient(a, 270); assert.equal(px(r270, 0, 2)[0], px(a, 0, 0)[0]);
  const f = E.orient(a, 0, true); assert.equal(px(f, 0, 0)[0], px(a, 2, 0)[0]);
  const back = E.orient(E.orient(r, 270), 0); assert.deepEqual([...back.data], [...a.data]);
});

test("resize: nedskalering midler, opskalering bevarer hjørner", () => {
  const a = img(4, 4, (x) => (x < 2 ? [0, 0, 0] : [200, 200, 200]));
  const s = E.resize(a, 2, 2); assert.deepEqual(px(s, 0, 0).slice(0, 3), [0, 0, 0]); assert.deepEqual(px(s, 1, 1).slice(0, 3), [200, 200, 200]);
  const h = E.resize(a, 3, 3); assert.equal(px(h, 1, 1)[0], 100);
  const u = E.resize(img(2, 2, () => [50, 60, 70]), 5, 5); assert.deepEqual(px(u, 4, 4).slice(0, 3), [50, 60, 70]);
  assert.deepEqual(E.fitSize(4000, 3000, 1920), { w: 1920, h: 1440 }); assert.deepEqual(E.fitSize(800, 600, 1920), { w: 800, h: 600 });
});

test("toner: lysere, mørkere, kontrast, sort-hvid, sepia", () => {
  const g = () => img(8, 8, (x, y) => [60 + x * 10, 80 + y * 8, 100]);
  const base = meanLuma(g());
  assert.ok(meanLuma(E.render(g(), { brightness: 40 })) > base + 10);
  assert.ok(meanLuma(E.render(g(), { exposure: -50 })) < base - 10);
  const c = E.render(img(2, 1, (x) => (x ? [200, 200, 200] : [60, 60, 60])), { contrast: 50 });
  assert.ok(px(c, 0, 0)[0] < 60 && px(c, 1, 0)[0] > 200);
  const bw = E.render(g(), { filter: "bw" }); const [r, gg, b] = px(bw, 3, 3); assert.ok(r === gg && gg === b);
  const sp = E.render(g(), { filter: "sepia" }); const p = px(sp, 3, 3); assert.ok(p[0] > p[1] && p[1] > p[2]);
  const w = E.render(g(), { warmth: 60 }), k = px(w, 3, 3), o = px(g(), 3, 3); assert.ok(k[0] > o[0] && k[2] < o[2]);
});

test("mætning og auto-forbedring", () => {
  const s = E.render(img(1, 1, () => [180, 100, 100]), { saturation: 60 }); assert.ok(px(s, 0, 0)[0] > 180 && px(s, 0, 0)[1] < 100);
  const d = E.render(img(1, 1, () => [180, 100, 100]), { saturation: -100 }); const q = px(d, 0, 0); assert.ok(Math.abs(q[0] - q[1]) <= 1);
  const flat = img(16, 16, (x, y) => [90 + ((x + y) % 40), 90 + ((x + y) % 40), 90 + ((x + y) % 40)]);   // grå og flad
  const auto = E.render(flat, { auto: true }); let lo = 255, hi = 0;
  for (let i = 0; i < auto.data.length; i += 4) { lo = Math.min(lo, auto.data[i]); hi = Math.max(hi, auto.data[i]); }
  assert.ok(hi - lo > 2 * 39 - 10, `spredning ${hi - lo}`);
  assert.ok(auto.levels && auto.levels.hi > auto.levels.lo);
});

test("skarphed, slør og vignet", () => {
  const edge = () => img(10, 10, (x) => (x < 5 ? [80, 80, 80] : [170, 170, 170]));
  const sh = E.render(edge(), { sharpen: 100 }); assert.ok(px(sh, 4, 5)[0] < 80 && px(sh, 5, 5)[0] > 170);
  const bl = E.render(edge(), { blur: 2 }); assert.ok(px(bl, 4, 5)[0] > 80 && px(bl, 5, 5)[0] < 170);
  const v = E.render(img(21, 21, () => [200, 200, 200]), { vignette: 100 }); assert.ok(px(v, 0, 0)[0] < px(v, 10, 10)[0] - 50);
  const sz = E.render(img(40, 20, () => [1, 2, 3]), { crop: { aspect: "1:1" }, rotate: 90, maxSide: 10 });
  assert.equal(sz.width, 10); assert.equal(sz.height, 10);
  assert.deepEqual(E.outputSize(4000, 3000, { rotate: 90, maxSide: 2000 }), { w: 1500, h: 2000 });
});

test("parseEdit forstår almindelige danske ønsker", () => {
  let r = E.parseEdit("Gør det lidt lysere og kvadratisk, mere kontrast");
  assert.deepEqual(r.patch.crop, { aspect: "1:1" }); assert.equal(r.patch.add.brightness, 8); assert.equal(r.patch.add.contrast, 8); assert.equal(r.rest, "");
  r = E.parseEdit("sort-hvid, skarpere og under 300 kb som webp");
  assert.equal(r.patch.filter, "bw"); assert.equal(r.patch.add.sharpen, 30); assert.equal(r.patch.targetKB, 300); assert.equal(r.patch.format, "webp");
  r = E.parseEdit('vandmærke "Success Cleaning ApS" i guld'); assert.equal(r.patch.text.text, "Success Cleaning ApS"); assert.equal(r.patch.text.color, "#D4AF37");
  r = E.parseEdit("drej til venstre"); assert.equal(r.patch.add.rotate, -90);
  r = E.parseEdit("vend på hovedet"); assert.equal(r.patch.add.rotate, 180); assert.equal(r.patch.toggle, undefined);
  r = E.parseEdit("1920 px bred"); assert.equal(r.patch.maxSide, 1920); assert.equal(r.patch.crop, undefined);
  r = E.parseEdit("komprimer til hjemmesiden"); assert.equal(r.patch.maxSide, 1920); assert.equal(r.patch.format, "webp");
  r = E.parseEdit("fjern personen i baggrunden"); assert.deepEqual(r.patch, {}); assert.ok(r.rest.includes("personen"));
  r = E.parseEdit("meget mørkere"); assert.equal(r.patch.add.brightness, -30);
});

test("applyPatch lægger til, skifter og nulstiller", () => {
  let e = E.normalize({ brightness: 10, flipH: false });
  e = E.applyPatch(e, { add: { brightness: 15, rotate: -90 }, toggle: ["flipH"], filter: "film" });
  assert.equal(e.brightness, 25); assert.equal(e.rotate, 270); assert.equal(e.flipH, true); assert.equal(e.filter, "film");
  e = E.applyPatch(e, { reset: true, contrast: 5 }); assert.equal(e.brightness, 0); assert.equal(e.contrast, 5);
  assert.match(E.describe({ crop: { aspect: "1:1" }, brightness: 10, filter: "bw" }), /beskåret 1:1 · lys \+10 · sort-hvid/);
});

test("parseAIReply accepterer kun kendte felter", () => {
  assert.deepEqual(E.parseAIReply('Her: {"brightness": 20, "evil": "x"}'), { patch: { brightness: 20 } });
  assert.deepEqual(E.parseAIReply('{"unsupported":"kræver generativ AI"}'), { unsupported: "kræver generativ AI" });
  assert.equal(E.parseAIReply("ingen json"), null); assert.equal(E.parseAIReply("{ødelagt"), null);
});

test("fitToTarget finder højeste kvalitet under målet og skalerer ned om nødvendigt", async () => {
  const enc = async (q, s) => ({ size: Math.round(1000 * q * s * s) });
  const r = await E.fitToTarget(enc, 600); assert.ok(r.size <= 600 && r.quality > 0.55 && r.scale === 1);
  const r2 = await E.fitToTarget(enc, 200); assert.ok(r2.size <= 200 && r2.scale < 1);
  const r3 = await E.fitToTarget(enc, 2000); assert.equal(r3.quality, 0.95);
  const r4 = await E.fitToTarget(async () => ({ size: 1e9 }), 10); assert.equal(r4.over, true);
});

test("pipeline er hurtig nok til en forhåndsvisning (1080 px)", () => {
  const a = img(1080, 810, (x, y) => [x % 256, y % 256, (x + y) % 256]);
  const t0 = performance.now();
  E.render(a, { auto: true, brightness: 10, contrast: 10, saturation: 10, warmth: 10, sharpen: 30, vignette: 20 });
  const ms = performance.now() - t0; assert.ok(ms < 1500, `${ms} ms`);
});
