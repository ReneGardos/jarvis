// Byggesag: én sag fra idé til ibrugtagning – faser, krav, frister, tidsplan og budget. Kun rene funktioner (testes i node).
// Sagerne ligger i state.byggesager og synkroniseres. Krav fra tegningen kommer fra ansoegning.js og regnes, hver gang sagen åbnes.
// Kilder til reglerne: BR18 § 5 (50 m² sekundært byggeri uden tilladelse), byggeloven § 16 (tilladelsen bortfalder efter 1 år),
// KL's servicemål (40 dage for enfamiliehuse og simple konstruktioner).
import { num } from "./estates.js";

export const ARBEJDER = {
  tilbyg: "Tilbygning", nybyg: "Nyt hus", smaabyg: "Carport, garage eller skur", ombyg: "Ombygning indvendigt",
  tag: "Nyt tag eller tagetage", anvendelse: "Ændret anvendelse", nedriv: "Nedrivning",
};
export const FASER = [["grundlag", "Grundlag"], ["tegning", "Tegninger"], ["ansoeg", "Ansøgning"], ["kommune", "Hos kommunen"], ["byg", "Byggeri"], ["faerdig", "Færdig"]];
export const SERVICEMAAL = 40;      // kalenderdage: enfamiliehuse og simple konstruktioner
export const SMAA_M2 = 50;          // BR18 § 5: sekundært byggeri i alt på grunden
export const BYGPRIS = { tilbyg: 25000 };    // kr/m² inkl. moms, vejledende – samme pris som i købscasen. Andre arbejder: skriv selv prisen
const BUFFER = 0.15;
const DAG = 86400000;
export const iDag = (d = new Date()) => { const z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
export const plusDage = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * DAG).toISOString().slice(0, 10);
export const dageTil = (iso, fra = iDag()) => Math.round((Date.parse(iso + "T12:00:00Z") - Date.parse(fra + "T12:00:00Z")) / DAG);
const erDato = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const rid = () => Math.random().toString(36).slice(2, 10);
const DATOER = ["indsendt", "tilladelse", "paabegyndt", "faerdigmeldt", "ibrug"];

/** Ryd en sag op og giv den alle felter. Ren funktion. */
export function normSag(s = {}, nu = Date.now()) {
  const liste = (k) => (Array.isArray(s[k]) ? s[k] : []).filter(Boolean).map((x) => ({ id: x.id || rid(), ...x }));
  const arbejde = ARBEJDER[s.arbejde] ? s.arbejde : "tilbyg";
  const datoer = Object.fromEntries(DATOER.map((k) => [k, erDato(s.datoer?.[k]) ? s.datoer[k] : ""]));
  return { id: s.id || "bs_" + rid(), adresse: String(s.adresse || "").slice(0, 120), navn: String(s.navn || "").slice(0, 80) || `${ARBEJDER[arbejde]}`, arbejde,
    m2: num(s.m2), sekundaer_m2: s.sekundaer_m2 == null || s.sekundaer_m2 === "" ? null : num(s.sekundaer_m2), baerende: !!s.baerende, beskrivelse: String(s.beskrivelse || "").slice(0, 2000), journalnr: String(s.journalnr || "").slice(0, 60),
    krav: s.krav && typeof s.krav === "object" ? s.krav : {}, datoer, byg_uger: num(s.byg_uger) || null, budget: liste("budget"), folk: liste("folk"), tilbud: liste("tilbud"), log: liste("log").slice(-200),
    snap: s.snap || null, afsluttet: !!s.afsluttet, created: s.created || nu, updatedAt: s.updatedAt || nu };
}

