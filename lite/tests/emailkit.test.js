import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  checkRecipients, contactWithEmail, deliveryText, emailProblem, emailsInText, gatherContacts, isValidEmail, normalizeEmail,
  parseAddresses, rememberRecipients, suggestContacts,
} from "../email-kit.js";

test("gyldige og ugyldige adresser – samme regler som serveren", () => {
  for (const ok of ["rene@example.dk", "Lone.J+tag@firma.co.uk", "info@blåbær.dk", "x@ex-ample.dk"]) assert.ok(isValidEmail(ok), ok);
  for (const bad of ["", "a@b", "a@@b.dk", ".a@b.dk", "a..b@c.dk", "x@-bad.dk", "mellem rum@x.dk", "x@y.d", null]) assert.ok(!isValidEmail(bad), String(bad));
  assert.equal(normalizeEmail("  Lone@Firma.DK "), "Lone@firma.dk");
  assert.equal(normalizeEmail("mailto:ole@x.dk"), "ole@x.dk");
});

test("klare fejltekster", () => {
  assert.equal(emailProblem(""), "");
  assert.match(emailProblem("lone.firma.dk"), /Mangler @/);
  assert.match(emailProblem("lone@firma"), /domænet/);
  assert.match(emailProblem("lo ne@firma.dk"), /mellemrum/);
  assert.match(emailProblem("a@b@c.dk"), /ét @/);
  assert.match(emailProblem("a..b@c.dk"), /punktum/);
  assert.equal(emailProblem("ok@firma.dk"), "");
});

test("flere modtagere, navne, dubletter på tværs af felter", () => {
  assert.deepEqual(parseAddresses('Lone Jensen <lone@x.dk>; ole@Y.DK\n"Kim" <kim@z.dk>,'), [
    { name: "Lone Jensen", email: "lone@x.dk" }, { name: "", email: "ole@y.dk" }, { name: "Kim", email: "kim@z.dk" }]);
  const r = checkRecipients({ to: ["lone@x.dk", "LONE@x.dk"], cc: "ole@y.dk, lone@x.dk", bcc: ["kim@z.dk"] });
  assert.ok(r.ok); assert.deepEqual(r.to, ["lone@x.dk"]); assert.deepEqual(r.cc, ["ole@y.dk"]); assert.deepEqual(r.bcc, ["kim@z.dk"]);
  assert.equal(r.duplicates.length, 2);
  const bad = checkRecipients({ to: ["lone@x", "ok@x.dk"] });
  assert.equal(bad.ok, false); assert.match(bad.errors[0], /lone@x/);
  assert.match(checkRecipients({ cc: ["a@b.dk"] }).errors[0], /Mangler modtager/);
  assert.match(checkRecipients({ to: Array.from({ length: 51 }, (_, i) => `a${i}@x.dk`) }).errors[0], /Højst 50/);
});

test("mailadresser i en opgave", () => {
  assert.deepEqual(emailsInText("Send tilbud til lone@x.dk og Ole@Firma.DK. Ring 12345678"), ["lone@x.dk", "Ole@firma.dk"]);
  assert.deepEqual(emailsInText("ingen adresse her"), []);
});

const STATE = {
  business: { customers: [{ navn: "Byg ApS", kontakt: "Lone Jensen", email: "lone@byg.dk" }, { navn: "Uden mail" }],
    employees: [{ navn: "Ole Hansen", email: "ole@firma.dk" }], companies: [{ navn: "Mit firma", email: "info@mitfirma.dk" }] },
  estates: [{ indtaegter: [{ lejer: "Kim Lejer", email: "kim@lejer.dk" }] }],
  ansog: [{ virksomhed: "Coop", email: "job@coop.dk" }],
  settings: { leads: { list: [{ navn: "Tømrer A/S", email: "salg@toemrer.dk" }] }, mailRecents: [{ email: "lone@byg.dk", n: 3, at: 100 }, { email: "ny@x.dk", name: "Ny", n: 1, at: 50 }] },
};

test("kontakter fra hele appen – kunder, medarbejdere, lejere, leads, jobsøgning, senest brugte", () => {
  const cs = gatherContacts(STATE);
  const by = Object.fromEntries(cs.map((c) => [c.email, c]));
  assert.equal(by["lone@byg.dk"].name, "Lone Jensen"); assert.deepEqual(by["lone@byg.dk"].sources, ["Kunde", "Senest brugt"]);
  assert.ok(by["ole@firma.dk"] && by["kim@lejer.dk"] && by["job@coop.dk"] && by["salg@toemrer.dk"] && by["info@mitfirma.dk"] && by["ny@x.dk"]);
  assert.equal(cs[0].email, "lone@byg.dk");             // senest brugt først
  assert.equal(cs.length, 7);
  assert.equal(contactWithEmail("LONE@byg.dk", cs).name, "Lone Jensen");
  assert.equal(contactWithEmail("fremmed@x.dk", cs), null);
});

