// "Kom i gang" på telefonen: forbind mail, Digital Post/e-Boks, bank, kalender, beskeder og iPhone – og "Status" med overblikket.
// Rene funktioner (testes i tests/forbind.test.js). Alt DOM ligger i forbind-ui.js.
//
// Grænser vi bygger rundt om (ikke kan fjerne):
// - iPhone deler ikke SMS med apps → beskeder hentes fra Mac'en (Beskeder), deles ind eller indsættes.
// - e-Boks og mit.dk har intet åbent API → besked om ny post på mail + videresend breve til mail, eller Postboks på Mac'en.
// - Bankdata kræver en godkendt PSD2-udbyder og MitID → indtil da: regninger fra mail/e-Boks og kontoudtog som fil.
// - Jarvis betaler aldrig og godkender aldrig noget med MitID.

export const STEPS = [
  { id: "dig", title: "Dig", icon: "user", sub: "Navn, firma og adresse – Jarvis slår op i offentlige registre" },
  { id: "mail", title: "E-mail", icon: "mail", sub: "Læse, sortere og svare på mail" },
  { id: "post", title: "Digital Post og e-Boks", icon: "file", sub: "Besked om ny post – og breve læst for dig" },
  { id: "bank", title: "Bank og regninger", icon: "tag", sub: "Forfald, beløb og forbrug samlet" },
  { id: "kalender", title: "Kalender", icon: "calendar", sub: "Dagens aftaler i overblikket" },
  { id: "beskeder", title: "SMS og beskeder", icon: "reply", sub: "Svarforslag og hele samtaler i din stil" },
  { id: "telefon", title: "iPhone", icon: "bolt", sub: "Hjemmeskærm, notifikationer og Siri" },
  { id: "flere", title: "Flere forbindelser", icon: "link", sub: "Drive, kontakter, GitHub, Notion – alt med MCP" },
];
export const STEP_IDS = STEPS.map((s) => s.id);

/** Gemte valg fra guiden (state.settings.forbind). */
export function prefs(settings = {}) {
  const f = settings.forbind || {};
  return { skipped: f.skipped || {}, post: f.post || "", bank: f.bank || "", kalender: f.kalender || "", identity: f.identity || null, dismissed: !!f.dismissed };
}

/**
 * Er et trin klaret? ctx = { settings, mail:{connected}, calendar:{connected}, mac:{online,sms,eboks}, phone:{standalone,push,native} }.
 * Ren funktion.
 */
export function stepDone(id, ctx = {}) {
  const s = ctx.settings || {}, f = prefs(s), p = s.profile || {};
  const has = (kind) => (ctx.conns || []).some((c) => c.kind === kind && c.status !== "error");
  const mailOk = !!ctx.mail?.connected || has("gmail");
  switch (id) {
    case "dig": return !!(String(p.navn || "").trim() && f.identity);
    case "mail": return mailOk;
    case "post": return f.post === "mac" ? !!ctx.mac?.eboks || !!ctx.mac?.online : f.post === "mail" ? mailOk : f.post === "del";
    case "bank": return has("bank") || (!!f.bank && f.bank !== "psd2");
    case "kalender": return !!ctx.calendar?.connected || has("gcal") || f.kalender === "jarvis";
    case "flere": return (ctx.conns || []).some((c) => !["gmail", "gcal", "bank"].includes(c.kind));
    case "beskeder": return !!ctx.mac?.sms || (s.replyExamples || []).length >= 3;
    case "telefon": return !!ctx.phone?.native || !!(ctx.phone?.standalone && ctx.phone?.push);
    default: return false;
  }
}

/** Fremdrift: hvor mange trin er klaret, og hvad er det næste (ikke klaret og ikke sprunget over). Ren funktion. */
export function progress(ctx = {}) {
  const f = prefs(ctx.settings);
  const rows = STEPS.map((st) => ({ ...st, done: stepDone(st.id, ctx), skipped: !!f.skipped[st.id] }));
  const done = rows.filter((r) => r.done).length;
  const next = rows.find((r) => !r.done && !r.skipped) || null;
  return { rows, done, total: rows.length, pct: Math.round((done / rows.length) * 100), next, complete: done === rows.length };
}

// ---------------- Dig: find din identitet i offentlige registre ----------------

