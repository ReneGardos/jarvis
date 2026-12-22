import { test } from "node:test";
import assert from "node:assert/strict";
import { dayBriefing, shortBriefing, wantsBriefing, sttVocabulary, kroner } from "../day-brief.js";

const now = new Date(2026, 11, 7, 7, 30);   // mandag 7. december kl. 7.30 (lokal tid)
const state = () => ({
  settings: { profile: { navn: "René Nielsen", firma: "Success Cleaning ApS" } },
  tasks: [
    { title: "Ring til kommunen", due: "2026-12-05T10:00:00.000Z", done: false },
    { title: "Bestil gips", due: "2026-12-07T12:00:00.000Z", done: false },
    { title: "Gammel", due: "2026-12-01T10:00:00.000Z", done: true },
  ],
  business: {
    customers: [{ id: "c1", navn: "Byg ApS" }, { id: "c2", navn: "Fru Hansen" }],
    employees: [{ id: "e1", navn: "Mette Holm" }],
    jobs: [
      { id: 1, dato: "2026-12-07", tid: "10:00", kunde: "c2", medarbejder: "e1", status: "planlagt" },
      { id: 2, dato: "2026-12-07", tid: "08:30", kunde: "c1", medarbejder: "e1", status: "planlagt" },
      { id: 3, dato: "2026-12-08", tid: "09:00", kunde: "c1", medarbejder: "", status: "planlagt" },
      { id: 4, dato: "2026-12-04", kunde: "c1", medarbejder: "e1", status: "udført" },
      { id: 5, dato: "2026-12-07", kunde: "c1", status: "aflyst" },
    ],
    invoices: [
      { nr: 1001, kunde: "c1", dato: "2026-11-20", status: "sendt", linjer: [{ antal: 4, pris: 500 }] },
      { nr: 1002, kunde: "c2", dato: "2026-12-05", status: "sendt", linjer: [{ antal: 1, pris: 100 }] },
      { nr: 1003, kunde: "c2", dato: "2026-12-06", status: "betalt", linjer: [{ antal: 1, pris: 100 }] },
    ],
  },
  bills: [{ kreditor: "Ørsted", beloeb: 1234.5, forfald: "2026-12-07", status: "ny" }, { kreditor: "TDC", beloeb: 300, forfald: "2026-12-30", status: "ny" }],
});

test("dagens overblik: alt der kræver noget i dag, med rigtige tal og navne", () => {
  const b = dayBriefing(state(), now, { waiting: 2, active: 1 });
  assert.equal(b.greeting, "Godmorgen René. Det er mandag den 7. december.");
  const s = b.speech;
  assert.match(s, /Du har 2 besøg i dag\. Det første er kl\. 8\.30 hos Byg ApS\. Mette er på\./);
  assert.match(s, /1 besøg mangler en medarbejder i morgen: Byg ApS\./);
  assert.match(s, /1 udført opgave er ikke faktureret/);
  assert.match(s, /1 opgave er over tid: "Ring til kommunen"/);
  assert.match(s, /I dag skal du nå "Bestil gips"/);
  assert.match(s, /1 faktura er over forfald, i alt 2\.500 kroner\. Det er Byg ApS\./);   // 4×500 + moms
  assert.match(s, /1 regning skal betales inden for tre dage, i alt 1\.235 kroner, heraf 1 i dag: Ørsted\./);
  assert.match(s, /2 agent-opgaver venter på din godkendelse/);
  assert.match(s, /I morgen har du 1 besøg, det første kl\. 9\./);
  assert.match(s, /Hvad vil du starte med\?$/);
  assert.doesNotMatch(s, /TDC|1003|Gammel|aflyst/);          // betalt, langt ude, færdigt og aflyst nævnes ikke
  assert.ok(b.items.length >= 8);
  assert.ok(b.items.every((i) => ["warn", "acc", "ok"].includes(i.t) && i.txt));
});

