import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../marketing.js";
import * as K from "../marketing-calendar.js";
import * as C from "../marketing-connect.js";
import { inboxView, jumps, preview } from "../marketing-inbox.js";
import { flat, logo } from "../marketing-logo.js";
import { headline } from "../marketing-views.js";
import { readFileSync } from "node:fs";

test("chatten kender marketingopgaver og lader resten være", () => {
  for (const t of ["lad SUCCESS MARKETING analysere konkurrenterne", "få Marketing Director til at analysere vores vækstmuligheder", "Tilføj denne virksomhed til SUCCESS MARKETING"]) assert.equal(M.marketingIntent(t), "sure", t);
  for (const t of ["JARVIS, start en kampagne", "find 100 relevante B2B-virksomheder", "lav en ny marketingstrategi", "vis marketingresultaterne for alle mine virksomheder", "lav en forårskampagne for rengøring"]) assert.equal(M.marketingIntent(t), "maybe", t);
  for (const t of ["hej", "tegn en carport", "find en håndværker", "lav en faktura til Success Cleaning", "", null]) assert.equal(M.marketingIntent(t), "", String(t));
  assert.ok(M.opensMarketing("Jarvis, åbn SUCCESS MARKETING"));
  assert.ok(!M.opensMarketing("lad SUCCESS MARKETING lave et opslag"));
});

test("svaret på 'hvilken virksomhed?' genkendes, men en ny besked bliver ikke slugt", () => {
  const ask = { text: "start en kampagne", names: ["Success Cleaning ApS", "Nordical Media"] };
  assert.ok(M.answersChoice("Nordical", ask));
  assert.ok(M.answersChoice("det er success cleaning", ask));
  assert.ok(!M.answersChoice("hvad er klokken", ask));
  assert.ok(!M.answersChoice("Nordical", null));
  assert.ok(!M.answersChoice("", ask));
});

test("manglende tal vises som manglende, aldrig som nul", () => {
  assert.equal(M.fmt(null, "kr"), "Ingen data");
  assert.equal(M.fmt(undefined), "Ingen data");
  assert.equal(M.fmt(0, "kr"), "0 kr.");
  assert.equal(M.fmt(12500, "kr"), "12.500 kr.");
  assert.equal(M.delta({ value: 5, change_pct: null }).text, "");
  assert.equal(M.delta({ value: 80, previous: 100, change_pct: -20, lower_is_better: true }).good, true);
  assert.equal(M.delta({ value: 80, previous: 100, change_pct: -20 }).good, false);
});

test("modtagere læses uden dubletter", () => {
  assert.deepEqual(M.parseRecipients("Eva Holm; eva@x.dk\nbo@y.dk\nEVA@x.dk\nikke en mail\n\"Ib, K\" <ib@z.dk>").map((x) => x.email), ["eva@x.dk", "bo@y.dk", "ib@z.dk"]);
  assert.equal(M.parseRecipients("Eva Holm; eva@x.dk")[0].name, "Eva Holm");
});

test("kalenderen begynder om mandagen og har hele måneden", () => {
  const g = M.monthGrid(2026, 11, []).flat();
  assert.equal(g.length % 7, 0);
  assert.ok(g.length >= 31);
});

test("grafen lader huller være huller og kører ikke kode fra navnet", () => {
  const h = M.lineChart({ points: [{ day: "2026-12-01", value: 1 }, { day: "2026-12-02", value: 2 }, { day: "2026-12-10", value: 3 }, { day: "2026-12-11", value: 4 }], label: "<img src=x>", unit: "kr" });
  assert.equal((h.match(/class="line"/g) || []).length, 2);
  assert.ok(!h.includes("<img"));
  assert.ok(h.includes("Vis som tabel"));
});

test("det, der venter, siges i rigtigt dansk", () => {
  assert.deepEqual(M.waitingLine({ waiting: 1, content: { reviewed: 1 }, pipeline: { due: 3 } }), ["1 ting venter på din godkendelse", "1 kontrolleret tekst er klar til at blive planlagt", "3 leads skal følges op i dag"]);
  assert.deepEqual(M.waitingLine({}), []);
});

test("18 sektioner i kendte grupper", () => {
  assert.equal(M.SECTIONS.length, 18);
  assert.ok(M.SECTIONS.every((s) => M.GROUPS.includes(s.group) && s.name && s.about));
});

test("kalenderen: måneden beholder klokkeslættet, ugen giver feltets, og uden dato tømmer", () => {
  const c = { id: 1, status: "draft", scheduled_at: new Date("2026-05-04T14:30:00").toISOString() };
  assert.equal(new Date(K.dropTime(c, "2026-05-09")).getTime(), new Date("2026-05-09T14:30:00").getTime());
  assert.equal(new Date(K.dropTime(c, "2026-05-09", "19:00")).getHours(), 19);
  assert.equal(new Date(K.dropTime({ status: "draft" }, "2026-05-09")).getHours(), 9);
  assert.equal(K.dropTime(c, ""), null);
  assert.ok(K.movable({ status: "scheduled" }) && !K.movable({ status: "published" }));
  assert.equal(K.monday("2026-05-10"), "2026-05-04");
  assert.equal(K.shift("2026-03-28", 2), "2026-03-30");                       // hen over sommertid
  assert.deepEqual(["2026-01-01", "2026-12-31", "2027-01-04", "2024-12-30"].map(K.weekNo), [1, 53, 1, 1]);
  assert.deepEqual(["00:10", "11:59", "12:00", "23:00"].map(K.slotOf), ["09:00", "09:00", "12:00", "19:00"]);
});

