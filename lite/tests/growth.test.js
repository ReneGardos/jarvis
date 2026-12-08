import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor } from "../chat-actions.js";
import { needsActions } from "../budget.js";
import { quoteStats } from "../firms.js";
import { adLibraryUrl, checkAd, parseResearch, parseVariants, researchPrompt, rewritePrompt } from "../ads.js";
import { waitingItems, weekStats } from "../waiting.js";

const NOW = new Date("2026-12-07T12:00:00Z");
const q = (o) => ({ id: "q" + o.nr, kunde: "k1", dato: "2026-12-01", gyldig: "2026-12-31", linjer: [{ tekst: "x", antal: 1, pris: 1000 }], status: "sendt", ...o });

test("tilbud: konvertering regnes af de afgjorte, og gamle/udløbende tilbud findes", () => {
  const s = quoteStats({ quotes: [q({ nr: 1, status: "accepteret" }), q({ nr: 2, status: "accepteret", linjer: [{ tekst: "y", antal: 2, pris: 500 }] }), q({ nr: 3, status: "afvist" }), q({ nr: 4, dato: "2026-11-20" }), q({ nr: 5, dato: "2026-12-05", gyldig: "2026-12-09" }), q({ nr: 6, status: "kladde" })] }, NOW);
  assert.equal(s.konvertering, 67); assert.equal(s.vundet_vaerdi, 2000); assert.equal(s.ude, 2); assert.equal(s.kladder, 1);
  assert.deepEqual(s.foelg_op.map((x) => x.nr), [4]); assert.deepEqual(s.udloeber.map((x) => x.nr), [5]);
  assert.equal(quoteStats({ quotes: [q({ nr: 1 })] }, NOW).konvertering, null);
});

test("annoncer: link til biblioteket, længdetjek og påstande der kræver dokumentation", () => {
  const u = new URL(adLibraryUrl("Hansen & Søn"));
  assert.equal(u.hostname, "www.facebook.com"); assert.equal(u.searchParams.get("q"), "Hansen & Søn"); assert.equal(u.searchParams.get("country"), "DK");
  assert.deepEqual(checkAd({ overskrift: "Nyt tag?", tekst: "Få et fast tilbud på 24 timer." }), []);
  const a = checkAd({ overskrift: "x".repeat(41), tekst: "Markedets BEDSTE tag!! 100 % garanti – kun i dag. " + "y".repeat(100) });
  assert.equal(a.length, 6);
  assert.deepEqual(parseResearch("ingen json"), { vinkler: [], tilbud: [], huller: [], ideer: [], usikkert: true });
  assert.equal(parseResearch('{"vinkler":["pris"],"ideer":["a"]}').usikkert, false);
  const v = parseVariants('{"varianter":[{"navn":"Kort","overskrift":"Nyt tag?","tekst":"Fast pris på 24 timer.","knap":"Få tilbud"},{"tekst":""},{"navn":"B","overskrift":"O","tekst":"GARANTI"}]}');
  assert.equal(v.length, 2); assert.equal(v[0].advarsler.length, 0); assert.ok(v[1].advarsler.length);
  assert.match(researchPrompt("X", "kilder")[0].content, /gæt ikke/); assert.match(rewritePrompt("tekst")[0].content, /opfind ALDRIG/);
});

test("venter på dig: det vigtigste først – svar, forfaldne fakturaer og alarmer før kladder", () => {
  const s = { customers: [{ id: "k1", navn: "Hansen" }], frist: 8,
    leads: { list: [{ navn: "A", status: "udkast", udkast: { subject: "Hej" }, oprettet: "2026-12-06" }, { navn: "B", status: "sendt", sendt: "2026-11-30" }, { navn: "C", status: "svar", sendt: "2026-12-05" }, { navn: "D", status: "moede", sendt: "2026-12-04" }] },
    trader: { alerts: [{ navn: "Novo", retning: "over", graense: 800, ramt: "2026-12-06" }, { navn: "Gammel", retning: "under", graense: 1, ramt: "2026-11-01" }, { navn: "Ikke ramt", retning: "over", graense: 9 }] },
    quotes: [q({ nr: 4, dato: "2026-11-20" }), q({ nr: 6, status: "kladde" })], invoices: [{ nr: 1001, kunde: "k1", dato: "2026-11-20", status: "sendt" }, { nr: 1002, kunde: "k1", dato: "2026-12-06", status: "sendt" }] };
  const it = waitingItems(s, NOW);
  assert.deepEqual(it.map((i) => i.vigtig), [3, 3, 3, 2, 2, 2, 1]);
  assert.ok(it.some((i) => /Kursalarm: Novo/.test(i.titel)) && !it.some((i) => /Gammel|Ikke ramt/.test(i.titel)));
  assert.ok(it.some((i) => /Faktura 1001 til Hansen er forfalden/.test(i.titel)) && !it.some((i) => /1002/.test(i.titel)));
  assert.ok(it.some((i) => i.sig === "send mailen til A") && it.some((i) => /Følg op på B/.test(i.titel)));
  const w = weekStats(s, NOW);
  assert.equal(w.mails_sendt, 3); assert.equal(w.moeder, 1); assert.equal(w.svar, 2); assert.equal(w.leads_nye, 1);
  assert.deepEqual(waitingItems({}, NOW), []);
});

