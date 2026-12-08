import test from "node:test";
import assert from "node:assert/strict";
import { accountChips, agendaDays, agendaForChat, filterMail, inboxForChat, mailWhen } from "../hub.js";

const NOW = new Date("2026-12-08T10:00:00");
const msgs = [
  { uid: "1", source: "main", account: "rene@firma.dk", from_name: "Kunde", from: "k@x.dk", subject: "Tilbud", date: "2026-12-08T09:15:00", unread: true, snippet: "Hej" },
  { uid: "2", source: "gmail-1", account: "rene@gmail.com", from: "bank@b.dk", subject: "Kontoudtog", date: "2026-12-07T09:00:00", unread: false },
  { uid: "3", source: "gmail-1", account: "rene@gmail.com", from: "x@y.dk", subject: "Gammel", date: "2026-11-20T09:00:00", unread: true },
];
test("mailWhen som en mail-app", () => {
  assert.equal(mailWhen("2026-12-08T09:15:00", NOW), "09.15");
  assert.equal(mailWhen("2026-12-07T09:00:00", NOW), "i går");
  assert.match(mailWhen("2026-11-20T09:00:00", NOW), /20\. nov/);
  assert.equal(mailWhen("", NOW), ""); assert.equal(mailWhen("vrøvl", NOW), "");
});
test("filter og konto-chips", () => {
  assert.deepEqual(filterMail(msgs, { source: "gmail-1" }).map((m) => m.uid), ["2", "3"]);
  assert.deepEqual(filterMail(msgs, { unread: true }).map((m) => m.uid), ["1", "3"]);
  const chips = accountChips([{ source: "main", account: "rene@firma.dk", kind: "imap" }, { source: "gmail-1", account: "rene@gmail.com", kind: "gmail", error: "" }, { source: "imap-2", account: "en.meget.lang.adresse.her@icloud.com", kind: "imap", error: "Forkert kode" }], msgs);
  assert.deepEqual(chips.map((c) => [c.label, c.unread]), [["Alle", 2], ["rene@firma.dk", 1], ["rene@gmail.com", 1], ["en.meget.lang.adre…@icloud.com", 0]]);
  assert.equal(chips[3].error, "Forkert kode");
});
test("agendaDays grupperer i dag/i morgen og skjuler overståede", () => {
  const ev = [
    { title: "Morgenmøde", start: "2026-12-08T08:00:00", end: "2026-12-08T09:00:00" },
    { title: "Nu", start: "2026-12-08T09:30:00", end: "2026-12-08T10:30:00", account: "rene@gmail.com" },
    { title: "Frokost", start: "2026-12-08T12:00:00" },
    { title: "Fødselsdag", start: "2026-12-09", all_day: true },
    { title: "Tandlæge", start: "2026-12-09T08:30:00", location: "Vejle" },
    { title: "Senere", start: "2026-12-11T14:00:00" },
  ];
  const d = agendaDays(ev, NOW);
  assert.deepEqual(d.map((g) => g.label.split(" ")[0]), ["I", "I", d[2].label.split(" ")[0]]);
  assert.deepEqual(d[0].items.map((e) => [e.time, e.title, e.now]), [["09.30", "Nu", true], ["12.00", "Frokost", false]]);
  assert.deepEqual(d[1].items.map((e) => e.time), ["Hele dagen", "08.30"]);
  assert.match(d[2].label, /fredag/);
  assert.match(agendaForChat({ events: ev }, NOW), /I morgen:\n- Hele dagen Fødselsdag\n- 08\.30 Tandlæge \(Vejle\)/);
  assert.equal(agendaForChat({ events: [], calendars: [{ account: "a", error: "nede" }] }, NOW), "Ingen aftaler i perioden. (Kunne ikke hente: a: nede)");
});
test("inboxForChat er kort og nævner konti, der fejlede", () => {
  const t = inboxForChat({ messages: msgs, accounts: [{ account: "x@icloud.com", error: "Forkert kode" }] }, { max: 2 });
  assert.match(t, /^- \[ulæst\] 2026-12-08 09:15 · rene@firma\.dk · fra Kunde: Tilbud – Hej/);
  assert.equal(t.split("\n").length, 3); assert.match(t, /Kunne ikke hente: x@icloud\.com: Forkert kode/);
  assert.equal(inboxForChat({ messages: [], accounts: [] }), "Ingen mailkonti er forbundet.");
});
