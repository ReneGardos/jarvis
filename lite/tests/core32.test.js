import { test } from "node:test";
import assert from "node:assert/strict";
import { edges, project, ringFill, sphere, _hexA } from "../hud.js";
import { ago, pairCommand } from "../computer-ui.js";
import { hudRings } from "../dashboard.js";

test("kerne: punkter ligger på kuglen, kanter er symmetriske og begrænsede", () => {
  const pts = sphere(150);
  assert.equal(pts.length, 150);
  for (const p of pts) assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-9);
  const e = edges(pts, 0.42, 3);
  assert.ok(e.length > 150 && e.length <= 450);
  assert.equal(new Set(e.map(([a, b]) => `${a}-${b}`)).size, e.length);
  assert.ok(e.every(([a, b]) => a !== b));
});

test("kerne: projektion holder sig inden for lærredet og dybde 0..1", () => {
  for (const p of sphere(60)) {
    const [x, y, d] = project(p, 0.7, 0.3, 300);
    assert.ok(x > 0 && x < 300 && y > 0 && y < 300 && d >= 0 && d <= 1);
  }
  assert.equal(ringFill(3, 10), 0.3);
  assert.equal(ringFill(5, 0), 0);
  assert.equal(ringFill(12, 10), 1);
  assert.equal(_hexA("#52c2e8", 0.5), "rgba(82,194,232,0.500)");
  assert.equal(_hexA("#fff", 1), "rgba(255,255,255,1.000)");
});

test("kerne: ringe ud fra opgaver, agent-trin og Mac", () => {
  const st = { tasks: [{ done: true }, { done: false }], runs: [{ steps: [{ status: "done" }, { status: "failed" }, { status: "done" }] }] };
  const r = hudRings(st);
  assert.equal(r.length, 2);
  assert.equal(r[0].value, 0.5);
  assert.ok(Math.abs(r[1].value - 2 / 3) < 1e-9);
  assert.equal(hudRings(st, true)[2].text, "Mac online");
  assert.equal(hudRings({}, false)[0].text, "Ingen opgaver");
});

test("computer: parringskommando og tid siden", () => {
  assert.equal(pairCommand("ABCD2345"),
    "~/.jarvis-mac/venv/bin/jarvis-mac pair ABCD2345 && launchctl load ~/Library/LaunchAgents/dk.jarvis.mac.plist");
  const now = Date.parse("2026-12-04T22:00:00Z");
  assert.equal(ago("2026-12-04T21:59:30Z", now), "lige nu");
  assert.equal(ago("2026-12-04T21:50:00Z", now), "for 10 min. siden");
  assert.equal(ago("2026-12-04T19:00:00Z", now), "for 3 t. siden");
  assert.equal(ago(null, now), "aldrig");
});

import { when } from "../mail-ui.js";
import { routeInbox } from "../native.js";
test("mail: tidsvisning og mail-siden kan åbnes udefra", () => {
  const now = new Date(2026, 11, 4, 15, 0);
  assert.match(when(new Date(2026, 11, 4, 9, 15).toISOString(), now), /09[.:]15/);
  assert.match(when(new Date(2026, 11, 1, 9, 15).toISOString(), now), /1\./);
  assert.equal(when(null, now), "");
  assert.deepEqual(routeInbox({ type: "open", text: "mail" }), { go: "mail" });
});
