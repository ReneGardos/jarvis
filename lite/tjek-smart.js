// Selvtænkende tjek: Jarvis finder selv det, han mangler, i stedet for at spørge.
// · Firmatjek: prøver flere stavemåder af navnet og finder selv CVR-nummeret (også i søgeresultater),
//   giver en tillidsscore med begrundelser og foreslår næste skridt.
// · Svindeltjek: finder selv links, domæner, numre, CVR-numre og typiske faresignaler i beskeden,
//   før AI'en vurderer – og slår et nævnt CVR-nummer op af sig selv.
// · Næste skridt som knapper under svaret (data-mk="ask:…" → sendes til chatten).
// Rene funktioner (testes i node).
import { esc } from "./core.js";

const FORMS = /\b(aps|a\/s|as|ivs|i\/s|is|p\/s|k\/s|smba|amba|fmba|holding|enkeltmandsvirksomhed)\b\.?/gi;

/** Stavemåder af et firmanavn, der skal prøves i CVR – bedste bud først, ingen dubletter. */
export function nameVariants(q) {
  const raw = String(q || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!raw) return [];
  const base = raw.replace(FORMS, "").replace(/\s+/g, " ").trim() || raw;
  const out = [raw, base,
    base.replace(/\s*-\s*/g, "-"), base.replace(/-/g, " ").replace(/\s+/g, " "), base.replace(/[-\s]+/g, ""),
    base.replace(/(\d)\s*[-\s]\s*(?=\d)/g, "$1-"), `${base} ApS`, `${base} A/S`];
  const seen = new Set();
  return out.map((x) => x.trim()).filter((x) => x.length >= 2 && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, 7);
}

/** CVR-numre (8 cifre) nævnt i en tekst – de der står ved "CVR" først. */
export function cvrInText(text) {
  const t = String(text || ""), near = [], other = [];
  for (const m of t.matchAll(/(?<!\d)(\d{2}\s?\d{2}\s?\d{2}\s?\d{2})(?!\d)/g)) {
    const n = m[1].replace(/\s/g, "");
    if (/^0/.test(n) || /^(\d)\1{7}$/.test(n)) continue;
    (/cvr|se-?nr|virk/i.test(t.slice(Math.max(0, m.index - 24), m.index)) ? near : other).push(n);
  }
  return [...new Set([...near, ...other])];
}

/** Hvor godt passer det fundne firmanavn til det, brugeren skrev (0–1)? */
export function nameMatch(asked, found) {
  const n = (s) => String(s || "").toLowerCase().replace(FORMS, "").replace(/[^\p{L}\p{N}]/gu, "");
  const a = n(asked), b = n(found);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return Math.min(a.length, b.length) / Math.max(a.length, b.length) * 0.4 + 0.6;
  let same = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] === b[i]) same++;
  return same / Math.max(a.length, b.length) * 0.6;
}

const yearOf = (start) => { const m = /(\d{2})\/(\d{2})\s*-\s*(\d{4})|(\d{4})-(\d{2})-(\d{2})|(\d{4})/.exec(String(start || "")); return +(m?.[3] || m?.[4] || m?.[7] || 0) || null; };

/** Tillidsscore for et firma ud fra CVR-data (0–100) med de grunde, der trak op og ned. */
export function trustScore(c, { now = new Date(), klager = 0 } = {}) {
  if (!c) return { score: 0, niveau: "ukendt", grunde: [{ tekst: "Firmaet blev ikke fundet i CVR", effekt: -1 }] };
  const g = [], add = (tekst, point) => g.push({ tekst, point });
  let s = 50;
  const y = yearOf(c.startdato), age = y ? now.getFullYear() - y : null;
  if (c.konkurs) add("Registreret konkurs", -60);
  if (c.status === "ophørt") add("Firmaet er ophørt", -50); else if (c.status === "aktiv") add("Aktivt i CVR", 12);
  if (age !== null) {
    if (age >= 10) add(`Har eksisteret i ${age} år`, 18); else if (age >= 5) add(`Har eksisteret i ${age} år`, 12);
    else if (age >= 2) add(`${age} år gammelt`, 5); else if (age >= 1) add("Kun 1 år gammelt", -5); else add("Under ét år gammelt", -18);
  }
  const form = String(c.form || "").toLowerCase();
  if (/aktieselskab|anpartsselskab|\ba\/s\b|\baps\b/.test(form)) add("Selskab med hæftende kapital (ApS/A/S)", 6);
  else if (/iværksætterselskab|\bivs\b/.test(form)) add("IVS – en selskabsform der blev afskaffet i 2021", -6);
  else if (/enkeltmand|personligt ejet/.test(form)) add("Enkeltmandsvirksomhed – ejeren hæfter personligt", 0);
  const ans = parseInt(String(c.ansatte || "").replace(/\D.*$/, ""), 10);
  if (ans > 0) add(`Har ansatte (${c.ansatte})`, 5);
  if (c.telefon || c.email) add("Telefon eller mail står i CVR", 3);
  if (c.kreditstatus) add(`Kreditstatus: ${c.kreditstatus}`, -15);
  if (klager >= 3) add("Mange klager i søgeresultaterne", -15); else if (klager > 0) add("Enkelte klager i søgeresultaterne", -5);
  for (const x of g) s += x.point;
  s = Math.max(0, Math.min(100, Math.round(s)));
  const niveau = s >= 75 ? "høj" : s >= 55 ? "middel" : s >= 35 ? "lav" : "meget lav";
  return { score: s, niveau, alder: age, grunde: g.map((x) => ({ tekst: x.tekst, effekt: Math.sign(x.point) })) };
}

