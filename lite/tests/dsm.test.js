import test from "node:test";
import assert from "node:assert/strict";
import { decodeHeights, heightAt, roofOfRect, houseFromHeights } from "../dsm.js";

// Syntetisk højdemodel: 128 × 128 celler á 0,5 m. Hus 14 × 9 m drejet 20°, murhøjde 2,7 m, 35° sadeltag med rygning langs længden; et træ ved siden af.
function scene({ type = "gable", th = 20, pitch = 35 } = {}) {
  const n = 128, cell = 0.5, X = 500000, Y = 6200000, bbox = [X - 32, Y - 32, X + 32, Y + 32], b = new Uint8Array(n * n), c = Math.cos((th * Math.PI) / 180), s = Math.sin((th * Math.PI) / 180), t = Math.tan((pitch * Math.PI) / 180);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * cell - 32, y = 32 - (j + 0.5) * cell, u = x * c + y * s, v = -x * s + y * c; let h = 0;
    if (Math.abs(u) <= 7 && Math.abs(v) <= 4.5) h = type === "flat" ? 3 : type === "mono" ? 2.7 + (v + 4.5) * t : type === "hip" ? 2.7 + Math.min(4.5 - Math.abs(v), 7 - Math.abs(u)) * t : 2.7 + (4.5 - Math.abs(v)) * t;
    if (Math.hypot(x - 14, y - 10) < 3) h = 4 + ((i * 7 + j * 13) % 5);                     // træ (ru overflade)
    b[j * n + i] = Math.round(h * 10);
  }
  const toUtm = (uu, vv) => { const u = -7 + 14 * uu, v = -4.5 + 9 * vv; return [X + u * c - v * s, Y + u * s + v * c]; };
  return { g: decodeHeights({ bbox, n, m: n, celle: cell, dm: Buffer.from(b).toString("base64") }), toUtm, X, Y };
}

test("højdemodel: sadeltag, valm, pult og fladt tag aflæses med rygning, hældning og murhøjde", () => {
  const a = scene(); assert.ok(Math.abs(heightAt(a.g, a.X, a.Y) - (2.7 + 4.5 * Math.tan((35 * Math.PI) / 180))) < 0.5);
  const r = roofOfRect(a.g, a.toUtm, 14, 9);
  assert.equal(r.type, "gable"); assert.equal(r.ridge, "x"); assert.ok(Math.abs(r.pitch - 35) <= 4, `hældning ${r.pitch}`); assert.ok(Math.abs(r.eave - 2.7) < 0.5, `mur ${r.eave}`);
  assert.equal(roofOfRect(scene({ type: "hip", pitch: 30 }).g, a.toUtm, 14, 9).type, "hip");
  const mo = roofOfRect(scene({ type: "mono", pitch: 15 }).g, a.toUtm, 14, 9); assert.equal(mo.type, "mono"); assert.ok(Math.abs(mo.pitch - 15) <= 3, `pult ${mo.pitch}`);
  assert.equal(roofOfRect(scene({ type: "flat" }).g, a.toUtm, 14, 9).type, "flat");
  // rygning på tværs: samme hus, men delen beskrives drejet 90°
  const sw = roofOfRect(a.g, (u, v) => a.toUtm(v, u), 9, 14); assert.equal(sw.ridge, "y");
  assert.equal(roofOfRect(a.g, (u, v) => [a.X - 28 + u, a.Y - 28 + v], 5, 5), null, "ingen bygning");
});

test("højdemodel: husets omrids findes uden kort – træet ved siden af kommer ikke med", () => {
  const a = scene(), r = houseFromHeights(a.g, [a.X + 1, a.Y - 6], { bbrArea: 126 });
  assert.ok(r, "fandt intet"); assert.ok(r.area > 112 && r.area < 140, `areal ${r.area}`); assert.equal(r.ring.length, 4);
  const cx = r.ring.reduce((q, p) => q + p[0], 0) / 4 - a.X, cy = r.ring.reduce((q, p) => q + p[1], 0) / 4 - a.Y; assert.ok(Math.hypot(cx, cy) < 1.2, `midte ${cx},${cy}`);
});
