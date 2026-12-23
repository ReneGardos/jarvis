import { test } from "node:test";
import assert from "node:assert/strict";
import { hash, merge3, mergeMessages, reattach, strip, syncAll, COLLECTIONS } from "../sync.js";

const B = (items) => merge3(items, items, {}).base;          // basis som efter en synkronisering

test("første synkronisering: forening af begge sider", () => {
  const r = merge3([{ id: "a", t: 1 }], [{ id: "b", t: 2 }], {});
  assert.deepEqual(r.items.map((x) => x.id), ["a", "b"]);
  assert.equal(r.conflicts, 0);
});

test("ændring på én side vinder over uændret version", () => {
  const base = B([{ id: "a", title: "Ring" }]);
  assert.equal(merge3([{ id: "a", title: "Ring til revisor" }], [{ id: "a", title: "Ring" }], base).items[0].title, "Ring til revisor");
  assert.equal(merge3([{ id: "a", title: "Ring" }], [{ id: "a", title: "Ring i morgen" }], base).items[0].title, "Ring i morgen");
});

test("sletning respekteres – men ikke hvis elementet blev ændret imens", () => {
  const base = B([{ id: "a", t: "x" }, { id: "b", t: "y" }]);
  // slettet på en anden enhed, uændret her → væk
  assert.deepEqual(merge3([{ id: "a", t: "x" }, { id: "b", t: "y" }], [{ id: "b", t: "y" }], base).items.map((x) => x.id), ["b"]);
  // slettet her, uændret derovre → forbliver slettet
  assert.deepEqual(merge3([{ id: "b", t: "y" }], [{ id: "a", t: "x" }, { id: "b", t: "y" }], base).items.map((x) => x.id), ["b"]);
  // slettet derovre men ændret her → beholdes og tælles som konflikt
  const r = merge3([{ id: "a", t: "ændret" }, { id: "b", t: "y" }], [{ id: "b", t: "y" }], base);
  assert.deepEqual(r.items.map((x) => x.id), ["a", "b"]);
  assert.equal(r.conflicts, 1);
});

test("ændret begge steder: nyeste tidsstempel vinder", () => {
  const base = B([{ id: "a", v: 0, updatedAt: 1 }]);
  const r = merge3([{ id: "a", v: "her", updatedAt: 5 }], [{ id: "a", v: "der", updatedAt: 9 }], base);
  assert.equal(r.items[0].v, "der");
  assert.equal(r.conflicts, 1);
});

test("samtaler: beskeder fra to enheder flettes – intet går tabt", () => {
  const start = { id: "c", title: "Tilbud", messages: [{ role: "user", content: "Hej", ts: 1 }] };
  const base = B([start]);
  const here = { ...start, messages: [...start.messages, { role: "assistant", content: "Svar A", ts: 2 }] };
  const there = { ...start, messages: [...start.messages, { role: "user", content: "Fra iPad", ts: 3 }] };
  const r = merge3([here], [there], base, "conversation");
  assert.deepEqual(r.items[0].messages.map((m) => m.content), ["Hej", "Svar A", "Fra iPad"]);
  assert.equal(mergeMessages([{ ts: 1, role: "u", content: "x" }], [{ ts: 1, role: "u", content: "x" }]).length, 1);
});

test("store billeder sendes ikke, men bevares lokalt", () => {
  const img = "data:image/png;base64," + "A".repeat(30000);
  const local = { id: "c", messages: [{ role: "user", content: "se", ts: 1, image: img }] };
  const sent = strip(local);
  assert.equal(sent.messages[0].image, undefined);
  assert.equal(reattach(sent, local).messages[0].image, img);
  // et uændret element med billede giver ingen ændring ved fletning
  const base = B([local]);
  const r = merge3([local], [sent], base, "conversation");
  assert.equal(r.items[0].messages[0].image, img);
  assert.equal(r.conflicts, 0);
});

test("fingeraftryk er uafhængigt af nøglernes rækkefølge", () => {
  assert.equal(hash({ a: 1, b: 2 }), hash({ b: 2, a: 1 }));
  assert.notEqual(hash({ a: 1 }), hash({ a: 2 }));
});

test("motor: to enheder synkroniserer via en falsk server, inkl. 409 og sletning", async () => {
  globalThis.localStorage ??= { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = v; } };
  const server = {};
  let failOnce = true;
  const api = async (path, opts = {}) => {
    const name = decodeURIComponent(path.split("/").pop());
    const doc = (server[name] ||= { rev: 0, data: [] });
    if (opts.method !== "PUT") return JSON.parse(JSON.stringify(doc));
    if (name === "tasks" && failOnce) {                  // en anden enhed skrev lige før os
      failOnce = false;
      doc.rev++; doc.data = [...doc.data, { id: "fra-andet", title: "Andet sted" }];
    }
    if (opts.body.base_rev !== doc.rev) { const e = new Error("409"); e.status = 409; e.body = JSON.parse(JSON.stringify(doc)); throw e; }
    doc.rev++; doc.data = opts.body.data; return { rev: doc.rev };
  };
  const mk = () => ({ settings: { profile: { navn: "René" } }, tasks: [], conversations: [], memories: [], knowledge: [{ id: "s", kind: "seed" }],
    projects: [], folders: [], cadProjects: [], runs: [], meetings: [], business: { customers: [], employees: [], jobs: [], invoices: [] } });
  const phone = mk(), ipad = mk();
  phone.tasks.push({ id: "t1", title: "Ring" });
  const deps = (st, user) => ({ api, state: st, save: () => {}, isConnected: () => true, userKey: user });
  localStorage._m = {};
  await syncAll(deps(phone, "phone"));
  assert.deepEqual(phone.tasks.map((t) => t.id).sort(), ["fra-andet", "t1"]);
  await syncAll(deps(ipad, "ipad"));
  assert.deepEqual(ipad.tasks.map((t) => t.id).sort(), ["fra-andet", "t1"]);
  assert.equal(ipad.knowledge.filter((k) => k.kind === "seed").length, 1);   // startviden røres ikke
  // iPad sletter t1 → telefonen får sletningen
  ipad.tasks = ipad.tasks.filter((t) => t.id !== "t1");
  await syncAll(deps(ipad, "ipad"));
  await syncAll(deps(phone, "phone"));
  assert.deepEqual(phone.tasks.map((t) => t.id), ["fra-andet"]);
  assert.equal(Object.keys(COLLECTIONS).length, 25);           // + jobsøgning · kursalarmer;           // 4.4: + regninger · 5.1: + firmaer, tilbud, udgifter · 6.1: + juridiske sager · ejendomme
  assert.ok(!server.users && !server.settings);         // lokale profiler og indstillinger sendes ikke
});

