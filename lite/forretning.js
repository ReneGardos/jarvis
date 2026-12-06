// Forretningsplaner og markeder fra chatten.
// - business_plan: research → idétest → plan → finansiel model → mappe (Word, Excel med formler, PowerPoint, billeder) som ZIP
// - idea_test: hurtig, ærlig idétest med valideringsplan
// - business_update: "hvad hvis" på den aktive plan (kun ændringerne sendes)
// - market_analyze: aktie/krypto med nøgletal, nyheder og et signal der er testet på historikken + logbog der scorer Jarvis' egne vurderinger
// Serveren laver research, AI og filer; regnestykkerne er rene funktioner på serveren (testet). Ikke rådgivning.
import { esc, save, state, uid } from "./core.js";

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const pct = (n) => (n == null ? "–" : `${String(n).replace(".", ",")} %`);
const SLOW = { timeoutMs: 290000 };

// ---------------- Forretningsplaner ----------------
const plans = () => (state.settings.bizPlans ||= []);
export const activePlan = () => plans().find((p) => p.id === state.settings.bizActive) || plans().at(-1) || null;

function storePlan(res) {
  const p = { id: uid(), navn: res.plan?.navn || "Forretningsplan", plan: res.plan, antagelser: res.model?.antagelser, resume: res.model?.resume,
    scenarier: res.scenarier, idetest: res.idetest, created: Date.now() };
  state.settings.bizPlans = [...plans(), p].slice(-5);
  state.settings.bizActive = p.id; save("settings");
  return p;
}

export function scoreHtml(t) {
  if (!t) return "";
  const tone = t.total >= 75 ? "ok" : t.total >= 60 ? "warn" : "bad";
  return `<div class="bl-verdict ${tone}"><b>Idétest ${t.total}/100</b> · ${esc(t.dom)}</div>
    <table class="bl-calc biz-score"><tbody>${(t.kriterier || []).map((k) => `<tr><td>${esc(k.kriterium)}<small class="muted" style="display:block">${esc(k.begrundelse || "")}</small></td><td><b>${k.score}</b>/10</td></tr>`).join("")}</tbody></table>`;
}

export function modelHtml(r, sc) {
  if (!r) return "";
  return `<div class="bl-kpis">
      <div><b>${kr(r.aar?.[2]?.omsaetning)}</b><small>Omsætning år 3</small></div>
      <div><b>${r.break_even_maaned ? "md. " + r.break_even_maaned : "> 36 md."}</b><small>Break-even</small></div>
      <div><b>${kr(r.kapitalbehov)}</b><small>Kapitalbehov</small></div>
      <div><b>${r.ltv_cac ?? "–"}</b><small>LTV/CAC</small></div></div>
    <table class="bl-calc"><thead><tr><th>År</th><th>Omsætning</th><th>EBITDA</th></tr></thead><tbody>
      ${(r.aar || []).map((y) => `<tr><td>${y.aar}</td><td>${kr(y.omsaetning)}</td><td class="${y.ebitda >= 0 ? "pos" : "neg"}">${kr(y.ebitda)}</td></tr>`).join("")}</tbody></table>
    ${sc ? `<details><summary>Scenarier</summary><table class="bl-calc"><tbody>${Object.entries(sc).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${kr(v.omsaetning_aar3)} · ${v.break_even_maaned ? "md. " + v.break_even_maaned : "> 36 md."}</td></tr>`).join("")}</tbody></table></details>` : ""}`;
}

function planHtml(p) {
  const pl = p.plan || {};
  const exp = (pl.eksperimenter || []).slice(0, 4).map((e) => `<li>${esc(e.test || e)}${e.succeskriterie ? ` – <i>succes: ${esc(e.succeskriterie)}</i>` : ""}</li>`).join("");
  return `<p style="font-size:14px"><b>${esc(pl.navn || p.navn)}</b>${pl.slogan ? ` – ${esc(pl.slogan)}` : ""}</p>
    ${pl.resume ? `<p style="font-size:13px">${esc(pl.resume)}</p>` : ""}
    ${modelHtml(p.resume, p.scenarier)}
    ${scoreHtml(p.idetest)}
    ${pl.feedback ? `<p style="font-size:13px"><b>Ærlig feedback:</b> ${esc(pl.feedback)}</p>` : ""}
    ${exp ? `<p style="font-size:13px;margin-bottom:2px"><b>Test før du investerer:</b></p><ol style="font-size:13px;margin-top:0">${exp}</ol>` : ""}
    <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm" data-bizzip="${esc(p.id)}" type="button">Hent mappen (Word, Excel, PowerPoint, billeder)</button></div>
    ${(pl._kilder || []).length ? `<details><summary>${pl._kilder.length} kilder</summary><ol style="font-size:12px">${pl._kilder.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a></li>`).join("")}</ol></details>` : ""}
    <p class="muted" style="font-size:11.5px">Tallene er overslag ud fra antagelser – test dem på rigtige kunder. Ikke juridisk eller økonomisk rådgivning.</p>`;
}

