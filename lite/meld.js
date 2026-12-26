// Feedback på Jarvis: logikken uden DOM (test: tests/meld.test.js). UI'et ligger i meld-ui.js, serveren i routes/feedback.py.
export const KINDS = { fejl: ["Noget virker ikke", "bug"], ide: ["Det kunne være bedre", "spark"], ros: ["Det her er godt", "thumb"] };
export const KIND_SHORT = { fejl: "Fejl", ide: "Ønske", ros: "Ros" };
export const STATUS = { ny: "Ny", igang: "I gang", loest: "Løst", nej: "Bliver ikke lavet" };
export const MAX_IMG = 440000;

/** Gæt typen ud fra teksten, så man ikke behøver vælge. */
export function guessKind(text) {
  const t = String(text || "").toLowerCase();
  if (/virker ikke|fejl|går ned|crash|blank|tom side|hænger|fryser|kan ikke|forsvind|forsvundet|mangler svar|går i stå|forkert|langsom/.test(t)) return "fejl";
  if (/^(rigtig |virkelig |mega |super )?(god|flot|fed|dejlig|fedt|tak|elsker|genialt)/.test(t)) return "ros";
  return "ide";
}
/** "feedback: …", "meld en fejl: …" i chatten → { text, kind }; uden tekst åbnes arket. */
export function parseFeedback(raw) {
  const m = String(raw || "").trim().match(/^(?:(?:giv|send|skriv)\s+)?(feedback|meld(?:\s+(?:en\s+)?fejl)?|fejlmelding|rapport[eé]r(?:\s+(?:en\s+)?fejl)?)(?:\s*[:–-]\s*|\s*$)([\s\S]*)$/i);
  if (!m) return null;
  const text = m[2].trim(); return { text, kind: /fejl|rapport/i.test(m[1]) ? "fejl" : guessKind(text) };
}

const STOP = new Set("og i at det der en et den til er som på de med han af for ikke var mig men har om vi min havde fra skal kan når så hvis også være eller nu jeg du lidt meget bare gerne jarvis man bliver".split(" "));
const words = (t) => new Set((String(t || "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !STOP.has(w)).map((w) => (w.length > 5 ? w.replace(/(erne|ene|er|en|et|e|s)$/, "") : w)));
/** 0-1: hvor ens to meldinger er (fælles ord i forhold til den korteste). */
export function alike(a, b) { const x = words(a), y = words(b), n = Math.min(x.size, y.size); if (n < 2) return 0; let c = 0; for (const w of x) if (y.has(w)) c++; return c < 2 ? 0 : c / n; }

export const isOpen = (x) => x.status === "ny" || x.status === "igang";
/**
 * Arbejdslisten: åbne meldinger samlet efter side, ens meldinger lagt sammen, det vigtigste først.
 * Vægt: fejl over ønsker, flere der melder det samme, og det der allerede er i gang.
 * @returns [{ page, name, jobs: [{ main, more, people, weight }], count }]
 */
export function workList(items) {
  const jobs = [];
  for (const x of [...items].filter((i) => isOpen(i) && i.kind !== "ros").sort((a, b) => a.ts.localeCompare(b.ts))) {
    const j = jobs.find((k) => (k.main.page || "") === (x.page || "") && [k.main, ...k.more].some((m) => alike(m.text, x.text) >= 0.6));
    if (j) j.more.push(x); else jobs.push({ main: x, more: [] });
  }
  for (const j of jobs) { const all = [j.main, ...j.more]; j.people = new Set(all.map((x) => x.name || "")).size; j.weight = (all.some((x) => x.kind === "fejl") ? 3 : 1) + (all.length - 1) * 2 + (all.some((x) => x.status === "igang") ? 1 : 0); }
  const areas = new Map();
  for (const j of jobs) { const k = j.main.page || ""; if (!areas.has(k)) areas.set(k, { page: k, name: j.main.page_name || "Generelt", jobs: [] }); areas.get(k).jobs.push(j); }
  const out = [...areas.values()];
  for (const a of out) { a.jobs.sort((x, y) => y.weight - x.weight || y.main.ts.localeCompare(x.main.ts)); a.count = a.jobs.length; a.weight = Math.max(...a.jobs.map((j) => j.weight)) + a.jobs.length / 10; }
  return out.sort((a, b) => b.weight - a.weight);
}
export const jobTitle = (x) => x.title || (String(x.text || "").split(/\n|(?<=[.!?])\s/)[0] || "").trim().slice(0, 120);

/** Hele arbejdslisten som tekst: kan sættes ind i Claude, en mail eller Udvikling. */
export function listText(areas, now = new Date()) {
  const n = areas.reduce((s, a) => s + a.count, 0);
  return `Det skal forbedres i Jarvis (${n} ${n === 1 ? "ting" : "ting"}, ${now.toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" })})\n` + areas.map((a) => `\n${a.name}\n` + a.jobs.map((j, i) => {
    const all = [j.main, ...j.more], extra = [j.main.device && `Set på: ${j.main.device}`, j.main.version && `version ${j.main.version}`, j.more.length && `meldt ${all.length} gange`].filter(Boolean).join(", ");
    return `${i + 1}. [${KIND_SHORT[j.main.kind]}] ${j.main.text.replace(/\s*\n\s*/g, " ")}${extra ? `\n   ${extra}` : ""}${j.main.errors ? `\n   Fejl i appen: ${j.main.errors.split("\n").slice(-2).join(" | ").slice(0, 300)}` : ""}${j.main.note ? `\n   Min note: ${j.main.note.replace(/\s*\n\s*/g, " ")}` : ""}`;
  }).join("\n")).join("\n");
}
/** Teksten, der foreslås til "Byg det". Ejeren læser og retter den, før den sendes. */
export function buildText(j) {
  const x = j.main;
  return [`${x.kind === "fejl" ? "Ret fejlen" : "Forbedr"}${x.page_name ? ` på siden "${x.page_name}"` : ""}: ${x.text}`, ...j.more.map((m) => `Også meldt: ${m.text}`), x.note && `Note: ${x.note}`, x.device && `Set på ${x.device}.`, x.errors && `Fejl i appen: ${x.errors.slice(-400)}`].filter(Boolean).join("\n").slice(0, 3000);
}
