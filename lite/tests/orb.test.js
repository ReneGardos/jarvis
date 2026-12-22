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
