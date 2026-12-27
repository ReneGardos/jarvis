// Stabschefen i appen: hvilke sætninger han tager uden AI, og hvad kortene viser (kilde, sikkerhed, ingen HTML fra andre).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { anbefalingerHtml, anbefalingHtml, faerdighedHtml, oekonomiHtml, oekonomiTekst, opslagHtml, overblikHtml, overblikTekst, rapportHtml, reglerHtml, udkastHtml, vilStab as v } from "../stab.js";
import { ACTIONS, controlHelpFor, describe, groupOfTool, isAuto, parseControl } from "../chat-actions.js";
import { vilForretning } from "../biz-vil.js";
import { parse } from "../commands.js";
import { koerStab } from "../stab-ui.js";
import { planHtml, planTekst } from "../stab.js";
import { HJEM_NYT, hjemHtml, laegPaa, naeste } from "../hjem.js";
import { buildDay } from "../day.js";
import { state } from "../core.js";

const rec = (x = {}) => ({ id: 7, title: "Anna venter på svar", found: "Mailen kom for 4 dage siden.", why: "Hun er kunde.", advice: "Jeg skriver et udkast.", benefit: "Ingen venter.", priority: "important", nature: "fact", source: "mail", area: "pligt", approval: true,
  evidence: [{ label: "Mail fra anna@x.dk", source: "Mail", certainty: "external" }], action: { type: "job", label: "Skriv et udkast" }, ...x });

test("tydelige sætninger går til Stabschefen, resten går som før", () => {
  for (const [t, tool] of [["Jarvis, organisér min dag.", "stab_plan"], ["planlæg min uge", "stab_plan"], ["Sæt mælk og 2 brød på indkøbslisten", "stab_indkoeb"], ["vis indkøbslisten", "stab_indkoeb"], ["organiser mit liv", "stab_overblik"], ["Hvad har jeg glemt?", "stab_overblik"], ["Tjek om jeg har glemt at svare nogen", "stab_overblik"], ["Hvem mangler jeg at svare?", "stab_overblik"],
    ["Gennemgå min økonomi", "stab_oekonomi"], ["Find alle regninger, der forfalder denne måned", "stab_oekonomi"], ["Hvad skal jeg nå denne uge?", "stab_rapport"], ["lav en månedsrapport", "stab_rapport"], ["Vis alt om Nordic Kontor", "stab_slaaop"],
    ["Lær at læg alle regninger fra Norlys i Regninger", "stab_laer"], ["Hver gang jeg får en regning fra Norlys, så læg den i Regninger", "stab_laer"]]) assert.equal(v(t)?.tool, tool, t);
  for (const t of ["Hvad ved du om fotosyntese?", "Hvad skal jeg lave til aftensmad", "organiser mine billeder i mapper", "Skriv en mail til Anna", "Hvad er klokken", "lær mig fransk", "Gennemgå min forretningsplan", "", "hver gang", "Find en forretning, jeg kan starte for 10.000 kr"]) assert.equal(v(t), null, t);
  assert.equal(v("Hvem mangler jeg at svare?").kun, "mail");
  assert.equal(v("Vis alt om Nordic Kontor").q, "nordic kontor");
  assert.equal(v("Planlæg min uge").dage, 7); assert.equal(v("Skriv mælk og brød på indkøbslisten").tilfoej, "mælk og brød");
  for (const t of ["Gennemgå min økonomi", "Hvad har jeg glemt?", "organisér min dag", "sæt mælk på indkøbslisten"]) { assert.equal(vilForretning(t), null, t); assert.equal(parse(t), null, t); }   // ingen anden genkender tager dem
  assert.deepEqual(parse("åbn stabschefen"), { type: "open", view: "stab" });
});

test("værktøjerne er kendte i chatten, læser kun, og AI'en får dem, når det passer", () => {
  for (const t of ["stab_overblik", "stab_slaaop", "stab_oekonomi", "stab_rapport", "stab_laer"]) { assert.ok(ACTIONS[t].server && isAuto({ tool: t }), t); assert.equal(groupOfTool(t), "stab"); }
  assert.match(controlHelpFor("har jeg glemt noget i denne uge?"), /stab_overblik/);
  assert.equal(describe({ tool: "stab_rapport", periode: "uge" }), "ugen");
  assert.equal(parseControl('```json\n{"tool":"stab_slaaop","q":"Holm"}\n```')[0].q, "Holm");
});

test("en anbefaling viser fund, grund, forslag, gevinst, kilde og sikkerhed", () => {
  const h = anbefalingHtml(rec({ nature: "inferred" }));
  for (const x of ["Anna venter på svar", "Vigtigt", "sluttet sig til", "Hvorfor", "Hun er kunde", "Gevinst", "Mail fra anna@x.dk", "kommer udefra", "Skriv et udkast", "ikke sendt noget uden dit ja", 'data-stab="reject"', 'data-stab="snooze"']) assert.ok(h.includes(x), x);
  assert.ok(!anbefalingHtml(rec({ action: { type: "open", go: "bills", label: "Se regningen" } })).includes("data-note"), "kun opgaver kan få en besked med");
  assert.match(anbefalingerHtml([], { kun: "mail" }), /ingen|nogen, der venter/);
  assert.equal((anbefalingerHtml([rec(), rec({ source: "app" })], { kun: "mail" }).match(/data-rid/g) || []).length, 1);
  assert.match(anbefalingerHtml(Array.from({ length: 9 }, (_, i) => rec({ id: i })), { max: 6 }), /Og 3 til/);
});

