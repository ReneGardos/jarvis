// Selvtræning i baggrunden: samler hændelser fra hele appen, lærer regler af fejl (AI), øver husmåling på kendte adresser
// og kører en lille selvtest. Kører kun når appen er åben og ledig, og højst få gange i døgnet. Kan slås fra under Indstillinger.
import { state, save, generate, aiReady, esc, toast } from "./core.js";
import * as T from "./train.js";

let saveT = 0, deps = { isBusy: () => false, isConnected: () => false, api: null }, running = false;
const st = () => state.settings.traening;
const put = (s) => { state.settings.traening = s; clearTimeout(saveT); saveT = setTimeout(() => save("settings"), 3000); };
/** Kaldes fra hele appen: noter hvordan en funktion klarede sig. Må aldrig kaste. */
export function note(ev) { try { if (st()?.on === false) return; put(T.record(st(), ev)); } catch (e) { console.warn("træning:", e); } }
export const lessons = (groups) => { try { return T.lessonsFor(st(), groups); } catch { return ""; } };
const due = (key, hours) => Date.now() - (st()?.sidst?.[key] || 0) > hours * 3600e3;
const mark = (key) => put({ ...T.empty(), ...st(), sidst: { ...(st()?.sidst || {}), [key]: Date.now() } });

async function selfTest() {
  const C = await import("./case-ui.js"), A = await import("./chat-actions.js");
  const checks = [
    ["adresse i fri tekst", () => C.detectCaseIntent("lav plantegning af danmarksgade 31 ikast")?.adresse === "Danmarksgade 31, Ikast"],
    ["adresse med postnummer", () => C.detectCaseIntent("Tegn huset på Skovvej 4, 8800 Viborg")?.adresse === "Skovvej 4, 8800 Viborg"],
    ["ingen falsk adresse", () => C.detectCaseIntent("Kan du lave en tilbygning på 25 m2") === null],
    ["afslag fanges", () => C.refusesHouseDrawing("Jeg kan ikke måle huset – brug Google Earth")],
    ["værktøjskald læses", () => A.parseControl('```json\n{"tool":"house_draw","adresse":"Skovvej 4"}\n```')[0]?.tool === "house_draw"],
  ];
  let ok = 0; for (const [f, fn] of checks) { let r = false; try { r = !!fn(); } catch {} if (r) ok++; note({ g: "selvtest", f, ok: r, err: r ? "" : "Selvtesten fejlede" }); }
  return `Selvtest: ${ok}/${checks.length} bestået`;
}
async function learnLessons() {
  const next = T.nextToLearn(st()); if (!next) return "";
  if (!aiReady()) return "AI'en er ikke klar – lektioner springes over";
  const reply = await generate(T.lessonPrompt(next.g, next.eks, st().lektioner?.[next.g] || []), { temperature: 0.2, max_tokens: 500 });
  const regler = T.parseLessons(reply); put(T.addLessons(st(), next.g, regler));
  return regler.length ? `Lærte ${regler.length} ny${regler.length === 1 ? "" : "e"} regel${regler.length === 1 ? "" : "r"} om ${T.GROUPS[next.g] || next.g}` : `Ingen tydelige mønstre i fejlene om ${T.GROUPS[next.g] || next.g}`;
}
async function practiceHouses(max = 2) {
  if (!deps.isConnected() || !deps.api) return "";
  const known = new Set((state.settings.husLaering?.samples || []).map((x) => x.adr)), tried = new Set(st()?.oevet || []);
  const adrs = [...(state.settings.ejendom?.hist || []), ...((state.estates || []).map((e) => e.adresse))].filter(Boolean).filter((a, i, xs) => xs.indexOf(a) === i).filter((a) => !known.has(a.toLowerCase()) && !tried.has(a.toLowerCase())).slice(0, max);
  if (!adrs.length) return "";
  const H = await import("./house-auto.js"); let n = 0;
  for (const a of adrs) {
    const t0 = Date.now();
    try { const d = await deps.api(`/api/property/dossier?adresse=${encodeURIComponent(a)}`, { timeoutMs: 60000 }); await H.autoHouseSmart(d, { api: deps.api }); const ok = !!d.omrids_maalt?.seg; if (ok) n++; note({ g: "hus", f: "øvelse", ok, ms: Date.now() - t0, err: ok ? "" : d.omrids_valg?.grund || "Taget blev ikke fundet", q: a }); }
    catch (e) { note({ g: "hus", f: "øvelse", ok: false, err: e.message, q: a }); }
    put({ ...st(), oevet: [...(st().oevet || []), a.toLowerCase()].slice(-200) });
  }
  return `Øvede husmåling på ${adrs.length} adresse${adrs.length === 1 ? "" : "r"} (${n} målt)`;
}

