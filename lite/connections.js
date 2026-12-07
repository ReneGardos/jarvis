// Forbindelser under Indstillinger: mail, GitHub (selvudvikling) og Mac – status og næste skridt.
// Rene funktioner (testes i node). Visningen ligger i connections-ui.js.

export const JARVIS_REPO = "ReneGardos/jarvis";

/** GitHub-status → hvad kortet skal vise. */
export function githubRow(gh, { owner = false, repo = JARVIS_REPO } = {}) {
  const base = { id: "github", title: "GitHub", sub: "Så Jarvis kan ændre sin egen kode (Udvikling)" };
  if (!owner) return null;                                   // kun ejeren kan forbinde Jarvis' egen kode
  if (!gh) return { ...base, state: "unknown", detail: "Kunne ikke hente status", action: { kind: "gh-connect", label: "Forbind GitHub" } };
  if (gh.connected && (gh.repos || []).includes(repo)) {
    return { ...base, state: "ok", detail: `Forbundet${gh.account ? " · " + gh.account : ""} – Jarvis kan ændre sig selv`,
      action: { kind: "go", page: "dev", label: "Åbn Udvikling" }, manage: gh.manage_url || null };
  }
  if (gh.installed) {
    return { ...base, state: "warn", detail: `Mangler adgang til ${repo}`, action: { kind: "link", url: gh.manage_url, label: "Giv adgang" } };
  }
  if (gh.app) return { ...base, state: "warn", detail: "Appen er oprettet – mangler at blive installeret", action: { kind: "link", url: gh.manage_url, label: "Installér på GitHub" } };
  return { ...base, state: "off", detail: "Ikke forbundet", action: { kind: "gh-connect", label: "Forbind GitHub" } };
}

/** Mail-status → række. */
export function mailRow(m) {
  const base = { id: "mail", title: "Mail", sub: "Læs, besvar og send fra Jarvis" };
  if (!m) return { ...base, state: "unknown", detail: "Kunne ikke hente status", action: { kind: "go", page: "mail", label: "Åbn Mail" } };
  if (m.connected) return { ...base, state: "ok", detail: `Forbundet${m.email ? " · " + m.email : ""}`, action: { kind: "go", page: "mail", label: "Åbn" } };
  return { ...base, state: "off", detail: "Ikke forbundet", action: { kind: "go", page: "mail", label: "Forbind mail" } };
}

/** Mac-status → række. */
export function macRow(list) {
  const base = { id: "mac", title: "Mac", sub: "Styr computeren, SMS og hjemmet via Jarvis til Mac" };
  if (!Array.isArray(list)) return { ...base, state: "unknown", detail: "Kunne ikke hente status", action: { kind: "go", page: "computer", label: "Åbn" } };
  const act = list.filter((d) => d.status === "active");
  const on = act.find((d) => d.online);
  if (on) return { ...base, state: "ok", detail: `Online · ${on.name}`, action: { kind: "go", page: "computer", label: "Åbn" } };
  if (act.length) return { ...base, state: "warn", detail: `${act[0].name} er offline`, action: { kind: "go", page: "computer", label: "Se hvorfor" } };
  return { ...base, state: "off", detail: "Ikke forbundet", action: { kind: "go", page: "computer", label: "Forbind Mac" } };
}

/** Alle rækker i den rækkefølge, de vises. */
export function connectionRows({ mail, gh, devices, owner = false, repo = JARVIS_REPO } = {}) {
  return [mailRow(mail), githubRow(gh, { owner, repo }), macRow(devices)].filter(Boolean);
}
