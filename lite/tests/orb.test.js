import { test } from "node:test";
import assert from "node:assert/strict";
import { spherePoints, shapePoints, shapeForRoute, orbStyle, ORB_STYLE, _toRgb } from "../orb.js";
import { lookOf, THEMES } from "../look.js";

test("6 temaer (Studio er standard), og de gamle flyttes med", () => {
  assert.deepEqual(Object.keys(THEMES), ["studio", "holo", "azur", "guld", "arktis", "nova"]);
  assert.equal(lookOf({}).theme, "studio"); assert.equal(lookOf({}).style, "studio");
  assert.deepEqual([lookOf({ theme: "holo" }).theme, lookOf({ theme: "holo" }).style], ["holo", "skarp"]);
  assert.equal(lookOf({ theme: "reactor" }).theme, "azur");
  assert.equal(lookOf({ theme: "gold" }).theme, "guld");
  assert.equal(lookOf({ theme: "precision" }).theme, "arktis");
});

test("kuglen: punkter ligger på enhedskuglen", () => {
  const p = spherePoints(500);
  assert.equal(p.length, 500);
  for (const [x, y, z] of p) assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-9);
});

test("alle former giver præcis n punkter inden for -1.2..1.2", () => {
  for (const s of ["sphere", "ring", "chat", "tasks", "mail", "pages", "agents"]) {
    const p = shapePoints(s, 300);
    assert.equal(p.length, 300, s);
    for (const q of p) for (const v of q) assert.ok(Number.isFinite(v) && Math.abs(v) <= 1.2, s);
  }
});

test("sider får deres form, ukendte bliver en kugle", () => {
  assert.equal(shapeForRoute("chat"), "chat");
  assert.equal(shapeForRoute("home"), "sphere");
  assert.equal(shapeForRoute("voice"), "sphere");
});

test("tilstande og farver", () => {
  assert.equal(orbStyle("busy"), ORB_STYLE.thinking);
  assert.equal(orbStyle("x"), ORB_STYLE.idle);
  assert.equal(_toRgb("#4fc3ff"), "79,195,255");
  assert.equal(_toRgb("rgba(1, 2, 3, .5)"), "1,2,3");
});

test("stil: Studio har sin egen; i de andre temaer er Skarp standard, Klassisk kan vælges, ukendt → Skarp", () => {
  assert.equal(lookOf({ look: "klassisk" }).style, "studio");
  assert.equal(lookOf({ theme: "holo" }).style, "skarp");
  assert.equal(lookOf({ theme: "holo", look: "klassisk" }).style, "klassisk");
  assert.equal(lookOf({ theme: "holo", look: "noget" }).style, "skarp");
});

test("kernen i 3D: en ring set forfra er en ellipse, og buer deles i forside og bagside", async () => {
  const { ringView, splitArc } = await import("../orb.js");
  assert.deepEqual(ringView([0, 0, 1]), { phi: 0, minor: 1, front: true });                 // ser lige ned på ringen: hel cirkel
  assert.ok(ringView([1, 0, 0]).minor < 1e-9);                                             // ser ringen fra kanten: en streg
  const v = ringView([0, Math.SQRT1_2, Math.SQRT1_2]); assert.ok(Math.abs(v.minor - Math.SQRT1_2) < 1e-9);
  const ned = (n) => { const r = ringView(n); return Math.cos(r.phi) * (r.front ? 1 : -1); };   // peger forsidens halvdel ned (+) eller op (-) på skærmen?
  assert.ok(ned([0, Math.SQRT1_2, Math.SQRT1_2]) * ned([0, -Math.SQRT1_2, Math.SQRT1_2]) < 0);   // vippes den modsat, bytter forside og bagside
  assert.ok(ned([0, Math.SQRT1_2, Math.SQRT1_2]) * ned([0, -Math.SQRT1_2, -Math.SQRT1_2]) > 0);  // samme ring, normalen vendt: samme billede
  const dele = splitArc(1, 7); assert.equal(dele.length, 3); assert.deepEqual(dele.map((d) => d[2]), [true, false, true]);
  assert.ok(Math.abs(dele.reduce((a, d) => a + d[1] - d[0], 0) - 6) < 1e-9);               // intet af buen går tabt
});
