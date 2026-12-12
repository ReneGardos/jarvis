// Fordeleren: chat eller manager? Forsigtig med vilje. Kør: node --test tests/route.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { decideWithModel, route, routeMessage } from "../route.js";

const to = (t, ctx) => routeMessage(t, ctx).to;

test("almindelige beskeder bliver i chatten", () => {
  for (const t of ["Hej Jarvis", "Hvad er U-værdien for en hulmur med 190 mm isolering?", "Hvor mange kunder har jeg?",
    "Kan du forklare forskellen på en ApS og et A/S og hvad der passer bedst til mig?",
    "Skriv en venlig tekst til min hjemmeside om vinduespolering i Viborg",                 // én ting
    "Find oplysninger om Success Cleaning ApS i CVR-registret, tak",                        // én ting
    "Hvad synes du om min idé med at lave en app til tidsregistrering for rengøringsfolk?"])
    assert.equal(to(t), "chat", t);
});

test("tydelige flertrinsopgaver går til manageren", () => {
  const a = routeMessage("Undersøg hvad mine tre største konkurrenter i Viborg tager for vinduespolering, og lav derefter et tilbud til kunden Viborg Tandklinik");
  assert.equal(a.to, "manager"); assert.deepEqual(a.domains.sort(), ["business", "research"]);       // "kunden" + "undersøg/konkurrenter"
  assert.equal(to("Først skal du slå Jensens Byg op i CVR, så opret dem som kunde og lav en fakturakladde på 4 timers rengøring"), "manager");
  assert.equal(to("Tegn en carport på 6 x 4 meter, beregn materialelisten og lav bagefter et tilbud til kunden Hansen"), "manager");
  assert.equal(to("1. Undersøg priserne hos konkurrenterne\n2. Opret kunden Midtjysk Tandpleje\n3. Lav et tilbud til dem"), "manager");
  assert.equal(to("Lav en hjemmeside til min carport-forretning – klar det hele fra start til slut, også logoet"), "manager");
});

test("det, chattens egne værktøjer er bedre til, bliver i chatten – også med flere trin", () => {
  for (const t of ["Undersøg konkurrenternes priser og send derefter en mail til kunden med et tilbud",
    "Lav et tilbud til kunden Hansen og gem det derefter som et PDF-dokument i mappen Tilbud",
    "Find en ledig tid i kalenderen og opret derefter en aftale med kunden Viborg Tandklinik om rengøring",
    "Ændr dig selv så knapperne bliver guld, og lav derefter et logo der passer til",
    "Undersøg boligen på Søndergade 12 og lav bagefter en beregning af hvad en tilbygning koster"])
    assert.equal(to(t), "chat", t);
});

test("brugerens valg respekteres: slået fra, /chat, valgt assistent, vedhæftning, research-knap, ingen adgang", () => {
  const big = "Undersøg mine konkurrenter i Viborg og lav derefter et tilbud til kunden Viborg Tandklinik på vinduespolering";
  assert.equal(to(big), "manager");
  assert.equal(to(big, { enabled: false }), "chat");
  assert.equal(to("/chat " + big), "chat");
  assert.equal(to(big, { agentIsDefault: false }), "chat");
  assert.equal(to(big, { hasAttachment: true }), "chat");
  assert.equal(to(big, { research: true }), "chat");
  assert.equal(to(big, { canManager: false }), "chat");
  assert.equal(routeMessage(big, { enabled: false }).reason, "slået fra");
});

test("ord, der starter med æ/ø/å, og ord inde i andre ord giver ikke falske træffere", () => {
  assert.equal(to("Jeg overvejer at opgradere min bil og vil gerne høre din ærlige mening om det er en god idé"), "chat");
  assert.equal(to("Forklar mig lige hvordan en trappe beregnes og hvad stigning og grund betyder i praksis"), "chat");
});

test("tvivl: to områder uden rækkefølge → spørg en hurtig model; uden model gælder chatten", async () => {
  const t = "Lav et logo til min forretning og opret kunden Viborg Tandklinik med deres adresse";
  assert.equal(routeMessage(t).to, "ask");
  assert.deepEqual(await route(t), { to: "chat", reason: "kan klares i ét svar", domains: ["business", "image"], asked: false });
  let seen = null;
  const yes = await route(t, {}, async (m, o) => { seen = { m, o }; return '{"plan": true}'; });
  assert.equal(yes.to, "manager"); assert.equal(yes.asked, true);
  assert.equal(seen.o.tier, "fast"); assert.equal(seen.o.json, true); assert.ok(seen.o.max_tokens >= 100 && seen.o.max_tokens <= 300);   // tænkende modeller skal have plads til svaret
  assert.equal((await route(t, {}, async () => '{"plan": false}')).to, "chat");
});

test("modellen kaldes ALDRIG, når reglerne har afgjort det", async () => {
  let n = 0; const llm = async () => { n++; return '{"plan": true}'; };
  await route("Hej Jarvis, hvordan går det?", {}, llm);
  await route("Undersøg mine konkurrenter i Viborg og lav derefter et tilbud til kunden Viborg Tandklinik", {}, llm);
  await route("Lav et logo til min forretning og opret kunden Viborg Tandklinik med deres adresse", { enabled: false }, llm);
  assert.equal(n, 0);
});

test("modellen fejler eller svarer uklart → chatten", async () => {
  assert.equal(await decideWithModel("x", async () => { throw new Error("travl"); }), false);
  assert.equal(await decideWithModel("x", async () => "ja, det synes jeg"), false);
  assert.equal(await decideWithModel("x", async () => '{"plan":"true"}'), false);
  assert.equal(await decideWithModel("x", async () => 'Her: {"plan": true}'), true);
  assert.equal(await decideWithModel("x", async () => "{ødelagt"), false);
});

test("fordelerens model må højst tage 2,5 sek. – ellers svarer chatten", async () => {
  const { decideWithModel, DECIDE_TIMEOUT_MS } = await import("../route.js");
  assert.equal(DECIDE_TIMEOUT_MS, 2500);
  const t0 = Date.now();
  const slow = () => new Promise((res) => setTimeout(() => res('{"plan": true}'), 2000));
  assert.equal(await decideWithModel("x", slow, 100), false);                 // for langsom → chat
  assert.ok(Date.now() - t0 < 1000);
  let opts;
  assert.equal(await decideWithModel("x", async (_m, o) => { opts = o; return '{"plan": true}'; }, 100), true);
  assert.ok(opts.max_tokens >= 100 && opts.tier === "fast" && opts.json === true);
});