/** Én træningsrunde. force = "Træn nu". Returnerer hvad der skete. */
export async function tick({ force = false } = {}) {
  if (running || st()?.on === false) return []; running = true; const out = [];
  try {
    if (!st()) put(T.empty());
    const ev = T.evaluate(st()); put(ev.store); for (const f of ev.fjernet) out.push(`Fjernede en regel, der ikke hjalp: "${f.tekst}"`);
    if (force || due("selvtest", 24)) { mark("selvtest"); try { out.push(await selfTest()); } catch (e) { console.warn(e); } }
    if (force || due("ai", 6)) { try { const r = await learnLessons(); if (r) { out.push(r); mark("ai"); } } catch (e) { out.push("Lektioner: " + e.message); mark("ai"); } }
    if (force || due("hus", 12)) { mark("hus"); try { const r = await practiceHouses(force ? 3 : 2); if (r) out.push(r); } catch (e) { console.warn(e); } }
    put({ ...st(), runder: (st().runder || 0) + 1, sidsteRunde: Date.now(), sidsteTekst: out.join(" · ").slice(0, 300) }); save("settings");
  } finally { running = false; }
  return out;
}
/** Start baggrundstræningen: første runde efter 2 min, derefter hver 20. min – kun når appen er synlig og ledig. */
export function startTraining(d) {
  deps = { ...deps, ...d };
  const go = () => { if (document.visibilityState === "visible" && !deps.isBusy()) tick().catch((e) => console.warn("træning:", e)); };
  setTimeout(go, 120000); setInterval(go, 20 * 60000);
}

// ---------------- Kortet under Indstillinger ----------------
export function trainCardHTML() {
  const s = { ...T.empty(), ...(st() || {}) }, sum = T.summary(s), hl = state.settings.husLaering?.samples?.length || 0;
  const rows = sum.omraader.map((o) => `<tr><td>${esc(o.navn)}</td><td><b class="${o.score >= 85 ? "tr-ok" : o.score >= 60 ? "tr-mid" : "tr-bad"}">${o.score} %</b>${o.udvikling ? ` <small>${o.udvikling > 0 ? "▲" : "▼"} ${Math.abs(o.udvikling)}</small>` : ""}</td><td>${o.n}</td><td>${o.svage[0] ? `<small>${esc(o.svage[0].f)}${o.svage[0].fejl ? ": " + esc(o.svage[0].fejl) : ""}</small>` : ""}</td></tr>`).join("");
  const ls = Object.entries(s.lektioner).flatMap(([g, xs]) => xs.map((l) => `<li><span>${l.virker ? "✅" : "🧪"} <b>${esc(T.GROUPS[g] || g)}:</b> ${esc(l.tekst)}${l.efter != null ? ` <small>(${l.efter} % efter)</small>` : ""}</span><button class="btn ghost sm" type="button" data-tr-del="${esc(g)}|${esc(l.id)}" aria-label="Fjern regel">✕</button></li>`)).join("");
  return `<div class="card tr-card"><h3>🧠 Selvtræning</h3>
    <p class="muted">Jarvis holder øje med, hvordan hver funktion klarer sig, lærer korte regler af fejl og dine rettelser, øver husmåling på dine adresser og fjerner selv regler, der ikke hjælper. Kører i baggrunden, når appen er åben.</p>
    <label class="row" style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-tr-on style="width:auto" ${s.on ? "checked" : ""}> Træn i baggrunden</label>
    <div class="tr-kpis"><div><span>Samlet</span><b>${sum.score != null ? sum.score + " %" : "–"}</b></div><div><span>Hændelser</span><b>${sum.n}</b></div><div><span>Lærte regler</span><b>${sum.lektioner}</b></div><div><span>Huse målt</span><b>${hl}</b></div></div>
    ${rows ? `<div class="tablewrap"><table class="tr-tab"><thead><tr><th>Område</th><th>Lykkes</th><th>Antal</th><th>Svageste</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">Ingen data endnu – brug appen, så begynder karakterbogen at fylde sig.</p>`}
    ${ls ? `<b>Lærte regler</b><ul class="tr-ls">${ls}</ul><small class="muted">🧪 = under afprøvning · ✅ = området klarer sig mindst lige så godt som før reglen</small>` : ""}
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" type="button" data-tr-now>Træn nu</button><button class="btn ghost sm" type="button" data-tr-reset>Nulstil træningen</button></div>
    <small class="muted" data-tr-msg>${s.sidsteRunde ? `Sidste runde ${new Date(s.sidsteRunde).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${s.sidsteTekst ? ": " + esc(s.sidsteTekst) : ""}` : "Første runde kører et par minutter efter, at appen er åbnet."}</small></div>`;
}
export function wireTrainCard(slot) {
  const draw = () => { slot.innerHTML = trainCardHTML(); };
  draw();
  slot.addEventListener("change", (e) => { if (e.target.matches("[data-tr-on]")) { put({ ...T.empty(), ...st(), on: e.target.checked }); save("settings"); } });
  slot.addEventListener("click", async (e) => {
    const del = e.target.closest("[data-tr-del]"), now = e.target.closest("[data-tr-now]");
    if (del) { const [g, id] = del.dataset.trDel.split("|"); put(T.removeLesson(st(), g, id)); save("settings"); draw(); }
    if (e.target.closest("[data-tr-reset]") && confirm("Slet karakterbog og lærte regler?")) { put({ ...T.empty(), on: st()?.on !== false }); save("settings"); draw(); }
    if (now) { now.disabled = true; now.textContent = "Træner …"; try { const r = await tick({ force: true }); draw(); toast(r.length ? "🧠 " + r.join(" · ") : "Intet nyt at lære lige nu"); } catch (err) { toast("⚠️ " + err.message); draw(); } }
  });
}
