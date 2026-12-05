// Autopilot (Jarvis 5.0 "Chat-first"): René skriver eller siger hvad der skal ske, og Jarvis gør det.
// Inspireret af PersonalClaw/OwnPilot (agenten handler selv) – men med to sikkerhedsnet:
//  1. Handlinger der rammer omverdenen (mail, faktura ud, Mac, n8n) kræver stadig et "ja".
//  2. Alt der udføres automatisk lokalt kan fortrydes med ét tryk (øjebliksbillede før handlingen).
import { state, save } from "./core.js";

/** "auto" (standard): udfør alt der er lokalt og kan fortrydes. "ask": som før – tryk "Udfør". */
export const MODES = { auto: "Autopilot", ask: "Spørg først" };
export const mode = () => (state.settings.autonomy === "ask" ? "ask" : "auto");

/** Har konsekvenser uden for appen → altid bekræftelse, også på autopilot. */
export const CONFIRM_ALWAYS = new Set(["mail_send", "invoice_send", "n8n_run"]);
const MAC_READ = new Set(["look", "frontmost", "list_apps", "battery", "ha_states"]);

/** Hvilke dele af appens data en handling kan ændre (til Fortryd). Tom liste = intet lokalt at fortryde. */
const TOUCHES = {
  task_create: ["tasks"], memory_save: ["memories"], knowledge_save: ["knowledge"],
  widget_create: ["settings"], page_create: ["settings"], company_set: ["settings"], drawing_create: ["settings"],
  customer_create: ["business"], employee_create: ["business"], job_create: ["business"], job_status: ["business"],
  invoice_create: ["business"], invoice_from_jobs: ["business"], invoice_status: ["business"], invoice_month: ["business"],
  agreement_create: ["business"], week_assign: ["business"], week_plan: ["business"],
};
/** Serverhandlinger der er synlige og kan slettes igen (rutiner, agenter) – kører på autopilot uden lokal fortryd. */
const SERVER_OK = new Set(["routine_create", "agent_create", "job_start", "mode_set", "mail_check", "seo_audit", "web_search", "web_read", "calendar_events", "calendar_create",
  "property_screen", "property_market", "property_lookup"]);

/** Skal handlingen køre uden tryk? readOnly = handlingens egen "auto"-markering (læsning). Ren funktion. */
export function shouldAutoRun(a, { readOnly = false, m = mode() } = {}) {
  if (!a || !a.tool) return false;
  if (readOnly) return true;
  if (a.tool === "mac") return MAC_READ.has(a.action);           // styring af Mac'en kræver altid et tryk
  if (CONFIRM_ALWAYS.has(a.tool)) return false;
  if (m !== "auto") return false;
  return !!TOUCHES[a.tool] || SERVER_OK.has(a.tool);
}

/** Kan handlingen fortrydes lokalt? */
export const undoable = (a) => !!TOUCHES[a?.tool];

/** Øjebliksbillede af de data handlingen kan ændre. */
export function snapshot(a, st = state) {
  const keys = TOUCHES[a?.tool] || [];
  return keys.length ? { tool: a.tool, at: Date.now(), data: Object.fromEntries(keys.map((k) => [k, structuredClone(st[k] ?? null)])) } : null;
}

/** Ruller tilbage til øjebliksbilledet. Indstillinger rulles kun tilbage for de felter handlingen typisk rører,
 *  så fx et skift af tema efter handlingen ikke går tabt. */
const SETTINGS_FIELDS = ["customWidgets", "customPages", "company", "cadModel", "drawings"];
export function restore(snap, st = state, persist = save) {
  if (!snap?.data) return false;
  for (const [k, v] of Object.entries(snap.data)) {
    if (k === "settings") { for (const f of SETTINGS_FIELDS) { if (v && f in v) st.settings[f] = v[f]; else delete st.settings[f]; } }
    else st[k] = v;
    persist(k);
  }
  return true;
}

/** Ekstra systemprompt: få modellen til at handle i stedet for at spørge eller henvise til formularer. */
export function chatFirstPrompt(m = mode()) {
  if (m !== "auto") return "";
  return `AUTOPILOT ER SLÅET TIL. Brugeren vil ikke udfylde felter eller formularer – du gør arbejdet:
- Når brugeren beder om noget der kan gøres med en handling, så skriv handlingen med det samme. Den udføres automatisk og kan fortrydes.
- Find selv manglende oplysninger i hukommelsen, firmaets data, tidligere samtaler og dagens dato. Brug fornuftige standardværdier (fx dagens dato, kundens sidste pris, 1 stk.) og nævn kort hvad du antog.
- Spørg kun hvis en oplysning er umulig at gætte og forkert gæt ville koste noget (fx en ukendt pris eller mailadresse) – og så højst ét kort spørgsmål.
- Henvis aldrig brugeren til en side for at udfylde noget selv. Kæd flere handlinger sammen, når en opgave kræver det (fx opret kunde → opgave → faktura).`;
}
