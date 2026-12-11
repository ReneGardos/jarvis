// Chat-genopretning (rene funktioner): et svar, der var i gang, da appen blev lukket eller genindlæst, må aldrig
// stå tilbage som en tom boble uden forklaring. Brugerens besked er allerede gemt; her får det afbrudte svar en
// tydelig tilstand, så man kan trykke "Prøv igen" (intet nået frem) eller "Fortsæt" (noget af svaret blev gemt).
//
// Hvem er "afbrudt"?  1) samtalen, DENNE enhed var i gang med (mærke i localStorage – sættes ved afsendelse),
//                     2) ellers kun svar, der er ældre end STALE_MS (en anden enhed kan stadig være ved at skrive).
export const INFLIGHT_KEY = "jarvis_chat_inflight";
export const STALE_MS = 10 * 60 * 1000;
export const CHECKPOINT_MS = 2000;                 // så ofte gemmes det, der er skrevet indtil nu, mens svaret streames
export const INTERRUPTED_MSG = "Svaret blev afbrudt, før det nåede frem. Din besked er gemt.";

const store0 = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function markInflight(convId, store = store0(), now = Date.now()) {
  try { store?.setItem(INFLIGHT_KEY, JSON.stringify({ convId, ts: now })); } catch { /* privat tilstand uden lager */ }
}
export function clearInflight(store = store0()) { try { store?.removeItem(INFLIGHT_KEY); } catch {} }
export function readInflight(store = store0()) {
  try { const j = JSON.parse(store?.getItem(INFLIGHT_KEY) || "null"); return j && j.convId ? j : null; } catch { return null; }
}

/** Et assistent-svar, der aldrig blev afsluttet: tomt, eller med et gemt mellemresultat (partial). Kort passer sig selv. */
export function isUnfinished(m) {
  if (!m || m.role !== "assistant" || m.done || m.error || m.stopped || m.card) return false;
  return m.partial === true || !String(m.content || "").trim();
}

/**
 * Giver afbrudte svar en tydelig tilstand. Ændrer beskederne på stedet og returnerer, hvor mange der blev rettet.
 *   tomt svar        → fejlkort "Svaret blev afbrudt …" (+ Prøv igen på den sidste besked)
 *   delvist svar     → beholdes, markeres afkortet (interrupted) → "Fortsæt"
 * inflight skal være læst, FØR brugeren kan nå at sende noget i denne session (se app.js) – ellers ville et svar,
 * der er i gang lige nu, blive regnet som afbrudt.
 */
export function recoverInterrupted(conversations, { inflight = null, now = Date.now(), staleMs = STALE_MS, skip = null } = {}) {
  let n = 0;
  for (const c of conversations || []) {
    const mine = !!inflight && c.id === inflight.convId;
    for (const m of c.messages || []) {
      if (!isUnfinished(m) || m === skip) continue;                       // skip = svaret, der streames lige nu
      if (!mine && now - (Number(m.ts) || 0) <= staleMs) continue;       // måske skriver en anden enhed stadig
      if (String(m.content || "").trim()) { m.interrupted = true; m.finish = "length"; }
      else { m.content = ""; m.error = { msg: INTERRUPTED_MSG, code: "interrupted" }; }
      m.done = true; delete m.partial; delete m.status;
      n++;
    }
  }
  return n;
}

/** Kalder fn højst én gang pr. interval (første kald efter en pause går igennem med det samme). */
export function throttle(fn, ms, clock = Date.now) {
  let last = -Infinity;
  return (...a) => { const t = clock(); if (t - last < ms) return false; last = t; fn(...a); return true; };
}
