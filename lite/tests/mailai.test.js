import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../mail-ai.js";

const M = { from: "lone@byg.dk", from_name: "Lone Jensen", date: "2026-12-12T08:00:00Z", subject: "Tilbud på tag",
  to: ["rene@gmail.com", "ole@byg.dk"], cc: ["kim@byg.dk", "Rene@Gmail.com"], message: "Hej René\nKan I torsdag?" };

test("emner, initialer og farve", () => {
  assert.equal(A.replySubject("Tilbud"), "Sv: Tilbud"); assert.equal(A.replySubject("SV: Tilbud"), "SV: Tilbud");
  assert.equal(A.forwardSubject("Tilbud"), "Vs: Tilbud"); assert.equal(A.forwardSubject("Fwd: x"), "Fwd: x");
  assert.equal(A.initials("Lone Marie Jensen"), "LJ"); assert.equal(A.initials("", "kim@x.dk"), "K");
  assert.equal(A.hueOf("a@b.dk"), A.hueOf("A@B.dk"));
});

test("svar alle: afsender i Til, resten i CC – uden mig selv og dubletter", () => {
  assert.deepEqual(A.replyAll(M, ["rene@gmail.com"]), { to: ["lone@byg.dk"], cc: ["ole@byg.dk", "kim@byg.dk"] });
});

test("citat, videresend og deling af citeret tekst", () => {
  const q = A.quoteFor(M);
  assert.match(q, /skrev Lone Jensen <lone@byg.dk>:/); assert.match(q, /^> Hej René$/m);
  const f = A.forwardBlock(M);
  assert.match(f, /Videresendt mail/); assert.match(f, /Emne: Tilbud på tag/); assert.match(f, /Kan I torsdag\?/);
  const s = A.splitQuoted("Ja tak\n\nDen 12. dec. 2026 skrev Lone:\n> Kan I?\n> Hilsen");
  assert.equal(s.main, "Ja tak"); assert.match(s.quoted, /^Den 12/);
  assert.deepEqual(A.splitQuoted("Bare tekst"), { main: "Bare tekst", quoted: "" });
  assert.equal(A.composeBody("Ja\n\n", { quote: "> x" }), "Ja\n\n> x");
});

test("signatur sættes på én gang", () => {
  assert.equal(A.withSignature("Hej", "Mvh René"), "Hej\n\nMvh René");
  assert.equal(A.withSignature("Hej\n\nMvh René", "Mvh René"), "Hej\n\nMvh René");
  assert.equal(A.withSignature("Hej", ""), "Hej");
});

test("automatiske afsendere og kandidater til Jarvis svarer", () => {
  assert.ok(A.isAutomated({ from: "no-reply@bank.dk" })); assert.ok(A.isAutomated({ from: "a@b.dk", subject: "Ugens nyhedsbrev" }));
  assert.ok(!A.isAutomated(M));
  const msgs = [{ ...M, uid: "1", source: "g", unread: true }, { ...M, uid: "2", source: "g", unread: false }, { from: "noreply@x.dk", uid: "3", source: "g", unread: true },
    { ...M, uid: "4", source: "g", unread: true }, { from: "rene@gmail.com", uid: "5", source: "g", unread: true }];
  assert.deepEqual(A.autoCandidates(msgs, { done: ["g|4"], me: ["rene@gmail.com"] }).map((m) => m.uid), ["1"]);
});

test("prompts indeholder mailen, tonen og brugerens regler – og forbyder at opfinde", () => {
  const o = { me: { navn: "René", firma: "Success Cleaning" }, tone: "professionel", extra: "Åbent 7-16" };
  const w = A.writePrompt({ instruction: "ja tak torsdag", reply: M, ...o });
  assert.match(w[0].content, /René.*Success Cleaning/); assert.match(w[0].content, /professionel/); assert.match(w[0].content, /Åbent 7-16/); assert.match(w[0].content, /Opfind aldrig/);
  assert.match(w[1].content, /ja tak torsdag/); assert.match(w[1].content, /Kan I torsdag/);
  assert.match(A.rewritePrompt("kortere", "lang tekst")[1].content, /kortere/);
  assert.match(A.autoReplyPrompt(M)[1].content, /needs_user/);
  assert.match(A.summaryPrompt({ subject: "x", thread: [{ from: "a@b.dk", text: "én" }, { from: "c@d.dk", text: "to" }] })[1].content, /én[\s\S]*---[\s\S]*to/);
});

test("AI-svar tolkes robust", () => {
  assert.deepEqual(A.parseQuickReplies('Her: {"replies":[{"label":"Ja","text":"Hej Lone\\nJa tak."},"Nej tak, desværre"]}').map((r) => r.label), ["Ja", "Nej tak, desværre"]);
  assert.deepEqual(A.parseQuickReplies("vrøvl"), []);
  assert.deepEqual(A.parseAutoReply('{"reply":true,"why":"spørgsmål","needs_user":false,"text":"Emne: x\\n\\nHej Lone\\n\\n[Dit navn]"}'), { reply: true, why: "spørgsmål", needs_user: false, text: "Hej Lone" });
  assert.equal(A.parseAutoReply('{"reply":false,"why":"reklame"}').reply, false);
  assert.equal(A.parseAutoReply("vrøvl").reply, false);
  assert.equal(A.cleanText("```\nHej\n```"), "Hej");
});