/** Kræver arbejdet byggetilladelse? → { svar: "ja"|"nej"|"tjek", hvorfor }. Vejledende: kommunen afgør det. Ren funktion. */
export function kraeverTilladelse(sag) {
  const s = normSag(sag);
  if (s.arbejde === "smaabyg") {
    const i_alt = (s.sekundaer_m2 || 0) + s.m2;
    if (i_alt > SMAA_M2) return { svar: "ja", hvorfor: `Carporte, garager og skure på grunden bliver i alt ${Math.round(i_alt)} m². Over ${SMAA_M2} m² kræver tilladelse.` };
    if (s.sekundaer_m2 == null) return { svar: "tjek", hvorfor: `Op til ${SMAA_M2} m² i alt er uden tilladelse. Skriv, hvor mange m² carport, garage og skur der står på grunden i forvejen.` };
    return { svar: "nej", hvorfor: `I alt ${Math.round(i_alt)} m² carport, garage og skur. Op til ${SMAA_M2} m² er normalt uden tilladelse, hvis bygningen ikke er bygget sammen med huset. Lokalplan, højde og afstand til skel gælder stadig.` };
  }
  if (s.arbejde === "ombyg") return s.baerende ? { svar: "tjek", hvorfor: "Du ændrer i bærende dele. Spørg kommunen, før du går i gang, og få en ingeniør til at regne på det." } : { svar: "nej", hvorfor: "Almindelig ombygning i et enfamiliehus er normalt uden tilladelse, når anvendelse, brandforhold og bærende dele ikke ændres væsentligt." };
  if (s.arbejde === "tag") return { svar: "tjek", hvorfor: "Udskiftning af taget er ofte uden tilladelse. Ændrer du højde, hældning eller indretter tagetagen, skal du søge." };
  return { svar: "ja", hvorfor: { tilbyg: "Tilbygninger, udestuer og kviste kræver byggetilladelse.", nybyg: "Et nyt hus kræver byggetilladelse.", anvendelse: "Ændret anvendelse kræver byggetilladelse.", nedriv: "Nedrivning af byggeri, der er opført med tilladelse, skal søges hos kommunen." }[s.arbejde] };
}

// Krav pr. fase. auto(c) → "ok" | "warn" | "bad" | null (null = brugeren krydser selv af). kun(s, t) = gælder kravet for sagen?
const KRAV = [
  ["grundlag", "mappe", "Hent ejendommens data", "Matrikel, BBR, lokalplan, byggeret og luftfoto.", { auto: (c) => (c.dossier ? "ok" : "warn"), handling: "hent" }],
  ["grundlag", "tilladelse", "Afklar, om det kræver tilladelse", "", { auto: (c) => (c.tilladelse.svar === "tjek" ? "warn" : "ok"), tekst: (c) => c.tilladelse.hvorfor, handling: "stam" }],
  ["grundlag", "lokalplan", "Læs lokalplanen", "Se efter krav til placering, tag, facader, farver og hegn.", { link: (c) => c.dossier?.plan?.lokalplan?.link || "https://kort.plandata.dk", linkTekst: "Åbn plandata" }],
  ["grundlag", "servitutter", "Tjek tinglyste servitutter", "En gammel deklaration kan forbyde det, lokalplanen tillader.", { link: () => "https://www.tinglysning.dk", linkTekst: "Åbn tinglysning.dk" }],
  ["tegning", "model", "Tegn projektet", "Jarvis tegner huset ud fra adressen, og du retter det til.", { auto: (c) => (c.tjek.length ? "ok" : "bad"), handling: "tegning" }],
  ["ansoeg", "saet", "Hent ansøgningssættet", "Alle tegninger og oplysninger samlet i én PDF.", { handling: "ansoeg" }],
  ["ansoeg", "indsendt", "Send ansøgningen i Byg og Miljø", "Du logger selv ind med MitID. Jarvis sender ikke for dig.", { dato: "indsendt", link: () => "https://www.bygogmiljoe.dk", linkTekst: "Åbn Byg og Miljø" }],
  ["kommune", "mangler", "Svar på kommunens spørgsmål", "Beder kommunen om mere, står sagen stille, til du har svaret.", {}],
  ["kommune", "svar", "Modtag byggetilladelsen", "Skriv datoen på tilladelsen. Den gælder i ét år.", { dato: "tilladelse" }],
  ["byg", "vilkaar", "Læs vilkårene i tilladelsen", "Der kan være krav, som skal være opfyldt, før du begynder.", { kun: (s, t) => t.svar !== "nej" }],
  ["byg", "forsikring", "Giv forsikringen besked", "Spørg, om huset og byggeriet er dækket, mens der bygges.", {}],
  ["byg", "affald", "Anmeld byggeaffald", "Sorteres og anmeldes til kommunen. Ældre huse skal tjekkes for asbest og PCB.", {}],
  ["byg", "start", "Meld, at byggeriet er begyndt", "Skal ske, inden der er gået et år fra tilladelsen.", { dato: "paabegyndt", tekstUden: "Skriv datoen, hvor arbejdet gik i gang." }],
  ["byg", "fag", "Aftal autoriserede fagfolk", "El, vand, gas og kloak skal laves af autoriserede firmaer.", {}],
  ["faerdig", "dok", "Saml dokumentationen", "Statik, energiramme, brand og kloakmesterens færdigmelding.", { kun: (s, t) => t.svar !== "nej" }],
  ["faerdig", "meld", "Færdigmeld til kommunen", "Sendes i Byg og Miljø med dokumentationen.", { dato: "faerdigmeldt", kun: (s, t) => t.svar !== "nej", link: () => "https://www.bygogmiljoe.dk", linkTekst: "Åbn Byg og Miljø" }],
  ["faerdig", "ibrug", "Få ibrugtagningstilladelse", "Byggeri med tilladelse må ikke tages i brug før.", { dato: "ibrug", kun: (s, t) => t.svar !== "nej" }],
  ["faerdig", "bbr", "Tjek, at BBR er opdateret", "Forkert BBR kan give forkert skat og problemer ved salg.", { link: () => "https://bbr.dk", linkTekst: "Åbn bbr.dk" }],
];
const FRA_TEGNING = { Oplysninger: "ansoeg", Tegninger: "tegning", Byggeret: "tegning", Teknik: "ansoeg" };

