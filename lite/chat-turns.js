// Chat på serveren ("server først"): hver besked får et request-id og gemmes på serveren, FØR modellen kaldes; svaret
// meldes undervejs og når det er færdigt. Det må aldrig gøre chatten langsommere: alt sker i baggrunden, i rækkefølge,
// og fejler stille (chatten virker som før uden server). Ved opstart hentes ufærdige svar, så et svar, der blev afbrudt
// på én enhed, kan fortsættes på en anden (applyServerTurns – ren funktion, testes i node).
export const PROGRESS_MS = 4000;                 // så ofte sendes det skrevne til serveren, mens svaret streames
export const RESUME_STALE_MS = 2 * 60 * 1000;    // et ufærdigt svar røres først, når serveren ikke har hørt fra det i 2 min.

/** Unikt id til én besked (bruges også som idempotensnøgle på serveren). */
export function newRid() {
  try { if (globalThis.crypto?.randomUUID) return "r-" + globalThis.crypto.randomUUID(); } catch { /* ældre browser */ }
  return "r-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

const NOOP = { rid: "", start() {}, progress() {}, finish() { return Promise.resolve(); }, flush() { return Promise.resolve(); } };

/**
 * Følger én besked på serveren. api = account.js' api(). Kaldene køres i rækkefølge (start før mellemmeldinger før slut),
 * mellemmeldinger samles (kun den nyeste tekst sendes), og fejl sluges – chatten afhænger aldrig af dem.
 */
export function createTurn({ api, enabled = true, rid = newRid(), convId, text = "", device = "", clock = Date.now, progressMs = PROGRESS_MS } = {}) {
  if (!enabled || !api || !convId) return { ...NOOP, rid };
  let q = Promise.resolve(), last = -Infinity, pending = null, closed = false, ok = true;
  const run = (fn) => (q = q.then(() => (ok ? fn() : null)).catch(() => { ok = false; }));
  const send = (body) => run(() => api(`/api/chat/turns/${encodeURIComponent(rid)}`, { method: "PATCH", body, timeoutMs: 15000 }));
  const t = {
    rid,
    start() { run(() => api("/api/chat/turns", { method: "POST", body: { request_id: rid, conv_id: String(convId).slice(0, 64), text: String(text || "").slice(0, 50000), device: String(device || "").slice(0, 64) }, timeoutMs: 15000 })); return t; },
    progress(answer) {
      if (closed) return false;
      pending = String(answer || "");
      const now = clock();
      if (now - last < progressMs) return false;
      last = now; const a = pending; pending = null;
      send({ answer: a.slice(0, 200000) });
      return true;
    },
    /** bot: den færdige assistent-besked (done/error/stopped). */
    finish(bot = {}) {
      if (closed) return q;
      closed = true;
      const status = bot.stopped ? "stopped" : bot.error ? "error" : "done";
      send({ answer: String(bot.content || "").slice(0, 200000), status, ...(bot.model ? { model: String(bot.model).slice(0, 120) } : {}),
        ...(bot.error ? { error: String(bot.error.msg || bot.error).slice(0, 300) } : {}) });
      return q;
    },
    flush() { return q; },
  };
  return t;
}

/**
 * Ufærdige svar fra serveren → samtalerne på denne enhed. Ændrer på stedet og returnerer, hvor mange svar der blev rettet.
 * Et svar overtages kun, når serveren har MERE tekst end enheden (fx skrevet på en anden enhed, der blev lukket), og
 * serveren ikke har hørt fra det i RESUME_STALE_MS (så et svar, der stadig skrives et andet sted, ikke forstyrres).
 * Det overtagne svar markeres afkortet → "Fortsæt" forlænger det.
 */
export function applyServerTurns(conversations, turns, { now = Date.now(), staleMs = RESUME_STALE_MS, skip = null } = {}) {
  let n = 0;
  for (const t of turns || []) {
    if (!t?.request_id || !t.conv_id || t.status === "done" || t.status === "stopped") continue;
    const upd = Date.parse(t.updated_at || t.created_at || "") || 0;
    if (now - upd < staleMs) continue;
    const c = (conversations || []).find((x) => x.id === t.conv_id);
    if (!c) continue;
    const i = (c.messages || []).findIndex((m) => m.role === "user" && m.rid === t.request_id);
    if (i < 0) continue;                                      // beskeden er ikke nået til denne enhed endnu (synkronisering)
    const answer = String(t.answer || "");
    const next = c.messages[i + 1];
    if (next && next.role === "assistant") {
      if (next === skip) continue;
      const mine = String(next.content || "");
      if (answer.length <= mine.length) continue;             // enheden har allerede mindst lige så meget
      next.content = answer; next.interrupted = true; next.finish = "length"; next.done = true; next.resumed = "server";
      delete next.error; delete next.partial; delete next.status;
      n++;
    } else if (answer.trim()) {
      c.messages.splice(i + 1, 0, { role: "assistant", content: answer, ts: upd || now, done: true, interrupted: true, finish: "length", resumed: "server", sources: [] });
      n++;
    }
  }
  return n;
}
