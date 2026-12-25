// Mailklientens logik og Jarvis' skrivehjælp – rene funktioner (testes i tests/mailai.test.js).
// Citat ved svar/videresend, "svar alle", hvem der er automatiske afsendere, prompts til at skrive, forbedre, svare
// og opsummere, og tolkning af AI'ens svar.
import { isValidEmail, normalizeEmail } from "./email-kit.js";

const NOREPLY = /^(no-?reply|noreply|donotreply|do-not-reply|mailer-daemon|postmaster|notifications?|nyhedsbrev|newsletter|news|info-?mail|bounce)[^@]*@/i;
const BULK = /(nyhedsbrev|newsletter|afmeld|unsubscribe|kampagne|tilbud kun i dag|rabatkode|webinar|ugens tilbud)/i;

/** Initialer til avataren. */
export function initials(name = "", email = "") {
  const n = String(name || "").replace(/[<>"]/g, "").trim();
  const parts = n ? n.split(/\s+/).filter(Boolean) : [String(email || "?").split("@")[0]];
  return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts.at(-1)[0] : "")).toUpperCase();
}

/** Fast farve pr. afsender (hue 0-359). */
export function hueOf(s = "") { let h = 0; for (const c of String(s).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

/** Svar-emne: "Sv: …" (ikke dobbelt). Videresend: "Vs: …". */
export function replySubject(s = "") { return /^\s*(re|sv|aw)\s*:/i.test(s) ? s.trim() : `Sv: ${String(s || "").trim()}`.trim(); }
export function forwardSubject(s = "") { return /^\s*(fw|fwd|vs|wg)\s*:/i.test(s) ? s.trim() : `Vs: ${String(s || "").trim()}`.trim(); }

const dkDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("da-DK", { dateStyle: "long", timeStyle: "short" }); };

/** Citat af den oprindelige mail under et svar. */
export function quoteFor(m = {}) {
  const who = m.from_name ? `${m.from_name} <${m.from}>` : m.from || "afsenderen";
  const when = m.date ? `Den ${dkDate(m.date)} skrev ${who}:` : `${who} skrev:`;
  const body = String(m.message || m.text || "").trim().split("\n").map((l) => `> ${l}`).join("\n");
  return `${when}\n${body}`;
}

/** Den videresendte mail som tekst. */
export function forwardBlock(m = {}) {
  return ["---------- Videresendt mail ----------", `Fra: ${m.from_name ? `${m.from_name} <${m.from}>` : m.from || ""}`,
    m.date ? `Dato: ${dkDate(m.date)}` : "", `Emne: ${m.subject || ""}`, (m.to || []).length ? `Til: ${m.to.join(", ")}` : "", "",
    String(m.text || m.message || "").trim()].filter((x, i) => x !== "" || i === 5).join("\n");
}

/** Svar alle: afsenderen i Til, alle andre (minus mig selv og dubletter) i CC. */
export function replyAll(m = {}, me = []) {
  const mine = new Set((Array.isArray(me) ? me : [me]).map((x) => normalizeEmail(x).toLowerCase()));
  const to = [m.from].filter(Boolean).map(normalizeEmail);
  const seen = new Set([...to.map((x) => x.toLowerCase()), ...mine]);
  const cc = [];
  for (const a of [...(m.to || []), ...(m.cc || [])]) {
    const e = normalizeEmail(a), k = e.toLowerCase();
    if (!isValidEmail(e) || seen.has(k)) continue;
    seen.add(k); cc.push(e);
  }
  return { to, cc };
}

/** Del en mailtekst i det nye og det citerede (så citater kan foldes sammen). */
export function splitQuoted(text = "") {
  const t = String(text || "");
  const rx = /\n(?:>.*\n?){2,}|\n(?:Den .{5,80} skrev.*:|On .{5,80} wrote:|-{3,} ?(?:Videresendt|Forwarded|Oprindelig|Original) ?.*-{3,}|Fra: .+\n(?:Sendt|Dato|Sent|Date): )/i;
  const m = t.match(rx);
  if (!m || m.index < 1) return { main: t.trim(), quoted: "" };
  return { main: t.slice(0, m.index).trim(), quoted: t.slice(m.index).trim() };
}

/** Er mailen fra en maskine/et nyhedsbrev (skal ikke besvares automatisk)? */
export function isAutomated(m = {}) {
  return NOREPLY.test(String(m.from || "")) || BULK.test(`${m.subject || ""} ${m.snippet || ""}`);
}

/** Vigtige mails: fra rigtige mennesker (ikke notifikationer, nyhedsbreve, no-reply), ulæste først. */
export function importantMails(list = []) {
  return (Array.isArray(list) ? list : []).filter((m) => m && !isAutomated(m))
    .sort((a, b) => (b.unread ? 1 : 0) - (a.unread ? 1 : 0));
}

/** Er det et rigtigt mail-id fra indbakken ("kilde|id" eller et IMAP-tal) – ikke en skabelon som {{last_unread_uid}}? */
export function validMailUid(uid = "") {
  const u = String(uid || "").trim();
  return !!u && !/[{}<>…]|\.\.\./.test(u) && (/^[^\s|{}<>]+\|[^\s{}<>]+$/.test(u) || /^\d+$/.test(u));
}

const STYLE = {
  venlig: "venlig og imødekommende", professionel: "professionel og præcis", kort: "meget kort – få sætninger",
  formel: "formel og høflig", uformel: "uformel og afslappet",
};
export const TONES = Object.keys(STYLE);

/** Fælles baggrund til alle mail-prompts: hvem brugeren er, stil og regler. */
function system({ me = {}, tone = "venlig", lang = "da", extra = "" } = {}) {
  return [
    `Du skriver e-mails for ${me.navn || "brugeren"}${me.firma ? ` (${me.firma})` : ""}. Skriv som brugeren selv – i første person.`,
    `Tone: ${STYLE[tone] || STYLE.venlig}. Sprog: ${lang === "en" ? "engelsk" : "dansk"} (svar på mailens sprog, hvis den er på et andet sprog).`,
    "Opfind aldrig priser, datoer, aftaler, løfter eller fakta, brugeren ikke har givet. Mangler noget, så skriv det åbent eller stil et kort spørgsmål.",
    "Ingen emnelinje i teksten, ingen signatur (den sættes på bagefter), ingen markdown. Start med en hilsen og slut med en kort afslutning (fx 'Venlig hilsen').",
    extra ? `Brugerens egne regler: ${extra}` : "",
  ].filter(Boolean).join("\n");
}

const mailCtx = (m) => m ? `\n\nMailen der svares på:\nFra: ${m.from_name || ""} <${m.from || ""}>\nEmne: ${m.subject || ""}\n\n${String(m.message || m.text || "").slice(0, 6000)}` : "";

/** Skriv en ny mail (eller et svar) ud fra brugerens instruks. */
export function writePrompt({ instruction = "", to = [], subject = "", draft = "", reply = null, ...o } = {}) {
  return [{ role: "system", content: system(o) },
    { role: "user", content: `Skriv mailteksten.${to.length ? ` Til: ${to.join(", ")}.` : ""}${subject ? ` Emne: ${subject}.` : ""}\nHvad mailen skal sige: ${instruction || "(se mailen der svares på – lav et passende svar)"}` +
      (draft.trim() ? `\n\nBrugerens udkast, som skal bruges:\n${draft.slice(0, 6000)}` : "") + mailCtx(reply) + "\n\nSvar KUN med mailteksten." }];
}

/** Tråden som tekst til AI'en: de nyeste beskeder, ældste først, uden citeret gammel tekst. "mig" markerer brugerens egne. */
export function threadCtx(thread = [], me = [], { max = 5, per = 1800 } = {}) {
  const mine = new Set((me || []).map((a) => String(a).toLowerCase()));
  return (thread || []).slice(-max).map((x, i, arr) => {
    const own = mine.has(String(x.from || "").toLowerCase());
    const body = (splitQuoted(x.text || x.message || "").main || "").trim().slice(0, i === arr.length - 1 ? per * 3 : per);
    return `[${i + 1}] Fra: ${own ? "mig (brugeren)" : `${x.from_name || ""} <${x.from || ""}>`.trim()}${x.date ? ` · ${String(x.date).slice(0, 16).replace("T", " ")}` : ""}\n${body || "(ingen tekst)"}`;
  }).join("\n\n");
}

/** Jarvis skriver svaret på en mail ud fra HELE tråden. Uden instruks finder den selv ud af, hvad der skal svares. */
export function replyPrompt({ thread = [], subject = "", instruction = "", mine = [], to = "", ...o } = {}) {
  const how = String(instruction || "").trim()
    ? `Det skal svaret sige (brugerens egne ord – gør dem til en færdig mail): ${String(instruction).trim().slice(0, 1500)}`
    : "Brugeren har ikke sagt, hvad der skal svares. Svar på det, der bliver spurgt om eller bedt om i den nyeste besked. Bekræft kun det, der allerede fremgår af tråden. Mangler du en oplysning eller en beslutning fra brugeren (pris, dato, ja/nej), så skriv [UDFYLD: hvad der mangler] præcis dér i teksten i stedet for at gætte.";
  return [{ role: "system", content: system(o) },
    { role: "user", content: `Skriv mit svar på den nyeste besked i tråden${to ? ` (til ${to})` : ""}. ${how}
Hold det kort og naturligt – som et svar i en samtale, ikke et brev. Gentag ikke det, afsenderen skrev.

Emne: ${subject || "(intet emne)"}

Tråden (ældste først):
${threadCtx(thread, mine)}

Svar KUN med mailteksten.` }];
}

/** Steder i et Jarvis-svar, brugeren selv skal udfylde: [UDFYLD: …]. */
export function blanks(text = "") { return [...String(text).matchAll(/\[UDFYLD:?\s*([^\]]*)\]/gi)].map((m) => m[1].trim() || "mangler"); }