/** Alle krav til sagen med status. ctx = { dossier, tjek: ansoegningsTjek(...) }. Et kryds, brugeren selv har sat, vinder over "warn", men ikke over en fejl i tegningen. */
export function kravFor(sag, ctx = {}) {
  const s = normSag(sag), t = kraeverTilladelse(s), tjek = ctx.tjek || s.snap?.tjek || [], c = { ...ctx, tjek, tilladelse: t };
  const ud = [];
  for (const [fase, id, titel, tekst, o] of KRAV) {
    if (o.kun && !o.kun(s, t)) continue;
    if (t.svar === "nej" && (fase === "ansoeg" || fase === "kommune")) continue;
    const mit = s.krav[id], dato = o.dato ? s.datoer[o.dato] : "", a = o.auto?.(c) ?? null;
    ud.push({ id, fase, titel, tekst: o.tekst?.(c) || (t.svar === "nej" && o.tekstUden) || tekst, status: o.dato ? (dato ? "ok" : "aaben") : a === "ok" || mit?.ok ? "ok" : a === "bad" ? "bad" : "aaben", auto: a != null, dato: o.dato || null, datoVaerdi: dato, handling: o.handling || null, link: o.link?.(c) || null, linkTekst: o.linkTekst || "", note: mit?.note || "" });
  }
  // Tegningens egen kontrol: bebyggelsesprocent, højde, skel, tegninger, oplysninger …
  for (const q of tjek) {
    const fase = FRA_TEGNING[q.gruppe] || "tegning"; if (t.svar === "nej" && fase === "ansoeg") continue;
    if (q.level === "info") continue;
    ud.push({ id: `t:${q.id}`, fase, titel: q.title, tekst: q.text, status: q.level === "ok" || (q.level === "warn" && s.krav[`t:${q.id}`]?.ok) ? "ok" : q.level === "bad" ? "bad" : "aaben", auto: true, fraTegning: true, handling: "tegning", dato: null, link: null, note: "" });
  }
  const nr = Object.fromEntries(FASER.map(([k], i) => [k, i]));
  return ud.map((x, i) => [x, i]).sort((a, b) => nr[a[0].fase] - nr[b[0].fase] || a[1] - b[1]).map(([x]) => x);
}

