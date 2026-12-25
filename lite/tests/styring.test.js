import test from "node:test";
import assert from "node:assert/strict";
import { clampView, commandOf, deviceName, installCommand, join, keyEvent, taskLine, toScreen, unpack, zoomAt } from "../styring-core.js";

test("billedpakke: læses, og ødelagte afvises", () => {
  const h = new TextEncoder().encode('{"n":3}'), b = new Uint8Array(4 + h.length + 2); b[3] = h.length; b.set(h, 4); b.set([255, 216], 4 + h.length);
  assert.deepEqual([unpack(b).meta.n, [...unpack(b).jpeg]], [3, [255, 216]]);
  assert.throws(() => unpack(new Uint8Array([0, 0, 255, 255, 1, 1, 1]))); assert.throws(() => unpack(new Uint8Array(2)));
});
test("punktet under fingeren er det samme punkt på computeren – også med zoom", () => {
  const box = { left: 10, top: 20, width: 400, height: 200 };
  assert.deepEqual(toScreen(210, 120, box), { x: 0.5, y: 0.5, inside: true });
  assert.equal(toScreen(0, 0, box).inside, false);
  const v = zoomAt({ z: 1, x: 0, y: 0 }, 2, 100, 50, box), p = toScreen(110, 70, box, v);
  assert.ok(Math.abs(p.x - 0.25) < 1e-9 && Math.abs(p.y - 0.25) < 1e-9);
  assert.deepEqual(clampView({ z: 0.2, x: 50, y: 50 }, box), { z: 1, x: 0, y: 0 });
});
test("taster", () => {
  assert.deepEqual(keyEvent({ key: "æ" }), { k: "text", v: "æ" });
  assert.deepEqual(keyEvent({ key: "@", ctrlKey: true, altKey: true }), { k: "text", v: "@" });
  assert.deepEqual(keyEvent({ key: "S", metaKey: true, shiftKey: true }), { k: "key", v: "cmd+shift+s" });
  assert.deepEqual(keyEvent({ key: "ArrowUp" }), { k: "key", v: "up" }); assert.equal(keyEvent({ key: "Shift" }), null);
});
test("talte ordrer: små ting gøres straks, resten er en opgave", () => {
  const d = (t) => commandOf(t)?.do;
  assert.equal(d("Nødstop!"), "stopall"); assert.equal(d("Jarvis, stop opgaven"), "stop"); assert.equal(d("Forsæt."), "resume"); assert.equal(d("Vis skærmen"), "live"); assert.equal(d("Tag styringen"), "take");
  assert.deepEqual(commandOf("Skriv hej med dig").ev, [{ k: "text", v: "hej med dig" }]); assert.deepEqual(commandOf("tryk enter").ev, [{ k: "key", v: "return" }]); assert.equal(commandOf("rul ned").ev[0].dy, -6);
  assert.deepEqual(commandOf("Klik på Gem som").args, { text: "Gem som" }); assert.equal(commandOf("åbn dr.dk").args.url, "https://dr.dk"); assert.equal(commandOf("Åbn Spotify").args.name, "Spotify");
  for (const t of ["Skriv et brev til udlejeren om varmen", "Åbn Safari og find en flybillet", "Find mine kvitteringer på skrivebordet", "Klik på Gem og luk vinduet"]) assert.equal(d(t), "task", t);
  assert.equal(commandOf("  "), null);
});
test("installation og visning", () => {
  assert.match(installCommand("mac", "AB;rm -rf"), /get\.sh \| bash -s -- ABrmrf$/); assert.match(installCommand("cloud", "ABCD"), /--virtuel-skaerm$/); assert.match(installCommand("windows", "ABCD"), /get\.ps1\)\)\) ABCD$/);
  assert.equal(deviceName("Macintosh", 5), "iPad"); assert.equal(deviceName("Linux; Android 15) Mobile"), "Android-telefon"); assert.equal(deviceName("Linux; Android 15)"), "Android-tablet");
  assert.equal(join("C:\\Users\\r", "a"), "C:\\Users\\r\\a"); assert.equal(join("/home/r", "a"), "/home/r/a");
  assert.match(taskLine({ status: "running", control: "pause" }), /pause/i); assert.equal(taskLine({ status: "running", progress: [{ text: "åbnede dr.dk" }] }), "åbnede dr.dk");
});
