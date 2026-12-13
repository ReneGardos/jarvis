// QR-koden til Android-parring. Matricen er kontrolleret med en uafhængig læser (OpenCV) for version 1–10;
// her låses resultatet fast, så en ændring i koderen opdages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { qrMatrix, qrSvg } from "../qr.js";

const bits = (m) => m.modules.map((r) => r.map((c) => (c ? 1 : 0)).join("")).join("");

test("parringskoden giver en gyldig QR (version 3, kontrolleret med OpenCV)", () => {
  const m = qrMatrix("WIFI:T:ADB;S:jarvis-ab12cd;P:Xy7kQ2mN9p;;");
  assert.equal(m.version, 3);
  assert.equal(m.size, 29);
  assert.equal(createHash("sha256").update(bits(m)).digest("hex"), "a105c324d154402652dd48754171fb61528b1d31ddeacd4843b59ee354a5d971");
});

test("finder-mønstre i tre hjørner, versionerne vokser med teksten, for lang tekst afvises", () => {
  const m = qrMatrix("hej");
  assert.equal(m.version, 1);
  for (const [x, y] of [[0, 0], [m.size - 7, 0], [0, m.size - 7]]) {
    assert.ok(m.modules[y][x] && m.modules[y + 6][x + 6] && m.modules[y + 3][x + 3] && !m.modules[y + 1][x + 1]);
  }
  assert.equal(qrMatrix("a".repeat(110)).version, 7);
  assert.equal(qrMatrix("a".repeat(200)).version, 10);
  assert.throws(() => qrMatrix("a".repeat(400)));
  const svg = qrSvg("hej", 100);
  assert.ok(svg.startsWith("<svg") && svg.includes('fill="#fff"') && svg.includes("viewBox=\"0 0 29 29\""));
});