test("dagens overblik: tom dag siger det ærligt, og kort velkomst bruger tallene", () => {
  const b = dayBriefing({ settings: {}, tasks: [], business: {}, bills: [] }, new Date(2026, 11, 6, 20, 0));
  assert.equal(b.count, 0);
  assert.match(b.speech, /^Godaften\. Det er søndag den 6\. december\. Der er ingen besøg, opgaver eller betalinger/);
  assert.match(shortBriefing(b), /intet, der haster/);
  const full = dayBriefing(state(), now);
  assert.match(shortBriefing(full), /^Hej igen\. Du har stadig \d+ ting i dag, og \d+ af dem haster\. Sig "dagens overblik"/);
});

test("genkender når man beder om dagens overblik – men ikke almindelige spørgsmål", () => {
  for (const t of ["Hvad skal jeg i dag?", "dagens overblik", "Giv mig dagens plan", "hvad sker der i dag", "Overblik"]) assert.ok(wantsBriefing(t), t);
  for (const t of ["Hvad skal jeg i dag lave til aftensmad med børnene og min kone?", "Lav et overblik over mine kunder", "tegn et hus"]) assert.ok(!wantsBriefing(t), t);
});

test("ordliste til talegenkendelsen: navne fra appen, uden dubletter og kort", () => {
  const v = sttVocabulary(state());
  assert.equal(v, "René Nielsen, Success Cleaning ApS, Mette Holm, Byg ApS, Fru Hansen");
  const many = { settings: {}, business: { customers: Array.from({ length: 200 }, (_, i) => ({ navn: "Kunde nummer " + i })) } };
  assert.ok(sttVocabulary(many).length <= 400);
  assert.equal(kroner(1234.5), "1.235 kroner");
});

import { LISTEN, speechLevel, vadStep, chunkSpeech, downsample, encodeWav, level } from "../mic.js";

test("lytning: grænsen for tale følger baggrundsstøjen inden for faste rammer", () => {
  assert.ok(LISTEN.pauseMs >= 1400 && LISTEN.maxMs >= 30000);   // dansk tale har pauser; lange beskeder klippes ikke
  assert.equal(speechLevel(0), LISTEN.minLevel);
  assert.ok(speechLevel(0.03) > speechLevel(0.01));
  assert.equal(speechLevel(1), 0.12);
});

test("lytning: tale med en kort pause er ÉN ytring; lang pause sender; ingen tale nulstiller", () => {
  const run = (frames, alive = true) => { const st = { floor: 0.005 }; let r; for (const [ms, lv] of frames) { r = vadStep(st, { lv, ms, alive }); if (r.stop) return { ...r, ms }; } return { ...r, ms: null }; };
  const talk = []; for (let ms = 0; ms <= 7000; ms += 100) talk.push([ms, (ms >= 1000 && ms < 2500) || (ms >= 3300 && ms < 4200) ? 0.08 : 0.004]);
  const r = run(talk);
  assert.equal(r.ms, 6000);                  // pausen på 0,8 s midt i stoppede ikke; 1,8 s efter sidste ord sendes
  assert.ok(r.spoke);
  const quiet = []; for (let ms = 0; ms <= 13000; ms += 100) quiet.push([ms, 0.003]);
  const q = run(quiet); assert.equal(q.ms, 12100); assert.equal(q.spoke, false);
  const click = []; for (let ms = 0; ms <= 13000; ms += 100) click.push([ms, ms === 500 ? 0.3 : 0.003]);
  assert.equal(run(click).spoke, false);    // et enkelt klik er ikke tale
  const dead = []; for (let ms = 0; ms <= 9000; ms += 100) dead.push([ms, 0]);
  const d = run(dead, false); assert.equal(d.ms, 6100); assert.ok(d.spoke);   // uden måler: send efter 6 s alligevel
  const st = { floor: 0.005 }; assert.ok(vadStep(st, { lv: 0, ms: 100, alive: true, sendNow: true }).stop);
});

