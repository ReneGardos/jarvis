import test from "node:test";
import assert from "node:assert/strict";
import { projektOrd } from "../projekt-ord.js";
import * as P from "../projekt.js";
import * as D from "../deling.js";

const F = [{ id: "a", name: "Danmarksgade 31" }, { id: "b", name: "Sommerhus" }];
const o = (t, her = null) => projektOrd(t, { folders: F, her });

test("tale og chat: opret, åbn, note, opgave og inviter", () => {
  assert.equal(o("Opret et projekt, der hedder Garage").navn, "Garage");
  assert.deepEqual(o("Opret et projekt der hedder Garage."), { goer: "opret", navn: "Garage" });
  assert.equal(o("Jarvis, kan du lave et nyt projekt til tilbygningen").navn, "Tilbygningen");
  assert.equal(o("lav et nyt projekt: tilbygning i Viborg").navn, "Tilbygning i Viborg");
  assert.equal(o("Lav et projekt til at bygge en hjemmeside"), null);
  assert.equal(o("åbn projektet sommerhus").f.id, "b");
  assert.equal(o("hvad ligger der i projektet Danmarksgade?").f.id, "a");
  const n = o("Skriv i projektet Danmarksgade, at taget skal være sort"); assert.equal(n.goer, "note"); assert.equal(n.f.id, "a"); assert.equal(n.tekst, "Taget skal være sort");
  const g = o("tilføj opgaven bestil vinduer til projektet", "b"); assert.equal(g.goer, "opgave"); assert.equal(g.tekst, "Bestil vinduer"); assert.equal(g.f.id, "b");
  assert.deepEqual([o("tilføj lars@firma.dk til projektet Sommerhus").hvem, o("del projektet sommerhus med Lars").hvem, o("Tilføj Lars til projektet Sommerhus").hvem], ["lars@firma.dk", "Lars", "Lars"]);
  assert.equal(o("inviter min kollega til projektet").mangler, "");
});
test("tale og chat: mapper, budget og flere slags ting", () => {
  assert.deepEqual([o("lav en mappe der hedder økonomi i projektet Sommerhus").navn, o("opret mappen Bank og lån", "a").f.id, o("ny mappe: tegninger", "b").navn], ["Økonomi", "a", "Tegninger"]);
  const l = o("læg tegningen i mappen Tegninger i projektet Danmarksgade"); assert.deepEqual([l.goer, l.hvad.k, l.mappe, l.f.id], ["laeg", "tegning", "Tegninger", "a"]);
  assert.equal(o("flyt regningen fra Norlys til mappen Økonomi", "a").hvad.navn, "Norlys");
  for (const [t, tekst, kr] of [["tilføj 25.000 kr. til advokat i budgettet", "Advokat", 25000], ["sæt flytning til 8000 kroner på budgettet i projektet Sommerhus", "Flytning", 8000], ["afsæt 1,5 mio. til køb i budgettet", "Køb", 1500000], ["læg 40 tusind til nyt køkken i budgettet", "Nyt køkken", 40000]]) { const r = o(t, "a"); assert.deepEqual([r?.goer, r?.tekst, r?.beloeb], ["budget", tekst, kr], t); }
  for (const [t, k] of [["læg regningen i projektet Sommerhus", "regning"], ["læg mødet i projektet Sommerhus", "moede"], ["læg ejendommen i projektet Sommerhus", "ejendom"], ["læg forretningsplanen i projektet Sommerhus", "plan"]]) assert.equal(o(t).hvad.k, k, t);
  for (const t of ["lav en mappe", "hvad er budgettet?", "læg et budget for huset", "sæt lyset til 50 procent"]) assert.equal(o(t), null, t);
});
test("tale og chat: læg ting i projektet", () => {
  for (const [t, k, navn] of [["Læg tegningen i projektet Danmarksgade", "tegning", ""], ["put mine 3D tegninger ind i projektet danmarksgade", "model3d", ""], ["læg 3D-modellen i projektet Danmarksgade", "model3d", ""],
    ["gem ingeniørberegningerne i projektet Danmarksgade", "beregning", ""], ["læg blueprintet over kælderen ind i projektet Danmarksgade", "tegning", "kælderen"], ["kan du lægge mine tegninger ind i projektet Danmarksgade?", "tegning", ""], ["læg det her i Danmarksgade 31", "det", ""], ["tilføj samtalen til projektet Danmarksgade", "samtale", ""]]) {
    const r = o(t); assert.equal(r?.goer, "laeg", t); assert.equal(r.hvad.k, k, t); assert.equal(r.hvad.navn, navn, t); assert.equal(r.f.id, "a", t);
  }
  assert.equal(o("læg tegningen i projektet Kolding").mangler, "Kolding");
  for (const t of ["tegn et hus på 140 m²", "læg vinduet i stuen", "hvad koster et projekt som det her?", "projektet er forsinket", "flyt døren til køkkenet", "tilføj et vindue til stuen", "lav en gearkasse"]) assert.equal(o(t), null, t);
});

// ---------------- Indhold ----------------
const plan = (id, x = 10000, navn = "Plan") => ({ id, name: navn, created: 1, updated: 5, model: { walls: [{ x1: 0, y1: 0, x2: x, y2: 0 }, { x1: x, y1: 0, x2: x, y2: 8000 }], labels: [{ text: "Stue" }] } });
const ny = (mer = {}) => ({ settings: { cadProjects: [], print3d: { lib: [] } }, lab: [], docs: [], projects: [], knowledge: [], tasks: [], conversations: [], folders: [], delte: {}, ...mer });
test("projektet samler ting fra alle værktøjer, og AI'en får dem at vide", () => {
  const s = ny({ lab: [{ id: "l1", navn: "Bjælke", nr: "JEL-1", cur: 0, ver: [{ rev: "A", t: 1, param: { spaend: 4 } }], updatedAt: 9 }], tasks: [{ id: "t", title: "Mål op", folder: "f", createdAt: 1 }],
    docs: [{ id: "d1", title: "Aftale", sections: [{ title: "Betaling", md: "Tre rater" }], updatedAt: 3 }] });
  s.settings.cadProjects = [plan("p1")]; const f = { id: "f", name: "Hus" };
  assert.ok(P.laeg(s, f, "tegning", "p1")); assert.ok(!P.laeg(s, f, "tegning", "p1"), "ikke to gange"); P.laeg(s, f, "beregning", "l1"); P.laeg(s, f, "dokument", "d1");
  assert.equal(P.indhold(s, f).length, 4);
  const k = P.projektKontekst(s, f, "hvordan betales der?"); for (const w of ["10 × 8 m, Stue", "Bjælke", "spaend 4", "Tre rater", "Mål op"]) assert.ok(k.includes(w), w);
  P.fjern(s, f, "tegning", "p1"); assert.equal(s.settings.cadProjects.length, 1, "tegningen bliver i Tegning"); assert.equal(P.indhold(s, f, ["tegning"]).length, 0);
});
test("kun ting, man selv lige har lavet, lægges automatisk i projektet", () => {
  const s = ny(), nu = Date.now(); P.husk(s);
  s.settings.cadProjects = [{ ...plan("n1"), created: nu }, plan("gammel")];
  assert.deepEqual(P.nye(s, "settings", nu), [{ k: "tegning", id: "n1" }]); assert.deepEqual(P.nye(s, "settings", nu), []);
});