export async function businessPlan(a, api) {
  const ide = String(a.ide || a.idé || a.idea || "").trim();
  if (ide.length < 5) return { ok: false, text: "Beskriv idéen i en sætning eller to" };
  const res = await api.post("/api/business/plan", { ide, land: a.land || "Danmark", budget: String(a.budget || ""), maalgruppe: String(a.maalgruppe || ""), egne_tal: a.egne_tal && typeof a.egne_tal === "object" ? a.egne_tal : {} }, SLOW);
  const p = storePlan(res);
  const r = p.resume || {};
  return { ok: true, text: `${p.navn}: idé-score ${p.idetest?.total}/100 (${p.idetest?.dom}). Omsætning år 3 ${kr(r.aar?.[2]?.omsaetning)}, break-even ${r.break_even_maaned ? "md. " + r.break_even_maaned : "ikke inden for 3 år"}, kapitalbehov ${kr(r.kapitalbehov)}. Svageste punkter: ${(p.idetest?.svageste || []).join(", ")}.`, html: planHtml(p) };
}

export async function businessUpdate(a, api) {
  const p = activePlan();
  if (!p) return { ok: false, text: "Der er ingen aktiv forretningsplan endnu – lav en først" };
  const ch = a.aendringer && typeof a.aendringer === "object" ? a.aendringer : Object.fromEntries(Object.entries(a).filter(([k]) => k !== "tool"));
  const before = p.resume;
  const res = await api.post("/api/business/model", { antagelser: { ...(p.antagelser || {}), ...ch } });
  Object.assign(p, { antagelser: res.antagelser, resume: res.resume, scenarier: res.scenarier });
  p.plan = { ...p.plan, antagelser: res.antagelser }; save("settings");
  const d = (res.resume.aar[2].omsaetning || 0) - (before?.aar?.[2]?.omsaetning || 0);
  return { ok: true, text: `${p.navn} med ${Object.entries(ch).map(([k, v]) => `${k}=${v}`).join(", ")}: omsætning år 3 ${kr(res.resume.aar[2].omsaetning)} (${d >= 0 ? "+" : ""}${kr(d)}), break-even ${res.resume.break_even_maaned ? "md. " + res.resume.break_even_maaned : "> 36 md."}, kapitalbehov ${kr(res.resume.kapitalbehov)}.`,
    html: modelHtml(res.resume, res.scenarier) + `<div class="row"><button class="btn sub sm" data-bizzip="${esc(p.id)}" type="button">Hent opdateret mappe</button></div>` };
}

export async function ideaTest(a, api) {
  const ide = String(a.ide || a.idé || a.idea || "").trim();
  if (ide.length < 5) return { ok: false, text: "Beskriv idéen" };
  const r = await api.post("/api/business/idea", { ide, land: a.land || "Danmark" }, SLOW);
  const exp = (r.eksperimenter || []).slice(0, 4).map((e) => `<li>${esc(e.test || "")}${e.succeskriterie ? ` – <i>succes: ${esc(e.succeskriterie)}</i>` : ""}${e.pris ? ` (${esc(e.pris)})` : ""}</li>`).join("");
  return { ok: true, text: `Idétest ${r.idetest.total}/100: ${r.idetest.dom}. Svageste: ${r.idetest.svageste.join(", ")}.${r.forbedret_ide ? " Skarpere version: " + r.forbedret_ide : ""}`,
    html: `${scoreHtml(r.idetest)}${r.feedback ? `<p style="font-size:13px"><b>Feedback:</b> ${esc(r.feedback)}</p>` : ""}${r.forbedret_ide ? `<p style="font-size:13px"><b>Skarpere idé:</b> ${esc(r.forbedret_ide)}</p>` : ""}${exp ? `<p style="font-size:13px;margin-bottom:2px"><b>Test den sådan:</b></p><ol style="font-size:13px;margin-top:0">${exp}</ol>` : ""}` };
}

