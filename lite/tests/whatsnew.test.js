import { test } from "node:test";
import assert from "node:assert/strict";
import { NEWS, newestId, unseen } from "../whatsnew.js";

test("nyt i Jarvis: kun det usete, nyeste først, unikke id'er", () => {
  assert.equal(new Set(NEWS.map((x) => x.id)).size, NEWS.length);
  assert.deepEqual(NEWS.map((x) => x.id), [...NEWS.map((x) => x.id)].sort((a, b) => b - a));   // nyeste øverst
  assert.equal(unseen(0).length, 3);
  assert.deepEqual(unseen(5).map((x) => x.id), NEWS.slice(0, 3).map((x) => x.id));
  assert.deepEqual(unseen(newestId()), []);
  assert.ok(NEWS.every((x) => x.go && x.title && x.text));
});