test("oplæsning deles i korte sætninger, så iPhone ikke stopper midt i", () => {
  const long = "Godmorgen René. " + "Du har mange ting i dag, og det første er et besøg hos Byg ApS klokken halv ni om morgenen. ".repeat(6) + "Hvad vil du starte med?";
  const parts = chunkSpeech(long);
  assert.ok(parts.length > 2 && parts.every((p) => p.length <= 220 && p.length > 0));
  assert.equal(parts.join(" ").replace(/\s+/g, " "), long.replace(/\s+/g, " ").trim());
  assert.deepEqual(chunkSpeech("Hej. Jeg lytter."), ["Hej. Jeg lytter."]);
  assert.deepEqual(chunkSpeech(""), []);
  assert.deepEqual(chunkSpeech("Det første er kl. 8.30 hos Byg ApS. Mette er på."), ["Det første er kl. 8.30 hos Byg ApS. Mette er på."]);
  assert.ok(!chunkSpeech("Første besøg er kl. 8.30. ".repeat(12)).some((p) => /kl\.$|^30/.test(p)));
});

test("egen optagelse: nedsampling til 16 kHz og gyldig WAV-fil", () => {
  const sr = 48000, sec = 0.5, x = new Float32Array(sr * sec);
  for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 300 * i / sr);
  const d = downsample(x, sr); assert.equal(d.length, 8000);
  assert.ok(Math.abs(level(d) - level(x)) < 0.02);
  const w = encodeWav(d); assert.equal(w.length, 44 + 8000 * 2);
  const txt = (o, n) => String.fromCharCode(...w.slice(o, o + n));
  assert.equal(txt(0, 4), "RIFF"); assert.equal(txt(8, 4), "WAVE"); assert.equal(txt(36, 4), "data");
  const v = new DataView(w.buffer); assert.equal(v.getUint32(24, true), 16000); assert.equal(v.getUint16(22, true), 1); assert.equal(v.getUint16(34, true), 16);
  assert.equal(level(new Float32Array(10)), 0);
});

import { newSentences } from "../mic.js";
test("tale mens svaret skrives: kun hele sætninger, intet siges to gange, resten til sidst", () => {
  const full = "Du har to besøg i dag. Det første er kl. 8.30 hos Byg ApS. Vil du høre ruten?";
  let from = 0; const said = [];
  for (let i = 5; i <= full.length; i += 7) { const r = newSentences(full.slice(0, i), from); if (r.text) { said.push(r.text); from = r.next; } }
  const end = newSentences(full, from, true); if (end.text) said.push(end.text);
  assert.equal(said.join(" "), full);
  assert.ok(said.length >= 2);
  assert.ok(!said.some((p) => /kl\.$/.test(p)));                     // "kl. 8.30" deles ikke
  assert.deepEqual(newSentences("Ja.", 0), { text: "", next: 0 });   // for kort – vent
  assert.deepEqual(newSentences("Ja.", 0, true), { text: "Ja.", next: 3 });
});

import { voiceFind } from "../voice-nav.js";
test("find ting frem med stemmen: sider, kunder, medarbejdere og opgaver – ellers AI", () => {
  const s = state(), n = new Date(2026, 11, 7, 7, 30);
  assert.equal(voiceFind("Åbn fakturaer", s, n).view, "firma");
  assert.equal(voiceFind("Vis mig mine opgaver", s, n).view, "tasks");
  assert.equal(voiceFind("Gå til regningerne.", s, n).view, "bills");
  assert.equal(voiceFind("find boligmarkedet frem", s, n).view, "bolig");
  const c = voiceFind("Find Byg ApS frem", s, n);
  assert.equal(c.kind, "kunde"); assert.match(c.say, /Her er Byg ApS\. .*1 åbne fakturaer på i alt 2\.500 kroner\. Næste besøg er 2026-12-07 kl\. 08:30\./);
  assert.equal(voiceFind("vis kunden hansen", s, n).kind, "kunde");
  assert.match(voiceFind("Find Mette", s, n).say, /Her er Mette Holm\. 2 besøg i dag\./);
  assert.match(voiceFind("find opgaven gips", s, n).say, /Bestil gips/);
  for (const t of ["Hvad koster en tilbygning?", "find ud af hvad en carport koster i Odense og lav et tilbud", "vis", "Tak"]) assert.equal(voiceFind(t, s, n), null, t);
});

