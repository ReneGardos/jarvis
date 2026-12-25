import { test } from "node:test";
import assert from "node:assert/strict";
import { nearest, wish } from "../say.js";
import { voiceFind } from "../voice-nav.js";
import { wantsSketch } from "../sketch.js";
import { wantsBoard } from "../bord.js";

test("høflige og løse sætninger bliver til ordrer", () => {
  for (const [a, b] of [["Jeg vil gerne have, at du tegner en raket.", "tegn en raket."], ["Kan du tegne en raket?", "tegn en raket"], ["Jarvis, kunne du ikke lige lave en graf med a 1 og b 2", "lav en graf med a 1 og b 2"], ["øh, du skal tegne et hus", "tegn et hus"],
    ["jeg kunne godt tænke mig, at du laver en pdf", "lav en pdf"], ["Åben lærredet", "åbn lærredet"], ["så sætter du grafen ind i pdf'en", "så sætter du grafen ind i pdf'en"], ["jeg vil gerne have en graf over min omsætning", "lav en graf over min omsætning"], ["Må jeg bede dig om at åbne lærredet", "åbn lærredet"], ["vil du gerne putte tegningen ind i pdf'en", "put tegningen ind i pdf'en"]]) if (!a.startsWith("så")) assert.equal(wish(a), b, a);
});
test("almindelig snak bliver ikke til ordrer", () => {
  for (const t of ["hvad er klokken", "jeg vil gerne have en kop kaffe", "kan du huske, hvad jeg sagde i går?", "jeg vil gerne vide, hvor meget jeg har tjent", "gør bilen rød", "tegn en raket", "kan jeg få et råd om skat"]) assert.equal(wish(t), t);
});
test("René 23/12 på iPad: de tre sætninger, der gik galt", () => {
  const s = { business: {}, tasks: [] };
  assert.ok(wantsSketch(wish("Jeg vil gerne have, at du tegner en raket.")));
  for (const t of ["Åben lader", "Åben lærede.", "Åbn lærredet", "kan du åbne lærredet", "Åben lærred"]) assert.equal(voiceFind(t, s)?.view, "laerred", t);
  assert.equal(voiceFind("Åben bordet", s)?.view, "bord"); assert.equal(voiceFind("åbn indbaken", s)?.view, "mail");
  assert.ok(wantsBoard(wish("Jeg vil gerne have, at du laver en graf med a 1 og b 2")));
  assert.equal(voiceFind("åbn vinduet", s), null); assert.equal(voiceFind("vis mig en lader", { business: { customers: [{ id: 1, navn: "Lader ApS" }] } })?.kind, undefined);
});
test("nærmeste navn: kun når ét ligner klart mest", () => {
  assert.equal(nearest("bordetx", [["a", "bordet"], ["b", "kortet"]]), "a"); assert.equal(nearest("kontet", [["a", "kortet"], ["b", "konten"]]), ""); assert.equal(nearest("abc", [["a", "abcde"]]), "");
});

