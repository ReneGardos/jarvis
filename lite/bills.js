// Regninger: alt der skal betales samlet ét sted – fra mail, e-Boks, SMS eller indtastet.
// Jarvis finder kreditor, beløb, FI-kode og forfald, minder dig om det, og lægger betalingen klar.
// Selve betalingen sker i din bankapp eller e-Boks med MitID – Jarvis flytter aldrig penge.
import { $, $$, esc, save, state, toast, uid } from "./core.js";

const FI = /\+?\s?(71|73|75|04|01|15)\s?<\s?(\d{1,19})\s?\+\s?(\d{8})\s?</i;
const AMOUNT = /(?:beløb|at betale|i alt|total|amount)[^\d\n]{0,25}(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:,\d{1,2})?)/i;
const DUE = /(?:forfald\w*|betal(?:es|ingsfrist)?|sidste rettidige\s*betalingsdag|due)[^\d\n]{0,25}(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/i;
const iso = (d) => d.toISOString().slice(0, 10);

/** Træk FI-kode, beløb og forfaldsdato ud af en tekst. Gætter aldrig. Ren funktion (samme regler som serveren). */
export function parseBill(text) {
  const t = String(text || ""), out = {};
  let m = t.match(FI);
  if (m) out.fi = `+${m[1]}<${m[2]}+${m[3]}<`;
  m = t.match(AMOUNT);
  if (m) { const n = parseFloat(m[1].replace(/[.\s]/g, "").replace(",", ".")); if (Number.isFinite(n)) out.beloeb = n; }
  m = t.match(DUE);
  if (m) {
    let [d, mo, y] = [+m[1], +m[2], +m[3]]; if (y < 100) y += 2000;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) out.forfald = iso(dt);
  }
  const first = t.split("\n").map((s) => s.trim()).find((s) => s && !/^\+?\d/.test(s));
  if (first && first.length < 60) out.kreditor = first;
  return out;
}

/** Normalisér en regning. Kaster ved manglende beløb og FI. Ren funktion. */
export function makeBill(a = {}) {
  const p = a.tekst ? parseBill(a.tekst) : {};
  const beloeb = +String(a.beloeb ?? p.beloeb ?? "").toString().replace(",", ".") || 0;
  const fi = String(a.fi || p.fi || "").trim().slice(0, 60);
  if (!beloeb && !fi) throw new Error("Jeg fandt hverken beløb eller FI-kode – skriv beløbet");
  const forfald = /^\d{4}-\d{2}-\d{2}$/.test(a.forfald || "") ? a.forfald : (p.forfald || "");
  return { id: a.id || uid(), kreditor: String(a.kreditor || p.kreditor || "Regning").slice(0, 120), beloeb, forfald, fi,
    kilde: String(a.kilde || "manuel").slice(0, 40), note: String(a.note || "").slice(0, 300), status: a.status === "betalt" ? "betalt" : "ubetalt",
    createdAt: a.createdAt || Date.now() };
}

/** Lægger regningen i listen uden dubletter (samme FI-kode, eller samme kreditor+beløb+forfald). Ren funktion. */
export function addBill(list, bill) {
  const same = list.find((b) => (bill.fi && b.fi === bill.fi) || (b.kreditor === bill.kreditor && b.beloeb === bill.beloeb && b.forfald === bill.forfald));
  if (same) return { list, bill: same, duplicate: true };
  return { list: [bill, ...list], bill, duplicate: false };
}

/** Status: forfaldne, de næste 7 dage, senere og total. Ren funktion. */
export function billSummary(list = [], today = new Date()) {
  const t = iso(today), in7 = iso(new Date(today.getTime() + 7 * 864e5));
  const open = list.filter((b) => b.status !== "betalt").sort((a, b) => (a.forfald || "9999").localeCompare(b.forfald || "9999"));
  const late = open.filter((b) => b.forfald && b.forfald < t), soon = open.filter((b) => b.forfald && b.forfald >= t && b.forfald <= in7);
  const sum = (xs) => xs.reduce((s, b) => s + (+b.beloeb || 0), 0);
  return { open, late, soon, total: sum(open), lateTotal: sum(late), soonTotal: sum(soon) };
}

export const kr = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " kr.";

/** Teksten til bankappen. Ren funktion. */
export function payText(b) {
  return [b.fi ? `Indbetalingskort: ${b.fi}` : "", `Beløb: ${kr(b.beloeb)}`, b.forfald ? `Betalingsdato: ${b.forfald}` : "", `Modtager: ${b.kreditor}`].filter(Boolean).join("\n");
}

/** Find regninger i mails (afsender/emne/brødtekst). Ren funktion. */
export function looksLikeBill(m) {
  const t = `${m.subject || ""} ${m.from_name || ""} ${m.preview || m.snippet || ""}`.toLowerCase();
  return /faktura|regning|opkrævning|betalingsservice|indbetalingskort|\+71<|at betale|rykker|e-boks/.test(t);
}

