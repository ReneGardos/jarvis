import { test } from "node:test";
import assert from "node:assert/strict";
import { ownsWidget } from "../who.js";
import { defaultSize, normalize, store, HEIGHTS } from "../dash-layout.js";
import { rowSpan } from "../dashboard.js";

test("hver bruger sine egne kort; gamle kort tilhører hovedbrugeren", () => {
  assert.equal(ownsWidget({ owner: "acc:1" }, "acc:1", true), true);
  assert.equal(ownsWidget({ owner: "acc:1" }, "acc:2", false), false);
  assert.equal(ownsWidget({}, "acc:1", true), true);
  assert.equal(ownsWidget({}, "acc:2", false), false);
});

test("højder og standardbredder gemmes og valideres", () => {
  assert.deepEqual(HEIGHTS, ["compact", "normal", "tall"]);
  assert.equal(defaultSize("today", "mobile"), 2); assert.equal(defaultSize("today", "desktop"), 1); assert.equal(defaultSize("money", "desktop"), 2);
  const keys = ["today", "money"];
  const l = { ...normalize(null, keys, "desktop"), height: { today: "tall", money: "normal", x: "tall" } };
  const back = normalize(store(null, "desktop", l), keys, "desktop");
  assert.deepEqual(back.height, { today: "tall" });
  assert.deepEqual(normalize({ desktop: { height: { today: "kæmpe" } } }, keys, "desktop").height, {});
});

test("tæt pakning: antal 4 px-rækker efter kortets højde", () => {
  assert.equal(rowSpan(296, 16), 16);
  assert.equal(rowSpan(0, 16), 1);
  assert.ok(rowSpan(400, 16) > rowSpan(200, 16));
});
