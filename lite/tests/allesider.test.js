import { test } from "node:test";
import assert from "node:assert/strict";
import { alleSider, siderArk, siderDXF, siderPdf, vilHaveSider } from "../alle-sider.js";
import { facadeAabninger, facadeProjekt, kote, spred, tegningsTjek, typeListe } from "../projekttegning.js";
import { husFraTekst } from "../arkitekt-ord.js";
import { objektFraTekst } from "../objekt.js";
import { applyOps } from "../cad-ops.js";
const hus = () => husFraTekst("Tegn et hus på 140 m² med tre værelser og et bad").m;
test("alle sider: oppefra, fire facader, tag og to snit", () => { const { sider, mangler } = alleSider(hus()); assert.deepEqual(sider.map((s) => s.id), ["plan0", "south", "east", "north", "west", "tag", "snit0", "snit1"]); assert.deepEqual(mangler, []); for (const s of sider) { assert.match(s.svg, /<svg/); assert.doesNotMatch(s.svg, /NaN|undefined/, s.id); } });
test("to etager giver to planer, og et rum inde vises med sine fire vægge", async () => { const to = applyOps(hus(), [{ op: "etager", antal: 2 }]).m; assert.equal(alleSider(to).sider.filter((s) => /^plan/.test(s.id)).length, 2); const bad = (await objektFraTekst("tegn et badeværelse på 2 x 3 m")).m, r = alleSider(bad); assert.equal(r.sider.length, 5); assert.match(siderDXF(bad), /EOF/); });
test("projekttegninger: 1:50, signaturer, typer og vægge med, og papiret passer til", async () => {
  const { ark, nej } = siderArk(hus()); assert.deepEqual(nej, []); const N = ark.map((a) => a.nr); assert.equal(new Set(N).size, N.length); for (const k of ["A-00", "A-10", "A-20", "A-23", "A-30", "A-40", "A-60", "A-70"]) assert.ok(N.includes(k), k);
  for (const a of ark.filter((q) => /^A-[123]/.test(q.nr))) assert.equal(a.skala, 50, a.titel); for (const a of ark) { assert.doesNotMatch(a.svg, /NaN|undefined|Infinity/, a.titel); assert.deepEqual([a.w, a.h], { A3: [420, 297], A2: [594, 420], A1: [841, 594] }[a.format]); }
  assert.equal(siderArk(hus(), { valgt: ["west"] }).ark.length, 1); const r = await siderPdf(hus()); const s = Buffer.from(r.pdf).toString("latin1"); assert.equal(s.slice(0, 4), "%PDF"); assert.match(s, /MediaBox \[0 0 1683\.78 1190\.55/);
  const to = siderArk(applyOps(hus(), [{ op: "etager", antal: 2 }]).m); assert.deepEqual(to.nej, []); assert.ok(to.ark.some((a) => a.nr === "A-11")); assert.ok(to.ark.every((a) => !/NaN|undefined/.test(a.svg)));
});
test("facade: målkæden går op, koter og mærker svarer til huset", () => {
  const m = hus(); for (const side of ["south", "east", "north", "west"]) { const O = facadeAabninger(m, side), s = facadeProjekt(m, side); for (const o of O) { assert.match(o.kode, /^[VD]\d+$/); assert.ok(s.includes(`>${o.kode}<`)); assert.ok(s.includes(kote(o.z1)), kote(o.z1)); } assert.ok(s.includes("±0,000") && s.includes("−0,150") && s.includes("+2,600 Murkrone")); }
  const alle = ["south", "east", "north", "west"].reduce((n, s) => n + facadeAabninger(m, s).length, 0), ude = m.walls.filter((w) => w.type !== "int").reduce((n, w) => n + (w.openings || []).length, 0); assert.equal(alle, ude, "hver åbning står på præcis én facade");
  const S = spred([{ z: 0 }, { z: 10 }, { z: 20 }], 100).map((q) => q.y); assert.ok(S[1] - S[0] >= 99 && S[2] - S[1] >= 99); assert.equal(typeListe(m).reduce((n, q) => n + q.count, 0), m.walls.reduce((n, w) => n + (w.openings || []).length, 0));
});
test("kontrollen siger ærligt, hvad der mangler, og hvad en fagperson skal gøre", () => { const T = tegningsTjek(hus()); assert.equal(T.find((q) => q.navn === "Skel og afstande").status, "mangler"); assert.equal(T.find((q) => q.navn === "Statik").status, "fagmand"); assert.equal(T.find((q) => q.navn === "Ydervæg").status, "ok"); });
test("DXF: én fil, hvor tegningerne ikke ligger oven i hinanden", () => {
  const t = siderDXF(hus()), l = t.split("\n"); assert.equal((t.match(/\nEOF/g) || []).length, 1); assert.equal((t.match(/ENTITIES/g) || []).length, 1); assert.doesNotMatch(t, /NaN|undefined/); for (const n of ["Oppefra", "Set fra syd", "Set fra nord", "Set fra vest", "Snit A-A", "Snit B-B"]) assert.ok(t.includes(n), n);
  // Hver tegnings streger holder sig inden for sit eget felt: titlerne står i stigende x på samme række med mindst facadens bredde imellem
  const T = []; for (let i = 0; i < l.length; i++) if (/^Set fra/.test(l[i])) T.push([+l[i - 6], +l[i - 4]]); assert.equal(T.length, 4); assert.equal(new Set(T.map((q) => q[1])).size, 1); for (let i = 1; i < 4; i++) assert.ok(T[i][0] - T[i - 1][0] > 8000);
});
test("forstår ønsket, og lader ændringer i fred", () => { for (const s of ["vis huset i 2D fra alle sider", "jeg vil have 2D tegningen", "hent alle facader som pdf", "få tegningen fra alle sider", "lav byggetegninger"]) assert.ok(vilHaveSider(s), s); for (const s of ["skift alle facader til træ med isolering", "flyt væggen", "tegn et hus på 120 m²", "sæt vinduer på alle sider"]) assert.ok(!vilHaveSider(s), s); });
