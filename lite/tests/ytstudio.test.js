import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, awaiting, defaultChannel, imageUrl, kenBurns, nextSlots, parseScript, readSeconds, scriptPrompt, subtitleChunks, ytMeta } from "../yt-studio.js";

const RAW = `Her er manus: {"titel":"3 fejl ved vinduespudsning","beskrivelse":"Undgå striber.","tags":["rengøring","vinduer","tips"],
 "scener":[{"tekst":"Striber på ruden? Det er næsten altid den samme fejl.","overlay":"Striber?","billede":"close-up of a streaky window"},
 {"tekst":"Brug lunkent vand og en skvat.","overlay":"Lunkent vand","billede":"squeegee on glass"},{"tekst":"","overlay":"tom"},
 {"tekst":"Abonnér for flere tips.","overlay":"Abonnér","billede":"bright clean window"}]}`;

test("manus fra AI'en renses: tomme scener væk, titel og tags beholdes", () => {
  const s = parseScript(RAW);
  assert.equal(s.titel, "3 fejl ved vinduespudsning"); assert.equal(s.scener.length, 3); assert.deepEqual(s.tags, ["rengøring", "vinduer", "tips"]);
  assert.throws(() => parseScript("ikke json"), /brugbart manus/);
  assert.throws(() => parseScript('{"scener":[{"tekst":"kun én"}]}'), /for få scener/);
});

test("prompten bruger kanalens emne, stil og format og undgår gentagelser", () => {
  const ch = { ...defaultChannel(), navn: "Rent & Pænt", emne: "rengøringstips", format: "lang" };
  const [sys, user] = scriptPrompt(ch, "", ["Gulvvask"]);
  assert.match(sys.content, /Rent & Pænt/); assert.match(sys.content, /rengøringstips/); assert.match(sys.content, /10–16 scener/);
  assert.match(user.content, /Undgå at gentage: Gulvvask/);
});

test("YouTube-metadata overholder YouTubes grænser og markerer AI-indhold", () => {
  const m = ytMeta({ titel: "x".repeat(150) + "<b>", beskrivelse: "Tekst <script>", tags: Array(60).fill("tagnavn-langt"), format: "short" }, { navn: "Kanal" });
  assert.equal(m.title.length, 100); assert.ok(!/[<>]/.test(m.title + m.description));
  assert.ok(m.tags.join(",").length <= 500); assert.equal(m.containsSyntheticMedia, true); assert.match(m.description, /Abonnér på Kanal/);
});

test("billeder, undertekster og bevægelse", () => {
  assert.match(imageUrl("a calm sea", { w: 1080, h: 1920, seed: 3 }), /^https:\/\/image\.pollinations\.ai\/prompt\/a%20calm%20sea\?width=1080&height=1536&seed=3/);
  assert.equal(readSeconds("en to"), 3); assert.equal(readSeconds(Array(26).fill("ord").join(" ")), 10);
  const sub = subtitleChunks("Striber på ruden? Det er næsten altid den samme fejl, og den er nem at rette.", 6);
  assert.ok(sub.length >= 2 && sub.every((x) => x.text.length <= 38)); assert.equal(sub[0].from, 0); assert.ok(Math.abs(sub.at(-1).to - 6) < 0.01);
  const a = kenBurns(0, 0), b = kenBurns(1, 0), c = kenBurns(0, 1);
  assert.ok(b.scale > a.scale && c.scale > kenBurns(1, 1).scale);   // zoom ind / zoom ud skifter
});

test("udgivelsesplan efter kanalens rytme", () => {
  const from = new Date(2026, 11, 12, 20, 0);          // lørdag 12/12 kl. 20
  const s = nextSlots({ frekvens: "3uge", tidspunkt: "17:00" }, from, 3);
  assert.deepEqual(s.map((d) => [d.getDay(), d.getHours()]), [[1, 17], [3, 17], [5, 17]]);
  assert.equal(nextSlots({ frekvens: "daglig", tidspunkt: "07:30" }, from, 1)[0].getDate(), 13);
});

test("godkendelseskøen: intet udgives uden et ja, og man kan ikke springe trin over", () => {
  const ep = { id: 1, status: "klar", lavet: 2 };
  assert.deepEqual(awaiting([{ status: "manus" }, ep, { status: "klar", lavet: 1, id: 0 }]).map((e) => e.id), [0, 1]);
  assert.throws(() => advance(ep, "udgivet"), /godkendes/);
  const g = advance(ep, "godkendt", 5); assert.equal(g.status, "godkendt"); assert.equal(g.godkendtAt, 5);
  assert.equal(advance(g, "udgivet").status, "udgivet");
  assert.throws(() => advance({ status: "manus" }, "godkendt"), /springe/);
});
