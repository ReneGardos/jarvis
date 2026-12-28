import test from "node:test";
import assert from "node:assert/strict";
import { luftbillede, HAVEN, EKSEMPEL } from "./luftbillede.js";
import { findBygninger, findTing, opregn, stoersteFelt, tagAf, tagFarve, udeTilTegning } from "../luft-ting.js";
import { flytUde, retUde, sletUde, stedAf, tingIPlan, tingSVG, udePanel } from "../ude-plan.js";
import { edgeMap, inRing, overlap, ringArea, ringMid } from "../luft-snap.js";
import { omgOf } from "../omgivelser.js";

const X = 500000, Y = 6200000, S = 768, mpp = 80 / S, tilPx = ([x, y]) => [(x - X + 40) / mpp, (Y + 40 - y) / mpp], tilUtm = ([x, y]) => [X - 40 + x * mpp, Y + 40 - y * mpp], G = [[X - 33, Y - 33], [X + 33, Y - 33], [X + 33, Y + 33], [X - 33, Y + 33]];
const find = (E) => { const b = luftbillede({ ...E, S }), F = [0, 1, 2].map((i) => b.facit(i).map(tilUtm)), img = { data: b.data, S }; return { L: findTing({ img, mpp, tilPx, tilUtm, hus: F[0], bygninger: F.slice(1), grund: G, egne: [{ type: "Garage", ring: F[1] }] }), F, img }; };

test("terrasse, indkørsel, hæk og træer findes på fotoet med rigtig plads og størrelse", () => {
  const { L, F, img } = find(HAVEN), t = (k) => L.filter((v) => v.type === k); assert.equal(t("Træ").length, 3, opregn(L)); assert.ok(t("Busk").length <= 3, opregn(L));
  for (const [x, y] of EKSEMPEL.traeer) assert.ok(t("Træ").some((v) => Math.hypot(ringMid(v.ring)[0] - (X - 40 + x), ringMid(v.ring)[1] - (Y + 40 - y)) < 1.5));
  assert.equal(t("Terrasse").length, 1); assert.ok(inRing([X - 40 + 36.4, Y + 40 - 45], t("Terrasse")[0].ring));
  assert.equal(t("Indkørsel").length, 1); const facit = [[54, 52], [58, 52], [58, 73], [54, 73]].map(([x, y]) => [X - 40 + x, Y + 40 - y]); assert.ok(overlap(t("Indkørsel")[0].ring, facit) > 0.75);
  assert.ok(t("Hæk").reduce((s, v) => s + ringArea(v.ring), 0) > 30); assert.ok(t("Hæk").every((v) => ringMid(v.ring)[0] < X - 31)); assert.equal(tagAf(tagFarve(img, tilPx, F[0])), "tegl_roed");
});
test("en almindelig plæne giver ikke belægning eller en skov af buske", () => { const { L } = find(EKSEMPEL); assert.equal(L.filter((v) => ["Terrasse", "Indkørsel", "Sti"].includes(v.type)).length, 0, opregn(L)); assert.ok(L.filter((v) => v.type === "Busk").length <= 3, opregn(L)); });
test("største felt i et gitter", () => { assert.deepEqual(stoersteFelt([0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0], 4, 3), [1, 0, 3, 3]); assert.equal(stoersteFelt([0, 0], 2, 1), null); });