test("tekst fra mails og kalendere kan aldrig blive til HTML", () => {
  const x = '<img src=x onerror=alert(1)>"', o = { recommendations: [rec({ title: x, found: x, evidence: [{ label: x, source: x }], action: { type: "open", go: x, label: x } })], working: [{ goal: x, status: "running" }], done: [{ goal: x }], missing: [x] };
  const u = { navn: x, beskrivelse: x, mangler: x, definition: { trin: [x], vaerktoejer: [x], fortryd: x } };
  const c = { node: { type: "kunde", label: x }, items: [{ type: "mail", label: x, source: x, distance: 2, certainty: "inferred", path: [{ why: x, via: x, link: x, certainty: "inferred" }] }], others: [{ id: x, label: x }] };
  const s = { id: 1, navn: x, beskrivelse: x, status: "active", version: 1, starter: x, tal: {}, definition: { ...u.definition, naar: { haendelse: "mail" } }, koersler: [{ status: "failed", reasons: [x] }], hvorfor_ikke_auto: x };
  for (const h of [overblikHtml(o), udkastHtml(u), opslagHtml(c), faerdighedHtml(s), rapportHtml({ title: x, top: [{ title: x, advice: x }], sections: [{ title: x, items: [x] }], missing: [x] })]) assert.ok(!h.includes("<img") && !/data-[a-z]+="[^"]*"[^>\s=]*alert/.test(h), h);
  const back = udkastHtml(u).match(/data-udkast="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  assert.deepEqual(JSON.parse(back), u, "udkastet kan gemmes uændret");
});

test("økonomi siger, hvad der er forudsagt, og hvad der mangler", () => {
  const o = { privat: { forfaldne: [{ kreditor: "SKAT", beloeb: 100, forfald: "2026-12-10" }], naeste_30_dage: [], faste: [{ kreditor: "Norlys", beloeb: 480, hver: "måned", naeste: "2026-12-20" }], faste_pr_maaned: 480 }, prognose: [{ maaned: "2026-12", registreret: 0, forventet: 480 }], mangler: ["Saldo mangler"] };
  const h = oekonomiHtml(o); for (const x of ["SKAT", "en forudsigelse", "Saldo mangler", "december", "betaler aldrig"]) assert.ok(h.includes(x), x);
  const b = oekonomiHtml({ ...o, mangler: [], bank: { saldo: 500, efter_regninger: -100, ind: 0, ud: 20, faste: [], usaedvanlige: [{ hvem: "Shop", beloeb: 7000, dato: "2026-12-12" }] } }); assert.ok(b.includes("500 kr.") && b.includes("Shop") && b.includes("-100 kr."));
  assert.match(oekonomiHtml({ ...o, mangler: ["der er ingen bank forbundet"] }), /Forbind banken/);
  assert.ok(!h.includes("Firma denne måned")); assert.match(oekonomiTekst(o), /100 kr\./);
});

test("en færdighed kan kun slås til, når den er prøvet, og siger hvorfor den ikke må køre selv", () => {
  const s = (x) => faerdighedHtml({ id: 1, navn: "N", beskrivelse: "", status: "draft", version: 1, starter: "Når der kommer en mail", tal: { antal: 3, lykkedes: 2 }, definition: { trin: ["a"], vaerktoejer: ["bill_add"], naar: { haendelse: "mail" } }, koersler: [], ...x });
  assert.ok(s().includes('data-stab="proev"') && !s().includes('data-stab="til"')); assert.ok(s({ status: "tested", proevet: true }).includes('data-stab="til"'));
  const on = s({ status: "active", proevet: true, kan_auto: false, hvorfor_ikke_auto: "Den bruger mail_send, som kræver dit ja" }); assert.ok(on.includes("disabled") && on.includes("mail_send") && on.includes("2 af 3 lykkedes"));
});

test("reglerne viser de faste grænser, og der er kun tre niveauer at vælge", () => {
  const h = reglerHtml({ level: 1, levels: [0, 1, 2].map((id) => ({ id, navn: `n${id}`, tekst: "t" })), fixed: [{ navn: "Altid dig selv", tekst: "Betaling" }], quiet: { on: true, from: "22:00", to: "06:00" } });
  assert.equal((h.match(/name="stLv"/g) || []).length, 3); assert.match(h, /value="1" checked/); assert.match(h, /Altid dig selv/); assert.match(h, /22:00/);
});

test("chatværktøjerne kalder serveren og giver et kort med tekst til oplæsning", async () => {
  const kald = [], api = { get: async (p) => { kald.push(p); return p.includes("context") ? { node: null, items: [], text: "Jeg har intet om det." } : { title: "Uge 52", top: [], sections: [], text: "Uge 52" }; }, post: async (p, b) => { kald.push([p, b]); return { recommendations: [rec()], missing: ["mail"] }; } };
  const r = await koerStab({ tool: "stab_overblik" }, { api }); assert.ok(r.ok && r.html.includes("data-rid") && r.html.includes("Ikke med") && r.text.includes("Der er én ting"));
  await koerStab({ tool: "stab_rapport", periode: "uge" }, { api }); await koerStab({ tool: "stab_rapport", periode: "../x" }, { api }); await koerStab({ tool: "stab_slaaop", q: "A & B" }, { api });
  assert.deepEqual(kald, [["/api/personal/refresh", {}], "/api/personal/report?kind=uge", "/api/personal/report?kind=dag", "/api/personal/context?q=A%20%26%20B"]);
  assert.equal(overblikTekst({ recommendations: [] }), "Der er ikke noget, du skal tage stilling til lige nu.");
});

test("siden ligger i menuen og i offline-listen, og knapperne virker i gamle samtaler", () => {
  const f = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  assert.match(f("index.html"), /data-tool="stab"/); assert.match(f("index.html"), /stab\.css/); assert.match(f("sw.js"), /"stab\.js", "stab-ui\.js", "stab\.css"/); assert.match(f("app.js"), /closest\?\.\("\[data-stab\]"\)/);
});

test("planen viser opgaver, der kan vælges fra, mellem aftaler, der står fast", () => {
  const x = "<b onclick=x>", p = { blocks: [{ id: "t", title: x, start: "2026-12-28T09:00:00+01:00", end: "2026-12-28T09:45:00+01:00", why: "Frist i dag", guess: true, part: 1, parts: 2 }], events: [{ id: "e", title: "Tandlæge", start: "2026-12-28T08:00:00+01:00", end: "2026-12-28T08:30:00+01:00", location: "Odense" }],
    unplaced: [{ title: "Regnskab", minutes: 60, why: "Frist i dag", late: true }], timeline: [{ kind: "Regning", title: "SKAT", date: "2026-12-30", time: "", go: "bills", sub: "" }], missing: [] };
  const h = planHtml(p); assert.ok(h.indexOf("Tandlæge") < h.indexOf("data-blok") && h.includes("(1 af 2)") && h.includes("et skøn") && h.includes("Fristen ryger") && h.includes("SKAT") && !h.includes(x));
  assert.equal((h.match(/data-blok/g) || []).length, 1); assert.ok(!planHtml(p, { kort: true }).includes("SKAT")); assert.match(planTekst(p), /ikke plads til 1 ting/); assert.match(planHtml({ blocks: [], events: [], unplaced: [] }), /ingen opgaver/);
});

test("hjem: indkøb uden gentagelser, faste pligter og rejser", async () => {
  const l = []; assert.deepEqual(laegPaa(l, "mælk, 2 brød og smør"), ["Mælk", "2 brød", "Smør"]); assert.deepEqual(laegPaa(l, "MÆLK og ost"), ["Ost"]); l[0].done = true; assert.deepEqual(laegPaa(l, "mælk"), ["Mælk"]); assert.equal(l.length, 4);
  const f = (o) => new Map(Object.entries(o)), now = new Date("2026-12-27T10:00");
  assert.equal(HJEM_NYT.fast(l, f({ navn: "Filter", antal: "0", enhed: "30" })), false); assert.equal(HJEM_NYT.fast(l, f({ navn: "Filter", antal: "3", enhed: "30", sidst: "2026-09-01" })), true);
  assert.equal(HJEM_NYT.rejse(l, f({ navn: "Rom", fra: "snart" })), false); assert.equal(HJEM_NYT.rejse(l, f({ navn: "<i>Rom", fra: "2027-01-02" })), true);
  const p = l.find((x) => x.type === "fast"); assert.equal(p.dage, 90); assert.equal(naeste(p, now).dage, -27);
  const h = hjemHtml(l, now); assert.ok(h.includes("Skulle være gjort") && h.includes("5 ting mangler") && !h.includes("<i>Rom"));
  state.settings.hjem = []; const r = await koerStab({ tool: "stab_indkoeb", tilfoej: "kaffe" }, { api: null }); assert.ok(r.ok && r.html.includes("Kaffe") && /Skrevet på: Kaffe/.test(r.text)); assert.match((await koerStab({ tool: "stab_indkoeb" }, {})).text, /1 ting/);
});

test("forsiden får det vigtigste fra Stabschefen, men ikke det, den viser i forvejen", () => {
  const r = (id, kind, priority) => ({ id, kind, priority, title: `T${id}`, advice: "Gør noget" }), d = buildDay({ settings: {}, business: {} }, new Date("2026-12-27T10:00"), { raad: [r(1, "aftale_konflikt", "urgent"), r(2, "regning_forfalden", "urgent"), r(3, "dokument_frist", "important"), r(4, "mail_ubesvaret", "low")] });
  assert.deepEqual(d.nu.map((x) => x.title), ["T1", "T3"]); assert.equal(d.nu[0].act.go, "stab");
});