/** Tæl klager/advarsler i søgeresultater (titel + uddrag). */
export function complaintCount(hits = []) {
  return hits.filter((h) => /(svindel|snyd|fup|advarsel|klage|dårlig|elendig|undgå|scam|aldrig mere|konkurs|1\/5|1 stjerne|ikke anbefale)/i.test(`${h.title} ${h.snippet || ""}`)).length;
}

const BRANDS = { postnord: "postnord.dk", gls: "gls.dk", dao: "dao.as", bring: "bring.dk", skat: "skat.dk", mitid: "mitid.dk", nemid: "nemid.nu", borger: "borger.dk",
  netflix: "netflix.com", apple: "apple.com", microsoft: "microsoft.com", danskebank: "danskebank.dk", nordea: "nordea.dk", jyskebank: "jyskebank.dk", nykredit: "nykredit.dk",
  mobilepay: "mobilepay.dk", nets: "nets.eu", dankort: "dankort.dk", eboks: "e-boks.dk", digitalpost: "mit.dk", politi: "politi.dk", dsb: "dsb.dk" };
const SHORT = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|ow\.ly|cutt\.ly|rebrand\.ly|s\.id|t\.ly|shorturl\.at|tiny\.cc)$/i;
const ODD_TLD = /\.(top|xyz|click|shop|live|online|site|icu|buzz|cfd|sbs|rest|monster|support|info|vip|cam|work|zip|mov)$/i;