export const REWRITES = {
  forbedr: "Gør teksten bedre: klarere, bedre flow og korrekt sprog. Bevar indhold og længde.",
  kortere: "Gør teksten markant kortere uden at miste det vigtige.",
  laengere: "Uddyb teksten lidt, så den er mere fyldestgørende – uden at opfinde fakta.",
  venligere: "Gør tonen varmere og venligere.",
  professionel: "Gør tonen mere professionel og præcis.",
  stavning: "Ret kun stavning, tegnsætning og grammatik. Ændr intet andet.",
  engelsk: "Oversæt til naturligt engelsk.",
  dansk: "Oversæt til naturligt dansk.",
};

/** Omskriv brugerens tekst (Forbedr, Kortere, Oversæt …). */
export function rewritePrompt(kind, text, o = {}) {
  return [{ role: "system", content: system(o) },
    { role: "user", content: `${REWRITES[kind] || REWRITES.forbedr}\n\nTekst:\n${String(text).slice(0, 12000)}\n\nSvar KUN med den nye tekst.` }];
}

/** Tre korte svarforslag til en mail (hurtigsvar). */
export function quickRepliesPrompt(m, o = {}) {
  return [{ role: "system", content: system(o) },
    { role: "user", content: `Lav 3 forskellige korte svar på mailen (fx ja / nej eller udsæt / spørg ind), hver som en færdig mail på 1-4 sætninger med hilsen.
Svar som JSON: {"replies":[{"label":"2-4 ord","text":"…"}, …]}${mailCtx(m)}` }];
}

