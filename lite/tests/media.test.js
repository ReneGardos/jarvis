import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTimes, fmtTime, grid, resample, encodeWav, hasSound, videoText, isVideo } from "../media.js";

test("stillbilleder jævnt over hele videoen – ikke første og sidste billede", () => {
  assert.deepEqual(pickTimes(90, 9), [5, 15, 25, 35, 45, 55, 65, 75, 85]);
  assert.deepEqual(pickTimes(1, 9), [0.25, 0.75]);                 // kort klip: højst 2 pr. sekund
  assert.deepEqual(pickTimes(NaN), [0]); assert.deepEqual(pickTimes(0), [0]);
  assert.deepEqual(grid(9), { cols: 3, rows: 3 }); assert.deepEqual(grid(2), { cols: 2, rows: 1 }); assert.deepEqual(grid(1), { cols: 1, rows: 1 });
});

test("tidsformat", () => {
  assert.equal(fmtTime(0), "0:00"); assert.equal(fmtTime(75.9), "1:15"); assert.equal(fmtTime(3725), "1:02:05"); assert.equal(fmtTime(-3), "0:00");
});

test("lyd: omsampling, WAV-hoved og stilhed", () => {
  const sine = Float32Array.from({ length: 48000 }, (_, i) => Math.sin((i / 48000) * 2 * Math.PI * 440) * 0.5);
  const r = resample(sine, 48000, 16000);
  assert.equal(r.length, 16000);
  assert.ok(Math.abs(r[4] - sine[12]) < 1e-6);
  const wav = encodeWav(r, 16000), v = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF"); assert.equal(String.fromCharCode(...wav.slice(8, 12)), "WAVE");
  assert.equal(v.getUint32(24, true), 16000); assert.equal(v.getUint16(34, true), 16); assert.equal(wav.length, 44 + 32000);
  assert.equal(v.getInt16(44 + 2 * 1003, true) !== 0, true);
  assert.ok(hasSound(sine)); assert.ok(!hasSound(new Float32Array(16000)));
  assert.equal(encodeWav(Float32Array.from([2, -2]), 8000).length, 48);   // klippes, ingen overløb
});

test("tekst til AI'en beskriver kontaktarket og lyden", () => {
  const t = videoText({ name: "dør.mp4", duration: 42, width: 1920, height: 1080, times: [7, 21, 35], transcript: "Hej, er der nogen hjemme?" });
  assert.match(t, /Video "dør\.mp4": 0:42 lang, 1920×1080/);
  assert.match(t, /3 stillbilleder.*0:07, 0:21, 0:35/);
  assert.match(t, /kun ser stillbilleder/);
  assert.match(t, /Lyd \(automatisk udskrift\):\nHej, er der nogen hjemme\?/);
  assert.match(videoText({ name: "x.webm", duration: 5, times: [1], audioNote: "ingen lyd i videoen" }), /Lyd: ingen lyd i videoen\./);
  assert.ok(isVideo({ name: "a.MOV" }) && isVideo({ name: "x", type: "video/mp4" }) && !isVideo({ name: "a.mp3", type: "audio/mpeg" }));
});