// ---------------- side ----------------
export function renderBills(mount) {
  state.bills ||= [];
  const s = billSummary(state.bills);
  const paid = state.bills.filter((b) => b.status === "betalt").slice(0, 12);
  const row = (b) => {
    const late = b.status !== "betalt" && b.forfald && b.forfald < iso(new Date());
    return `<article class="bill ${b.status === "betalt" ? "paid" : late ? "late" : ""}" data-id="${esc(b.id)}">
      <div class="bill-main"><b>${esc(b.kreditor)}</b><small>${b.forfald ? (late ? "Forfaldt " : "Forfalder ") + esc(b.forfald) : "Ingen dato"} · ${esc(b.kilde)}</small>
        ${b.fi ? `<code class="bill-fi">${esc(b.fi)}</code>` : ""}${b.note ? `<small class="muted">${esc(b.note)}</small>` : ""}</div>
      <div class="bill-amt">${esc(kr(b.beloeb))}</div>
      <div class="row bill-acts">${b.status === "betalt" ? `<button class="btn ghost sm" data-unpay="${esc(b.id)}" type="button">Fortryd</button>`
        : `<button class="btn sm" data-copy="${esc(b.id)}" type="button">Kopiér til bank</button><button class="btn sub sm" data-pay="${esc(b.id)}" type="button">Betalt ✓</button>`}
        <button class="btn ghost sm" data-del="${esc(b.id)}" type="button" aria-label="Slet">✕</button></div></article>`;
  };
  mount.innerHTML = `<h2>Regninger</h2>
    <div class="hq-kpis">
      <div class="hq-kpi ${s.late.length ? "bad" : ""}"><span>Forfaldne</span><b>${s.late.length}</b><small>${esc(kr(s.lateTotal))}</small></div>
      <div class="hq-kpi ${s.soon.length ? "warn" : ""}"><span>Næste 7 dage</span><b>${s.soon.length}</b><small>${esc(kr(s.soonTotal))}</small></div>
      <div class="hq-kpi"><span>Ubetalt i alt</span><b>${s.open.length}</b><small>${esc(kr(s.total))}</small></div>
    </div>
    <div class="card"><h3 style="margin-top:0">Tilføj regning</h3>
      <p class="muted" style="font-size:12.5px">Indsæt teksten fra regningen (mail, e-Boks eller PDF) – Jarvis finder beløb, FI-kode og forfald. Du betaler selv i bankappen eller e-Boks med MitID; Jarvis flytter aldrig penge.</p>
      <textarea id="billText" rows="4" placeholder="Fx: Ørsted · At betale 1.234,50 kr · Sidste rettidige betalingsdag 09-12-2026 · +71<000012345678901+87654321<"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn" id="billAdd" type="button">Find og tilføj</button>
        <button class="btn sub" id="billAsk" type="button">Bed Jarvis tjekke mail og e-Boks</button>
        <a class="btn ghost" href="https://www.e-boks.dk/privat" target="_blank" rel="noopener">Åbn e-Boks</a></div></div>
    <div class="bill-list">${s.open.map(row).join("") || `<p class="muted">Ingen ubetalte regninger. 🎉</p>`}</div>
    ${paid.length ? `<details class="card"><summary>Betalt (${paid.length})</summary><div class="bill-list">${paid.map(row).join("")}</div></details>` : ""}`;
  const redraw = () => renderBills(mount);
  $("#billAdd", mount).onclick = () => {
    try {
      const r = addBill(state.bills, makeBill({ tekst: $("#billText", mount).value, kilde: "indsat" }));
      state.bills = r.list; save("bills");
      toast(r.duplicate ? "Regningen findes allerede" : `${r.bill.kreditor}: ${kr(r.bill.beloeb)} er tilføjet`); redraw();
    } catch (e) { toast(e.message); }
  };
  $("#billAsk", mount).onclick = () => document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: "Tjek min mail og e-Boks for nye regninger og læg dem i Regninger med beløb, FI-kode og forfald." }));
  $$("[data-pay]", mount).forEach((b) => b.onclick = () => { const x = state.bills.find((y) => y.id === b.dataset.pay); if (x) { x.status = "betalt"; x.paidAt = Date.now(); save("bills"); redraw(); } });
  $$("[data-unpay]", mount).forEach((b) => b.onclick = () => { const x = state.bills.find((y) => y.id === b.dataset.unpay); if (x) { x.status = "ubetalt"; save("bills"); redraw(); } });
  $$("[data-del]", mount).forEach((b) => b.onclick = () => { if (confirm("Slet regningen?")) { state.bills = state.bills.filter((y) => y.id !== b.dataset.del); save("bills"); redraw(); } });
  $$("[data-copy]", mount).forEach((b) => b.onclick = async () => {
    const x = state.bills.find((y) => y.id === b.dataset.copy); if (!x) return;
    try { await navigator.clipboard.writeText(payText(x)); toast("Kopieret – indsæt i din bankapp"); } catch { prompt("Kopiér til bankappen:", payText(x)); }
  });
}