const model = (theta = 0) => ({ walls: [[0, 0, 14000, 0], [14000, 0, 14000, 8000], [14000, 8000, 0, 8000], [0, 8000, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] })), site: { frame: { cx: X, cy: Y, theta, sx: -7000, sy: -4000 }, udhuse: [{ type: "Garage", areal: 36, pts: [[17000, 0], [23000, 0], [23000, 6000], [17000, 6000]] }], elementer: [{ id: "min", type: "terrasse", x0: 0, x1: 3000, y0: -3000, y1: 0 }] } });
test("tingene lægges i tegningen, og en ny gang erstatter kun dem fra fotoet", () => {
  const ude = [{ type: "Træ", ring: [[X - 2, Y + 8], [X + 2, Y + 8], [X + 2, Y + 12], [X - 2, Y + 12]] }, { type: "Hæk", ring: [[X - 15, Y - 10], [X + 5, Y - 10], [X + 5, Y - 9.2], [X - 15, Y - 9.2]] }, { type: "Indkørsel", ring: [[X + 8, Y - 14], [X + 11, Y - 14], [X + 11, Y - 5], [X + 8, Y - 5]], mat: "asfalt" }];
  const r = udeTilTegning(model(), ude, [{ type: "Garage", ring: [[X + 10, Y - 4], [X + 16, Y - 4], [X + 16, Y + 2], [X + 10, Y + 2]], tag: "flat", farve: "#445566" }]); assert.equal(r.antal, 3); const O = omgOf(r.m), t = O.ting.find((q) => q.t === "trae"), h = O.ting.find((q) => q.t === "haek"), e = r.m.site.elementer.find((q) => q.type === "indkoersel");
  assert.deepEqual([t.x, t.y], [7000, 14000]); assert.equal(h.w, 20000); assert.equal(h.r, 0); assert.deepEqual([e.x0, e.x1, e.y0, e.y1, e.mat, e.side], [15000, 18000, -10000, -1000, "asfalt", "s"]); assert.deepEqual([r.m.site.udhuse[0].tag, r.m.site.udhuse[0].farve], ["flat", "#445566"]);
  assert.ok(r.m.site.elementer.some((q) => q.id === "min")); const igen = udeTilTegning(r.m, ude.slice(0, 1)).m; assert.equal(omgOf(igen).ting.length, 1); assert.deepEqual(igen.site.elementer.map((q) => q.id), ["min"]);
  const drejet = udeTilTegning(model(Math.PI), ude).m, d = drejet.site.elementer.find((q) => q.type === "indkoersel"); assert.deepEqual([d.x0, d.x1, d.y0, d.y1, d.side], [-4000, -1000, 9000, 18000, "n"]);
});
test("Plan: træer, hæk, garage og terrasse kan flyttes, rettes og slettes", () => {
  let m = udeTilTegning(model(), [{ type: "Træ", ring: [[X - 2, Y + 8], [X + 2, Y + 8], [X + 2, Y + 12], [X - 2, Y + 12]] }]).m; const id = omgOf(m).ting[0].id; assert.equal(tingIPlan(m).length, 1); assert.match(tingSVG(m, 20, id), new RegExp(`data-ting="${id}"`));
  m = flytUde(m, { ting: id }, [1000, 15000]); assert.deepEqual(stedAf(m, { ting: id }), [1000, 15000]); m = retUde(m, { ting: id }, "type", "busk"); assert.equal(omgOf(m).ting[0].t, "busk"); assert.match(udePanel(m, { ting: id }), /Busk/);
  m = flytUde(m, { udhus: 0 }, [30000, 3000]); assert.deepEqual(stedAf(m, { udhus: 0 }), [30000, 3000]); m = retUde(m, { udhus: 0 }, "type", "Carport"); assert.equal(m.site.udhuse[0].type, "Carport"); m = retUde(m, { udhus: 0 }, "stoerre"); assert.equal(m.site.udhuse[0].areal, 40);
  m = retUde(m, { site: "min" }, "mat", "skifer"); assert.equal(m.site.elementer[0].mat, "skifer"); m = retUde(m, { site: "min" }, "bredde", 5000); assert.equal(m.site.elementer[0].x1 - m.site.elementer[0].x0, 5000); assert.match(udePanel(m, { site: "min" }), /Belægning/);
  m = sletUde(sletUde(m, { ting: id }), { udhus: 0 }); assert.equal(omgOf(m).ting.length + m.site.udhuse.length, 0); assert.equal(udePanel(m, { udhus: 0 }), "");
});
test("garage og skur findes på fotoet uden kortdata; terrasse, vej og indkørsel er ikke bygninger", () => {
  const b = luftbillede({ ...HAVEN, S }), F = [0, 1, 2].map((i) => b.facit(i).map(tilUtm)), img = { data: b.data, S, E: edgeMap(b.data, S) }, t0 = performance.now(), L = findBygninger({ img, mpp, tilPx, tilUtm, hus: F[0], grund: G });
  assert.ok(L.some((q) => overlap(q.ring, F[1]) > 0.75), "garagen: " + JSON.stringify(L.map((q) => ringMid(q.ring).map((v, i) => Math.round(v - [X, Y][i]))))); assert.ok(L.some((q) => overlap(q.ring, F[2]) > 0.6), "skuret"); assert.equal(L.length, 2); assert.ok(performance.now() - t0 < 4000);
});
test("flyttes grunden, følger det fra fotoet med", async () => {
  const { flytFoto } = await import("../site-attach.js"), m = { site: { elementer: [{ foto: true, x0: 0, y0: 0, x1: 10, y1: 20 }, { x0: 1, y0: 1, x1: 2, y1: 2 }] }, omg: { ting: [{ foto: true, t: "haek", x: 5, y: 0, r: 0 }, { t: "trae", x: 1, y: 1 }] } }, r = flytFoto(m, ([x, y]) => [0 - y, x], 90);
  assert.deepEqual(r.elementer[0], { foto: true, x0: -20, y0: 0, x1: 0, y1: 10 }); assert.deepEqual([r.omg.ting[0].y, r.omg.ting[0].r, r.omg.ting[1].x], [5, 90, 1]); assert.equal(flytFoto({}, (p) => p).omg, null);
});
