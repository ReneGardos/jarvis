import { test } from "node:test";
import assert from "node:assert/strict";
import { describeWhen, whenFrom } from "../when.js";

test("editorens rækker bliver til serverens regler – tomme og ukendte droppes", () => {
  const w = whenFrom([{ field: " ordre.total ", op: ">", value: " 1000 " }, { field: "", op: "=", value: "x" }, { field: "a", op: "eval", value: "1" },
    { field: "kunde.email", op: "exists", value: "ignoreres" }], "any");
  assert.deepEqual(w, { match: "any", rules: [{ field: "ordre.total", op: ">", value: "1000" }, { field: "kunde.email", op: "exists", value: "" }] });
  assert.equal(describeWhen(w), "ordre.total er større end 1000 eller kunde.email findes");
  assert.equal(whenFrom([{ field: "", op: "=", value: "" }]), null);
  assert.equal(describeWhen(null), "");
});
