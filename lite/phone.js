// Telefon: Jarvis ringer op for dig via Bland – med den opkaldsstemme du har valgt (fx din klon) og dit eget nummer.
// Alt går gennem Jarvis-serveren (/api/phone), så Bland-nøglen aldrig ligger på telefonen. Hvert opkald kræver dit ja.
import { api, backendUrl, token } from "./account.js";

export const phoneStatus = () => api("/api/phone/status");
export const savePhoneSettings = (s) => api("/api/phone/settings", { method: "PUT", body: s });
export const listCalls = () => api("/api/phone/calls");
export const phoneNumbers = () => api("/api/phone/numbers");
export const saveAnswer = (body) => api("/api/phone/answer", { method: "PUT", body });
export const callStatus = (id) => api(`/api/phone/calls/${encodeURIComponent(id)}`);

/** Forbered et opkald: serveren svarer med det, der vil ske (nummer, første sætning, stemme). */
export const previewCall = (to, task, owner = "", extra = {}) => api("/api/phone/call", { method: "POST", body: { ...extra, to, task, owner, confirmed: false } });
/** Ring op (efter brugerens ja). */
export const placeCall = (to, task, owner = "", extra = {}) => api("/api/phone/call", { method: "POST", body: { ...extra, to, task, owner, confirmed: true } });

/** Send et lydklip til Bland og få en opkaldsstemme. */
export async function cloneCallVoice(blob, name, { fetchFn = fetch } = {}) {
  const fd = new FormData();
  fd.append("name", name);
  fd.append("file", blob, "stemme." + (/wav/.test(blob.type) ? "wav" : /mp4|m4a/.test(blob.type) ? "m4a" : "webm"));
  const r = await fetchFn(backendUrl() + "/api/phone/clone", { method: "POST", headers: { Authorization: "Bearer " + token() }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || "Bland kunne ikke lave stemmen");
  return j;
}

/** Tekst til godkendelses-dialogen. Ren funktion. */
export function confirmText(p, task) {
  return `Ring til ${p.to}?\n\nJarvis siger først: "${p.first_sentence}"\nOpgave: ${String(task).slice(0, 300)}\n\nStemme: ${p.voice}\nNummer der ringer fra: ${p.from}\nHøjst ${p.max_minutes} minutter. Opkaldet koster pr. minut hos Bland.`;
}

/** Følg et opkald, til det er slut (højst ~12 min). onDone(view) kaldes én gang. */
export function watchCall(id, onDone, { every = 10_000, max = 75, get = callStatus } = {}) {
  let n = 0;
  const tick = async () => {
    n++;
    try { const v = await get(id); if (v.done || v.error || n >= max) return onDone(v); } catch (e) { if (n >= max) return onDone({ id, error: e.message }); }
    setTimeout(tick, every);
  };
  setTimeout(tick, every);
}