test("serverens stemme: pause efter fejl afhænger af årsagen", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../voice.js", import.meta.url), "utf8");
  const ttsBackoff = Function(`return ${src.match(/export function ttsBackoff\(status\) (\{[^}]*\})/)[0].replace("export ", "")}`)();
  assert.equal(ttsBackoff(429), 600000);     // kvote brugt: vent 10 min
  assert.equal(ttsBackoff(501), 3600000);    // ingen nøgle: prøv først igen om en time
  assert.equal(ttsBackoff(502), 120000);
  assert.equal(ttsBackoff(403), 3600000);    // nøglen har ikke adgang: det ændrer sig ikke af sig selv
  assert.match(src, /TTS_API = STT_API\.replace/);
});

import { echoOfPrompt } from "../day-brief.js";
test("talegenkendelse: gentagelse af ordlisten (Whisper ved stilhed) smides væk – rigtig tale gør ikke", () => {
  assert.ok(echoOfPrompt("Jarvis, René, Success Cleaning, rengøring."));
  assert.ok(echoOfPrompt("Mette Holm, Byg ApS, faktura", "Mette Holm, Byg ApS"));
  assert.ok(!echoOfPrompt("Lav en faktura til Byg ApS på fire timer", "Byg ApS"));
  assert.ok(!echoOfPrompt("Hej Jarvis"));          // korte hilsner beholdes
  assert.ok(!echoOfPrompt("Hvad skal jeg nå i dag?"));
});

import { forSpeech } from "../day-brief.js";
test("tekst gøres klar til at blive sagt: forkortelser, enheder og tegn skrives ud", () => {
  assert.equal(forSpeech("Det første besøg er kl. 8.30 hos Byg ApS (ca. 45 m²)."), "Det første besøg er klokken 8 30 hos Byg A P S cirka 45 kvadratmeter.");
  assert.equal(forSpeech("Fakturaen er på 2.500 kr. inkl. moms – fx 25 % rabat."), "Fakturaen er på 2500 kroner inklusive moms, for eksempel 25 procent rabat.");
  assert.equal(forSpeech("Mødet er 14:00, tlf. 12345678 osv."), "Mødet er 14, telefon 12345678 og så videre.");
  assert.equal(forSpeech("Hej René! Hvad vil du starte med?"), "Hej René! Hvad vil du starte med?");
});

import { wantsEnd } from "../day-brief.js";
test("samtalen slutter pænt, når man siger farvel – men ikke midt i en sætning", () => {
  for (const x of ["Tak, det var det.", "Farvel Jarvis", "Tak for nu", "Okay tak, det var alt", "Vi ses", "Stop samtalen"]) assert.ok(wantsEnd(x), x);
  for (const x of ["Tak", "Det var det jeg mente med fakturaen", "Sig farvel til Mette for mig", "Hvad var det?"]) assert.ok(!wantsEnd(x), x);
});

test("naturlig stemme: første bid er kort, så stemmen starter hurtigt", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../voice.js", import.meta.url), "utf8");
  const firstShort = Function(`return ${src.match(/export function firstShort[\s\S]*?\n\}/)[0].replace("export ", "")}`)();
  const long = "Jeg har kigget på dine opgaver for i dag, og der er tre ting som haster mest, nemlig fakturaen til Byg ApS og to tilbud der skal sendes inden frokost.";
  const out = firstShort([long, "Næste."]);
  assert.ok(out[0].length <= 140 && out[0].endsWith(","), out[0]);
  assert.equal(out.slice(0, 2).join(" "), long); assert.equal(out[2], "Næste.");
  assert.deepEqual(firstShort(["Kort."]), ["Kort."]); assert.deepEqual(firstShort([]), []);
  // standard: naturlig serverstemme, når serveren har ElevenLabs eller Azure – ellers stemmen på enheden
  assert.match(src, /state\.settings\.voiceEngine \|\| \(hasNaturalServerVoice\(\) \? "server" : "local"\)/);   // Jarvis' egen stemme – aldrig din klon af sig selv
  assert.match(src, /mode === "remote" && remote\(\)/);
});