/** Automatisk svar: et svar – eller "skip", hvis mailen ikke skal besvares (reklame, kvittering, info uden spørgsmål). */
export function autoReplyPrompt(m, o = {}) {
  return [{ role: "system", content: system(o) },
    { role: "user", content: `Afgør om mailen kræver et svar fra brugeren. Reklame, nyhedsbreve, kvitteringer, notifikationer og ren info uden spørgsmål: ingen svar.
Kræver den et svar, så skriv det. Kan du ikke svare uden oplysninger, du ikke har (priser, datoer, beslutninger), så skriv et kort, høfligt svar der bekræfter modtagelsen og siger, at der kommer svar snarest – og sæt "needs_user": true.
Svar som JSON: {"reply": true|false, "why": "kort grund", "needs_user": true|false, "text": "mailteksten"}${mailCtx(m)}` }];
}

/** Opsummering af en mail/tråd: præcis og konkret – fakta fra mailen, ikke almindelige råd. */
export function summaryPrompt(m) {
  const thread = (m.thread || []).length > 1 ? m.thread.map((x) => `${x.from_name || x.from} (${x.date || ""}): ${String(x.text || "").slice(0, 2500)}`).join("\n---\n") : String(m.message || m.text || "");
  return [{ role: "system", content: [
    "Du opsummerer e-mails på dansk for en travl person. Vær konkret: brug mailens egne navne, tal, beløb, datoer, projekter og fejltekster.",
    "Skriv ALDRIG almindelige råd, mailen ikke selv giver (fx 'tjek loggene', 'kontakt support', 'handl snarest'). Ingen indledning, ingen gentagelser.",
    "Er det en automatisk besked (systemfejl, kvittering, nyhedsbrev), så sig det. Står der ikke noget om en frist, så skriv ikke en.",
  ].join("\n") },
  { role: "user", content: `Opsummér mailen i præcis dette format (udelad linjer der ikke passer, højst 70 ord i alt):
Kort: <én sætning: hvad er sket / hvad vil afsenderen>
Du skal: <det konkrete, mailen beder om – eller "Intet">
Frist: <dato/tid, kun hvis mailen nævner en>
Vigtigt: <beløb, tal, navne eller fejltekst der betyder noget>

Fra: ${m.from_name || ""} <${m.from || ""}>
Emne: ${m.subject || ""}

${thread.slice(0, 12000)}` }];
}

