// Byg selv i træ: konstruktionerne, skærelisten, opskæringen, de nye ark og sproget.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "../lab-geo.js";
import { byg, SKABELONER } from "../lab-modeller.js";
import { BYG_SELV, LAGER, stykker } from "../lab-byg-selv.js";
import { adskil, kollisioner, samlevejledning } from "../lab-skil.js";
import { emneliste, opskaering, produktionsark, SAVSNIT, STAALLAGER, traedelark, traeliste, trinAf } from "../lab-produktion.js";
import { readFileSync } from "node:fs";
import { FRI_PROMPT, laesFri } from "../lab-ord.js";
import { tegningssaet } from "../lab-tegn.js";
import { KRAEVES, manglerNavne, vilLab } from "../lab-vil.js";
import { sheetsToPdf } from "../svg-pdf.js";
import { validateDXF } from "./dxfcheck.js";

const TYPER = Object.keys(BYG_SELV), S = Object.fromEntries(TYPER.map((t) => [t, byg(t, {})])), naer = (a, b, t = 1e-3) => assert.ok(Math.abs(a - b) <= Math.abs(b) * t + 1e-9, `${a} ≠ ${b}`);

test("alle seks konstruktioner: lukkede dele, ingen kollision, kan samles, og vægten stemmer", () => {
  assert.deepEqual(TYPER, ["terrasse", "carport", "pergola", "hegn", "hoejbed", "arbejdsbord"]);
  for (const [t, s] of Object.entries(S)) {
    assert.ok(SKABELONER[t], t); for (const d of Object.values(s.dele)) for (const l of d.legemer) assert.ok(G.lukket(l), `${t} ${d.id}`);
    assert.deepEqual(kollisioner(s), [], t); const A = adskil(s); assert.deepEqual(A.laast, [], t); assert.ok(samlevejledning(s, A).every((x) => !x.fejl), t);
    assert.equal(s.stykliste.reduce((a, r) => a + r.antal, 0), s.komp.length); naer(s.stykliste.reduce((a, r) => a + (r.samlet || 0), 0), s.masse);
    assert.ok(s.trin.length >= 3 && s.beslag.length >= 2, t); for (const [gr] of s.trin) assert.ok(s.komp.some((k) => k.gruppe === gr), `${t}: trin ${gr} har ingen dele`); assert.ok(s.komp.every((k) => s.trin.some(([gr]) => gr === k.gruppe)), `${t}: en del hører ikke til et trin`);
    for (const q of s.regn) { assert.ok(q.ind.length && q.formel && q.kilder.length && q.res, q.navn); assert.equal(q.status, "foreloebig"); }
    assert.ok(s.advarsler.some((a) => /fagperson/.test(a)), t);
  }
});
test("målene følger det, man beder om", () => {
  const t = byg("terrasse", { L: 6000, B: 4000, H: 800 }); naer(t.hi[0] - t.lo[0], 6000); naer(t.hi[1] - t.lo[1], 4000); naer(t.hi[2], 800); assert.ok(t.komp.some((k) => k.gruppe === "stolper"), "høj terrasse står på stolper"); assert.ok(!S.terrasse.komp.some((k) => k.gruppe === "stolper"), "lav terrasse ligger på fundamenterne");
  assert.ok(t.komp.filter((k) => k.gruppe === "braedder").every((k) => k.hi[0] - k.lo[0] <= 5400.01), "brædder over 5,4 m stødes over en strø");
  const c = byg("carport", { B: 3600, L: 6000, H: 2300 }), rem = c.komp.filter((k) => k.gruppe === "remme"), lav = Math.min(...rem.map((k) => k.lo[2])), hoej = Math.max(...rem.map((k) => k.lo[2])); naer(lav, 2300); naer(hoej - lav, (3600 - 120) / 40);   // fald 1:40
  const h = byg("hegn", { L: 12000, H: 1600 }); naer(h.hi[2], 1600); naer(h.lo[2], -900); const st = h.komp.filter((k) => k.gruppe === "stolper").map((k) => (k.lo[0] + k.hi[0]) / 2).sort((a, b) => a - b); assert.ok(st.slice(1).every((x, i) => x - st[i] <= 1800.01));
  assert.match(byg("hoejbed", { H: 400 }).advarsler.join(" "), /rettet til 435 mm/);
});
test("styrken vælger større træ, når lasten vokser", () => {
  const a = byg("carport", { B: 3000 }), b = byg("carport", { B: 6000 }), h = (s) => s.dele.spaer.trae.h; assert.ok(h(b) > h(a), `${h(a)} → ${h(b)}`); assert.ok(a.regn.every((k) => k.ok));
  const r = (q) => byg("terrasse", { q }).komp.filter((k) => k.gruppe === "fundament").length; assert.ok(r(5) >= r(1.5));
  const k = S.terrasse.regn[0]; assert.match(k.antag.join(" "), /k_mod = 0,65/); assert.match(k.kilder.join(" "), /1995-1-1/);
});
test("tilfældige mål: enten en gyldig konstruktion eller en forklaring", () => {
  let fr = 7, ok = 0; const r = () => (fr = (fr * 16807) % 2147483647) / 2147483647;
  for (const t of TYPER) for (let i = 0; i < 10; i++) { const p = {}; for (const q of SKABELONER[t].param) { if (r() < 0.4) continue; if (q.valg) { const k = Object.keys(q.valg); p[q.k] = k[Math.floor(r() * k.length)]; } else p[q.k] = q.min + (q.max - q.min) * r() ** 2; } let s; try { s = byg(t, p); } catch (e) { assert.match(e.message, /[a-zæøå]{4,}.*\./i); assert.ok(!/undefined|not a|reading/.test(e.message), e.message); continue; }
    assert.ok(Object.values(s.dele).every((d) => d.legemer.every(G.lukket)), `${t} ${JSON.stringify(p)}`); assert.deepEqual(kollisioner(s), [], `${t} ${JSON.stringify(p)}`); assert.equal(adskil(s).laast.length, 0, `${t} ${JSON.stringify(p)}`); assert.ok(traeliste(s).every((q) => q.L > 0 && q.b > 0 && q.h >= q.b)); ok++; }
  assert.ok(ok > 50, String(ok));
});
test("træ deles ved understøtningerne og så ligeligt som muligt", () => {
  assert.deepEqual(stykker(0, 5000, [1000, 2000, 3000, 4000]), [[0, 5000]]); assert.deepEqual(stykker(0, 6400, [800, 1600, 2400, 3200, 4000, 4800, 5600]), [[0, 3200], [3200, 6400]]);
  assert.equal(stykker(0, 12000, [2000, 4000, 6000, 8000, 10000]).length, 3); assert.throws(() => stykker(0, 9000, [500]), /understøtningerne/);
});
test("skæreliste og opskæring: alt træ er med, ingen planke er overfyldt, og savsnittet er regnet med", () => {
  for (const [t, s] of Object.entries(S)) {
    const L = traeliste(s), trae = s.stykliste.filter((r) => s.dele[r.del].trae); assert.equal(L.length, trae.length, t); assert.equal(L.reduce((a, r) => a + r.antal, 0), s.komp.filter((k) => s.dele[k.del].trae).length);
    const plan = opskaering(L); let stk = 0;
    for (const g of plan) { for (const b of g.planker) { const brugt = b.stk.reduce((a, q) => a + q.L, 0) + SAVSNIT * (b.stk.length - 1); stk += b.stk.length * b.antal; if (b.lang) continue; assert.ok(LAGER.includes(b.lager), `${t} ${b.lager}`); assert.ok(brugt <= b.lager + 1e-6, `${t}: ${brugt} > ${b.lager}`); naer(b.rest, b.lager - brugt, 1e-6); assert.ok(!LAGER.some((l) => l < b.lager && l >= brugt), `${t}: der findes en kortere planke`); } assert.ok(g.spild >= 0 && g.spild < 0.5, `${t} ${g.tvaersnit} ${g.spild}`); assert.equal(g.koeb.reduce((a, [, n]) => a + n, 0), g.planker.reduce((a, b) => a + b.antal, 0)); }
    assert.equal(stk, L.reduce((a, r) => a + r.antal, 0), t);
  }
  const lang = opskaering([{ pos: 1, antal: 1, b: 45, h: 195, L: 6200 }, { pos: 2, antal: 3, b: 45, h: 195, L: 1700 }])[0]; assert.ok(lang.planker.some((b) => b.lang)); assert.deepEqual(lang.koeb, [[6200, 1], [5400, 1]]);
  // gitterspæret fra de gamle skabeloner får også en skæreliste, selv om delene ikke er mærket som træ
  assert.ok(traeliste(byg("spaer", {})).length >= 4); assert.deepEqual(produktionsark(byg("gearkasse", {})), []);
});
test("tegningssættet: målplan med krydsmål og koter, skæreliste, opskæring, indkøb, samletrin og delark med snitvinkler", () => {
  const s = S.carport, A = adskil(s), L = tegningssaet(s, A.offset, { projekt: "Test", dato: "26-12-2026" }), id = L.map((q) => q.id), svg = (k) => L.find((q) => q.id === k).ark.svg();
  for (const k of ["samling", "eksploderet", "stykliste", "maalplan", "skaereliste", "opskaering", "indkoeb", "trin", "del-spaer"]) assert.ok(id.includes(k), k);
  const stolper = s.afsaet, kryds = Math.hypot(stolper.x.at(-1) - stolper.x[0], stolper.y.at(-1) - stolper.y[0]).toLocaleString("da-DK", { maximumFractionDigits: 0 });
  assert.match(svg("maalplan"), new RegExp(`Krydsmål ${kryds.replace(".", "\\.")}`)); assert.match(svg("maalplan"), /\+2,300  Underkant rem, lav side/); assert.match(svg("maalplan"), /±0,000  Terræn/); assert.match(svg("maalplan"), />3\.480</);
  assert.match(svg("skaereliste"), /Begge ender skæres i 45°/); assert.match(svg("opskaering"), /rest \d+/); assert.match(svg("indkoeb"), /Stolpesko/); assert.match(svg("trin"), /Rejs stolperne/); assert.match(svg("trin"), /pos\. \d+ \(\d+ stk\.\)/);
  assert.match(svg("del-spaer"), /Detalje A/); assert.match(svg("del-spaer"), /Hak 45 × 1,1 mm/); assert.match(L.find((q) => q.id.startsWith("del-skraabaand")).ark.svg(), />45°</);
  assert.ok(L.every((q) => !/ISO 2768/.test(q.ark.svg())), "maskintolerancer hører ikke hjemme på træ"); assert.match(tegningssaet(byg("kabinet", {}), null, {}, { kun: "samling" })[0].ark.svg(), /ISO 2768/);
  for (const q of L) { const x = q.ark.svg(); assert.ok(!/NaN|undefined|Infinity/.test(x), q.id); const v = validateDXF(q.ark.dxf()); assert.ok(v.ok, `${q.id}: ${v.errors}`); for (const p of q.ark.p) for (const [px, py] of p.t === "l" ? p.P : [[p.x, p.y]]) assert.ok(px > 0 && px < q.ark.w && py > 0 && py < q.ark.h, `${q.id}: noget ligger uden for arket (${px}, ${py})`); }
  for (const [t, m] of Object.entries(S)) for (const q of tegningssaet(m, adskil(m).offset, {})) for (const p of q.ark.p) for (const [px, py] of p.t === "l" ? p.P : [[p.x, p.y]]) assert.ok(px > 0 && px < q.ark.w && py > 0 && py < q.ark.h, `${t} ${q.id}: noget ligger uden for arket (${Math.round(px)}, ${Math.round(py)})`);
  // tegningerne følger målene
  const kort = tegningssaet(byg("hegn", { L: 4000 }), null, {}, { kun: "maalplan" })[0].ark.svg(); assert.match(kort, />4\.000</);
  const br = traedelark(S.terrasse, S.terrasse.stykliste.find((r) => /Terrassebræt/.test(r.navn)).del, {}).svg(); assert.match(br, /Vinkelret kap i begge ender/); assert.match(br, />5\.000</);
});
test("hele sættet bliver til én PDF for hver konstruktion", async () => {
  for (const [t, s] of Object.entries(S)) { const L = tegningssaet(s, adskil(s).offset, { projekt: t }), pdf = await sheetsToPdf(L.map((q) => ({ svg: q.ark.svg(), w: q.ark.w, h: q.ark.h, title: q.navn }))); assert.ok(L.length >= 9, `${t}: ${L.length} ark`); assert.ok(pdf.length > 20000, t); assert.equal(new TextDecoder("latin1").decode(pdf.slice(0, 5)), "%PDF-"); }
});
test("sprog: byg selv kommer i Labs, men huse, byggeansøgninger og plantegninger bliver i Tegning", () => {
  assert.deepEqual(vilLab("byg en terrasse på 4 x 6 m"), { type: "terrasse", param: { L: 6000, B: 4000 } }); assert.deepEqual(vilLab("Lav en træterrasse 5 gange 3 meter, 60 cm høj").param, { L: 5000, B: 3000, H: 600 });
  assert.deepEqual(vilLab("lav produktionstegninger til en carport på 3,6 x 6 m"), { type: "carport", param: { B: 3600, L: 6000 } }); assert.deepEqual(vilLab("byg et hegn på 12 m, 1,8 m højt").param, { L: 12000, H: 1800 });
  assert.deepEqual(vilLab("byg et højbed 200x100x40 cm").param, { L: 2000, B: 1000, H: 400 }); assert.deepEqual(vilLab("lav et arbejdsbord 2 m langt og 90 cm højt").param, { L: 2000, H: 900 }); assert.equal(vilLab("design a wooden deck 4 x 5 m").type, "terrasse"); assert.equal(vilLab("build a workbench 180 cm long").param.L, 1800); assert.equal(vilLab("lav en pergola 3x4 m").type, "pergola");
  assert.equal(vilLab("byg en carport med spær, jeg vil have skæreliste").type, "carport"); assert.deepEqual(manglerNavne("carport", {}), ["bredde", "længde"]);
  for (const t of ["tegn en carport", "byg en carport på 6 gange 4 meter", "lav en dobbeltcarport", "tegn et hus med terrasse", "lav en terrasse på huset", "tegn en plantegning med terrasse", "hvad koster en terrasse?", "lav et billede af en pergola", "tegn en carport til byggeansøgningen med skæreliste", "skriv en tekst om hegn", "lav et tilbud på et hegn?"]) assert.equal(vilLab(t), null, t);
  for (const t of TYPER) assert.deepEqual(Object.keys(KRAEVES[t]).sort(), SKABELONER[t].param.filter((q) => q.kraeves).map((q) => q.k).sort(), t);
});