test("forslag: navn og adresse, senest brugte vægtes, valgte udelukkes", () => {
  const cs = gatherContacts(STATE);
  assert.equal(suggestContacts("lo", cs)[0].email, "lone@byg.dk");
  assert.equal(suggestContacts("hans", cs)[0].email, "ole@firma.dk");      // efternavn
  assert.deepEqual(suggestContacts("lo", cs, { exclude: ["lone@byg.dk"] }).map((c) => c.email).includes("lone@byg.dk"), false);
  assert.deepEqual(suggestContacts("", cs).map((c) => c.email), ["lone@byg.dk", "ny@x.dk"]);   // tomt felt: senest brugte
  assert.deepEqual(suggestContacts("zzz", cs), []);
});

test("husk modtagere efter afsendelse", () => {
  const s = { mailRecents: [{ email: "a@x.dk", n: 1, at: 1 }] };
  rememberRecipients(s, ["b@x.dk", "A@X.dk", "ugyldig"], { "b@x.dk": "Bo" }, 10);
  assert.deepEqual(s.mailRecents.map((r) => [r.email, r.n, r.name]), [["a@x.dk", 2, ""], ["b@x.dk", 1, "Bo"]]);
  for (let i = 0; i < 50; i++) rememberRecipients(s, [`m${i}@x.dk`], {}, 20 + i);
  assert.equal(s.mailRecents.length, 40);
});

test("leveringsstatus som tekst", () => {
  assert.equal(deliveryText({ status: "sent", account: "rene@gmail.com" }, ["a@x.dk"]), "Sendt til a@x.dk fra rene@gmail.com");
  assert.equal(deliveryText({ draft: true, account: "rene@gmail.com" }, ["a@x.dk"]), "Gemt som kladde i rene@gmail.com");
  assert.match(deliveryText({ draft: true, note: "Google gav ikke lov" }, ["a@x.dk"]), /Google/);
  assert.equal(deliveryText({ status: "sent" }, ["a@x.dk", "b@x.dk", "c@x.dk", "d@x.dk"]), "Sendt til a@x.dk, b@x.dk og 2 til");
});

test("anden gennemgang: alle mailfelter og alle afsendelser går gennem de fælles dele", () => {
  const dir = new URL("..", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".js"));
  const src = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, dir), "utf8")]));
  // kun account.js taler med /api/mail/send og /api/mail/draft
  assert.deepEqual(files.filter((f) => /["'`]\/api\/mail\/(send|draft)/.test(src[f])), ["account.js"]);
  // alle der sender mail, bruger account.js' mail.send/draft (ingen egne fetch-kald til udbydere)
  for (const f of files) assert.doesNotMatch(src[f], /gmail\.googleapis\.com|graph\.microsoft\.com\/v1\.0\/me\/(sendMail|messages)/i, f);
  // ingen mailfelter uden type="email" (et felt der hedder email/e-mail skal have den, så den fælles kontrol fanger det)
  const loose = [];
  for (const f of files) {
    for (const m of src[f].matchAll(/<input\b[^>]*>/g)) {
      const tag = m[0];
      const looksMail = /(name|data-f|id)="(email|[a-z]*Email|imMail)"/.test(tag) || /placeholder="E-mail"/.test(tag);
      if (looksMail && !/type="email"/.test(tag) && !/data-ek=/.test(tag) && !/\$\{k === "email"/.test(tag)) loose.push(`${f}: ${tag.slice(0, 90)}`);
    }
  }
  assert.deepEqual(loose, []);
  // modulerne der sender, importerer den fælles kontrol eller skriver
  for (const f of ["chat-actions.js", "leads.js", "ansog-run.js", "reply.js", "mail-ui.js", "hub-ui.js", "business.js", "tools.js", "biz-ops.js"]) {
    assert.match(src[f], /from "\.\/email-(kit|ui)\.js"/, f);
  }
  // den globale kontrol er slået til i appen
  assert.match(src["app.js"], /installEmailInputs\(document\)/);
});