/** Opsummeringens linjer → [{label, text}] (labels: Kort, Du skal, Frist, Vigtigt). Ren funktion. */
export function parseSummary(raw = "") {
  const out = [];
  for (const line of cleanText(raw).split("\n")) {
    const m = line.replace(/^[•*\-\s]+/, "").match(/^(Kort|Du skal|Frist|Vigtigt)\s*:\s*(.+)$/i);
    if (m) out.push({ label: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), text: m[2].trim() });
    else if (line.trim() && out.length) out[out.length - 1].text += " " + line.trim();
    else if (line.trim()) out.push({ label: "", text: line.trim() });
  }
  return out.filter((x) => x.text && !/^(intet|ingen)\.?$/i.test(x.text) || x.label === "Du skal");
}

/** Opgaven til chatten, når Jarvis skal tage fat i mailen (undersøge, løse eller sige præcis hvad du skal gøre). */
export function handlePrompt(m) {
  const body = String(m.message || m.text || "").slice(0, 6000);
  return `Tag fat i denne mail for mig. Find ud af, hvad den egentlig handler om, og løs det, hvis du kan med dine værktøjer.
Kan du ikke selv løse det, så sig præcis hvad jeg skal gøre (trin for trin, med de rigtige links fra mailen) – ingen almindelige råd.
Skal der svares, så lav et udkast som kladde (send ikke).

Fra: ${m.from_name || ""} <${m.from || ""}>
Emne: ${m.subject || ""}
Konto: ${m.account || ""} · uid: ${m.key || ""}

${body}`;
}

/** Gør http(s)-links i ALLEREDE escapet tekst klikbare (åbner i ny fane). Ren funktion. */
export function linkify(escaped = "") {
  return String(escaped).replace(/\bhttps?:\/\/(?:(?!&quot;|&#39;|&#x27;|&lt;|&gt;)[^\s<>"'])+/g, (m) => {
    const u = m.replace(/[.,;:!?)\]]+$/, ""), tail = m.slice(u.length);
    return link(u) + tail;
  });
  function link(u) {
    const href = u.replace(/&amp;/g, "&");
    let host = "";
    try { host = new URL(href).hostname.replace(/^www\./, ""); } catch { return u; }
    const label = u.length > 60 ? `${host}/…` : u;
    return `<a href="${u}" target="_blank" rel="noopener noreferrer" title="${u}">${label}</a>`;
  }
}

/** Ren mailtekst fra AI'en: fjern kodeblokke, "Emne:"-linjer og en evt. signatur-pladsholder. */
export function cleanText(raw = "") {
  return String(raw || "").replace(/^```\w*\n?|```$/gm, "").replace(/^\s*(emne|subject)\s*:.*\n+/i, "")
    .replace(/\[(dit navn|navn|signatur|your name)\]/gi, "").replace(/\n{3,}/g, "\n\n").trim();
}

