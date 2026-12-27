// Forretningsmotoren – vurdering: muligheder får point, forretningsmodeller sammenlignes, og påstande holdes op mod kilderne.
// AI'en må foreslå point og tekst. Startpris og beviser vurderes af koden, og en påstand uden kilde kan aldrig blive til et faktum. Rene funktioner.
import { laesTal } from "./biz-regn.js";
const L = (v) => (Array.isArray(v) ? v : []), tx = (v, n = 400) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), klem = (n, a, b) => Math.max(a, Math.min(b, n));
export const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}%]+/gu, " ").trim();
export const domaene = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").split(".").slice(-2).join("."); } catch { return ""; } };

// ---------------- Kilder og påstande ----------------
export const KLASSE = { fakta: "Bekræftet", rapporteret: "Oplyst af én kilde", skoen: "Skøn", hypotese: "Hypotese", anbefaling: "Anbefaling" };
/** Kilder fra Intelligence Engine, websøgning eller Wikipedia på samme form – uden dubletter. */
export function rensKilder(raa = [], nu = Date.now()) {
  const set = new Set(), ud = [];
  for (const s of L(raa)) {
    const url = /^https?:\/\//i.test(s?.url || "") ? String(s.url) : "", title = tx(s?.title, 180), text = tx(s?.content || s?.snippet || s?.text, 1400), n = url.replace(/[#?].*$/, "").replace(/\/$/, "") || norm(title); if (!n || set.has(n) || (!title && !text)) continue;
    set.add(n); const pub = s.published && !isNaN(Date.parse(s.published)) ? new Date(s.published).toISOString().slice(0, 10) : "", tillid = s.verification === "primary" ? "primær" : s.verification === "corroborated" ? "omtalt af flere" : s.verification === "unverified" ? "ubekræftet" : "enkelt kilde";
    ud.push({ title: title || domaene(url), url, text, kilde: domaene(url) || tx(s.kilde || s.source_name, 60), udgivet: pub, hentet: s.hentet || new Date(nu).toISOString().slice(0, 10), tillid, gammel: !!pub && nu - Date.parse(pub) > 730 * 864e5 });
  }
  return ud;
}
/** Saml nye kilder med de gamle; [n] på de gamle ændrer sig ikke. */
export function samlKilder(gamle = [], nye = [], max = 60) { const k = (s) => (s.url || s.title).replace(/[#?].*$/, "").replace(/\/$/, ""), har = new Set(gamle.map(k)); return [...gamle, ...nye.filter((s) => !har.has(k(s)) && har.add(k(s)))].slice(0, max); }
export const staar = (citat, s) => { const c = norm(citat); return c.length >= 6 && norm(`${s?.title || ""} ${s?.text || ""}`).includes(c); };
const talI = (t) => (String(t).match(/\d[\d.,]*/g) || []).map((x) => x.replace(/[.,]$/, "").replace(/[.,]/g, "")).filter((x) => x.length > 1);
/** Hvor stærk er påstanden? Citatet skal stå ordret i en af de nævnte kilder, og alle tal skal kunne findes dér. */
export function vurderFund(f, kilder = []) {
  const tekst = tx(typeof f === "string" ? f : f?.tekst, 500); if (!tekst) return null;
  const nr = [...new Set([f?.kilde].flat().concat(L(f?.kilder)).map(Number))].filter((n) => kilder[n - 1]), medCitat = nr.filter((n) => staar(f.citat, kilder[n - 1])), tal = talI(tekst), hoej = medCitat.map((n) => kilder[n - 1]).filter((s) => { const t = norm(`${s.title} ${s.text}`).replace(/(?<=\d) (?=\d)/g, ""); return tal.every((x) => t.includes(x)); });
  if (["hypotese", "anbefaling"].includes(f?.slags)) return { tekst, slags: f.slags, kilde: nr, citat: medCitat.length ? tx(f.citat, 200) : "" };
  if (!hoej.length) return { tekst, slags: "skoen", kilde: [], citat: "", ...(nr.length ? { nedsat: "Citatet eller tallet står ikke i kilden." } : {}) };
  // To uafhængige kilder skal begge indeholde påstandens tal (eller citatet), før den er bekræftet
  const enige = new Set([...hoej, ...nr.map((n) => kilder[n - 1]).filter((s) => tal.length && tal.every((x) => norm(`${s.title} ${s.text}`).replace(/(?<=\d) (?=\d)/g, "").includes(x)))].map((s) => s.kilde)), staerk = hoej.some((s) => s.tillid === "primær") || enige.size >= 2, svag = hoej.every((s) => s.tillid === "ubekræftet");
  return { tekst, slags: svag ? "skoen" : staerk ? "fakta" : "rapporteret", kilde: nr.filter((n) => hoej.includes(kilder[n - 1])), citat: tx(f.citat, 200), ...(hoej.every((s) => s.gammel) ? { gammel: true } : {}) };
}
export const vurderAlle = (fund, kilder, max = 12) => L(fund).map((f) => vurderFund(f, kilder)).filter(Boolean).slice(0, max);
/** 0–100 ud fra, hvad fundene bygger på. Ingen kilder = 10. */
export function bevisScore(fund = []) { const v = { fakta: 1, rapporteret: 0.6, skoen: 0.1, hypotese: 0.1 }, l = L(fund).filter((f) => f && f.slags !== "anbefaling"); if (!l.length) return 10; return Math.round(klem(l.reduce((s, f) => s + (v[f.slags] || 0) * (f.gammel ? 0.6 : 1), 0) / l.length * 85 + Math.min(15, l.length * 2), 5, 100)); }
export const sikkerhed = (n) => (n >= 65 ? "god" : n >= 35 ? "middel" : "lav");
/** Konkurrenter fra AI'en: navnet skal stå i en kilde. Prisen vises kun, når den også står dér. */
export function rensKonkurrenter(l, kilder = []) {
  const ud = [], set = new Set();
  for (const k of L(l)) { const navn = tx(k?.navn, 80), n = norm(navn); if (n.length < 2 || set.has(n)) continue; const hvor = kilder.map((s, i) => [s, i + 1]).filter(([s]) => ` ${norm(`${s.title} ${s.text} ${s.kilde.replace(/\.\w+$/, "")}`)} `.includes(` ${n} `)); if (!hvor.length) continue; set.add(n);
    const tal = talI(k.pris), prisOk = tal.length && hvor.some(([s]) => { const t = norm(s.text).replace(/(?<=\d) (?=\d)/g, ""); return tal.every((x) => t.includes(x)); });
    ud.push({ navn, pris: prisOk ? tx(k.pris, 80) : "", styrker: tx(k.styrker, 240), svagheder: tx(k.svagheder, 240), position: tx(k.position, 160), kunder: tx(k.kunder, 120), kilde: hvor.slice(0, 3).map(([, i]) => i), url: hvor[0][0].url }); }
  return ud.slice(0, 10);
}

// ---------------- Point til muligheder ----------------
export const KRITERIER = {
  efterspoergsel: { navn: "Efterspørgsel", vaegt: 14 }, problem: { navn: "Hvor ondt problemet gør", vaegt: 12 }, konkurrence: { navn: "Plads mellem konkurrenterne", vaegt: 9 }, indtjening: { navn: "Indtjening", vaegt: 12 },
  startpris: { navn: "Startpris mod dine penge", vaegt: 10, kode: true }, enkelhed: { navn: "Nem at drive", vaegt: 7 }, hurtig: { navn: "Tid til første indtægt", vaegt: 8 }, teknik: { navn: "Kan bygges", vaegt: 6 },
  skalering: { navn: "Kan vokse", vaegt: 7 }, automatisering: { navn: "Kan automatiseres", vaegt: 6 }, regler: { navn: "Få regler i vejen", vaegt: 4 }, beviser: { navn: "Beviser", vaegt: 5, kode: true },
};
export const vaegte = (egne = {}) => Object.fromEntries(Object.entries(KRITERIER).map(([k, v]) => [k, klem(Number(egne?.[k] ?? v.vaegt) || 0, 0, 100)]));
/** Startprisen mod det beløb, man har: 10 = under en fjerdedel, 5 = det hele, 0 = det dobbelte eller mere. */
export const startScore = (kapital, start) => (!start ? 10 : !kapital ? klem(Math.round(10 - Math.log10(start / 1000) * 3), 1, 10) : start <= kapital / 4 ? 10 : start <= kapital ? Math.round(10 - (start / kapital - 0.25) / 0.75 * 5) : Math.max(0, Math.round(5 - (start / kapital - 1) * 5)));
export function pointFor(ide, { kapital = 0, egneVaegte = {} } = {}) {
  const w = vaegte(egneVaegte), bev = bevisScore(ide.fund), r = Object.entries(KRITERIER).map(([k, d]) => { const point = k === "startpris" ? startScore(kapital, ide.startpris) : k === "beviser" ? Math.round(bev / 10) : klem(Number(ide.point?.[k]?.score ?? ide.point?.[k]) || 0, 0, 10); return { k, navn: d.navn, vaegt: w[k], point, hvorfor: d.kode ? (k === "startpris" ? (ide.startpris ? `Starter for ca. ${ide.startpris.toLocaleString("da-DK")} kr${kapital ? ` ud af ${kapital.toLocaleString("da-DK")} kr` : ""}` : "Ingen startpris oplyst") : `Beregnet ud fra ${L(ide.fund).filter((f) => ["fakta", "rapporteret"].includes(f.slags)).length} fund med kilde`) : tx(ide.point?.[k]?.hvorfor, 160), kode: !!d.kode }; });
  const sum = r.reduce((s, x) => s + x.vaegt, 0); return { total: sum ? Math.round(r.reduce((s, x) => s + x.point * x.vaegt, 0) / sum * 10) : 0, raekker: r, sikkerhed: sikkerhed(bev), bevis: bev, overBudget: !!(kapital && ide.startpris > kapital) };
}
/** AI'ens forslag → rensede muligheder med point, bedste først. */
export function rangliste(forslag, { kilder = [], kapital = 0, egneVaegte = {}, max = 8 } = {}) {
  const set = new Set(); return L(forslag).map((x) => { const navn = tx(x?.navn, 90); if (!navn || set.has(norm(navn))) return null; set.add(norm(navn));
    const i = { navn, beskrivelse: tx(x.beskrivelse, 400), kunde: tx(x.kunde, 160), problem: tx(x.problem, 240), model: tx(x.model, 80), indtaegt: tx(x.indtaegt, 160), startpris: Math.max(0, Math.round(laesTal(x.startpris) || 0)), foerste_skridt: tx(x.foerste_skridt, 240), hvorfor_nu: tx(x.hvorfor_nu, 200), risiko: tx(x.risiko, 240), point: x.point && typeof x.point === "object" ? x.point : {}, fund: x.fund?.[0]?.slags && x._renset ? x.fund : vurderAlle(x.fund, kilder, 5), _renset: true };
    return { ...i, score: pointFor(i, { kapital, egneVaegte }) }; }).filter(Boolean).sort((a, b) => a.score.overBudget - b.score.overBudget || b.score.total - a.score.total).slice(0, max);
}
const KORD = { efterspoergsel: /efterspørgsel|demand/i, problem: /problem/i, konkurrence: /konkurren|competit/i, indtjening: /indtjening|omsætning|profit|revenue/i, startpris: /startpris|billig|startup cost/i, enkelhed: /enkel|nem at drive|complexity/i, hurtig: /hurtig|første indtægt|first revenue/i, teknik: /teknik|bygges|feasib/i, skalering: /skaler|vokse|vækst|scal/i, automatisering: /automati/i, regler: /regler|lov|regulat/i, beviser: /bevis|kilder|evidence/i };
/** "Vægt automatisering dobbelt og regler mindre" → nye vægte, ellers null. */
export function vaegteFra(tekst, nu = {}) {
  if (!/vægt|prioritér|prioriter|vigtig|weight/i.test(tekst)) return null; const w = vaegte(nu); let ny = false;
  for (const led of String(tekst).split(/\s+og\s+|,|;|\sand\s/i)) for (const [k, r] of Object.entries(KORD)) if (r.test(led)) { const n = led.match(/\d+/), f = /ikke|ignor|nul/i.test(led) ? 0 : /halv|mindre|lavere|less|lower/i.test(led) ? 0.5 : /tredobbelt|triple/i.test(led) ? 3 : 2; w[k] = n ? klem(+n[0], 0, 100) : Math.round(w[k] * f); ny = true; break; }
  return ny ? w : null;
}

// ---------------- Forretningsmodeller ----------------
const M = (navn, indtaegt, omkostninger, t, saadan, risici) => ({ navn, indtaegt, omkostninger, ...Object.fromEntries(["skala", "enkel", "salg", "fast", "margin", "kapital", "tempo"].map((k, i) => [k, t[i]])), saadan, risici });
/** 1–5, hvor 5 er bedst. Tommelfingerregler til at vælge ud fra – ikke målte tal. Rækkefølge: skala, enkel drift, nemt salg, fast indtægt, margin, lav kapital, hurtig start. */
export const MODELLER = {
  saas: M("SaaS", "Fast betaling pr. bruger eller firma", "Udvikling, drift, support og salg", [5, 3, 2, 5, 5, 2, 2], "Fast betaling for software", ["Kunder opsiger", "Dyrt at udvikle, før nogen betaler"]),
  abonnement: M("Abonnement", "Fast betaling pr. periode", "Levering og kundeservice", [4, 3, 3, 5, 3, 3, 3], "Kunden betaler, indtil han siger op", ["Frafald", "Levering skal passe hver gang"]),
  tilbagevendende: M("Faste serviceaftaler", "Aftale pr. måned eller besøg", "Løn, kørsel og materialer", [2, 3, 3, 5, 3, 4, 5], "Samme opgave hos samme kunde", ["Afhænger af hænder", "Få store kunder"]),
  markedsplads: M("Markedsplads", "Andel af hver handel", "Udvikling, tillid og to slags kunder", [5, 1, 1, 3, 4, 2, 1], "Bringer købere og sælgere sammen", ["Skal have begge sider på én gang", "Handler flytter uden om"]),
  kommission: M("Kommission", "Procent af salget", "Salgstid", [3, 4, 3, 2, 4, 5, 4], "Får en andel for at skaffe salget", ["Leverandøren kan opsige aftalen"]),
  raadgivning: M("Rådgivning", "Timer eller faste pakker", "Din tid", [1, 5, 3, 2, 4, 5, 5], "Sælger viden", ["Kan ikke vokse uden flere folk"]),
  bureau: M("Bureau", "Projekter og faste aftaler", "Løn og salg", [2, 2, 3, 3, 3, 4, 4], "Løser opgaver for andre firmaer", ["Ujævn pengestrøm", "Afhænger af nøglefolk"]),
  webshop: M("Webshop", "Salg af varer", "Varer, fragt, annoncer og retur", [4, 2, 3, 1, 2, 2, 3], "Sælger varer på nettet", ["Annoncer æder fortjenesten", "Penge bundet i lager"]),
  licens: M("Licens", "Betaling for at bruge din løsning", "Udvikling og rettigheder", [5, 4, 1, 4, 5, 2, 1], "Andre sælger eller bruger det, du ejer", ["Kræver noget, der kan beskyttes", "Få store aftaler"]),
  whitelabel: M("White label", "Aftale pr. partner", "Udvikling og support til partnere", [4, 3, 2, 4, 4, 2, 2], "Andre sælger din løsning under eget navn", ["Du ejer ikke kunden"]),
  franchise: M("Franchise", "Startgebyr og andel af omsætningen", "Manual, kontrol og oplæring", [4, 1, 1, 4, 4, 2, 1], "Andre driver dit koncept", ["Kræver et koncept, der allerede virker", "Tung jura"]),
  produktsalg: M("Produktsalg", "Engangssalg", "Produktion, lager og salg", [3, 2, 3, 1, 3, 1, 2], "Fremstiller og sælger en ting", ["Forme og lager før første salg", "Reklamationer"]),
  b2b: M("B2B-kontrakter", "Aftaler for et år eller mere", "Salg og levering", [3, 3, 2, 4, 4, 3, 2], "Få, større kunder på kontrakt", ["Langsomt salg", "En kunde fylder for meget"]),
  b2c: M("Salg til private", "Mange små køb", "Annoncer og kundeservice", [4, 3, 3, 2, 3, 3, 4], "Mange kunder med små beløb", ["Dyrt at blive set", "Fortrydelsesret"]),
  hybrid: M("Blandet model", "Opstart plus fast betaling", "Levering og drift", [3, 2, 3, 4, 4, 3, 4], "Betaling ved start og derefter fast", ["Sværere at forklare", "To ting skal drives"]),
};
const AKSE = { skala: "Kan vokse", enkel: "Enkel drift", salg: "Nem at sælge", fast: "Fast indtægt", margin: "Fortjeneste", kapital: "Få penge bundet", tempo: "Hurtig start" };
export { AKSE };
/** Rangér modellerne efter det, brugeren har sagt er vigtigt. */
export function sammenlignModeller(oenske = "", { kun = null, kapital = null } = {}) {
  const t = String(oenske), w = { skala: 1, enkel: 1, salg: 1, fast: 1, margin: 1, kapital: 1, tempo: 1 }, grunde = [];
  const op = (k, r, g) => { if (r.test(t)) { w[k] += 2; grunde.push(g); } };
  op("fast", /fast indt|tilbagevend|recurring|gentag|abonnement/i, "fast indtægt"); op("skala", /skaler|vokse|international|globalt|scal/i, "at kunne vokse"); op("enkel", /alene|enkel|nem|simpel|passiv|automat/i, "enkel drift"); op("tempo", /hurtig|med det samme|nu og her|quick/i, "hurtig start"); op("margin", /margin|fortjeneste|profit/i, "god fortjeneste");
  if (/få penge|lille budget|billig|lav kapital|uden penge/i.test(t) || (kapital != null && kapital < 50000)) { w.kapital += 2; grunde.push(kapital != null ? `en start for ${kapital.toLocaleString("da-DK")} kr` : "få penge bundet"); }
  const sum = Object.values(w).reduce((a, b) => a + b, 0); return { grunde, raekker: Object.entries(MODELLER).filter(([k]) => !kun?.length || kun.includes(k)).map(([k, m]) => ({ k, ...m, total: Math.round(Object.entries(w).reduce((s, [x, v]) => s + m[x] * v, 0) / sum * 20) })).sort((a, b) => b.total - a.total) };
}
export const modelAf = (t) => { const s = norm(t); return [["saas", /saas|software som/], ["markedsplads", /markedsplads|marketplace/], ["franchise", /franchise/], ["whitelabel", /white ?label/], ["licens", /licens/], ["kommission", /kommission|provision|commission/], ["webshop", /webshop|e ?handel|e ?commerce|netbutik/], ["bureau", /bureau|agency/], ["raadgivning", /rådgiv|konsulent|consult/], ["tilbagevendende", /serviceaftale|fast aftale/], ["abonnement", /abonnement|subscription/], ["produktsalg", /produktsalg|fysisk produkt|product sale/], ["b2b", /b2b|kontrakt/], ["b2c", /b2c|private kunder/], ["hybrid", /hybrid|blandet/]].filter(([, r]) => r.test(s)).map(([k]) => k); };

// ---------------- Risiko ----------------
export const RISIKOTYPER = { oekonomi: "Økonomi", drift: "Drift", marked: "Marked", jura: "Jura", teknik: "Teknik", leverandoer: "Leverandør", data: "Persondata", kontrakt: "Kontrakter", regler: "Regler", kontinuitet: "Hvis noget stopper" };
export function rensRisici(l, max = 12) { return L(l).map((r) => { const tekst = tx(typeof r === "string" ? r : r?.tekst, 260); if (!tekst) return null; const alvor = klem(Math.round(Number(r.alvor) || 3), 1, 5), sands = klem(Math.round(Number(r.sands) || 3), 1, 5), type = RISIKOTYPER[r.type] ? r.type : /gdpr|persondata/i.test(tekst) ? "data" : /lov|tillad|autoris/i.test(tekst) ? "jura" : "marked"; return { tekst, type, alvor, sands, score: alvor * sands, modtraek: tx(r.modtraek, 260), fagperson: ["jura", "data", "kontrakt", "regler"].includes(type) }; }).filter(Boolean).filter((r, i, m) => m.findIndex((x) => norm(x.tekst) === norm(r.tekst)) === i).sort((a, b) => b.score - a.score).slice(0, max); }
