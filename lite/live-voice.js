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
