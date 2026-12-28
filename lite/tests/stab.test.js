// Stabschefen i appen: hvilke sætninger han tager uden AI, og hvad kortene viser (kilde, sikkerhed, ingen HTML fra andre).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { anbefalingerHtml, anbefalingHtml, faerdighedHtml, oekonomiHtml, oekonomiTekst, opslagHtml, overblikHtml, overblikTekst, rapportHtml, reglerHtml, udkastHtml, vilStab as v, vilStab } from "../stab.js";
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
  assert.match(f("index.html"), /data-tool="stab"/); assert.match(f("index.html"), /stab\.css/); assert.match(f("sw.js"), /"stab\.js", "stab-nu\.js", "stab-fam\.js", "stab-ui\.js", "stab\.css"/); assert.match(f("app.js"), /closest\?\.\("\[data-stab\]"\)/);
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

test("lige nu, råd og venter forstås uden AI, og almindelige spørgsmål går fri", async () => {
  const N = await import("../stab-nu.js"), nu = new Date("2026-12-27T10:00");   // søndag
  for (const [t, tool] of [["Hvad skal jeg gøre nu?", "stab_nu"], ["Jarvis, hvad er det vigtigste lige nu?", "stab_nu"], ["Jeg har en halv time", "stab_nu"], ["jeg er bagud", "stab_plan"], ["Hvem venter jeg på?", "stab_venter"]]) assert.equal(vilStab(t)?.tool, tool, t);
  assert.equal(vilStab("Jeg har 20 minutter, hvad kan jeg nå?").minutter, 20); assert.equal(vilStab("jeg har 2 timer").minutter, 120);
  assert.deepEqual(vilStab("Har jeg råd til en cykel til 5.499,50 kr?"), { tool: "stab_raad", beloeb: 5499.5, dato: "" }); assert.equal(vilStab("har jeg råd til 12.000 kr den 5/1").dato.slice(5), "01-05");
  const v = vilStab("Jeg venter på svar fra Anna Holm om prisen på vinduer inden fredag"); assert.deepEqual([v.tool, v.hvem, v.om], ["stab_venter", "Anna Holm", "prisen på vinduer"]); assert.match(v.dato, /^\d{4}-\d\d-\d\d$/);
  assert.equal(vilStab("jeg venter på svar fra SKAT").hvem, "SKAT");
  for (const t of ["har jeg råd til 2 børn", "har jeg råd til at købe hus", "jeg har 3 timer til Berlin", "jeg har 5 æbler", "hvad er det vigtigste i en kontrakt", "jeg venter på bussen", "hvad skal jeg gøre nu hvor min bil er gået i stykker"]) assert.equal(vilStab(t), null, t);
  assert.equal(N.tolkDato("fredag", nu), "2027-01-01"); assert.equal(N.tolkDato("søndag", nu), "2027-01-03"); assert.equal(N.tolkDato("5/1", nu), "2027-01-05"); assert.equal(N.tolkDato("om 2 uger", nu), "2027-01-10"); assert.equal(N.tolkDato("31/2", nu), ""); assert.equal(N.tolkDato("snart", nu), "");
});

test("lige nu viser ét skridt, springer det klarede over og siger, hvad tiden bygger på", async () => {
  const N = await import("../stab-nu.js"), x = "<b onclick=x>";
  const v = { headline: "2 aftaler.", window: 45, until: { title: x, start: "2026-12-28T11:00:00+01:00", travel: true }, calm: false, text: "A.", best: { type: "opgave", id: "a", title: x, minutes: 90, basis: "lignende", why: ["Frist i dag"] }, others: [{ type: "anbefaling", id: 4, title: "Holm", minutes: 2, basis: "skoen", why: [] }],
    load: [{ date: "2026-12-28", free: 60, busy: 0, due: 90 }], short: { date: "2026-12-28", minutes: 30 } };
  let h = N.nuHtml(v, [{ id: "a" }]); assert.ok(!h.includes(x) && h.includes("1 t 30 min, som lignende opgaver plejer") && h.includes("du skal af sted til") && h.includes("nustart") && h.includes("30 min for lidt") && h.includes("1 t 30 min med frist, 1 t ledig"));
  assert.ok(N.nuHtml(v, [{ id: "a", startet: Date.now() }]).includes("nustop"));
  const f = N.friskNu(v, [{ id: "a", done: true }]); assert.equal(f.best.id, 4); assert.ok(N.nuHtml(f).includes("nuvis"));
  h = N.nuHtml(N.friskNu(v, [{ id: "a", done: true }], new Set(["anbefaling:4"]))); assert.ok(h.includes("Der er ikke mere lige nu"));
  assert.ok(N.nuHtml(N.friskNu({ ...v, best: null, others: [], calm: true, text: "Det kan vente." })).includes("Det kan vente.")); assert.match(N.nuTekst(v), /Frist i dag\.$/);
});

