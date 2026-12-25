import test from "node:test";
import assert from "node:assert/strict";
import { luftbillede, EKSEMPEL, GRAA, LYS, TEGL } from "./luftbillede.js";
import { edgeMap, snapMark, snapTap, fitRing, nudgeRing, moveCorner, moveSide, overlap, ringArea } from "../luft-snap.js";
import { autoValg, kortBygninger, fordel, dossierMed, grundModel, arkRamme, holdPaaArk, fotoMatrix, udsnit, afstand, maal } from "../luft-model.js";
import { attachSite } from "../site-attach.js";
import { houseFromDossier } from "../ejendom.js";
import { validateModel, bounds } from "../cad.js";

const billede = (sc) => { const b = luftbillede(sc); return { ...b, img: { data: b.data, S: b.S, E: edgeMap(b.data, b.S) } }; };
const kasse = (f, [a, b, c, d]) => { const xs = f.map((p) => p[0]), ys = f.map((p) => p[1]), x0 = Math.min(...xs) + a, y0 = Math.min(...ys) + b, x1 = Math.max(...xs) + c, y1 = Math.max(...ys) + d; return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };

test("en løs markering rettes ind efter taget – også når huset ligger skævt, og markeringen er for stor eller for lille", () => {
  const b = billede(EKSEMPEL);
  for (const i of [0, 1]) for (const j of [[-12, -9, 15, 10], [-25, -20, 25, 22], [10, 8, -10, -8]]) {
    const f = b.facit(i), box = kasse(f, j), r = snapMark(b.img, b.mpp, box);
    assert.equal(r.rettet, true); assert.ok(overlap(r.ring, f) > 0.93, `bygning ${i}: overlap ${overlap(r.ring, f).toFixed(2)} (markeringen selv: ${overlap(box, f).toFixed(2)})`);
  }
});
test("skyggen kommer ikke med, og et saddeltag bliver ikke til kun den ene tagflade", () => {
  const b = billede({ huse: [{ x: 38, y: 40, l: 14, b: 8, deg: -12, farve: GRAA }], vej: [60, 66] }), r = snapMark(b.img, b.mpp, kasse(b.facit(0), [-12, -9, 15, 10]));
  assert.ok(overlap(r.ring, b.facit(0)) > 0.93); const m2 = ringArea(r.ring) * b.mpp ** 2; assert.ok(Math.abs(m2 - 112) < 7, `${m2.toFixed(0)} m² mod 112`);
});
test("et tryk på taget finder bygningen; et tryk på græsset finder ingenting", () => {
  const b = billede(EKSEMPEL); EKSEMPEL.huse.forEach((h, i) => { const r = snapTap(b.img, b.mpp, [h.x / b.mpp + 6, h.y / b.mpp - 7]); assert.ok(r, `bygning ${i} blev ikke fundet`); assert.ok(overlap(r.ring, b.facit(i)) > 0.88, `bygning ${i}`); });
  assert.equal(snapTap(b.img, b.mpp, [90, 560]), null);
});
test("markering på bart græs ændres ikke – der loves ingen bygning", () => {
  const b = billede({ huse: [{ x: 60, y: 60, l: 8, b: 6, deg: 0, farve: LYS, flad: true }] }), box = [[100, 100], [220, 100], [220, 200], [100, 200]], r = snapMark(b.img, b.mpp, box);
  assert.equal(r.rettet, false); assert.deepEqual(r.ring, box);
});
test("Ret ind flytter et skævt omrids på plads, og kun den side, man slap, flyttes ved træk", () => {
  const b = billede({ huse: [{ x: 40, y: 40, l: 15, b: 9, deg: 10, farve: TEGL }] }), f = b.facit(0), skaev = f.map(([x, y]) => [x + 7, y - 6]);
  assert.ok(overlap(skaev, f) < 0.87); assert.ok(overlap(fitRing(b.img.E, skaev, 1.6 / b.mpp), f) > 0.96);
  const ud = moveSide(f, 1, 5, 1), ret = nudgeRing(b.img.E, ud, 8, [1]); assert.ok(overlap(ret, f) > overlap(ud, f)); assert.ok(overlap(ret, f) > 0.97);
});
test("træk i hjørne og side holder de rette vinkler", () => {
  const r = [[0, 0], [100, 0], [100, 60], [0, 60]]; assert.deepEqual(moveCorner(r, 2, [120, 80]).map((p) => p.map(Math.round)), [[0, 0], [120, 0], [120, 80], [0, 80]]);
  assert.deepEqual(moveSide(r, 0, 9, -10).map((p) => p.map(Math.round)), [[0, -10], [100, -10], [100, 60], [0, 60]]); assert.deepEqual(r[0], [0, 0]);
});

