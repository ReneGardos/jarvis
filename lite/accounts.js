// Konti: Google, GitHub, bank og andre tjenester forbundet med ét login. Rene funktioner (ingen DOM) – UI i connections-ui.js.
// Serveren (backend/app/services/connect.py) holder tokens krypteret; appen ser kun navn, konto og antal værktøjer.

export const SERVICE_SHORT = { gmail: "Gmail", gcal: "Kalender", gdrive: "Drive", gpeople: "Kontakter", github: "GitHub", bank: "Bank", outlook: "Outlook-mail · Kalender", notion: "Notion", slack: "Slack", dropbox: "Dropbox" };
const GOOGLE = ["gmail", "gcal", "gdrive", "gpeople"];

/**
 * Saml forbindelserne pr. konto: én Google-konto = én linje med sine tjenester. Returnerer
 * [{ key, provider: "google"|"github"|"bank"|"other", title, services: [..], ids: [..], status: "ok"|"error", error }].
 */
export function groupAccounts(conns = []) {
  const out = new Map();
  for (const c of conns || []) {
    const provider = GOOGLE.includes(c.kind) ? "google" : c.kind === "github" ? "github" : c.kind === "bank" ? "bank" : c.kind === "imap" ? "mail" : c.kind === "outlook" ? "microsoft" : "other";
    const key = provider === "google" ? `google:${c.account || c.id}` : `${provider}:${c.account || c.id}`;
    const g = out.get(key) || { key, provider, title: "", services: [], ids: [], status: "ok", error: "" };
    g.title = provider === "google" || provider === "mail" || provider === "microsoft" ? (c.account || c.name || "Mail") : provider === "github" ? (c.account ? `GitHub – ${c.account}` : "GitHub") : c.name || c.kind;
    g.services.push(provider === "other" ? (SERVICE_SHORT[c.kind] && c.via === "composio" ? SERVICE_SHORT[c.kind] : c.tools ? `${c.tools} værktøjer` : c.host || "") : provider === "bank" ? (c.detail || "Bank") : provider === "mail" ? `Mail${c.detail ? " · " + c.detail : ""}` : SERVICE_SHORT[c.kind] || c.kind);
    g.ids.push(c.id);
    if (c.status && c.status !== "ok") { g.status = "error"; g.error = c.error || "Forbindelsen virker ikke – log ind igen"; }
    out.set(key, g);
  }
  const order = { google: 0, microsoft: 1, mail: 2, github: 3, bank: 4, other: 5 };
  return [...out.values()].map((g) => ({ ...g, services: g.services.filter(Boolean) })).sort((a, b) => order[a.provider] - order[b.provider] || a.title.localeCompare(b.title, "da"));
}

/** Knapperne "Tilføj …" ud fra serverens katalog. ready=false → ejeren skal slå tjenesten til først. */
export function addButtons(catalog = [], { owner = false, composio = false } = {}) {
  const by = Object.fromEntries((catalog || []).map((c) => [c.kind, c]));
  const out = [];
  const setupOf = (c, own) => (c?.ready ? "" : owner ? own : "ask");
  if (by.google) out.push({ kind: "google", label: "Tilføj Google-konto", sub: by.google.via === "composio" ? "Log ind hos Google – Gmail og Kalender" : "Log ind hos Google – Gmail, Kalender, Drive og Kontakter", ready: !!by.google.ready, setup: setupOf(by.google, "google") });
  if (by.microsoft) out.push({ kind: "microsoft", label: "Tilføj Outlook / Microsoft", sub: "Log ind hos Microsoft – mail og kalender", ready: !!by.microsoft.ready, setup: setupOf(by.microsoft, "microsoft") });
  if ((catalog || []).length) out.push({ kind: "imap", label: "Tilføj anden mail", sub: "iCloud, Outlook, one.com … med adgangskode", ready: true, setup: "", form: "imap" });
  if (by.github) out.push({ kind: "github", label: "Log ind med GitHub", sub: "Issues, pull requests og kode", ready: !!by.github.ready, setup: setupOf(by.github, "github") });
  for (const k of ["notion", "slack", "dropbox"]) if (by[k]?.ready && composio) out.push({ kind: k, label: `Forbind ${by[k].name}`, sub: by[k].about || "", ready: true, setup: "", small: true });
  if (by.bank) out.push({ kind: "bank", label: "Tilføj bank", sub: "Saldo og posteringer – du godkender med MitID", ready: !!by.bank.ready, setup: !by.bank.ready ? (owner ? "bank" : "ask") : "", go: "forbind" });
  return out;
}

