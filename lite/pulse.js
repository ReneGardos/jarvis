// Jarvis' puls: én fælles, levende tilstand for hele appen.
// Kilderne (AI-motoren, stemmen, Manageren og godkendelser) melder ind her, og alt visuelt –
// kernen på forsiden, orben i toppen, baggrunden og statuslinjen – lytter på den samme puls.
// Så føles appen som ét system, og bevægelse betyder altid, at der sker noget.

/** De synlige tilstande, i prioriteret rækkefølge. */
export const STATES = ["idle", "thinking", "streaming", "listening", "speaking", "acting", "waiting"];

/** Tekst til statuslinjen. */
export const LABELS = {
  idle: "Klar", thinking: "Tænker", streaming: "Skriver", listening: "Lytter",
  speaking: "Taler", acting: "Arbejder", waiting: "Venter på dig",
};

/**
 * Afled den synlige tilstand ud fra kilderne. Ren funktion.
 * src: { llm: "idle"|"thinking"|"streaming", voice: "off"|"listening"|"hearing"|"thinking"|"speaking", agents: string[], waiting: number }
 * Det der kræver dig vinder; derefter stemmen, så AI'en, så agenter i baggrunden.
 */
export function derive(src = {}) {
  if ((src.waiting || 0) > 0) return "waiting";
  if (src.voice === "speaking") return "speaking";
  if (src.voice === "listening" || src.voice === "hearing") return "listening";
  if (src.llm === "streaming") return "streaming";
  if (src.llm === "thinking" || src.voice === "thinking") return "thinking";
  if ((src.agents || []).length) return "acting";
  return "idle";
}

const subs = new Set();
const src = { llm: "idle", voice: "off", agents: [], waiting: 0 };

/** Nuværende puls (læs kun). amp = lydstyrke 0..1, tokens = antal modtagne tokens i alt. */
export const pulse = { state: "idle", amp: 0, tokens: 0, agents: [], waiting: 0 };

function notify(event) {
  pulse.state = derive(src);
  pulse.agents = [...src.agents];
  pulse.waiting = src.waiting;
  try { if (typeof document !== "undefined") document.documentElement.dataset.pulse = pulse.state; } catch {}
  subs.forEach((fn) => { try { fn(pulse, event); } catch {} });
}

/** Abonnér. fn(pulse, event) – event er fx {type:"token"}, {type:"success"}, {type:"agent", name}. Returnerer afmeld. */
export function onPulse(fn) { subs.add(fn); return () => subs.delete(fn); }

/** AI-motoren: "thinking" ved start, "idle" når den er færdig. */
export function setLlm(s) { if (src.llm === s) return; src.llm = s; notify({ type: "llm", value: s }); }

/** Hvert token fra modellen – kernen sender en impuls gennem netværket. */
export function token() {
  pulse.tokens++;
  if (src.llm !== "streaming") { src.llm = "streaming"; notify({ type: "llm", value: "streaming" }); }
  else subs.forEach((fn) => { try { fn(pulse, { type: "token" }); } catch {} });
}

/** Stemmen: off | listening | hearing | thinking | speaking. */
export function setVoice(phase) { if (src.voice === phase) return; src.voice = phase; notify({ type: "voice", value: phase }); }

/** Lydstyrke 0..1 (mikrofon eller oplæsning). Opdaterer uden at gentegne alt. */
export function setAmp(v) { pulse.amp = Math.max(0, Math.min(1, +v || 0)); }

/** En agent går i gang / bliver færdig. */
export function agentStart(name) { src.agents = [...src.agents.filter((x) => x !== name), name]; notify({ type: "agent", name }); }
export function agentEnd(name) { src.agents = src.agents.filter((x) => x !== name); notify({ type: "agent:end", name }); }
export function agentsClear() { if (!src.agents.length) return; src.agents = []; notify({ type: "agent:end" }); }

/** Antal handlinger, der venter på din godkendelse. */
export function setWaiting(n) { const v = Math.max(0, n | 0); if (src.waiting === v) return; src.waiting = v; notify({ type: "waiting", value: v }); }

/** Engangs-hændelser: "success" (en ren bølge), "error" (kort rød puls), "page" (en ny side materialiserer). */
export function flash(type, detail = {}) { subs.forEach((fn) => { try { fn(pulse, { type, ...detail }); } catch {} }); }

/** Kun til tests: nulstil. */
export function _reset() { Object.assign(src, { llm: "idle", voice: "off", agents: [], waiting: 0 }); Object.assign(pulse, { state: "idle", amp: 0, tokens: 0, agents: [], waiting: 0 }); subs.clear(); }