/** Hvor er sagen? → { fase, faser: [{ id, navn, ok, ialt, bad, status }], pct, naeste }. Datoerne styrer: er ansøgningen sendt, er sagen hos kommunen. */
export function sagStatus(sag, ctx = {}) {
  const s = normSag(sag), krav = kravFor(s, ctx), t = kraeverTilladelse(s), d = s.datoer;
  const brugte = FASER.filter(([k]) => t.svar !== "nej" || (k !== "ansoeg" && k !== "kommune"));
  let mindst = 0;
  const trin = (k) => Math.max(0, brugte.findIndex(([x]) => x === k));
  if (d.indsendt) mindst = trin("kommune"); if (d.tilladelse || d.paabegyndt) mindst = trin("byg"); if (d.faerdigmeldt || d.ibrug) mindst = trin("faerdig");
  const faser = brugte.map(([id, navn]) => { const L = krav.filter((x) => x.fase === id), ok = L.filter((x) => x.status === "ok").length; return { id, navn, ok, ialt: L.length, bad: L.filter((x) => x.status === "bad").length }; });
  let nu = faser.findIndex((f, i) => i >= mindst && f.ok < f.ialt); if (nu < 0) nu = faser.length - 1;
  const faerdig = s.afsluttet || faser.every((f) => f.ok === f.ialt);
  faser.forEach((f, i) => { f.status = faerdig || (f.ok === f.ialt && f.ialt) || i < nu ? "ok" : i === nu ? "nu" : "vent"; });
  const i_fase = krav.filter((x) => x.fase === faser[nu].id && x.status !== "ok"), naeste = faerdig ? null : i_fase.find((x) => x.status === "bad") || i_fase[0] || null;
  const ok = krav.filter((x) => x.status === "ok").length;
  return { fase: faser[nu].id, faseNavn: faerdig ? "Færdig" : faser[nu].navn, faser, krav, pct: faerdig ? 100 : krav.length ? Math.round((ok / krav.length) * 100) : 0, naeste, faerdig, tilladelse: t, sprunget: krav.filter((x) => x.status !== "ok" && faser.findIndex((f) => f.id === x.fase) < nu) };
}

const UGER = { tilbyg: (m) => 8 + m / 5, nybyg: (m) => 26 + m / 20, smaabyg: (m) => 1 + m / 15, ombyg: () => 6, tag: () => 4, anvendelse: () => 6, nedriv: () => 2 };
/** Tidsplan: rigtige datoer, hvor de findes, ellers et skøn. → { trin: [{ id, navn, fra, til, faktisk }], slut, frister }. Ren funktion. */
export function tidsplan(sag, ctx = {}, today = iDag()) {
  const s = normSag(sag), st = sagStatus(s, ctx), d = s.datoer, uden = st.tilladelse.svar === "nej";
  const uger = s.byg_uger || Math.max(1, Math.round(UGER[s.arbejde](s.m2)));
  const trin = [], foerst = DATOER.map((k) => d[k]).filter(Boolean).sort()[0], oprettet = iDag(new Date(s.created));
  const start = foerst && plusDage(foerst, -28) < oprettet ? plusDage(foerst, -28) : oprettet;      // sagen kan være oprettet her, længe efter den gik i gang
  const add = (id, fra, til, faktisk) => { trin.push({ id, navn: FASER.find((f) => f[0] === id)[1], fra, til: til < fra ? fra : til, faktisk }); return trin.at(-1).til; };
  const senest = (a) => (a > today ? a : today);
  const foer = d.indsendt || d.paabegyndt || d.tilladelse, ok = (id) => st.faser.find((f) => f.id === id)?.status === "ok";
  let t = add("grundlag", start, foer ? (plusDage(start, 7) < foer ? plusDage(start, 7) : foer) : ok("grundlag") ? plusDage(start, 1) : senest(plusDage(start, 7)), !!foer || ok("grundlag"));
  t = add("tegning", t, foer ? foer : ok("tegning") ? senest(t) : senest(plusDage(t, 14)), !!foer || ok("tegning"));
  if (!uden) {
    t = add("ansoeg", t, d.indsendt || senest(plusDage(t, 7)), !!d.indsendt);
    t = add("kommune", t, d.tilladelse || d.paabegyndt || senest(plusDage(t, SERVICEMAAL)), !!d.tilladelse);
  }
  const bygFra = d.paabegyndt || senest(plusDage(t, uden ? 0 : 7));
  t = add("byg", bygFra, d.faerdigmeldt || senest(plusDage(bygFra, uger * 7)), !!d.faerdigmeldt);
  t = add("faerdig", t, d.ibrug || senest(plusDage(t, uden ? 3 : 21)), !!d.ibrug);
  const frister = [], F = (dato, tekst, slags) => frister.push({ dato, tekst, slags, dage: dageTil(dato, today) });
  if (!st.faerdig) {
    if (d.indsendt && !d.tilladelse) F(plusDage(d.indsendt, SERVICEMAAL), "Kommunens servicemål for svar", "info");
    if (d.tilladelse && !d.paabegyndt) F(plusDage(d.tilladelse, 365), "Byggetilladelsen bortfalder, hvis du ikke er begyndt", "vigtig");
    if (d.paabegyndt && !d.faerdigmeldt) F(plusDage(d.paabegyndt, uger * 7), "Byggeriet ventes færdigt", "info");
    if (d.faerdigmeldt && !d.ibrug && !uden) F(plusDage(d.faerdigmeldt, 21), "Spørg til ibrugtagningstilladelsen", "info");
  }
  return { trin, slut: t, uger, frister: frister.sort((a, b) => a.dato.localeCompare(b.dato)) };
}

