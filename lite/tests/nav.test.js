// Navigatoren: reglerne for tilbage, frem og "Gå til" (nav.js) uden browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as N from "../nav.js";

const lab = (sek, pid, del) => ({ k: "lab", sek, ...(pid ? { pid } : {}), ...(del ? { del } : {}) });
const gaa = (H, ...S) => S.reduce((h, s) => N.her(h, s).H, H);
const sti = (H) => H.l.map((x) => N.noegle(x.s));

test("samme sted to gange er ét trin, og et nyt sted er ét skridt frem", () => {
  const H = gaa(N.ny(), { k: "side", t: "home" }, lab("oversigt"), lab("oversigt"), lab("model", "p1"));
  assert.deepEqual(sti(H), ["side:home", "lab:oversigt:", "lab:model:p1"]); assert.equal(H.pos, 2);
  assert.equal(N.her(H, lab("model", "p1")).hvad, "samme"); assert.ok(N.kanTilbage(H) && !N.kanFrem(H));
});
test("den første del er et skridt; at skifte del eller slippe den er ikke", () => {
  let H = gaa(N.ny(), lab("model", "p1"), lab("model", "p1", "a"), lab("model", "p1", "b")); assert.deepEqual(sti(H), ["lab:model:p1", "lab:model:p1#b"]);
  H = gaa(H, lab("model", "p1")); assert.equal(H.l.length, 2);
  const r = N.til(H, H.l[0].id); assert.equal(r.igen, 0);   // først i listen: intet at springe videre til
  const H2 = gaa(N.ny(), lab("oversigt"), lab("model", "p1"), lab("model", "p1", "a"), lab("model", "p1")), r2 = N.til(H2, H2.l[1].id); assert.equal(r2.igen, -1);   // samme sted: spring videre, så tilbage altid flytter én
});
test("et vindue i et univers er sit eget skridt", () => {
  const u = (id, win) => ({ k: "univ", id, ...(win ? { win } : {}) }), H = gaa(N.ny(), u("beregn"), u("beregn", "beton"), u("beregn", "tag")); assert.deepEqual(sti(H), ["univ:beregn", "univ:beregn#tag"]); assert.equal(N.til(H, H.l[0].id).sted.s.id, "beregn");
});
test("går man et nyt sted hen efter tilbage, forsvinder det, der lå foran", () => {
  let H = gaa(N.ny(), { k: "side", t: "home" }, lab("oversigt"), lab("ny")); H = N.til(H, H.l[1].id).H; assert.ok(N.kanFrem(H)); H = gaa(H, lab("materialer")); assert.deepEqual(sti(H), ["side:home", "lab:oversigt:", "lab:materialer:"]);
});
test("stille opdaterer trinnet, når et sted er åbnet fra historikken", () => {
  const H = gaa(N.ny(), lab("oversigt"), lab("model", "slettet")), r = N.her(H, lab("oversigt"), { stille: true }); assert.equal(r.hvad, "skift"); assert.equal(r.H.l.length, 2);
});
test("listen har et loft, og numrene bruges aldrig igen", () => {
  let H = N.ny(); for (let i = 0; i < 200; i++) H = gaa(H, { k: "side", t: `s${i}` }); assert.equal(H.l.length, N.MAKS); assert.equal(H.pos, N.MAKS - 1); assert.equal(new Set(H.l.map((x) => x.id)).size, N.MAKS); assert.equal(N.nu(H).s.t, "s199");
});
test("rulning huskes pr. sted, og hukommelsen overlever en genindlæsning, men ikke skrald", () => {
  let H = N.rul(gaa(N.ny(), { k: "side", t: "home" }), 420); H = gaa(H, lab("oversigt")); assert.equal(N.til(H, H.l[0].id).sted.y, 420);
  const G = N.hent(JSON.stringify({ l: H.l }), H.l[1].id); assert.equal(G.pos, 1); assert.ok(G.n > H.l[1].id);
  for (const t of ["", "{", "null", '{"l":[{"id":1,"s":{"k":"ond"}}]}']) assert.deepEqual(N.hent(t, 1), N.ny());
});
test("seneste steder er forskellige og uden det, man står på", () => {
  const H = gaa(N.ny(), { k: "side", t: "home" }, lab("model", "p1", "a"), { k: "univ", id: "biz" }, lab("model", "p1"), lab("oversigt")); assert.deepEqual(N.seneste(H).map(N.grund), ["lab:model:p1", "univ:biz", "side:home"]);
});
test("søgning: danske bogstaver, alle ord, begyndelsen først, og skjulte grupper kommer frem", () => {
  const G = [{ navn: "Sider", vis: 1, punkter: [{ t: "3D-model" }, { t: "Tegninger", u: "Samling og snit" }] }, { navn: "Dele", vis: 0, punkter: [{ t: "Øverste skrue" }, { t: "Snitplade" }] }];
  assert.deepEqual(N.soeg(G, "").map((g) => g.punkter.length), [1]); assert.equal(N.soeg(G, "overste")[0].punkter[0].t, "Øverste skrue");
  const r = N.soeg(G, "snit"); assert.equal(r[0].navn, "Dele"); assert.equal(r[1].punkter[0].t, "Tegninger"); assert.deepEqual(N.soeg(G, "findes ikke"), []);
});
