// AI-modelcenter (rene funktioner, ingen DOM): gør gatewayens tilstand (GET /api/models) til tekst, mennesker kan læse.
// Gatewayen vælger og skifter selv model – dette er kun et overblik: hvilke udbydere er klar, hvem hviler, og hvad koster det.
export const MODELS_PATH = "/api/models";

const CLASS_TEXT = { free: "Gratis niveau", unverified: "Gratis-status ikke bekræftet", selfhosted: "Din egen server", paid: "Betalt" };
const TIER_TEXT = { reasoning: "Chat og ræsonnement", fast: "Hurtige svar", code: "Kode", vision: "Billeder" };

/** Sekunder → "om 40 sek." / "om 12 min." / "om 3 t." */
export function waitText(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 90) return `om ${s} sek.`;
  if (s < 5400) return `om ${Math.round(s / 60)} min.`;
  return `om ${Math.round(s / 3600)} t.`;
}

/** Pris-politikken som én sætning. */
export function policyText(p = {}) {
  if (p.allowPaid && p.budgetDkk > 0) return `Betalt AI er slået til af ejeren – højst ${p.budgetDkk} kr. om måneden.`;
  return "0 kr.-politik: Jarvis bruger kun gratis AI og din egen server. Betalt AI er slået fra.";
}

/** Udbyderens egen melding om resterende kald → {text, low} (low = under 10 % tilbage). */
export function quotaText(q) {
  if (!q || !Number.isFinite(q.remaining) || !(q.limit > 0)) return null;
  const n = (v) => v.toLocaleString("da-DK");
  return { text: `${n(q.remaining)} af ${n(q.limit)} kald tilbage${q.model ? ` (${q.model.split("/").pop()})` : ""}`, low: q.remaining < q.limit * 0.1 };
}

/** Én række pr. udbyder: {id, name, tone: ok|wait|off, status, detail} */
export function providerRows(state) {
  return (state?.providers || []).map((p) => {
    const cls = CLASS_TEXT[p.class] || p.class;
    if (!p.configured) return { id: p.id, name: p.label, tone: "off", status: "Ikke sat op", detail: p.class === "selfhosted" ? "Kan forbindes af ejeren" : `${cls} – kræver en gratis nøgle på serveren` };
    if (!p.enabled) return { id: p.id, name: p.label, tone: "off", status: "Slået fra", detail: p.reason || cls };
    const models = [...new Set(Object.values(p.tiers || {}).flat())];
    const resting = (p.cooling || []).length;
    const notes = [cls, `${models.length} ${models.length === 1 ? "model" : "modeller"}`];
    if (p.trains) notes.push("må bruge indholdet til træning");
    if (p.pausedSeconds > 0) return { id: p.id, name: p.label, tone: "wait", status: `Fejler – prøves igen ${waitText(p.pausedSeconds)}`, detail: notes.join(" · ") };
    if (resting && resting >= models.length) {
      const soonest = Math.min(...p.cooling.map((c) => c.seconds));
      return { id: p.id, name: p.label, tone: "wait", status: `Loftet er nået – ledig ${waitText(soonest)}`, detail: notes.join(" · ") };
    }
    const q = quotaText(p.quota);
    if (q) notes.push(q.text);
    const tone = q?.low ? "wait" : "ok";
    return { id: p.id, name: p.label, tone, status: (resting ? `Klar · ${resting} ${resting === 1 ? "model hviler" : "modeller hviler"}` : "Klar") + (q?.low ? " · kvoten er næsten brugt" : ""), detail: notes.join(" · ") };
  });
}

/** Hvilken model står forrest for hvert niveau lige nu (første udbyder, der er klar, og en model der ikke hviler). */
export function routingRows(state) {
  const out = [];
  for (const tier of Object.keys(TIER_TEXT)) {
    let pick = null;
    for (const p of state?.providers || []) {
      if (!p.enabled || p.pausedSeconds > 0) continue;
      const cool = new Set((p.cooling || []).map((c) => c.model));
      const m = (p.tiers?.[tier] || []).find((x) => !cool.has(x));
      if (m) { pick = { provider: p.label, model: m }; break; }
    }
    out.push({ tier, label: TIER_TEXT[tier], provider: pick?.provider || "", model: pick?.model || "", text: pick ? `${pick.provider} · ${pick.model}` : "Ingen ledig lige nu" });
  }
  return out;
}

/** Overskrift for kortet: {tone, text} */
export function headline(state) {
  const rows = providerRows(state);
  const ok = rows.filter((r) => r.tone === "ok").length, wait = rows.filter((r) => r.tone === "wait").length;
  if (ok) return { tone: "ok", text: `${ok} ${ok === 1 ? "udbyder" : "udbydere"} klar${wait ? ` · ${wait} hviler` : ""} – Jarvis skifter selv` };
  if (wait) return { tone: "wait", text: "Alle gratis modeller hviler lige nu" };
  return { tone: "off", text: "Ingen AI-udbyder er sat op på serveren" };
}

/** Henter tilstanden. → {ok:true, state} eller {ok:false, reason}. Ældre servere uden /api/models giver "old". */
export async function loadGateway(chatApi, fetchFn = fetch) {
  try {
    const r = await fetchFn(String(chatApi).replace(/\/api\/chat$/, MODELS_PATH), { method: "GET" });
    if (r.status === 404 || r.status === 405) return { ok: false, reason: "old" };
    if (!r.ok) return { ok: false, reason: "error" };
    const j = await r.json();
    return Array.isArray(j?.providers) ? { ok: true, state: j } : { ok: false, reason: "error" };
  } catch { return { ok: false, reason: "offline" }; }
}
