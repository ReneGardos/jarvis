import test from "node:test";
import assert from "node:assert/strict";
import { decodeHeights } from "../dsm.js";
import { hoejdeAf, klip, maalHoejde, medNaboer, nabohuse, NABOHOEJDE } from "../naboer.js";
import { andreBygninger, autoValg, dossierMed } from "../luft-model.js";
import { houseFromDossier } from "../ejendom.js";
import { attachSite } from "../site-attach.js";
import { situationsplanSVG } from "../situationsplan.js";
import { validateModel, bounds } from "../cad.js";
import * as A from "../analyse.js";

const ring = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], drej = (P, v) => P.map(([x, y]) => { const a = x - 500007, b = y - 6200004, c = Math.cos(v), s = Math.sin(v); return [500007 + a * c - b * s, 6200004 + a * s + b * c]; });
// Hus 14 × 8 m, skur på grunden, ét nabohus 6 m syd for huset og ét 10 m mod nord. v drejer det hele.
export const opslag = (v = 0) => { const R = (...a) => drej(ring(...a), v), n = (r, areal) => ({ ring: r, areal, type: "Bygning" }); return { adresse: { adresse: "Testvej 1, 7430 Ikast", x: 500007, y: 6200004 }, bbr: { boligareal: 112, etager: 1 }, matrikel: { grundareal: 750, omrids: R(499990, 6199995, 500020, 6200016) },
  fodaftryk: { hus: { ring: R(500000, 6200000, 500014, 6200008), areal: 112 }, udhuse: [n(R(499992, 6200011, 499996, 6200014), 12), n(R(499999, 6199984, 500015, 6199994), 160), n(R(500000, 6200018, 500014, 6200027), 126), n(R(500007, 6200200, 500017, 6200208), 80)] }, deleTyper: { 0: "Skur" } }; };
const tegn = (v = 0) => { const d = opslag(v), valgte = autoValg(d), { d: n } = dossierMed(d, valgte, d.matrikel.omrids), m = houseFromDossier(n).model; return { d, m, x: medNaboer(m, andreBygninger(d, valgte, d.matrikel.omrids)) }; };