// ---- Ny enhed må aldrig tømme det, der er gemt (fundet 23/12: tom beholdning og profil overskrev server og gammel telefon) ----
function verden() {
  const server = {}, kopi = (x) => JSON.parse(JSON.stringify(x));
  const api = async (p, o = {}) => { const n = p.split("/").pop(); server[n] ??= { rev: 0, data: [] }; if (o.method === "PUT") { server[n] = { rev: server[n].rev + 1, data: kopi(o.body.data) }; return { rev: server[n].rev }; } return kopi(server[n]); };
  const enhed = (settings) => { const d = {}, state = { settings, business: {} };
    return { state, sync: async () => { globalThis.localStorage = { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v; }, removeItem: (k) => { delete d[k]; } }; const r = await syncAll({ api, state, save() {}, isConnected: () => true, userKey: "u" }); assert.equal(r.error, null); } }; };
  return { server, enhed };
}
const telefon = () => ({ trader: { watch: ["novo", "TSLA"] }, profile: { navn: "René", firma: "Gardos", om: "Kan lide korte svar" }, jobsoeg: { by: "Viborg", titel: "Tømrer" },
  invest: { holdings: [{ id: "h1", sym: "NVDA", antal: 10, kurs: 100, dato: "" }], maal: { nvda: 60 }, opspar: { md: 2000 }, vaerdi: [{ dato: "2026-12-21", v: 100 }, { dato: "2026-12-22", v: 110 }], bud: [{ dato: "2026-12-22", bud: [{ sym: "NVDA", kurs: 1 }] }] } });

test("en ny, tom enhed henter det gemte og sletter intet – heller ikke på den gamle telefon", async () => {
  const { server, enhed } = verden(), a = enhed(telefon()), b = enhed({ trader: { watch: ["novo", "vestas", "mærsk", "AAPL", "NVDA", "btc"] }, invest: { holdings: [] }, profile: { navn: "René", firma: "", om: "" }, jobsoeg: { by: "" } });
  await a.sync(); await b.sync(); await b.sync(); await a.sync();
  for (const [navn, x] of [["ny", b], ["gammel", a]]) {
    const i = x.state.settings.invest;
    assert.deepEqual(i.holdings.map((h) => h.sym), ["NVDA"], navn); assert.deepEqual(x.state.settings.trader.watch, ["novo", "TSLA"], navn); assert.equal(x.state.settings.profile.om, "Kan lide korte svar", navn); assert.equal(x.state.settings.jobsoeg.titel, "Tømrer", navn);
    assert.deepEqual(i.maal, { nvda: 60 }, navn); assert.equal(i.opspar.md, 2000, navn); assert.deepEqual(i.vaerdi.map((v) => v.v), [100, 110], navn); assert.equal(i.bud.length, 1, navn); assert.equal(i.bud[0].id, undefined, navn);
  }
  const rev = JSON.stringify(Object.fromEntries(Object.entries(server).map(([k, v]) => [k, v.rev]))); await a.sync(); await b.sync(); await a.sync();
  assert.equal(JSON.stringify(Object.fromEntries(Object.entries(server).map(([k, v]) => [k, v.rev]))), rev);       // ingen evig ping-pong mellem enhederne
});

test("almindelige rettelser og sletninger følger stadig med, og samtidige køb lægges sammen", async () => {
  const { enhed } = verden(), a = enhed(telefon()), b = enhed({}); await a.sync(); await b.sync();
  a.state.settings.invest.holdings.push({ id: "h2", sym: "novo", antal: 1, kurs: 0, dato: "" }); b.state.settings.invest.holdings.push({ id: "h3", sym: "btc", antal: 1, kurs: 0, dato: "" });
  await a.sync(); await b.sync(); await a.sync();
  for (const x of [a, b]) assert.deepEqual(x.state.settings.invest.holdings.map((h) => h.id).sort(), ["h1", "h2", "h3"]);
  a.state.settings.invest.holdings = []; await a.sync(); await b.sync(); assert.deepEqual(b.state.settings.invest.holdings, []);        // slettet med vilje på én enhed → også væk på den anden
  b.state.settings.profile.om = ""; await b.sync(); await a.sync(); assert.equal(a.state.settings.profile.om, "");
});
