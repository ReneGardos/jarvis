// Forretningsplaner og markeder fra chatten.
// - business_plan: research → idétest → plan → finansiel model → mappe (Word, Excel med formler, PowerPoint, billeder) som ZIP
// - idea_test: hurtig, ærlig idétest med valideringsplan
// - business_update: "hvad hvis" på den aktive plan (kun ændringerne sendes)
// - market_analyze: aktie/krypto med nøgletal, nyheder og et signal der er testet på historikken + logbog der scorer Jarvis' egne vurderinger
// Serveren laver research, AI og filer; regnestykkerne er rene funktioner på serveren (testet). Ikke rådgivning.
import { esc, save, state, uid } from "./core.js";
import { asksHtml } from "./tjek-smart.js";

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
    ${asksHtml([["Prisen op 10 %", "Hvad hvis prisen stiger med 10 %?"], ["Budget og følsomhed", "Beregn budgettet over 36 måneder"], ["Udfordr planen", `Krigsrum: Skal vi gå videre med ${pl.navn || p.navn}?`]])}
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
    html: `${scoreHtml(r.idetest)}${r.feedback ? `<p style="font-size:13px"><b>Feedback:</b> ${esc(r.feedback)}</p>` : ""}${r.forbedret_ide ? `<p style="font-size:13px"><b>Skarpere idé:</b> ${esc(r.forbedret_ide)}</p>` : ""}${exp ? `<p style="font-size:13px;margin-bottom:2px"><b>Test den sådan:</b></p><ol style="font-size:13px;margin-top:0">${exp}</ol>` : ""}${asksHtml([["Udvikl idéen", `Byg en virksomhed omkring ${(r.forbedret_ide || ide).slice(0, 400)}`]])}` };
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