/** Et første budget ud fra arbejdets art og størrelse. Kun byggeprisen er et tal; resten står tomt, til du kender det. */
export function startBudget(sag, { planTotal = 0 } = {}) {
  const s = normSag(sag), pris = BYGPRIS[s.arbejde], byg = planTotal > 0 ? Math.round(planTotal) : pris && s.m2 ? Math.round(pris * s.m2) : 0;
  const L = [{ tekst: planTotal > 0 ? "Byggeri (fra handlingsplanen)" : pris && s.m2 ? `Byggeri, ${Math.round(s.m2)} m² × ${pris.toLocaleString("da-DK")} kr` : "Byggeri", budget: byg, brugt: 0 },
    { tekst: "Tegninger, statik og rådgivning", budget: 0, brugt: 0 }, ...(kraeverTilladelse(s).svar === "nej" ? [] : [{ tekst: "Kommunens gebyr", budget: 0, brugt: 0 }])];
  if (byg && !(planTotal > 0)) L.push({ tekst: "Uforudsete udgifter (15 %)", budget: Math.round(byg * BUFFER), brugt: 0, buffer: true });
  return L.map((x) => ({ id: rid(), ...x }));
}
/** Budget mod virkelighed. ventet = det, sagen ender på, hvis resten koster som planlagt; overskridelser spiser først af det uforudsete. */
export function budgetStatus(sag) {
  const L = normSag(sag).budget.map((x) => ({ ...x, budget: num(x.budget), brugt: num(x.brugt) })), sum = (k, F = L) => F.reduce((a, x) => a + x[k], 0);
  const budget = sum("budget"), brugt = sum("brugt"), over = L.filter((x) => !x.buffer).reduce((a, x) => a + Math.max(0, x.brugt - x.budget), 0), buffer = L.filter((x) => x.buffer).reduce((a, x) => a + Math.max(0, x.budget - x.brugt), 0);
  const ventet = L.filter((x) => !x.buffer).reduce((a, x) => a + Math.max(x.budget, x.brugt), 0) + L.filter((x) => x.buffer).reduce((a, x) => a + x.brugt, 0) + Math.max(0, buffer - over);
  return { linjer: L, budget, brugt, rest: budget - brugt, over, ventet, afvigelse: ventet - budget, buffer_tilbage: Math.max(0, buffer - over), mangler: L.filter((x) => !x.budget && !x.brugt).map((x) => x.tekst) };
}
/** Hvad giver byggeriet? m2pris = områdets eller ejendommens kr/m². Kun arbejder, der giver flere boligkvadratmeter. */
export function vaerdiAf(sag, m2pris) {
  const s = normSag(sag), b = budgetStatus(s); if (!(s.arbejde === "tilbyg" || s.arbejde === "nybyg") || !s.m2 || !(m2pris > 0)) return null;
  const vaerdi = Math.round(s.m2 * m2pris); return { vaerdi, pris: b.ventet, forskel: vaerdi - b.ventet, m2pris: Math.round(m2pris) };
}

