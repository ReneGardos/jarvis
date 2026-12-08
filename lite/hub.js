// Personlig hub: én indbakke og én kalender på tværs af alle konti. Rene funktioner (ingen DOM) – UI i hub-ui.js.
// Data kommer fra serveren: GET /api/hub/inbox → { accounts, messages }, GET /api/hub/agenda → { calendars, events }.

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "12.05", "i går", "fre." eller "3. dec." – som en mail-app. Ren funktion. */
export function mailWhen(iso, now = new Date()) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return "";
  const today = dayKey(now), y = new Date(now); y.setDate(y.getDate() - 1);
  if (dayKey(d) === today) return `${pad(d.getHours())}.${pad(d.getMinutes())}`;
  if (dayKey(d) === dayKey(y)) return "i går";
  if (now - d < 6 * 86400000 && d < now) return d.toLocaleDateString("da-DK", { weekday: "short" });
  return d.toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}

/** Filtrér indbakken på konto (source) og/eller ulæste. Ren funktion. */
export function filterMail(messages = [], { source = "", unread = false } = {}) {
  return (messages || []).filter((m) => (!source || m.source === source) && (!unread || m.unread));
}

/** Konto-chips: "Alle" + én pr. konto med antal ulæste. Konti med fejl får fejlteksten. Ren funktion. */
export function accountChips(accounts = [], messages = []) {
  const unread = (src) => (messages || []).filter((m) => m.source === src && m.unread).length;
  return [{ source: "", label: "Alle", unread: (messages || []).filter((m) => m.unread).length, error: "" },
    ...(accounts || []).map((a) => ({ source: a.source, label: short(a.account) || (a.kind === "gmail" ? "Gmail" : "Mail"), unread: unread(a.source), error: a.error || "", kind: a.kind }))];
}
const short = (email = "") => String(email).replace(/^(.{1,18}).*(@.*)$/, (m, a, b) => (m.length > 26 ? a + "…" + b : m));

/** Aftaler grupperet pr. dag: [{ label: "I dag"|"I morgen"|"tirsdag 9. dec.", items: [{time, title, …}] }]. Ren funktion. */
export function agendaDays(events = [], now = new Date()) {
  const today = dayKey(now), t = new Date(now); t.setDate(t.getDate() + 1);
  const tomorrow = dayKey(t);
  const groups = new Map();
  for (const e of events || []) {
    const allDay = !!e.all_day || /^\d{4}-\d{2}-\d{2}$/.test(String(e.start || ""));
    const s = allDay ? new Date(String(e.start).slice(0, 10) + "T00:00:00") : new Date(e.start);
    if (isNaN(s)) continue;
    const end = e.end ? new Date(allDay ? String(e.end).slice(0, 10) + "T00:00:00" : e.end) : null;
    if (!allDay && (end ? end <= now : s < now - 3600000)) continue;      // overståede aftaler skjules
    const k = dayKey(s);
    const label = k === today ? "I dag" : k === tomorrow ? "I morgen" : s.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "short" });
    if (!groups.has(k)) groups.set(k, { key: k, label, items: [] });
    groups.get(k).items.push({ ...e, allDay, time: allDay ? "Hele dagen" : `${pad(s.getHours())}.${pad(s.getMinutes())}`,
      now: !allDay && s <= now && (!end || end > now) });
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key)).map((g) => ({ ...g, items: g.items.sort((a, b) => (a.allDay === b.allDay ? String(a.start).localeCompare(String(b.start)) : a.allDay ? -1 : 1)) }));
}

/** Kort tekst til chatten (AI'en): de nyeste mails fra alle konti. Ren funktion. */
export function inboxForChat(data, { max = 15 } = {}) {
  const msgs = (data?.messages || []).slice(0, max);
  const errs = (data?.accounts || []).filter((a) => a.error).map((a) => `${a.account}: ${a.error}`);
  if (!msgs.length) return (data?.accounts || []).length ? `Ingen mails fundet.${errs.length ? " Fejl: " + errs.join("; ") : ""}` : "Ingen mailkonti er forbundet.";
  return msgs.map((m) => `- ${m.unread ? "[ulæst] " : ""}${m.date ? String(m.date).slice(0, 16).replace("T", " ") : ""} · ${m.account} · fra ${m.from_name || m.from}: ${m.subject}${m.snippet ? " – " + m.snippet.slice(0, 120) : ""}`).join("\n")
    + (errs.length ? `\n(Kunne ikke hente: ${errs.join("; ")})` : "");
}

/** Kort tekst til chatten: aftaler pr. dag. Ren funktion. */
export function agendaForChat(data, now = new Date()) {
  const days = agendaDays(data?.events || [], now);
  const errs = (data?.calendars || []).filter((c) => c.error).map((c) => `${c.account}: ${c.error}`);
  if (!days.length) return `Ingen aftaler i perioden.${errs.length ? " (Kunne ikke hente: " + errs.join("; ") + ")" : ""}`;
  return days.map((d) => `${d.label}:\n` + d.items.map((e) => `- ${e.time} ${e.title}${e.location ? " (" + e.location + ")" : ""}${e.account ? " · " + e.account : ""}`).join("\n")).join("\n")
    + (errs.length ? `\n(Kunne ikke hente: ${errs.join("; ")})` : "");
}

/** Mailudbydere, der forbindes med adgangskode (ikke Google – den har ét login). */
export const MAIL_PROVIDERS = [
  { id: "icloud", label: "iCloud", help: "Lav en app-specifik adgangskode på account.apple.com → Log ind og sikkerhed", url: "https://account.apple.com" },
  { id: "outlook", label: "Outlook / Hotmail", help: "Virker kun, hvis adgangskode-login (IMAP) er tilladt på kontoen – Microsoft har slået det fra for mange konti", url: "https://account.microsoft.com/security" },
  { id: "onecom", label: "one.com", help: "Din almindelige mailadgangskode", url: "" },
  { id: "simply", label: "Simply.com", help: "Din almindelige mailadgangskode", url: "" },
  { id: "custom", label: "Anden udbyder", help: "Skriv IMAP-serverens adresse (port 993)", url: "" },
];