test("fra chatten: overblik, konvertering, konkurrent-research og omskrivning – uden at opdigte", async () => {
  state.business = { customers: [{ id: "k1", navn: "Hansen" }], quotes: [q({ nr: 1, status: "accepteret" }), q({ nr: 2, status: "afvist" })], invoices: [] };
  state.settings.leads = { list: [{ id: "1", navn: "A", status: "udkast", udkast: { subject: "Hej", text: "x" } }], profil: {} };
  const deps = { isConnected: () => true, api: { search: async (s) => ({ answer: "Hansen Tag reklamerer med fast pris.", sources: [{ title: "Hansen Tag", url: "https://hansentag.dk" }] }) },
    generate: async (m) => (/marketinganalytiker/.test(m[0].content) ? '{"vinkler":["Fast pris"],"tilbud":[],"huller":["Ingen taler om garanti"],"ideer":["Vis før/efter"],"usikkert":false}' : '{"varianter":[{"navn":"Kort og direkte","overskrift":"Nyt tag?","tekst":"Fast pris inden 24 timer.","knap":"Få tilbud"}]}') };
  const w = await runControl({ tool: "waiting" }, deps);
  assert.ok(w.ok, w.text); assert.match(w.text, /1 ting venter/); assert.match(w.html, /Udkast til A er klar/);
  assert.match((await runControl({ tool: "quote_stats" }, deps)).text, /50 % af de afgjorte tilbud/);
  const r = await runControl({ tool: "ads_research", konkurrent: "Hansen Tag" }, deps);
  assert.ok(r.ok, r.text); assert.match(r.html, /facebook\.com\/ads\/library/); assert.match(r.text, /Fast pris/);
  assert.equal((await runControl({ tool: "ads_research" }, deps)).ok, false);
  const o = await runControl({ tool: "ads_rewrite", tekst: "Vi laver tage i hele Midtjylland til fast pris." }, deps);
  assert.ok(o.ok, o.text); assert.match(o.html, /Nyt tag\?/); assert.match(o.text, /Du opretter selv annoncen/);
  assert.equal((await runControl({ tool: "ads_rewrite", tekst: "kort" }, deps)).ok, false);
});

test("chatten får de nye værktøjer ved de rigtige ord", () => {
  for (const t of ["hvad venter på mig", "skriv min annonce om", "undersøg annoncerne fra konkurrenten Hansen", "hvor mange tilbud blev til ordrer"]) { assert.ok(needsActions(t), t); assert.match(controlHelpFor(t), /"tool":"waiting"/, t); }
  assert.doesNotMatch(controlHelpFor("del en boligannonce"), /ads_research/);
});

