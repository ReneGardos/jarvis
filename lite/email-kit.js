// Fælles mail-logik for hele Jarvis (rene funktioner – testes i tests/emailkit.test.js).
// Samme adressekontrol som serverens email_service.py: gyldig adresse, dubletter fjernes (også på tværs af Til/CC/BCC),
// højst 50 modtagere. Kontaktforslag samles fra Firma (kunder, medarbejdere, firmaer), ejendommenes lejere, leads,
// jobsøgning, betroede kontakter og senest brugte modtagere.

const LOCAL = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*";
const LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?`;
export const EMAIL_RX = new RegExp(String.raw`^${LOCAL}@(?:${LABEL}\.)+\p{L}{2,24}$`, "u");
export const MAX_RECIPIENTS = 50;

/** Er det en gyldig mailadresse? */
export function isValidEmail(a) {
  const s = String(a ?? "").trim();
  return s.length >= 3 && s.length <= 254 && s.split("@")[0].length <= 64 && EMAIL_RX.test(s);
}

/** Mellemrum væk, domænet med små bogstaver (lokaldelen bevares). */
export function normalizeEmail(a) {
  const s = String(a ?? "").trim().replace(/^mailto:/i, "");
  const i = s.lastIndexOf("@");
  return i < 0 ? s : s.slice(0, i) + "@" + s.slice(i + 1).toLowerCase();
}

/** Hvorfor er adressen ugyldig? Kort dansk tekst – eller "" når den er i orden. */
export function emailProblem(a) {
  const s = String(a ?? "").trim();
  if (!s) return "";
  if (/\s/.test(s)) return "Mailadressen må ikke indeholde mellemrum";
  const at = (s.match(/@/g) || []).length;
  if (at === 0) return "Mangler @ – fx navn@firma.dk";
  if (at > 1) return "Der må kun være ét @";
  const [local, dom] = s.split("@");
  if (!local) return "Mangler navnet før @";
  if (!dom || !dom.includes(".")) return "Mangler domænet efter @ – fx firma.dk";
  if (/\.\./.test(s) || /^\.|\.$/.test(local)) return "Mailadressen har to punktummer i træk eller et punktum i en ende";
  return isValidEmail(s) ? "" : "Mailadressen ser ikke gyldig ud";
}

/** "Lone <lone@x.dk>; ole@y.dk\nkim@z.dk" → [{name, email}]. Tom/ugyldig tekst giver email = teksten (så den kan vises som fejl). */
export function parseAddresses(text) {
  const out = [];
  const parts = String(Array.isArray(text) ? text.join(",") : text ?? "").split(/[,;\n\r]+/);
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    const m = p.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
    if (m) out.push({ name: m[1].trim(), email: normalizeEmail(m[2]) });
    else out.push({ name: "", email: normalizeEmail(p) });
  }
  return out;
}

/** Kontrol af alle modtagerfelter – samme regler som serveren. */
export function checkRecipients({ to = [], cc = [], bcc = [] } = {}) {
  const res = { to: [], cc: [], bcc: [], invalid: [], duplicates: [], errors: [] };
  const seen = new Set();
  for (const key of ["to", "cc", "bcc"]) {
    const vals = { to, cc, bcc }[key];
    for (const { email } of parseAddresses(Array.isArray(vals) ? vals : [vals])) {
      if (!isValidEmail(email)) { res.invalid.push(email); continue; }
      const k = email.toLowerCase();
      if (seen.has(k)) { res.duplicates.push(email); continue; }
      seen.add(k); res[key].push(email);
    }
  }
  if (res.invalid.length) res.errors.push(`Ugyldig mailadresse: ${res.invalid.slice(0, 5).join(", ")}`);
  if (!res.to.length) res.errors.push("Mangler modtager");
  if (res.to.length + res.cc.length + res.bcc.length > MAX_RECIPIENTS) res.errors.push(`Højst ${MAX_RECIPIENTS} modtagere i én mail`);
  res.ok = !res.errors.length;
  return res;
}

/** Alle mailadresser i en tekst (opgaver, noter, beskeder). Unikke, i rækkefølge. */
export function emailsInText(text) {
  const rx = /[A-Za-z0-9._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,24}/gu;
  const seen = new Set(), out = [];
  for (const m of String(text ?? "").matchAll(rx)) {
    const e = normalizeEmail(m[0].replace(/[.,;:]+$/, ""));
    if (isValidEmail(e) && !seen.has(e.toLowerCase())) { seen.add(e.toLowerCase()); out.push(e); }
  }
  return out;
}

const firstName = (s) => String(s || "").trim();

/** Alle kendte kontakter med mail fra appens data. Dubletter (samme adresse) slås sammen; senest brugte øverst. */
export function gatherContacts(state = {}) {
  const map = new Map();
  const add = (email, name, source) => {
    const e = normalizeEmail(email);
    if (!isValidEmail(e)) return;
    const k = e.toLowerCase(), cur = map.get(k);
    if (cur) { if (!cur.name && name) cur.name = firstName(name); if (!cur.sources.includes(source)) cur.sources.push(source); return; }
    map.set(k, { email: e, name: firstName(name), sources: [source], used: 0, at: 0 });
  };
  const b = state.business || {};
  for (const c of b.customers || []) add(c.email, c.kontakt || c.navn, "Kunde");
  for (const c of b.employees || []) add(c.email, c.navn, "Medarbejder");
  for (const c of b.companies || []) add(c.email, c.navn, "Firma");
  for (const e of Array.isArray(state.estates) ? state.estates : state.estates?.list || []) {
    for (const i of e?.indtaegter || []) add(i.email, i.lejer || i.navn, "Lejer");
  }
  const s = state.settings || {};
  for (const l of s.leads?.list || []) add(l.email, l.navn, "Lead");
  for (const j of Array.isArray(state.ansog) ? state.ansog : []) add(j.email, j.virksomhed, "Jobsøgning");
  for (const t of s.companyAgents?.trusted || s.company?.trusted || []) add(t, "", "Betroet");
  for (const r of s.mailRecents || []) {
    add(r.email, r.name, "Senest brugt");
    const c = map.get(normalizeEmail(r.email).toLowerCase());
    if (c) { c.used = r.n || 1; c.at = r.at || 0; }
  }
  return [...map.values()].sort((a, c) => (c.at - a.at) || (c.used - a.used) || a.email.localeCompare(c.email));
}

/** Forslag til et felt. Brugt for nylig og navn/adresse der STARTER med det skrevne kommer først. */
export function suggestContacts(query, contacts = [], { limit = 6, exclude = [] } = {}) {
  const q = String(query ?? "").trim().toLowerCase();
  const ex = new Set(exclude.map((x) => String(x).toLowerCase()));
  const pool = contacts.filter((c) => !ex.has(c.email.toLowerCase()));
  if (!q) return pool.filter((c) => c.at).slice(0, limit);
  const score = (c) => {
    const e = c.email.toLowerCase(), n = (c.name || "").toLowerCase();
    let s = 0;
    if (e.startsWith(q)) s += 6; else if (e.includes(q)) s += 2;
    if (n.startsWith(q)) s += 6; else if (n.split(/\s+/).some((w) => w.startsWith(q))) s += 4; else if (n.includes(q)) s += 1;
    if (!s) return 0;
    return s + (c.at ? 3 : 0) + Math.min(2, c.used || 0);
  };
  return pool.map((c) => [score(c), c]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, c]) => c);
}

/** Husk modtagere efter afsendelse (højst 40, nyeste først). Ændrer settings. */
export function rememberRecipients(settings, emails, names = {}, now = Date.now()) {
  const list = Array.isArray(settings.mailRecents) ? settings.mailRecents : [];
  for (const raw of emails) {
    const e = normalizeEmail(raw);
    if (!isValidEmail(e)) continue;
    const i = list.findIndex((r) => r.email.toLowerCase() === e.toLowerCase());
    const prev = i >= 0 ? list.splice(i, 1)[0] : { email: e, name: names[e] || "", n: 0 };
    list.unshift({ ...prev, name: prev.name || names[e] || "", n: (prev.n || 0) + 1, at: now });
  }
  settings.mailRecents = list.slice(0, 40);
  return settings.mailRecents;
}

/** Findes adressen allerede hos en anden kontakt? (dubletter i kunder/medarbejdere). */
export function contactWithEmail(email, contacts = []) {
  const e = normalizeEmail(email).toLowerCase();
  return e ? contacts.find((c) => c.email.toLowerCase() === e) || null : null;
}

/** "Lone Jensen <lone@x.dk>" eller bare adressen. */
export const labelOf = (c) => (c?.name ? `${c.name} <${c.email}>` : c?.email || "");

/** Kort status-tekst efter afsendelse fra serverens svar. */
export function deliveryText(r = {}, to = []) {
  const who = to.length > 2 ? `${to.slice(0, 2).join(", ")} og ${to.length - 2} til` : to.join(" og ");
  if (r.note) return r.note;
  if (r.draft || r.status === "draft") return `Gemt som kladde${r.account ? ` i ${r.account}` : ""}`;
  return `Sendt til ${who}${r.account ? ` fra ${r.account}` : ""}`;
}