test("Røst fra Mac'en: lyd i en data-URL bliver til en afspillelig fil; Røst kan vælges", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../voice.js", import.meta.url), "utf8");
  const dataUrlBlob = Function(`return ${src.match(/export function dataUrlBlob[\s\S]*?\n\}/)[0].replace("export ", "")}`)();
  const b = dataUrlBlob("data:audio/wav;base64," + btoa("RIFF1234"));
  assert.equal(b.type, "audio/wav"); assert.equal(b.size, 8);
  assert.equal(dataUrlBlob("ikke lyd"), null); assert.equal(dataUrlBlob(""), null);
  assert.match(src, /devices\.run\(dev\.id, "speak_audio"/);
  assert.match(src, /<option value="mac"/);
});

import { prepareSpeech } from "../mic.js";
test("optagelsen gøres tydelig: svag tale skrues op, lang stilhed skæres af", () => {
  const rate = 1000, buf = new Float32Array(5000);
  for (let i = 2000; i < 3000; i++) buf[i] = 0.05 * Math.sin(i / 3);      // 1 sek. svag tale midt i 5 sek.
  const out = prepareSpeech(buf, rate);
  assert.ok(out.length < 2000 && out.length > 1000, String(out.length));   // stilhed skåret af (0,4 s beholdt i hver ende)
  const pk = out.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  assert.ok(pk > 0.35 && pk <= 0.9001, String(pk));                          // skruet op (højst 8 gange)
  assert.equal(prepareSpeech(new Float32Array(0)).length, 0);
  assert.equal(prepareSpeech(new Float32Array(100)).length, 100);           // ren stilhed: uændret
});

import { forSpeech as fs2 } from "../day-brief.js";
test("oplæsning taler ordentligt dansk: datoer, intervaller, enheder, lister og emojis", () => {
  assert.equal(fs2("Mødet er 7/12 kl. 8.30 🙂"), "Mødet er 7. december klokken 8 30");
  assert.equal(fs2("Leveres 07.12.2026"), "Leveres 7. december 2026");
  assert.equal(fs2("Pris: 450 kr./md. inkl. moms"), "Pris: 450 kroner om måneden inklusive moms");
  assert.equal(fs2("Åbent 8-16, 21°C"), "Åbent 8 til 16, 21 grader");
  assert.equal(fs2("Kør 80 km/t"), "Kør 80 kilometer i timen");
  assert.equal(fs2("1. Ring til Mette\n2. Send tilbud"), "Ring til Mette. Send tilbud");
  assert.equal(fs2("Telefon 12 34 56 78"), "Telefon 12 34 56 78");
  assert.equal(fs2("13/13 er ikke en dato"), "13 eller 13 er ikke en dato");
});