function spark(h, up = true) {
  if (!h?.length || h.length < 2) return "";
  const v = h.map((x) => x.c), mn = Math.min(...v), mx = Math.max(...v), w = 320, ht = 84, sp = Math.max(1e-9, mx - mn);
  const xy = v.map((y, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(ht - 6 - (y - mn) / sp * (ht - 12)).toFixed(1)}`);
  return `<svg viewBox="0 0 ${w} ${ht}" class="mk-spark ${up ? "up" : "down"}" preserveAspectRatio="none" role="img" aria-label="Kursudvikling: fra ${num(v[0])} til ${num(v.at(-1))}, lav ${num(mn)}, høj ${num(mx)}">
    <polygon points="0,${ht} ${xy.join(" ")} ${w},${ht}"/><polyline points="${xy.join(" ")}"/></svg>`;
}
const num = (n, d) => (n == null || !Number.isFinite(Number(n)) ? "–" : Number(n).toLocaleString("da-DK", { maximumFractionDigits: d ?? (Math.abs(n) >= 1000 ? 0 : 2) }));
const pp = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : `${n > 0 ? "+" : ""}${num(n, 1)} %`);
const sgn = (n) => (!Number.isFinite(Number(n)) || Number(n) === 0 ? "" : n > 0 ? "pos" : "neg");

/** Aktie-/kryptoanalysen som ét kort i chatten: kurs, afkast, graf, målt signal (ærligt), nøgletal, nyheder og knapper. */
export function marketHtml(r, rec, sym = "") {
  const t = r.teknisk || {}, b = r.backtest || {}, v = r.vurdering || {}, n = r.nyheder || {}, af = t.afkast || {};
  const navn = r.symbol?.navn || sym, kode = sym || r.symbol?.yahoo || r.symbol?.id || navn;
  const tone = v.retning?.startsWith("svagt op") ? "ok" : v.retning?.startsWith("svagt ned") ? "bad" : "tjek";
  const kpi = (val, lab, cls = "") => `<div class="${cls}"><b>${val}</b><small>${esc(lab)}</small></div>`;
  const li = (l, val) => (val == null || val === "" || val === "–" ? "" : `<li><span>${esc(l)}</span><b>${esc(String(val))}</b></li>`);
  const news = n.items || [], dot = (x) => `<i class="mk-dot ${x.sentiment > 0.15 ? "pos" : x.sentiment < -0.15 ? "neg" : ""}" title="${x.sentiment > 0.15 ? "Positiv" : x.sentiment < -0.15 ? "Negativ" : "Neutral"} overskrift"></i>`;
  const nli = (x) => `<li>${dot(x)}<span><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titel)}</a><small>${esc(x.kilde || "")}</small></span></li>`;
  return `<div class="ec mkc"><div class="ec-h"><b>${esc(navn)}</b><span>${esc(String(kode).toUpperCase() !== String(navn).toUpperCase() ? String(kode).toUpperCase() + " · " : "")}${esc(t.dato || "")}</span></div>
    <div class="ec-kpis">${kpi(num(t.kurs), "Kurs", "big")}${kpi(pp(af["1u"]), "1 uge", sgn(af["1u"]))}${kpi(pp(af["1m"]), "1 måned", sgn(af["1m"]))}${kpi(pp(af["3m"]), "3 måneder", sgn(af["3m"]))}${kpi(pp(af["1aar"]), "1 år", sgn(af["1aar"]))}</div>
    ${spark(r.historik, (af["1aar"] ?? af["3m"] ?? af["1m"] ?? 0) >= 0)}
    <div class="ec-sec"><h5>Målt signal</h5>
      <p class="mk-verdict"><i class="ec-pill ${tone}">${esc(v.retning || "ukendt")}</i>${v.sandsynlighed_op != null ? `<span>${v.sandsynlighed_op} % sandsynlighed for højere kurs om ${b.horisont_dage ?? 20} handelsdage</span>` : ""}</p>
      ${b.ok ? `<p class="ec-note">Testet på kurser, modellen ikke har set: ramte ${pct(b.traeffer_pct)} mod ${pct(b.naivt_pct)} ved bare at gætte (${b.fordel_pp >= 0 ? "+" : ""}${String(b.fordel_pp).replace(".", ",")} point, ${b.test_punkter} tests). ${b.paalidelig ? "Lille, men målbar fordel." : "<b>Ingen pålidelig fordel</b> – brug det ikke som købssignal."}${(b.vigtigst || []).length ? ` Vigtigst nu: ${b.vigtigst.map((x) => `${esc(x.faktor)} (${esc(x.retning)})`).join(", ")}.` : ""}</p>` : ""}
      ${(v.noter || []).length ? `<ul class="ec-warn">${v.noter.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>
    <div class="ec-sec"><h5>Nøgletal</h5><ul class="ec-list">${li("Trend (50/200 dage)", t.trend)}${li("RSI (14)", t.rsi14 != null ? `${num(t.rsi14, 0)}${t.rsi_tekst ? ` · ${t.rsi_tekst}` : ""}` : null)}${li("Udsving pr. år", t.volatilitet_pct != null ? `${num(t.volatilitet_pct, 0)} %` : null)}${li("Største fald (1 år)", t.max_fald_1aar_pct != null ? `${num(t.max_fald_1aar_pct, 0)} %` : null)}${li("50- / 200-dages snit", t.sma50 != null ? `${num(t.sma50)} / ${num(t.sma200)}` : null)}${li("1 år høj / lav", t.top_1aar != null ? `${num(t.top_1aar)} / ${num(t.bund_1aar)}` : null)}</ul></div>
    ${news.length || n.opsummering ? `<div class="ec-sec"><h5>Nyheder${news.length ? ` <em>${news.length}</em>` : ""}</h5>${n.opsummering ? `<p class="mk-sum">${esc(n.opsummering)}</p>` : ""}
      ${news.length ? `<ul class="mk-news">${news.slice(0, 3).map(nli).join("")}</ul>${news.length > 3 ? `<details class="mk-more"><summary>Vis ${news.length - 3} mere</summary><ul class="mk-news">${news.slice(3, 12).map(nli).join("")}</ul></details>` : ""}` : ""}
      ${n.score != null && news.length ? `<p class="ec-note">Stemning i overskrifterne: ${n.score > 0 ? "+" : ""}${String(n.score).replace(".", ",")} (${esc(n.metode || "")}; −1 til +1).</p>` : ""}</div>` : ""}
    ${rec?.antal ? `<p class="ec-note">Jarvis' logbog: ${rec.ramt} af ${rec.antal} tidligere vurderinger ramte rigtigt (${rec.pct} %).</p>` : ""}
    <div class="ec-acts"><button type="button" class="btn sm" data-mk="open:${esc(kode)}">Åbn med graf</button><button type="button" class="btn sub sm" data-mk="watch:${esc(kode)}">Følg</button><button type="button" class="btn sub sm" data-mk="sim:${esc(kode)}">Test en handel</button></div>
    <p class="ec-note">${esc(v.forbehold || "Ikke investeringsrådgivning.")} Kilde: ${esc(r.kilde || "")}.</p></div>`;
}

/** Klik på en knap i aktiekortet (data-mk="handling:symbol"). */
export async function marketClick(btn) {
  const [act, sym] = String(btn.dataset.mk || "").split(/:(.*)/s); if (!sym) return;
  if (act === "tab") { (await import("./invest-ui.js")).requestTab(sym); return void dispatchEvent(new CustomEvent("jarvis:go", { detail: "invest" })); }
  if (act === "open") { (await import("./invest-ui.js")).requestOpen(sym); return void dispatchEvent(new CustomEvent("jarvis:go", { detail: "invest" })); }
  if (act === "univ") return void dispatchEvent(new CustomEvent("jarvis:go", { detail: `univ:${sym}` }));
  if (act === "ask") return void dispatchEvent(new CustomEvent("jarvis:ask", { detail: sym }));
  if (act === "sim") return void dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Simulér en handel i ${sym} med de foreslåede niveauer (tidsmaskinen)` }));
  if (act === "watch") {
    const { addWatch } = await import("./invest.js"), { DEFAULT_WATCH } = await import("./trader.js"), { toast } = await import("./core.js");
    const t = (state.settings.trader ||= {}); t.watch ||= [...DEFAULT_WATCH];
    const before = t.watch.length; t.watch = addWatch(t.watch, sym); save("settings");
    btn.textContent = t.watch.length > before ? "Følger ✓" : "Følger allerede ✓"; btn.disabled = true;
    toast(t.watch.length > before ? `${sym.toUpperCase()} står nu på din liste under Investering` : `${sym.toUpperCase()} står allerede på din liste`);
  }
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
    lead: "", html: marketHtml(r, rec, sym) };
}

// Knappen "Hent mappen" i chatten
if (typeof document !== "undefined") document.addEventListener("click", async (e) => {
  const b = e.target.closest?.("[data-bizzip]"); if (!b) return;
  const { api } = await import("./account.js");
  const old = b.textContent; b.disabled = true; b.textContent = "Bygger mappen…";
  try { const f = await downloadBundle(b.dataset.bizzip, { post: (p, body, o) => api(p, { method: "POST", body, ...o }) }); b.textContent = `Hentet: ${f}`; }
  catch (err) { b.textContent = "⚠️ " + (err.message || "Fejl"); } finally { b.disabled = false; setTimeout(() => (b.textContent = old), 6000); }
});
