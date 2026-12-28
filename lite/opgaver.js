// Opgaver: rene funktioner til siden Opgaver og til godkendelser. Uden DOM, så de kan testes.

const AKTION = { board_post: "Skriv på tavlen", notify_user: "Send dig en besked", team_delegate: "Giv opgaven videre", task_update: "Ret en opgave", fs_write: "Gem en fil" };
const FELTER = ["tekst", "text", "title", "titel", "navn", "opgave", "beskrivelse", "emne", "subject", "path", "to", "url"];

/** Markdown → almindelig tekst. */
export const plain = (t) => String(t ?? "").replace(/```\w*\n?|`/g, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s{0,3}(#{1,6}|>)\s*/gm, "")
  .replace(/\*\*([\s\S]+?)\*\*/g, "$1").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

/** Hvad vil agenten? Ældre godkendelser gemte rå kode som navn({'felt': …}); de skrives om her. */
export function approvalText(a = {}) {
  const s = String(a.summary || "").trim(), raw = !s || (a.tool && s.startsWith(`${a.tool}(`)) || /^\w+\(\{/.test(s);
  if (!raw) return plain(s);
  const args = a.args && typeof a.args === "object" ? a.args : {}, tool = String(a.tool || s.split("(")[0] || "handling");
  const navn = AKTION[tool] || tool.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const v = FELTER.map((f) => args[f]).find((x) => typeof x === "string" && x.trim());
  return v ? `${navn}: ${plain(v).replace(/\n/g, " ")}` : navn;
}

export const PRIO = [[1, "Høj"], [2, "Normal"], [3, "Lav"]];
export const prioNavn = (p) => (PRIO.find(([n]) => n === +p) || PRIO[1])[1];

/** Frist fra et hurtigvalg. "i dag" bliver kl. 17, eller om en time, når klokken er over 16. */
export function hurtigFrist(valg, now = new Date()) {
  const d = new Date(now.getTime());
  if (valg === "idag") { if (d.getHours() >= 16) d.setHours(d.getHours() + 1, d.getMinutes(), 0, 0); else d.setHours(17, 0, 0, 0); return d; }
  if (valg === "imorgen") { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; }
  if (valg === "uge") { d.setDate(d.getDate() + 7); d.setHours(9, 0, 0, 0); return d; }
  return null;
}

/** "I dag kl. 17.00", "I morgen kl. 9.00", "I går …" eller "man. 4. jan. kl. 9.00". */
export function fristTekst(due, now = new Date()) {
  const d = new Date(due); if (isNaN(d)) return "";
  const dag = (x) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5, n = dag(d) - dag(now);
  const navn = n === 0 ? "I dag" : n === 1 ? "I morgen" : n === -1 ? "I går"
    : d.toLocaleDateString("da-DK", { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
  return `${navn} kl. ${d.getHours()}.${String(d.getMinutes()).padStart(2, "0")}`;
}
