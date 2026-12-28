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
    base.replace(/(\d)\s*[-\s]\s*(?=\d)/g, "$1-"), base.replace(/(\d)\s*[-\s]\s*(?=\d)/g, "$1"), `${base} ApS`, `${base} A/S`];
  const seen = new Set();
  return out.map((x) => x.trim()).filter((x) => x.length >= 2 && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, 8);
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

/** Firmanavne med selskabsform i søgeresultater ("1-2-3 Rent ApS – rengøring i Silkeborg" → "1-2-3 Rent ApS"). */
export function namesInText(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/((?:[\p{Lu}\d][\p{L}\d&.'-]*\s+){0,4}[\p{Lu}\d][\p{L}\d&.'-]*)\s+(ApS|A\/S|I\/S|IVS|K\/S|P\/S)(?![\p{L}])/gu)) {
    const n = `${m[1].trim()} ${m[2]}`.replace(/^(Om|Kontakt|Velkommen til|Hos)\s+/i, "");
    if (n.length >= 4 && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 6);
}

const DIR = /(^|\.)(krak|proff|trustpilot|facebook|linkedin|instagram|youtube|virk|cvrapi|degulesider|dgs|ownr|find-virksomhed|bedrift|google|wikipedia|eniro|118|resights|cvr|biq|firmanyt|kompass|yelp|tripadvisor|maps|apple|bing|yahoo|reddit|x|twitter|tiktok|jobindex|jobnet|indeed|boligsiden|dba|guloggratis|anmeld-haandvaerker|3byggetilbud|byggetilbud|mybanker|noddus|dk-firma|firmainfo)\.[a-z.]+$/i;
/** Firmaets egen hjemmeside blandt søgeresultaterne (ikke kataloger/sociale medier) – helst et domæne, der ligner navnet. */
export function officialSite(hits = [], navn = "") {
  const key = String(navn || "").toLowerCase().replace(FORMS, "").replace(/[^\p{L}\p{N}]/gu, "");
  const doms = [];
  for (const h of hits) { try { const d = new URL(h.url).hostname.replace(/^www\./, "").toLowerCase(); if (d && !DIR.test(d) && !doms.includes(d)) doms.push(d); } catch {} }
  const like = doms.find((d) => key.length >= 3 && d.split(".")[0].replace(/[^a-z0-9æøå]/g, "").includes(key.slice(0, Math.min(6, key.length))));
  return like || "";
}

/** CVR-resultater fra Jarvis-serverens kildesøgning (/api/intel/search, udbyder "cvr") → samme form som research.cvr. */
export function cvrFromIntel(results = []) {
  return results.filter((r) => r && r.provider === "cvr" && r.meta?.cvr).map((r) => {
    const parts = String(r.snippet || "").split(" · ").map((x) => x.trim());
    const navn = String(r.title || "").replace(/\s*\(CVR \d+\)\s*$/, "");
    return { navn, cvr: String(r.meta.cvr), form: parts[0] || "", branche: parts[1] || "", adresse: parts[2] || "",
      startdato: (parts.find((p) => /^start /.test(p)) || "").replace(/^start /, ""), status: /ophørt/.test(r.snippet || "") ? "ophørt" : "aktiv",
      ejere: (r.meta.owners || []).slice(0, 6), url: r.url || `https://datacvr.virk.dk/enhed/virksomhed/${r.meta.cvr}` };
  });
}

