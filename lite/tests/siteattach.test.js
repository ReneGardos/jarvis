import test from "node:test";
import assert from "node:assert/strict";
import { skelNote, stilVed, attachSite, outbuildingModel, buildingName } from "../site-attach.js";
import { traceToModel } from "../plan-trace.js";
import { HUS } from "./plantrace.test.js";
import { bygObjekt } from "../objekt.js";
import { validateModel, bounds } from "../cad.js";

const hus = () => traceToModel(HUS, { aspect: 1300 / 1390, furnish: false });
// Et adresseopslag: hus 14 × 8 m på en grund 30 × 25 m med et skur i hjørnet (UTM-meter)
const ring = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const dossier = (W = 14, D = 8) => ({ adresse: { adresse: "Testvej 1, 7430 Ikast", x: 500007, y: 6200004 }, bbr: { boligareal: W * D, etager: 1 }, matrikel: { grundareal: 750, omrids: ring(499990, 6199990, 500020, 6200015) },
  fodaftryk: { hus: { ring: ring(500000, 6200000, 500000 + W, 6200000 + D), areal: W * D }, udhuse: [{ ring: ring(499992, 6199992, 499996, 6199995), areal: 12, type: "Skur" }] }, deleTyper: { 0: "Skur" } });

test("adresse på en optegnet tegning: grund og udhus lægges om huset uden at røre væggene", () => {
  const m = hus(), r = attachSite(m, dossier()); assert.ok(!r.fejl, r.fejl);
  assert.deepEqual(r.m.walls, m.walls); assert.match(r.tekst, /Testvej 1.* grunden \(750 m²\) og 1 udhus/); assert.ok(validateModel(r.m).ok);
  const b = bounds(m), g = r.m.site.grundPts, gx = g.map((p) => p[0]), gy = g.map((p) => p[1]);
  assert.equal(g.length, 4); assert.ok(Math.min(...gx) < b.minX && Math.max(...gx) > b.maxX && Math.min(...gy) < b.minY && Math.max(...gy) > b.maxY, "huset ligger inde på grunden");
  assert.ok(Math.abs(Math.max(...gx) - Math.min(...gx) - 30000) < 600, "grunden er 30 m bred"); assert.equal(r.m.site.udhuse.length, 1); assert.ok(r.m.site.udhuse[0].pts.length >= 4);
  assert.ok(r.m.site.frame, "nord følger kortet, når tegningen ikke er drejet"); assert.doesNotMatch(r.noter.join(" "), /drejet/);
});
test("står det tegnede hus på højkant i forhold til kortet, drejes grunden – og nord loves ikke", () => {
  const box = (W, D) => ({ wallHeight: 2500, walls: [[0, 0, W, 0], [W, 0, W, D], [W, D, 0, D], [0, D, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] })) });
  const r = attachSite(box(8000, 14000), dossier()); assert.ok(!r.fejl, r.fejl); const g = r.m.site.grundPts, gx = g.map((p) => p[0]);
  assert.ok(Math.abs(Math.max(...gx) - Math.min(...gx) - 25000) < 600, "grunden er drejet: 25 m i bredden"); assert.equal(r.m.site.frame, undefined); assert.match(r.noter.join(" "), /drejet en kvart omgang/);
  assert.ok(attachSite(box(14000, 8000), dossier()).m.site.frame);
});
test("uden tegning eller uden kortdata siges det ligeud", () => {
  assert.match(attachSite({ walls: [] }, dossier()).fejl, /ingen tegning/); assert.match(attachSite(hus(), { adresse: { adresse: "x" }, bbr: { boligareal: 100 } }).fejl || "", /grund|bruges/);
});
test("et udhus fra kortet bliver sin egen lille plantegning", () => {
  const r = attachSite(hus(), dossier()), u = outbuildingModel(r.m.site.udhuse[0], 1); assert.ok(u); assert.ok(validateModel(u).ok);
  assert.equal(u.walls.length, 4); assert.equal(u.walls.flatMap((w) => w.openings).length, 1); assert.match(u.labels[0].text, /Skur/); assert.equal(Math.min(...u.walls.map((w) => Math.min(w.x1, w.x2))), 0);
  assert.equal(outbuildingModel({ pts: [[0, 0]] }), null); assert.equal(outbuildingModel({ type: "Garage", pts: [[0, 0], [6000, 0], [6000, 3500], [0, 3500]] }).walls.flatMap((w) => w.openings)[0].width, 2400);
});

