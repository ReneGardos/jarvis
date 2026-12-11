// Indstillinger: oversigt med emner, en kort status pr. emne og søgning. Rene funktioner (ingen DOM) – visningen ligger i app.js (renderMore).

/** Emnerne i den rækkefølge, de vises. words = ekstra søgeord ud over teksten på siden. */
export const SECTIONS = [
  { id: "konti", group: "Dig og dine konti", title: "Konti og forbindelser", icon: "key", words: "google gmail microsoft outlook hotmail github mail icloud bank mac login log ind forbind konto" },
  { id: "mig", group: "Dig og dine konti", title: "Om dig og hukommelse", icon: "user", words: "navn firma profil hukommelse husk viden træn lær" },
  { id: "assistent", group: "Jarvis", title: "Din assistent", icon: "spark", words: "navn personlighed stil tone sprog instruktioner friday atlas nova identitet" },
  { id: "ai", group: "Jarvis", title: "AI-hjerne", icon: "brain", words: "server lokal model groq egen ai webgpu hjerne tokens chatten søg nettet analyse tænk grundigt" },
  { id: "stemme", group: "Jarvis", title: "Stemme og tale", icon: "mic", words: "stemme egen stemme sprog whisper tale oplæsning dansk engelsk" },
  { id: "udseende", group: "Jarvis", title: "Udseende", icon: "eye", words: "tema farve bevægelse animation holo guld" },
  { id: "data", group: "System", title: "Data og backup", icon: "lock", words: "backup eksport import slet privatliv installér hjemmeskærm" },
  { id: "avanceret", group: "System", title: "Avanceret", icon: "cpu", words: "selvredigering self-edit cvr virksomhed version opdatering" },
];

export const SECTION_IDS = SECTIONS.map((s) => s.id);

/** Grupper til oversigten: [{ group, items: [...] }]. */
export function sectionGroups() {
  const out = [];
  for (const s of SECTIONS) {
    let g = out.find((x) => x.group === s.group);
    if (!g) out.push((g = { group: s.group, items: [] }));
    g.items.push(s);
  }
  return out;
}

import { summary as personaSummary } from "./persona.js";

const LANG = { da: "Dansk", en: "English" };

function dato(ts) {
  try { return new Date(ts).toLocaleDateString("da-DK", { day: "numeric", month: "short" }); } catch { return ""; }
}

/**
 * Den korte status under hvert emne.
 * ctx: { settings, memories, knowledge, mode, themeName, version, loggedIn, accounts: [navne] | null }
 */
export function sectionSummary(id, ctx = {}) {
  const st = ctx.settings || {}, prof = st.profile || {};
  switch (id) {
    case "konti":
      if (!ctx.loggedIn) return "Log ind for at forbinde Google, Microsoft og GitHub";
      if (ctx.accounts == null) return "Henter…";
      return ctx.accounts.length ? `Forbundet: ${ctx.accounts.join(", ")}` : "Ingen konti forbundet endnu";
    case "mig": {
      const n = (ctx.memories || []).length, k = (ctx.knowledge || []).filter((x) => x.kind !== "seed").length;
      const who = prof.navn ? prof.navn + (prof.firma ? " · " + prof.firma : "") : "Fortæl Jarvis hvem du er";
      return `${who} · ${n} ${n === 1 ? "minde" : "minder"}${k ? ` · ${k} egne fakta` : ""}`;
    }
    case "assistent": return personaSummary(st.assistantName, st.assistant || {});
    case "ai": return ctx.mode === "local" ? "Lokal model på enheden – privat og offline" : "Server – klar med det samme";
    case "stemme": return `${LANG[st.lang] || "Dansk"} · ${st.whisper ? String(st.whisper).replace(/^Xenova\/whisper-/, "Whisper ") : "Whisper base"}`;
    case "udseende": return ctx.themeName ? `Tema: ${ctx.themeName}` : "Tema og bevægelse";
    case "data": return st.lastBackup ? `Seneste backup: ${dato(st.lastBackup)}` : "Ingen backup endnu – tag en nu";
    case "avanceret": return `${ctx.version ? `Version v${ctx.version} · ` : ctx.version === undefined ? "Version … · " : ""}selvredigering · CVR-opslag`;
    default: return "";
  }
}

/** Emner der matcher søgningen. texts = { id: synlig tekst på emnets side } (fra DOM). Tom søgning → alle. */
export function matchSections(q = "", texts = {}) {
  const words = String(q || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return SECTION_IDS.slice();
  return SECTIONS.filter((s) => {
    const hay = `${s.title} ${s.words} ${texts[s.id] || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).map((s) => s.id);
}

/** Hvilket emne skal åbnes? Ugyldigt → oversigten (""), men på bred skærm altid et emne. */
export function pickSection(want = "", { wide = false } = {}) {
  if (SECTION_IDS.includes(want)) return want;
  return wide ? SECTION_IDS[0] : "";
}