/** Beskeden, når man kommer tilbage fra login: ?forbundet=google&konto=…&mangler=… eller ?forbind_fejl=… Ren funktion. */
export function accountReturn(search = "") {
  const q = new URLSearchParams(search || "");
  const err = q.get("forbind_fejl");
  if (err) return { ok: false, text: `Forbindelsen lykkedes ikke: ${err}` };
  const k = q.get("forbundet");
  if (!k) return null;
  const who = q.get("konto"), miss = q.get("mangler");
  const name = k === "google" ? "Google-kontoen" : k === "microsoft" ? "Microsoft-kontoen" : SERVICE_SHORT[k] || k;
  return { ok: true, kind: k, text: `${name}${who ? ` ${who}` : ""} er forbundet${miss ? ` – men ${miss} svarede ikke (er den slået til i Google Cloud?)` : ""}`, partial: !!miss };
}

/** Det, chatten får at vide om kontiene (kort): "Google rene@gmail.com (Gmail, Kalender …); GitHub ReneGardos". */
export function accountsLine(conns = []) {
  return groupAccounts(conns).filter((g) => g.status === "ok").map((g) => `${g.title}${g.provider === "google" ? ` (${g.services.join(", ")})` : ""}`).join("; ");
}

const TILE = {
  google: { title: "Google", ic: "G", what: "Gmail, Kalender, Drive og Kontakter" },
  microsoft: { title: "Microsoft", ic: "M", what: "Outlook, Hotmail og Office 365 – mail og kalender" },
  github: { title: "GitHub", ic: "GH", what: "Kode, issues og pull requests" },
};

/**
 * Ét kort pr. stor tjeneste (Google, Microsoft, GitHub) med tydelig status og én handling.
 * state: "ok" (mindst én konto forbundet), "ready" (log ind), "setup" (ejeren slår til én gang), "ask" (ejeren skal slå til).
 * action.kind: "login" | "setup" | "gh-app" | null. Ren funktion.
 */
export function serviceTiles(conns = [], catalog = [], { owner = false } = {}) {
  const by = Object.fromEntries((catalog || []).map((c) => [c.kind, c]));
  const groups = groupAccounts(conns);
  return ["google", "microsoft", "github"].filter((k) => by[k]).map((kind) => {
    const t = TILE[kind], ready = !!by[kind].ready, mine = groups.filter((g) => g.provider === kind);
    const bad = mine.find((g) => g.status === "error");
    let state, line, action;
    if (mine.length) {
      state = bad ? "error" : "ok";
      line = bad ? bad.error : `Forbundet · ${mine.map((g) => g.title.replace(/^GitHub – /, "")).join(", ")}`;
      action = ready ? { kind: "login", label: bad ? "Log ind igen" : "Tilføj konto" } : null;
    } else if (ready) {
      state = "ready"; line = `Klar – log ind hos ${t.title} og tryk Tillad`; action = { kind: "login", label: "Log ind" };
    } else if (owner) {
      state = "setup";
      line = kind === "github" ? "Ét tryk opretter Jarvis' egen GitHub-app – derefter log ind" : "Skal slås til én gang (ca. 5 min) – vejledning herunder";
      action = { kind: kind === "github" ? "gh-app" : "setup", label: "Slå til" };
    } else {
      state = "ask"; line = "Ejeren af Jarvis skal slå det til først"; action = null;
    }
    return { kind, title: t.title, ic: t.ic, what: t.what, state, line, action, accounts: mine };
  });
}