test("bilag: typer, antal og størrelse", () => {
  assert.equal(A.attachProblem([], [{ name: "a.pdf", type: "application/pdf", size: 1000 }]), "");
  assert.match(A.attachProblem([], [{ name: "a.exe", type: "application/x-msdownload", size: 10 }]), /kan ikke vedhæftes/);
  assert.match(A.attachProblem([], [{ name: "a.pdf", type: "application/pdf", size: 9_000_000 }]), /8 MB/);
  assert.match(A.attachProblem([1, 2, 3, 4, 5].map(() => ({ mime: "application/pdf", content_b64: "" })), [{ name: "b.pdf", type: "application/pdf", size: 1 }]), /Højst 5/);
});

test("Jarvis svarer: kendt kontakt sendes, ukendt bliver kladde, reklame springes over, intet behandles to gange", async () => {
  const { state } = await import("../core.js");
  state.settings.mailAuto = { on: true, send: true, max: 10, last: 0, done: [], log: [] };
  state.settings.mailSignature = "Mvh René";
  const { runAuto } = await import("../mail-ui.js");
  const inbox = { messages: [
    { source: "gmail-1", uid: "t1", from: "lone@byg.dk", from_name: "Lone", subject: "Torsdag?", unread: true },
    { source: "gmail-1", uid: "t2", from: "ny@fremmed.dk", subject: "Pris?", unread: true },
    { source: "gmail-1", uid: "t3", from: "kim@x.dk", subject: "Kvittering", unread: true },
    { source: "gmail-1", uid: "t4", from: "no-reply@bank.dk", subject: "Kontoudtog", unread: true }] };
  const sent = [], drafts = [];
  const deps = {
    inbox, me: ["rene@gmail.com"],
    get: async (p) => ({ thread: [{ from: p.includes("t1") ? "lone@byg.dk" : p.includes("t2") ? "ny@fremmed.dk" : "kim@x.dk", text: "Kan I komme?" }] }),
    generate: async (msgs) => /Kvittering/.test(msgs[1].content) ? '{"reply":false,"why":"kvittering"}' : '{"reply":true,"why":"spørgsmål","needs_user":false,"text":"Hej\\n\\nJa, det kan vi."}',
    mail: {
      send: async (b) => { if (b.to[0] !== "lone@byg.dk") throw new Error("Ukendt modtager – svaret er ikke sendt automatisk"); sent.push(b); return { status: "sent", draft: false }; },
      draft: async (b) => { drafts.push(b); return { status: "draft", draft: true, url: "https://mail.google.com/x" }; },
    },
  };
  const out = await runAuto({ quiet: true, deps });
  assert.deepEqual(out, { sendt: 1, kladde: 1, skip: 1, fejl: 0 });
  assert.equal(sent[0].basis, "standing:auto_reply"); assert.equal(sent[0].reply_to_uid, "gmail-1|t1"); assert.equal(sent[0].subject, "Sv: Torsdag?");
  assert.match(sent[0].text, /Ja, det kan vi\.\n\nMvh René\n\n.*skrev/s);
  assert.equal(drafts[0].to[0], "ny@fremmed.dk"); assert.ok(!drafts[0].basis);
  assert.deepEqual(state.settings.mailAuto.log.map((x) => x.status).sort(), ["kladde", "sendt", "skip"]);
  // anden runde: intet nyt
  const again = await runAuto({ quiet: true, deps });
  assert.deepEqual(again, { sendt: 0, kladde: 0, skip: 0, fejl: 0 });
  // "send selv" slået fra → alt bliver kladder
  state.settings.mailAuto = { on: true, send: false, done: [], log: [] }; sent.length = 0; drafts.length = 0;
  await runAuto({ quiet: true, deps });
  assert.equal(sent.length, 0); assert.equal(drafts.length, 2);
});

test("opsummering: konkret format uden almindelige råd, og tolkning", () => {
  const p = A.summaryPrompt({ from: "notifications@vercel.com", subject: "Deployment failed", message: "Resource provisioning failed" });
  assert.match(p[0].content, /ALDRIG almindelige råd/); assert.match(p[1].content, /Kort:.*\n.*Du skal:/s);
  assert.deepEqual(A.parseSummary("Kort: Preview-builds fejler.\nDu skal: Intet\nVigtigt: Resource provisioning failed\nfortsat linje"), [
    { label: "Kort", text: "Preview-builds fejler." }, { label: "Du skal", text: "Intet" }, { label: "Vigtigt", text: "Resource provisioning failed fortsat linje" }]);
  assert.deepEqual(A.parseSummary("bare tekst"), [{ label: "", text: "bare tekst" }]);
  assert.match(A.handlePrompt({ from: "a@b.dk", subject: "Fejl", message: "x", key: "g|1" }), /løs det, hvis du kan[\s\S]*Emne: Fejl[\s\S]*g\|1/);
});