test("forbindelser: status, udløb, forslag og returadresse", () => {
  const at = (d) => new Date(Date.now() + d * 864e5 + 6e4).toISOString();
  assert.equal(C.status(null)[0], "idle");
  assert.equal(C.status({ status: "ok", fields: {} })[1], "Forbundet");
  assert.equal(C.status({ status: "ok", fields: { expires_at: at(5) } })[1], "Udløber om 5 dage");
  assert.equal(C.status({ status: "ok", fields: { expires_at: at(-2) } })[0], "bad");
  assert.ok(C.single([{ platform: "facebook" }, { platform: "instagram" }]) && !C.single([{ platform: "facebook" }, { platform: "facebook" }]));
  const found = [{ id: "a", name: "Nordical Media" }, { id: "b", name: "Success Cleaning" }];
  assert.equal(C.suggest(found, "Success Cleaning ApS"), "b");
  assert.equal(C.suggest(found, "Noget Andet"), "");
  assert.equal(C.fromLogin("?x=1"), null);
  assert.equal(C.fromLogin("?mk_valg=../../secrets&mk_virksomhed=2").pick, "");
  assert.equal(C.fromLogin("?mk_fejl=Afbrudt").error, "Afbrudt");
});

test("logoet: ikonet er tegnet af samme form som i appen, og billederne findes både i appen og på siden", () => {
  const at = (f) => new URL(`../${f}`, import.meta.url);
  assert.equal(readFileSync(at("success-marketing/logo.svg"), "utf8"), flat());
  const src = logo(44).match(/src="([^"]+)"/)[1], page = readFileSync(at("success-marketing/index.html"), "utf8"), css = readFileSync(at("marketing.css"), "utf8");
  const files = [src, ...[...page.matchAll(/(?:src|href)="([\w./-]+\.(?:webp|svg|woff2))"/g)].map((m) => `success-marketing/${m[1]}`), ...[...page.matchAll(/url\(([\w./-]+)\)/g)].map((m) => `success-marketing/${m[1]}`), ...[...css.matchAll(/url\(([\w./-]+)\)/g)].map((m) => m[1])];
  assert.ok(files.length > 6);
  for (const f of files) assert.ok(readFileSync(at(f)).length > 300, f);
});

test("forsiden: det, der venter, står øverst som opslaget selv, og tekst fra nettet er kun tekst", () => {
  assert.equal(headline({ body: "Et rent kontor giver ro i hovedet. Ring til os i dag." }), "Et rent kontor giver ro i hovedet.");
  assert.ok(headline({ body: "ord ".repeat(60) }).length <= 92);
  assert.equal(headline(null), "");
});

test("genveje kommer kun af korte ord, og forhåndsvisningen kan ikke køre kode", () => {
  const b = [{ id: 7, name: "Nordical Media" }];
  assert.deepEqual(jumps("kalender").map((j) => j.id), ["calendar"]);
  assert.equal(jumps("nordical", b)[0].id, 7);
  assert.deepEqual(jumps("lav en kampagne om vinduer i Herning", b), []);
  const html = preview({ platform: "instagram", body: "<script>x</script>", hashtags: "ren #hus", name: "<i>" });
  assert.ok(!html.includes("<script") && html.includes("#ren") && html.includes("Instagram kræver et billede"));
  assert.equal(preview({ platform: "wordpress", body: "x" }), "");
});

test("LinkedIn: kommentarer har deres egen app, og et nyt login fjerner ikke retten til dem", () => {
  const acc = (fields) => ({ id: 1, platform: "linkedin", name: "Siden", status: "ok", error: "", fields });
  const draw = (fields, login = { meta: true, linkedin: true, linkedin_community: false }, open = {}) => C.connectGrid({ open, biz: {} }, { login: { ...login, can_setup: true, redirect_uri: "https://api.test/cb" }, accounts: [{ platform: "linkedin", account: acc(fields) }] });
  assert.match(draw({}), /data-do="login" data-id="linkedin_page">Log ind igen/);
  assert.match(draw({ comments: true }), /data-do="login" data-id="linkedin_community">Log ind igen/);
  assert.match(draw({}), /data-do="connect" data-id="linkedin_community"/);
  assert.match(draw({}), /data-do="login" data-id="linkedin_ads"/);
  assert.match(draw({}, undefined, { connect: "linkedin_community" }), /Community Management API/);
  for (const s of C.SERVICES) if (s.app) assert.ok(C.SETUP[s.app], s.id);
});

test("indbakken: LinkedIn-kommentarer kan ikke skjules herfra", () => {
  const c = (platform) => ({ id: 1, platform, author: "Et medlem på LinkedIn", text: "<b>Hej</b>", at: "2026-05-01T08:00:00Z", status: "new", status_name: "Ny", suggestion: "", reply: "", error: "", url: "", post_text: "" });
  const draw = (p, fields) => inboxView({}, { inbox: { comments: [c(p)] }, accounts: [{ platform: p, account: { fields } }] });
  assert.match(draw("facebook", {}), /Skjul kommentaren/);
  assert.ok(!draw("linkedin", { comments: true }).includes("Skjul kommentaren"));
  assert.match(draw("linkedin", { comments: true }), /Send svar/);
  assert.match(draw("linkedin", {}), /Forbind konti/);
  assert.ok(!draw("linkedin", { comments: true }).includes("<b>Hej</b>"));
});
