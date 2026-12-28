// Mail-assistenten på forsiden: kortet, "Din dag"-punkterne og kendte kontakter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { briefCardHtml, dayItems, knownContacts, mailAgo, takeWanted, wantMail } from "../mail-brief.js";

const NOW = new Date("2026-12-27T10:00:00Z");
const I = (o) => ({ uid: "g|1", from_name: "Ole", from: "ole@firma.dk", subject: "Tilbud", date: "2026-12-27T09:00:00Z", cat: "svar", cat_label: "Kræver svar",
  reasons: ["Fra Ole (kunde)", "Stiller et spørgsmål"], action: { kind: "reply", label: "Svar med Jarvis" }, rank: 96, score: 96, important: true, unread: true, ...o });
const B = (imp, o = {}) => ({ headline: "1 venter på dit svar · 1 regning (1.250 kr.) – 9 automatiske sorteret fra", unread: 12, needs_reply: 1, bills: 1, noise: 9,
  counts: { svar: 1, regning: 1, auto: 9 }, accounts: [{ account: "rene@gmail.com" }], important: imp, items: imp, ...o });

test("kortet viser overskriften, tællerne og en knap pr. vigtig mail – AI-linjen vinder over grundene", () => {
  const h = briefCardHtml(B([I({}), I({ uid: "g|2", from_name: "El-selskab", cat: "regning", action: { kind: "bill", label: "Læg i regninger" }, ai: "Betal 1.250 kr. senest 30/12" })]), { now: NOW });
  assert.match(h, /1 venter på dit svar/); assert.match(h, /9 sorteret fra/); assert.match(h, /<b>1<\/b> svar/);
  assert.match(h, /data-mail="g\|1" data-do="reply">Svar med Jarvis/); assert.match(h, /✦ Betal 1.250 kr. senest 30\/12/);
  assert.match(h, /Fra Ole \(kunde\) · Stiller et spørgsmål/); assert.match(h, /1 t/);
  assert.match(briefCardHtml(B([I({ draft: "Hej Ole" })]), { now: NOW }), />Se svarudkast</);
});

test("kortet: tom, henter, fejl og ikke forbundet", () => {
  assert.match(briefCardHtml(B([], { needs_reply: 0, bills: 0 }), { now: NOW }), /Intet kræver dig lige nu\. 12 ulæste/);
  assert.match(briefCardHtml(null), /går din indbakke igennem/);
  assert.match(briefCardHtml(null, { error: "Ingen mailkonto forbundet" }), /Forbind mail/);
  assert.match(briefCardHtml(null, { error: "timeout" }), /Kunne ikke hente mail: timeout/);
  assert.doesNotMatch(briefCardHtml(B([I({ from_name: "<img src=x onerror=1>" })]), { now: NOW }), /<img/);
});

test("Din dag får kun de virkelig vigtige (højst fire) med en god titel", () => {
  const xs = dayItems(B([I({}), I({ uid: "g|2", cat: "regning", from_name: "Norlys", amount: 1250, action: { kind: "bill" }, unread: false }), I({ uid: "g|3", rank: 64 })]));
  assert.deepEqual(xs.map((x) => x.title), ["Ole venter på svar", "Regning fra Norlys · 1.250 kr."]);
  assert.equal(xs[0].act, "reply"); assert.ok(xs[0].score >= 60 && xs[0].score <= 90);
  assert.deepEqual(dayItems(null), []);
});

test("kendte kontakter fra kunder, leads og kontakter", () => {
  assert.deepEqual(knownContacts({ business: { customers: [{ navn: "Holm", email: "INFO@holm.dk" }] }, settings: { leads: { list: [{ navn: "Lars", mail: "lars@x.dk" }] } }, contacts: [{ name: "Ida" }] }),
    { "info@holm.dk": "Holm", "lars@x.dk": "Lars" });
});

test("et tryk på forsiden huskes til mailsiden – og kun én gang", () => {
  wantMail("g|1", { act: "reply", draft: "Hej" });
  assert.deepEqual({ ...takeWanted(), at: 0 }, { uid: "g|1", act: "reply", draft: "Hej", at: 0 });
  assert.equal(takeWanted(), null);
  assert.equal(mailAgo("2026-12-27T09:59:40Z", NOW), "nu"); assert.equal(mailAgo("2026-12-25T10:00:00Z", NOW), "2 d");
});