test("René 23/12 på iPhone: ordret, hvad talegenkendelsen skrev", async () => {
  const { unclear, readTolk, tolkPrompt } = await import("../tolk.js");
  assert.ok(wantsSketch(wish("Tejn Reket")), wish("Tejn Reket")); assert.equal(wish("Tejn Reket"), "tegn en raket"); assert.equal(wish("tegn raketten"), "tegn raketten");
  assert.equal(wish("Tegnet billede af en raket."), "tegn en raket."); assert.equal(wish("Læv en PDF-fil."), "lav en PDF-fil."); assert.ok(wantsBoard(wish("Læv en PDF-fil.")));
  for (const t of ["Læv et billede, Henrik Hedt.", "En raket."]) { assert.ok(unclear(t), t); assert.ok(!wantsSketch(wish(t)), "den tager tolken"); }
  assert.equal(readTolk('{"ordre":"tegn en raket","sikker":85}'), "tegn en raket"); assert.equal(readTolk('{"ordre":"slet alt","sikker":30}'), ""); assert.equal(readTolk("øh"), "");
  assert.match(tolkPrompt("En raket.", ["René: Læv et billede"])[1].content, /Læv et billede/);
  assert.ok(!unclear("hvad er klokken") && !unclear("Hvor meget har jeg tjent?") && !unclear("tak") && !unclear("og hvad med solnedgangen"));
});
test("almindelige sætninger bliver ikke rettet i stykker", () => {
  for (const t of ["hvis du får tid, så ring til Hansen", "lov mig at du husker det", "tegnet på bagsiden er rødt", "tegn en hund", "lav en 3D-tegning af en bil", "vis mig et billede af en ørn", "sæt grafen ind i pdf'en", "tegn stolen", "lag på lag"]) assert.equal(wish(t), t, t);
});
test("René 24/12 på iPhone: vil have noget ANDET end det, der ligger fremme", async () => {
  const B = await import("../bord.js"), { emptyScene } = await import("../sketch.js"), { INSTEAD, protest } = await import("../say.js"), { unfinished } = await import("../live-voice.js");
  const b = B.newPanel(B.emptyBoard(), { kind: "tegning", title: "raket", scene: { ...emptyScene("raket"), objects: { raket: { x: 0, y: 0, w: 1, h: 1 } } } }).board, k = (t) => B.boardIntent(wish(t), b)?.[0].kind;
  for (const [t, kind] of [["Gå ind og skriv et dokument i stedet for,", "dok"], ["Kan du ikke lave det om til et dokument i stedet", "dok"], ["Nej, jeg vil have et dokument", "dok"], ["jeg sagde et dokument", "dok"], ["jeg vil hellere have en graf over min omsætning", "graf"], ["Gå ind og lav en flyer", "design"], ["hop over og skriv et brev til udlejeren", "dok"], ["kom med en liste over mine kunder", "liste"], ["jeg skal bruge et regneark", "graf"], ["start på et nyt dokument om hunde", "dok"], ["tegn et hus på 100 kvadratmeter i stedet for", "hus"]]) assert.equal(k(t), kind, t);
  assert.ok(INSTEAD.test("skriv et dokument i stedet for,") && INSTEAD.test("jeg vil hellere have en graf") && !INSTEAD.test("stil den et andet sted")); assert.ok(!unfinished("Gå ind og skriv et dokument i stedet for,"));
  assert.deepEqual(protest("nej, ikke det"), { nej: true, rest: "" }); assert.equal(protest("Nej, jeg vil have et dokument").nej, true); assert.equal(protest("nej tak").nej, false); assert.equal(protest("tegn en raket").nej, false);
  for (const t of ["gør den større", "mal den blå", "sæt en flamme på raketten", "tilføj nogle stjerner", "skriv Apollo på raketten"]) assert.ok(B.aboutDrawing(t, b.panels[0].scene), t);
  for (const t of ["gå ind og skriv et dokument", "lav noget med mine regninger", "find ud af hvad klokken er", "lav en tabel på tegningen af kunder", "send en mail", "jeg vil noget helt andet"]) assert.ok(!B.aboutDrawing(t, b.panels[0].scene), t);
  const p = B.boardPrompt(b, "x", [{ said: "tegn en raket", did: "raket tegnet" }]); assert.match(p[1].content, /Lige før:\n- René: "tegn en raket" → raket tegnet/); assert.equal(B.cleanPlan({ do: [{ op: "undo" }, { op: "new", kind: "dok", about: "hunde" }] }, b).do[1].about, "hunde");
});

test("Jarvis lærer af rettelser og vælger mellem to udgaver", async () => {
  const L = await import("../laert.js"), { useLearned } = await import("../say.js"); let l = L.learn([], "Læv en kraft over mine penge", "lav en graf over min omsætning"); l = L.learn(l, "Vis kvartalshulet", "vis kvartalsholdet");
  assert.equal(L.apply(l, "læv en kraft over mine penge."), "lav en graf over min omsætning"); assert.equal(L.apply(l, "luk kvartalshulet nu"), "luk kvartalsholdet nu"); assert.equal(L.apply(l, "tegn en raket"), "tegn en raket");
  assert.equal(L.apply(L.learn([], "tegn en hus", "tegn et hus"), "tegn en bil"), "tegn en bil", "almindelige ord læres ikke enkeltvis"); assert.equal(L.learn(l, "Ens", "ens").length, 2);
  useLearned(l); assert.equal(wish("Læv en kraft over mine penge"), "lav en graf over min omsætning"); useLearned([]);
  const ok = (t) => wantsBoard(wish(t)) || wantsSketch(wish(t)); assert.deepEqual(L.choose(["Hvem kraft med a", "Lav en graf med a 1 og b 2"], ok), { text: "Lav en graf med a 1 og b 2", alt: "Hvem kraft med a" }); assert.equal(L.choose(["noget", "andet"], ok).text, "noget"); assert.equal(L.choose(["Tegn en bil", "tegn en bil."], ok).alt, "");
  assert.ok(L.alike("læv en kraft", "lav en graf") > 0.6 && L.alike("tegn en raket", "vis mine opgaver") < 0.5);
});
test("ting, der er stavet forkert, rettes kun lige efter en ordre", () => {
  for (const [a, b] of [["lav en flyver til julefrokosten", "lav en flyer til julefrokosten"], ["lav en grav med a 1 og b 2", "lav en graf med a 1 og b 2"], ["skriv et dokoment om hunde", "skriv et dokument om hunde"], ["Læv en plagat", "lav en plakat"], ["lav en pde", "lav en pdf"]]) assert.equal(wish(a), b);
  for (const t of ["tegn en flyver", "tegn en grav", "sæt sofaen i stuen", "skriv et essay", "vis mig et billede af en grav", "lav en middagsplan", "gør graven større"]) assert.equal(wish(t), t);
});