/** Hent ZIP-mappen for en plan. */
export async function downloadBundle(id, api) {
  const p = plans().find((x) => x.id === id) || activePlan();
  if (!p) throw new Error("Planen findes ikke længere");
  const r = await api.post("/api/business/bundle", { plan: p.plan, antagelser: p.antagelser }, SLOW);
  const bin = atob(r.zip_base64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([u8], { type: "application/zip" }));
  const el = document.createElement("a"); el.href = url; el.download = r.filnavn || "Forretningsplan.zip";
  document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  return r.filnavn;
}

// ---------------- Markeder ----------------
const journal = () => (state.settings.marketJournal ||= []);

/** Scorer gamle vurderinger, hvis horisonten er passeret og kursen kendes. Ren funktion. */
export function scoreJournal(entries, symKey, closes, today = new Date().toISOString().slice(0, 10)) {
  const days = Object.keys(closes || {}).sort();
  let changed = false;
  for (const e of entries) {
    if (e.key !== symKey || e.udfald != null) continue;
    const due = new Date(Date.parse(e.dato) + e.horisont_dage * 1.45 * 86400000).toISOString().slice(0, 10);   // handelsdage → kalenderdage
    if (due > today) continue;
    const d = days.find((x) => x >= due);
    if (!d) continue;
    e.slut = closes[d]; e.udfald = e.slut > e.kurs ? "op" : "ned";
    e.ramt = e.p_op == null ? null : (e.p_op >= 50) === (e.udfald === "op");
    changed = true;
  }
  const done = entries.filter((e) => e.key === symKey && e.ramt != null);
  return { changed, scored: done.length, hits: done.filter((e) => e.ramt).length };
}

export function trackRecord(entries = journal()) {
  const done = entries.filter((e) => e.ramt != null);
  return { antal: done.length, ramt: done.filter((e) => e.ramt).length, pct: done.length ? Math.round(done.filter((e) => e.ramt).length / done.length * 100) : null };
}