// ---------------- Hvad som helst: frie konstruktioner beskrevet af AI'en ----------------
const FRI = JSON.parse(readFileSync(new URL("./fri_eksempler.json", import.meta.url), "utf8")), fri = (k) => byg("fri", { model: laesFri(JSON.stringify(FRI[k])) });
test("grill og robotarm: emneliste med alle materialer, opskæring af rør og profiler, indkøb og samletrin efter grupperne", async () => {
  for (const k of ["grill", "robotarm"]) {
    const s = fri(k), A = adskil(s); assert.deepEqual(kollisioner(s), [], k); assert.deepEqual(A.laast, [], k); const E = emneliste(s); assert.equal(E.length, s.stykliste.length, k); assert.equal(E.reduce((a, r) => a + r.antal, 0), s.komp.length);
    const L = tegningssaet(s, A.offset, { projekt: k }), id = L.map((q) => q.id), svg = (x) => L.find((q) => q.id === x).ark.svg(); for (const x of ["samling", "eksploderet", "stykliste", "skaereliste", "opskaering", "indkoeb", "trin"]) assert.ok(id.includes(x), `${k} ${x}`);
    assert.match(svg("skaereliste"), /emneliste/); assert.match(svg("skaereliste"), /Råmål mm/); assert.deepEqual(trinAf(s).map((t) => t[0]), [...new Set(FRI[k].dele.map((d) => d.gruppe))]);
    for (const q of L) { const x = q.ark.svg(); assert.ok(!/NaN|undefined|Infinity|<script/.test(x), `${k} ${q.id}`); assert.ok(validateDXF(q.ark.dxf()).ok, q.id); for (const p of q.ark.p) for (const [px, py] of p.t === "l" ? p.P : [[p.x, p.y]]) assert.ok(px > 0 && px < q.ark.w && py > 0 && py < q.ark.h, `${k} ${q.id}: uden for arket`); }
    const pdf = await sheetsToPdf(L.map((q) => ({ svg: q.ark.svg(), w: q.ark.w, h: q.ark.h, title: q.navn }))); assert.ok(pdf.length > 20000);
  }
  const g = fri("grill"), E = Object.fromEntries(emneliste(g).map((q) => [q.navn, q])); assert.equal(g.stykliste.find((r) => r.navn === "Ben").antal, 4, "samme del skrevet to gange er én position");
  assert.deepEqual([E.Ben.slags, E.Ben.tvaersnit, E.Ben.L], ["stang", "Rør Ø30×2", 700]); assert.equal(E.Bundplade.slags, "plade"); assert.equal(E["Stang til grillrist"].tvaersnit, "Rund Ø6"); assert.equal(E["Håndtag"].slags, "trae"); assert.match(g.dele[E.Bundplade.del].note, /2 × hul Ø20/);
  const plan = opskaering(emneliste(g)), ror = plan.find((x) => /Rør Ø30×2/.test(x.tvaersnit)); assert.deepEqual(ror.koeb, [[STAALLAGER[0], 1]]); assert.match(ror.tvaersnit, /Rustfrit/); assert.equal(plan.find((x) => /Rund Ø6/.test(x.tvaersnit)).koeb[0][1], 2, "13 × 590 mm fylder mere end én stang på 6 m"); assert.ok(!plan.some((x) => /t = /.test(x.tvaersnit)), "plader skæres ikke af stænger");
  assert.ok(g.beslag.every((b) => !/[<>]/.test(b[0]) && (typeof b[1] !== "number" || b[1] <= 99999))); assert.match(tegningssaet(g, null, {}, { kun: "indkoeb" })[0].ark.svg(), /Maskinskrue M6/);
  const r = Object.fromEntries(emneliste(fri("robotarm")).map((q) => [q.navn, q])); assert.equal(r["Drejeskive"].tvaersnit, "Ø160, t = 15"); assert.equal(r["Søjle"].tvaersnit, "Rør Ø120×6"); assert.equal(r["Håndled"].tvaersnit, "Rund Ø50");
});
test("uden grupper bygges den nedefra og op, og mange slags dele samles i højst 12 trin", () => {
  const o = { navn: "Tårn", dele: Array.from({ length: 16 }, (_, i) => ({ navn: `Klods ${16 - i}`, form: "kasse", maal: [100 + i, 100, 20], at: [0, 0, (15 - i) * 20], mat: "alu" })) }, s = byg("fri", { model: o }), T = trinAf(s);
  assert.equal(T.length, 12); assert.equal(T[0][1], "Montér klods 1"); assert.equal(s.komp.filter((c) => c.trin === T[0][0])[0].lo[2], 0); assert.equal(s.komp.filter((c) => c.trin === "resten").length, 5); assert.equal(tegningssaet(s, null, {}).filter((q) => q.id.startsWith("trin")).length, 2);
});
test("sprog: produktionstegninger af hvad som helst kommer i Labs som fri konstruktion", () => {
  for (const t of ["lav produktionstegninger til en grill", "lav arbejdstegninger til en robotarm med 3 led", "konstruer en robotarm med 60 cm rækkevidde", "jeg vil have en blueprint af en trailer til en havetraktor", "design a robot arm, I need working drawings", "kan du konstruere en gasgrill i rustfrit stål?", "byg en grill", "tegn en grill"]) assert.deepEqual(vilLab(t), { fri: true, param: {} }, t);
  for (const t of ["lav byggetegninger", "lav byggetegninger til huset", "lav en stykliste", "lav produktionstegninger", "konstruer en hjemmeside", "konstruer et badeværelse", "hvad er en blueprint?", "lav et billede af en robotarm med blueprint", "vis huset i 2D fra alle sider", "lav et tilbud med stykliste til kunden"]) assert.equal(vilLab(t), null, t);
  assert.equal(vilLab("lav en skæreliste til en terrasse på 4 x 6 m").type, "terrasse"); assert.deepEqual(manglerNavne("fri", {}), []); assert.match(FRI_PROMPT, /"beslag"/); assert.match(FRI_PROMPT, /gruppe/); assert.match(FRI_PROMPT, /købes færdigt/);
});