test("sager, saldokurve og det, du venter på", async () => {
  const N = await import("../stab-nu.js"), r = (id) => ({ id, title: `T${id}`, priority: "low", action: { type: "job" } }), o = { recommendations: [r(1), r(2), r(3)], cases: [{ id: "kunde:k", label: "<i>Holm", ids: [1, 3] }, { id: "kunde:x", label: "X", ids: [2, 9] }], missing: [] };
  const d = N.delOp(o); assert.deepEqual([d.sager.length, d.loese.map((x) => x.id)], [1, [2]]); const h = overblikHtml(o, []); assert.equal((h.match(/data-rid=/g) || []).length, 3); assert.ok(h.includes('data-ids="1,3"') && !h.includes("<i>Holm"));
  const dage = [...Array(61)].map((_, n) => ({ dato: new Date(Date.UTC(2026, 11, 27 + n)).toISOString().slice(0, 10), saldo: n < 10 ? 5000 : -300 })), flow = { dage, lavest: { dato: dage[10].dato, saldo: -300 }, poster: [{ dato: dage[10].dato, hvem: "SKAT", beloeb: -5300, slags: "regning" }], usikkert: ["Jeg kender ingen fast indkomst."], kilde: "dig", fra: "2026-12-27", dagligt: null };
  const s = N.saldoHtml({ flow }); assert.ok(s.includes("mangle 300") && s.includes("−5.300") && s.includes("ingen fast indkomst") && !/NaN|undefined/.test(s)); assert.ok(N.saldoHtml({ flow: null }).includes("stSaldo"));
  const l = []; assert.equal(N.tilfoejVent(l, { hvem: " " }), null); const x = N.tilfoejVent(l, { hvem: "anna", om: "pris" }, new Date("2026-12-27T10:00")); assert.deepEqual([x.navn, x.dato], ["Anna", "2027-01-01"]);
  assert.ok(N.venterHtml(l, new Date("2027-01-02T10:00")).includes("Tid til at følge op")); state.settings.hjem = []; const k = await koerStab({ tool: "stab_venter", hvem: "Holm", dato: "2027-01-08" }, {}); assert.ok(k.ok && /8\. januar/.test(k.text) && k.html.includes("Holm")); assert.match((await koerStab({ tool: "stab_venter" }, {})).text, /1 svar/);
});

test("ur, luk dagen, flytning og agenternes svar", async () => {
  const N = await import("../stab-nu.js"), x = "<b onclick=x>", nu = Date.now();
  assert.equal(N.ur(nu - 12 * 6e4, 45, nu), "12 min af 45 min"); assert.equal(N.ur(nu - 50 * 6e4, 45, nu), "5 min over tiden");
  for (const t of ["Luk dagen", "afslut min dag", "hvad nåede jeg i dag?"]) assert.equal(vilStab(t)?.tool, "stab_luk", t); assert.equal(vilStab("luk døren"), null);
  const c = { done: [{ id: "d", title: x, minutes: 50 }], minutes: 50, left: [{ id: "a", title: "Moms", minutes: 60, to: "2026-12-30", room: true }, { id: "b", title: "Klar", to: "2026-12-29", room: true }], first: { title: "Kursus", start: "2026-12-28T08:00:00+01:00" } };
  const h = N.lukHtml(c, [{ id: "b", done: true }]); assert.ok(!h.includes(x) && h.includes("onsdag 30. december") && (h.match(/data-flyt/g) || []).length === 1 && h.includes("Kursus")); assert.match(N.lukTekst(c), /fundet en dag til dem/);
  const ts = [{ id: "a", due: "2026-12-27" }, { id: "k", due: new Date("2026-12-27T14:30").toISOString() }], f = N.flytTil(ts, [{ id: "a", to: "2026-12-30" }, { id: "k", to: "2026-12-31" }, { id: "væk", to: "2026-12-31" }, { id: "a", to: "nu" }]);
  assert.equal(f.length, 2); assert.equal(ts[0].due, "2026-12-30"); assert.equal(new Date(ts[1].due).getHours(), 14); assert.equal(new Date(ts[1].due).getDate(), 31);
  const a = N.arbejdeHtml({ working: [], done: [{ id: 1, goal: "G", answer: x, finished_at: "2026-12-27T10:00:00Z" }] }); assert.ok(!a.includes(x) && a.includes('data-job="1"'));
  assert.ok(N.nuHtml({ headline: "", best: null, others: [], text: "", fix: { solved: true, moves: [{ id: "a", title: x, to: "2026-12-30" }] }, evening: true }).match(/nufix[\s\S]*nuluk/));
});

