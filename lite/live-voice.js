// Sider, der lytter med: når en af dem er åben, sender stemmen hver sætning direkte til siden – uden chat, uden oplæsning,
// og mikrofonen lytter videre imens. Siden melder sig selv: register({ name, live, hear }).
//   live()     → er siden åben og klar lige nu?
//   hear(text) → tag imod én sætning (siden køer selv; voice.js venter ikke på svaret)
const pages = [];

/** En side melder sig. Samme navn to gange erstatter den gamle. */
export function register(h) {
  const i = pages.findIndex((p) => p.name === h.name);
  if (i >= 0) pages[i] = h; else pages.push(h);
}

/** Den side, der lytter med lige nu – eller null. */
export function active() {
  for (const p of pages) { try { if (p.live()) return p; } catch {} }
  return null;
}

/** Stemmen har skiftet tilstand (lytter/tænker/taler/slukket) – siderne kan opdatere deres mikrofonknap. */
export function phaseChanged() { for (const p of pages) { try { p.phase?.(); } catch {} } }

/** Navnene på de sider, der kan lytte med (til hjælpetekster og test). */
export const names = () => pages.map((p) => p.name);

/** Lille kø pr. side, så sætninger behandles i rækkefølge, selv om de kommer hurtigt efter hinanden. */
export function queue() {
  let q = Promise.resolve();
  return (fn) => (q = q.then(fn).catch((e) => console.warn("live-voice:", e)));
}

// Ord, som en sætning ikke slutter på, hvis man er færdig ("tegn en raket med" … "røde finner").
const OPEN_END = new Set(["og", "eller", "men", "med", "uden", "til", "på", "i", "af", "om", "for", "fra", "ved", "under", "over", "bag", "foran", "mellem", "hen", "ind", "ud",
  "en", "et", "som", "at", "så", "hvor", "når", "hvis", "fordi", "mens", "lidt", "meget", "nogle", "to", "tre", "min", "mit", "mine", "sin", "sit", "hans", "hendes",
  "lav", "tegn", "gør", "flyt", "sæt", "læg", "skriv", "tilføj", "farv", "jarvis", "øh", "øhm", "altså", "også", "nu", "lige", "ikke", "skal", "vil", "kan", "må"]);
/**
 * Lyder det, som om René ikke er færdig med sætningen (han holdt bare en tænkepause)? Så venter vi på resten
 * i stedet for at sende en halv sætning afsted. Ren funktion.
 */
export function unfinished(text) {
  const t = String(text || "").trim();
  if (!t || /[!?]$/.test(t)) return false;
  if (/i stedet for[.,…]*$/i.test(t)) return false;                    // "skriv et dokument i stedet for" er en hel sætning
  if (/(?:,|\.\.\.|…|-)$/.test(t)) return true;
  const words = t.toLowerCase().replace(/(\p{L})['’´`-](?=\p{L})/gu, "$1").replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter(Boolean);
  return words.length > 0 && OPEN_END.has(words.at(-1));
}
/** Sæt to bidder sammen til én sætning. Ren funktion. */
export function joinParts(a, b) {
  const x = String(a || "").trim().replace(/[.…,-]+$/, "").trim(), y = String(b || "").trim();
  if (!x) return y; if (!y) return x;
  return `${x} ${/^[A-ZÆØÅ][a-zæøå]/.test(y) && !/[.!?]$/.test(x) ? y[0].toLowerCase() + y.slice(1) : y}`;
}
/** Ekstra sprog til talegenkendelsen fra den side, der lytter med (fx tegne-ord på lærredet). */
export function vocab() { try { return String(active()?.vocab?.() || "").slice(0, 600); } catch { return ""; } }