function spark(h) {
  if (!h?.length) return "";
  const v = h.map((x) => x.c), mn = Math.min(...v), mx = Math.max(...v), w = 300, ht = 60;
  const pts = v.map((y, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(ht - 4 - (y - mn) / Math.max(1e-9, mx - mn) * (ht - 8)).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${ht}" class="spark" role="img" aria-label="Kursudvikling"><polyline fill="none" stroke="currentColor" stroke-width="2" points="${pts}"/></svg>`;
}

export function marketHtml(r, rec) {
  const t = r.teknisk || {}, b = r.backtest || {}, v = r.vurdering || {}, n = r.nyheder || {};
  const tone = v.retning?.startsWith("svagt op") ? "ok" : v.retning?.startsWith("svagt ned") ? "bad" : "warn";
  return `<div class="bl-kpis">
      <div><b>${t.kurs?.toLocaleString("da-DK")}</b><small>Kurs ${esc(t.dato || "")}</small></div>
      <div><b>${pct(t.afkast?.["1m"])}</b><small>1 måned</small></div>
      <div><b>${pct(t.afkast?.["1aar"])}</b><small>1 år</small></div>
      <div><b>${t.rsi14 ?? "–"}</b><small>RSI (${esc(t.rsi_tekst || "")})</small></div>
      <div><b>${pct(t.volatilitet_pct)}</b><small>Volatilitet p.a.</small></div>
      <div><b>${esc(t.trend || "")}</b><small>Trend (50/200 dage)</small></div></div>
    ${spark(r.historik)}
    <div class="bl-verdict ${tone}"><b>${esc(v.retning || "")}</b>${v.sandsynlighed_op != null ? ` · ${v.sandsynlighed_op} % sandsynlighed for højere kurs om ${b.horisont_dage} handelsdage` : ""}</div>
    ${b.ok ? `<p style="font-size:13px">Testet på historikken: ramte <b>${pct(b.traeffer_pct)}</b> mod ${pct(b.naivt_pct)} ved bare at gætte (${b.fordel_pp >= 0 ? "+" : ""}${String(b.fordel_pp).replace(".", ",")} point, ${b.test_punkter} tests). ${b.paalidelig ? "Lille, men målbar fordel." : "<b>Ingen pålidelig fordel.</b>"} Vigtigst nu: ${(b.vigtigst || []).map((x) => `${esc(x.faktor)} (${x.retning})`).join(", ")}.</p>` : `<p class="muted" style="font-size:13px">Signal ikke testet: ${esc(b.grund || "")}</p>`}
    ${(v.noter || []).length ? `<ul style="font-size:13px">${v.noter.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${(n.items || []).length ? `<details><summary>Nyheder (${n.items.length}) · stemning ${n.score > 0 ? "+" : ""}${String(n.score).replace(".", ",")} (${esc(n.metode)})</summary>${n.opsummering ? `<p style="font-size:13px">${esc(n.opsummering)}</p>` : ""}
      <ul style="font-size:12.5px">${n.items.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titel)}</a> <span class="muted">${esc(x.kilde || "")}${x.sentiment != null ? ` · ${x.sentiment > 0 ? "+" : ""}${x.sentiment}` : ""}</span></li>`).join("")}</ul></details>` : ""}
    ${rec?.antal ? `<p style="font-size:12.5px">Jarvis' logbog: ${rec.ramt} af ${rec.antal} tidligere vurderinger ramte rigtigt (${rec.pct} %).</p>` : ""}
    <p class="muted" style="font-size:11.5px">${esc(v.forbehold || "")} Kilde: ${esc(r.kilde || "")}.</p>`;
}

export async function marketAnalyze(a, api) {
  const sym = String(a.symbol || a.aktie || a.krypto || "").trim();
  if (!sym) return { ok: false, text: "Hvilken aktie eller kryptovaluta? Fx AAPL, novo eller btc" };
  const r = await api.get(`/api/markets/analyze?${new URLSearchParams({ symbol: sym, type: a.type || "" })}`);
  const key = (r.symbol?.id || r.symbol?.yahoo || sym).toLowerCase();
  const j = journal();
  const sc = scoreJournal(j, key, r.seneste);
  const t = r.teknisk || {}, b = r.backtest || {}, v = r.vurdering || {};
  const today = new Date().toISOString().slice(0, 10);
  if (b.ok && !j.some((e) => e.key === key && e.dato === today))
    j.push({ key, navn: r.symbol?.navn || sym, dato: today, kurs: t.kurs, p_op: v.sandsynlighed_op, horisont_dage: b.horisont_dage, paalidelig: !!b.paalidelig });
  state.settings.marketJournal = j.slice(-300); save("settings");
  const rec = trackRecord(state.settings.marketJournal);
  return { ok: true, text: `${r.symbol?.navn}: kurs ${t.kurs} (${t.dato}), 1 md ${pct(t.afkast?.["1m"])}, 1 år ${pct(t.afkast?.["1aar"])}, RSI ${t.rsi14}, ${t.trend}. Vurdering: ${v.retning}${v.sandsynlighed_op != null ? ` (${v.sandsynlighed_op} % for op om ${b.horisont_dage} dage)` : ""}. ${b.ok ? `Signalet ramte ${pct(b.traeffer_pct)} mod ${pct(b.naivt_pct)} naivt${b.paalidelig ? "" : " – ingen pålidelig fordel"}.` : ""} ${(v.noter || []).join(" ")}${sc.changed ? ` Logbog opdateret: ${sc.hits}/${sc.scored} ramt for dette aktiv.` : ""}`,
    html: marketHtml(r, rec) };
}

// Knappen "Hent mappen" i chatten
if (typeof document !== "undefined") document.addEventListener("click", async (e) => {
  const b = e.target.closest?.("[data-bizzip]"); if (!b) return;
  const { api } = await import("./account.js");
  const old = b.textContent; b.disabled = true; b.textContent = "Bygger mappen…";
  try { const f = await downloadBundle(b.dataset.bizzip, { post: (p, body, o) => api(p, { method: "POST", body, ...o }) }); b.textContent = `Hentet: ${f}`; }
  catch (err) { b.textContent = "⚠️ " + (err.message || "Fejl"); } finally { b.disabled = false; setTimeout(() => (b.textContent = old), 6000); }
});