const clean = (v, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Hvad skal der slås op? Kun det brugeren selv har skrevet om sig selv. Ren funktion. */
export function identityLookups({ navn = "", firma = "", cvr = "", adresse = "" } = {}) {
  const out = [];
  const nr = String(cvr).replace(/\D/g, "");
  if (nr.length === 8) out.push({ kind: "cvr", q: nr });
  else if (clean(firma).length >= 2) out.push({ kind: "cvr", q: clean(firma) });
  if (clean(adresse).length >= 4) out.push({ kind: "adresse", q: clean(adresse) });
  if (!out.length && clean(navn).split(" ").length >= 2) out.push({ kind: "cvr", q: clean(navn) });   // enkeltmandsfirma i eget navn
  return out;
}

/** Saml fundene til kort, brugeren kan bekræfte ét for ét. Intet gemmes, før brugeren trykker "Det er mig". Ren funktion. */
export function identityCards(form = {}, found = {}) {
  const cards = [];
  const c = found.cvr;
  if (c && c.navn) {
    const owner = norm(c.navn).includes(norm(form.navn).split(" ").pop() || "\u0000");
    cards.push({ kind: "firma", title: c.navn, lines: [c.cvr && `CVR ${c.cvr}`, c.form, c.branche, c.adresse, c.status === "ophørt" ? "Ophørt" : ""].filter(Boolean),
      url: c.url || "", hint: owner ? "Navnet ligner dit" : "", data: { firma: c.navn, cvr: String(c.cvr || ""), firmaAdresse: c.adresse || "", branche: c.branche || "", telefon: c.telefon || "", firmaEmail: c.email || "" } });
  }
  const a = found.adresse;
  if (a && (a.adresse || a.tekst)) {
    const txt = a.adresse || a.tekst;
    cards.push({ kind: "adresse", title: txt, lines: [a.kommune && `${a.kommune} Kommune`].filter(Boolean), url: "", hint: "Officiel adresse (DAWA)",
      data: { adresse: txt, by: a.by || a.postnrnavn || "", postnr: a.postnr || "", lat: a.lat ?? null, lon: a.lon ?? null } });
  }
  return cards;
}

/** Læg de bekræftede kort ind i profilen uden at overskrive noget brugeren selv har skrevet. Ren funktion. */
export function mergeIdentity(profile = {}, form = {}, accepted = []) {
  const p = { ...profile };
  if (clean(form.navn)) p.navn = clean(form.navn);
  for (const c of accepted) for (const [k, v] of Object.entries(c.data || {})) if (v !== "" && v != null && !clean(p[k])) p[k] = v;
  if (clean(form.firma) && !p.firma) p.firma = clean(form.firma);
  if (clean(form.adresse) && !p.adresse) p.adresse = clean(form.adresse);
  return p;
}

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

// ---------------- Post, bank og regninger i mailen ----------------

/** Hvilken slags mail er det? "digitalpost" | "eboks" | "mitdk" | "bank" | "regning" | "". Ren funktion. */
export function classifyMail(m = {}) {
  const from = norm(`${m.from || ""} ${m.from_name || ""}`), subj = norm(m.subject || ""), all = `${from} ${subj}`;
  if (/e-?boks/.test(from) || /ny(t)? (post|brev) i e-?boks/.test(subj)) return "eboks";
  if (/mit\.dk|netcompany/.test(from) || /ny post (pa|i) mit\.dk/.test(subj)) return "mitdk";
  if (/digital ?post|borger\.dk|digst\.dk|nemsms/.test(all) || /du har (modtaget|faet) ny (digital )?post/.test(subj)) return "digitalpost";
  if (/faktura|regning|opkraevning|betalingsservice|indbetalingskort|rykker|at betale/.test(subj)) return "regning";
  if (/\b(bank|nordea|danske ?bank|jyske|sydbank|nykredit|spar ?nord|arbejdernes|lunar|al-?bank|ringkjobing|vestjysk)\b/.test(from)) return "bank";
  return "";
}

export const POST_KINDS = new Set(["digitalpost", "eboks", "mitdk"]);

/** Tæl post og regninger i en liste mails (fra /api/mail/inbox). Ren funktion. */
export function mailSignals(list = []) {
  const out = { post: [], regning: [], bank: [], unread: 0 };
  for (const m of list || []) {
    if (m.unread) out.unread++;
    const k = classifyMail(m);
    if (POST_KINDS.has(k)) out.post.push(m);
    else if (k === "regning") out.regning.push(m);
    else if (k === "bank") out.bank.push(m);
  }
  return out;
}

// ---------------- Kalender ----------------

/** Dagens og morgendagens aftaler, sorteret, med kort tidstekst. events = [{title,start,end,all_day,location}]. Ren funktion. */
export function agenda(events = [], now = new Date()) {
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const day2 = new Date(day0); day2.setDate(day2.getDate() + 2);
  const fmt = (d) => d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
  return (events || [])
    .map((e) => ({ ...e, _s: new Date(e.start), _e: e.end ? new Date(e.end) : null }))
    .filter((e) => !isNaN(e._s) && e._s < day2 && (e._e ? e._e > now : e._s >= day0))
    .sort((a, b) => a._s - b._s)
    .slice(0, 8)
    .map((e) => ({ title: clean(e.title || "Aftale", 80), location: clean(e.location || "", 60),
      when: e.all_day ? "Hele dagen" : fmt(e._s), tomorrow: e._s >= new Date(day0.getTime() + 86400000), now: e._s <= now && (!e._e || e._e > now) }));
}

// ---------------- Status: ét overblik ----------------

/**
 * Overblikket på Status-siden. Ren funktion.
 * in = { tasks, bills, mail:{list,connected}, events, now, prog }
 */
export function statusCards({ tasks = [], bills = [], mail = null, events = [], now = new Date(), prog = null } = {}) {
  const today = new Date(now); today.setHours(23, 59, 59, 999);
  const open = (tasks || []).filter((t) => t && !t.done);
  const late = open.filter((t) => t.due && Date.parse(t.due) < now.getTime());
  const dueToday = open.filter((t) => t.due && Date.parse(t.due) >= now.getTime() && Date.parse(t.due) <= today.getTime());
  const unpaid = (bills || []).filter((b) => b && b.status !== "betalt");
  const iso = now.toISOString().slice(0, 10);
  const billsLate = unpaid.filter((b) => b.forfald && b.forfald < iso);
  const weekIso = new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const billsSoon = unpaid.filter((b) => b.forfald && b.forfald >= iso && b.forfald <= weekIso);
  const sig = mail?.connected && Array.isArray(mail.list) ? mailSignals(mail.list) : null;
  const ag = agenda(events, now);
  const cards = [];
  cards.push({ id: "kalender", icon: "calendar", title: "I dag", go: "indbakke",
    value: ag.filter((a) => !a.tomorrow).length, unit: ag.filter((a) => !a.tomorrow).length === 1 ? "aftale" : "aftaler", items: ag.slice(0, 4).map((a) => `${a.tomorrow ? "I morgen " : ""}${a.when} · ${a.title}`), tone: ag.some((a) => a.now) ? "info" : "" });
  cards.push({ id: "opgaver", icon: "check", title: "Opgaver", go: "tasks", value: dueToday.length + late.length, unit: "i dag",
    items: [...late.map((t) => `Over tid: ${t.title}`), ...dueToday.map((t) => t.title)].slice(0, 4), tone: late.length ? "warn" : "" });
  cards.push({ id: "mail", icon: "mail", title: "Mail", go: "indbakke", value: sig ? sig.unread : null, unit: "ulæste", off: !mail?.connected,
    items: sig ? [...sig.post.slice(0, 2).map((m) => `Post: ${m.subject}`), ...sig.regning.slice(0, 2).map((m) => `Regning: ${m.subject}`)] : [], tone: sig?.post.length ? "info" : "" });
  cards.push({ id: "post", icon: "file", title: "Digital Post", go: "mail", value: sig ? sig.post.length : null, unit: "nye", off: !mail?.connected,
    items: sig ? sig.post.slice(0, 3).map((m) => clean(m.from_name || m.from, 40)) : [], tone: sig?.post.length ? "warn" : "" });
  const sum = unpaid.reduce((a, b) => a + (+b.beloeb || 0), 0);
  cards.push({ id: "regninger", icon: "tag", title: "Regninger", go: "bills", value: unpaid.length, unit: unpaid.length === 1 ? "ubetalt" : "ubetalte", extra: sum ? kr(sum) : "",
    items: [...billsLate.map((b) => `Forfalden: ${b.kreditor}`), ...billsSoon.map((b) => `${b.forfald.slice(8, 10)}/${b.forfald.slice(5, 7)} ${b.kreditor}`)].slice(0, 4), tone: billsLate.length ? "warn" : "" });
  if (prog && !prog.complete) cards.push({ id: "forbind", icon: "spark", title: "Forbindelser", go: "forbind", value: prog.done, unit: `af ${prog.total}`, items: prog.next ? [`Næste: ${prog.next.title}`] : [], tone: "" });
  return cards;
}

/** Én sætning til toppen af Status (og til tale). Ren funktion. */
export function statusLine(cards = []) {
  const by = Object.fromEntries(cards.map((c) => [c.id, c]));
  const bits = [];
  if (by.kalender?.value) bits.push(`${by.kalender.value} ${by.kalender.value === 1 ? "aftale" : "aftaler"} i dag`);
  if (by.opgaver?.value) bits.push(`${by.opgaver.value} ${by.opgaver.value === 1 ? "opgave" : "opgaver"}`);
  if (by.post?.value) bits.push(`${by.post.value} ny Digital Post`);
  if (by.regninger?.items?.some((i) => i.startsWith("Forfalden"))) bits.push("forfaldne regninger");
  if (by.mail?.value) bits.push(`${by.mail.value} ulæste mails`);
  if (!bits.length) return "Alt er roligt – intet der kræver dig lige nu.";
  const last = bits.pop();
  return `Du har ${bits.length ? bits.join(", ") + " og " : ""}${last}.`;
}

export const kr = (n) => (Math.round(+n * 100) / 100).toLocaleString("da-DK", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " kr.";

// ---------------- Hele samtaler (SMS, Messenger, WhatsApp) ----------------

const ME = /^(mig|me|jeg|dig|du|you)$/i;
// "[07.12.26 10:14:02] Navn: tekst" (WhatsApp iOS) · "07/12/2026, 10:14 - Navn: tekst" (WhatsApp Android) · "Navn: tekst" · "10:14 Navn: tekst"
const LINE = /^\s*(?:\[[^\]]{4,30}\]\s*|\d{1,2}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*[-–]?\s*|\d{1,2}[:.]\d{2}\s+)?([^:\n]{1,40}?):\s+(.+)$/;

/**
 * Laver en indsat samtale om til [{who, text}] og finder deltagerne. Linjer uden "Navn:" hører til forrige besked.
 * Ren funktion.
 */
export function parseThread(raw = "") {
  const msgs = [];
  for (const line of String(raw).replace(/\r/g, "").split("\n")) {
    if (!line.trim()) continue;
    const m = line.match(LINE);
    if (m && !/^https?$/i.test(m[1].trim()) && !/\d{3,}/.test(m[1])) msgs.push({ who: m[1].trim().replace(/^[~‎]+/, ""), text: m[2].trim() });
    else if (msgs.length) msgs[msgs.length - 1].text += "\n" + line.trim();
    else msgs.push({ who: "", text: line.trim() });
  }
  const counts = {};
  for (const x of msgs) if (x.who) counts[x.who] = (counts[x.who] || 0) + 1;
  const people = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  return { msgs: msgs.filter((x) => !/^<?(billede|image|media|medier) (udeladt|omitted)>?$/i.test(x.text)), people };
}

/** Gæt hvem af deltagerne der er brugeren ("Mig", "Me", eller navnet fra profilen). Ren funktion. */
export function guessMe(people = [], myName = "") {
  const first = norm(myName).split(" ")[0];
  return people.find((p) => ME.test(p.trim())) || (first && people.find((p) => norm(p).split(" ")[0] === first)) || "";
}

/** Beskeder fra Mac'ens Beskeder (sms_read) → samme form som parseThread, ældste først. Ren funktion. */
export function threadFromMac(messages = [], contactName = "") {
  const msgs = [...(messages || [])].filter((m) => m && m.text).sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .map((m) => ({ who: m.from_me ? "Mig" : (contactName || m.contact || "Dem"), text: String(m.text).trim() }));
  return { msgs, people: [...new Set(msgs.map((m) => m.who))] };
}

/** Brugerens egne beskeder i samtalen – bruges til at lære skrivestilen. Ren funktion. */
export function myLines(thread, me) {
  return (thread?.msgs || []).filter((m) => m.who === me).map((m) => m.text).filter((t) => t.length >= 2 && t.length <= 400);
}

/**
 * Prompt til "gennemgå hele samtalen": kort resumé, hvad der mangler svar på, og tre svarforslag i brugerens stil.
 * Nyeste beskeder vægtes: de sidste ~40 sendes fuldt, ældre forkortes. Ren funktion.
 */
export function buildThreadPrompt({ thread, me = "", intent = "", tone = "venlig", examples = [], name = "" }) {
  const msgs = thread?.msgs || [];
  const keep = msgs.slice(-40), older = msgs.slice(0, -40);
  const line = (m) => `${m.who === me ? "MIG" : (m.who || "?")}: ${m.text.slice(0, 500)}`;
  let convo = keep.map(line).join("\n");
  if (older.length) convo = `(${older.length} ældre beskeder, forkortet)\n` + older.slice(-20).map((m) => line({ ...m, text: m.text.slice(0, 80) })).join("\n") + "\n…\n" + convo;
  const own = [...new Set([...examples.slice(-4), ...myLines(thread, me).slice(-6)])];   // gemte eksempler + de nyeste egne i samtalen
  const sys = [
    `Du hjælper brugeren${name ? ` (${name})` : ""} med en samtale. Linjer med MIG er brugerens egne beskeder.`,
    `Tone i forslagene: ${tone}. Skriv som en rigtig besked, på dansk, i brugerens egen stil.`,
    "Opfind aldrig priser, datoer, aftaler eller løfter, som ikke står i samtalen eller i brugerens ønske.",
    "Svar KUN med JSON: {\"resume\":\"2-3 sætninger om hvad samtalen handler om\",\"aabent\":[\"spørgsmål eller aftaler der mangler svar\"],\"stemning\":\"kort\",\"replies\":[\"…\",\"…\",\"…\"]} – tre forskellige svarforslag til den sidste besked, kortest først.",
  ];
  if (own.length) sys.push("Sådan skriver brugeren (efterlign længde, ordvalg, emojis og tegnsætning – ikke indhold):\n" + own.map((e) => `- ${e.slice(0, 200)}`).join("\n"));
  const user = [`Samtalen:\n"""${convo.slice(-9000)}"""`];
  if (String(intent).trim()) user.push(`Det vil jeg gerne svare (indhold): ${String(intent).trim().slice(0, 600)}`);
  return [{ role: "system", content: sys.join("\n") }, { role: "user", content: user.join("\n\n") }];
}

/** Læs svaret fra buildThreadPrompt. Ren funktion. */
export function parseThreadAnswer(text = "") {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      return { resume: clean(j.resume, 600), aabent: (j.aabent || []).map((x) => clean(x, 200)).filter(Boolean).slice(0, 5),
        stemning: clean(j.stemning, 60), replies: (j.replies || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3) };
    } catch {}
  }
  return { resume: "", aabent: [], stemning: "", replies: String(text).trim() ? [String(text).trim()] : [] };
}