// ---------------- Tilbud fra håndværkere ----------------
/** Tilbud samlet pr. budgetpost, billigst først: [{ post, navn, tilbud, spar, mod_budget }]. */
export function tilbudStatus(sag) {
  const s = normSag(sag), G = new Map(); for (const t of s.tilbud) { const b = s.budget.find((x) => x.id === t.post), k = b ? b.id : "andet"; if (!G.has(k)) G.set(k, { post: b?.id || null, navn: b?.tekst || "Andet", budget: num(b?.budget), tilbud: [] }); G.get(k).tilbud.push({ ...t, pris: num(t.pris) }); }
  return [...G.values()].map((g) => { g.tilbud.sort((a, b) => a.pris - b.pris); const P = g.tilbud.map((x) => x.pris); return { ...g, spar: P.at(-1) - P[0], mod_budget: g.budget ? P[0] - g.budget : null }; });
}
/** Vælg et tilbud: prisen bliver budgettet på posten, og de andre på samme post slippes. */
export function vaelgTilbud(sag, id, nu = Date.now()) {
  const s = normSag(sag, nu), t = s.tilbud.find((x) => x.id === id); if (!t) return sag; const post = s.budget.find((x) => x.id === t.post);
  return logfoer({ ...s, tilbud: s.tilbud.map((x) => (x.post === t.post ? { ...x, valgt: x.id === id } : x)), budget: post ? s.budget.map((x) => (x.id === post.id ? { ...x, budget: num(t.pris) } : x)) : s.budget }, `Tilbud valgt: ${t.firma}, ${Math.round(num(t.pris)).toLocaleString("da-DK")} kr${post ? ` (${post.tekst})` : ""}`, nu);
}

// ---------------- Ændringer (returnerer altid en ny sag) ----------------
export function logfoer(sag, tekst, nu = Date.now()) { const s = normSag(sag, nu); return { ...s, log: [...s.log, { id: rid(), ts: nu, tekst: String(tekst).slice(0, 400) }].slice(-200), updatedAt: nu }; }
export function saetKrav(sag, id, ok, nu = Date.now()) {
  const s = normSag(sag, nu), titel = kravFor(s).find((x) => x.id === id)?.titel || id;
  return logfoer({ ...s, krav: { ...s.krav, [id]: { ...(s.krav[id] || {}), ok: !!ok, ts: nu } } }, `${ok ? "Klaret" : "Åbnet igen"}: ${titel}`, nu);
}
const DATO_TXT = { indsendt: "Ansøgningen er sendt", tilladelse: "Byggetilladelsen er modtaget", paabegyndt: "Byggeriet er begyndt", faerdigmeldt: "Færdigmeldt til kommunen", ibrug: "Taget i brug" };
export function saetDato(sag, felt, dato, nu = Date.now()) {
  if (!DATOER.includes(felt)) throw new Error("Ukendt dato"); if (dato && !erDato(dato)) throw new Error("Skriv datoen som ÅÅÅÅ-MM-DD");
  const s = normSag(sag, nu), i = DATOER.indexOf(felt);
  if (dato) for (const k of DATOER.slice(0, i)) if (s.datoer[k] && s.datoer[k] > dato) throw new Error(`${DATO_TXT[felt]} kan ikke være før "${DATO_TXT[k].toLowerCase()}" (${s.datoer[k].split("-").reverse().join("/")})`);
  return logfoer({ ...s, datoer: { ...s.datoer, [felt]: dato || "" } }, dato ? `${DATO_TXT[felt]} ${dato.split("-").reverse().join("/")}` : `Dato fjernet: ${DATO_TXT[felt]}`, nu);
}
/** Kort linje til chatten. */
export function sagTekst(sag, ctx = {}, today = iDag()) {
  const s = normSag(sag), st = sagStatus(s, ctx), b = budgetStatus(s), p = tidsplan(s, ctx, today), kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr";
  return [`${s.navn}, ${s.adresse || "uden adresse"}: ${st.faseNavn}, ${st.pct} % klaret.`, st.naeste && `Næste skridt: ${st.naeste.titel}. ${st.naeste.tekst}`, `Byggetilladelse: ${{ ja: "ja", nej: "normalt ikke", tjek: "skal afklares" }[st.tilladelse.svar]}. ${st.tilladelse.hvorfor}`,
    b.budget ? `Budget ${kr(b.budget)}, brugt ${kr(b.brugt)}, ventet ${kr(b.ventet)}.` : "", p.frister.length ? `Frister: ${p.frister.map((f) => `${f.tekst} ${f.dato.split("-").reverse().join("/")}`).join("; ")}.` : "", st.faerdig ? "" : `Ventet færdig ca. ${p.slut.split("-").reverse().join("/")} (skøn).`].filter(Boolean).join("\n");
}