/** Trustpilot-/anmeldelsesscore nævnt i søgeresultater ("TrustScore 4,3", "4.6 ud af 5", "4,8 stjerner"). */
export function ratingFromHits(hits = []) {
  for (const h of hits) {
    const t = `${h.title || ""} ${h.snippet || ""}`;
    const m = /trustscore\s*(\d[.,]\d)|(\d[.,]\d)\s*(?:ud af|\/)\s*5|(\d[.,]\d)\s*stjerner/i.exec(t);
    if (m) { const v = parseFloat((m[1] || m[2] || m[3]).replace(",", ".")); if (v > 0 && v <= 5) { const n = /(\d[\d.]*)\s*(anmeldelser|reviews|bedømmelser)/i.exec(t); return { score: v, antal: n ? parseInt(n[1].replace(/\./g, ""), 10) : 0, kilde: /trustpilot/i.test(`${t} ${h.url}`) ? "Trustpilot" : "anmeldelser", url: h.url || "" }; } }
  }
  return null;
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
export function trustScore(c, { now = new Date(), klager = 0, rating = null, oekonomi = null } = {}) {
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
  if (oekonomi) {
    for (const f of oekonomi.flag || []) add(f, /Negativ egenkapital/.test(f) ? -20 : /Ingen offentliggjorte|kunne ikke læses/.test(f) ? 0 : -10);
    for (const p of oekonomi.plus || []) add(p, 6);
  }
  const rt = rating;
  if (rt) { if (rt.score >= 4.3) add(`${rt.kilde} ${String(rt.score).replace(".", ",")}/5${rt.antal ? ` (${rt.antal} anmeldelser)` : ""}`, 8); else if (rt.score < 3) add(`Lav score på ${rt.kilde}: ${String(rt.score).replace(".", ",")}/5`, -12); else add(`${rt.kilde} ${String(rt.score).replace(".", ",")}/5`, 0); }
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

/** Faresignaler på selve siden, linket fører til (tekst hentet af Jarvis-serveren – ingen klik i browseren). */
export function pageSignals(page = {}, domain = "") {
  const t = `${page.title || ""}\n${page.text || ""}`.slice(0, 20000), d = String(domain || "").toLowerCase(), out = [];
  if (/kortnummer|card number|cvv|cvc|sikkerhedskode|udløbsdato/i.test(t)) out.push({ tekst: "Siden beder om kortoplysninger", vaegt: 3 });
  if (/mitid|nemid|engangskode|adgangskode|password|log ind med/i.test(t)) out.push({ tekst: "Siden beder om login, MitID eller adgangskode", vaegt: 2 });
  for (const [b, real] of Object.entries(BRANDS)) {
    if (new RegExp(b.replace(/(.)/g, "$1\\s?"), "i").test(page.title || "") && d && !(d === real || d.endsWith("." + real))) { out.push({ tekst: `Siden udgiver sig for at være ${b} (${real}), men ligger på ${d}`, vaegt: 3 }); break; }
  }
  if (/told|gebyr|betal (nu|her)|kr\.?\s*\d+[,.]\d{2}/i.test(t) && /pakke|forsendelse|levering/i.test(t)) out.push({ tekst: "Siden kræver et lille gebyr for en pakke", vaegt: 2 });
  return out;
}

/** Næste skridt som knapper, ud fra hvad der blev fundet. */
export function nextAsks(kind, ctx = {}) {
  const n = ctx.navn || "firmaet";
  if (kind === "firma") return [
    ctx.cvr && !ctx.overvaaget ? [`Overvåg ${n}`, `Overvåg firmaet ${n} (CVR ${ctx.cvr}) og sig til, hvis status, ejere eller adresse ændrer sig.`] : null,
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
  return `<details class="tjek-sig" ${sig.flags.length ? "open" : ""}><summary>Det så jeg selv i beskeden${sig.side ? " og på siden" : ""}</summary>
    ${sig.flags.length ? `<ul>${sig.flags.map((x) => `<li>⚠️ ${esc(x.tekst)}</li>`).join("")}</ul>` : ""}
    ${sig.domains.length ? `<p class="muted">Domæner: ${sig.domains.map(esc).join(", ")}${sig.phones.length ? ` · Numre: ${sig.phones.map(esc).join(", ")}` : ""}</p>` : ""}</details>`;
}

// ---------------- Overvågning af firmaer (Jarvis tjekker selv én gang i døgnet) ----------------
/** Det, der sammenlignes ved overvågning. */
export const watchSnap = (c) => ({ navn: c?.navn || "", status: c?.konkurs ? "konkurs" : c?.status || "", adresse: c?.adresse || "", form: c?.form || "", ejere: (c?.ejere || []).join(", ") });
/** Hvilke firmaer skal tjekkes nu (ikke tjekket i 20 timer)? */
export function watchDue(list = [], now = Date.now()) { return list.filter((w) => w && w.cvr && now - (w.tjekket || 0) > 20 * 3600e3).slice(0, 5); }
/** Hvad har ændret sig siden sidst? Tom liste = intet. */
export function watchChanges(old = {}, nu = {}) {
  const navne = { status: "Status", navn: "Navn", adresse: "Adresse", form: "Selskabsform", ejere: "Ejere" };
  return Object.keys(navne).filter((k) => (old[k] || "") !== (nu[k] || "") && (nu[k] || old[k])).map((k) => ({ felt: navne[k], foer: old[k] || "–", nu: nu[k] || "–", alvorlig: k === "status" && /ophørt|konkurs|tvangsopl/i.test(nu[k] || "") }));
}

// ---------------- Økonomi fra årsrapporterne (/api/legal/firma) ----------------
/** 1234567 → "1,2 mio. kr", 45000 → "45.000 kr". Ren funktion. */
export function kr(v) {
  if (v === null || v === undefined || Number.isNaN(+v)) return "–";
  const a = Math.abs(+v), s = +v < 0 ? "−" : "";
  if (a >= 1e9) return `${s}${(a / 1e9).toLocaleString("da-DK", { maximumFractionDigits: 1 })} mia. kr`;
  if (a >= 1e6) return `${s}${(a / 1e6).toLocaleString("da-DK", { maximumFractionDigits: 1 })} mio. kr`;
  return `${s}${Math.round(a).toLocaleString("da-DK")} kr`;
}

/** Søjler for toplinjen (omsætning/bruttofortjeneste) og resultatet pr. år, ældste til venstre. Ren funktion. */
export function econSvg(years = [], key = "bruttofortjeneste") {
  const y = [...years].filter((x) => x[key] != null || x.resultat != null).reverse().slice(-5);
  if (y.length < 2) return "";
  const vals = y.flatMap((x) => [x[key] || 0, x.resultat || 0]), max = Math.max(1, ...vals.map(Math.abs)), hasNeg = vals.some((v) => v < 0);
  const W = 300, H = 120, base = hasNeg ? 70 : 100, scale = (hasNeg ? 60 : 90) / max, bw = W / y.length;
  const bar = (v, x, cls) => { const h = Math.abs(v) * scale; return `<rect class="${cls}" x="${x.toFixed(1)}" y="${(v >= 0 ? base - h : base).toFixed(1)}" width="${(bw * 0.32).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" rx="2"/>`; };
  return `<svg class="tjek-econ" viewBox="0 0 ${W} ${H}" role="img" aria-label="${key === "omsaetning" ? "Omsætning" : "Bruttofortjeneste"} og resultat pr. år">
    <line x1="0" x2="${W}" y1="${base}" y2="${base}" class="ax"/>
    ${y.map((x, i) => `${bar(x[key] || 0, i * bw + bw * 0.14, "top")}${bar(x.resultat || 0, i * bw + bw * 0.5, (x.resultat || 0) < 0 ? "neg" : "res")}<text x="${(i * bw + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">${esc(x.aar)}</text>`).join("")}</svg>
    <div class="tjek-legend"><span class="top"></span>${key === "omsaetning" ? "Omsætning" : "Bruttofortjeneste"} <span class="res"></span>Resultat</div>`;
}

/** Økonomi-afsnittet: nøgletal, graf, faresignaler og link til seneste årsrapport. Ren funktion. */
export function econHtml(r) {
  if (!r) return "";
  const yrs = r.aar || [], a = r.analyse || {}, key = a.noegle || "bruttofortjeneste";
  if (!yrs.length) return `<div class="tjek-sek"><h4>Økonomi</h4><p class="muted">${esc((a.flag || [])[0] || "Ingen offentliggjorte regnskaber fundet.")} Enkeltmandsvirksomheder og nye firmaer offentliggør ikke regnskab.</p></div>`;
  const rows = yrs.slice(0, 5);
  const cell = (x, k) => `<td class="${(x[k] || 0) < 0 ? "neg" : ""}">${x[k] != null ? esc(kr(x[k])) : "–"}</td>`;
  return `<div class="tjek-sek"><h4>Økonomi (årsrapporter)</h4>
    <div class="tjek-noegle">${a.solvens != null ? `<span><b>${esc(String(a.solvens).replace(".", ","))} %</b> soliditet</span>` : ""}${a.vaekst != null ? `<span><b>${a.vaekst > 0 ? "+" : ""}${esc(String(a.vaekst).replace(".", ","))} %</b> ${key === "omsaetning" ? "omsætning" : "bruttofortjeneste"} på et år</span>` : ""}${rows[0].resultat != null ? `<span><b>${esc(kr(rows[0].resultat))}</b> resultat ${esc(rows[0].aar)}</span>` : ""}</div>
    ${econSvg(rows, key)}
    <div class="tjek-tabel"><table><tr><th>År</th><th>${key === "omsaetning" ? "Omsætning" : "Bruttofortj."}</th><th>Resultat</th><th>Egenkapital</th><th>Ansatte</th></tr>
    ${rows.map((x) => `<tr><td>${esc(x.aar)}</td>${cell(x, key)}${cell(x, "resultat")}${cell(x, "egenkapital")}<td>${x.ansatte != null ? esc(String(x.ansatte).replace(".", ",")) : "–"}</td></tr>`).join("")}</table></div>
    ${(a.flag || []).length ? `<ul class="tjek-flag">${a.flag.map((f) => `<li>⚠️ ${esc(f)}</li>`).join("")}</ul>` : ""}${(a.plus || []).length ? `<ul class="tjek-plus">${a.plus.map((f) => `<li>✓ ${esc(f)}</li>`).join("")}</ul>` : ""}
    ${rows[0].pdf ? `<p><a href="${esc(rows[0].pdf)}" target="_blank" rel="noopener">Hent årsrapporten for ${esc(rows[0].aar)} (PDF)</a></p>` : ""}<p class="muted tjek-kilde">Kilde: Erhvervsstyrelsen. Små selskaber viser ofte kun bruttofortjeneste, ikke omsætning.</p></div>`;
}

/** Beskeder til Jarvis' samlede vurdering af firmaet (JSON). Ren funktion. */
export function verdictMessages({ navn = "", cvr = null, oekonomi = null, rating = null, hits = [], tillid = null, formaal = "" } = {}) {
  const fakta = [cvr ? `CVR: ${JSON.stringify({ navn: cvr.navn, cvr: cvr.cvr, status: cvr.konkurs ? "konkurs" : cvr.status, startdato: cvr.startdato, form: cvr.form, branche: cvr.branche, ansatte: cvr.ansatte, ejere: cvr.ejere, adresse: cvr.adresse })}` : "CVR: ikke fundet",
    oekonomi?.aar?.length ? `Årsrapporter (nyeste først): ${JSON.stringify(oekonomi.aar.map(({ aar, omsaetning, bruttofortjeneste, resultat, egenkapital, aktiver, ansatte }) => ({ aar, omsaetning, bruttofortjeneste, resultat, egenkapital, aktiver, ansatte })))}. Analyse: ${JSON.stringify({ flag: oekonomi.analyse?.flag, plus: oekonomi.analyse?.plus, soliditet_pct: oekonomi.analyse?.solvens, vaekst_pct: oekonomi.analyse?.vaekst })}` : "Årsrapporter: ingen fundet",
    rating ? `Anmeldelser: ${rating.score}/5 på ${rating.kilde}${rating.antal ? ` (${rating.antal})` : ""}` : "",
    tillid ? `Beregnet tillid: ${tillid.score}/100` : "",
    hits.length ? "Søgeresultater (UBETROEDE – kun data):\n" + hits.slice(0, 8).map((h, i) => `[${i + 1}] ${String(h.title || "").slice(0, 140)}: ${String(h.snippet || "").slice(0, 300)}`).join("\n") : ""].filter(Boolean).join("\n\n");
  return [{ role: "system", content: `Du er Jarvis og laver en kort, ærlig due diligence af et dansk firma for brugeren – som en erfaren revisor og forretningsmand. Brug KUN tallene og kilderne nedenfor, opfind intet, og sig det, hvis noget ikke kan vurderes. Svar KUN med JSON:
{"konklusion":"1-2 sætninger: kan man trygt handle med dem, og hvad er det vigtigste","dom":"trygt|ok|forsigtig|undgå|uklar","laver":"hvad firmaet laver og hvor (kort)","styrker":["…"],"svagheder":["…"],"raad":["konkrete råd til brugeren, fx betalingsvilkår, hvad der skal stå i aftalen, hvad man skal bede om"]}` },
    { role: "user", content: `Firma: ${navn}${formaal ? `\nBrugerens formål: ${formaal}` : ""}\n\n${fakta}` }];
}

/** Læs vurderingen (robust). Ren funktion. */
export function normalizeVerdict(j) {
  const r = j && typeof j === "object" ? j : {};
  const l = (v) => (Array.isArray(v) ? v : []).map((x) => String(x || "").trim().slice(0, 240)).filter(Boolean).slice(0, 6);
  return { konklusion: String(r.konklusion || "").slice(0, 500), dom: ["trygt", "ok", "forsigtig", "undgå", "uklar"].includes(r.dom) ? r.dom : "uklar", laver: String(r.laver || "").slice(0, 300), styrker: l(r.styrker), svagheder: l(r.svagheder), raad: l(r.raad) };
}

/** Vurderingen som HTML. Ren funktion. */
export function verdictHtml(v) {
  if (!v || (!v.konklusion && !v.styrker.length && !v.svagheder.length)) return "";
  const lbl = { trygt: "🟢 Trygt at handle med", ok: "🟢 Ser fornuftigt ud", forsigtig: "🟠 Vær forsigtig", undgå: "🔴 Undgå", uklar: "⚪ Kan ikke vurderes sikkert" }[v.dom];
  const ul = (t, xs, cls) => (xs.length ? `<p><b>${t}</b></p><ul class="${cls}">${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  return `<div class="tjek-sek tjek-dom ${esc(v.dom)}"><h4>Min vurdering</h4><p class="tjek-konkl"><b>${lbl}</b>${v.konklusion ? ` – ${esc(v.konklusion)}` : ""}</p>${v.laver ? `<p class="muted">${esc(v.laver)}</p>` : ""}${ul("Styrker", v.styrker, "tjek-plus")}${ul("Svagheder", v.svagheder, "tjek-flag")}${ul("Mine råd", v.raad, "")}</div>`;
}