// ---------------- Forbindelser (MCP) ----------------

/** Katalogets punkter grupperet, med det der allerede er forbundet markeret. Ren funktion. */
export function catalogView(items = [], conns = []) {
  const groups = {};
  for (const it of items) {
    const mine = conns.filter((c) => c.kind === it.kind);
    (groups[it.group] ||= []).push({ ...it, connected: mine.length > 0 && it.kind !== "custom", conns: mine });
  }
  return Object.entries(groups).map(([group, list]) => ({ group, list }));
}

/** Læs svaret fra login-turen (?forbundet=gmail eller ?forbind_fejl=…) og lav en besked. Ren funktion. */
export function returnNote(search = "", names = {}) {
  const q = new URLSearchParams(search || "");
  if (q.get("forbind_fejl")) return { ok: false, text: `Forbindelsen lykkedes ikke: ${q.get("forbind_fejl")}`, kind: q.get("forbundet") || "" };
  const k = q.get("forbundet");
  if (k) return { ok: true, text: `${names[k] || k} er forbundet`, kind: k };
  return null;
}

/** Trinnet en forbindelse hører til (så guiden åbner det rigtige sted efter login). Ren funktion. */
export const stepOfKind = (kind) => ({ gmail: "mail", gcal: "kalender", bank: "bank" }[kind] || "flere");
