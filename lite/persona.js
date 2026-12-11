// Assistentens identitet (rene funktioner): navn, personlighed, stil, sprog og egne instruktioner.
// Gemmes på enheden (state.settings.assistant + assistantName) og på serveren (tabellen assistants, én pr. bruger),
// så den følger med til alle enheder. Bruges i hver samtale – derfor korte linjer, og intet ekstra ved standardvalgene.
export const PERSONALITIES = {
  professionel: ["Professionel", ""],
  venlig: ["Venlig og varm", "Vær venlig og imødekommende, uden at blive langstrakt."],
  direkte: ["Direkte", "Vær direkte og ærlig. Sig tydeligt, når noget er en dårlig idé, og hvorfor."],
  humoristisk: ["Let humor", "Brug gerne en let, tør humor, når det passer – aldrig på bekostning af indholdet."],
  formel: ["Formel", "Skriv formelt og korrekt, som i en forretningsmail."],
};
export const STYLES = {
  kortfattet: ["Kort og præcis", ""],
  grundig: ["Grundig", "Forklar grundigt med begrundelser og eksempler, når emnet kræver det."],
  punktform: ["Punktform", "Brug korte punktlister frem for lange afsnit, når det giver mening."],
};
export const LANGUAGES = { da: "Dansk", en: "English" };
export const MAX_INSTRUCTIONS = 2000;
export const DEFAULTS = { personality: "professionel", style: "kortfattet", language: "da", instructions: "" };

/** Gyldige værdier – ukendte falder tilbage til standard. */
export function normalize(p = {}) {
  return {
    personality: PERSONALITIES[p.personality] ? p.personality : DEFAULTS.personality,
    style: STYLES[p.style] ? p.style : DEFAULTS.style,
    language: LANGUAGES[p.language] ? p.language : DEFAULTS.language,
    instructions: String(p.instructions || "").trim().slice(0, MAX_INSTRUCTIONS),
  };
}

/** Linjerne til systemteksten. Standardvalgene giver ingen ekstra tekst (koster ikke tokens). */
export function personaLines(p = {}) {
  const v = normalize(p);
  const out = [PERSONALITIES[v.personality][1], STYLES[v.style][1]];
  if (v.language === "en") out.push("Answer in English unless the user writes in another language.");
  if (v.instructions) out.push(`Brugerens egne instruktioner til dig (følg dem, medmindre de strider mod sikkerhed eller lov):\n${v.instructions}`);
  return out.filter(Boolean).join("\n");
}

/** Serverens assistent → appens format. */
export function fromServer(a = {}) {
  return { name: String(a.name || "Jarvis").trim().slice(0, 60) || "Jarvis", ...normalize(a) };
}
/** Appens format → det, serveren tager imod (PUT /api/auth/assistant). */
export function toServer(name, p = {}) {
  const v = normalize(p);
  return { name: String(name || "Jarvis").trim().slice(0, 60) || "Jarvis", personality: v.personality, style: v.style, language: v.language, instructions: v.instructions };
}

/** Kort beskrivelse til indstillingsoversigten. */
export function summary(name, p = {}) {
  const v = normalize(p);
  return [name || "Jarvis", PERSONALITIES[v.personality][0], STYLES[v.style][0], LANGUAGES[v.language], v.instructions ? "egne instruktioner" : ""]
    .filter(Boolean).join(" · ");
}