test("bukkede rør, drejede dele og udstødningen får også emneliste, opskæring og samletrin", () => {
  const m = laesFri(JSON.stringify({ navn: "Gelænder", dele: [{ navn: "Håndliste", form: "bukketroer", d: 25, t: 2, R: 50, punkter: [[0, 0, 0], [0, 0, 900], [1000, 0, 900], [1000, 0, 0]], mat: "rustfri", gruppe: "Rør" }, { navn: "Knop", form: "drejet", profil: [[0, 0], [20, 0], [20, 10], [8, 14], [0, 14]], at: [0, 100, 0], mat: "alu", gruppe: "Knop", antal: 2, trin: [0, 60, 0] }] })), s = byg("fri", { model: m }), E = Object.fromEntries(emneliste(s).map((q) => [q.navn, q]));
  assert.equal(E["Håndliste"].slags, "stang"); assert.equal(E["Håndliste"].tvaersnit, "Rør Ø25×2"); naer(E["Håndliste"].L, 2 * 850 + 900 + Math.PI * 50, 2e-3); assert.match(s.dele[E["Håndliste"].del].note, /Buk 1: 90° R50/); assert.equal(E.Knop.slags, "emne"); assert.equal(E.Knop.antal, 2);
  for (const [t, x] of [["fri", s], ["udstoedning", byg("udstoedning", {})]]) { const L = tegningssaet(x, null, { projekt: t }), id = L.map((q) => q.id); for (const k of ["skaereliste", "opskaering", "trin"]) assert.ok(id.includes(k), `${t} ${k}`); for (const q of L) { const v = q.ark.svg(); assert.ok(!/NaN|undefined|Infinity/.test(v), `${t} ${q.id}`); } }
});
test("konstruktørens kontrol finder dele, der går ind i hinanden, og regner indkøbte dele med", async () => {
  const { kontrol } = await import("../lab-konstruktoer.js"), D = (navn, x) => ({ navn, form: "kasse", maal: [100, 100, 100], at: [x, 0, 0], mat: "alu" });
  assert.ok(kontrol(laesFri(JSON.stringify({ navn: "A", dele: [D("Venstre", 0), D("Højre", 20)] }))).fejl.some((f) => /går ind i hinanden/.test(f))); assert.deepEqual(kontrol(laesFri(JSON.stringify({ navn: "A", dele: [D("Venstre", 0), D("Højre", 100)] }))).fejl, []);
  const o = laesFri(JSON.stringify({ navn: "A", dele: [D("Fod", 0), D("Arm", 100)], beslag: [{ navn: "Servomotor", antal: 1 }] })); assert.deepEqual(kontrol(o, { dele: ["Fod", "Arm", "Servomotor"] }).fejl, []);
  for (const k of ["grill", "robotarm"]) { const q = kontrol(laesFri(JSON.stringify(FRI[k]))); assert.ok(!q.fejl.some((f) => /ind i hinanden/.test(f)), `${k}: ${q.fejl}`); }
});