test("forsidekort: venter, leads, tilbud, papirkonto og kursalarmer tegnes ud fra enhedens egne data", async () => {
  const { LIB, CATS, parseIntent, suggestFor } = await import("../widget-lib.js");
  const { newPaper, paperTrade } = await import("../trader.js");
  assert.equal(CATS.salg, "Salg og marked");
  const st = { business: { customers: [{ id: "k1", navn: "Hansen" }], quotes: [q({ nr: 1, status: "accepteret" }), q({ nr: 2, status: "afvist" }), q({ nr: 4, dato: "2026-11-20" })], invoices: [] },
    settings: { leads: { list: [{ navn: "A", status: "udkast", score: 8, udkast: { subject: "Hej" } }, { navn: "B", status: "sendt", sendt: "2026-11-30" }] },
      trader: { paper: paperTrade(newPaper(1000), { key: "n", navn: "Novo", side: "koeb", antal: 5, kurs: 100 }).acc, last: { n: 120 }, lastAt: "2026-12-07T10:00:00Z", watch: ["novo"], alerts: [{ key: "n", navn: "Novo", retning: "over", graense: 110, ramt: "2026-12-07" }] } } };
  const ctx = { state: st, now: NOW }, draw = (t, c = {}) => LIB[t].render(LIB[t].load(c, ctx), c);
  for (const t of ["venter", "leadpipe", "tilbudkonv", "papirkonto", "kursalarmer"]) { assert.equal(LIB[t].cat, "salg", t); assert.equal(LIB[t].local, true, t); }
  const v = draw("venter", { max: 5 });
  assert.match(v, /<b>4<\/b>/); assert.match(v, /Udkast til A er klar/); assert.match(v, /data-wask="Hvad venter på mig"/);
  assert.match(draw("leadpipe"), /Følg op: B/); assert.match(draw("tilbudkonv"), /<b>50 %<\/b>/); assert.match(draw("tilbudkonv"), /Følg op: tilbud 4 · Hansen/);
  const p = draw("papirkonto"); assert.match(p, /<b>1\.100<\/b>/); assert.match(p, /\+10,0 %/); assert.match(p, /Legepenge/);
  assert.match(draw("kursalarmer"), /Novo over 110,00/); assert.match(draw("kursalarmer"), /ramt 2026-12-07/);
  // tomme data giver en venlig besked – ingen fejl og ingen opdigtede tal
  const tom = { state: { business: {}, settings: {} }, now: NOW };
  for (const t of ["venter", "leadpipe", "tilbudkonv", "papirkonto", "kursalarmer"]) assert.equal(typeof LIB[t].render(LIB[t].load({}, tom), {}), "string", t);
  assert.match(LIB.leadpipe.render(LIB.leadpipe.load({}, tom), {}), /Ingen leads endnu/);
  assert.ok(parseIntent("vis mine leads og hvad der venter på mig").some((w) => w.type === "leadpipe"));
  assert.ok(suggestFor(st, {}).some((x) => x.type === "venter"));
});