// ---- Fejlen fra 8/12: Jarvis skrev noget andet end det, der blev sagt ----
// Stilhed blev målt som "under 8 % af det højeste punkt". Ét højt ord eller et smæld mod telefonen gjorde derfor resten
// af sætningen til "stilhed", som blev skåret væk – talegenkendelsen fik en stump på 1-2 sek. og gættede resten.
function fakeTalk(buf, rate, from, secs, amp) {
  const a = Math.round(from * rate), n = Math.round(secs * rate);
  for (let i = 0; i < n; i++) { const t = i / rate, syl = (t % 0.24) < 0.18 ? Math.sin(Math.PI * (t % 0.24) / 0.18) : 0; buf[a + i] += amp * syl * Math.sin(2 * Math.PI * 200 * t); }
}
const hiss = (buf, amp) => { let x = 7; for (let i = 0; i < buf.length; i++) { x = (x * 1103515245 + 12345) % 2147483648; buf[i] += (x / 1073741824 - 1) * amp; } };
test("hele sætningen sendes, også når ét ord eller et smæld er meget højere end resten", () => {
  const rate = 16000, secs = (x) => x.length / rate;
  let b = new Float32Array(rate * 5.8); hiss(b, 0.004); fakeTalk(b, rate, 1, 3, 0.12);
  for (let i = 0; i < 200; i++) b[rate * 2.5 + i] = 0.95 * (i % 2 ? 1 : -1);                      // smæld midt i lav tale
  let out = prepareSpeech(b, rate);
  assert.ok(secs(out) > 3.4 && secs(out) < 4.2, "smæld: " + secs(out));                           // 3 sek. tale + 0,4 i hver ende
  let rms = 0; for (let i = rate; i < rate * 2; i++) rms += out[i] * out[i];
  assert.ok(Math.sqrt(rms / rate) > 0.15, "talen skrues op, selv om smældet er højt");
  assert.ok(out.every((x) => Math.abs(x) <= 1));

  b = new Float32Array(rate * 5.8); hiss(b, 0.004); fakeTalk(b, rate, 1, 0.7, 0.6); fakeTalk(b, rate, 1.7, 2.3, 0.05);   // "JARVIS, kan du lige …"
  out = prepareSpeech(b, rate);
  assert.ok(secs(out) > 3.4 && secs(out) < 4.2, "højt første ord: " + secs(out));

  b = new Float32Array(rate * 14); hiss(b, 0.004); fakeTalk(b, rate, 11, 1.2, 0.2);                // lang ventetid, kort sætning
  out = prepareSpeech(b, rate);
  assert.ok(secs(out) > 1.6 && secs(out) < 2.4, "lang stilhed skæres stadig af: " + secs(out));

  b = new Float32Array(rate * 3); fakeTalk(b, rate, 0, 3, 0.2);                                    // tale hele vejen, ingen stilhed
  assert.ok(secs(prepareSpeech(b, rate)) > 2.9);
});

test("nedsampling: tale bevares, lyde over 8 kHz fjernes i stedet for at blive til støj – også ved 44,1 kHz", () => {
  const tone = (hz, rate, n = rate) => Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * hz * i / rate));
  const rms = (x) => Math.sqrt(x.slice(200, -200).reduce((s, v) => s + v * v, 0) / (x.length - 400));
  for (const rate of [48000, 44100, 24000]) {
    assert.ok(Math.abs(downsample(tone(1000, rate), rate).length - 16000) <= 1, "længde " + rate);
    assert.ok(Math.abs(rms(downsample(tone(1000, rate), rate)) - 0.707) < 0.03, "1 kHz bevares " + rate);
    assert.ok(rms(downsample(tone(5000, rate), rate)) > 0.6, "5 kHz bevares " + rate);
    assert.ok(rms(downsample(tone(11000, rate), rate)) < 0.03, "11 kHz fjernes " + rate);
  }
  assert.equal(downsample(tone(1000, 16000), 16000).length, 16000);                                // samme frekvens: uændret
});

test("lærredet: kortere pause før en sætning sendes (st.pauseMs)", () => {
  const run = (pauseMs) => { const st = { floor: 0.001, pauseMs }; let out; for (let ms = 0; ms <= 4000; ms += 50) { out = vadStep(st, { lv: ms < 1500 ? 0.2 : 0.001, ms, alive: true }); if (out.stop) return ms; } return -1; };
  assert.ok(run(1000) < 2600 && run(1000) > 2400, String(run(1000)));
  assert.ok(run(0) > 3200, "standard er stadig " + LISTEN.pauseMs + " ms: " + run(0));
});