test("naboernes bygninger bliver ikke til anekser: kun bygninger inden for skellet – eller tæt på huset, når skellet mangler", () => {
  const d = dossier(); const nabo = (x, y) => ({ ring: ring(x, y, x + 6, y + 5), areal: 30, type: "Anneks" });
  d.fodaftryk.udhuse.push(nabo(500040, 6200000), nabo(499960, 6200005), nabo(500005, 6200040), nabo(500003, 6199960), nabo(500045, 6200030)); d.deleTyper = { 0: "Skur", 1: "Anneks", 2: "Anneks", 3: "Anneks", 4: "Anneks", 5: "Anneks" };
  const r = attachSite(hus(), d); assert.ok(!r.fejl, r.fejl); assert.equal(r.m.site.udhuse.length, 1, "kun skuret på grunden"); assert.match(r.noter.join(" "), /5 bygninger i nærheden er udeladt, fordi de ligger uden for skellet/);
  const uden = { ...d, matrikel: { grundareal: null, omrids: [] } }, r2 = attachSite(hus(), uden); assert.ok(!r2.fejl, r2.fejl); assert.equal(r2.m.site.grundPts, undefined);
  assert.ok(r2.m.site.udhuse.length <= 3 && r2.m.site.udhuse.length >= 1, "højst tre, tæt på huset: " + r2.m.site.udhuse.length); assert.match(r2.noter.join(" "), /grundens skel/); assert.match(r2.noter.join(" "), /sandsynligvis er naboens/);
  const kunNaboer = { ...uden, fodaftryk: { ...d.fodaftryk, udhuse: [nabo(500060, 6200000)] }, deleTyper: { 0: "Anneks" } }; { const q = attachSite(hus(), kunNaboer); assert.ok(!q.fejl && !q.m.site.udhuse); assert.match(q.noter.join(" "), /ingen udhuse/); }
});

test("bygninger får et navn, der siger noget: skur, udhus, garage – ikke seks gange \"Anneks\"", () => {
  const sq = (w, d) => [[0, 0], [w, 0], [w, d], [0, d]];
  assert.equal(buildingName({ type: "Anneks", areal: 9, pts: sq(3000, 3000) }), "Skur"); assert.equal(buildingName({ type: "Bygning", areal: 16, pts: sq(4000, 4000) }), "Udhus");
  assert.equal(buildingName({ type: "Anneks", areal: 36, pts: sq(6000, 6000) }), "Garage"); assert.equal(buildingName({ type: "Anneks", areal: 70, pts: sq(10000, 7000) }), "Anneks"); assert.equal(buildingName({ type: "carport", areal: 20, pts: sq(5000, 4000) }), "Carport");
  const d = dossier(); d.fodaftryk.udhuse = [{ ring: ring(499992, 6199992, 499995, 6199995), areal: 9, type: "Anneks" }, { ring: ring(500016, 6200010, 500019, 6200013), areal: 9, type: "Anneks" }]; d.deleTyper = { 0: "Anneks", 1: "Anneks" };
  assert.deepEqual(attachSite(hus(), d).m.site.udhuse.map((u) => u.type), ["Skur 1", "Skur 2"]);
});

test("carport på en adresse: huset hentes ind, og carporten står ved siden af det inden for skellet", () => {
  const cp = bygObjekt({ type: "carport", slags: "ude", maal: { b: 3500, d: 6000 }, t: "carport", navn: "Carport" }), m = cp.m || cp, r = attachSite(m, dossier()); assert.ok(!r.fejl, r.fejl); assert.deepEqual(r.m.walls, m.walls); assert.ok(r.valg);
  const hus2 = r.m.site.udhuse.find((u) => u.hus), xs = hus2.pts.map((p) => p[0]), ys = hus2.pts.map((p) => p[1]); assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 14000) < 500 && Math.abs(Math.max(...ys) - Math.min(...ys) - 8000) < 500);
  const b = bounds(m); for (const side of ["oest", "vest", "syd", "nord", ""]) { const q = stilVed(r.m, side), h = q.m.site.udhuse.find((u) => u.hus).pts, X = h.map((p) => p[0]), Y = h.map((p) => p[1]); const gap = Math.max(Math.min(...X) - b.maxX, b.minX - Math.max(...X), Math.min(...Y) - b.maxY, b.minY - Math.max(...Y)); assert.ok(gap > 800 && gap < 1100, `${side}: ${gap}`); if (side) assert.equal(q.side, side); }
  assert.doesNotMatch(r.noter.join(" "), /ud over skellet/);
});
test("uden Datafordeler-nøgle kommer huset stadig med, og den rigtige årsag siges", () => {
  const d = { ...dossier(), matrikel: null, fejl: { mat: "Naboernes salgspriser kræver adgang til Datafordeleren: …" } }, m = bygObjekt({ type: "carport", slags: "ude", maal: {}, t: "carport", navn: "Carport" }), r = attachSite(m.m || m, d);
  assert.ok(!r.fejl && r.m.site.udhuse[0].hus && !r.m.site.grundPts); assert.match(r.noter.join(" "), /ikke har en nøgle/); assert.match(skelNote({ fejl: { mat: "… (HTTP 401) …" } }), /afviste nøglen/);
  const uden = attachSite(m.m || m, { ...d, fodaftryk: { hus: null, udhuse: [] } }); assert.ok(!uden.fejl); assert.equal(uden.m.site.adresse, "Testvej 1, 7430 Ikast");
});