test("links i mails bliver klikbare – sikkert", () => {
  const { esc } = { esc: (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;") };
  const out = A.linkify(esc('Se https://vercel.com/x/dpl_1?a=1&b=2. Og "https://evil.dk" <script>'));
  assert.match(out, /<a href="https:\/\/vercel\.com\/x\/dpl_1\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer"/);
  assert.match(out, /<\/a>\. Og &quot;<a href="https:\/\/evil\.dk"[^>]*>https:\/\/evil\.dk<\/a>&quot; &lt;script&gt;/);
  assert.equal(A.linkify("ingen links her"), "ingen links her");
  assert.doesNotMatch(A.linkify(esc("javascript:alert(1)")), /<a/);
});

test("afsendernavn: navn, ellers firmaet bag maskine-adresser", () => {
  assert.equal(A.displayName("Lone Jensen", "lone@byg.dk"), "Lone Jensen");
  assert.equal(A.displayName("", "notifications@github.com"), "GitHub");
  assert.equal(A.displayName("", "no-reply@vercel.com"), "Vercel");
  assert.equal(A.displayName("", "noreply@em.mitid.dk"), "MitID");
  assert.equal(A.displayName("", "info@blaabaer.dk"), "Blaabaer");
  assert.equal(A.displayName("", "lone@byg.dk"), "lone@byg.dk");
  assert.equal(A.displayName("lone@byg.dk", "lone@byg.dk"), "lone@byg.dk");
});

test("svar fra hele tråden: Jarvis får alle beskeder, ved hvem der er brugeren, og må ikke gætte", async () => {
  const { replyPrompt, threadCtx, blanks } = await import("../mail-ai.js");
  const thread = [
    { from: "rene@firma.dk", from_name: "René", date: "2026-12-11T08:00:00Z", text: "Hej Lone, her er tilbuddet på 42.000 kr." },
    { from: "lone@byg.dk", from_name: "Lone Jensen", date: "2026-12-12T08:00:00Z", text: "Kan I torsdag?\n\nDen 11. dec. skrev René:\n> Hej Lone, her er tilbuddet på 42.000 kr." },
  ];
  const ctx = threadCtx(thread, ["Rene@firma.dk"]);
  assert.match(ctx, /\[1\] Fra: mig \(brugeren\)/); assert.match(ctx, /\[2\] Fra: Lone Jensen <lone@byg\.dk>/);
  assert.equal(ctx.match(/42\.000/g).length, 1, "citeret gammel tekst tages ikke med to gange");
  const auto = replyPrompt({ thread, subject: "Tilbud", mine: ["rene@firma.dk"], to: "Lone Jensen", me: { navn: "René" }, tone: "venlig" });
  assert.equal(auto.length, 2); assert.match(auto[0].content, /René/);
  assert.match(auto[1].content, /Brugeren har ikke sagt/); assert.match(auto[1].content, /\[UDFYLD: hvad der mangler\]/); assert.match(auto[1].content, /Kan I torsdag/);
  const med = replyPrompt({ thread, subject: "Tilbud", instruction: "ja tak, torsdag kl. 10", mine: ["rene@firma.dk"] });
  assert.match(med[1].content, /ja tak, torsdag kl\. 10/); assert.doesNotMatch(med[1].content, /Brugeren har ikke sagt/);
  // kun de nyeste 5 beskeder, så lange tråde ikke sprænger AI-kvoten
  const lang = Array.from({ length: 9 }, (_, i) => ({ from: "a@b.dk", text: `besked nummer ${i + 1}` }));
  const c2 = threadCtx(lang, []); assert.doesNotMatch(c2, /nummer 4(?!\d)/); assert.match(c2, /nummer 9/);
  assert.deepEqual(blanks("Hej\nPrisen er [UDFYLD: pris] og vi kommer [udfyld dato]."), ["pris", "dato"]);
  assert.deepEqual(blanks("Hej Lone, torsdag passer."), []);
});

test("vigtige mails: GitHub-notifikationer og nyhedsbreve sorteres fra, ulæste først", () => {
  const list = [
    { uid: "g|1", from: "notifications@github.com", subject: "[ReneGardos/jarvis] Run failed: Tests - main" },
    { uid: "g|2", from: "lone@byg.dk", subject: "Tilbud", unread: false },
    { uid: "g|3", from: "nyhed@shop.dk", subject: "Ugens nyhedsbrev" },
    { uid: "g|4", from: "ole@firma.dk", subject: "Møde i morgen", unread: true },
  ];
  assert.deepEqual(A.importantMails(list).map((m) => m.uid), ["g|4", "g|2"]);
  assert.deepEqual(A.importantMails(null), []);
});

test("mail-id: skabeloner som {{last_unread_uid}} er ikke et id", () => {
  for (const u of ["{{last_unread_uid}}", "", "…", "<uid>", "x|{{a}}", "seneste mail"]) assert.ok(!A.validMailUid(u), u);
  for (const u of ["gmail-1|18c2ab", "main|5", "123", "outlook-2|AAMkAG+x/y="]) assert.ok(A.validMailUid(u), u);
});