function jsonOf(raw) {
  const m = String(raw || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

export function parseQuickReplies(raw) {
  const j = jsonOf(raw);
  const list = (j?.replies || []).map((r) => (typeof r === "string" ? { label: r.split(/[.!?\n]/)[0].slice(0, 24), text: r } : r))
    .filter((r) => r?.text).map((r) => ({ label: String(r.label || "Svar").slice(0, 30), text: cleanText(r.text) }));
  return list.slice(0, 3);
}

export function parseAutoReply(raw) {
  const j = jsonOf(raw);
  if (!j) return { reply: false, why: "AI'ens svar kunne ikke læses", text: "", needs_user: true };
  return { reply: !!j.reply && !!String(j.text || "").trim(), why: String(j.why || "").slice(0, 200), needs_user: !!j.needs_user, text: cleanText(j.text || "") };
}

/** Sæt signaturen under teksten (én gang). */
export function withSignature(text = "", sig = "") {
  const s = String(sig || "").trim();
  if (!s || String(text).includes(s)) return text;
  return `${String(text).replace(/\s+$/, "")}\n\n${s}`;
}

/** Den tekst der sendes: brugerens tekst + citat/videresendt mail. */
export function composeBody(text = "", { quote = "", forward = "" } = {}) {
  return [String(text).replace(/\s+$/, ""), forward, quote].filter((x) => String(x || "").trim()).join("\n\n");
}

/** Skal en mail behandles af "Jarvis svarer"? Ulæst, ikke automatisk, ikke allerede behandlet, ikke fra mig selv. */
export function autoCandidates(messages = [], { done = [], me = [], limit = 10 } = {}) {
  const seen = new Set(done), mine = new Set(me.map((x) => String(x).toLowerCase()));
  return messages.filter((m) => m.unread && !isAutomated(m) && !seen.has(`${m.source}|${m.uid}`) && !mine.has(String(m.from || "").toLowerCase()))
    .slice(0, limit);
}

/** Tilladte bilagstyper (samme som serveren) og maks. 8 MB i alt. */
export const ATTACH_MIME = ["application/pdf", "image/png", "image/jpeg", "text/plain", "text/csv"];
export function attachProblem(files = [], add = []) {
  const all = [...files, ...add];
  if (all.length > 5) return "Højst 5 bilag";
  const bad = add.find((f) => !ATTACH_MIME.includes(f.type || f.mime));
  if (bad) return `${bad.name || bad.filename} kan ikke vedhæftes (PDF, billeder, tekst og CSV)`;
  const size = all.reduce((s, f) => s + (f.size || Math.floor(String(f.content_b64 || "").length * 0.75)), 0);
  if (size > 8_000_000) return "Bilagene må højst fylde 8 MB i alt";
  return "";
}

const BRANDS = { github: "GitHub", vercel: "Vercel", google: "Google", microsoft: "Microsoft", apple: "Apple", linkedin: "LinkedIn", facebookmail: "Facebook",
  mitid: "MitID", "e-boks": "e-Boks", borger: "Borger.dk", skat: "Skattestyrelsen", mobilepay: "MobilePay", danskebank: "Danske Bank" };
/** Navn at vise for en afsender: navnet – ellers firmaet bag en maskine-adresse (notifications@github.com → GitHub) – ellers adressen. */
export function displayName(name = "", email = "") {
  const n = String(name || "").replace(/^["']|["']$/g, "").trim();
  if (n && n.toLowerCase() !== String(email).toLowerCase()) return n;
  const e = String(email || "");
  const [local, dom = ""] = e.split("@");
  if (NOREPLY.test(e) || /^(notifications?|noreply|no-reply|info|support|hello|team|mail|nyhed(er)?|news(letter)?|nyhedsbrev|kundeservice|service|ordre|order|faktura|invoice|billing)$/i.test(local)) {
    const parts = dom.toLowerCase().split(".").filter((x) => !["mail", "email", "em", "e", "notify", "notifications", "news", "www"].includes(x));
    const base = parts.length >= 2 ? parts[parts.length - 2] : parts[0] || "";
    if (base) return BRANDS[base] || base.charAt(0).toUpperCase() + base.slice(1);
  }
  return e || "Ukendt";
}

/** "1,2 MB" / "340 kB". */
export function fileSize(n = 0) {
  const b = Number(n) || 0;
  if (!b) return "";
  if (b < 1000) return `${b} B`;
  if (b < 1_000_000) return `${Math.round(b / 1000)} kB`;
  return `${(b / 1_000_000).toLocaleString("da-DK", { maximumFractionDigits: 1 })} MB`;
}