test("nabohusene fra kortet kommer med på den rigtige plads – også når huset ligger skævt på kortet", () => {
  for (const v of [0, 0.3, -0.6]) { const { m, x } = tegn(v), b = bounds(x); assert.equal(m.site.naboer, undefined); assert.equal(x.site.naboer.length, 2, "skuret er husets eget, og huset 200 m væk er for langt fra"); assert.ok(validateModel(x).ok);
    const af = (n) => { const X = n.pts.map((p) => p[0]), Y = n.pts.map((p) => p[1]); return { x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y), a: n.areal }; }, syd = x.site.naboer.map(af).find((q) => q.a === 160), nord = x.site.naboer.map(af).find((q) => q.a === 126);
    assert.ok(Math.abs(b.minY - syd.y1 - 6000) < 700, `6 m syd for huset (${v}): ${b.minY - syd.y1}`); assert.ok(Math.abs(nord.y0 - b.maxY - 10000) < 700, `10 m nord (${v}): ${nord.y0 - b.maxY}`); assert.ok(Math.abs(syd.x1 - syd.x0 - 16000) < 5); }
  assert.equal(medNaboer({ walls: [] }, [ring(0, 0, 9, 9)]).site, undefined);
});
test("sættes adressen på en færdig tegning på tværs af kortet, drejes naboerne med", () => {
  const box = (W, D) => ({ wallHeight: 2500, walls: [[0, 0, W, 0], [W, 0, W, D], [W, D, 0, D], [0, D, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] })) }), d = opslag(), valgte = autoValg(d);
  for (const m0 of [box(14000, 8000), box(8000, 14000)]) { const { d: n } = dossierMed(d, valgte, d.matrikel.omrids), m = medNaboer(attachSite(m0, n).m, andreBygninger(d, valgte, d.matrikel.omrids)); assert.equal(m.site.naboer.length, 2); const g = m.site.grundPts, mid = (P) => [0, 1].map((i) => P.reduce((s, p) => s + p[i], 0) / P.length), gm = mid(g), s = mid(m.site.naboer.find((q) => q.areal === 160).pts), D = Math.hypot(s[0] - gm[0], s[1] - gm[1]); assert.ok(Math.abs(D - Math.hypot(2, 16.5) * 1000) < 700, `afstand fra grundens midte: ${D}`); assert.ok(!m.site.naboer.some((q) => { const c = mid(q.pts); return c[0] > Math.min(...g.map((p) => p[0])) && c[0] < Math.max(...g.map((p) => p[0])) && c[1] > Math.min(...g.map((p) => p[1])) && c[1] < Math.max(...g.map((p) => p[1])); }), "uden for grunden"); }
});
test("et højt hus mod syd tager sol og lys, et hus mod nord gør ikke solen mindre", () => {
  const { m, x } = tegn(), aaben = { omgivelser: "aaben" }, uden = { ...m, analyse: aaben }, kun = (areal, h) => ({ ...x, site: { ...x.site, naboer: x.site.naboer.filter((q) => q.areal === areal) }, analyse: { ...aaben, nabohoejde: h } }), S = (q, dag = 355) => A.solplan(q, dag).have, L = (q) => A.dagslys(q, 0).rum.reduce((s, r) => s + r.median, 0);
  assert.ok(S(kun(160, "etage")) < S(uden) - 0.3); assert.ok(S(kun(160, "etage"), 80) < S(kun(160, "et"), 80)); assert.ok(L(kun(160, "etage")) < L(uden)); assert.ok(L(kun(160, "etage")) <= L(kun(160, "et")));
  assert.ok(Math.abs(A.solplan(kun(126, "et"), 355).rum.reduce((s, r) => s + r.timer, 0) - A.solplan(uden, 355).rum.reduce((s, r) => s + r.timer, 0)) < 0.3, "naboen mod nord tager ikke vintersolen i rummene");
});
test("nabohuse, man selv sætter ind, tæller med, og kortene viser dem", () => {
  const { x } = tegn(), m = { ...x, omg: { ting: [{ id: "a", t: "nabo", x: 5000, y: -14000, r: 90, s: 1 }, { id: "b", t: "blok", x: 30000, y: 0, h: 5 }, { id: "c", t: "bil", x: 0, y: 0 }] } }, N = nabohuse(m); assert.equal(N.length, 4); const a = N[2]; assert.ok(Math.abs(Math.max(...a.pts.map((p) => p[0])) - Math.min(...a.pts.map((p) => p[0])) - 8200) < 3, "drejet 90 grader"); assert.equal(N[3].h, 16000);
  assert.equal(hoejdeAf(m), "et"); assert.equal(N[0].h, NABOHOEJDE.et.h); assert.equal(A.omgOf(m), A.OMGIVELSER.villa); const s = situationsplanSVG(x); assert.match(s, /Nabobygning fra kortet/); assert.ok(!/NaN|undefined/.test(s + A.solSVG(A.solplan(m, 80)))); assert.equal(klip([[0, 0], [10, 0], [10, 10], [0, 10]], { x0: 5, x1: 20, y0: 5, y1: 20 }).length, 4); assert.equal(klip([[0, 0], [1, 0], [1, 1]], { x0: 5, x1: 20, y0: 5, y1: 20 }).length, 0);
});
test("nabohusenes højde måles i højdemodellen, og kun huse uden måling får et skøn", () => {
  const d = opslag(0.3), valgte = autoValg(d), { d: n } = dossierMed(d, valgte, d.matrikel.omrids), m = houseFromDossier(n).model, R = andreBygninger(d, valgte, d.matrikel.omrids), N = 128, cell = 120 / N, bbox = [500007 - 60, 6200004 - 60, 500007 + 60, 6200004 + 60], inde = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }, syd = d.fodaftryk.udhuse[1].ring;
  const raa = Buffer.alloc(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (inde(syd, bbox[0] + (i + 0.5) * cell, bbox[3] - (j + 0.5) * cell)) raa[j * N + i] = 81; const g = decodeHeights({ dm: raa.toString("base64"), bbox, n: N });
  assert.equal(maalHoejde(g, syd), 8100); const x = medNaboer(m, R, g), a = x.site.naboer.find((q) => q.areal === 160), b = x.site.naboer.find((q) => q.areal === 126); assert.equal(a.h, 8100); assert.equal(b.h, undefined, "ingen bygning, da der blev målt"); assert.ok(!("ring" in a), "kortets punkter gemmes ikke to gange");
  const H = nabohuse({ ...x, analyse: { nabohoejde: "etage" } }); assert.deepEqual(H.map((q) => [q.h, q.maalt]).sort((p, q) => p[0] - q[0]), [[8100, true], [13000, false]]); assert.equal(maalHoejde(g, syd.map(([p, q]) => [p + 70, q])), null, "uden for målingen"); assert.equal(maalHoejde(null, syd), null);
});
