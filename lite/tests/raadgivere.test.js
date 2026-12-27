import { test } from "node:test";
import assert from "node:assert/strict";
import { KATEGORIER, PERSONER } from "../knowledge/raadgivere.js";
import { passendeUdsagn, citatLinje, vilHaveCitat, medRegnestykke, udenTeknik, udenFalskeCitater, vilHaveGjort, beloeb, ydelse, regnestykke, EMNER, domFra, tidligerePrompt, tidligereValg, bedsteUdsagn, emnerI, hentUdsagn, naevnte, nyligBrugt, raadKilder, raadPrompt, skalVejes, trinFor, udsagnFra, vaelg, vaelgVidere, vejPrompt } from "../raadgivere.js";

const ids = (t, o) => vaelg(t, o).valg.map((x) => x.p.id);

test("samlingen: mindst 100 unikke, alle med værk, tanker, gyldige emner og https-links", () => {
  assert.ok(PERSONER.length >= 220); assert.equal(new Set(PERSONER.map((p) => p.id)).size, PERSONER.length); assert.equal(new Set(PERSONER.map((p) => p.navn)).size, PERSONER.length);
  const E = new Set(EMNER.map((e) => e[0])), K = new Set(KATEGORIER.map((k) => k[0])), brugt = new Set();
  for (const p of PERSONER) {
    assert.ok(p.vaerker.length && p.tanker.length && K.has(p.kat), p.id);
    for (const k of p.tanker) { assert.ok(k.t.length > 30 && k.t.length < 260, `${p.id}: ${k.t.length}`); assert.ok(!/["“”»«]/.test(k.t), "tanker må ikke ligne citater: " + p.id); for (const e of k.emner) { assert.ok(E.has(e), `${p.id}: ${e}`); brugt.add(e); } }
    for (const u of [p.wiki, p.laes].filter(Boolean)) assert.match(u, /^https:\/\//);
  }
  for (const e of E) assert.ok(brugt.has(e), "emne uden tanker: " + e);
});

test("navne: spørgsmål til personen genkendes, bilmærker og kunder gør ikke", () => {
  for (const [t, id] of [["Hvad ville Buffett gøre?", "buffett"], ["Hvad siger Ford om spild", "ford"], ["Spørg Munger", "munger"], ["hvad ville Marcus Aurelius sige", "aurelius"], ["Tænk som Steve Jobs", "jobs"], ["Hvad mente A.P. Møller om det", "apmoller"], ["hvad ville Søren Kierkegaard sige", "kierkegaard"], ["Hvad ville Lars Larsen gøre med min reklame", "larslarsen"], ["Hvad er Sun Tzus vigtigste råd", "suntzu"]])
    assert.deepEqual(naevnte(t).map((p) => p.id), [id], t);
  for (const t of ["Min Ford er i stykker", "Skriv et tilbud til Lars Larsen", "Hvad koster en Tesla", "Find en Dyson støvsuger", "Lav en app til kunder", "Hvilke jobs er der i Viborg"]) assert.deepEqual(naevnte(t), [], t);
  assert.deepEqual(naevnte("Hvad ville Dale Carnegie sige?").map((p) => p.id), ["dcarnegie"]);
});

test("råd: hvornår de er med, og hvornår de holder sig væk", () => {
  for (const t of ["Hvordan får jeg flere kunder til mit rengøringsfirma?", "Skal jeg ansætte min første medarbejder nu, eller skal jeg vente?", "Jeg er stresset og kan ikke nå det hele", "Bør jeg sætte prisen op?", "Hvordan kan jeg lære min søn at tro på sig selv?"]) { const v = vaelg(t); assert.equal(v.slags, "auto", t); assert.equal(v.valg.length, 3, t); }
  for (const t of ["Hej", "Tegn et hus på 120 m²", "Hvad er kravet til U-værdi i BR18?", "Skal jeg tage jakke på?", "Hvordan kan jeg rette denne kode?", "Hvornår er mit næste møde?", "Vis mine opgaver", "Hvordan får jeg flere kunder, jeg vil ikke leve mere"]) assert.equal(vaelg(t).slags, "", t);
  assert.equal(vaelg("Hvordan får jeg flere kunder?", { auto: false }).slags, "");
  assert.equal(vaelg("Hvad ville Munger sige?", { auto: false }).slags, "navn");
  const r = vaelg("Spørg rådgiverne: skal jeg låne penge til at udvide?"); assert.equal(r.slags, "raad"); assert.equal(r.valg.length, 5); assert.ok(new Set(r.valg.map((x) => x.p.kat)).size >= 2);
  assert.equal(vaelg("Spørg rådgiverne").valg.length, 5);
});

test("valget passer til emnet, og de samme går ikke igen hver gang", () => {
  const t = "Hvordan kan jeg forhandle en bedre pris hjem?", v = vaelg(t);
  assert.equal(emnerI(t).some((e) => e.id === "forhandling"), true);
  assert.ok(v.valg.some((x) => ["voss", "fisher", "mandela", "covey", "suntzu"].includes(x.p.id)));
  const t2 = "Hvordan får jeg flere kunder til mit firma?", a = ids(t2), b = ids(t2, { brugt: a });
  assert.notDeepEqual(a, b);
  assert.deepEqual(nyligBrugt([{ raad: raadKilder(v) }, { role: "user" }]), v.valg.map((x) => x.p.id));
});

test("de rigtige rammes i typiske spørgsmål", () => {
  for (const [t, id] of [["Hvordan kan jeg lære min søn at tro på sig selv?", "dweck"], ["Hvordan får jeg firmaet til at køre uden mig?", "gerber"], ["Bør jeg sætte prisen op på vinduespolering?", "buffett"], ["Er det en god idé at købe aktier for lånte penge?", "buffett"],
    ["Hvordan holder jeg fast i at træne om morgenen?", "clear"], ["Skal jeg ansætte min første medarbejder nu, eller skal jeg vente?", "kelleher"], ["Jeg er stresset og kan ikke nå det hele", "covey"], ["Spørg rådgiverne: skal jeg sige mit job op og starte eget firma?", "bezos"]]) assert.ok(ids(t).includes(id), `${t} → ${ids(t)}`);
});

test("teksten til AI'en er kort og siger, at det ikke er citater", () => {
  const p = raadPrompt(vaelg("Hvordan får jeg flere kunder til mit firma?"));
  assert.ok(p.length < 2300, String(p.length)); assert.match(p, /IKKE citater/); assert.match(p, /spil ikke personen/); assert.equal(raadPrompt({ valg: [] }), "");
  assert.match(raadPrompt(vaelg("Hvad ville Henry Ford sige om spild?")), /antisemitiske/);
});

const WIKI = `'''X''' var en investor.
== Quotes ==
* Price is what you [[pay]]; the '''value''' of a stock is what you get in the end.
** Letter to shareholders (2008)<ref>x</ref>
* This one has no source at all, so it must never be shown.
* Risk comes from not knowing what you're doing in the market.
** Variant: something else
=== 1990s ===
* We simply attempt to be careful when others are not, in every market.
** ''Annual letter'', 1986
== Misattributed ==
* A famous line that somebody else actually said about investing money.
** Some book, 1950
=== Under misattributed ===
* Also wrong line about the stock market, which is long enough.
** Other book, 1951
== Quotes about X ==
* He is the greatest investor who has ever lived, by far.
** Friend, 1999`;
test("Wikiquote: kun udsagn med kilde og aldrig de tvivlsomme", async () => {
  const u = udsagnFra(WIKI);
  assert.deepEqual(u.map((x) => x.kilde), ["Letter to shareholders (2008)", "Annual letter, 1986"]); assert.match(u[0].t, /^Price is what you pay; the value of a stock/);
  assert.equal(bedsteUdsagn(u, ["invest"]).length, 2); assert.equal(bedsteUdsagn(u, ["familie"]).length, 0);
  const v = vaelg("Hvad ville Warren Buffett sige om aktier?"); let url = "";
  const h = await hentUdsagn(v, { fetchFn: async (x) => { url = String(x); return { ok: true, json: async () => ({ parse: { wikitext: WIKI } }) }; } });
  assert.match(url, /page=Warren\+Buffett.*origin=/); assert.equal(h[0].navn, "Warren Buffett"); assert.match(citatLinje(h[0]), /Letter to shareholders/); assert.equal(citatLinje(undefined), "");
  assert.deepEqual(await hentUdsagn(vaelg("Hvad ville Munger sige om aktier?"), { fetchFn: async () => { throw new Error("offline"); } }), []);
});

test("tankegange: alle har 3-4 trin, og de sendes med til AI'en", () => {
  for (const p of PERSONER) { const s = trinFor(p.id); assert.ok(s.length >= 3 && s.length <= 4, p.id); for (const x of s) assert.ok(x.length < 110 && !/["“”]/.test(x), p.id); }
  assert.match(raadPrompt(vaelg("Hvad ville Munger sige om min plan?")), /1\) Vend det om/);
});

test("opfølgning holder fast i de samme tankegange, men ikke ved tak eller en ny opgave", () => {
  const v = vaelg("Hvordan får jeg flere kunder til mit firma?"), m = [{ role: "user" }, { role: "assistant", raad: raadKilder(v) }];
  const n = vaelgVidere("Hvad så med timerne om vinteren?", m); assert.equal(n.slags, "videre"); assert.deepEqual(n.valg.map((x) => x.p.id), v.valg.map((x) => x.p.id)); assert.match(raadPrompt(n), /Samtalen fortsætter/);
  for (const t of ["Tak", "ok tak for det", "Vis mine opgaver", "Hvad er kravet i BR18?", "Hvad hvis jeg ikke vil leve mere?"]) assert.equal(vaelgVidere(t, m).slags, "", t);
  assert.equal(vaelgVidere("Hvad så?", [{ role: "assistant", content: "x" }]).slags, "");
});

test("store valg vejes først; små gør ikke", () => {
  const vejes = (t, o) => skalVejes(vaelg(t), t, o);
  for (const t of ["Skal jeg sige mit job op og starte eget firma?", "Skal jeg ansætte min første medarbejder nu?", "Bør jeg låne penge til at udvide?", "Spørg rådgiverne: hvad gør jeg?"]) assert.equal(vejes(t), true, t);
  assert.equal(vejes("Hvordan holder jeg fast i at træne om morgenen?"), false); assert.equal(vejes("Hvordan holder jeg fast i at træne om morgenen?", { grundigt: true }), true); assert.equal(vejes("Tegn et hus"), false);
  const p = vejPrompt(vaelg("Bør jeg låne penge til at udvide?"), "Bør jeg låne penge til at udvide?", { om: "Success Cleaning" }); assert.match(p[0].content, /Taler imod:/); assert.match(p[1].content, /Success Cleaning/); assert.ok(p[0].content.length + p[1].content.length < 2600);
});

test("i krise kommer der ingen visdomsord", () => {
  for (const t of ["Hvordan kommer jeg videre, jeg vil ikke leve mere", "Hvad skal jeg gøre, jeg har ikke lyst til at leve", "Jeg føler at familien er bedre uden mig, hvad gør jeg", "Jeg vil bare dø, hvad skal jeg gøre med mit liv", "Bør jeg gøre en ende på det hele?", "Hvad ville Seneca sige, jeg orker ikke mere"]) assert.equal(vaelg(t).slags, "", t);
  for (const t of ["Hvordan får jeg flere kunder, jeg kan ikke leve af det endnu", "Bør jeg droppe kunder, der ikke vil leve op til aftalen?"]) assert.equal(vaelg(t).slags, "auto", t);
});

test("fortæller du bare, hvad du står med, tænker Jarvis stille med – men ikke ved opgaver og opslag", () => {
  for (const t of ["Jeg har lige mistet en stor kunde", "Min medarbejder kommer for sent hver dag", "Vi har travlt, og jeg kan ikke finde tid til familien"]) { const v = vaelg(t); assert.equal(v.slags, "med", t); assert.equal(v.valg.length, 2, t); assert.match(raadPrompt(v), /nævn ingen navne/); }
  for (const t of ["Skriv en mail til min kunde", "Kan du finde mine kunder i Viborg", "Hvad er min økonomi i dag", "Hvornår kommer min medarbejder", "Lav et tilbud til kunden", "Ring til min kunde", "Mind mig om at sende en faktura til kunden", "Jeg er ked af det og vil ikke leve mere, og firmaet går dårligt", "Tegn mit hus"]) assert.equal(vaelg(t).slags, "", t);
});

const NOTER = "Det egentlige spørgsmål: Er der nok arbejde?\nTaler imod: Løn hver måned.\nDet kan gå galt, hvis: vinteren bliver stille.\nBilligste måde at prøve det på: Vikar i to måneder.\n**Foreløbig dom, og hvor sikker den er:** Vent til marts, og prøv en vikar først. Ret sikker.";
const samtale = (id, spm, x = {}) => ({ id, messages: [{ role: "user", content: spm, ts: 1 }, { role: "assistant", content: "svar", ts: Date.UTC(2026, 11, 1), vejet: NOTER, ...x }] });
test("beslutningsdagbog: samme slags valg findes igen, andre gør ikke, og private regler holder", () => {
  assert.equal(domFra(NOTER), "Vent til marts, og prøv en vikar først. Ret sikker.");
  const c = [samtale("a", "Skal jeg ansætte en mand mere?")];
  for (const t of ["Jeg har ansat en mand", "Bør jeg ansætte en medarbejder til?", "Jeg ansatte ham, og det gik godt"]) assert.equal(tidligereValg(c, t).length, 1, t);
  for (const t of ["Skal jeg købe et hus?", "Hvordan får jeg flere kunder?", "Bør jeg låne penge?"]) assert.equal(tidligereValg(c, t).length, 0, t);
  assert.equal(tidligereValg([{ ...c[0], temp: true }], "Skal jeg ansætte?").length, 0); assert.equal(tidligereValg(c, "Skal jeg ansætte?", { cur: "a" }).length, 0);
  assert.equal(tidligereValg([samtale("b", "Skal jeg ansætte?", { fremmed: true })], "Skal jeg ansætte?").length, 0);
  const p = tidligerePrompt(tidligereValg(c, "Jeg har ansat en mand")); assert.match(p, /1\. december 2026.*Vent til marts.*vinteren bliver stille/s); assert.ok(p.length < 1300); assert.equal(tidligerePrompt([]), "");
  assert.match(raadPrompt(vaelg("Jeg har ansat en mand"), "", tidligereValg(c, "Jeg har ansat en mand")), /BEGYND svaret med det: nævn, at I talte om det 1\. december 2026/);
});

test("flere forretningsfolk: rammer service, opkøb og software, og almindelige navne forveksles ikke", () => {
  for (const [t, id] of [["Skal jeg købe et mindre rengøringsfirma op?", "andreassen"], ["En kunde klager over rengøringen, hvad gør jeg?", "schulze"], ["Jeg har en idé til et SaaS produkt, hvad gør jeg", "leonard"], ["Hvordan kan jeg vokse uden at låne penge?", "packard"]]) assert.ok(ids(t).includes(id), `${t} → ${ids(t)}`);
  assert.equal(skalVejes(vaelg("Skal jeg købe et mindre rengøringsfirma op?"), "Skal jeg købe et mindre rengøringsfirma op?"), true);
  for (const t of ["Hvad siger Salling om returvarer", "Hvad siger Dennis om vagten i morgen", "Hvad ville Tim sige", "Hvad siger min søn", "Skriv til Mads Clausen", "Ring til Poul Andreassen"]) assert.deepEqual(naevnte(t), [], t);
  for (const p of PERSONER) assert.ok(naevnte(`Hvad ville ${p.navn} sige om det?`).some((x) => x.id === p.id), p.navn);
});

test("tænkere og hærførere kommer, når de passer, og ikke ellers", () => {
  for (const [t, id] of [["Hvordan slår jeg en større konkurrent?", "hannibal"], ["Hvad er meningen med livet?", "frankl"], ["Hvordan undgår jeg at sprede mig over for mange ting?", "frederik2"], ["Hvordan håndterer jeg en svær samtale med en medarbejder?", "dcarnegie"], ["Planen holder ikke, hvad gør vi?", "shackleton"]]) assert.ok(ids(t).includes(id), `${t} → ${ids(t)}`);
  for (const t of ["Hvordan får jeg flere kunder til mit rengøringsfirma?", "Bør jeg sætte prisen op på vinduespolering?", "Hvordan kan jeg lære min søn at tro på sig selv?"]) assert.ok(vaelg(t).valg.every((x) => x.p.kat !== "kriger"), t);
  for (const t of ["Hvad siger den store kunde", "Hvad siger Andersen om tilbuddet", "Hvad siger du om en kant på bordet", "Hvad siger Ørsted om elprisen", "Ring til Hannibal", "Tilbud til Niels Juel", "Bestil bord på Hotel Wellington"]) assert.deepEqual(naevnte(t), [], t);
  for (const t of ["Hvordan opretter jeg en kunde?", "Hvordan bager jeg et brød?"]) assert.equal(vaelg(t).slags, "", t);
  for (const id of ["alexander", "caesar", "djengis", "napoleon"]) assert.ok(PERSONER.find((p) => p.id === id).obs, "forbehold mangler: " + id);
});

test("opdigtede citater bliver til almindelig tekst, ægte med kilde bliver stående", () => {
  const v = vaelg("Hvad ville Warren Buffett sige om gæld?"), falsk = 'Buffett ville sige: "Jeg vil aldrig låne penge til at købe et aktiv, der mister værdi."';
  const r = udenFalskeCitater(falsk, v); assert.ok(!/["“”]/.test(r), r); assert.match(r, /^Buffetts tankegang peger på det her: Jeg vil/);
  assert.ok(!/["“”]/.test(udenFalskeCitater("**Warren Buffett** siger: **“Køb aldrig noget, du ikke forstår.”**", v)));
  const m = udenFalskeCitater("Nej. Warren Buffett (oversat) siger: “Køb kun noget du forstår, og til en pris du kan tåle.” (1996‑brev).\n\nNæste", v); assert.equal(m, "Nej. Buffetts tankegang peger på det her: Køb kun noget du forstår, og til en pris du kan tåle.\n\nNæste".replace("Buffetts", "Warren Buffetts"));
  assert.ok(!/["“”]/.test(udenFalskeCitater('Som Buffett formulerer det i sine breve, "vær bange når andre er grådige".', v)));
  assert.equal(udenFalskeCitater('Buffett kalder det en "voldgrav".', v), 'Buffett kalder det en "voldgrav".');
  assert.equal(vilHaveCitat("Hvad har Warren Buffett sagt om gæld?"), true); assert.equal(vilHaveCitat("Hvad ville Warren Buffett sige om gæld?"), false);
  const andet = 'Kunden sagde: "Det er for dyrt til os."'; assert.equal(udenFalskeCitater(andet, v), andet);
});

test("lån regnes i appen, ikke af AI'en", () => {
  assert.deepEqual(beloeb("en varevogn til 250.000 kr. eller 1,5 mio kr"), [250000, 1500000]); assert.deepEqual(beloeb("vi er 2 mand i 2026"), []);
  assert.equal(Math.round(ydelse(250000, 5, 5)), 4718); assert.equal(ydelse(60000, 0, 5), 1000);
  const r = regnestykke("Skal jeg låne penge til en ny varevogn til 250.000 kr.?"); assert.match(r, /4\.718 kr\. om måneden/); assert.match(r, /4\.718-5\.069 kr\. ekstra om måneden/);
  assert.equal(medRegnestykke("Nej.\n\nForslag: A | B", "X"), "Nej.\n\nX\n\nForslag: A | B"); assert.equal(medRegnestykke("Nej.", "X"), "Nej.\n\nX");
  const p = raadPrompt(vaelg("Skal jeg låne penge til at udvide?"), "", [], r); assert.match(p, /INGEN beløb/); assert.ok(!/4\.718/.test(p));
  assert.equal(regnestykke("En varevogn koster 250.000 kr."), "");
});

test("et råd får ikke værktøjskassen med, medmindre der bedes om en handling", () => {
  for (const t of ["Hvordan slår jeg en større konkurrent på erhvervsrengøring?", "Jeg har lige mistet en stor kunde", "Skal jeg ansætte en mand mere nu?"]) assert.equal(vilHaveGjort(t), false, t);
  for (const t of ["Hvordan får jeg flere kunder? Opret en opgave om det", "Bør jeg hæve prisen, og mind mig om det på mandag"]) assert.equal(vilHaveGjort(t), true, t);
  const p = raadPrompt(vaelg("Hvordan får jeg flere kunder?")); assert.match(p, /Højst 140 ord/); assert.match(p, /Citater er forbudt/);
});

test("byggeregler og teknisk profil holdes ude af et forretningsråd", () => {
  const u = (t) => udenTeknik(vaelg(t), t);
  assert.equal(u("Hvordan får jeg flere kunder til mit rengøringsfirma?"), true); assert.equal(u("Skal jeg ansætte en mand mere nu?"), true);
  assert.equal(u("Jeg har en idé til et SaaS produkt, hvad gør jeg"), false); assert.equal(u("Bør jeg automatisere min vagtplan?"), false);
  assert.equal(udsagnFra("* Quem mihi dabis qui aliquod pretium tempori ponat\n** Epistulae morales, brev 1").length, 0);
});

test("et ægte udsagn skal handle om emnet", () => {
  const l = [{ t: "The stock market moves money to the patient" }, { t: "Leverage is the only way a smart person can go broke" }];
  assert.equal(passendeUdsagn(l, "Hvad har Buffett sagt om at låne penge?"), l[1]); assert.equal(passendeUdsagn(l, "Hvad har Buffett sagt om aktier?"), l[0]); assert.equal(passendeUdsagn([l[0]], "Hvad har han sagt om gæld?"), undefined);
});