/** Faresignaler, Jarvis selv kan se i en besked, før AI'en vurderer den. */
export function scamSignals(text = "", { url = "", nummer = "" } = {}) {
  const t = `${text}\n${url}`;
  const urls = [...new Set((t.match(/\b(?:https?:\/\/|www\.)[^\s"'<>)]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:dk|com|net|org|eu|io|top|xyz|click|shop|live|online|site|info|me|co|app|link|icu|buzz|support|vip|ly|gd|gl|cc|to|at)\b(?:\/[^\s"'<>)]*)?/gi) || []).map((u) => u.replace(/[.,;:!?]+$/, "")))].slice(0, 8);
  const domains = [...new Set(urls.map((u) => u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase()))];
  const phones = [...new Set([...(t.match(/(?:\+|00)\d[\d\s-]{6,16}\d|\b\d{2}\s?\d{2}\s?\d{2}\s?\d{2}\b/g) || []), ...(nummer ? [nummer] : [])].map((x) => x.replace(/[\s-]/g, "")))].slice(0, 5);
  const emails = [...new Set(t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [])].slice(0, 5);
  const cvrs = cvrInText(t).filter((n) => /cvr/i.test(t)).slice(0, 3);
  const flags = [], f = (tekst, vaegt) => flags.push({ tekst, vaegt });
  if (/haster|straks|inden for \d+ (timer|minutter)|i dag|sidste chance|lukkes|spærres|deaktiveres|udløber|omgående|hurtigst muligt/i.test(text)) f("Presser dig til at handle hurtigt", 2);
  if (/gebyr|told(gebyr)?|betal|indbetal|kortoplysninger|kortnummer|cvv|kontonummer|overfør|mobilepay.{0,20}(til|nummer)|gavekort|bitcoin|krypto/i.test(text)) f("Beder om betaling, kortoplysninger eller overførsel", 2);
  if (/mitid|nemid|adgangskode|kodeord|engangskode|sms-?kode|bekræft din (identitet|konto)|log ind (her|via)/i.test(text)) f("Beder om login, MitID eller koder", 3);
  if (/hej mor|hej far|ny telefon|nyt nummer|min telefon (er )?(gået i stykker|død)/i.test(text)) f("Ligner \"hej mor\"-svindel (nyt nummer, beder om penge)", 3);
  if (/garanteret (afkast|gevinst)|\d{2,3}\s?% (afkast|om (måneden|ugen))|tjen \d|passiv indkomst|investér nu/i.test(text)) f("Lover højt eller sikkert afkast", 3);
  if (/du har vundet|gevinst|udvalgt|gratis iphone|belønning/i.test(text)) f("Påstår du har vundet noget", 2);
  if (/pakke.{0,40}(tilbageholdt|venter|kunne ikke leveres|adresse)/i.test(text)) f("Pakke-besked (typisk falsk PostNord/GLS/DAO-SMS)", 2);
  for (const d of domains) {
    if (SHORT.test(d)) f(`Forkortet link (${d}) skjuler hvor det fører hen`, 2);
    if (ODD_TLD.test(d)) f(`Usædvanlig domæneendelse (${d})`, 2);
    if (/xn--/.test(d)) f(`Domænet bruger specialtegn der kan efterligne et andet navn (${d})`, 3);
    for (const [b, real] of Object.entries(BRANDS)) {
      if (d.replace(/[^a-z0-9]/g, "").includes(b) && !(d === real || d.endsWith("." + real))) { f(`${d} ligner ${real}, men er ikke det officielle domæne`, 3); break; }
    }
  }
  const score = Math.min(10, flags.reduce((s, x) => s + x.vaegt, 0));
  return { urls, domains, phones, emails, cvrs, flags, score, risiko: score >= 5 ? "høj" : score >= 2 ? "middel" : flags.length ? "lav" : "ingen" };
}

/** Næste skridt som knapper, ud fra hvad der blev fundet. */
export function nextAsks(kind, ctx = {}) {
  const n = ctx.navn || "firmaet";
  if (kind === "firma") return [
    ctx.web ? [`Svindeltjek ${ctx.web}`, `Er ${ctx.web} en svindelside? Tjek den.`] : null,
    [`Hvad skal jeg huske i en aftale med ${n}?`, `Jeg skal handle med ${n}${ctx.cvr ? ` (CVR ${ctx.cvr})` : ""}. Hvad skal jeg sikre mig i aftalen, og hvad skal jeg aldrig betale forud?`],
    ctx.lav ? [`Skriv en skriftlig aftale`, `Skriv et kort aftaleudkast mellem mig og ${n}${ctx.cvr ? ` (CVR ${ctx.cvr})` : ""} med pris, tidsplan, betaling efter udført arbejde og reklamationsret.`] : null,
    [`Find alternativer til ${n}`, `Find 3 seriøse alternativer til ${n}${ctx.branche ? ` inden for ${ctx.branche}` : ""} i nærheden, og tjek dem.`],
  ].filter(Boolean).slice(0, 3);
  if (kind === "svindel") return [
    ctx.cvr ? [`Tjek firmaet bag (CVR ${ctx.cvr})`, `Tjek firmaet med CVR ${ctx.cvr}`] : null,
    ctx.hoej ? ["Hvad gør jeg, hvis jeg allerede har klikket?", "Jeg har klikket på linket / givet oplysninger. Hvad skal jeg gøre nu – trin for trin?"] : null,
    ctx.hoej ? ["Skriv en anmeldelse til politiet", "Skriv en kort anmeldelse af svindelforsøget til politiet med de oplysninger, vi har."] : null,
    ["Hvordan genkender jeg det næste gang?", "Hvordan genkender jeg den slags svindel næste gang? Kort."],
  ].filter(Boolean).slice(0, 3);
  if (kind === "jura") return [
    ctx.brev ? [`Skriv ${ctx.brev}`, `Skriv ${ctx.brev} i sagen, klar til at sende.`] : null,
    ctx.frist ? ["Lav en plan frem til fristen", "Lav en plan med datoer frem til fristen i sagen, og læg trinnene i Opgaver."] : null,
    ["Hvad gør modparten nu – og hvad svarer jeg?", "Hvad vil modparten sandsynligvis svare, og hvad svarer jeg så? Giv mig 2-3 forberedte svar."],
    ["Hvor stærk er min sag egentlig?", "Vær djævelens advokat: hvad er de svageste punkter i min sag, og hvordan styrker jeg dem?"],
  ].filter(Boolean).slice(0, 3);
  if (kind === "aftale") return [
    ctx.hoej ? ["Skriv mit ændringsforslag", "Skriv en kort, venlig mail til modparten med mine ændringsforslag til de alvorlige punkter i aftalen."] : null,
    ["Hvad mangler der i aftalen?", "Hvad mangler der i aftalen, set fra min side? Giv mig de 3 vigtigste tilføjelser med forslag til ordlyd."],
    ["Er det her normalt i branchen?", "Hvilke af vilkårene er normale i den slags aftaler, og hvilke er usædvanlige?"],
  ].filter(Boolean).slice(0, 3);
  if (kind === "lov") return [
    ["Gælder det i min situation?", "Gælder det i min situation? Spørg mig om det, du skal vide, og vurder så min sag."],
    ["Skriv et brev ud fra reglerne", "Skriv et brev til modparten, hvor jeg henviser til de regler, du lige fandt."],
  ];
  return [];
}

/** Den sag i Mine sager, et brev eller spørgsmål handler om: bedste ordmatch, ellers den nyeste fra de sidste 60 dage. */
export function relevantCase(cases = [], text = "", now = Date.now()) {
  const open = cases.filter((c) => c && c.status !== "lukket");
  if (!open.length) return null;
  const ord = (s) => new Set(String(s || "").toLowerCase().match(/[\p{L}\d]{4,}/gu) || []);
  const q = ord(text);
  let best = null, bestN = 0;
  for (const c of open) { const w = ord(`${c.title} ${c.omraade} ${c.situation}`); let n = 0; for (const x of q) if (w.has(x)) n++; if (n > bestN) { best = c; bestN = n; } }
  if (bestN >= 2) return best;
  const nyeste = [...open].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))[0];
  return now - (nyeste.updatedAt || nyeste.createdAt || 0) < 60 * 864e5 && (bestN >= 1 || /\bsag(en)?\b|klagen|brevet|indsigelsen|anken/i.test(text)) ? nyeste : null;
}

/** Bestemt form af brevtyperne ("Skriv klagen"). */
export const LETTER_DEF = { klage: "klagen", indsigelse: "indsigelsen", anke: "anken", juridisk_brev: "brevet til modparten", gdpr_indsigt: "GDPR-indsigten" };

/** Knapper til næste skridt (virker efter genindlæsning – delegeret klik på data-mk). */
export function asksHtml(list = []) {
  return list.length ? `<div class="tjek-next">${list.map(([label, ask]) => `<button type="button" class="chip" data-mk="ask:${esc(ask)}">${esc(label)}</button>`).join("")}</div>` : "";
}

/** Tillidsscoren som bjælke med grunde. */
export function trustHtml(t) {
  if (!t || t.niveau === "ukendt") return "";
  const tone = t.score >= 75 ? "ok" : t.score >= 55 ? "mid" : "bad";
  return `<div class="tjek-score ${tone}"><div class="tjek-bar"><span style="width:${t.score}%"></span></div><b>Tillid ${t.score}/100 · ${esc(t.niveau)}</b>
    <ul>${t.grunde.map((g) => `<li class="${g.effekt > 0 ? "plus" : g.effekt < 0 ? "minus" : ""}">${g.effekt > 0 ? "＋" : g.effekt < 0 ? "−" : "·"} ${esc(g.tekst)}</li>`).join("")}</ul>
    <small class="muted">Beregnet ud fra CVR og søgeresultater – ikke en kreditvurdering.</small></div>`;
}

/** Signalerne Jarvis selv fandt i en besked som HTML. */
export function signalsHtml(sig) {
  if (!sig || (!sig.flags.length && !sig.domains.length)) return "";
  return `<details class="tjek-sig" ${sig.flags.length ? "open" : ""}><summary>Det så jeg selv i beskeden</summary>
    ${sig.flags.length ? `<ul>${sig.flags.map((x) => `<li>⚠️ ${esc(x.tekst)}</li>`).join("")}</ul>` : ""}
    ${sig.domains.length ? `<p class="muted">Domæner: ${sig.domains.map(esc).join(", ")}${sig.phones.length ? ` · Numre: ${sig.phones.map(esc).join(", ")}` : ""}</p>` : ""}</details>`;
}
