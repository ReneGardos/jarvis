// Webstudie – hele siden samlet med funktioner, varelisten, og de ønsker i chatten, der kan klares med det samme uden AI (rene funktioner).
import { KITS, branchOf, buildSite } from "./web-kits.js";
import { SECTIONS, insertSection } from "./web-sections.js";
import { elementAt, escHtml, tags, unescHtml } from "./web-edit.js";
import { knobs, setKnob } from "./web-knobs.js";
import { addPage } from "./web-pages.js";

/** Det, man kan sætte kryds ved i guiden. nav = teksten i menuen. */
export const EXTRAS = { bestil: { label: "Tage imod bestillinger", nav: "Bestil" }, booking: { label: "Booke en tid", nav: "Book tid" }, beregner: { label: "Regne en cirkapris ud", nav: "Pris" }, opgaver: { label: "Vise billeder af arbejdet", nav: "" }, nyheder: { label: "Vise nyheder", nav: "Nyt" } };
const SUGGEST = { rengoering: ["beregner"], haandvaerk: ["opgaver", "beregner"], mad: ["booking"], velvaere: ["booking"], butik: ["bestil"], kreativ: ["opgaver"], andet: [] };
export const suggestExtras = (text) => SUGGEST[branchOf(text)?.id] || [];

/** Indhold + udseende + funktioner → færdige filer. Funktionerne kommer lige efter ydelserne, i den valgte rækkefølge. */
export function composeSite(c, kit, extra = [], photos = {}) {
  const files = buildSite(c, kit, photos), page = "index.html", keys = extra.filter((k) => EXTRAS[k]);
  for (const k of [...keys].reverse()) {
    const at = tags(files[page]).find((t) => t.name === "section" && !t.close && /\sid="ydelser"/.test(files[page].slice(t.start, t.end ?? t.start + 200)));
    insertSection(files, page, k, at ? at.start : null);
  }
  if (keys.length) {
    const mail = escHtml(c.mail).replace(/"/g, "&quot;"), links = keys.filter((k) => EXTRAS[k].nav).map((k) => `<a href="#${k}">${EXTRAS[k].nav}</a>`).join("");
    files[page] = files[page].replaceAll('data-mail="din@mail.dk"', () => `data-mail="${mail}"`).replace('<a href="#kontakt">Kontakt</a></nav>', () => `${links}<a href="#kontakt">Kontakt</a></nav>`);
  }
  return files;
}

// ---------------- Varelisten i webshoppen ----------------
const cls = (e, c) => new RegExp(`(^|\\s)${c}(\\s|$)`).test(e?.attrs?.class || "");
const all = (html, name, base = 0) => tags(html).filter((t) => t.name === name && !t.close).map((t) => ({ t, e: elementAt(html, t.start), base })).filter((x) => x.e);
export function goodsBox(html) { return all(html, "div").map((x) => x.e).find((e) => cls(e, "jf-varer")) || null; }
export function readGoods(html) {
  const box = goodsBox(html); if (!box) return null;
  return all(box.inner, "article").map(({ e }) => {
    const get = (n, f = () => true) => all(e.inner, n).map((x) => x.e).find(f), h = get("h3"), price = get("p", (x) => cls(x, "jf-pris")), text = get("p", (x) => !cls(x, "jf-pris")), im = get("img"), ph = get("div", (x) => cls(x, "jx-img")), pic = im || ph;
    const plain = (x) => unescHtml(String(x?.inner || "").replace(/<[^>]*>/g, "")).trim(); return { navn: plain(h), tekst: plain(text), pris: plain(price), pic: pic ? e.inner.slice(pic.start, pic.end) : "", src: im ? im.attrs.src || "" : "" };
  });
}
/** Skriver hele varelisten. src (en billedfil) går forud for det gamle billede. */
export function writeGoods(html, list) {
  const box = goodsBox(html); if (!box) return html; const q = (s) => escHtml(s).replace(/"/g, "&quot;");
  const rows = list.filter((v) => v.navn.trim()).map((v, i) => {
    const pic = v.src ? `<img src="${q(v.src)}" alt="${q(v.navn)}" loading="lazy">` : v.pic && !/^<img/i.test(v.pic) ? v.pic : `<div class="jx-img" style="--h:${(i * 77 + 20) % 360}" role="img" aria-label="Billede af varen"><span>Billede af varen</span></div>`;
    return `    <article data-vare>${pic}<h3>${escHtml(v.navn.trim())}</h3><p>${escHtml(v.tekst.trim())}</p><p class="jf-pris">${escHtml(priceText(v.pris))}</p><button class="jx-btn line" type="button" data-laeg>Læg i kurv</button></article>`;
  });
  return html.slice(0, box.openEnd) + "\n" + rows.join("\n") + "\n  " + html.slice(box.innerEnd);
}
/** "1200" → "1.200 kr." – alt andet end et rent tal får lov at stå, som det er skrevet. */
export function priceText(s) { const t = String(s || "").trim(), m = /^(\d[\d.]*)(,\d{1,2})?\s*(kr\.?|,-)?$/i.exec(t); return m ? `${Number(m[1].replace(/\./g, "")).toLocaleString("da-DK")}${m[2] || ""} kr.` : t || "0 kr."; }

// ---------------- Ønsker, der kan klares med det samme ----------------
const WORDS = [["bestil", /web ?shop|butik|(?<!\p{L})shop|indk[øo]bskurv|bestillinger|varer(?!\p{L})/u], ["booking", /booking|booke? en tid|tidsbestilling|bestille? (en )?tid|kalender/], ["beregner", /pris ?beregner|beregner|regne en? .*pris/], ["nyheder", /nyheder|blog|nyt fra/], ["opgaver", /galleri med filter|filter/], ["nedtaelling", /nedt[æa]lling/],
  ["kontakt", /kontakt ?formular|kontakt/], ["faq", /faq|sp[øo]rgsm[åa]l og svar/], ["priser", /prispakker|prisliste|priser/], ["galleri", /galleri|billeder,? man bladrer/], ["aabent", /[åa]bningstider/], ["hold", /medarbejdere|holdet|team/], ["udtalelse", /udtalelse|anmeldelse|kundens ord/], ["video", /video/], ["foerefter", /f[øo]r og efter/], ["forloeb", /tidslinje|forl[øo]b/]];
const FILL = /\b(kan|vil|du|jeg|gerne|have|hej|skal|kunne|kunder|kunderne|at|jarvis|lige|en|et|den|det|på|til|ind|siden|side|hjemmesiden|hjemmeside|min|mig|nu|tak|også|her|ny|sektion|afsnit|funktion|der|med|og|så|man|kan)(?![\p{L}\d])/gu;
/** → { type, … } eller null (så er det AI'ens opgave). rest = det, AI'en skal gøre bagefter. */
export function quickCommand(text, p) {
  const t = String(text || "").toLowerCase().replace(/[.!?]+\s*$/, "").replace(/\s+/g, " ").trim(); if (!t || t.length > 220 || /\b(ikke|fjern|slet|uden)\b/.test(t)) return null;
  if (/^(fortryd|gå (et skridt )?tilbage|fortryd det( sidste)?)$/.test(t)) return { type: "undo" };
  if (p.type === "spil") {
    const k = knobs(p.files), has = (r) => k.filter((x) => x.type === "tal" && r.test(x.id)); if (t.length > 60) return null;
    const speed = /hurtig/.test(t) ? 1.25 : /langsom/.test(t) ? .8 : 0, easy = /(?<!\p{L})(nem|let(?!\p{L})|lettere)/u.test(t), hard = /sv[æa]r/.test(t), only = t.replace(/\b(gør|lav|spillet|spil|det|lidt|meget|endnu|mere|hurtigere|langsommere|nemmere|lettere|sværere|svært|nemt|let|kan|du|giv|mig|flere|ekstra|liv|højere|hop|hoppe|og)(?![\p{L}])/gu, "").trim();
    if (only) return null; const set = [];
    if (speed) for (const x of has(/FART|^LØB$/)) set.push([x, x.value * speed]);
    if (easy || hard) { for (const x of has(/^(FJENDE_)?FART$/)) set.push([x, x.value * (easy ? .82 : 1.2)]); for (const x of has(/^LIV$/)) set.push([x, Math.max(1, x.value + (easy ? 2 : -1))]); }
    if (/flere liv|ekstra liv/.test(t)) for (const x of has(/^LIV$/)) set.push([x, x.value + 2]);
    if (/højere|hoppe højere/.test(t) && /hop/.test(t)) for (const x of has(/^HOP$/)) set.push([x, x.value * 1.12]);
    const done = [...new Map(set.map((s) => [s[0].id, s])).values()].map(([x, v]) => [x, Number.isInteger(x.value) ? Math.max(1, v > x.value ? Math.ceil(v) : Math.floor(v)) : +v.toFixed(2)]).filter(([x, v]) => v !== x.value);
    return done.length ? { type: "knobs", set: done.map(([x, v]) => ({ id: x.id, label: x.label, from: x.value, to: v })) } : null;
  }
  if (p.type !== "side") return null;
  const kit = /(udseende|stil|design|skift|brug)/.test(t) && p.site && Object.entries(KITS).find(([, k]) => new RegExp(`(?<!\\p{L})${k.label.toLowerCase()}(?!\\p{L})`, "u").test(t)); if (kit && t.length < 60) return { type: "kit", key: kit[0] };
  const verb = /^(?:hej )?(?:jarvis,? )?(?:(?:kan|vil) du )?(?:jeg vil (?:gerne )?have )?(?:s[æa]t|tilf[øo]j|inds[æa]t|lav|giv mig|byg|jeg|en |et )/; if (!verb.test(t)) return null;
  const hit = WORDS.find(([, r]) => r.test(t)); if (!hit || !SECTIONS[hit[0]]) return null;
  const more = t.replace(hit[1], " ").replace(/^.*?\b(sætte?|tilføje?|indsætte?|lave?|give?|bygge?|have at)(?![\p{L}])/u, " ").replace(FILL, " ").replace(/[^\p{L}\d]+/gu, " ").trim();
  return { type: "section", key: hit[0], rest: more.length > 2 ? text.trim() : "" };
}
export function applyKnobs(files, set) { return set.filter((s) => setKnob(files, s.id, s.to)).length; }

// ---------------- Siden om privatliv (når formularer samler navne og telefonnumre ind) ----------------
export const PRIVACY = "privatliv.html";
export function addPrivacy(files, { navn = "Dit firma", mail = "din@mail.dk" } = {}) {
  const before = { ...files }; if (!addPage(files, "Privatliv")) return null; const n = escHtml(navn), m = escHtml(mail).replace(/"/g, "&quot;");
  const body = `<section class="jx">
      <h1>Sådan passer vi på dine oplysninger</h1>
      <h2 style="margin: 1.5em 0 .4em">Hvem har ansvaret?</h2><p>${n} har ansvaret for de oplysninger, du sender til os. Skriv til <a href="mailto:${m}">${m}</a>, hvis du har spørgsmål.</p>
      <h2 style="margin: 1.5em 0 .4em">Hvad gemmer vi?</h2><p>Når du skriver til os, bestiller eller booker en tid, gemmer vi det, du selv skriver: dit navn, dit telefonnummer eller din mail og din besked.</p>
      <h2 style="margin: 1.5em 0 .4em">Hvad bruger vi det til?</h2><p>Vi bruger oplysningerne til at svare dig og til at udføre det, vi aftaler.</p>
      <h2 style="margin: 1.5em 0 .4em">Hvor længe gemmer vi det?</h2><p>Skriv her, hvor længe I gemmer beskeder, og hvornår I sletter dem.</p>
      <h2 style="margin: 1.5em 0 .4em">Hvem kan se det?</h2><p>Skriv her, hvem der kan se beskederne, og hvilke firmaer der opbevarer dem for jer.</p>
      <h2 style="margin: 1.5em 0 .4em">Dine rettigheder</h2><p>Du kan bede om at se, få rettet eller få slettet dine oplysninger. Du kan også klage til <a href="https://www.datatilsynet.dk" target="_blank" rel="noopener">Datatilsynet</a>.</p>
    </section>`;
  files[PRIVACY] = files[PRIVACY].replace(/<section class="jx">[\s\S]*?<\/section>/, () => body);
  for (const p of Object.keys(files).filter((k) => /^[^/]+\.html$/.test(k))) {                      // linket hører til i bunden, ikke i menuen
    let h = files[p].replace(/<li><a\b[^>]*href="privatliv\.html"[^>]*>[^<]*<\/a><\/li>|<a\b[^>]*href="privatliv\.html"[^>]*>[^<]*<\/a>/g, ""); const i = h.toLowerCase().lastIndexOf("</footer>");
    if (i >= 0) h = h.slice(0, i) + `<a href="${PRIVACY}">Privatliv</a>` + h.slice(i); else if (p !== PRIVACY) h = before[p] ?? h; files[p] = h;
  }
  return PRIVACY;
}