test("manglerne: svar fra leads findes i indbakken, nyheder vises, dagsbudgettet stopper køb, og agenternes godkendelser er med i overblikket", async () => {
  const { matchReplies } = await import("../leads.js");
  const { budgetCheck, newPaper, autoCheckAlerts, _clearCache } = await import("../trader.js");
  // --- svar: samme adresse, kollega på firmadomænet, men aldrig "en anden på gmail" og aldrig mails fra før vi skrev
  const leads = [{ id: "1", navn: "Viborg Tømrer", status: "sendt", sendt: "2026-12-01", email: "info@viborgtomrer.dk" }, { id: "2", navn: "Hansen", status: "sendt", sendt: "2026-12-01", email: "hansen@gmail.com" },
    { id: "3", navn: "Gammel", status: "sendt", sendt: "2026-12-05", email: "a@gammel.dk" }, { id: "4", navn: "Ny", status: "ny", email: "x@ny.dk" }];
  const mails = [{ uid: "9", from: "Per@ViborgTomrer.dk", from_name: "Per", subject: "Re: Ny hjemmeside", date: "2026-12-03T10:00:00" }, { uid: "8", from: "en.anden@gmail.com", subject: "Hej", date: "2026-12-04" }, { uid: "7", from: "a@gammel.dk", subject: "Gammel tråd", date: "2026-12-02" }, { uid: "6", from: "x@ny.dk", subject: "?", date: "2026-12-06" }];
  assert.deepEqual(matchReplies(leads, mails).map((h) => [h.id, h.uid]), [["1", "9"]]);
  state.settings.leads = { list: leads.map((l) => ({ ...l })), profil: {} };
  const deps = { isConnected: () => true, api: { mail: { inbox: async () => mails }, approvals: { list: async () => ({ approvals: [{ id: 5, agent: "Sekretær", tool: "send_email", summary: "Sende tilbud til Hansen", reason: "Kunden rykkede", risk: 3, status: "pending" }, { id: 6, agent: "X", summary: "gammel", status: "approved" }] }) } } };
  const r = await runControl({ tool: "lead_replies" }, deps);
  assert.ok(r.ok, r.text); assert.match(r.text, /1 har svaret: Viborg Tømrer/); assert.equal(state.settings.leads.list[0].status, "svar"); assert.equal(state.settings.leads.list[1].status, "sendt");
  assert.match((await runControl({ tool: "lead_replies" }, deps)).text, /Ingen nye svar/);                                        // samme mail tæller ikke to gange
  assert.equal((await runControl({ tool: "lead_replies" }, { ...deps, api: { mail: { inbox: async () => { throw new Error("401"); } } } })).ok, false);
  // --- overblik: agentens handling med høj risiko står øverst; godkendte er ikke med
  const w = await runControl({ tool: "waiting" }, deps);
  assert.match(w.html, /Agenten Sekretær vil: Sende tilbud til Hansen/); assert.doesNotMatch(w.html, /gammel/); assert.match(w.html, /åbn Agenter/);
  assert.ok((await runControl({ tool: "waiting" }, { isConnected: () => false, api: {} })).ok);                                   // uden server: kun det lokale
  // --- dagsbudget
  const acc = { ...newPaper(100000), handler: [{ dato: "2026-12-08", gevinst: -1500 }, { dato: "2026-12-08", gevinst: 300 }, { dato: "2026-12-07", gevinst: -9000 }] };
  assert.equal(budgetCheck(acc, { max_handler: 3 }, "2026-12-08").ok, true); assert.match(budgetCheck(acc, { max_handler: 2 }, "2026-12-08").grund, /loft på 2 handler/);
  assert.match(budgetCheck(acc, { max_tab_pct: 1 }, "2026-12-08").grund, /tabt 1\.500 i dag/); assert.equal(budgetCheck(acc, { max_tab_pct: 2 }, "2026-12-08").ok, true);
  assert.equal(budgetCheck(acc, { max_handler: 1, max_tab_pct: 0.1 }, "2026-12-08", "saelg").ok, true);                             // man skal altid kunne sælge
  // --- nyheder + budget + alarmtjek gennem chatten
  _clearCache(); state.settings.trader = undefined;
  const c = Array.from({ length: 80 }, (_, i) => 100 + i), sen = Object.fromEntries(c.map((x, i) => [new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10), x]));
  const api = { calls: 0, async get() { this.calls++; return { symbol: { navn: "Novo Nordisk", yahoo: "NOVO-B.CO" }, seneste: sen, nyheder: { score: 0.4, metode: "AI", opsummering: "Gode tal.", items: [{ titel: "Novo løfter forventningerne", kilde: "borsen.dk", dato: "2026-12-08", url: "https://borsen.dk/x" }, { titel: "Farligt link", url: "javascript:alert(1)", kilde: "x" }] } }; } };
  const tdeps = { isConnected: () => true, api };
  const n = await runControl({ tool: "trade_news", symbol: "novo" }, tdeps);
  assert.ok(n.ok, n.text); assert.match(n.text, /overvejende positiv/); assert.match(n.html, /href="https:\/\/borsen\.dk\/x"/); assert.doesNotMatch(n.html, /javascript:/);
  assert.match((await runControl({ tool: "trade_paper", max_handler: 1, max_tab_pct: 2 }, tdeps)).text, /højst 1 handler om dagen/);
  assert.ok((await runControl({ tool: "trade_paper", koeb: "novo", antal: 1 }, tdeps)).ok);
  assert.match((await runControl({ tool: "trade_paper", koeb: "novo", antal: 1 }, tdeps)).text, /loft på 1 handler/);
  assert.ok((await runControl({ tool: "trade_paper", saelg: "novo", antal: "alt" }, tdeps)).ok);
  state.settings.trader.alerts = [{ key: "novo-b.co", symbol: "novo", navn: "Novo Nordisk", retning: "over", graense: 150 }];
  const t0 = Date.parse("2026-12-08T12:00:00Z");
  assert.deepEqual((await autoCheckAlerts(api, t0)).map((h) => h.navn), ["Novo Nordisk"]);
  state.settings.trader.alerts.push({ key: "novo-b.co", symbol: "novo", navn: "Novo Nordisk", retning: "over", graense: 160 });
  assert.equal((await autoCheckAlerts(api, t0 + 60000)).length, 0);                                                                // højst hver halve time
  assert.equal((await autoCheckAlerts(api, t0 + 31 * 60000)).length, 1);
  assert.deepEqual(await autoCheckAlerts({ get: async () => { throw new Error("net"); } }, t0 + 99 * 60000), []);
  for (const t of ["har de svaret", "nyheder om novo", "sæt et dagsbudget"]) assert.ok(needsActions(t), t);
  assert.match(controlHelpFor("har nogen svaret på mine mails"), /lead_replies/); assert.match(controlHelpFor("nyheder om novo aktien"), /trade_news/);
});