// ---------------- Deling: to personer mod en efterlignet server ----------------
function server() {
  const S = { seq: 0, rows: new Map(), filer: new Map(), kald: [] }, roller = { 1: "owner", 2: "editor", 3: "viewer", 4: "editor", 5: "editor" };
  const api = (me) => async (sti, { method = "GET", body } = {}) => {
    body = body && JSON.parse(JSON.stringify(body)); S.kald.push(`${method} ${sti}`);
    if (S.nede) throw Object.assign(new Error("ingen forbindelse"), { status: 0 });
    if (sti.startsWith("/api/project-files")) { const [, , , id, , n] = sti.split("/"); if (method === "POST") { const ny = `f${S.filer.size}`; S.filer.set(ny, []); return { id: ny, parts: Math.ceil(body.size / 2_500_000) }; } const d = S.filer.get(id); if (!d) throw Object.assign(new Error("Filen findes ikke"), { status: 404 }); if (method === "PUT") return void (d[n] = body.data); return n === undefined ? { parts: d.length } : { data: d[n] }; }
    if (method === "GET") { const n = +sti.split("since=")[1]; const L = [...S.rows.values()].filter((r) => r.rev > n).sort((a, b) => a.rev - b.rev); return JSON.parse(JSON.stringify({ role: roller[me], me, members: [], seq: L.at(-1)?.rev ?? n, more: false, items: L })); }
    return { results: body.items.map((x) => { const key = `${x.kind}:${x.id}`, r = S.rows.get(key); if ((r?.rev || 0) !== x.base) return { conflict: true }; S.rows.set(key, { ...x, data: x.deleted ? null : x.data, deleted: !!x.deleted, rev: ++S.seq, created_by: r?.created_by || me, updated_by: me, at: new Date().toISOString() }); return { rev: S.seq }; }) };
  };
  return { S, api };
}
let n = 0; const nyId = () => "kopi" + ++n;
const hold = () => {
  const sv = server(), mig = (id, role, folderId) => { const f = { id: folderId, name: "Hus", instructions: "Budget: 1 mio.", delt: { id: "sp", role } }, s = ny({ folders: [f] }); return { s, f, go: (side) => D.synkProjekt(s, f, { api: sv.api(id), nyId, side }) }; };
  return { sv, a: mig(1, "owner", "f"), b: mig(2, "editor", "delt-sp"), c: mig(3, "viewer", "delt-sp"), d: mig(4, "editor", "delt-sp"), e: mig(5, "editor", "delt-sp") };
};
test("mapper, budget og skabeloner i projektet – og de deles", async () => {
  const s = ny({ bills: [{ id: "b1", kreditor: "Norlys", beloeb: 1250, forfald: "2027-01-05", status: "ubetalt", createdAt: 1 }] }), f = { id: "f", name: "Hus" }; let i = 0; const id = () => "m" + ++i;
  const { startMapper, TYPES } = await import("../samtaler.js"); f.mapper = startMapper("boligkoeb", id); assert.equal(f.mapper.length, 7); assert.deepEqual(startMapper("andet", id), []); assert.ok(TYPES.every((t) => t.id && t.name));
  const m = P.findMappe(f, "økonomi"); P.laeg(s, f, "regning", "b1"); P.flyt(f, "regning:b1", m.id); assert.equal(P.mappeAf(f, "regning:b1"), m.id); assert.equal(P.nyMappe(f, "Økonomi og budget", id).id, m.id, "ikke to med samme navn");
  P.budgetLinje(f, { tekst: "Advokat", beloeb: 25000 }, id); P.budgetLinje(f, { tekst: "Flytning", beloeb: 8000 }, id); f.budget[0].betalt = true; assert.deepEqual([P.budget(f).ialt, P.budget(f).rest], [33000, 8000]);
  const k = P.projektKontekst(s, f, ""); for (const w of ["Norlys", "1.250 kr.", "mappen Økonomi og budget", "Advokat: 25.000 kr. (betalt)", "mangler 8.000 kr.", "Bank og lån"]) assert.ok(k.includes(w), w);
  P.sletMappe(f, m.id); assert.equal(P.mappeAf(f, "regning:b1"), ""); assert.equal(P.indhold(s, f).length, 1);
  // Delt: mapper, placering, budget og regningen når frem, og to, der retter samtidig, mister intet
  const { a, b } = hold(); a.s.bills = structuredClone(s.bills); P.laeg(a.s, a.f, "regning", "b1"); const am = P.nyMappe(a.f, "Økonomi", id); P.flyt(a.f, "regning:b1", am.id); P.budgetLinje(a.f, { tekst: "Advokat", beloeb: 25000 }, id);
  await a.go(); await b.go(); assert.equal(P.mappeAf(b.f, "regning:b1"), am.id); assert.equal(P.budget(b.f).ialt, 25000); assert.equal(P.indhold(b.s, b.f, ["regning"])[0].fakta.includes("1.250"), true);
  P.nyMappe(a.f, "Bank", id); P.budgetLinje(b.f, { tekst: "Flytning", beloeb: 8000 }, id); P.nyMappe(b.f, "Tegninger", id); await b.go(); await a.go(); await b.go();
  for (const x of [a, b]) { assert.deepEqual(P.mapper(x.f).map((q) => q.navn).sort(), ["Bank", "Tegninger", "Økonomi"]); assert.equal(P.budget(x.f).ialt, 33000); }
});
test("en tegning når frem, rettes af den anden og kommer tilbage – uden kopier", async () => {
  const { sv, a, b } = hold(); a.s.settings.cadProjects = [plan("p1"), plan("hemmelig")]; P.laeg(a.s, a.f, "tegning", "p1");
  await a.go(); await b.go();
  assert.ok(![...sv.S.rows.keys()].some((k) => k.includes("hemmelig")), "kun projektets ting sendes");
  assert.equal(P.indhold(b.s, b.f)[0].titel, "Plan"); assert.equal(b.s.settings.cadProjects.length, 0, "hentes først ind, når den åbnes");
  P.hentInd(b.s, b.f, "tegning", "p1", nyId); b.s.settings.cadProjects[0] = { ...plan("p1", 12000), updated: Date.now() };
  await b.go(); await a.go(); assert.equal(a.s.settings.cadProjects.find((x) => x.id === "p1").model.walls[0].x2, 12000);
  const seq = sv.S.seq; await a.go(); await b.go(); await a.go(); assert.equal(sv.S.seq, seq, "ro: intet sendes, når intet er ændret");
});
test("rettet af begge: ingen af udgaverne går tabt", async () => {
  const { a, b } = hold(); a.s.settings.cadProjects = [plan("p1")]; P.laeg(a.s, a.f, "tegning", "p1"); await a.go(); await b.go();
  P.hentInd(b.s, b.f, "tegning", "p1", nyId); b.s.settings.cadProjects[0] = plan("p1", 12000); a.s.settings.cadProjects[0] = plan("p1", 9000); a.s.settings.cadProjectId = "p1";
  a.f.instructions += "\nTag: sort"; b.f.instructions += "\nFrist: maj";
  await b.go(); await a.go(); await b.go();
  const L = a.s.settings.cadProjects; assert.equal(L.find((x) => x.id === "p1").model.walls[0].x2, 12000);
  const kopi = L.find((x) => x.name.includes("min udgave")); assert.equal(kopi.model.walls[0].x2, 9000); assert.equal(a.s.settings.cadProjectId, kopi.id, "man fortsætter i sin egen udgave");
  for (const x of [a, b]) for (const w of ["Budget: 1 mio.", "Tag: sort", "Frist: maj"]) assert.ok(x.f.instructions.includes(w), w);
  assert.equal(P.indhold(b.s, b.f, ["tegning"]).length, 2);
});
test("en åben tegning skiftes ikke ud, før siden forlades", async () => {
  const { a, b } = hold(); a.s.settings.cadProjects = [plan("p1")]; P.laeg(a.s, a.f, "tegning", "p1"); await a.go(); await b.go(); a.s.settings.cadProjectId = "p1";
  P.hentInd(b.s, b.f, "tegning", "p1", nyId); b.s.settings.cadProjects[0] = plan("p1", 12000); await b.go();
  await a.go("tegning"); assert.equal(a.s.settings.cadProjects[0].model.walls[0].x2, 10000); await a.go("project"); assert.equal(a.s.settings.cadProjects[0].model.walls[0].x2, 12000);
});
test("opgaver, sletning og en, der kun må se", async () => {
  const { sv, a, b, c } = hold(); a.s.tasks = [{ id: "t1", title: "Mål op", done: false, folder: "f", createdAt: 1 }, { id: "t2", title: "Privat", done: false }]; await a.go(); await b.go(); await c.go();
  assert.equal(b.s.tasks.length, 0, "andres opgaver fylder ikke i ens egen liste"); const t = P.opgaver(b.s, b.f)[0]; D.iKoe(b.s, b.f, "opgave", t.id, t.title, { ...t, done: true });
  assert.equal(P.opgaver(b.s, b.f)[0].done, true); await b.go(); await a.go(); assert.equal(a.s.tasks[0].done, true); assert.equal(a.s.tasks[0].folder, "f");
  c.f.instructions = "ændret"; const seq = sv.S.seq; await c.go(); assert.equal(sv.S.seq, seq, "en læser sender intet");
  P.fjern(b.s, b.f, "opgave", "t1"); await b.go(); await a.go(); assert.deepEqual(a.s.tasks.map((x) => x.id), ["t2"]); await a.go(); await b.go(); assert.equal(P.opgaver(b.s, b.f).length, 0, "kommer ikke igen");
});
test("indhold fra andre kan hverken skrive HTML eller overskrive private ting", async () => {
  const { a, b } = hold(); a.s.settings.cadProjects = [{ ...plan("p1"), name: '"><img src=x onerror=alert(1)>' }]; P.laeg(a.s, a.f, "tegning", "p1"); await a.go();
  b.s.settings.cadProjects = [plan("p1", 7000, "Min egen")]; await b.go();
  assert.equal(b.s.settings.cadProjects[0].name, "Min egen"); assert.ok(!/[<>"]/.test(b.s.delte.sp.items["tegning:p1"].data.name));
});
test("mistet adgang: de andres ting forsvinder, ens egne bliver – og ejeren beholder alt", async () => {
  const { a, b } = hold(); a.s.settings.cadProjects = [plan("p1")]; P.laeg(a.s, a.f, "tegning", "p1"); b.s.settings.cadProjects = [plan("b1")]; P.laeg(b.s, b.f, "tegning", "b1");
  await a.go(); await b.go(); await a.go(); P.hentInd(b.s, b.f, "tegning", "p1", nyId); b.s.conversations = [{ id: "c", folder: "delt-sp" }];
  D.afstem(b.s, { projects: [] }); assert.equal(b.s.folders.length, 0); assert.deepEqual(b.s.settings.cadProjects.map((x) => x.id), ["b1"]); assert.equal(b.s.conversations[0].folder, null);
  D.afstem(a.s, { projects: [] }); assert.ok(!a.f.delt); assert.deepEqual(P.indhold(a.s, a.f).map((x) => x.id).sort(), ["b1", "p1"]);
  const r = D.afstem(b.s, { projects: [{ id: "sp", role: "editor", name: "Hus", owner: "René" }] }); assert.equal(b.s.folders[0].id, "delt-sp"); assert.ok(r.roert.has("folders"));
});
test("fire personer: alle ser det samme, uanset hvem der retter hvornår", async () => {
  const { a, b, d, e } = hold(), alle = [a, b, d, e], rundt = async () => { for (let i = 0; i < 2; i++) for (const x of alle) await x.go(); };
  a.s.settings.cadProjects = [plan("p1")]; P.laeg(a.s, a.f, "tegning", "p1"); a.s.tasks = [{ id: "t1", title: "Mål op", folder: "f", createdAt: 1 }];
  b.s.lab = [{ id: "l1", navn: "Bjælke", cur: 0, ver: [{ rev: "A", t: 1, param: { spaend: 4 } }], updatedAt: 9 }]; P.laeg(b.s, b.f, "beregning", "l1");
  d.s.docs = [{ id: "d1", type: "rapport", title: "Aftale", sections: [{ kind: "text", title: "Betaling", md: "Tre rater <b>" }], updatedAt: 3 }]; P.laeg(d.s, d.f, "dokument", "d1");
  e.s.projects = [{ id: "w1", name: "Forside", files: { "index.html": "<h1>Hej</h1><script>1<2</script>" }, checkpoints: [{ x: 1 }], createdAt: 1 }]; P.laeg(e.s, e.f, "hjemmeside", "w1");
  await rundt();
  const ser = (x) => P.indhold(x.s, x.f).map((t) => `${t.k}:${t.id}:${t.titel}`).sort().join(); for (const x of alle) assert.equal(ser(x), ser(a)); assert.equal(P.indhold(a.s, a.f).length, 5);
  // Hjemmesidens kode kommer ordret frem, versionerne bliver hjemme, og alle kan åbne og rette videre
  assert.equal(P.hentInd(a.s, a.f, "hjemmeside", "w1", nyId), "w1"); assert.equal(a.s.projects[0].files["index.html"], "<h1>Hej</h1><script>1<2</script>"); assert.ok(!a.s.projects[0].checkpoints);
  a.s.projects[0] = { ...a.s.projects[0], files: { "index.html": "<h1>Hej alle</h1>" }, updatedAt: Date.now() }; P.hentInd(d.s, d.f, "beregning", "l1", nyId); d.s.lab[0] = { ...d.s.lab[0], navn: "Bjælke over stuen", updatedAt: Date.now() };
  await rundt(); assert.equal(e.s.projects[0].files["index.html"], "<h1>Hej alle</h1>"); assert.deepEqual(e.s.projects[0].checkpoints, [{ x: 1 }]); assert.equal(b.s.lab[0].navn, "Bjælke over stuen");
  for (const x of alle) assert.equal(ser(x), ser(a));
});
test("samtaler i projektet deles og følger med – medmindre de er sat til kun mig", async () => {
  const { sv, a, b } = hold(), m = (role, content, ts) => ({ role, content, ts });
  a.s.conversations = [{ id: "c1", title: "Tag", folder: "f", messages: [m("user", "Hvilket tag?", 1), m("assistant", "Sort tegl.", 2), m("assistant", '{"x":1}', 3)] }, { id: "c2", title: "Privat", folder: "f", privat: true, messages: [m("user", "hemmeligt", 1)] }, { id: "c3", title: "Uden for", messages: [m("user", "andet", 1)] }];
  await a.go(); await b.go(); const hos = () => Object.values(b.s.delte.sp.items).filter((r) => r.kind === "samtale");
  assert.deepEqual(hos().map((r) => r.id), ["c1"]); assert.equal(hos()[0].data.messages.length, 3); assert.ok(!JSON.stringify([...sv.S.rows.values()]).includes("hemmeligt"));
  a.s.conversations[0].messages.push(m("user", "Og tagrender?", 4)); await a.go(); await b.go(); assert.equal(hos()[0].data.messages.at(-1).content, "Og tagrender?");
  const seq = sv.S.seq; await b.go(); await a.go(); assert.equal(sv.S.seq, seq, "modtageren sender ikke andres samtaler tilbage");
  a.s.conversations[0].privat = true; await a.go(); await b.go(); assert.equal(hos().length, 0);
});
test("stort indhold og afbrudt forbindelse: intet går tabt", async () => {
  const { sv, a, b } = hold(); const stor = { ...plan("p1"), underlag: "x".repeat(2_600_000) }; a.s.settings.cadProjects = [stor]; P.laeg(a.s, a.f, "tegning", "p1");
  sv.S.nede = true; await assert.rejects(a.go()); assert.equal(sv.S.seq, 0); sv.S.nede = false;
  await a.go(); assert.ok(sv.S.rows.get("tegning:p1").data.$stor, "sendt som fil i dele"); await b.go();
  assert.equal(b.s.delte.sp.items["tegning:p1"].data.underlag.length, 2_600_000); const seq = sv.S.seq; await a.go(); await b.go(); assert.equal(sv.S.seq, seq);
});
test("net bag en hentet 3D-fil pakkes og kommer ens ud", async () => {
  const m = { pos: new Float32Array([1, 2, 3, 4.5]), tri: new Uint32Array([0, 1, 2]), navn: "beslag", dyb: { a: new Uint8Array([9, 8, 7]) } }, o = D.udpakBin(await D.pakBin(m).arrayBuffer());
  assert.deepEqual(o, m); assert.ok(o.pos instanceof Float32Array);
});
test("filer sendes i dele og kommer ens tilbage", async () => {
  const gemt = {}, api = async (sti, { method = "GET", body } = {}) => { const n = sti.split("/parts/")[1]; if (method === "POST") return { id: "x", parts: Math.ceil(body.size / 2_500_000) }; if (method === "PUT") return void (gemt[n] = body.data); return n === undefined ? { parts: Object.keys(gemt).length } : { data: gemt[n] }; };
  const raa = new Uint8Array(3_000_000).map((_, i) => i % 251); await D.sendFil(api, new Blob([raa]), "a.pdf"); assert.equal(Object.keys(gemt).length, 2);
  assert.deepEqual(new Uint8Array(await (await D.hentFil(api, "x")).arrayBuffer()), raa);
});

// ---------------- Resten af Jarvis: boligsag, animation, Bordet, investering, Teknik, design, tilbud og fakturaer ----------------
import * as K from "../projekt-kilder.js";
test("mapper i mapper: træ, flyt uden ring, slet rykker op, og det deles", async () => {
  let i = 0; const id = () => "m" + ++i, { a, b } = hold(), f = a.f;
  const o1 = P.nyMappe(f, "Økonomi", id), o2 = P.nyMappe(f, "Lån", id, 1, o1.id), o3 = P.nyMappe(f, "Tilbud", id, 1, o2.id), t = P.nyMappe(f, "Tegninger", id);
  assert.deepEqual(P.traeMapper(f).map((m) => [m.navn, m.dybde]), [["Økonomi", 0], ["Lån", 1], ["Tilbud", 2], ["Tegninger", 0]]);
  assert.equal(P.flytMappe(f, o1.id, o3.id), false, "en mappe kan ikke ligge i sig selv"); assert.ok(P.flytMappe(f, o2.id, t.id)); assert.ok(P.flytMappe(f, o2.id, o1.id));
  P.flyt(f, "fil:x", o2.id); await a.go(); await b.go(); assert.deepEqual(P.traeMapper(b.f).map((m) => m.dybde), [0, 1, 2, 0]);
  P.sletMappe(f, o2.id); assert.equal(P.mappeAf(f, "fil:x"), o1.id); assert.equal(P.mapper(f).find((m) => m.id === o3.id).over, o1.id);
  assert.equal(P.traeMapper({ mapper: [{ id: "a", navn: "A", over: "b" }, { id: "b", navn: "B", over: "a" }, { id: "c", navn: "C", over: "væk" }] }).length, 3, "ødelagte data skjuler intet");
});
test("alt det andet i Jarvis kan ligge i et projekt, læses af de andre og rettes videre", async () => {
  const { a, b, d } = hold(); let i = 0; const id = () => "u" + ++i;
  const bolig = K.boligsag({ case: { adresse: "Skovvej 2", koebspris: 2500000, boligareal: 140 }, last: "Byd 2,3 mio." }), anim = K.animation({ id: "overskrift", data: { titel: "Sommer", punkter: ["Sol"] } });
  const felt = K.bordfelt({ id: "p1", kind: "svar", title: "Noter", md: "Husk <b> tag", x: 1, y: 2, w: 3, h: 4, projId: "z" }), inv = K.investering({ holdings: [{ id: "h", sym: "NOVO-B.CO", antal: 10, kurs: 600 }] });
  const tek = K.teknik({ id: 4, name: "Vaskemaskine", manufacturer: "Bosch", model: "WAU", summary: "Kort", components: [{ name: "Pumpe" }], facts: [{ name: "Tryk", text: "2 bar", status_label: "Fra fabrikanten" }], documents: [{ title: "Manual", url: "javascript:alert(1)" }] });
  assert.equal(K.bordfelt({ kind: "liste", src: "regninger" }), null, "private lister kan ikke deles"); assert.ok(!("projId" in felt.data) && !("x" in felt.data)); assert.equal(tek.data.dokumenter[0].url, ""); assert.equal(K.boligsag({}), null);
  for (const [k, u] of [["boligsag", bolig], ["animation", anim], ["bordfelt", felt], ["investering", inv], ["teknik", tek]]) P.laeg(a.s, a.f, k, P.gemUdsnit(a.s, a.f, k, u, id).id);
  assert.equal(P.gemUdsnit(a.s, a.f, "boligsag", bolig, id).id, a.s.udsnit.find((x) => x.art === "boligsag").id, "samme sag to gange er én ting");
  a.s.business = { customers: [{ id: "k1", navn: "Familien Hansen" }], companies: [{ id: "main", navn: "Success Cleaning" }], invoices: [{ id: "i1", nr: 1001, kunde: "k1", dato: "2026-12-01", linjer: [{ tekst: "Rengøring", antal: 2, pris: 500 }], status: "sendt" }], quotes: [{ id: "q1", nr: 101, kunde: "k1", titel: "Fast aftale", dato: "2026-12-02", linjer: [], status: "kladde" }, { id: "q2", nr: 102, titel: "PRIVAT", linjer: [] }] };
  P.laeg(a.s, a.f, "faktura", "i1"); P.laeg(a.s, a.f, "tilbud", "q1"); for (let n = 0; n < 2; n++) for (const x of [a, b, d]) await x.go();
  const ser = (x) => P.indhold(x.s, x.f).map((t) => `${t.k}|${t.titel}|${t.fakta}`).sort(); assert.equal(ser(a).length, 7); assert.deepEqual(ser(b), ser(a)); assert.deepEqual(ser(d), ser(a));
  const k = P.projektKontekst(b.s, b.f, "Hansen Skovvej NOVO tryk", 4000); for (const w of ["Familien Hansen", "1.250 kr. inkl. moms", "Skovvej 2", "NOVO-B.CO", "Vaskemaskine"]) assert.ok(k.includes(w), w); assert.ok(!k.includes("PRIVAT"));
  // B retter boligsagen; det når de andre. Fakturaen kan ikke lægges ind i B's eget regnskab
  const bs = b.s.delte.sp.items; const nr = Object.values(bs).find((r) => r.kind === "boligsag").id; P.hentInd(b.s, b.f, "boligsag", nr, id); const x = P.iVaerktoej(b.s, "boligsag", nr); x.data.case.koebspris = 2400000; x.updatedAt = Date.now();
  await b.go(); await a.go(); await d.go(); assert.equal(P.iVaerktoej(a.s, "boligsag", nr).data.case.koebspris, 2400000); assert.ok(P.indhold(d.s, d.f, ["boligsag"])[0].fakta.includes("2.400.000"));
  a.s.business.invoices[0].status = "betalt"; await a.go(); await b.go(); assert.ok(P.indhold(b.s, b.f, ["faktura"])[0].fakta.includes("betalt")); assert.ok(!b.s.business);
  D.afstem(b.s, { projects: [] }); assert.equal(b.s.udsnit.length, 0, "andres ting forsvinder, når adgangen er væk"); assert.equal(a.s.udsnit.length, 5);
});
test("design fra Design-studiet deles og rettes", async () => {
  const gem = {}; globalThis.localStorage = { getItem: (k) => gem[k] ?? null, setItem: (k, v) => { gem[k] = String(v); }, removeItem: (k) => { delete gem[k]; } };
  try {
    const { a, b } = hold(); gem.jarvis_grafik = JSON.stringify([{ id: "d1", title: "Plakat", format: "a4", pages: [{ bg: "#ffffff", els: [] }], createdAt: 1, updatedAt: 2 }]);
    P.laeg(a.s, a.f, "design", "d1"); await a.go(); const min = gem.jarvis_grafik; gem.jarvis_grafik = "[]"; await b.go(); assert.equal(P.indhold(b.s, b.f, ["design"])[0].titel, "Plakat");
    P.hentInd(b.s, b.f, "design", "d1", nyId); const L = JSON.parse(gem.jarvis_grafik); L[0].title = "Ny plakat"; L[0].updatedAt = Date.now(); gem.jarvis_grafik = JSON.stringify(L); await b.go();
    gem.jarvis_grafik = min; await a.go(); assert.equal(JSON.parse(gem.jarvis_grafik)[0].title, "Ny plakat");
  } finally { delete globalThis.localStorage; }
});
test("tale: undermapper og de nye slags ting", () => {
  const m = o("lav en mappe der hedder Lån i mappen Økonomi i projektet Sommerhus"); assert.deepEqual([m.goer, m.navn, m.over, m.f.id], ["mappe", "Lån", "Økonomi", "b"]);
  for (const [t, k] of [["læg fakturaen i projektet Sommerhus", "faktura"], ["læg tilbuddet til Hansen i projektet Sommerhus", "tilbud"], ["læg designet i projektet Sommerhus", "design"], ["læg boligsagen i projektet Sommerhus", "boligsag"], ["læg animationen i projektet Sommerhus", "animation"], ["læg mine investeringer i projektet Sommerhus", "investering"], ["læg bordet i projektet Sommerhus", "bord"], ["læg maskinen i projektet Sommerhus", "teknik"], ["læg billedet i projektet Sommerhus", "fil"]]) assert.equal(o(t)?.hvad?.k, k, t);
});

test("fælles samtale: flere skriver i den samme, ingen beskeder går tabt, og sletning når frem", async () => {
  const { sv, a, b, d, c } = hold(), m = (role, content, ts) => ({ role, content, ts });
  a.s.conversations = [{ id: "c1", title: "Tag", folder: "f", messages: [{ ...m("user", "Hvilket tag?", 1), image: "data:x" }, { ...m("assistant", "Sort tegl.", 2), ctl: { 0: { ok: true } } }] }];
  const aabn = (x) => { const r = x.s.delte.sp.items["samtale:c1"]; x.s.conversations = [{ id: "c1", title: r.title, folder: x.f.id, faelles: true, messages: r.data.messages.map(D.fremmed) }]; };
  await a.go(); await b.go(); await d.go(); await c.go(); aabn(b); aabn(d); const T = (x) => x.s.conversations[0].messages.map((q) => q.content);
  b.s.conversations[0].messages.push(m("user", "Lars: og tagrender?", 5), m("assistant", "Zink.", 6)); d.s.conversations[0].messages.push(m("user", "Mia: hvad koster det?", 4)); a.s.conversations[0].messages.push(m("user", "René: gerne skifer", 7));
  for (let i = 0; i < 3; i++) for (const x of [b, d, a]) await x.go();
  const facit = ["Hvilket tag?", "Sort tegl.", "Mia: hvad koster det?", "Lars: og tagrender?", "Zink.", "René: gerne skifer"]; for (const x of [a, b, d]) assert.deepEqual(T(x), facit);
  const am = a.s.conversations[0].messages; assert.equal(am[0].image, "data:x", "egne billeder bliver"); assert.deepEqual(am[1].ctl, { 0: { ok: true } }); assert.ok(am[2].fremmed && am[2].af === 4 && am[3].af === 2 && !am[5].fremmed);
  const seq = sv.S.seq; for (const x of [a, b, d]) await x.go(); assert.equal(sv.S.seq, seq, "ro bagefter");
  b.s.conversations[0].messages = b.s.conversations[0].messages.filter((q) => q.ts !== 6); await b.go(); await a.go(); assert.ok(!T(a).includes("Zink.")); await a.go(); await b.go(); assert.ok(!T(b).includes("Zink."), "kommer ikke igen");
  // Midt i et svar sendes intet halvt
  a.s.conversations[0].messages.push(m("assistant", "Hal", 9)); assert.ok(!D.aendret(a.s, a.f, null, (id) => id === "c1").length); a.s.conversations[0].messages.pop();
  // "Kun mig": den, der har skrevet med, beholder sin kopi. En anden, der kun læste, mister den
  d.s.conversations[0].messages = d.s.conversations[0].messages.map(D.fremmed); a.s.conversations[0].privat = true; await a.go(); await b.go(); await d.go();
  assert.equal(b.s.conversations[0].folder, null); assert.equal(d.s.conversations.length, 0); const n = sv.S.seq; await b.go(); assert.equal(sv.S.seq, n, "kopien deles ikke igen af sig selv");
});
test("fælles samtale: lange samtaler, og ejeren beholder de andres, når delingen stoppes", async () => {
  const L = Array.from({ length: 450 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "b" + i, ts: i + 1 })), basis = L.slice(-400), ny = [...L.slice(-399), { role: "user", content: "ny", ts: 999 }];
  assert.equal(D.fletSamtale([...L], ny, basis).length, 451, "ældre beskeder uden for vinduet slettes ikke");
  const { a, b } = hold(); b.s.conversations = [{ id: "b1", title: "Lars", folder: "delt-sp", messages: [{ role: "user", content: "Hej", ts: 1 }] }]; await b.go(); await a.go(); D.afstem(a.s, { projects: [] });
  assert.deepEqual(a.s.conversations.map((v) => [v.id, v.folder, v.messages[0].fremmed]), [["b1", "f", true]]);
});
test("CAD-filer bliver til tekst, alle kan læse", () => {
  const t = D.cadTekst({ format: "STEP", size: [120, 40.5, 8], units: "mm", facts: ["Samling med 2 dele"], parts: [{ name: "Beslag", count: 2 }], dimensions: [{ text: "Hul", value: 8.5, unit: "mm" }], texts: [] });
  for (const w of ["120 × 40,5 × 8 mm", "Del: Beslag (2 stk.)", "Mål: Hul 8,5 mm"]) assert.ok(t.includes(w), w); assert.equal(D.cadTekst(null), "");
});

test("folk: forbind sig med andre – men tjenester som Google hører ikke til her", () => {
  assert.deepEqual(projektOrd("Forbind mig med lars@firma.dk"), { goer: "folk", hvem: "lars@firma.dk" });
  assert.deepEqual(projektOrd("Forbind mig med Lars på Jarvis"), { goer: "folk", hvem: "Lars" });
  assert.equal(projektOrd("Vis mine folk").goer, "folk"); assert.equal(projektOrd("Hvem er jeg forbundet med?").goer, "folk");
  for (const x of ["Forbind mig med Google", "Vis mine forbindelser", "Forbind min mail"]) assert.equal(projektOrd(x), null, x);
});

test("projektnavne, der begynder med som, der eller så, er stadig navne", () => {
  for (const n of ["Sommerhus", "Derby", "Såning 2027"]) assert.deepEqual(projektOrd(`Opret et projekt der hedder ${n}`), { goer: "opret", navn: n });
  assert.equal(projektOrd("Lav et projekt som kan styre mit lys"), null);
});
import * as Find from "../projekt-find.js";
const rum = () => { const f = { id: "f", mapper: [{ id: "o", navn: "Tilbud og økonomi", t: 1 }, { id: "t", navn: "Tegninger", t: 1 }, { id: "a", navn: "Aftaler", t: 1 }], plads: {}, ting: [{ k: "tegning", id: "p1" }], instructions: "Taget skal være sort", budget: [{ id: "b1", tekst: "Advokat", beloeb: 25000 }] };
  const fil = (id, title, text = "") => ({ id, folder: "f", kind: "file", title, text, createdAt: 5 });
  return { f, s: { folders: [f], tasks: [{ id: "q", folder: "f", title: "Bestil vinduer", due: "2027-01-02" }], knowledge: [fil("1", "Tilbud fra tømrer.pdf", "Vi tilbyder at lægge taget for 88.000 kr. inkl. stillads."), fil("2", "Entreprisekontrakt.pdf"), fil("3", "noter.txt", "Naboen hedder Bent")], settings: { cadProjects: [{ id: "p1", name: "Stueplan", updated: 5, model: { walls: [{ x1: 0, y1: 0, x2: 8000, y2: 0 }] } }] } } }; };
test("find: søger i navne, indhold, opgaver, budget, noter og samtaler", () => {
  const { s, f } = rum(), S = (q, c = []) => Find.soeg(s, f, q, c);
  assert.equal(S("stillads")[0].titel, "Tilbud fra tømrer.pdf"); assert.equal(S("stillads")[0].uddrag[1], "stillads");
  assert.equal(S("hvad koster taget")[0].art, "ting"); assert.ok(S("vinduerne").some((x) => x.art === "opgave")); assert.equal(S("advokaten")[0].art, "budget"); assert.ok(S("sort").some((x) => x.art === "note"));
  assert.equal(S("Bent", [{ id: "c", title: "Møde", messages: [{ role: "user", content: "Bent ringer mandag" }] }]).length, 2); assert.deepEqual(S("zebra"), []); assert.deepEqual(S("(["), []);
});
test("oprydning: klare tilfælde foreslås, resten bliver liggende, og et nej huskes", () => {
  const { s, f } = rum(); const R = Object.fromEntries(Find.foreslaa(s, f).flyt.map((x) => [x.key, x.til]));
  assert.deepEqual(R, { "tegning:p1": "t", "fil:1": "o", "fil:2": "a" }); assert.deepEqual(f.plads, {});
  f.ladligge = ["fil:1"]; assert.ok(!Find.foreslaa(s, f).flyt.some((x) => x.key === "fil:1"));
  const { s: s2, f: f2 } = rum(); f2.mapper = []; assert.deepEqual(Find.foreslaa(s2, f2).nye.map((x) => x.navn).sort(), ["Aftaler", "Dokumenter", "Tegninger", "Økonomi"]);
});
test("overblik: frister, nyt fra andre og en plantegning uden fremmed kode", () => {
  const { s, f } = rum(), nu = Date.parse("2027-01-01T10:00:00Z"); assert.match(Find.overblik(s, f, { nu })[0].tekst, /Bestil vinduer har frist i morgen/);
  assert.equal(Find.miniPlan({ walls: [{ x1: "<script>", y1: 0, x2: 1, y2: 1 }] }), ""); assert.match(Find.miniPlan({ walls: [{ x1: 0, y1: 0, x2: 9, y2: 9 }] }), /^<svg/);
  assert.deepEqual(projektOrd("Find kontrakten i projektet", { folders: [f, { id: "x", name: "Andet" }], her: "f" }).goer, "find"); assert.equal(projektOrd("Ryd op i projektet", { folders: [f], her: "f" }).goer, "ryd");
});
import * as V from "../projekt-viden.js";
test("viden: beløb, frister og kontakter findes – men ikke tilfældige tal", () => {
  const nu = Date.parse("2026-12-27T10:00:00");
  assert.equal(V.beloebI("Materialer 12.000 kr.\nI alt ekskl. moms 70.400 kr.\nI alt inkl. moms: 88.000,00 kr.").kr, 88000); assert.equal(V.beloebI("Total 1 234 567 kr.").kr, 1234567); assert.equal(V.beloebI("At betale kr. 4.375,50").kr, 4375.5);
  for (const x of ["CVR 12345678", "Huset er 140 m2 i alt 3 etager", "Pris 500 kr.", "total 12"]) assert.equal(V.beloebI(x), null, x);
  assert.deepEqual(V.fristerI("Overtagelse den 1. marts 2027. Udskrevet 27-12-2026.\nTilbuddet er gyldigt til 15/1-2027.\nBetales senest 2027-02-01", nu), [{ dato: "2027-03-01", hvad: "Overtagelse" }, { dato: "2027-01-15", hvad: "Svar på" }, { dato: "2027-02-01", hvad: "Betal" }]);
  assert.deepEqual(V.fristerI("Frist 31.02.2027. Frist 1.1.2020. Født 1. maj 2027", nu), []);
  assert.deepEqual(V.kontakterI("Ring til Bo, tlf. 20 30 40 50, bo@toemrer.dk. CVR 10203040"), { mails: ["bo@toemrer.dk"], tlf: ["20304050"] });
});
test("viden: forslag gentages ikke, når de er lagt i eller afvist", () => {
  const { s, f } = rum(), nu = Date.parse("2026-12-27T10:00:00"); s.knowledge[0].text = "Samlet pris 88.000 kr. inkl. moms. Tilbuddet gælder til 15. januar 2027.";
  const L = V.fund(s, f, nu); assert.deepEqual(L.map((x) => [x.slags, x.beloeb || x.dato]), [["opgave", "2027-01-15"], ["budget", 88000]]);
  f.budget.push({ id: "x", tekst: "Tømrer", beloeb: 88000 }); f.nejfund = [L[0].id]; assert.deepEqual(V.fund(s, f, nu), []);
});
test("rækkefølge: gemmes, deles og overlever fremmed data; overblikket tåler et skævt svar", () => {
  const f = {}; assert.ok(V.saetRaekke(f, ["a", "b", "c"], ["c"], "a", false)); assert.deepEqual(V.ordnet(f, ["ny", "a", "b", "c"], (x) => x), ["ny", "c", "a", "b"]); assert.equal(V.saetRaekke(f, ["a"], ["b"], "findes-ikke", true), false);
  const d = D.ind("info", "info", { name: "x", raekke: { "fil:1": 2, "fil:2": "<b>", __proto__: 1 } }); assert.deepEqual(d.raekke, { "fil:1": 2 }); assert.ok(!("raekke" in D.ind("info", "info", { name: "x" })));
  assert.equal(V.laesOverblik("nej"), null); assert.deepEqual(V.laesOverblik('```json\n{"status":"Godt","mangler":["a",3],"naeste":"x"}\n```'), { status: "Godt", mangler: ["a"], naeste: [] });
  assert.equal(projektOrd("Giv mig et overblik over projektet", { folders: [{ id: "f", name: "Hus" }], her: "f" }).goer, "overblik"); assert.equal(projektOrd("Giv mig et overblik over markedet", { folders: [{ id: "f", name: "Hus" }], her: "f" }), null);
});
test("sammenlign: prisen læses med regler, og et skævt AI-svar bliver aldrig til falske celler", () => {
  const { s, f } = rum(); s.knowledge[0].text = "Samlet pris 88.000 kr. inkl. moms og stillads"; assert.deepEqual(V.tilbudene(s, f), []);
  s.knowledge.push({ id: "9", folder: "f", kind: "file", title: "Tilbud Hansen.pdf", text: "I alt inkl. moms 95.500 kr. Garanti 5 år.", createdAt: 5 }); assert.equal(V.tilbudene(s, f).length, 2);
  const r = V.laesSammenligning('{"raekker":[{"emne":"Garanti","v":["5 år"]},{"emne":"","v":[]},{"emne":"Tid","v":"x"}],"forskel":"Prisen","spoerg":["Moms?",{}]}', 2); assert.deepEqual(r, { raekker: [{ emne: "Garanti", v: ["5 år", "Står der ikke"] }], forskel: "Prisen", spoerg: ["Moms?"] }); assert.equal(V.laesSammenligning("{}", 2), null);
  assert.match(V.sammenlignTekst(P.indhold(s, f).filter((t) => /Tilbud/.test(t.titel)), r), /95\.500 kr\./);
});
test("tidslinje, opgaver til personer og kommentarer, også når de kommer fra andre", () => {
  const { s, f } = rum(), nu = Date.parse("2026-12-27T10:00:00"); assert.deepEqual(V.tidslinje(s, f, nu).map((x) => [x.titel, x.dage]), [["Bestil vinduer", 6]]); assert.equal(V.omDage(-3), "3 dage over"); assert.equal(V.omDage(0), "i dag");
  const k = V.kommenter(f, "fil:1", " Hej ", 2, () => "k1", nu); assert.equal(k.tekst, "Hej"); assert.equal(V.kommenter(f, "fil:1", "  ", 2, () => "k2"), null);
  const d = D.ind("info", "info", { name: "x", kommentarer: [k, { id: "<b>", key: "fil:1", tekst: "x" }, { id: "k3", key: "fil:1", tekst: "a".repeat(5000), af: "1", t: "x" }] }); assert.deepEqual(d.kommentarer.map((x) => [x.id, x.tekst.length, x.af]), [["k1", 3, 2], ["k3", 1000, 0]]);
  assert.equal(D.ind("opgave", "", { title: "x", til: 2 }).til, 2); assert.ok(!("til" in D.ind("opgave", "", { title: "x", til: "<b>" })));
  s.tasks[0].til = 1; const O = Find.overblik(s, { ...f, kommentarer: [k] }, { siden: nu - 5, mig: 1, nu, navn: () => "Lars" }); assert.ok(O.some((x) => x.tekst === "Lars har skrevet om Tilbud fra tømrer.pdf"));
  const F2 = { folders: [{ id: "f", name: "Hus" }], her: "f" }; assert.deepEqual([projektOrd("Giv opgaven ring til kommunen til Lars", F2).hvem, projektOrd("Giv opgaven ring til kommunen til Lars", F2).tekst], ["Lars", "Ring til kommunen"]); assert.equal(projektOrd("Sammenlign tilbuddene i projektet", F2).goer, "sammenlign"); assert.equal(projektOrd("Sammenlign tilbud på elbiler", F2), null);
});
import * as H from "../projekt-hjerne.js";
const bolig = () => { const f = { id: "f", type: "boligkoeb", name: "Hus", mapper: [], plads: {}, budget: [{ id: "b1", tekst: "Bud", beloeb: 2400000 }], instructions: "Område: Aarhus\nBudget: 2,5 mio.\nØnsker: " }, fil = (id, title, text = "", createdAt = 5) => ({ id, folder: "f", kind: "file", title, text, createdAt }); return { f, fil, s: { folders: [f], tasks: [], knowledge: [fil("1", "Lånebevis Nordea.pdf"), fil("2", "scan0012.pdf", "[Side 1]\nTILSTANDSRAPPORT for Skovvej 2")], settings: {} } }; };
test("forløb: krydser af ud fra det, der ligger i projektet, og det, man selv siger", () => {
  const { s, f, fil } = bolig(); let L = H.forloeb(s, f); assert.equal(L.faser[0].klar, true); assert.equal(L.nu, 1); assert.equal(L.faser[2].trin[0].fundet, "scan0012.pdf");
  s.knowledge.push(fil("3", "Noter.txt", "Vi mangler stadig en salgsopstilling og et energimærke fra mægleren, så ring til ham om det hele på mandag, når kontoret åbner igen")); assert.equal(H.forloeb(s, f).faser[1].trin[0].klar, false, "en omtale langt nede i en note er ikke papiret");
  f.trin = { opstilling: "ja", besigt: "nej" }; L = H.forloeb(s, f); assert.equal(L.nu, 2); assert.equal(L.ialt, 11); s.tasks.push({ id: "t", folder: "f", title: "Bestil eltjek", done: true }); assert.equal(H.forloeb(s, f).faser[2].trin[1].klar, true);
  assert.equal(H.forloeb(s, { ...f, type: "andet" }), null); assert.deepEqual(D.ind("info", "i", { name: "x", trin: { el: "ja", "<b>": "ja", bil: "måske" } }).trin, { el: "ja" });
});
test("det vigtigste: ramme, prisstigning og frister – og det, man har udsat, er væk", () => {
  const { s, f, fil } = bolig(), nu = Date.parse("2027-01-10T10:00:00"); assert.equal(H.ramme(f), 2500000); assert.equal(H.ramme({ instructions: "Budget: 250.000 kr." }), 250000); assert.equal(H.ramme({ instructions: "Budget: \nx 5" }), 0);
  s.knowledge.push(fil("4", "Tilbud tag.pdf", "Samlet pris 88.000 kr. inkl. moms", 10), fil("5", "Tilbud tag revideret.pdf", "Samlet pris 95.500 kr. inkl. moms", 20)); f.budget.push({ id: "b2", tekst: "Tag", beloeb: 88000 });
  const p = H.prisskift(s, f)[0]; assert.equal(p.forskel, 7500); assert.equal(p.linje, "b2"); f.budget.push({ id: "b3", tekst: "Køkken", beloeb: 100000 });
  s.tasks.push({ id: "o", folder: "f", title: "Svar mægler", due: "2027-01-08" }, { id: "a", folder: "f", title: "Lars' opgave", due: "2027-01-01", til: 2 }); const N = H.naeste(s, f, { nu, mig: 1, navn: () => "Lars" });
  assert.match(N[0].titel, /Svar mægler er over fristen/); assert.match(N[1].titel, /88\.000 kr\. over rammen/); assert.ok(N.findIndex((x) => x.hvorfor === "Lars har opgaven") > 1);
  f.senere = { [N[0].id]: nu + 1000 }; assert.notEqual(H.naeste(s, f, { nu, mig: 1 })[0].id, N[0].id); assert.equal(H.naeste(s, f, { nu: nu + 2000, mig: 1 })[0].id, N[0].id);
});
test("svar på siden: kun spørgsmål, og kun filer, svaret nævner, bliver kilder", () => {
  for (const x of ["Hvad koster taget?", "Mangler vi noget", "Er moms med?"]) assert.ok(H.erSpoergsmaal(x), x); for (const x of ["Tegn et hus", "Skriv en mail til Lars", "Hvad koster en vinduespudser på nettet?", "Lav en hjemmeside?"]) assert.ok(!H.erSpoergsmaal(x), x);
  const { s, f } = bolig(); assert.deepEqual(H.kilder(s, f, "Det står i Lånebevis Nordea.pdf.").map((x) => x.key), ["fil:1"]); assert.deepEqual(H.kilder(s, f, "Det ved jeg ikke"), []);
  const F2 = { folders: [f], her: "f" }; assert.equal(projektOrd("Hvad er det vigtigste i projektet", F2).goer, "naeste"); assert.deepEqual([projektOrd("Ordn selv nye filer i projektet", F2).til, projektOrd("Stop med at ordne filer i projektet", F2).til], [true, false]);
});
