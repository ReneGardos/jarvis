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

import { catalogGroups, catCounts } from "../widget-lib.js";
const ITEMS = [{ k: "weather", t: "Vejr", d: "Vejret nu", c: "net" }, { k: "revenue", t: "Omsætning", d: "Graf over salg", c: "proj" }, { k: "note", t: "Note", d: "Tekst", c: "custom" }];

test("kortmenuen grupperer efter kategori og markerer det der allerede er på forsiden", () => {
  const g = catalogGroups(ITEMS, { onTypes: ["weather"] });
  assert.deepEqual(g.map((x) => x.title), ["Fra nettet", "Dine projekter", "Byg selv"]);
  assert.equal(g[0].items[0].on, true); assert.equal(g[1].items[0].on, false);
});
test("kortmenuens søgning tåler store bogstaver, accenter og flere ord", () => {
  assert.deepEqual(catalogGroups(ITEMS, { q: "GRAF salg" })[0].items.map((x) => x.k), ["revenue"]);
  assert.equal(catalogGroups(ITEMS, { q: "projekter" })[0].items[0].k, "revenue");
  assert.deepEqual(catalogGroups(ITEMS, { q: "zzz" }), []);
  assert.deepEqual(catalogGroups(ITEMS, { cat: "custom" })[0].items.map((x) => x.k), ["note"]);
  assert.deepEqual(catCounts(ITEMS), { net: 1, proj: 1, custom: 1, all: 3 });
});

import { placeNewCards } from "../dashboard.js";
test("Genveje og Nøgletal lægges øverst én gang på en eksisterende forside", () => {
  const o = ["today", "inbox", "money", "quick", "kpis"];
  assert.deepEqual(placeNewCards(o, ["quick", "kpis"], [], null), ["quick", "kpis", "today", "inbox", "money"]);
  assert.equal(placeNewCards(o, ["quick", "kpis"], ["quick", "kpis"], null), o);
  assert.equal(defaultSize("kpis", "desktop"), 3); assert.equal(defaultSize("quick", "mobile"), 2);
});