// Et adresseopslag i UTM: hus 14 × 8 m, garage, nabo uden for skellet
const X = 500000, Y = 6200000, R = (x0, y0, x1, y1) => [[X + x0, Y + y0], [X + x1, Y + y0], [X + x1, Y + y1], [X + x0, Y + y1]];
const opslag = () => ({ adresse: { adresse: "Testvej 1, 7430 Ikast", x: X + 7, y: Y - 8 }, bygninger: [{ bolig_m2: 112, bebygget_m2: 112, etager: 1, opfoert: 1975 }], matrikel: { grundareal: 760, omrids: R(-10, -12, 24, 18) },
  fodaftryk: { hus: { ring: R(0, 0, 14, 8), areal: 112 }, udhuse: [{ ring: R(17, 0, 22, 6), areal: 30, type: "Garage" }, { ring: R(40, 0, 50, 8), areal: 80, type: "Bygning" }] } });

test("Find selv: huset og garagen på grunden tages med – naboens hus gør ikke", () => {
  const v = autoValg(opslag()); assert.deepEqual(v.map((x) => x.type), ["Hus", "Garage"]); assert.equal(kortBygninger(opslag()).length, 3);
  const uden = { ...opslag(), matrikel: null }; assert.deepEqual(autoValg(uden).map((x) => x.type), ["Hus", "Garage"], "uden skel: kun bygninger tæt på huset");
  assert.deepEqual(autoValg({ adresse: { x: X, y: Y } }), []);
});
test("flere valgte: sammenbyggede huse bliver ét, et hus for sig selv bliver anneks", () => {
  const f = fordel([{ ring: R(0, 0, 14, 8), type: "Hus" }, { ring: R(14, 0, 20, 5), type: "Hus" }, { ring: R(30, 0, 36, 6), type: "Hus" }, { ring: R(0, 20, 3, 23), type: "Skur" }]);
  assert.ok(Math.abs(ringArea(f.hus) - 142) < 2, `${ringArea(f.hus)}`); assert.deepEqual(f.udhuse.map((u) => u.type), ["Anneks", "Skur"]); assert.match(f.noter.join(" "), /lagt sammen.*anneks/);
  assert.equal(fordel([{ ring: R(0, 0, 5, 5), type: "Garage" }]).hus, null); assert.equal(afstand(R(0, 0, 4, 4), R(7, 0, 9, 4)), 3); assert.equal(maal(R(0, 0, 14, 8)), "14 × 8 m");
});
test("det omrids, man har valgt på fotoet, bliver til huset – i de rigtige mål og på grunden", () => {
  const { d } = dossierMed(opslag(), [{ ring: R(0, 0, 16, 9), type: "Hus" }, { ring: R(17, 0, 22, 6), type: "Carport" }], opslag().matrikel.omrids), { model: m } = houseFromDossier(d);
  assert.ok(validateModel(m).ok, JSON.stringify(validateModel(m))); const b = bounds({ walls: m.walls.filter((w) => w.type !== "int") }), t = m.walls.find((w) => w.type === "ext").thickness;
  assert.ok(Math.abs(b.w + t - 16000) < 250 && Math.abs(b.d + t - 9000) < 250, `${b.w + t} × ${b.d + t}`); assert.deepEqual(m.site.udhuse.map((u) => u.type), ["Carport"]); assert.equal(m.site.grundPts.length, 4); assert.equal(m.site.grund, 760);
});
test("grund tegnet i hånden bruges, når matriklen mangler", () => {
  const { d } = dossierMed({ ...opslag(), matrikel: null }, [{ ring: R(0, 0, 14, 8), type: "Hus" }], R(-5, -5, 20, 15)); assert.equal(d.matrikel.grundareal, 500); assert.equal(houseFromDossier(d).model.site.grundPts.length, 4);
  assert.equal(dossierMed(opslag(), [{ ring: R(0, 0, 14, 8), type: "Hus" }], null).d.matrikel.omrids, null, "fravalgt grund kommer ikke med");
});
test("tom tegning på grunden: skel og bygninger ligger rigtigt, og der er ingen vægge", () => {
  const m = grundModel(opslag(), [{ ring: R(0, 0, 14, 8), type: "Hus" }], opslag().matrikel.omrids); assert.deepEqual(m.walls, []); assert.equal(m.site.udhuse[0].type, "Eksisterende hus");
  const a = arkRamme(m); assert.deepEqual([a.w, a.d], [34000, 30000]); assert.ok(a.minX >= 0 && a.minX < 100 && a.minY >= 0 && a.minY < 100);
  assert.deepEqual(m.site.udhuse[0].pts.map((p) => p.map((v) => Math.round(v / 100))).sort((p, q) => p[0] - q[0] || p[1] - q[1]), [[100, 120], [100, 200], [240, 120], [240, 200]]);
  assert.equal(grundModel(opslag(), [], null), null); assert.equal(arkRamme({ site: {} }), null);
});
test("arket er grunden: man kan ikke zoome eller rulle væk fra den", () => {
  const ark = { minX: 0, minY: 0, w: 30000, d: 20000 };
  const ud = holdPaaArk({ x: -200000, y: -200000, w: 400000, h: 400000 }, ark); assert.ok(ud.w <= 30000 * 1.35 + 1); assert.ok(ud.x + ud.w / 2 >= 0 && ud.x + ud.w / 2 <= 30000);
  const vaek = holdPaaArk({ x: 90000, y: -5000, w: 10000, h: 8000 }, ark); assert.equal(vaek.w, 10000); assert.equal(vaek.x + 5000, 30000);
  const inde = { x: 5000, y: -15000, w: 10000, h: 8000 }; assert.equal(holdPaaArk(inde, ark), inde);
});
test("luftfotoet ligger præcist under tegningen – også når grunden drejes om en tegning på tværs", () => {
  const d = dossierMed(opslag(), [{ ring: R(0, 0, 14, 8), type: "Hus" }], opslag().matrikel.omrids).d, bbox = [X - 40, Y - 40, X + 40, Y + 40], S = 800;
  const paa = (f, [ux, uy]) => { const [a, b, c, e, tx, ty] = fotoMatrix(f, bbox, S), px = (ux - bbox[0]) / 0.1, py = (bbox[3] - uy) / 0.1; return [a * px + c * py + tx, -(b * px + e * py + ty)]; };
  const tjek = (site, f) => opslag().matrikel.omrids.forEach((u) => { const q = paa(f, u); assert.ok(site.grundPts.some((g) => Math.hypot(g[0] - q[0], g[1] - q[1]) < 5), `hjørnet ligger ved ${q.map(Math.round)}, skellet er ${JSON.stringify(site.grundPts)}`); });
  const m = houseFromDossier(d).model; tjek(m.site, m.site.frame);
  const box = (W, D) => ({ wallHeight: 2500, walls: [[0, 0, W, 0], [W, 0, W, D], [W, D, 0, D], [0, D, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] })) });
  const paaTvaers = attachSite(box(8000, 14000), d).m.site; assert.equal(paaTvaers.frame, undefined); tjek(paaTvaers, paaTvaers.fotoFrame); const lige = attachSite(box(14000, 8000), d).m.site; tjek(lige, lige.frame);
  const g = grundModel(opslag(), [], opslag().matrikel.omrids); tjek(g.site, g.site.frame);
});
test("fotoets udsnit følger grunden, men en mark giver ikke et ulæseligt foto", () => {
  const u = udsnit(opslag()); assert.deepEqual([u.x, u.y, u.r], [X + 7, Y + 3, 28]); assert.equal(udsnit({ ...opslag(), matrikel: null }).r, 40); assert.equal(udsnit({ ...opslag(), matrikel: { omrids: R(0, 0, 400, 300) } }).r, 60);
});