test("familiens uge: sætningen forstås, gentages ikke og kan aflyses én gang", async () => {
  const F = await import("../stab-fam.js"), v = vilStab("Emma har fodbold hver tirsdag kl. 17-18.30, og jeg kører");
  assert.deepEqual(v, { tool: "stab_familie", hvem: "Emma", hvad: "fodbold", dag: 2, fra: "17:00", til: "18:30", koer: true });
  assert.deepEqual([vilStab("Noah går til spejder hver torsdag kl 18").koer, vilStab("jeg har yoga hver onsdag 19.15 til 20").hvem], [false, "Mig"]);
  for (const t of ["Emma har fødselsdag på tirsdag", "firmaet har underskud hver måned", "vi har møde hver mandag", "bussen kører hver time"]) assert.notEqual(vilStab(t)?.tool, "stab_familie", t);
  const l = [], nu = new Date("2026-12-27T10:00"), x = F.tilfoejAktivitet(l, v); F.tilfoejAktivitet(l, { ...v, hvem: "emma", fra: "16:00" }); assert.equal(l.length, 1); assert.equal(x.fra, "16:00"); assert.equal(F.tilfoejAktivitet(l, { ...v, fra: "99" }), null);
  const d = F.naesteGang(x, nu); assert.equal(d, "2026-12-29"); assert.equal(F.skiftAflyst(x, d, nu), true); assert.ok(F.familieHtml(l, nu).includes("Aflyst 29. dec")); assert.equal(F.skiftAflyst(x, d, nu), false);
  F.tilfoejAktivitet(l, { ...v, hvem: "<i>x" }); assert.ok(!F.familieHtml(l, nu).includes("<i>x"));
});

test("oplæsning og dokumentudgaver", async () => {
  const F = await import("../stab-fam.js");
  for (const [t, tool] of [["læs min plan op", "stab_plan"], ["Giv mig en briefing", "stab_brief"], ["læs dagen op", "stab_brief"], ["hvad er ændret i lejekontrakten?", "stab_aendret"], ["familiens uge", "stab_familie"]]) assert.equal(vilStab(t)?.tool, tool, t);
  assert.equal(vilStab("læs min plan op").hoejt, true); assert.notEqual(vilStab("hvad er ændret i tegningen")?.tool, "stab_aendret"); assert.equal(vilStab("læs artiklen op"), null);
  const b = F.briefTekst({ headline: "To aftaler.", best: { title: "Moms", why: ["Frist i dag"] }, others: [], fix: { solved: true, moves: [{ title: "Arkiv" }] } }, { recommendations: [{ title: "Moms", priority: "urgent" }, { title: "Holm venter", priority: "important" }, { title: "Lav", priority: "low" }], missing: ["mail"] });
  assert.ok(b.includes("skridt er: Moms. Frist i dag.") && b.includes("Holm venter") && !b.includes("Lav.") && b.includes("flytter Arkiv") && b.includes("ikke læse mail"), b);
  const h = F.aendretHtml({ text: "2 ændringer", names: { beloeb: "Beløb" }, changes: [{ kind: "beloeb", before: "<i>8.000", after: "9.500" }, { kind: "tekst", before: "", after: "Ny" }] }); assert.ok(h.includes("Beløb ændret") && h.includes("Tilføjet") && !h.includes("<i>8"));
});
